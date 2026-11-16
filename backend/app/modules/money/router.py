import re
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_admin
from app.modules.auth_tenancy.models import StaffUserResponse
from app.modules.billing.razorpay import BillingProviderError, get_provider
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

router = APIRouter(prefix="/v1", tags=["Money model & split payments"])

ACCOUNT_RE = re.compile(r"^acc_[A-Za-z0-9]{6,20}$")


class PlatformModel(BaseModel):
    model: str = Field(pattern="^(subscription|commission)$")


class CafeMoney(BaseModel):
    override: Optional[str] = Field(default=None, pattern="^(subscription|commission)$")
    route_account_id: Optional[str] = Field(default=None, max_length=30)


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
    from app.modules.orders.router import public_order_payload

    order = await _public_order(db, order_id, data.token)
    provider = get_provider()
    ledger = await db.gateway_payments.find_one({"_id": data.razorpay_order_id, "order_id": order_id})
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
    updated = await record_capture(db, payment) or order
    cafe = await db.cafes.find_one({"_id": oid(order["cafe_id"])})
    return public_order_payload(updated, cafe)
