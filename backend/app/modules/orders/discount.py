"""
A manual discount on an order that isn't paid yet (7.4): a percent or an amount, with a reason, by someone with the
Discounts right (staff up to a limit, owners any). It sits on top of any deal or points discount, so it can be
changed or removed without touching those. GST and the service charge follow at the rates the order was placed with,
and a bill already printed shows the new total with the same number (as when a dish is taken off).
"""
from typing import Any, Dict, Optional

from bson import ObjectId
from pymongo import ReturnDocument

from app.timeutil import utcnow

STAFF_LIMIT_BP = 2000  # staff may give up to 20% of the food; owners any amount
LOCKED_PAYMENT = ("paid", "verified", "submitted")
LOCKED_STATUS = ("cancelled", "expired", "completed")


class DiscountError(Exception):
    def __init__(self, status_code: int, detail: str):
        self.status_code, self.detail = status_code, detail


def _scale(part: int, new: int, old: int) -> int:
    return round(part * new / old) if old else 0


def manual_amount(subtotal: int, other_discount: int, kind: str, value: int) -> int:
    """Paise off for `value` (basis points of the food after other discounts, or paise), never below zero food."""
    room = max(0, subtotal - other_discount)
    if kind == "percent":
        if not 0 <= value <= 10_000:
            raise DiscountError(400, "A percent discount is between 0 and 100%")
        return room * value // 10_000
    if kind == "amount":
        if value < 0:
            raise DiscountError(400, "The discount can't be negative")
        return min(value, room)
    raise DiscountError(400, "kind is percent or amount")


def money_with(order: Dict[str, Any], manual: int) -> Dict[str, int]:
    """The order's money with a manual discount of `manual` paise (replacing any earlier one)."""
    subtotal = int(order.get("subtotal_paise") or 0)
    discount = int(order.get("discount_paise") or 0)
    other = discount - int((order.get("manual_discount") or {}).get("paise") or 0)
    tax, service = int(order.get("tax_paise") or 0), int(order.get("service_charge_paise") or 0)
    old_taxable = max(0, subtotal - discount)
    taxable = max(0, subtotal - other - manual)
    if not old_taxable and taxable:
        raise DiscountError(409, "This order's tax rates can't be worked out; take the discount off at the counter instead")
    extra = int(order.get("total_paise") or 0) - (old_taxable + tax + service)
    new_tax, new_service = _scale(tax, taxable, old_taxable), _scale(service, taxable, old_taxable)
    return {"discount_paise": other + manual, "tax_paise": new_tax, "service_charge_paise": new_service,
            "total_paise": taxable + new_tax + new_service + max(0, extra)}


async def apply(db, cafe_id: str, order_id: str, *, kind: str, value: int, reason: str, actor: Dict[str, Any], is_owner: bool) -> Dict[str, Any]:
    order = await db.orders.find_one({"_id": ObjectId(order_id) if ObjectId.is_valid(order_id) else order_id, "cafe_id": cafe_id})
    if not order:
        raise DiscountError(404, "Order not found")
    if order.get("order_status") in LOCKED_STATUS:
        raise DiscountError(409, f"A {order['order_status']} order can't be discounted")
    if order.get("payment_status") in LOCKED_PAYMENT or any(int(p.get("amount_paise") or 0) for p in order.get("payments") or []):
        raise DiscountError(409, "Payment has started on this order; discounts go on before payment")
    subtotal = int(order.get("subtotal_paise") or 0)
    other = int(order.get("discount_paise") or 0) - int((order.get("manual_discount") or {}).get("paise") or 0)
    paise = manual_amount(subtotal, other, kind, int(value))
    if not is_owner and paise * 10_000 > max(0, subtotal - other) * STAFF_LIMIT_BP:
        raise DiscountError(403, f"Staff can give up to {STAFF_LIMIT_BP // 100}% off; ask the owner for more")
    money = money_with(order, paise)
    now = utcnow()
    who = actor.get("name") or "staff"
    label = f"{value / 100:g}%" if kind == "percent" else f"₹{paise / 100:,.2f}"
    note = f"Discount removed by {who}: {reason}" if not paise else f"Discount {label} (₹{paise / 100:,.2f}) by {who}: {reason}"
    sets: Dict[str, Any] = {**money, "updated_at": now,
                            "manual_discount": ({"kind": kind, "value": int(value), "paise": paise, "reason": reason, "by": who,
                                                 "by_id": actor.get("id"), "at": now} if paise else None)}
    updated = await db.orders.find_one_and_update(
        {"_id": order["_id"], "updated_at": order.get("updated_at"), "payment_status": {"$nin": list(LOCKED_PAYMENT)}},
        {"$set": sets, "$push": {"status_history": {"status": "order:discount", "actor_type": "staff", "actor_id": actor.get("id"),
                                                    "actor_name": who, "timestamp": now, "notes": note}}},
        return_document=ReturnDocument.AFTER)
    if not updated:
        raise DiscountError(409, "The order changed meanwhile; open it again")
    return updated


def summary(order: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    m = order.get("manual_discount")
    return {k: m[k] for k in ("kind", "value", "paise", "reason", "by")} if m else None
