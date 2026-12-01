"""
Staff activity (8.3): who did what, from the orders' own history (entered, moved along, took payment, cancelled,
discounted, took dishes off, refunded) and the audit log (expenses, bookings, screens, settings ...). Read-only.
"""
from collections import Counter
from datetime import datetime
from typing import Any, Dict, List

from app.timeutil import IST, as_utc

SENSITIVE = {
    "order:cancelled": "Cancelled the order",
    "order:discount": "Discount",
    "items:unavailable": "Took dishes off",
    "payment:refunded": "Refund",
    "payment:kept": "Kept a late payment",
    "payment:rejected": "Rejected a payment",
}
COUNTERS = ("orders_entered", "moved_along", "payments", "cancels", "discounts", "taken_off", "refunds", "other_actions")
MAX_EVENTS = 500


def _bucket(status: str) -> str:
    if status == "order:new":
        return "orders_entered"
    if status == "order:cancelled":
        return "cancels"
    if status == "order:discount":
        return "discounts"
    if status == "items:unavailable":
        return "taken_off"
    if status in ("payment:paid", "payment:verified"):
        return "payments"
    if status in ("payment:refunded", "payment:kept"):
        return "refunds"
    return "moved_along" if status.startswith("order:") else "other_actions"


def _place(o: Dict[str, Any]) -> str:
    from app.modules.orders.place import place_label

    return place_label(o)


async def report(db, cafe_id: str, start: datetime, end: datetime) -> Dict[str, Any]:
    staff = {}
    async for s in db.staff_users.find({"cafe_id": cafe_id}, {"name": 1, "email": 1, "role": 1}):
        staff[str(s["_id"])] = s.get("name") or s.get("email") or "Staff"
    rows: Dict[str, Dict[str, Any]] = {}
    events: List[Dict[str, Any]] = []

    def row(key: str, name: str) -> Dict[str, Any]:
        return rows.setdefault(key, {"name": name, **{c: 0 for c in COUNTERS}, "actions": Counter()})

    async for o in db.orders.find({"cafe_id": cafe_id, "updated_at": {"$gte": start}, "created_at": {"$lt": end}},
                                  {"order_no": 1, "status_history": 1, "table_number": 1, "order_type": 1, "token_no": 1,
                                   "total_paise": 1, "manual_discount": 1}).limit(20_000):
        for h in o.get("status_history") or []:
            if h.get("actor_type") != "staff":
                continue
            at = as_utc(h.get("timestamp"))
            if not at or not (start <= at < end):
                continue
            actor_id = str(h.get("actor_id") or "")
            name = h.get("actor_name") or staff.get(actor_id) or "Staff"
            r = row(actor_id or name, name)
            status = str(h.get("status") or "")
            r[_bucket(status)] += 1
            if status in SENSITIVE:
                events.append({"at": at, "who": name, "what": SENSITIVE[status], "order_no": o.get("order_no"), "place": _place(o),
                               "note": h.get("notes") or "", "total_paise": o.get("total_paise")})
    async for a in db.audit_logs.find({"cafe_id": cafe_id, "created_at": {"$gte": start, "$lt": end}, "actor_role": {"$in": ["owner", "staff"]}},
                                      {"actor_id": 1, "actor_email": 1, "action": 1}).limit(20_000):
        actor_id = str(a.get("actor_id") or "")
        r = row(actor_id or a.get("actor_email") or "?", staff.get(actor_id) or a.get("actor_email") or "Staff")
        r["actions"][a["action"]] += 1
    out = []
    for r in rows.values():
        r["other_actions"] += sum(r["actions"].values())
        r["actions"] = [{"action": k, "count": v} for k, v in r["actions"].most_common(12)]
        out.append(r)
    out.sort(key=lambda r: (-(r["orders_entered"] + r["payments"] + r["moved_along"]), r["name"]))
    events.sort(key=lambda e: e["at"], reverse=True)
    return {"from": start, "to": end, "staff": out, "events": events[:MAX_EVENTS], "events_total": len(events)}


def events_csv(data: Dict[str, Any]) -> str:
    from app.modules.expenses.engine import rupees, to_csv

    return to_csv(["When (IST)", "Who", "What", "Order", "Place", "Order total (₹)", "Note"],
                  ([e["at"].astimezone(IST).strftime("%Y-%m-%d %H:%M"), e["who"], e["what"], e.get("order_no") or "", e["place"],
                    rupees(int(e.get("total_paise") or 0)), e["note"]] for e in data["events"]))
