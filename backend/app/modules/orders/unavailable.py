"""
When the kitchen can't make something that was ordered.

Ordering itself never accepts a dish that is switched off or sold out, but a kitchen can run out after the order is
in (the last paneer went into the order before). Staff then take those portions off the order:

- the order's total is worked out again: the original GST and service-charge rates stay, and a discount shrinks in
  proportion, so the guest never pays more per dish than they agreed to;
- anything already paid for them is refunded: straight back through the restaurant's own Razorpay for online
  payments, or noted as "refund due" for cash / UPI / card, which staff mark done once they hand it back;
- nothing left on the order cancels it (with a full refund);
- the dish can be switched off on the menu at the same time, for today only or until someone switches it back on;
- the guest's phone is told (tracker, banner and, if they turned alerts on, a push notification).

Every change is written to the order before any money moves, so a refund is never sent without a record of it;
a refund Razorpay refuses is kept as "failed" with a retry button rather than lost.
"""
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from bson import ObjectId
from pymongo import ReturnDocument

from app.logging import logger
from app.modules.realtime import outbox
from app.modules.menu.stock import tomorrow_ist

REMOVABLE = ("awaiting_payment", "new", "preparing", "ready")
PAID = ("paid", "verified")
DEFAULT_REASON = "Not available right now"
METHOD_WORDS = {"cash": "cash", "manual_upi": "UPI", "card": "card", "online": "online"}


class OrderChangeError(Exception):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def rupees(paise: int) -> str:
    return f"₹{paise / 100:,.2f}".replace(".00", "")


def _scale(part: int, new: int, old: int) -> int:
    return round(part * new / old) if old else 0


def take_off(items: List[Dict[str, Any]], picks: Dict[int, int]) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """(lines kept, portions taken off): `picks` is {line index: portions not available}."""
    kept, removed = [], []
    for idx, item in enumerate(items):
        quantity = int(item.get("quantity") or 1)
        unit = int(item.get("unit_price_paise") or (int(item.get("line_total_paise") or 0) // max(quantity, 1)))
        off = min(int(picks.get(idx, 0)), quantity)
        if off:
            removed.append({
                "item_id": item.get("item_id"), "name": item.get("name"), "variant_name": item.get("variant_name"),
                "quantity": off, "amount_paise": unit * off,
                **({"combo_parts": item["combo_parts"]} if item.get("combo_parts") else {}),
            })
        if quantity - off > 0:
            kept.append({**item, "quantity": quantity - off, "line_total_paise": unit * (quantity - off)})
    return kept, removed


def money_after(order: Dict[str, Any], kept: List[Dict[str, Any]]) -> Dict[str, int]:
    """The order's money for the lines kept, at the rates it was placed with."""
    old_sub = int(order.get("subtotal_paise") or 0)
    old_disc = int(order.get("discount_paise") or 0)
    old_tax = int(order.get("tax_paise") or 0)
    old_service = int(order.get("service_charge_paise") or 0)
    old_taxable = max(0, old_sub - old_disc)
    # Anything else the total carried (none today) stays as it was while the order has lines.
    extra = int(order.get("total_paise") or 0) - (old_taxable + old_tax + old_service)

    subtotal = sum(int(i.get("line_total_paise") or 0) for i in kept)
    discount = min(subtotal, _scale(old_disc, subtotal, old_sub))
    taxable = max(0, subtotal - discount)
    tax = _scale(old_tax, taxable, old_taxable)
    service = _scale(old_service, taxable, old_taxable)
    return {
        "subtotal_paise": subtotal, "discount_paise": discount, "tax_paise": tax, "service_charge_paise": service,
        "total_paise": taxable + tax + service + (max(0, extra) if kept else 0),
    }


def _online_payment(order: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    return next((p for p in reversed(order.get("payments") or []) if p.get("gateway_payment_id")), None)


async def _plan_refund(db, order: Dict[str, Any], amount: int) -> Optional[Dict[str, Any]]:
    """The refund this change owes the guest, before any money moves (None when nothing was paid)."""
    if amount <= 0 or order.get("payment_status") not in PAID:
        return None
    method = order.get("payment_method") or "cash"
    refund = {
        "refund_id": uuid.uuid4().hex[:10], "amount_paise": amount, "method": method,
        "status": "due", "created_at": datetime.now(timezone.utc),
    }
    if method == "online":
        payment = _online_payment(order)
        ledger = await db.gateway_payments.find_one({"payment_id": payment["gateway_payment_id"]}) if payment else None
        if payment and ledger and ledger.get("gateway") == "cafe":
            refund.update(status="processing", gateway_payment_id=payment["gateway_payment_id"], ledger_id=ledger["_id"])
        else:
            # Paid on the platform's account (older orders): the platform team refunds it from Razorpay.
            refund["note"] = "Refund from Razorpay (paid through HelloTable's account)"
    return refund


async def send_refund(db, cafe: Dict[str, Any], order: Dict[str, Any], refund: Dict[str, Any],
                      reason: str = "dish not available") -> Dict[str, Any]:
    """Asks Razorpay for an online refund and records what it said. Never raises: a refusal is kept as failed."""
    from app.modules.billing.razorpay import BillingProviderError
    from app.modules.money.cafe_gateway import saved_provider

    # The saved keys, even with online payments switched off: money already taken must still be able to go back.
    provider = saved_provider(cafe)
    update: Dict[str, Any]
    if provider is None:
        update = {"status": "failed", "error": "The restaurant's Razorpay account is not connected any more."}
    else:
        try:
            result = await provider.refund_payment(
                refund["gateway_payment_id"], int(refund["amount_paise"]),
                notes={"order_id": str(order["_id"]), "order_no": order.get("order_no") or "", "reason": reason},
                receipt=f"{order.get('order_no') or order['_id']}-{refund['refund_id']}",
            )
            update = {"status": "processed" if result.get("status") == "processed" else "pending",
                      "gateway_refund_id": result.get("id"), "error": None}
            await db.gateway_payments.update_one({"_id": refund.get("ledger_id")}, {
                "$inc": {"refunded_paise": int(refund["amount_paise"])},
                "$push": {"refunds": {"id": result.get("id"), "amount_paise": int(refund["amount_paise"]), "at": datetime.now(timezone.utc)}},
            })
        except BillingProviderError as exc:
            logger.warning(f"Refund for order {order.get('order_no')} failed: {exc}")
            update = {"status": "failed", "error": str(exc)[:300]}
    update["updated_at"] = datetime.now(timezone.utc)
    await db.orders.update_one(
        {"_id": order["_id"], "refunds.refund_id": refund["refund_id"]},
        {"$set": {f"refunds.$.{k}": v for k, v in update.items()}},
    )
    return {**refund, **update}


async def refund_late_payment(db, cafe: Dict[str, Any], order: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """
    An online payment landed after the order was expired or cancelled (the guest was still in their UPI app).
    With the restaurant's "refund late payments automatically" on (the default), all of it goes back to the guest
    through Razorpay without anyone having to act; if Razorpay refuses, the refund stays "failed" for staff to
    retry. With it off, the refund is "held": staff send it from the order (Refund now), or the owner keeps the
    money (Keep payment) because the guest is being served after all.
    """
    from app.modules.money.cafe_gateway import auto_refund_late

    if any(r.get("reason") == "paid_after_close" for r in order.get("refunds") or []):
        return None  # already refunding this one
    paid = sum(int(p.get("amount_paise") or 0) for p in order.get("payments") or [] if p.get("gateway_payment_id"))
    refund = await _plan_refund(db, order, paid or int(order.get("total_paise") or 0))
    if not refund:
        return None
    refund["reason"] = "paid_after_close"
    hold = not auto_refund_late(cafe)
    if hold and refund.get("gateway_payment_id"):
        refund.update(status="held", note="Paid after the order closed. Refund it, or keep it if you serve the guest.")
    claimed = await db.orders.update_one(
        {"_id": order["_id"], "refunds.reason": {"$ne": "paid_after_close"}},
        {"$push": {"refunds": refund}},
    )
    if not claimed.modified_count:
        return None
    if refund.get("gateway_payment_id") and refund["status"] != "held":
        refund = await send_refund(db, cafe, order, refund, reason=f"paid after order was {order.get('order_status')}")
    return refund


async def keep_late_payment(db, cafe: Dict[str, Any], order_id: str, refund_id: str, actor: Dict[str, str]) -> Dict[str, Any]:
    """
    The owner keeps a late payment instead of refunding it (the guest is being served after all). Only for a
    late-payment refund that hasn't moved any money yet: held, or refused by Razorpay.
    """
    cafe_id = str(cafe["_id"])
    order = await db.orders.find_one({"_id": ObjectId(order_id), "cafe_id": cafe_id}) if ObjectId.is_valid(order_id) else None
    refund = next((r for r in (order or {}).get("refunds") or [] if r.get("refund_id") == refund_id), None)
    if not order or not refund:
        raise OrderChangeError(404, "Refund not found")
    if refund.get("reason") != "paid_after_close":
        raise OrderChangeError(409, "Only a payment made after the order closed can be kept.")
    now = datetime.now(timezone.utc)
    # Compare-and-set on the refund's status, so a "Refund now" racing this can't both send money and keep it.
    kept = await db.orders.update_one(
        {"_id": order["_id"], "refunds": {"$elemMatch": {"refund_id": refund_id, "status": {"$in": ["held", "failed"]}}}},
        {"$set": {"refunds.$.status": "kept", "refunds.$.done_by": actor.get("name"), "refunds.$.updated_at": now},
         "$push": {"status_history": {"status": "payment:kept", "actor_type": "staff", "actor_id": actor.get("id"), "timestamp": now,
                                      "notes": f"Kept the {rupees(int(refund['amount_paise']))} paid after the order closed"}}},
    )
    if not kept.modified_count:
        raise OrderChangeError(409, "This refund is already on its way or done.")
    return await db.orders.find_one({"_id": order["_id"]})


async def _switch_off(db, cafe_id: str, item_ids: List[str], until: str) -> int:
    ids = [ObjectId(i) if ObjectId.is_valid(str(i)) else i for i in item_ids if i]
    if not ids:
        return 0
    result = await db.menu_items.update_many(
        {"cafe_id": cafe_id, "_id": {"$in": ids}},
        {"$set": {"is_available": False, "available_again_on": tomorrow_ist() if until == "today" else None,
                  "updated_at": datetime.now(timezone.utc)}},
    )
    await db.cafes.update_one({"_id": ObjectId(cafe_id)}, {"$inc": {"cache_version": 1}})
    return result.modified_count


def guest_message(order: Dict[str, Any], removed: List[Dict[str, Any]], refund: Optional[Dict[str, Any]], cancelled: bool) -> Dict[str, str]:
    """What the guest is told: which dishes, and what happens to their money."""
    names = ", ".join(f"{r['name']}" + (f" ×{r['quantity']}" if r["quantity"] > 1 else "") for r in removed)
    title = f"Sorry, {names} {'is' if len(removed) == 1 and removed[0]['quantity'] == 1 else 'are'} not available"
    if refund:
        how = "back to your account" if refund["method"] == "online" else f"by {METHOD_WORDS.get(refund['method'], 'the staff')}"
        money = f"{rupees(refund['amount_paise'])} will be refunded {how}."
    elif cancelled:
        money = "Nothing was charged."
    else:
        money = f"Your order total is now {rupees(int(order.get('total_paise') or 0))}."
    lead = "Your order was cancelled. " if cancelled else ""
    return {"title": title, "body": f"{lead}{money}"}


async def mark_unavailable(
    db,
    cafe: Dict[str, Any],
    order_id: str,
    picks: Dict[int, int],
    *,
    reason: Optional[str],
    sold_out: Optional[str],
    actor: Dict[str, str],
) -> Dict[str, Any]:
    """Takes the picked portions off the order and settles the money. Returns the order after the change."""
    cafe_id = str(cafe["_id"])
    order = await db.orders.find_one({"_id": ObjectId(order_id), "cafe_id": cafe_id}) if ObjectId.is_valid(order_id) else None
    if not order:
        raise OrderChangeError(404, "Order not found")
    if order.get("order_status") not in REMOVABLE:
        raise OrderChangeError(409, f"This order is already {order.get('order_status')}; dishes can't be taken off it now.")
    if order.get("payment_status") == "submitted":
        raise OrderChangeError(409, "Approve or reject the guest's UPI payment first, then take the dish off.")
    items = order.get("items") or []
    if not picks or any(i < 0 or i >= len(items) or q < 1 for i, q in picks.items()):
        raise OrderChangeError(400, "Pick the dishes that are not available.")

    kept, removed = take_off(items, picks)
    cancelled = not kept
    old_total = int(order.get("total_paise") or 0)
    money = money_after(order, kept)
    refund = await _plan_refund(db, order, old_total if cancelled else old_total - money["total_paise"])

    now = datetime.now(timezone.utc)
    reason = (reason or "").strip()[:120] or DEFAULT_REASON
    what = ", ".join(f"{r['quantity']}× {r['name']}" for r in removed)
    history = [{"status": "items:unavailable", "actor_type": "staff", "actor_id": actor.get("id"), "timestamp": now,
                "notes": f"Not available: {what} · {reason}" + (f" · refund {rupees(refund['amount_paise'])}" if refund else "")}]
    set_fields: Dict[str, Any] = {"updated_at": now}
    if cancelled:
        set_fields["order_status"] = "cancelled"
        history.append({"status": "order:cancelled", "actor_type": "staff", "actor_id": actor.get("id"), "timestamp": now,
                        "notes": f"Nothing left to make: {reason}"})
    else:
        set_fields.update(items=kept, **money)
    # Portions the kitchen doesn't have are not given back to the stock count when the order closes.
    taken = {}
    for r in removed:
        taken[str(r["item_id"])] = taken.get(str(r["item_id"]), 0) + r["quantity"]
        for part in r.get("combo_parts") or []:  # a combo's dishes were taken from stock too
            taken[str(part["item_id"])] = taken.get(str(part["item_id"]), 0) + r["quantity"] * int(part.get("quantity") or 1)
    stock_lines = []
    for line in order.get("stock_lines") or []:
        left = int(line["quantity"]) - taken.pop(str(line["item_id"]), 0)
        if left > 0:
            stock_lines.append({**line, "quantity": left})
    set_fields["stock_lines"] = stock_lines

    push: Dict[str, Any] = {
        "status_history": {"$each": history},
        "unavailable_items": {"$each": [{**r, "reason": reason, "at": now, "by": actor.get("name")} for r in removed]},
    }
    if refund:
        push["refunds"] = refund
    # Taking off the last dish cancels the order (the kitchen voids its KOT): that event is saved with the change.
    entry = outbox.new_entry("order.status_changed", {"order_id": str(order["_id"]), "to_status": "cancelled"}) if cancelled else None
    push.update(outbox.push_entry(entry))
    updated = await db.orders.find_one_and_update(
        {"_id": order["_id"], "order_status": {"$in": list(REMOVABLE)}, "payment_status": order.get("payment_status"),
         "updated_at": order.get("updated_at")},
        {"$set": set_fields, "$push": push},
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise OrderChangeError(409, "The order changed while you were editing it. Open it again and retry.")

    if refund and refund["status"] == "processing":
        refund = await send_refund(db, cafe, updated, refund)
        updated = await db.orders.find_one({"_id": order["_id"]})
    if sold_out in ("today", "until_back"):
        await _switch_off(db, cafe_id, sorted({str(r["item_id"]) for r in removed}), sold_out)
    await _after_change(db, cafe, updated, removed, refund, cancelled, entry)
    return updated


async def _after_change(db, cafe, order, removed, refund, cancelled, entry=None) -> None:
    from app.modules.bills.service import BillService
    from app.modules.cafes.repository import CafeRepository
    from app.modules.orders.repository import OrderRepository
    from app.modules.push.guest import notify_guest_change
    from app.modules.realtime.event_bus import EventBus

    cafe_id = str(cafe["_id"])
    order_id = str(order["_id"])
    try:
        await BillService(db=db, order_repo=OrderRepository(db), cafe_repo=CafeRepository(db)).refresh_bill(cafe_id, order_id)
    except Exception as exc:  # a stale printed bill must not undo the change; it is re-made next time it opens
        logger.warning(f"Bill refresh for order {order.get('order_no')} failed: {exc}")
    bus = EventBus(db)
    data = {
        "order_id": order_id, "session_id": order.get("session_id"), "table_number": order.get("table_number"),
        "order_status": order.get("order_status"), "items": [f"{r['quantity']}× {r['name']}" for r in removed],
        "total_paise": int(order.get("total_paise") or 0),
        "refund_paise": int(refund["amount_paise"]) if refund else 0,
    }
    await bus.publish(cafe_id=cafe_id, event_type="order.items_unavailable", data=data)
    if cancelled:
        await outbox.dispatch(db, cafe_id, order["_id"], entry, event_type="order.status_changed",
                              data={**data, "to_status": "cancelled"})
    note = guest_message(order, removed, refund, cancelled)
    await notify_guest_change(db, cafe_id, order_id, f"unavailable:{len(order.get('unavailable_items') or [])}", note)


async def finish_refund(db, cafe: Dict[str, Any], order_id: str, refund_id: str, actor: Dict[str, str]) -> Dict[str, Any]:
    """Staff handed a cash / UPI / card refund back, or retry an online refund Razorpay refused."""
    cafe_id = str(cafe["_id"])
    order = await db.orders.find_one({"_id": ObjectId(order_id), "cafe_id": cafe_id}) if ObjectId.is_valid(order_id) else None
    refund = next((r for r in (order or {}).get("refunds") or [] if r.get("refund_id") == refund_id), None)
    if not order or not refund:
        raise OrderChangeError(404, "Refund not found")
    if refund.get("status") in ("processed", "pending", "done"):
        raise OrderChangeError(409, "This refund is already on its way or done.")
    now = datetime.now(timezone.utc)
    if refund.get("status") == "kept":
        raise OrderChangeError(409, "The owner kept this payment; there is nothing to refund.")
    if refund.get("gateway_payment_id") and refund.get("status") in ("held", "failed"):
        # Claim it first (held/failed -> processing), so two taps or two staff can't send the refund twice.
        claimed = await db.orders.update_one(
            {"_id": order["_id"], "refunds": {"$elemMatch": {"refund_id": refund_id, "status": refund["status"]}}},
            {"$set": {"refunds.$.status": "processing", "refunds.$.updated_at": now}},
        )
        if not claimed.modified_count:
            raise OrderChangeError(409, "This refund is already on its way or done.")
        reason = "paid after order closed" if refund.get("reason") == "paid_after_close" else "dish not available"
        refund = await send_refund(db, cafe, order, {**refund, "status": "processing"}, reason=reason)
    elif refund.get("gateway_payment_id") and refund.get("status") == "processing":
        refund = await send_refund(db, cafe, order, refund)  # stuck mid-send: retry through Razorpay
    else:
        await db.orders.update_one(
            {"_id": order["_id"], "refunds.refund_id": refund_id},
            {"$set": {"refunds.$.status": "done", "refunds.$.done_by": actor.get("name"), "refunds.$.updated_at": now},
             "$push": {"status_history": {"status": "payment:refunded", "actor_type": "staff", "actor_id": actor.get("id"),
                                          "timestamp": now, "notes": f"Refunded {rupees(int(refund['amount_paise']))} by {METHOD_WORDS.get(refund.get('method'), 'hand')}"}}},
        )
    return await db.orders.find_one({"_id": order["_id"]})


def refund_summary(order: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """For the guest: how much is coming back and where it stands (the least settled refund decides)."""
    refunds = [r for r in order.get("refunds") or [] if r.get("status") != "kept"]  # kept: nothing is coming back
    if not refunds:
        return None
    rank = {"failed": 0, "held": 0, "processing": 1, "due": 1, "pending": 2, "processed": 3, "done": 3}
    worst = min(refunds, key=lambda r: rank.get(r.get("status"), 1))
    state = {"held": "held", "failed": "processing", "processing": "processing", "due": "due", "pending": "on_its_way",
             "processed": "refunded", "done": "refunded"}.get(worst.get("status"), "processing")
    return {"amount": round(sum(int(r.get("amount_paise") or 0) for r in refunds) / 100, 2),
            "method": worst.get("method"), "state": state}
