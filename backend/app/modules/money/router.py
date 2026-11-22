import hashlib
import json
import re
from datetime import timedelta
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError
from app.database import get_database
from app.logging import logger
from app.modules.auth_tenancy.dependencies import require_admin, require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.billing.razorpay import BillingProviderError, RazorpayProvider, get_provider
from app.modules.money import cafe_gateway
from app.modules.money.service import (
    MODELS,
    gateway_checkout,
    ledger_totals,
    money_view,
    oid,
    record_capture,
    verify_route_account,
)
from app.modules.platform.service import audit, current_period, get_platform_settings, invalidate_settings_cache, update_platform_settings
from app.ratelimit import public_write_rate_limit
from app.timeutil import utcnow

router = APIRouter(prefix="/v1", tags=["Money model & split payments"])

ACCOUNT_RE = re.compile(r"^acc_[A-Za-z0-9]{6,20}$")


class PlatformModel(BaseModel):
    model: str = Field(pattern="^(subscription|commission)$")


class CafeMoney(BaseModel):
    override: Optional[str] = Field(default=None, pattern="^(subscription|commission)$")
    route_account_id: Optional[str] = Field(default=None, max_length=30)


class GatewayKeys(BaseModel):
    key_id: str = Field(min_length=8, max_length=60)
    key_secret: str = Field(min_length=8, max_length=120)


class GatewaySwitch(BaseModel):
    """Owner's switches for their gateway; send only the ones being changed."""

    model_config = {"extra": "forbid"}  # a typo'd field is an error, never a silent no-op

    enabled: Optional[bool] = None
    # Refund payments that land after the order expired/was cancelled, automatically.
    auto_refund_late: Optional[bool] = None


class GatewayToken(BaseModel):
    token: str = Field(min_length=8, max_length=64)


class GatewayResult(GatewayToken):
    razorpay_order_id: str = Field(max_length=64)
    razorpay_payment_id: str = Field(max_length=64)
    razorpay_signature: str = Field(max_length=256)


def _cafe_row(cafe: dict, platform: dict) -> dict:
    return {"id": str(cafe["_id"]), "name": cafe.get("name"), "plan": cafe.get("plan") or "free",
            "city": cafe.get("city"), **money_view(cafe, platform)}


# =========================================================================== platform admins

@router.get("/admin/money-model")
async def get_money_model(user: StaffUserResponse = Depends(require_admin("billing.view")), db=Depends(get_database)):
    platform = await get_platform_settings(db)
    cafes = await db.cafes.find({"platform_status": {"$in": ["approved", "suspended"]}},
                                {"name": 1, "plan": 1, "city": 1, "money_model": 1, "route": 1, "commission_rate": 1}
                                ).sort("name", 1).to_list(length=1000)
    rows = [_cafe_row(c, platform) for c in cafes]
    this_month = await ledger_totals(db, {"period": current_period()})
    all_time = await ledger_totals(db)
    pending_transfers = await db.gateway_payments.count_documents({"status": "captured", "transfer_status": {"$in": ["pending", None]}})
    failed_transfers = await db.gateway_payments.count_documents({"status": "captured", "transfer_status": {"$in": ["failed", "reversed"]}})
    provider = get_provider()
    return {
        "platform_model": platform.get("money_model") or "subscription",
        "gateway_configured": provider is not None,
        "cafes": rows,
        "counts": {m: sum(1 for r in rows if r["model"] == m) for m in MODELS},
        "not_ready": sum(1 for r in rows if r["model"] == "commission" and not r["online_ready"]),
        "this_month": this_month,
        "all_time": all_time,
        "pending_transfers": pending_transfers,
        "failed_transfers": failed_transfers,
    }


@router.put("/admin/money-model")
async def set_platform_model(data: PlatformModel, user: StaffUserResponse = Depends(require_admin("settings.manage")), db=Depends(get_database)):
    """The default for every restaurant without its own choice. Takes effect on the next diner order."""
    if data.model == "commission":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "HelloTable runs on monthly subscriptions only; there is no commission model.")
    before = (await get_platform_settings(db)).get("money_model")
    await update_platform_settings(db, {"money_model": data.model}, user.id)
    invalidate_settings_cache()
    await audit(db, user, "money.platform_model", "settings", "global", {"from": before, "to": data.model})
    return {"platform_model": data.model}


@router.put("/admin/money-model/cafes/{cafe_id}")
async def set_cafe_money(cafe_id: str, data: CafeMoney, user: StaffUserResponse = Depends(require_admin("billing.manage")), db=Depends(get_database)):
    """A restaurant's own model (or back to the platform default) and its Razorpay Route linked account."""
    cafe = await db.cafes.find_one({"_id": oid(cafe_id)})
    if not cafe:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Restaurant not found")
    fields = data.model_dump(exclude_unset=True)
    if fields.get("override") == "commission":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "HelloTable runs on monthly subscriptions only; there is no commission model.")
    if "override" in fields:
        await db.cafes.update_one({"_id": cafe["_id"]}, {"$set": {"money_model": fields["override"]}})
    if "route_account_id" in fields:
        account = (fields["route_account_id"] or "").strip()
        if not account:
            await db.cafes.update_one({"_id": cafe["_id"]}, {"$unset": {"route": ""}})
        else:
            if not ACCOUNT_RE.match(account):
                raise HTTPException(status.HTTP_400_BAD_REQUEST, "A Razorpay linked account ID looks like acc_XXXXXXXXXXXXXX.")
            await verify_route_account(db, cafe_id, account)
    await audit(db, user, "money.cafe", "cafe", cafe_id, fields)
    return _cafe_row(await db.cafes.find_one({"_id": cafe["_id"]}), await get_platform_settings(db))


@router.post("/admin/money-model/cafes/{cafe_id}/verify-route")
async def recheck_route(cafe_id: str, user: StaffUserResponse = Depends(require_admin("billing.view")), db=Depends(get_database)):
    cafe = await db.cafes.find_one({"_id": oid(cafe_id)})
    if not cafe or not (cafe.get("route") or {}).get("account_id"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This restaurant has no linked account to check.")
    await verify_route_account(db, cafe_id, cafe["route"]["account_id"])
    return _cafe_row(await db.cafes.find_one({"_id": cafe["_id"]}), await get_platform_settings(db))


@router.get("/admin/money-model/payments")
async def gateway_payment_log(
    cafe_id: Optional[str] = None,
    limit: int = Query(default=100, ge=1, le=500),
    user: StaffUserResponse = Depends(require_admin("finance.view")),
    db=Depends(get_database),
):
    query = {"status": {"$in": ["captured", "created"]}}
    if cafe_id:
        query["cafe_id"] = cafe_id
    rows = await db.gateway_payments.find(query).sort("created_at", -1).to_list(length=limit)
    return [{
        "id": r["_id"], "cafe_id": r.get("cafe_id"), "cafe_name": r.get("cafe_name"), "order_no": r.get("order_no"),
        "status": r.get("status"), "amount_paise": r.get("amount_paise"), "commission_paise": r.get("commission_paise"),
        "transfer_paise": r.get("transfer_paise"), "fee_paise": r.get("fee_paise", 0), "method": r.get("method"),
        "payment_id": r.get("payment_id"), "transfer_status": r.get("transfer_status"), "transfer_error": r.get("transfer_error"),
        "captured_at": r.get("captured_at"), "created_at": r.get("created_at"),
    } for r in rows]


# =========================================================================== diners paying online

async def _public_order(db, order_id: str, token: str) -> dict:
    from app.modules.orders.router import _load_public_order

    return await _load_public_order(db, order_id, token)


@router.post("/public/orders/{order_id}/gateway-order", dependencies=[Depends(public_write_rate_limit)])
async def public_gateway_order(order_id: str, data: GatewayToken, db=Depends(get_database)):
    """The Razorpay checkout for an order the diner chose to pay online (also to retry after closing it)."""
    order = await _public_order(db, order_id, data.token)
    if order.get("payment_status") in ("paid", "verified"):
        raise HTTPException(status.HTTP_409_CONFLICT, "This order is already paid.")
    if order.get("order_status") in ("cancelled", "expired"):
        raise HTTPException(status.HTTP_409_CONFLICT, "This order was cancelled.")
    cafe = await db.cafes.find_one({"_id": oid(order["cafe_id"])})
    try:
        return await gateway_checkout(db, order, cafe)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc))


@router.post("/public/orders/{order_id}/gateway-verify", dependencies=[Depends(public_write_rate_limit)])
async def public_gateway_verify(order_id: str, data: GatewayResult, db=Depends(get_database)):
    """Right after Razorpay Checkout succeeds; the payment.captured webhook does the same if this never arrives."""
    from app.modules.orders.router import tracked_order_payload

    order = await _public_order(db, order_id, data.token)
    cafe = await db.cafes.find_one({"_id": oid(order["cafe_id"])})
    ledger = await db.gateway_payments.find_one({"_id": data.razorpay_order_id, "order_id": order_id})
    # Payments on the restaurant's own account; older rows were made on the platform's account.
    provider = cafe_gateway.cafe_provider(cafe) if (ledger or {}).get("gateway") == "cafe" else get_provider()
    if provider is None or not ledger:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This payment does not belong to this order.")
    if not provider.verify_order_payment(data.razorpay_order_id, data.razorpay_payment_id, data.razorpay_signature):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The payment confirmation did not check out. If money was taken, it will show as paid in a minute.")
    try:
        payment = await provider.fetch_payment(data.razorpay_payment_id)
    except BillingProviderError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc))
    if payment.get("order_id") != data.razorpay_order_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This payment does not belong to this order.")
    payment = await cafe_gateway.settle(provider, payment)
    updated = await record_capture(db, payment) or await db.orders.find_one({"_id": order["_id"]}) or order
    return await tracked_order_payload(db, updated, cafe)


@router.post("/public/payments/razorpay/{cafe_id}")
async def cafe_payment_webhook(cafe_id: str, request: Request, db=Depends(get_database)):
    """
    Razorpay calls this for payments on a restaurant's own account (set up in their Razorpay Dashboard, Webhooks,
    with the secret shown in HelloTable Settings). Confirms the order even if the guest closed the page.

    Anything that goes wrong while applying an event answers 503, so Razorpay retries it (with back-off, for
    about a day); only events that were fully applied are skipped as duplicates. It keeps working with the saved
    keys while the owner has online payments switched off, so payments already made are never lost.
    """
    body = await request.body()
    cafe = await db.cafes.find_one({"_id": oid(cafe_id)})
    secret = cafe_gateway.decrypt(cafe_gateway.gateway_of(cafe).get("webhook_secret_enc"))
    provider = cafe_gateway.saved_provider(cafe)
    if not cafe or not secret or provider is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Online payments are not connected for this restaurant")
    if not RazorpayProvider("", "", secret).verify_webhook(body, request.headers.get("x-razorpay-signature", "")):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid signature")
    try:
        data = json.loads(body)
    except ValueError:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid JSON")
    event = data.get("event", "")
    event_id = f"cafe:{cafe_id}:" + (request.headers.get("x-razorpay-event-id") or hashlib.sha256(body).hexdigest())
    try:
        await db.billing_webhook_events.insert_one(
            {"_id": event_id, "event": event, "cafe_id": cafe_id, "received_at": utcnow(), "processed": False, "attempts": 1})
    except DuplicateKeyError:
        seen = await db.billing_webhook_events.find_one_and_update(
            {"_id": event_id}, {"$inc": {"attempts": 1}, "$set": {"retried_at": utcnow()}})
        if seen and seen.get("processed"):
            return {"ok": True, "duplicate": True}  # already applied; Razorpay sent it again
        # An earlier delivery failed part-way: apply it again (recording a payment is safe to repeat).
    await db.cafes.update_one({"_id": cafe["_id"]}, {"$set": {"payment_gateway.last_webhook_at": utcnow()}})
    payment = ((data.get("payload") or {}).get("payment") or {}).get("entity")
    result = {"processed": True, "error": None}
    if payment and event in ("payment.captured", "payment.failed", "payment.authorized", "order.paid"):
        try:
            payment = await cafe_gateway.settle(provider, payment)
            if payment.get("status") == "authorized":
                # Our capture didn't go through; an uncaptured payment is refunded to the guest by Razorpay after
                # a few days, so ask for this event again rather than dropping it.
                raise RuntimeError(f"payment {payment.get('id')} is authorized but could not be captured yet")
            order = await record_capture(db, payment, cafe_id=cafe_id)
            result["order_id"] = str(order["_id"]) if order else None
        except Exception as exc:
            logger.error(f"Restaurant payment webhook {event} failed (Razorpay will retry): {exc}")
            await db.billing_webhook_events.update_one(
                {"_id": event_id}, {"$set": {"processed": False, "error": str(exc)[:300]}})
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Could not apply this event yet; please retry")
    await db.billing_webhook_events.update_one({"_id": event_id}, {"$set": result})
    return {"ok": True}


# =========================================================================== the restaurant's own gateway

owner_only = require_roles(UserRole.OWNER)


async def _own_cafe(db, user: StaffUserResponse) -> dict:
    cafe = await db.cafes.find_one({"_id": oid(user.cafe_id)})
    if not cafe:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Restaurant not found")
    return cafe


async def _gateway_response(db, cafe: dict) -> dict:
    platform = await get_platform_settings(db)
    view = cafe_gateway.gateway_view(cafe, reveal_webhook_secret=True)
    view["platform_allows"] = platform.get("diner_online_payments") is not False
    since = utcnow() - timedelta(days=30)
    view["last_30_days"] = await ledger_totals(db, {"cafe_id": str(cafe["_id"]), "gateway": "cafe", "captured_at": {"$gte": since}})
    return view


@router.get("/cafes/payment-gateway")
async def get_payment_gateway(user: StaffUserResponse = Depends(owner_only), db=Depends(get_database)):
    return await _gateway_response(db, await _own_cafe(db, user))


@router.put("/cafes/payment-gateway")
async def connect_payment_gateway(data: GatewayKeys, user: StaffUserResponse = Depends(owner_only), db=Depends(get_database)):
    """Saves the restaurant's Razorpay keys once Razorpay accepts them. The secret is stored encrypted."""
    cafe = await _own_cafe(db, user)
    try:
        cafe = await cafe_gateway.connect(db, cafe, data.key_id, data.key_secret)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc))
    key_id = data.key_id.strip()
    await audit(db, user, "payment_gateway.connect", "cafe", str(cafe["_id"]), {"key_id": key_id, "mode": cafe_gateway.mode_of(key_id)})
    return await _gateway_response(db, cafe)


@router.patch("/cafes/payment-gateway")
async def switch_payment_gateway(data: GatewaySwitch, user: StaffUserResponse = Depends(owner_only), db=Depends(get_database)):
    """Pause or resume in-menu payment, or turn automatic refunds of late payments on/off, keeping the keys."""
    cafe = await _own_cafe(db, user)
    if not cafe_gateway.gateway_of(cafe).get("key_id"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Connect your Razorpay account first.")
    changes = {k: v for k, v in data.model_dump().items() if v is not None}
    if not changes:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Nothing to change.")
    before = {"enabled": bool(cafe_gateway.gateway_of(cafe).get("enabled", True)),
              "auto_refund_late": cafe_gateway.auto_refund_late(cafe)}
    # Only touches a connected gateway (the key must still be there), so a disconnect racing this can't half-create one.
    result = await db.cafes.update_one(
        {"_id": cafe["_id"], "payment_gateway.key_id": {"$exists": True}},
        {"$set": {f"payment_gateway.{k}": v for k, v in changes.items()}},
    )
    if not result.matched_count:
        raise HTTPException(status.HTTP_409_CONFLICT, "Razorpay was disconnected meanwhile. Connect it again first.")
    action = "payment_gateway.switch" if set(changes) == {"enabled"} else "payment_gateway.settings"
    await audit(db, user, action, "cafe", str(cafe["_id"]), {
        **changes, "before": {k: before[k] for k in changes}})
    return await _gateway_response(db, await _own_cafe(db, user))


@router.post("/cafes/payment-gateway/check")
async def check_payment_gateway(user: StaffUserResponse = Depends(owner_only), db=Depends(get_database)):
    """Tries the saved keys with Razorpay again."""
    try:
        cafe = await cafe_gateway.recheck(db, await _own_cafe(db, user))
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc))
    return await _gateway_response(db, cafe)


@router.delete("/cafes/payment-gateway")
async def disconnect_payment_gateway(user: StaffUserResponse = Depends(owner_only), db=Depends(get_database)):
    cafe = await _own_cafe(db, user)
    await db.cafes.update_one({"_id": cafe["_id"]}, {"$unset": {"payment_gateway": ""}})
    await audit(db, user, "payment_gateway.disconnect", "cafe", str(cafe["_id"]), {})
    return await _gateway_response(db, await _own_cafe(db, user))
