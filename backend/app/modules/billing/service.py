"""
Subscription state for each restaurant, kept on the cafe as `billing` so the ordering gate and the panels read
one place. Razorpay is the source of truth for money: its webhooks (and a sync after checkout) move a
restaurant between these states:

  free       on the free plan, never billed (may still have a trial available)
  trialing   on a paid plan's features for free until trial_ends_at; may already have a payment mandate
  active     paying; the plan's features and commission apply
  past_due   a monthly charge failed; Razorpay is retrying and the grace period is running
  unpaid     retries ran out or grace ended: downgraded to free, or online ordering paused (platform setting)
  paused     billing paused by a platform admin (no charges)
  cancelled  the subscription ended; back on free
  manual     a plan a platform admin assigned by hand, not billed
"""
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from bson import ObjectId
from app.logging import logger
from app.modules.billing import gst
from app.modules.billing.razorpay import BillingProviderError, get_provider
from app.modules.platform.service import get_plan_by_key, get_platform_settings
from app.timeutil import as_utc, utcnow

PAID_STATES = {"active", "past_due"}
SWEEP_INTERVAL_SECONDS = 600


def oid(value: str):
    return ObjectId(value) if ObjectId.is_valid(str(value)) else value


def from_unix(ts: Optional[int]) -> Optional[datetime]:
    return datetime.fromtimestamp(int(ts), tz=timezone.utc) if ts else None


async def billing_settings(db) -> Dict[str, Any]:
    s = await get_platform_settings(db)
    return {k: v for k, v in s.items() if k.startswith("billing_")}


def charge_amount(plan: Dict[str, Any], gst_rate: float) -> int:
    return gst.with_gst(int(plan.get("price_monthly_paise") or 0), gst_rate)


async def set_plan(db, cafe_id: str, plan_key: str) -> None:
    """Moves the restaurant onto a plan: its features, table limit and commission rate."""
    plan = await get_plan_by_key(db, plan_key)
    changes: Dict[str, Any] = {"plan": plan_key}
    if plan and "commission_rate" in plan:
        changes["commission_rate"] = float(plan["commission_rate"])
    await db.cafes.update_one({"_id": oid(cafe_id)}, {"$set": changes})
    from app.modules.platform.entitlements import invalidate_entitlements

    invalidate_entitlements(cafe_id)
    _reset_caches()


def _reset_caches() -> None:
    try:
        from app.modules.admin import analytics

        analytics.reset_overview_cache()
    except Exception:  # pragma: no cover - analytics is optional here
        pass


async def update_billing(db, cafe_id: str, changes: Dict[str, Any], unset: Optional[List[str]] = None) -> Dict[str, Any]:
    update: Dict[str, Any] = {"$set": {**{f"billing.{k}": v for k, v in changes.items()}, "billing.updated_at": utcnow()}}
    if unset:
        update["$unset"] = {f"billing.{k}": "" for k in unset}
    await db.cafes.update_one({"_id": oid(cafe_id)}, update)
    return await db.cafes.find_one({"_id": oid(cafe_id)})


async def log_event(db, cafe_id: str, kind: str, message: str, meta: Optional[Dict[str, Any]] = None) -> None:
    """The restaurant's billing timeline (shown to admins)."""
    await db.billing_activity.insert_one({
        "cafe_id": cafe_id, "kind": kind, "message": message, "meta": meta or {}, "created_at": utcnow(),
    })


# --------------------------------------------------------------------------- trials

async def start_trial(db, cafe: Dict[str, Any], plan_key: Optional[str] = None, days: Optional[int] = None, by: str = "system") -> Dict[str, Any]:
    s = await billing_settings(db)
    plan_key = (plan_key or s["billing_trial_plan"] or "pro").lower()
    days = int(days if days is not None else s["billing_trial_days"])
    plan = await get_plan_by_key(db, plan_key)
    if not plan or plan.get("status") == "inactive" or not plan.get("price_monthly_paise"):
        raise ValueError("Trials are for active paid plans only.")
    if days < 1 or days > 90:
        raise ValueError("A trial lasts 1 to 90 days.")
    b = cafe.get("billing") or {}
    if b.get("status") in PAID_STATES:
        raise ValueError("This restaurant already pays for a plan.")
    cafe_id = str(cafe["_id"])
    ends = utcnow() + timedelta(days=days)
    await set_plan(db, cafe_id, plan_key)
    updated = await update_billing(db, cafe_id, {
        "status": "trialing", "plan_key": plan_key, "trial_ends_at": ends, "trial_used": True,
        "trial_started_at": utcnow(), "ordering_paused": False,
    }, unset=["past_due_since", "grace_ends_at"])
    await log_event(db, cafe_id, "trial", f"{days}-day trial of {plan.get('name', plan_key)} started ({by}).")
    return updated


async def maybe_start_trial(db, cafe_id: str) -> None:
    """New restaurants get the platform's trial once, when they are approved (if the platform offers it)."""
    s = await billing_settings(db)
    cafe = await db.cafes.find_one({"_id": oid(cafe_id)})
    if not cafe or not s.get("billing_auto_trial") or int(s.get("billing_trial_days") or 0) < 1:
        return
    b = cafe.get("billing") or {}
    if b.get("trial_used") or b.get("status") not in (None, "free") or (cafe.get("plan") or "free") != "free":
        return
    from app.modules.money.service import model_for

    if await model_for(db, cafe) != "subscription":
        return  # commission restaurants pay per order, not a plan fee
    try:
        await start_trial(db, cafe, by="automatic on approval")
    except ValueError as exc:
        logger.info(f"No automatic trial for {cafe_id}: {exc}")


async def end_trial(db, cafe: Dict[str, Any]) -> None:
    cafe_id = str(cafe["_id"])
    await set_plan(db, cafe_id, "free")
    await update_billing(db, cafe_id, {"status": "free", "plan_key": "free"})
    await log_event(db, cafe_id, "trial_ended", "Trial ended without a subscription: moved to the free plan.")


# --------------------------------------------------------------------------- subscribing

async def razorpay_plan_id(db, provider, plan: Dict[str, Any], amount: int) -> str:
    """Razorpay plans cannot change price, so each price gets its own Razorpay plan, made on first use."""
    key = str(amount)
    existing = (plan.get("razorpay_plans") or {}).get(key)
    if existing:
        return existing
    plan_id = await provider.create_plan(
        name=f"{plan.get('name', plan['key'])} (monthly)",
        amount_paise=amount,
        description=plan.get("tagline") or plan.get("name", ""),
        notes={"plan_key": plan["key"]},
    )
    await db.plans.update_one({"_id": plan["_id"]}, {"$set": {f"razorpay_plans.{key}": plan_id}})
    return plan_id


async def create_checkout(db, cafe: Dict[str, Any], plan_key: str) -> Dict[str, Any]:
    provider = get_provider()
    if provider is None:
        raise ValueError("Online billing is not set up on this server yet. Ask the platform team.")
    from app.modules.money.service import model_for

    if await model_for(db, cafe) == "commission":
        raise ValueError("Your restaurant is on the commission model: there is no monthly plan fee to pay.")
    plan = await get_plan_by_key(db, plan_key)
    if not plan or plan.get("status") == "inactive" or not plan.get("price_monthly_paise"):
        raise ValueError("Pick an active paid plan.")
    b = cafe.get("billing") or {}
    details = b.get("details") or {}
    if not details.get("legal_name") or not details.get("state_code"):
        raise ValueError("Add your billing details (business name and state) first. They go on your GST invoices.")
    s = await billing_settings(db)
    amount = charge_amount(plan, float(s["billing_gst_rate"]))
    now = utcnow()

    start_at: Optional[datetime] = None
    current_paid = b.get("status") in PAID_STATES and b.get("subscription_id")
    if current_paid:
        if b.get("plan_key") == plan["key"]:
            raise ValueError("You are already on this plan.")
        current = await get_plan_by_key(db, b.get("plan_key"))
        downgrade = int(plan.get("price_monthly_paise") or 0) < int((current or {}).get("price_monthly_paise") or 0)
        period_end = as_utc(b.get("current_period_end"))
        if downgrade and period_end and period_end > now + timedelta(minutes=30):
            start_at = period_end  # a cheaper plan starts when the paid month ends
    elif b.get("status") == "trialing":
        trial_end = as_utc(b.get("trial_ends_at"))
        if trial_end and trial_end > now + timedelta(minutes=30):
            start_at = trial_end  # first charge when the trial ends, not today

    cafe_id = str(cafe["_id"])
    try:
        rp_plan = await razorpay_plan_id(db, provider, plan, amount)
        sub = await provider.create_subscription(
            rp_plan, int(start_at.timestamp()) if start_at else None, {"cafe_id": cafe_id, "plan_key": plan["key"]}
        )
    except BillingProviderError as exc:
        raise ValueError(str(exc))

    await update_billing(db, cafe_id, {
        "provider": provider.name, "pending_subscription_id": sub["id"], "pending_plan_key": plan["key"],
        "pending_starts_at": start_at, "pending_created_at": now,
    })
    await log_event(db, cafe_id, "checkout", f"Checkout opened for {plan.get('name')} at ₹{amount / 100:,.2f}/month incl. GST.")
    return {
        "provider": provider.name,
        "key_id": provider.key_id,
        "subscription_id": sub["id"],
        "short_url": sub.get("short_url"),
        "plan_key": plan["key"],
        "plan_name": plan.get("name"),
        "amount_paise": amount,
        "starts_at": start_at,
    }


async def cancel_provider_sub(provider, sub_id: Optional[str], at_cycle_end: bool) -> None:
    if not provider or not sub_id:
        return
    try:
        await provider.cancel_subscription(sub_id, at_cycle_end)
    except BillingProviderError as exc:
        logger.warning(f"Could not cancel subscription {sub_id}: {exc}")


# --------------------------------------------------------------------------- what Razorpay tells us

async def find_cafe_for(db, sub: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    sub_id = sub.get("id")
    cafe = await db.cafes.find_one({"$or": [{"billing.subscription_id": sub_id}, {"billing.pending_subscription_id": sub_id}]})
    if cafe:
        return cafe
    cafe_id = (sub.get("notes") or {}).get("cafe_id")
    return await db.cafes.find_one({"_id": oid(cafe_id)}) if cafe_id else None


async def apply_subscription(db, sub: Dict[str, Any], payment: Optional[Dict[str, Any]] = None) -> Optional[Dict[str, Any]]:
    """Brings the restaurant in line with a Razorpay subscription (from a webhook, a sync or checkout)."""
    cafe = await find_cafe_for(db, sub)
    if not cafe:
        logger.warning(f"Subscription {sub.get('id')} does not belong to any restaurant")
        return None
    cafe_id = str(cafe["_id"])
    b = cafe.get("billing") or {}
    sub_id, status = sub.get("id"), sub.get("status")
    plan_key = (sub.get("notes") or {}).get("plan_key") or b.get("pending_plan_key") or b.get("plan_key")
    provider = get_provider()
    now = utcnow()

    if b.get("pending_subscription_id") == sub_id:
        old = b.get("subscription_id")
        replacing_paid = bool(old and old != sub_id and b.get("status") in PAID_STATES)
        if status == "authenticated" and replacing_paid:
            # Mandate for the next plan is in place, but the current paid plan keeps running for now.
            if b.get("pending_starts_at") and not b.get("old_cancel_requested"):
                # A cheaper plan starts when this paid month ends: stop the current one renewing.
                await cancel_provider_sub(provider, old, at_cycle_end=True)
                await update_billing(db, cafe_id, {"old_cancel_requested": True, "pending_mandate": True, "cancel_at_period_end": True})
            else:
                await update_billing(db, cafe_id, {"pending_mandate": True})
            return await db.cafes.find_one({"_id": oid(cafe_id)})
        if status in ("authenticated", "active", "pending", "halted"):
            if old and old != sub_id and not b.get("old_cancel_requested"):
                await cancel_provider_sub(provider, old, at_cycle_end=False)
            cafe = await update_billing(db, cafe_id, {"subscription_id": sub_id, "plan_key": plan_key, "cancel_at_period_end": False},
                                        unset=["pending_subscription_id", "pending_plan_key", "pending_starts_at",
                                               "pending_created_at", "pending_mandate", "old_cancel_requested"])
            b = cafe["billing"]
            await log_event(db, cafe_id, "subscribed", f"Payment set up for the {plan_key} plan.")
        elif status in ("cancelled", "completed", "expired"):
            await update_billing(db, cafe_id, {}, unset=["pending_subscription_id", "pending_plan_key", "pending_starts_at",
                                                         "pending_created_at", "pending_mandate", "old_cancel_requested"])
            return await db.cafes.find_one({"_id": oid(cafe_id)})
        else:
            return cafe

    if b.get("subscription_id") != sub_id:
        return cafe  # an older subscription that has been replaced

    common = {
        "provider_status": status,
        "current_period_end": from_unix(sub.get("current_end")),
        "next_charge_at": from_unix(sub.get("charge_at")),
        "paid_count": int(sub.get("paid_count") or 0),
    }

    if status == "authenticated":
        changes = {**common, "mandate": True}
        if b.get("status") != "trialing":
            changes["status"] = "trialing" if as_utc(b.get("trial_ends_at")) and as_utc(b["trial_ends_at"]) > now else b.get("status", "free")
        cafe = await update_billing(db, cafe_id, changes)
    elif status == "active":
        was = b.get("status")
        await set_plan(db, cafe_id, plan_key or "free")
        cafe = await update_billing(db, cafe_id, {**common, "status": "active", "mandate": True, "ordering_paused": False},
                                    unset=["past_due_since", "grace_ends_at"])
        if was != "active":
            await log_event(db, cafe_id, "active", f"Subscription active on the {plan_key} plan.")
    elif status == "pending":
        s = await billing_settings(db)
        since = as_utc(b.get("past_due_since")) or now
        grace = as_utc(b.get("grace_ends_at")) or since + timedelta(days=int(s["billing_grace_days"]))
        cafe = await update_billing(db, cafe_id, {**common, "status": "past_due", "past_due_since": since, "grace_ends_at": grace})
        if b.get("status") != "past_due":
            await log_event(db, cafe_id, "payment_failed", "A monthly charge failed. Razorpay is retrying.", {"grace_ends_at": grace.isoformat()})
    elif status == "halted":
        await update_billing(db, cafe_id, common)
        cafe = await apply_unpaid(db, await db.cafes.find_one({"_id": oid(cafe_id)}), "Razorpay stopped retrying the failed charge.")
    elif status == "paused":
        cafe = await update_billing(db, cafe_id, {**common, "status": "paused"})
    elif status in ("cancelled", "completed", "expired"):
        if b.get("pending_subscription_id") and b.get("pending_mandate"):
            cafe = await update_billing(db, cafe_id, common)  # the next plan takes over when it starts
        else:
            await set_plan(db, cafe_id, "free")
            cafe = await update_billing(db, cafe_id, {**common, "status": "cancelled", "plan_key": "free", "mandate": False,
                                                     "ordering_paused": False, "cancel_at_period_end": False},
                                        unset=["past_due_since", "grace_ends_at"])
            await log_event(db, cafe_id, "cancelled", "Subscription ended: moved to the free plan.")
    else:
        cafe = await update_billing(db, cafe_id, common)

    if payment and payment.get("status") == "captured":
        await record_invoice(db, cafe, sub, payment, plan_key)
    return await db.cafes.find_one({"_id": oid(cafe_id)})


async def apply_unpaid(db, cafe: Dict[str, Any], reason: str) -> Dict[str, Any]:
    """What happens when a restaurant has not paid: the platform setting decides downgrade or pause."""
    cafe_id = str(cafe["_id"])
    s = await billing_settings(db)
    if s["billing_unpaid_action"] == "pause":
        updated = await update_billing(db, cafe_id, {"status": "unpaid", "ordering_paused": True})
        await log_event(db, cafe_id, "unpaid", f"{reason} Online ordering paused until the payment goes through.")
    else:
        await set_plan(db, cafe_id, "free")
        updated = await update_billing(db, cafe_id, {"status": "unpaid", "ordering_paused": False})
        await log_event(db, cafe_id, "unpaid", f"{reason} Moved to the free plan until the payment goes through.")
    return updated


# --------------------------------------------------------------------------- GST invoices

async def record_invoice(db, cafe: Dict[str, Any], sub: Dict[str, Any], payment: Dict[str, Any], plan_key: Optional[str]) -> Optional[Dict[str, Any]]:
    existing = await db.billing_invoices.find_one({"payment_id": payment["id"]})
    if existing:
        return existing
    s = await billing_settings(db)
    plan = await get_plan_by_key(db, plan_key) or {}
    b = cafe.get("billing") or {}
    details = b.get("details") or {}
    rate = float(s["billing_gst_rate"])
    seller_state = gst.state_of_gstin(s.get("billing_gstin")) or s.get("billing_state_code") or None
    buyer_state = gst.state_of_gstin(details.get("gstin")) or details.get("state_code") or None
    total = int(payment.get("amount") or 0)
    tax = gst.split_tax(total, rate, seller_state, buyer_state)
    issued = from_unix(payment.get("created_at")) or utcnow()
    doc = {
        "number": await gst.next_invoice_number(db, s.get("billing_invoice_prefix") or "HT", issued),
        "cafe_id": str(cafe["_id"]),
        "cafe_name": cafe.get("name"),
        "status": "paid",
        "issued_at": issued,
        "period_start": from_unix(sub.get("current_start")),
        "period_end": from_unix(sub.get("current_end")),
        "plan_key": plan_key,
        "description": f"{plan.get('name', plan_key)} subscription (monthly)",
        "sac_code": s.get("billing_sac_code") or "998314",
        "gst_rate": rate,
        "total_paise": total,
        **tax,
        "seller": {
            "legal_name": s.get("billing_legal_name") or "", "gstin": s.get("billing_gstin") or "",
            "address": s.get("billing_address") or "", "state_code": seller_state,
            "state_name": gst.STATES.get(seller_state or "", ""), "email": s.get("billing_support_email") or "",
        },
        "buyer": {
            "legal_name": details.get("legal_name") or cafe.get("name"), "gstin": details.get("gstin") or "",
            "address": details.get("address") or cafe.get("address") or "", "state_code": buyer_state,
            "state_name": gst.STATES.get(buyer_state or "", ""), "email": details.get("email") or cafe.get("owner_email") or "",
        },
        "provider": "razorpay",
        "payment_id": payment["id"],
        "subscription_id": sub.get("id"),
        "payment_method": payment.get("method"),
        "created_at": utcnow(),
    }
    try:
        res = await db.billing_invoices.insert_one(doc)
    except Exception:
        return await db.billing_invoices.find_one({"payment_id": payment["id"]})
    doc["_id"] = res.inserted_id
    await update_billing(db, str(cafe["_id"]), {"last_payment_at": issued, "last_payment_paise": total})
    await log_event(db, str(cafe["_id"]), "invoice", f"Paid ₹{total / 100:,.2f}. Invoice {doc['number']}.")
    return doc


# --------------------------------------------------------------------------- the periodic check

async def sweep_billing(db) -> Dict[str, int]:
    """Ends trials that ran out without a subscription and applies the unpaid rule once grace is over."""
    now = utcnow()
    done = {"trials_ended": 0, "unpaid": 0, "synced": 0}
    async for cafe in db.cafes.find({"billing.status": "trialing", "billing.trial_ends_at": {"$lte": now}}):
        b = cafe.get("billing") or {}
        if b.get("mandate") or b.get("pending_mandate"):
            # Razorpay charges at the trial's end; if its webhook is late, ask it directly.
            sub_id = b.get("subscription_id") or b.get("pending_subscription_id")
            provider = get_provider()
            if provider and sub_id and as_utc(b["trial_ends_at"]) < now - timedelta(hours=1):
                try:
                    await apply_subscription(db, await provider.fetch_subscription(sub_id))
                    done["synced"] += 1
                except BillingProviderError as exc:
                    logger.warning(f"Billing sync for {cafe['_id']} failed: {exc}")
            continue
        await end_trial(db, cafe)
        done["trials_ended"] += 1
    async for cafe in db.cafes.find({"billing.status": "past_due", "billing.grace_ends_at": {"$lte": now}}):
        await apply_unpaid(db, cafe, "The grace period for the failed payment ended.")
        done["unpaid"] += 1
    return done


async def run_billing_sweeper(db) -> None:
    import asyncio

    while True:
        try:
            await sweep_billing(db)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.error(f"Billing sweep failed: {exc}")
        await asyncio.sleep(SWEEP_INTERVAL_SECONDS)


# --------------------------------------------------------------------------- what the panels show

def billing_summary(cafe: Dict[str, Any]) -> Dict[str, Any]:
    """The small part every panel page needs (status banners, the ordering gate)."""
    b = cafe.get("billing") or {}
    return {
        "status": b.get("status") or "free",
        "plan_key": b.get("plan_key") or cafe.get("plan") or "free",
        "trial_ends_at": b.get("trial_ends_at"),
        "grace_ends_at": b.get("grace_ends_at"),
        "ordering_paused": bool(b.get("ordering_paused")),
        "next_charge_at": b.get("next_charge_at"),
        "mandate": bool(b.get("mandate") or b.get("pending_mandate")),
    }


def public_billing(cafe: Dict[str, Any]) -> Dict[str, Any]:
    b = cafe.get("billing") or {}
    return {
        **billing_summary(cafe),
        "plan": cafe.get("plan") or "free",
        "trial_used": bool(b.get("trial_used")),
        "mandate": bool(b.get("mandate")),
        "subscription_id": b.get("subscription_id"),
        "provider_status": b.get("provider_status"),
        "current_period_end": b.get("current_period_end"),
        "past_due_since": b.get("past_due_since"),
        "cancel_at_period_end": bool(b.get("cancel_at_period_end")),
        "pending_plan_key": b.get("pending_plan_key"),
        "pending_starts_at": b.get("pending_starts_at"),
        "last_payment_at": b.get("last_payment_at"),
        "last_payment_paise": b.get("last_payment_paise"),
        "details": b.get("details") or {},
    }


def public_invoice(inv: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": str(inv["_id"]),
        **{k: inv.get(k) for k in (
            "number", "cafe_id", "cafe_name", "status", "issued_at", "period_start", "period_end", "plan_key",
            "description", "sac_code", "gst_rate", "total_paise", "taxable_paise", "cgst_paise", "sgst_paise",
            "igst_paise", "tax_paise", "intra_state", "seller", "buyer", "payment_id", "payment_method",
        )},
    }
