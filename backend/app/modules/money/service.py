"""
How diners pay. HelloTable runs on monthly subscriptions only: guests pay the restaurant directly and the
platform takes no cut of any order.

  online   The restaurant connects its own Razorpay account in Settings (see cafe_gateway). Guests pay by UPI,
           card or net banking inside the menu; the money lands in the restaurant's account and the order is
           marked paid on its own.
  UPI      The restaurant's UPI ID: the guest's UPI app opens with the exact amount and staff confirm the UTR.
  counter  Cash or card at the end of the meal.

Every online diner payment is a row in `gateway_payments`, so the order, the bill and reports agree on
what was actually paid. (The fields for a platform commission split are kept for old rows only.)
"""
from typing import Any, Dict, List, Optional
from bson import ObjectId
from app.logging import logger
from app.modules.cafes.upi import cafe_upi_id
from app.modules.billing.razorpay import BillingProviderError, get_provider
from app.modules.money.cafe_gateway import cafe_provider, gateway_connected
from app.modules.platform.service import get_platform_settings
from app.timeutil import IST, utcnow

MODELS = ("subscription", "commission")


def oid(value: str):
    return ObjectId(value) if ObjectId.is_valid(str(value)) else value


def effective_model(cafe: Dict[str, Any], platform: Dict[str, Any]) -> str:
    """
    HelloTable runs on monthly subscriptions only: restaurants pay their plan, guests pay the restaurant directly,
    and no commission is taken on orders. A "commission" value left in old settings or on a restaurant is ignored.
    """
    return "subscription"


def route_ready(cafe: Dict[str, Any]) -> bool:
    route = cafe.get("route") or {}
    return bool(route.get("account_id")) and route.get("status") == "activated"


def online_payments_ready(cafe: Dict[str, Any], platform: Dict[str, Any]) -> bool:
    """
    Guests can pay inside the menu when the restaurant has connected its own payment gateway and switched it
    on, unless the platform has switched in-app payment off for everyone.
    """
    if platform.get("diner_online_payments") is False:
        return False
    return gateway_connected(cafe)


def pay_first_active(cafe: Dict[str, Any], platform: Dict[str, Any]) -> bool:
    """
    Whether the kitchen waits for payment. "Pay first" (pay_now, the default) only holds while a diner has a way
    to pay straight away: online through the platform, or the restaurant's own UPI ID. Without either, orders go
    to the kitchen and are paid after the meal rather than waiting for a payment nobody can make.
    """
    if (cafe.get("payment_mode") or "pay_now") != "pay_now":
        return False
    return online_payments_ready(cafe, platform) or bool(cafe_upi_id(cafe))


async def model_for(db, cafe: Dict[str, Any]) -> str:
    return effective_model(cafe, await get_platform_settings(db))


def money_view(cafe: Dict[str, Any], platform: Dict[str, Any]) -> Dict[str, Any]:
    route = cafe.get("route") or {}
    model = effective_model(cafe, platform)
    problem = None
    if model == "commission":
        if get_provider() is None:
            problem = "Razorpay keys are not set on the server."
        elif not route.get("account_id"):
            problem = "No Razorpay Route linked account yet."
        elif route.get("status") != "activated":
            problem = f"The linked account is {route.get('status') or 'not verified'}."
    return {
        "model": model,
        "override": cafe.get("money_model") if cafe.get("money_model") in MODELS else None,
        "commission_rate": float(cafe.get("commission_rate") or 0) if model == "commission" else 0.0,
        "online_ready": model == "commission" and problem is None,
        "problem": problem,
        "route": {
            "account_id": route.get("account_id"),
            "status": route.get("status"),
            "name": route.get("name"),
            "checked_at": route.get("checked_at"),
        },
    }


def split(total_paise: int, rate: float) -> Dict[str, int]:
    commission = int(round(total_paise * rate / 100))
    commission = min(max(commission, 0), total_paise)
    return {"commission_paise": commission, "transfer_paise": total_paise - commission}


def period_of(when) -> str:
    local = when.astimezone(IST)
    return f"{local.year:04d}-{local.month:02d}"


# --------------------------------------------------------------------------- paying an order online

async def gateway_checkout(db, order: Dict[str, Any], cafe: Dict[str, Any]) -> Dict[str, Any]:
    """
    The Razorpay order the guest pays, on the restaurant's own account: made once per order (and again only
    if the amount changed). The whole amount goes to the restaurant.
    """
    platform = await get_platform_settings(db)
    provider = cafe_provider(cafe)
    if not online_payments_ready(cafe, platform) or provider is None:
        raise ValueError("Online payment is not available at this restaurant right now. Please pay by UPI or at the counter.")
    order_id = str(order["_id"])
    total = int(order["total_paise"])
    key_id = provider.key_id
    existing = await db.gateway_payments.find_one(
        {"order_id": order_id, "status": "created", "amount_paise": total, "key_id": key_id})
    if not existing:
        try:
            rp_order = await provider.create_order(
                total,
                receipt=order.get("order_no") or order_id,
                notes={"kind": "diner_order", "cafe_id": str(cafe["_id"]), "order_id": order_id,
                       "order_no": order.get("order_no") or "", "table": str(order.get("table_number") or "")},
            )
        except BillingProviderError as exc:
            raise ValueError(str(exc))
        existing = {
            "_id": rp_order["id"],
            "cafe_id": str(cafe["_id"]),
            "cafe_name": cafe.get("name"),
            "order_id": order_id,
            "order_no": order.get("order_no"),
            "amount_paise": total,
            "gateway": "cafe",
            "key_id": key_id,
            "commission_rate": 0.0,
            "commission_paise": 0,
            "transfer_paise": total,
            "status": "created",
            "created_at": utcnow(),
            "opened_at": utcnow(),
        }
        await db.gateway_payments.insert_one(dict(existing))
    else:
        # Opened again (retry): the order isn't expired while the guest is paying (see orders/sweeper.py).
        await db.gateway_payments.update_one({"_id": existing["_id"]}, {"$set": {"opened_at": utcnow()}})
    return {
        "key_id": key_id,
        "razorpay_order_id": existing["_id"],
        "amount_paise": total,
        "currency": "INR",
        "name": cafe.get("name") or "Restaurant",
        "description": f"Order {order.get('order_no') or ''} · Table {order.get('table_number') or ''}".strip(),
    }


async def record_capture(db, payment: Dict[str, Any], cafe_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """
    A diner's payment was captured: mark the order paid (no staff check needed, Razorpay confirmed it) and
    book it in the ledger. Safe to call more than once for the same payment. With `cafe_id` (a restaurant's
    own webhook or gateway), only that restaurant's payments are touched.
    """
    rp_order_id = payment.get("order_id")
    ledger = await db.gateway_payments.find_one({"_id": rp_order_id}) if rp_order_id else None
    if not ledger or (cafe_id and ledger.get("cafe_id") != cafe_id):
        return None
    if int(payment.get("amount") or 0) < int(ledger["amount_paise"]):
        logger.warning(f"Payment {payment.get('id')} is less than order {ledger.get('order_no')}; not marked paid")
        return None
    if payment.get("status") != "captured":
        if payment.get("status") == "failed":
            await db.gateway_payments.update_one({"_id": rp_order_id, "status": "created"}, {
                "$set": {"last_error": payment.get("error_description") or "Payment failed", "updated_at": utcnow()}})
        return None

    now = utcnow()
    captured_at = now
    if payment.get("created_at"):
        from datetime import datetime, timezone

        captured_at = datetime.fromtimestamp(int(payment["created_at"]), tz=timezone.utc)
    await db.gateway_payments.update_one({"_id": rp_order_id, "status": {"$ne": "captured"}}, {"$set": {
        "status": "captured",
        "payment_id": payment["id"],
        "method": payment.get("method"),
        "fee_paise": int(payment.get("fee") or 0),
        "fee_tax_paise": int(payment.get("tax") or 0),
        "captured_at": captured_at,
        "period": period_of(captured_at),
        "transfer_status": "pending" if ledger.get("gateway") != "cafe" else "direct",
        "updated_at": now,
    }})

    order_oid = oid(ledger["order_id"])
    history = {
        "status": "payment:paid", "actor_type": "system", "actor_id": "razorpay", "timestamp": now,
        "notes": f"Paid online ({payment.get('method') or 'Razorpay'}) · {payment['id']}",
    }
    attempt = {
        "attempt_id": payment["id"][-8:], "method": "online", "amount_paise": int(payment.get("amount") or ledger["amount_paise"]),
        "utr": None, "gateway_payment_id": payment["id"], "submitted_at": now, "verified_by": "razorpay", "verified_at": now,
    }
    from app.modules.realtime import outbox

    # The payment can release the order to the kitchen: its event is saved with the payment (see outbox.py).
    entry = outbox.new_entry("payment.approved", {"order_id": ledger["order_id"], "method": "online"})
    updated = await db.orders.find_one_and_update(
        {"_id": order_oid, "payment_status": {"$nin": ["paid", "verified"]}},
        {"$set": {"payment_status": "paid", "payment_method": "online", "updated_at": now},
         "$push": {"payments": attempt, "status_history": history, **outbox.push_entry(entry)}},
        return_document=True,
    )
    if not updated:
        # Already recorded. If an earlier delivery stopped before the late-payment refund went out, finish it.
        current = await db.orders.find_one({"_id": order_oid})
        if current and current.get("paid_after_close") and not any(
                r.get("reason") == "paid_after_close" for r in current.get("refunds") or []):
            from app.modules.orders.unavailable import refund_late_payment

            cafe = await db.cafes.find_one({"_id": oid(current["cafe_id"])}) or {"_id": current["cafe_id"]}
            await refund_late_payment(db, cafe, current)
    elif updated.get("order_status") in ("cancelled", "expired"):
        # The guest paid, but the order had already been closed (expired while their UPI app was open, or
        # cancelled). Nothing will be made, so the money goes straight back to them through Razorpay.
        from app.modules.orders.unavailable import refund_late_payment

        await outbox.discard(db, order_oid, entry)  # not a kitchen event: announced as payment.after_close below

        await db.orders.update_one({"_id": order_oid}, {
            "$set": {"paid_after_close": True},
            "$push": {"status_history": {
                "status": "payment:paid_after_close", "actor_type": "system", "actor_id": "razorpay", "timestamp": now,
                "notes": f"Paid after the order was {updated['order_status']}",
            }},
        })
        cafe = await db.cafes.find_one({"_id": oid(updated["cafe_id"])}) or {"_id": updated["cafe_id"]}
        refund = await refund_late_payment(db, cafe, await db.orders.find_one({"_id": order_oid}))
        refund_status = (refund or {}).get("status")
        logger.warning(f"Order {ledger.get('order_no')} was paid online after it was {updated['order_status']}; refund {refund_status}")
        from app.modules.realtime.event_bus import EventBus

        await EventBus(db).publish(
            cafe_id=updated["cafe_id"],
            event_type="payment.after_close",
            data={"order_id": ledger["order_id"], "order_no": ledger.get("order_no"), "session_id": updated.get("session_id"),
                  "table_number": updated.get("table_number"), "amount_paise": int(payment.get("amount") or ledger["amount_paise"]),
                  "order_status": updated.get("order_status"), "payment_status": "paid", "method": "online",
                  "refund_status": refund_status},
        )
    elif updated:
        if updated.get("order_status") == "awaiting_payment":
            await db.orders.update_one({"_id": order_oid, "order_status": "awaiting_payment"}, {"$set": {"order_status": "new"}})
        await outbox.dispatch(
            db,
            updated["cafe_id"],
            order_oid,
            entry,
            event_type="payment.approved",
            data={"order_id": ledger["order_id"], "session_id": updated.get("session_id"), "order_status": updated.get("order_status"),
                  "payment_status": "paid", "method": "online"},
        )
    return await db.orders.find_one({"_id": order_oid})


async def record_transfer(db, transfer: Dict[str, Any]) -> None:
    """Razorpay moved (or failed to move) the restaurant's share to its linked account."""
    payment_id = transfer.get("source")
    if not payment_id:
        return
    await db.gateway_payments.update_one({"payment_id": payment_id}, {"$set": {
        "transfer_id": transfer.get("id"),
        "transfer_status": transfer.get("status"),
        "transfer_error": (transfer.get("error") or {}).get("description") if isinstance(transfer.get("error"), dict) else None,
        "recipient_settlement_id": transfer.get("recipient_settlement_id"),
        "transfer_updated_at": utcnow(),
    }})


async def verify_route_account(db, cafe_id: str, account_id: str) -> Dict[str, Any]:
    """Checks a Razorpay Route linked account and stores its status on the restaurant."""
    provider = get_provider()
    route: Dict[str, Any] = {"account_id": account_id, "checked_at": utcnow()}
    if provider is None:
        route.update({"status": "unverified", "name": None})
    else:
        try:
            acc = await provider.fetch_linked_account(account_id)
            route.update({"status": acc.get("status") or "unknown", "name": acc.get("legal_business_name") or acc.get("business_name")})
        except BillingProviderError as exc:
            logger.warning(f"Route account {account_id} check failed: {exc}")
            route.update({"status": "not_found", "name": None, "error": str(exc)})
    await db.cafes.update_one({"_id": oid(cafe_id)}, {"$set": {"route": route}})
    return route


# --------------------------------------------------------------------------- the numbers

async def ledger_totals(db, match: Optional[Dict[str, Any]] = None) -> Dict[str, int]:
    rows: List[Dict[str, Any]] = await db.gateway_payments.aggregate([
        {"$match": {"status": "captured", **(match or {})}},
        {"$group": {"_id": None, "gross": {"$sum": "$amount_paise"}, "commission": {"$sum": "$commission_paise"},
                    "transfer": {"$sum": "$transfer_paise"}, "fees": {"$sum": "$fee_paise"}, "n": {"$sum": 1}}},
    ]).to_list(length=1)
    r = rows[0] if rows else {}
    return {
        "gross_paise": int(r.get("gross") or 0), "commission_paise": int(r.get("commission") or 0),
        "transfer_paise": int(r.get("transfer") or 0), "fees_paise": int(r.get("fees") or 0), "payments": int(r.get("n") or 0),
    }
