"""
Day close: what the system recorded as collected (cash / UPI / card) for one IST business day, which
orders are still unpaid, and the restaurant's own count of the drawer, bank app and card machine.

An order belongs to the day it was placed. Money counts as collected once the payment is "paid"
(cash, card or UPI recorded by staff) or "verified" (a diner's UPI reference approved by staff).
"""

from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Dict, List, Optional

from app.modules.admin.analytics import DEAD_STATUSES, is_collected
from app.modules.orders.place import place_label
from app.modules.orders.service import make_order_no
from app.timeutil import IST, as_utc, utcnow

METHODS = ("cash", "manual_upi", "card")
METHOD_LABELS = {"cash": "Cash", "manual_upi": "UPI", "card": "Card", "other": "Other"}
# Older or alternative names for the same drawer.
METHOD_ALIASES = {"counter": "cash", "upi": "manual_upi"}

# Orders that reached the guest but were never paid: the leak this screen exists to catch.
SERVED_STATUSES = ("served", "completed")


def today_ist() -> date:
    return utcnow().astimezone(IST).date()


def day_bounds(day: date):
    """[start, end) of an IST calendar day, in UTC."""
    start = datetime.combine(day, time.min, tzinfo=IST).astimezone(timezone.utc)
    return start, start + timedelta(days=1)


def method_key(order: Dict[str, Any]) -> str:
    payments = order.get("payments") or []
    raw = payments[-1].get("method") if payments and payments[-1].get("method") else order.get("payment_method")
    # An enum saved as-is (e.g. PaymentMethod.MANUAL_UPI) still means its value.
    raw = str(getattr(raw, "value", raw) or "").lower()
    raw = METHOD_ALIASES.get(raw, raw)
    return raw if raw in METHODS else "other"


def _unpaid_reason(order: Dict[str, Any]) -> Dict[str, str]:
    pay = order.get("payment_status")
    status = order.get("order_status")
    if pay == "submitted":
        return {"code": "to_verify", "label": "UPI to verify"}
    if pay == "rejected":
        return {"code": "rejected", "label": "Payment rejected"}
    if status in SERVED_STATUSES:
        return {"code": "served_unpaid", "label": "Served, not paid"}
    if status == "awaiting_payment":
        return {"code": "awaiting_payment", "label": "Waiting for UPI payment"}
    if pay == "bill_requested":
        return {"code": "bill_requested", "label": "Bill requested"}
    return {"code": "in_progress", "label": "Still at the table"}


# Most urgent first: food already served without payment, then references waiting for a decision.
_REASON_ORDER = {"served_unpaid": 0, "rejected": 1, "to_verify": 2, "bill_requested": 3, "in_progress": 4, "awaiting_payment": 5}


async def day_summary(db, cafe_id: str, day: date) -> Dict[str, Any]:
    start, end = day_bounds(day)
    orders = await db.orders.find(
        {"cafe_id": cafe_id, "created_at": {"$gte": start, "$lt": end}},
        {
            "order_no": 1, "table_number": 1, "customer_name": 1, "order_status": 1, "payment_status": 1,
            "payment_method": 1, "payments": 1, "total_paise": 1, "created_at": 1, "order_type": 1, "token_no": 1,
        },
    ).to_list(length=10_000)

    recorded = {m: {"paise": 0, "orders": 0} for m in (*METHODS, "other")}
    billed = collected = cancelled_paise = cancelled_orders = live_orders = 0
    unpaid: List[Dict[str, Any]] = []

    for o in orders:
        total = int(o.get("total_paise") or 0)
        if o.get("order_status") in DEAD_STATUSES:
            cancelled_orders += 1
            cancelled_paise += total
            continue
        live_orders += 1
        billed += total
        if is_collected(o):
            accepted = [p for p in o.get("payments") or [] if p.get("verified_at") and not p.get("rejection_reason")]
            if len(accepted) > 1 and sum(int(p.get("amount_paise") or 0) for p in accepted) == total:
                # Split bill: each part under the method it was paid with.
                for key in {method_key({"payments": [p]}) for p in accepted}:
                    recorded[key]["orders"] += 1
                for p in accepted:
                    recorded[method_key({"payments": [p]})]["paise"] += int(p.get("amount_paise") or 0)
            else:
                key = method_key(o)
                recorded[key]["paise"] += total
                recorded[key]["orders"] += 1
            collected += total
            continue
        reason = _unpaid_reason(o)
        unpaid.append({
            "id": str(o["_id"]),
            "order_no": o.get("order_no") or make_order_no(o["_id"]),
            "table_number": o.get("table_number"),
            "order_type": o.get("order_type"),
            "token_no": o.get("token_no"),
            "place": place_label(o),
            "customer_name": o.get("customer_name"),
            "order_status": o.get("order_status"),
            "payment_status": o.get("payment_status"),
            "total_paise": total,
            "created_at": as_utc(o.get("created_at")),
            "reason": reason["code"],
            "reason_label": reason["label"],
        })

    unpaid.sort(key=lambda u: (_REASON_ORDER.get(u["reason"], 9), u["created_at"] or start))
    by_method = [
        {"method": m, "label": METHOD_LABELS[m], "recorded_paise": recorded[m]["paise"], "orders": recorded[m]["orders"]}
        for m in METHODS
    ]
    if recorded["other"]["orders"]:
        by_method.append({"method": "other", "label": METHOD_LABELS["other"], "recorded_paise": recorded["other"]["paise"], "orders": recorded["other"]["orders"]})

    close = await db.day_closes.find_one({"cafe_id": cafe_id, "day": day.isoformat()})
    return {
        "day": day.isoformat(),
        "is_today": day == today_ist(),
        "orders": live_orders,
        "billed_paise": billed,
        "collected_paise": collected,
        "unpaid_paise": billed - collected,
        "unpaid_orders": len(unpaid),
        "served_unpaid_orders": sum(1 for u in unpaid if u["reason"] == "served_unpaid"),
        "cancelled_orders": cancelled_orders,
        "cancelled_paise": cancelled_paise,
        "by_method": by_method,
        "unpaid": unpaid,
        "close": serialize_close(close),
    }


def serialize_close(doc: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not doc:
        return None
    return {
        "day": doc["day"],
        "opening_cash_paise": doc.get("opening_cash_paise", 0),
        "lines": doc.get("lines", []),
        "total_difference_paise": doc.get("total_difference_paise", 0),
        "unpaid_orders": doc.get("unpaid_orders", 0),
        "unpaid_paise": doc.get("unpaid_paise", 0),
        "collected_paise": doc.get("collected_paise", 0),
        "billed_paise": doc.get("billed_paise", 0),
        "notes": doc.get("notes") or "",
        "closed_by": doc.get("closed_by"),
        "closed_at": as_utc(doc.get("closed_at")),
        "revision": doc.get("revision", 1),
    }


async def close_day(
    db,
    cafe_id: str,
    day: date,
    *,
    counted: Dict[str, int],
    opening_cash_paise: int,
    notes: Optional[str],
    closed_by: str,
    closed_by_id: str,
) -> Dict[str, Any]:
    """
    Saves the restaurant's count against the system's figures as they stand right now. Closing the same day
    again (after collecting a late payment, say) replaces the record and bumps its revision.
    """
    summary = await day_summary(db, cafe_id, day)
    lines = []
    for row in summary["by_method"]:
        method = row["method"]
        if method not in METHODS:
            continue
        # The drawer also holds the float it started the day with.
        expected = row["recorded_paise"] + (opening_cash_paise if method == "cash" else 0)
        got = int(counted.get(method, 0))
        lines.append({
            "method": method,
            "label": row["label"],
            "recorded_paise": row["recorded_paise"],
            "expected_paise": expected,
            "counted_paise": got,
            "difference_paise": got - expected,
        })

    now = utcnow()
    existing = await db.day_closes.find_one({"cafe_id": cafe_id, "day": day.isoformat()}, {"revision": 1})
    doc = {
        "cafe_id": cafe_id,
        "day": day.isoformat(),
        "opening_cash_paise": opening_cash_paise,
        "lines": lines,
        "total_difference_paise": sum(line["difference_paise"] for line in lines),
        "billed_paise": summary["billed_paise"],
        "collected_paise": summary["collected_paise"],
        "unpaid_orders": summary["unpaid_orders"],
        "unpaid_paise": summary["unpaid_paise"],
        "notes": (notes or "").strip()[:500],
        "closed_by": closed_by,
        "closed_by_id": closed_by_id,
        "closed_at": now,
        "revision": (existing or {}).get("revision", 0) + 1,
    }
    await db.day_closes.update_one({"cafe_id": cafe_id, "day": day.isoformat()}, {"$set": doc}, upsert=True)
    summary["close"] = serialize_close(doc)
    return summary


async def close_history(db, cafe_id: str, limit: int = 30) -> List[Dict[str, Any]]:
    docs = await db.day_closes.find({"cafe_id": cafe_id}).sort("day", -1).limit(limit).to_list(length=limit)
    return [serialize_close(d) for d in docs]
