import time
from datetime import timedelta
from typing import Any, Dict, List, Optional
from bson import ObjectId
from pymongo.errors import BulkWriteError
from app.logging import logger
from app.timeutil import IST, as_utc, month_bounds, utcnow

PLATFORM_SETTINGS_ID = "global"

DEFAULT_SETTINGS: Dict[str, Any] = {
    "platform_name": "HelloTable",
    "default_commission_rate": 5.0,
    "platform_fee_paise": 0,
    "gst_percentage": 5.0,
    "auto_expire_unpaid_mins": 20,
    "ai_waiter_enabled": True,
    "ai_upsell_enabled": True,
    "emergency_pause_orders": False,
    "require_admin_2fa": False,  # off for now; switch on in Platform Settings when wanted
    "money_model": "subscription",
    # Guests pay inside the menu on restaurants that connected their own payment gateway.
    "diner_online_payments": True,
    # Platform health and alerts
    "alert_webhook_url": "",
    "stuck_order_minutes": 15,
    "payment_verify_minutes": 10,
    "ai_daily_call_limit": 0,
    "ai_monthly_budget_inr": 0.0,
    "ai_price_input_per_m_inr": 26.0,
    "ai_price_output_per_m_inr": 210.0,
    # WhatsApp campaigns: Meta's price per marketing message (shown to restaurants as an estimate, 0 = hidden),
    # at most this many offers per guest per restaurant per week, and no sending in the quiet hours (IST).
    "campaigns_enabled": True,
    "campaign_message_cost_paise": 0,
    "campaign_weekly_cap": 2,
    "campaign_send_from_hour": 10,
    "campaign_send_until_hour": 21,
    # Diner data privacy (DPDP Act 2023)
    "privacy_mask_for_admins": True,
    "privacy_request_sla_days": 30,
    "privacy_contact_email": "",
    "privacy_officer_name": "",
    "retention_enabled": False,
    "retention_personal_months": 24,
    "retention_inactive_customer_months": 24,
    "retention_ai_chat_days": 180,
    # Subscription billing
    "billing_trial_days": 14,
    "billing_trial_plan": "pro",
    "billing_auto_trial": True,
    "billing_grace_days": 3,
    "billing_unpaid_action": "downgrade",
    "billing_gst_rate": 18.0,
    "billing_sac_code": "998314",
    "billing_invoice_prefix": "HT",
    "billing_legal_name": "",
    "billing_gstin": "",
    "billing_address": "",
    "billing_state_code": "",
    "billing_support_email": "",
}

# The plans' first wording (it promised commission rates and multi-outlet support HelloTable doesn't have). A plan
# still carrying it word for word is moved to the current wording; anything an admin rewrote is left alone.
LEGACY_PLAN_COPY: Dict[str, Dict[str, Any]] = {
    "plan_free": {"features": ["Up to 8 tables with signed QR codes", "Live kitchen board and staff call alerts",
                               "Manual UPI payment verification", "Daily sales reports"]},
    "plan_pro": {"features": ["Up to 25 tables", "AI waiter with smart upsell", "Deals and promo codes",
                              "Customer CRM with consent tracking", "Priority support"]},
    "plan_enterprise": {"badge": "Multi-Outlet", "tagline": "High-volume venues and chains with the lowest commission.",
                        "features": ["Up to 100 tables", "Everything in Growth Pro", "Lowest platform commission",
                                     "Dedicated account manager"]},
}

DEFAULT_PLANS: List[Dict[str, Any]] = [
    {
        "_id": "plan_free",
        "key": "free",
        "name": "Starter Free",
        "badge": "Starter",
        "tagline": "Launch a single outlet with QR ordering in minutes.",
        "features": [
            "QR ordering with signed table codes",
            "Live orders, kitchen display and table requests",
            "UPI and cash payments, bills and KOT printing",
            "Sales reports and order history",
        ],
        "price_monthly_paise": 0,
        "commission_rate": 5.0,
        "max_tables": 8,
        "status": "active",
    },
    {
        "_id": "plan_pro",
        "key": "pro",
        "name": "Growth Pro",
        "badge": "Most Popular",
        "tagline": "AI waiter, deals and deeper analytics for busy floors.",
        "features": [
            "Everything in Starter Free",
        ],
        "price_monthly_paise": 299900,
        "commission_rate": 3.5,
        "max_tables": 25,
        "status": "active",
    },
    {
        "_id": "plan_enterprise",
        "key": "enterprise",
        "name": "Enterprise Cloud",
        "badge": "Large venues",
        "tagline": "For large, high-volume restaurants: no limits on staff, AI or campaigns.",
        "features": [
            "Everything in Growth Pro",
        ],
        "price_monthly_paise": 799900,
        "commission_rate": 2.0,
        "max_tables": 100,
        "status": "active",
    },
]


def oid(value: str):
    return ObjectId(value) if ObjectId.is_valid(value) else value


def rupees(paise: int) -> float:
    return round((paise or 0) / 100, 2)


# --------------------------------------------------------------------------- settings

_SETTINGS_TTL_SECONDS = 10.0
_settings_cache: Dict[str, Any] = {"value": None, "expires": 0.0}


def invalidate_settings_cache() -> None:
    _settings_cache["value"] = None
    _settings_cache["expires"] = 0.0


async def get_platform_settings(db) -> Dict[str, Any]:
    now = time.monotonic()
    cached = _settings_cache["value"]
    if cached is not None and _settings_cache["expires"] > now:
        return cached
    doc = await db.platform_settings.find_one({"_id": PLATFORM_SETTINGS_ID}) or {}
    merged = {k: doc.get(k, default) for k, default in DEFAULT_SETTINGS.items()}
    _settings_cache["value"] = merged
    _settings_cache["expires"] = now + _SETTINGS_TTL_SECONDS
    return merged


async def update_platform_settings(db, updates: Dict[str, Any], actor_id: str) -> Dict[str, Any]:
    if updates:
        await db.platform_settings.update_one(
            {"_id": PLATFORM_SETTINGS_ID},
            {"$set": {**updates, "updated_at": utcnow(), "updated_by": actor_id}},
            upsert=True,
        )
    invalidate_settings_cache()
    return await get_platform_settings(db)


async def ordering_paused(db) -> bool:
    return bool((await get_platform_settings(db)).get("emergency_pause_orders"))


# --------------------------------------------------------------------------- plans

def serialize_plan(doc: Dict[str, Any], cafes_count: int = 0) -> Dict[str, Any]:
    paise = int(doc.get("price_monthly_paise", 0))
    return {
        "id": str(doc["_id"]),
        "key": doc.get("key", str(doc["_id"]).replace("plan_", "")),
        "name": doc.get("name", ""),
        "badge": doc.get("badge", ""),
        "tagline": doc.get("tagline", ""),
        "features": list(doc.get("features", [])),
        "price_monthly": rupees(paise),
        "price_monthly_paise": paise,
        "commission_rate": float(doc.get("commission_rate", DEFAULT_SETTINGS["default_commission_rate"])),
        "max_tables": int(doc.get("max_tables", 8)),
        "status": doc.get("status", "active"),
        "cafes_count": cafes_count,
        "entitlements": _entitlements(doc),
    }


def _entitlements(doc: Dict[str, Any]) -> Dict[str, Any]:
    from app.modules.platform.entitlements import plan_entitlements

    return plan_entitlements(doc)


async def plan_cafe_counts(db) -> Dict[str, int]:
    rows = await db.cafes.aggregate([{"$group": {"_id": "$plan", "n": {"$sum": 1}}}]).to_list(length=None)
    return {str(r["_id"] or "free"): int(r["n"]) for r in rows}


async def list_plans(db) -> List[Dict[str, Any]]:
    plans = await db.plans.find({}).to_list(length=50)
    counts = await plan_cafe_counts(db)
    order = {"free": 0, "pro": 1, "enterprise": 2}
    plans.sort(key=lambda p: (order.get(p.get("key"), 99), p.get("name", "")))
    return [serialize_plan(p, counts.get(p.get("key"), 0)) for p in plans]


async def get_plan_by_key(db, key: Optional[str]) -> Optional[Dict[str, Any]]:
    return await db.plans.find_one({"key": (key or "free").lower().strip()})


async def resolve_commission_rate(db, plan_key: Optional[str]) -> float:
    plan = await get_plan_by_key(db, plan_key)
    if plan is not None and "commission_rate" in plan:
        return float(plan["commission_rate"])
    return float((await get_platform_settings(db))["default_commission_rate"])


async def table_limit_for_plan(db, plan_key: Optional[str]) -> Optional[int]:
    plan = await get_plan_by_key(db, plan_key)
    return int(plan["max_tables"]) if plan and plan.get("max_tables") else None


# --------------------------------------------------------------------------- audit trail

async def audit(db, actor, action: str, target_type: str, target_id: str, meta: Optional[Dict[str, Any]] = None) -> None:
    """Best-effort audit record for sensitive operations; never blocks the request."""
    try:
        await db.audit_logs.insert_one({
            "actor_id": getattr(actor, "id", None),
            "actor_email": getattr(actor, "email", None),
            "actor_role": getattr(getattr(actor, "role", None), "value", None),
            # The restaurant the actor works for (None for platform admins), so a restaurant can see its own trail.
            "cafe_id": getattr(actor, "cafe_id", None),
            "action": action,
            "target_type": target_type,
            "target_id": str(target_id),
            "meta": meta or {},
            "created_at": utcnow(),
        })
    except Exception as exc:
        logger.warning(f"Audit log write failed for {action}: {exc}")


# --------------------------------------------------------------------------- settlements

def current_period(now=None) -> str:
    local = (as_utc(now) or utcnow()).astimezone(IST)
    return f"{local.year:04d}-{local.month:02d}"


def previous_period(period: str) -> str:
    year, month = map(int, period.split("-"))
    return f"{year - 1:04d}-12" if month == 1 else f"{year:04d}-{month - 1:02d}"


def _cycle_label(period: str) -> str:
    start, end = month_bounds(*map(int, period.split("-")))
    first = start.astimezone(IST)
    last = end.astimezone(IST) - timedelta(days=1)
    return f"{first.strftime('%d %b')} - {last.strftime('%d %b %Y')}"


def serialize_settlement(doc: Dict[str, Any]) -> Dict[str, Any]:
    settled_at = as_utc(doc.get("settled_at"))
    return {
        "id": str(doc["_id"]),
        "cafe_id": doc["cafe_id"],
        "cafe_name": doc.get("cafe_name", ""),
        "period": doc["period"],
        "cycle_period": _cycle_label(doc["period"]),
        "orders_count": int(doc.get("orders_count", 0)),
        "gross_paise": int(doc.get("gross_paise", 0)),
        "commission_rate": float(doc.get("commission_rate", 0.0)),
        "commission_paise": int(doc.get("commission_paise", 0)),
        "gateway_fee_paise": int(doc.get("gateway_fee_paise", 0)),
        "net_payable_paise": int(doc.get("net_payable_paise", 0)),
        "status": doc.get("status", "pending"),
        "utr": doc.get("utr"),
        "settled_at": settled_at,
        "settled_by": doc.get("settled_by"),
        "payout_date": f"Paid on {settled_at.astimezone(IST).strftime('%d/%m/%Y')}" if settled_at else None,
        "payout_method": doc.get("payout_method") or "manual",
        "transfers_processed": int(doc.get("transfers_processed", 0)),
        "transfers_failed": int(doc.get("transfers_failed", 0)),
    }


_SETTLEMENT_REFRESH_SECONDS = 30.0
_last_settlement_refresh: Dict[str, float] = {}


async def ensure_settlements(db, periods: List[str], force: bool = False) -> None:
    """
    Per-restaurant monthly payout rows, built from the online payments that went through the platform
    (the `gateway_payments` ledger): gross collected, commission kept, Razorpay's fee and the share
    transferred to the restaurant by Razorpay Route. A row is settled by itself once every transfer in it
    has been processed. Settled rows are never rewritten. Payments a diner made straight to the restaurant
    (its own UPI, cash) never pass through the platform, so they carry no commission and no payout.
    Reads are throttled per period (admin screens poll) unless `force` is set.
    """
    for period in periods:
        now_mono = time.monotonic()
        if not force and now_mono - _last_settlement_refresh.get(period, -1e9) < _SETTLEMENT_REFRESH_SECONDS:
            continue
        _last_settlement_refresh[period] = now_mono

        rows = await db.gateway_payments.aggregate([
            {"$match": {"status": "captured", "period": period}},
            {"$group": {
                "_id": "$cafe_id",
                "gross": {"$sum": "$amount_paise"},
                "commission": {"$sum": "$commission_paise"},
                "transfer": {"$sum": "$transfer_paise"},
                "fees": {"$sum": "$fee_paise"},
                "orders": {"$sum": 1},
                "processed": {"$sum": {"$cond": [{"$eq": ["$transfer_status", "processed"]}, 1, 0]}},
                "failed": {"$sum": {"$cond": [{"$in": ["$transfer_status", ["failed", "reversed"]]}, 1, 0]}},
                "name": {"$last": "$cafe_name"},
            }},
        ]).to_list(length=None)
        if not rows:
            continue

        existing = {
            d["cafe_id"]: d
            for d in await db.settlements.find({"period": period}).to_list(length=len(rows) + 1000)
        }
        new_rows: List[Dict[str, Any]] = []
        for row in rows:
            gross = int(row["gross"])
            commission = int(row["commission"])
            numbers = {
                "cafe_name": row.get("name") or "",
                "orders_count": int(row["orders"]),
                "gross_paise": gross,
                "commission_rate": round(commission * 100 / gross, 2) if gross else 0.0,
                "commission_paise": commission,
                "gateway_fee_paise": int(row["fees"]),
                "net_payable_paise": int(row["transfer"]),
                "transfers_processed": int(row["processed"]),
                "transfers_failed": int(row["failed"]),
                "payout_method": "razorpay_route",
            }
            all_moved = int(row["processed"]) == int(row["orders"])
            current = existing.get(row["_id"])
            if current is None:
                new_rows.append({
                    "cafe_id": row["_id"], "period": period, "utr": None, "created_at": utcnow(), "updated_at": utcnow(),
                    **numbers,
                    **({"status": "settled", "settled_at": utcnow(), "settled_by": "Razorpay Route"} if all_moved else {"status": "pending"}),
                })
            elif current.get("status") != "settled":
                changes = {k: v for k, v in numbers.items() if current.get(k) != v}
                if all_moved:
                    changes.update({"status": "settled", "settled_at": utcnow(), "settled_by": "Razorpay Route"})
                if changes:
                    await db.settlements.update_one(
                        {"_id": current["_id"], "status": {"$ne": "settled"}},
                        {"$set": {**changes, "updated_at": utcnow()}},
                    )
        if new_rows:
            try:
                await db.settlements.insert_many(new_rows, ordered=False)
            except BulkWriteError as exc:
                # A concurrent worker created the same row first; the unique (cafe, period) index kept it single.
                logger.debug(f"Settlement refresh raced for {period}: {len(exc.details.get('writeErrors', []))} skipped")


async def settle_settlement(db, settlement_id: str, utr: str, actor) -> Optional[Dict[str, Any]]:
    """Atomically moves a pending settlement to settled. Returns None if it was not pending."""
    from pymongo import ReturnDocument
    return await db.settlements.find_one_and_update(
        {"_id": oid(settlement_id), "status": {"$ne": "settled"}},
        {"$set": {
            "status": "settled", "utr": utr, "settled_at": utcnow(),
            "settled_by": getattr(actor, "email", None) or getattr(actor, "id", None),
        }},
        return_document=ReturnDocument.AFTER,
    )


# --------------------------------------------------------------------------- AI conversations

async def record_ai_conversation(db, entry: Dict[str, Any]) -> None:
    try:
        await db.ai_conversations.insert_one({**entry, "created_at": utcnow()})
    except Exception as exc:
        logger.warning(f"Failed to persist AI conversation log: {exc}")
