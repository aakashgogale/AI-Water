import hashlib
import html
import json
from datetime import timedelta
from typing import Any, Dict, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError
from app.config import settings
from app.database import get_database
from app.logging import logger
from app.modules.auth_tenancy.dependencies import check_admin_permission, get_current_user, require_admin
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.billing import gst
from app.modules.billing.razorpay import BillingProviderError, get_provider
from app.modules.billing.service import (
    PAID_STATES,
    apply_subscription,
    apply_unpaid,
    billing_settings,
    charge_amount,
    create_checkout,
    log_event,
    oid,
    public_billing,
    public_invoice,
    set_plan,
    start_trial,
    update_billing,
)
from app.modules.platform.service import audit, get_plan_by_key, list_plans
from app.timeutil import IST, as_utc, utcnow

router = APIRouter(prefix="/v1", tags=["Subscription billing"])


class PlanChoice(BaseModel):
    plan_key: str = Field(min_length=1, max_length=40)


class BillingDetails(BaseModel):
    legal_name: str = Field(min_length=2, max_length=120)
    gstin: Optional[str] = Field(default=None, max_length=15)
    address: str = Field(min_length=5, max_length=300)
    state_code: str = Field(min_length=2, max_length=2)
    email: Optional[str] = Field(default=None, max_length=254)
    phone: Optional[str] = Field(default=None, max_length=20)


class CheckoutResult(BaseModel):
    razorpay_payment_id: str = Field(max_length=64)
    razorpay_subscription_id: str = Field(max_length=64)
    razorpay_signature: str = Field(max_length=256)


class AdminTrial(BaseModel):
    plan_key: Optional[str] = Field(default=None, max_length=40)
    days: Optional[int] = Field(default=None, ge=1, le=90)


class AdminCancel(BaseModel):
    at_cycle_end: bool = True


class RestoreOrdering(BaseModel):
    days: int = Field(default=3, ge=1, le=30)


def owner_only(user: StaffUserResponse = Depends(get_current_user)) -> StaffUserResponse:
    if user.role != UserRole.OWNER:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the restaurant owner can manage the plan and billing.")
    return user


async def _cafe(db, cafe_id: str) -> Dict[str, Any]:
    cafe = await db.cafes.find_one({"_id": oid(cafe_id)})
    if not cafe:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Restaurant not found")
    return cafe


def _bad(exc: Exception) -> HTTPException:
    return HTTPException(status.HTTP_400_BAD_REQUEST, str(exc))


async def _plans_with_prices(db) -> list:
    s = await billing_settings(db)
    rate = float(s["billing_gst_rate"])
    plans = []
    for p in await list_plans(db):
        if p.get("status") == "inactive":
            continue
        plans.append({
            "key": p["key"], "name": p["name"], "badge": p.get("badge"), "tagline": p.get("tagline"),
            "features": p.get("features", []), "max_tables": p.get("max_tables"), "commission_rate": p.get("commission_rate"),
            "entitlements": p.get("entitlements") or {},
            "price_paise": int(p.get("price_monthly_paise") or 0),
            "price_with_gst_paise": charge_amount({"price_monthly_paise": p.get("price_monthly_paise")}, rate),
        })
    return plans


# =========================================================================== restaurant owner

VALUE_DAYS = 30


async def _value_snapshot(db, cafe_id: str) -> Dict[str, Any]:
    """
    The restaurant's own last 30 days, for the plans page: what it sells, its average bill (so a plan's price can
    be read as "N extra orders a month"), the guests it could reach on WhatsApp, and how full its plan's limits are.
    """
    from app.modules.platform.entitlements import entitlements_for, usage_for

    since = utcnow() - timedelta(days=VALUE_DAYS)
    rows = await db.orders.aggregate([
        {"$match": {"cafe_id": cafe_id, "created_at": {"$gte": since}, "order_status": {"$nin": ["cancelled", "expired"]}}},
        {"$group": {"_id": None, "orders": {"$sum": 1}, "revenue": {"$sum": "$total_paise"},
                    "phones": {"$addToSet": "$customer_phone"}}},
    ]).to_list(length=1)
    agg = rows[0] if rows else {"orders": 0, "revenue": 0, "phones": []}
    consent_rows = await db.consents.aggregate([
        {"$match": {"cafe_id": cafe_id}},
        {"$sort": {"timestamp": -1}},
        {"$group": {"_id": "$phone", "yes": {"$first": "$marketing_consent"}}},
        {"$match": {"yes": True}},
        {"$count": "n"},
    ]).to_list(length=1)
    _, ent = await entitlements_for(db, cafe_id)
    usage = await usage_for(db, cafe_id)
    orders = int(agg["orders"])
    return {
        "days": VALUE_DAYS,
        "orders": orders,
        "revenue_paise": int(agg["revenue"] or 0),
        "avg_order_paise": int(agg["revenue"] or 0) // orders if orders else 0,
        "guests_with_phone": len([p for p in agg["phones"] if p]),
        "guests_opted_in": int(consent_rows[0]["n"]) if consent_rows else 0,
        "tables_used": usage["active_tables"],
        "tables_limit": int(ent.get("max_tables") or 0),
        "staff_used": usage["staff"],
        "staff_limit": int(ent.get("max_staff") or 0),
    }


@router.get("/billing/me")
async def my_billing(user: StaffUserResponse = Depends(owner_only), db=Depends(get_database)):
    cafe = await _cafe(db, user.cafe_id)
    s = await billing_settings(db)
    invoices = await db.billing_invoices.find({"cafe_id": user.cafe_id}).sort("issued_at", -1).to_list(length=24)
    provider = get_provider()
    from app.modules.money.service import money_view
    from app.modules.platform.service import get_platform_settings

    return {
        "billing": public_billing(cafe),
        "money": money_view(cafe, await get_platform_settings(db)),
        "plans": await _plans_with_prices(db),
        "invoices": [public_invoice(i) for i in invoices],
        "online_billing": provider is not None,
        "gst_rate": float(s["billing_gst_rate"]),
        "trial_days": int(s["billing_trial_days"]),
        "trial_plan": s["billing_trial_plan"],
        "grace_days": int(s["billing_grace_days"]),
        "unpaid_action": s["billing_unpaid_action"],
        "states": [{"code": c, "name": n} for c, n in sorted(gst.STATES.items(), key=lambda x: x[1])],
        "cafe": {"name": cafe.get("name"), "email": cafe.get("owner_email"), "phone": cafe.get("phone"), "gstin": cafe.get("gstin"), "address": cafe.get("address")},
        "value": await _value_snapshot(db, user.cafe_id),
    }


@router.put("/billing/details")
async def save_billing_details(data: BillingDetails, user: StaffUserResponse = Depends(owner_only), db=Depends(get_database)):
    details = data.model_dump()
    details["gstin"] = (details.get("gstin") or "").strip().upper() or None
    if details["state_code"] not in gst.STATES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Pick your state from the list.")
    if details["gstin"]:
        if not gst.valid_gstin(details["gstin"]):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "That GSTIN does not look right (15 characters, like 29ABCDE1234F1Z5).")
        if details["gstin"][:2] != details["state_code"]:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "The state does not match your GSTIN's state code.")
    cafe = await update_billing(db, user.cafe_id, {"details": details})
    return public_billing(cafe)


@router.post("/billing/trial")
async def start_my_trial(data: PlanChoice, user: StaffUserResponse = Depends(owner_only), db=Depends(get_database)):
    cafe = await _cafe(db, user.cafe_id)
    if (cafe.get("billing") or {}).get("trial_used"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Your restaurant has already used its free trial.")
    try:
        cafe = await start_trial(db, cafe, plan_key=data.plan_key, by="started by the owner")
    except ValueError as exc:
        raise _bad(exc)
    return public_billing(cafe)


@router.post("/billing/checkout")
async def start_checkout(data: PlanChoice, user: StaffUserResponse = Depends(owner_only), db=Depends(get_database)):
    cafe = await _cafe(db, user.cafe_id)
    try:
        checkout = await create_checkout(db, cafe, data.plan_key.lower())
    except ValueError as exc:
        raise _bad(exc)
    details = (cafe.get("billing") or {}).get("details") or {}
    return {
        **checkout,
        "name": cafe.get("name"),
        "prefill": {"name": details.get("legal_name") or cafe.get("name"), "email": details.get("email") or cafe.get("owner_email"),
                    "contact": details.get("phone") or cafe.get("phone")},
    }


@router.post("/billing/verify")
async def verify_checkout(data: CheckoutResult, user: StaffUserResponse = Depends(owner_only), db=Depends(get_database)):
    """Called right after Razorpay Checkout succeeds, so the panel updates without waiting for the webhook."""
    provider = get_provider()
    if provider is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Online billing is not set up on this server.")
    if not provider.verify_checkout(data.razorpay_payment_id, data.razorpay_subscription_id, data.razorpay_signature):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The payment confirmation did not check out. If money was taken, it will show up within a few minutes.")
    cafe = await _cafe(db, user.cafe_id)
    b = cafe.get("billing") or {}
    if data.razorpay_subscription_id not in (b.get("pending_subscription_id"), b.get("subscription_id")):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This payment is for a different checkout.")
    try:
        sub = await provider.fetch_subscription(data.razorpay_subscription_id)
    except BillingProviderError as exc:
        raise _bad(exc)
    cafe = await apply_subscription(db, sub)
    return public_billing(cafe or await _cafe(db, user.cafe_id))


@router.post("/billing/cancel")
async def cancel_my_subscription(user: StaffUserResponse = Depends(owner_only), db=Depends(get_database)):
    """Stops renewing: the plan runs to the end of the paid month, then the restaurant moves to free."""
    cafe = await _cafe(db, user.cafe_id)
    b = cafe.get("billing") or {}
    if not b.get("subscription_id") or b.get("status") not in PAID_STATES | {"trialing"}:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "There is no subscription to cancel.")
    provider = get_provider()
    if provider is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Online billing is not set up on this server.")
    at_end = b.get("status") in PAID_STATES
    try:
        await provider.cancel_subscription(b["subscription_id"], at_cycle_end=at_end)
    except BillingProviderError as exc:
        raise _bad(exc)
    cafe = await update_billing(db, user.cafe_id, {"cancel_at_period_end": at_end, "mandate": at_end and b.get("mandate", False)})
    await log_event(db, user.cafe_id, "cancel_requested", "Owner cancelled: no further charges." + (" The plan runs to the end of the paid month." if at_end else ""))
    return public_billing(cafe)


@router.get("/billing/invoices")
async def my_invoices(user: StaffUserResponse = Depends(owner_only), db=Depends(get_database)):
    rows = await db.billing_invoices.find({"cafe_id": user.cafe_id}).sort("issued_at", -1).to_list(length=200)
    return [public_invoice(i) for i in rows]


def _money(paise: Optional[int]) -> str:
    return f"₹{(paise or 0) / 100:,.2f}"


def _date(value) -> str:
    d = as_utc(value)
    return d.astimezone(IST).strftime("%d %b %Y") if d else "—"


def invoice_html(inv: Dict[str, Any]) -> str:
    e = lambda v: html.escape(str(v or ""))  # noqa: E731
    seller, buyer = inv.get("seller") or {}, inv.get("buyer") or {}
    rows = []
    if inv.get("intra_state", True):
        half = (inv.get("gst_rate") or 0) / 2
        rows.append(f"<tr><td>CGST @ {half:g}%</td><td class='r'>{_money(inv.get('cgst_paise'))}</td></tr>")
        rows.append(f"<tr><td>SGST @ {half:g}%</td><td class='r'>{_money(inv.get('sgst_paise'))}</td></tr>")
    else:
        rows.append(f"<tr><td>IGST @ {inv.get('gst_rate'):g}%</td><td class='r'>{_money(inv.get('igst_paise'))}</td></tr>")
    place = f"{buyer.get('state_name') or seller.get('state_name') or '—'} ({buyer.get('state_code') or seller.get('state_code') or '—'})"
    return f"""<!doctype html><html><head><meta charset="utf-8"><title>Tax invoice {e(inv.get('number'))}</title>
<style>
body{{font:14px/1.45 -apple-system,Segoe UI,Roboto,sans-serif;color:#111;max-width:780px;margin:32px auto;padding:0 20px}}
h1{{font-size:22px;margin:0}} .muted{{color:#666}} .grid{{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin:24px 0}}
table{{width:100%;border-collapse:collapse;margin-top:12px}} td,th{{padding:8px 10px;border-bottom:1px solid #e5e5e5;text-align:left;vertical-align:top}}
th{{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#666}} .r{{text-align:right}} .tot td{{font-weight:700;font-size:16px;border-top:2px solid #111}}
.box{{border:1px solid #e5e5e5;border-radius:10px;padding:14px}} .paid{{display:inline-block;padding:3px 10px;border-radius:99px;background:#e7f6ec;color:#16723a;font-weight:600;font-size:12px}}
@media print{{body{{margin:0}} button{{display:none}}}}
</style></head><body>
<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px">
  <div><h1>Tax Invoice</h1><p class="muted">Invoice no. <b>{e(inv.get('number'))}</b> · Date {_date(inv.get('issued_at'))}</p></div>
  <span class="paid">PAID</span>
</div>
<div class="grid">
  <div class="box"><p class="muted">From</p><b>{e(seller.get('legal_name') or 'HelloTable')}</b><br>{e(seller.get('address'))}<br>
  {'GSTIN: ' + e(seller.get('gstin')) + '<br>' if seller.get('gstin') else ''}State: {e(seller.get('state_name'))} {('(' + e(seller.get('state_code')) + ')') if seller.get('state_code') else ''}</div>
  <div class="box"><p class="muted">Billed to</p><b>{e(buyer.get('legal_name'))}</b><br>{e(buyer.get('address'))}<br>
  {'GSTIN: ' + e(buyer.get('gstin')) + '<br>' if buyer.get('gstin') else 'Unregistered (no GSTIN)<br>'}State: {e(buyer.get('state_name'))} {('(' + e(buyer.get('state_code')) + ')') if buyer.get('state_code') else ''}</div>
</div>
<p class="muted">Place of supply: {e(place)} · Service period: {_date(inv.get('period_start'))} to {_date(inv.get('period_end'))}</p>
<table>
<tr><th>Description</th><th>SAC</th><th class="r">Taxable value</th></tr>
<tr><td>{e(inv.get('description'))}</td><td>{e(inv.get('sac_code'))}</td><td class="r">{_money(inv.get('taxable_paise'))}</td></tr>
</table>
<table>
<tr><td>Taxable value</td><td class="r">{_money(inv.get('taxable_paise'))}</td></tr>
{''.join(rows)}
<tr class="tot"><td>Total (paid)</td><td class="r">{_money(inv.get('total_paise'))}</td></tr>
</table>
<p class="muted" style="margin-top:20px">Paid by {e(inv.get('payment_method') or 'online payment')} through Razorpay · Payment ID {e(inv.get('payment_id'))}<br>
Tax is not payable on reverse charge. This is a computer-generated invoice and needs no signature.</p>
<button onclick="window.print()" style="margin-top:12px;padding:8px 16px;border-radius:8px;border:1px solid #ccc;background:#fff;cursor:pointer">Print / Save as PDF</button>
</body></html>"""


@router.get("/billing/invoices/{invoice_id}/print", response_class=HTMLResponse)
async def print_invoice(invoice_id: str, user: StaffUserResponse = Depends(get_current_user), db=Depends(get_database)):
    inv = await db.billing_invoices.find_one({"_id": oid(invoice_id)})
    if user.role == UserRole.PLATFORM_ADMIN:
        check_admin_permission(user, "billing.view")
    elif user.role != UserRole.OWNER or (inv and inv.get("cafe_id") != user.cafe_id):
        inv = None
    if not inv:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Invoice not found")
    return HTMLResponse(invoice_html(inv))


# =========================================================================== Razorpay webhook

@router.post("/billing/webhooks/razorpay")
async def razorpay_webhook(request: Request, db=Depends(get_database)):
    """
    Razorpay calls this for every subscription event. Set it up in Razorpay Dashboard → Webhooks with the
    subscription.* events and the same secret as RAZORPAY_WEBHOOK_SECRET.
    """
    body = await request.body()
    provider = get_provider()
    if provider is None or not provider.verify_webhook(body, request.headers.get("x-razorpay-signature", "")):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid signature")
    event_id = request.headers.get("x-razorpay-event-id") or hashlib.sha256(body).hexdigest()
    try:
        data = json.loads(body)
    except ValueError:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid JSON")
    event = data.get("event", "")
    try:
        await db.billing_webhook_events.insert_one({"_id": event_id, "event": event, "received_at": utcnow(), "processed": False})
    except DuplicateKeyError:
        return {"ok": True, "duplicate": True}  # Razorpay retries deliveries; each event is applied once

    payload = data.get("payload") or {}
    sub = (payload.get("subscription") or {}).get("entity")
    payment = (payload.get("payment") or {}).get("entity")
    transfer = (payload.get("transfer") or {}).get("entity")
    result: Dict[str, Any] = {"processed": True}
    try:
        if sub:
            cafe = await apply_subscription(db, sub, payment if event == "subscription.charged" else None)
            result["cafe_id"] = str(cafe["_id"]) if cafe else None
        elif payment and event in ("payment.captured", "payment.failed", "order.paid"):
            from app.modules.money.service import record_capture

            order = await record_capture(db, payment)
            result["cafe_id"] = order.get("cafe_id") if order else None
        elif transfer and event.startswith("transfer."):
            from app.modules.money.service import record_transfer

            await record_transfer(db, transfer)
    except Exception as exc:  # keep the event so an admin can see what failed; Razorpay will not retry a 200
        logger.error(f"Razorpay webhook {event} failed: {exc}")
        result = {"processed": False, "error": str(exc)[:300]}
    await db.billing_webhook_events.update_one({"_id": event_id}, {"$set": result})
    return {"ok": True}


# =========================================================================== platform admins

@router.get("/admin/billing/overview")
async def billing_overview(request: Request, user: StaffUserResponse = Depends(require_admin("billing.view")), db=Depends(get_database)):
    s = await billing_settings(db)
    counts: Dict[str, int] = {}
    mrr = 0
    soon = utcnow() + timedelta(days=7)
    trials_ending = 0
    plans = {p["key"]: p for p in await db.plans.find({}).to_list(length=50)}
    async for c in db.cafes.find({"platform_status": "approved"}, {"billing": 1, "plan": 1}):
        b = c.get("billing") or {}
        st = b.get("status") or "free"
        counts[st] = counts.get(st, 0) + 1
        if st in PAID_STATES:
            mrr += int((plans.get(b.get("plan_key") or c.get("plan")) or {}).get("price_monthly_paise") or 0)
        if st == "trialing" and as_utc(b.get("trial_ends_at")) and as_utc(b["trial_ends_at"]) <= soon:
            trials_ending += 1
    month_start = utcnow().astimezone(IST).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    collected = 0
    async for inv in db.billing_invoices.find({"issued_at": {"$gte": month_start}}, {"total_paise": 1}):
        collected += int(inv.get("total_paise") or 0)
    last_hook = await db.billing_webhook_events.find_one({}, sort=[("received_at", -1)])
    failed_hooks = await db.billing_webhook_events.count_documents({"processed": False})
    provider = get_provider()
    return {
        "counts": counts,
        "mrr_paise": mrr,
        "collected_this_month_paise": collected,
        "trials_ending_7d": trials_ending,
        "provider": {
            "name": "razorpay",
            "configured": provider is not None,
            "webhook_secret_set": bool(settings.RAZORPAY_WEBHOOK_SECRET or getattr(provider, "_webhook_secret", "")),
            "mode": ("test" if (settings.RAZORPAY_KEY_ID or "").startswith("rzp_test") else "live") if settings.RAZORPAY_KEY_ID else None,
            "webhook_url": str(request.base_url).rstrip("/") + "/v1/billing/webhooks/razorpay",
            "last_webhook_at": (last_hook or {}).get("received_at"),
            "last_webhook_event": (last_hook or {}).get("event"),
            "failed_webhooks": failed_hooks,
        },
        "settings": s,
        "states": [{"code": c, "name": n} for c, n in sorted(gst.STATES.items(), key=lambda x: x[1])],
    }


@router.get("/admin/billing/cafes")
async def billing_cafes(
    status_filter: Optional[str] = Query(default=None, alias="status", max_length=20),
    user: StaffUserResponse = Depends(require_admin("billing.view")),
    db=Depends(get_database),
):
    query: Dict[str, Any] = {"platform_status": {"$in": ["approved", "suspended"]}}
    if status_filter == "free":
        query["$or"] = [{"billing.status": "free"}, {"billing.status": {"$exists": False}}]
    elif status_filter:
        query["billing.status"] = status_filter
    rows = await db.cafes.find(query, {"name": 1, "plan": 1, "billing": 1, "owner_email": 1, "city": 1, "platform_status": 1}).sort("name", 1).to_list(length=1000)
    return [
        {"id": str(c["_id"]), "name": c.get("name"), "owner_email": c.get("owner_email"), "city": c.get("city"),
         "platform_status": c.get("platform_status"), **public_billing(c)}
        for c in rows
    ]


@router.get("/admin/billing/cafes/{cafe_id}")
async def billing_cafe_detail(cafe_id: str, user: StaffUserResponse = Depends(require_admin("billing.view")), db=Depends(get_database)):
    cafe = await _cafe(db, cafe_id)
    activity = await db.billing_activity.find({"cafe_id": cafe_id}).sort("created_at", -1).to_list(length=50)
    invoices = await db.billing_invoices.find({"cafe_id": cafe_id}).sort("issued_at", -1).to_list(length=50)
    return {
        "id": cafe_id, "name": cafe.get("name"), "owner_email": cafe.get("owner_email"), **public_billing(cafe),
        "activity": [{"kind": a.get("kind"), "message": a.get("message"), "created_at": a.get("created_at")} for a in activity],
        "invoices": [public_invoice(i) for i in invoices],
    }


async def _admin_result(db, cafe_id: str) -> Dict[str, Any]:
    cafe = await _cafe(db, cafe_id)
    return {"id": cafe_id, "name": cafe.get("name"), "owner_email": cafe.get("owner_email"), **public_billing(cafe)}


@router.post("/admin/billing/cafes/{cafe_id}/trial")
async def admin_start_trial(cafe_id: str, data: AdminTrial, user: StaffUserResponse = Depends(require_admin("billing.manage")), db=Depends(get_database)):
    """Starts a trial, or gives more days to one that is running."""
    cafe = await _cafe(db, cafe_id)
    b = cafe.get("billing") or {}
    if b.get("status") == "trialing" and data.days and not data.plan_key:
        ends = max(as_utc(b.get("trial_ends_at")) or utcnow(), utcnow()) + timedelta(days=data.days)
        await update_billing(db, cafe_id, {"trial_ends_at": ends})
        await log_event(db, cafe_id, "trial", f"Trial extended by {data.days} days by {user.email}.")
    else:
        try:
            await start_trial(db, cafe, plan_key=data.plan_key, days=data.days, by=f"by {user.email}")
        except ValueError as exc:
            raise _bad(exc)
    await audit(db, user, "billing.trial", "cafe", cafe_id, data.model_dump())
    return await _admin_result(db, cafe_id)


@router.post("/admin/billing/cafes/{cafe_id}/manual-plan")
async def admin_manual_plan(cafe_id: str, data: PlanChoice, user: StaffUserResponse = Depends(require_admin("billing.manage")), db=Depends(get_database)):
    """Puts a restaurant on a plan without charging (a deal agreed offline, a partner, or back to free)."""
    cafe = await _cafe(db, cafe_id)
    b = cafe.get("billing") or {}
    if b.get("status") in PAID_STATES and b.get("subscription_id"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This restaurant pays through a subscription. Cancel it first.")
    plan_key = data.plan_key.lower()
    if not await get_plan_by_key(db, plan_key):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown plan")
    await set_plan(db, cafe_id, plan_key)
    await update_billing(db, cafe_id, {"status": "free" if plan_key == "free" else "manual", "plan_key": plan_key, "ordering_paused": False},
                         unset=["past_due_since", "grace_ends_at"])
    await log_event(db, cafe_id, "manual", f"Put on the {plan_key} plan without billing by {user.email}.")
    await audit(db, user, "billing.manual_plan", "cafe", cafe_id, {"plan_key": plan_key})
    return await _admin_result(db, cafe_id)


async def _provider_action(db, cafe_id: str, fn_name: str, *args) -> Dict[str, Any]:
    cafe = await _cafe(db, cafe_id)
    sub_id = (cafe.get("billing") or {}).get("subscription_id")
    provider = get_provider()
    if not sub_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This restaurant has no subscription.")
    if provider is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Online billing is not set up on this server.")
    try:
        sub = await getattr(provider, fn_name)(sub_id, *args)
    except BillingProviderError as exc:
        raise _bad(exc)
    await apply_subscription(db, sub)
    return sub


@router.post("/admin/billing/cafes/{cafe_id}/cancel")
async def admin_cancel(cafe_id: str, data: AdminCancel, user: StaffUserResponse = Depends(require_admin("billing.manage")), db=Depends(get_database)):
    await _provider_action(db, cafe_id, "cancel_subscription", data.at_cycle_end)
    if data.at_cycle_end:
        await update_billing(db, cafe_id, {"cancel_at_period_end": True})
    await log_event(db, cafe_id, "cancel_requested", f"Cancelled by {user.email}" + (" at the end of the paid month." if data.at_cycle_end else " now."))
    await audit(db, user, "billing.cancel", "cafe", cafe_id, data.model_dump())
    return await _admin_result(db, cafe_id)


@router.post("/admin/billing/cafes/{cafe_id}/pause")
async def admin_pause(cafe_id: str, user: StaffUserResponse = Depends(require_admin("billing.manage")), db=Depends(get_database)):
    await _provider_action(db, cafe_id, "pause_subscription")
    await log_event(db, cafe_id, "paused", f"Billing paused by {user.email}.")
    await audit(db, user, "billing.pause", "cafe", cafe_id)
    return await _admin_result(db, cafe_id)


@router.post("/admin/billing/cafes/{cafe_id}/resume")
async def admin_resume(cafe_id: str, user: StaffUserResponse = Depends(require_admin("billing.manage")), db=Depends(get_database)):
    await _provider_action(db, cafe_id, "resume_subscription")
    await log_event(db, cafe_id, "resumed", f"Billing resumed by {user.email}.")
    await audit(db, user, "billing.resume", "cafe", cafe_id)
    return await _admin_result(db, cafe_id)


@router.post("/admin/billing/cafes/{cafe_id}/sync")
async def admin_sync(cafe_id: str, user: StaffUserResponse = Depends(require_admin("billing.view")), db=Depends(get_database)):
    """Reads the subscription from Razorpay again, e.g. if a webhook was missed."""
    cafe = await _cafe(db, cafe_id)
    b = cafe.get("billing") or {}
    provider = get_provider()
    if provider is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Online billing is not set up on this server.")
    for sub_id in filter(None, {b.get("pending_subscription_id"), b.get("subscription_id")}):
        try:
            await apply_subscription(db, await provider.fetch_subscription(sub_id))
        except BillingProviderError as exc:
            raise _bad(exc)
    return await _admin_result(db, cafe_id)


@router.post("/admin/billing/cafes/{cafe_id}/restore-ordering")
async def admin_restore_ordering(cafe_id: str, data: RestoreOrdering, user: StaffUserResponse = Depends(require_admin("billing.manage")), db=Depends(get_database)):
    """Lets an unpaid restaurant take orders again for a few days while it sorts out the payment."""
    cafe = await _cafe(db, cafe_id)
    b = cafe.get("billing") or {}
    if b.get("status") not in ("unpaid", "past_due"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This restaurant is not behind on payment.")
    grace = utcnow() + timedelta(days=data.days)
    if b.get("plan_key") and b.get("plan_key") != cafe.get("plan"):
        await set_plan(db, cafe_id, b["plan_key"])
    await update_billing(db, cafe_id, {"status": "past_due", "ordering_paused": False, "grace_ends_at": grace,
                                       "past_due_since": as_utc(b.get("past_due_since")) or utcnow()})
    await log_event(db, cafe_id, "grace", f"{user.email} gave {data.days} more days to pay.")
    await audit(db, user, "billing.restore", "cafe", cafe_id, data.model_dump())
    return await _admin_result(db, cafe_id)


@router.post("/admin/billing/cafes/{cafe_id}/mark-unpaid")
async def admin_mark_unpaid(cafe_id: str, user: StaffUserResponse = Depends(require_admin("billing.manage")), db=Depends(get_database)):
    """Applies the unpaid rule now instead of waiting for the grace period to end."""
    cafe = await _cafe(db, cafe_id)
    if (cafe.get("billing") or {}).get("status") != "past_due":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Only a restaurant with a failed payment can be marked unpaid.")
    await apply_unpaid(db, cafe, f"Marked unpaid by {user.email}.")
    await audit(db, user, "billing.unpaid", "cafe", cafe_id)
    return await _admin_result(db, cafe_id)


@router.get("/admin/billing/invoices")
async def admin_invoices(
    cafe_id: Optional[str] = None,
    limit: int = Query(default=200, ge=1, le=1000),
    user: StaffUserResponse = Depends(require_admin("billing.view")),
    db=Depends(get_database),
):
    query = {"cafe_id": cafe_id} if cafe_id else {}
    rows = await db.billing_invoices.find(query).sort("issued_at", -1).to_list(length=limit)
    return [public_invoice(i) for i in rows]


@router.get("/admin/billing/webhooks")
async def admin_webhook_log(user: StaffUserResponse = Depends(require_admin("billing.view")), db=Depends(get_database)):
    rows = await db.billing_webhook_events.find({}).sort("received_at", -1).to_list(length=100)
    return [{"id": r["_id"], "event": r.get("event"), "received_at": r.get("received_at"), "processed": r.get("processed"),
             "cafe_id": r.get("cafe_id"), "error": r.get("error")} for r in rows]
