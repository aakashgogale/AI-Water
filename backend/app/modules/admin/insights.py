"""
"Where does the money come from" for the Reports page, for whatever date range the owner picks:

  ai_waiter      chats with the AI waiter, the orders it helped build, their value and share of sales
  suggestions    dishes added from "Complete your meal" and what they brought in
  guests         new versus returning guests (by phone number) and what each group spent
  cancellations  cancelled and expired orders, why, by whom, and the value lost
  discounts      what promo codes cost, code by code

Everything is computed from what the app already records (orders, their items and history, the AI chat log);
nothing is estimated. The first three are part of the Growth insights feature (advanced_analytics): on a plan
without it they come back as {"locked": True} so the panel can show what upgrading unlocks.
"""

from collections import defaultdict
from datetime import datetime
from typing import Any, Dict, List, Optional

from app.timeutil import IST, as_utc

DEAD = ("cancelled", "expired")
TOP_N = 5


def _total(order: Dict[str, Any]) -> int:
    return int(order.get("total_paise") or 0)


def _pct(part: float, whole: float) -> Optional[float]:
    return round(part / whole * 100, 1) if whole else None


def _range_query(cafe_id: Optional[str], start: Optional[datetime], end: Optional[datetime]) -> Dict[str, Any]:
    query: Dict[str, Any] = {}
    if cafe_id:
        query["cafe_id"] = cafe_id
    if start or end:
        query["created_at"] = {}
        if start:
            query["created_at"]["$gte"] = start
        if end:
            query["created_at"]["$lt"] = end
    return query


# ----------------------------------------------------------------------------- AI waiter

async def ai_waiter_block(db, cafe_id, start, end, live: List[Dict[str, Any]]) -> Dict[str, Any]:
    rows = await db.ai_conversations.aggregate([
        {"$match": _range_query(cafe_id, start, end)},
        {"$group": {"_id": "$session_id", "messages": {"$sum": 1}}},
    ]).to_list(length=None)
    chat_sessions = {r["_id"] for r in rows if r["_id"]}
    messages = sum(int(r["messages"]) for r in rows)

    ai_orders = [o for o in live if o.get("source") == "ai_waiter"]
    others = [o for o in live if o.get("source") != "ai_waiter"]
    ai_revenue = sum(_total(o) for o in ai_orders)
    gross = sum(_total(o) for o in live)
    ordering_sessions = {o.get("session_id") for o in ai_orders if o.get("session_id")} & chat_sessions

    dishes: Dict[str, Dict[str, int]] = defaultdict(lambda: {"quantity": 0, "revenue_paise": 0})
    for o in ai_orders:
        for item in o.get("items") or []:
            row = dishes[item.get("name") or "Item"]
            row["quantity"] += int(item.get("quantity") or 0)
            row["revenue_paise"] += int(item.get("line_total_paise") or 0)

    return {
        "chats": len(chat_sessions),
        "messages": messages,
        "orders": len(ai_orders),
        "revenue_paise": ai_revenue,
        "share_of_sales_pct": _pct(ai_revenue, gross),
        # Of the tables that chatted, how many went on to order through the waiter.
        "conversion_pct": _pct(len(ordering_sessions), len(chat_sessions)),
        "avg_order_paise": ai_revenue // len(ai_orders) if ai_orders else 0,
        "avg_other_order_paise": sum(_total(o) for o in others) // len(others) if others else 0,
        "top_dishes": [{"name": n, **v} for n, v in sorted(dishes.items(), key=lambda kv: kv[1]["revenue_paise"], reverse=True)[:TOP_N]],
    }


# ----------------------------------------------------------------------------- "Complete your meal"

def suggestions_block(live: List[Dict[str, Any]]) -> Dict[str, Any]:
    dishes: Dict[str, Dict[str, int]] = defaultdict(lambda: {"quantity": 0, "revenue_paise": 0})
    orders_with = 0
    for o in live:
        hit = False
        for item in o.get("items") or []:
            if item.get("source") != "suggestion":
                continue
            hit = True
            row = dishes[item.get("name") or "Item"]
            row["quantity"] += int(item.get("quantity") or 0)
            row["revenue_paise"] += int(item.get("line_total_paise") or 0)
        orders_with += hit
    revenue = sum(v["revenue_paise"] for v in dishes.values())
    return {
        "items": sum(v["quantity"] for v in dishes.values()),
        "revenue_paise": revenue,
        "orders": orders_with,
        "orders_pct": _pct(orders_with, len(live)),
        "share_of_sales_pct": _pct(revenue, sum(_total(o) for o in live)),
        "top_dishes": [{"name": n, **v} for n, v in sorted(dishes.items(), key=lambda kv: kv[1]["revenue_paise"], reverse=True)[:TOP_N]],
    }


# ----------------------------------------------------------------------------- guests

async def guests_block(db, cafe_id, start, live: List[Dict[str, Any]]) -> Dict[str, Any]:
    """A guest is a phone number at a restaurant; returning = ordered there before this range, or on 2+ days in it."""
    key = lambda o: (o.get("cafe_id"), o.get("customer_phone"))  # noqa: E731
    with_phone = [o for o in live if o.get("customer_phone")]
    guests = {key(o) for o in with_phone}

    before: set = set()
    if guests and start:
        phones = list({p for _, p in guests})
        match: Dict[str, Any] = {"customer_phone": {"$in": phones}, "order_status": {"$nin": list(DEAD)}, "created_at": {"$lt": start}}
        if cafe_id:
            match["cafe_id"] = cafe_id
        rows = await db.orders.aggregate([
            {"$match": match},
            {"$group": {"_id": {"c": "$cafe_id", "p": "$customer_phone"}}},
        ]).to_list(length=None)
        before = {(r["_id"]["c"], r["_id"]["p"]) for r in rows}

    days: Dict[Any, set] = defaultdict(set)
    spend: Dict[Any, int] = defaultdict(int)
    for o in with_phone:
        created = as_utc(o.get("created_at"))
        if created:
            days[key(o)].add(created.astimezone(IST).date())
        spend[key(o)] += _total(o)
    returning = {g for g in guests if g in before or len(days[g]) > 1}

    returning_revenue = sum(spend[g] for g in returning)
    return {
        "guests": len(guests),
        "new": len(guests) - len(returning),
        "returning": len(returning),
        "repeat_rate_pct": _pct(len(returning), len(guests)),
        "returning_revenue_paise": returning_revenue,
        "new_revenue_paise": sum(spend.values()) - returning_revenue,
        "returning_share_of_sales_pct": _pct(returning_revenue, sum(_total(o) for o in live)),
        "orders_without_phone": len(live) - len(with_phone),
    }


# ----------------------------------------------------------------------------- cancellations

def _end_entry(order: Dict[str, Any]) -> Dict[str, Any]:
    want = f"order:{order.get('order_status')}"
    for entry in reversed(order.get("status_history") or []):
        if entry.get("status") == want:
            return entry
    return {}


def cancellation_reason(order: Dict[str, Any]) -> str:
    if order.get("order_status") == "expired":
        return "Not paid in time"
    note = " ".join(str(_end_entry(order).get("notes") or "").split()).rstrip(".")
    return (note[0].upper() + note[1:]) if note else "No reason given"


def cancellations_block(orders: List[Dict[str, Any]]) -> Dict[str, Any]:
    dead = [o for o in orders if o.get("order_status") in DEAD]
    reasons: Dict[str, Dict[str, Any]] = {}
    by_whom: Dict[str, int] = defaultdict(int)
    for o in dead:
        reason = cancellation_reason(o)
        row = reasons.setdefault(reason.lower(), {"reason": reason, "orders": 0, "value_paise": 0})
        row["orders"] += 1
        row["value_paise"] += _total(o)
        actor = _end_entry(o).get("actor_type") or "system"
        by_whom["staff" if actor == "staff" else "guest" if actor == "customer" else "automatic"] += 1
    return {
        "orders": len(dead),
        "cancelled": sum(1 for o in dead if o.get("order_status") == "cancelled"),
        "expired": sum(1 for o in dead if o.get("order_status") == "expired"),
        "rate_pct": _pct(len(dead), len(orders)),
        "lost_paise": sum(_total(o) for o in dead),
        "by_whom": dict(by_whom),
        "reasons": sorted(reasons.values(), key=lambda r: (r["orders"], r["value_paise"]), reverse=True),
    }


# ----------------------------------------------------------------------------- discounts

def discounts_block(live: List[Dict[str, Any]]) -> Dict[str, Any]:
    codes: Dict[str, Dict[str, Any]] = {}
    for o in live:
        off = int(o.get("discount_paise") or 0)
        if not off:
            continue
        code = (o.get("applied_deal_code") or "").strip().upper() or "Other discounts"
        row = codes.setdefault(code, {"code": code, "orders": 0, "discount_paise": 0, "revenue_paise": 0})
        row["orders"] += 1
        row["discount_paise"] += off
        row["revenue_paise"] += _total(o)
    total = sum(r["discount_paise"] for r in codes.values())
    gross = sum(_total(o) for o in live)
    return {
        "discount_paise": total,
        "orders": sum(r["orders"] for r in codes.values()),
        # What the discounts cost as a share of what those sales would have been without them.
        "pct_of_sales": _pct(total, gross + total),
        "by_code": sorted(codes.values(), key=lambda r: r["discount_paise"], reverse=True),
    }


# ----------------------------------------------------------------------------- all together

async def report_insights(
    db,
    cafe_id: Optional[str],
    start: Optional[datetime],
    end: Optional[datetime],
    orders: List[Dict[str, Any]],
    *,
    growth_unlocked: bool,
) -> Dict[str, Any]:
    live = [o for o in orders if o.get("order_status") not in DEAD]
    locked = {"locked": True}
    return {
        "ai_waiter": await ai_waiter_block(db, cafe_id, start, end, live) if growth_unlocked else locked,
        "suggestions": suggestions_block(live) if growth_unlocked else locked,
        "guests": await guests_block(db, cafe_id, start, live) if growth_unlocked else locked,
        "cancellations": cancellations_block(orders),
        "discounts": discounts_block(live),
    }
