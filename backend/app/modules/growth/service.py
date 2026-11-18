"""
Growth: how a restaurant is doing since it started using HelloTable.

Everything comes from the restaurant's own orders, its guests' visits (diner_events, recorded by the diner app)
and, for "before HelloTable", the monthly figures the owner entered: HelloTable has no data from before it was used.
Money is in paise; months and days are IST.
"""
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional, Tuple

from app.modules.admin.analytics import prep_minutes
from app.modules.cafes.repository import CafeRepository
from app.modules.menu.repository import MenuRepository, hidden_category_names
from app.timeutil import IST, as_utc, month_bounds, utcnow

EXCLUDED_STATUSES = ["cancelled", "expired"]
EVENT_TYPES = ("scan", "menu_view", "add_to_cart", "checkout_open")
WINDOW_DAYS = 30
DAILY_DAYS = 60
MAX_ORDERS = 50_000

FUNNEL_STEPS = [
    ("scan", "Opened the table link"),
    ("menu_view", "Browsed the menu"),
    ("add_to_cart", "Added a dish"),
    ("checkout_open", "Opened checkout"),
    ("ordered", "Placed an order"),
]

DROP_OFF_TIPS = {
    ("scan", "menu_view"): "Guests scanned the QR but left before browsing the menu — check table Wi-Fi and welcome screen speed.",
    ("menu_view", "add_to_cart"): "Guests browsed the menu without adding a dish — add clear dish photos, Chef's Special badges, and appealing descriptions.",
    ("add_to_cart", "checkout_open"): "Guests added dishes to the cart but didn't open checkout — review prices, taxes, or try a welcome offer.",
    ("checkout_open", "ordered"): "Guests reached payment but didn't complete the order — check UPI/online payment options or consider pay-after mode.",
}

ORDER_FIELDS = {
    "created_at": 1, "total_paise": 1, "discount_paise": 1, "applied_deal_code": 1, "source": 1,
    "customer_phone": 1, "visitor_id": 1, "status_history": 1,
    "items.item_id": 1, "items.name": 1, "items.quantity": 1, "items.line_total_paise": 1, "items.source": 1,
}


def pct_change(now: float, before: float) -> Optional[float]:
    """Percent change, or None when there is nothing to compare against."""
    if not before:
        return None
    return round((now - before) / before * 100, 1)


def _when(order: Dict[str, Any]) -> datetime:
    return as_utc(order["created_at"])


def _between(orders: Iterable[Dict[str, Any]], start: datetime, end: datetime) -> List[Dict[str, Any]]:
    return [o for o in orders if start <= _when(o) < end]


def _period(orders: List[Dict[str, Any]]) -> Dict[str, Any]:
    revenue = sum(int(o.get("total_paise") or 0) for o in orders)
    preps = [m for m in (prep_minutes(o) for o in orders) if m is not None]
    return {
        "revenue_paise": revenue,
        "orders": len(orders),
        "avg_order_value_paise": revenue // len(orders) if orders else 0,
        "avg_prep_minutes": round(sum(preps) / len(preps), 1) if preps else None,
    }


def _compare(now: Dict[str, Any], before: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "now": now,
        "before": before,
        "change_pct": {
            "revenue": pct_change(now["revenue_paise"], before["revenue_paise"]),
            "orders": pct_change(now["orders"], before["orders"]),
            "avg_order_value": pct_change(now["avg_order_value_paise"], before["avg_order_value_paise"]),
        },
    }


def _months_back(local_now: datetime, count: int) -> List[Tuple[int, int]]:
    y, m, keys = local_now.year, local_now.month, []
    for _ in range(count):
        keys.append((y, m))
        y, m = (y - 1, 12) if m == 1 else (y, m - 1)
    return list(reversed(keys))


def _quantities(orders: List[Dict[str, Any]]) -> Counter:
    qty: Counter = Counter()
    for o in orders:
        for item in o.get("items", []):
            qty[item.get("name") or "Item"] += int(item.get("quantity") or 0)
    return qty


async def _guests(db, cafe_id: str, window: List[Dict[str, Any]], window_start: datetime) -> Dict[str, Any]:
    phones = {o["customer_phone"] for o in window if o.get("customer_phone")}
    first_seen: Dict[str, datetime] = {}
    if phones:
        rows = await db.orders.aggregate([
            {"$match": {"cafe_id": cafe_id, "customer_phone": {"$in": list(phones)}, "order_status": {"$nin": EXCLUDED_STATUSES}}},
            {"$group": {"_id": "$customer_phone", "first": {"$min": "$created_at"}}},
        ]).to_list(length=None)
        first_seen = {r["_id"]: as_utc(r["first"]) for r in rows}
    days_seen: Dict[str, set] = defaultdict(set)
    for o in window:
        if o.get("customer_phone"):
            days_seen[o["customer_phone"]].add(_when(o).astimezone(IST).date())
    # Returning: ordered here before this window, or on more than one day within it.
    returning = {p for p in phones if (first_seen.get(p) and first_seen[p] < window_start) or len(days_seen[p]) > 1}
    return {
        "with_phone": len(phones),
        "new": len(phones) - len(returning),
        "returning": len(returning),
        "repeat_rate_pct": round(len(returning) / len(phones) * 100, 1) if phones else None,
        "orders_without_phone": sum(1 for o in window if not o.get("customer_phone")),
    }


async def _funnel(db, cafe_id: str, window: List[Dict[str, Any]], window_start: datetime, funnel_days: int = WINDOW_DAYS) -> Dict[str, Any]:
    rows = await db.diner_events.aggregate([
        {"$match": {"cafe_id": cafe_id, "created_at": {"$gte": window_start}}},
        {"$group": {"_id": "$type", "visitors": {"$addToSet": "$visitor_id"}}},
    ]).to_list(length=None)
    seen = {r["_id"]: set(r["visitors"]) for r in rows}
    scan_set = seen.get("scan", set())

    # Strictly monotonic funnel scoped to guests who opened the link in this window:
    # every later step implies the earlier steps, so percentages never exceed 100%.
    ordered_set = {o["visitor_id"] for o in window if o.get("visitor_id")} & scan_set
    checkout_set = (seen.get("checkout_open", set()) & scan_set) | ordered_set
    cart_set = (seen.get("add_to_cart", set()) & scan_set) | checkout_set
    menu_set = (seen.get("menu_view", set()) & scan_set) | cart_set

    counts = {
        "scan": len(scan_set),
        "menu_view": len(menu_set),
        "add_to_cart": len(cart_set),
        "checkout_open": len(checkout_set),
        "ordered": len(ordered_set),
    }

    first = await db.diner_events.find_one({"cafe_id": cafe_id}, {"created_at": 1}, sort=[("created_at", 1)])
    top = counts["scan"]
    steps = []
    biggest_drop = None

    for idx, (key, label) in enumerate(FUNNEL_STEPS):
        v = counts[key]
        prev_key, prev_label = FUNNEL_STEPS[idx - 1] if idx > 0 else (None, None)
        prev_v = counts[prev_key] if prev_key else None
        dropped = max(0, prev_v - v) if prev_v is not None else 0
        pct_of_prev = round(v / prev_v * 100, 1) if prev_v else None
        drop_pct = round(dropped / prev_v * 100, 1) if prev_v else None

        steps.append({
            "key": key,
            "label": label,
            "visitors": v,
            "pct_of_first": round(v / top * 100, 1) if top else None,
            "pct_of_prev": pct_of_prev,
            "dropped_from_prev": dropped,
        })

        if prev_key and dropped > 0:
            if biggest_drop is None or dropped > biggest_drop["dropped"]:
                biggest_drop = {
                    "from_key": prev_key,
                    "from_label": prev_label,
                    "to_key": key,
                    "to_label": label,
                    "dropped": dropped,
                    "drop_pct": drop_pct,
                    "tip": DROP_OFF_TIPS.get((prev_key, key), ""),
                }

    return {
        "days": funnel_days,
        "tracking_since": as_utc(first["created_at"]) if first else None,
        "conversion_pct": round(counts["ordered"] / top * 100, 1) if top else None,
        "biggest_drop": biggest_drop,
        "steps": steps,
    }


async def _items(db, cafe_id: str, now_window: List[Dict[str, Any]], prev_window: List[Dict[str, Any]]) -> Dict[str, Any]:
    now_qty, prev_qty = _quantities(now_window), _quantities(prev_window)
    names = set(now_qty) | set(prev_qty)
    changes = [{"name": n, "now": now_qty[n], "before": prev_qty[n], "change": now_qty[n] - prev_qty[n]} for n in names]
    rising = sorted((c for c in changes if c["change"] > 0), key=lambda c: (-c["change"], c["name"]))[:5]
    falling = sorted((c for c in changes if c["change"] < 0), key=lambda c: (c["change"], c["name"]))[:5]

    sold_ids = {str(i.get("item_id")) for o in now_window for i in o.get("items", [])}
    hidden = await hidden_category_names(db, cafe_id)
    menu = [
        i for i in await MenuRepository(db).get_published_menu(cafe_id)
        if i.get("is_available", True) and (i.get("category") or "").strip().lower() not in hidden
    ]
    unsold = sorted(i["name"] for i in menu if str(i["_id"]) not in sold_ids)
    return {"rising": rising, "falling": falling, "not_ordered_count": len(unsold), "not_ordered": unsold[:8]}


async def growth_summary(db, cafe_id: str, months: int = 6, funnel_days: int = WINDOW_DAYS) -> Dict[str, Any]:
    now = utcnow()
    local_now = now.astimezone(IST)
    cafe = await CafeRepository(db).get_by_id(cafe_id) or {}

    first = await db.orders.find_one(
        {"cafe_id": cafe_id, "order_status": {"$nin": EXCLUDED_STATUSES}}, {"created_at": 1}, sort=[("created_at", 1)]
    )
    started_at = as_utc(first["created_at"]) if first else as_utc(cafe.get("created_at"))

    month_keys = _months_back(local_now, months)
    since = min(month_bounds(*month_keys[0])[0], now - timedelta(days=max(DAILY_DAYS, 2 * WINDOW_DAYS, funnel_days)))
    orders = await db.orders.find(
        {"cafe_id": cafe_id, "created_at": {"$gte": since}, "order_status": {"$nin": EXCLUDED_STATUSES}}, ORDER_FIELDS
    ).to_list(length=MAX_ORDERS)

    # This month so far vs the same days of last month (a fair comparison mid-month).
    cur_start, _ = month_bounds(local_now.year, local_now.month)
    prev_y, prev_m = month_keys[-2] if len(month_keys) > 1 else _months_back(local_now, 2)[0]
    prev_start, prev_end = month_bounds(prev_y, prev_m)
    this_month = _compare(_period(_between(orders, cur_start, now)), _period(_between(orders, prev_start, min(prev_start + (now - cur_start), prev_end))))

    window_start = now - timedelta(days=WINDOW_DAYS)
    window = _between(orders, window_start, now)
    prev_window = _between(orders, window_start - timedelta(days=WINDOW_DAYS), window_start)
    last_30 = _compare(_period(window), _period(prev_window))

    baseline = cafe.get("growth_baseline") or None
    vs_baseline = None
    if baseline:
        b_rev, b_orders = int(baseline.get("monthly_sales_paise") or 0), int(baseline.get("monthly_orders") or 0)
        b_aov = b_rev // b_orders if b_orders else 0
        vs_baseline = {
            "revenue_pct": pct_change(last_30["now"]["revenue_paise"], b_rev),
            "orders_pct": pct_change(last_30["now"]["orders"], b_orders),
            "avg_order_value_pct": pct_change(last_30["now"]["avg_order_value_paise"], b_aov),
            "baseline_avg_order_value_paise": b_aov,
        }

    monthly = []
    for y, m in month_keys:
        start, end = month_bounds(y, m)
        period = _period(_between(orders, start, end))
        monthly.append({
            "month": f"{y:04d}-{m:02d}",
            "label": datetime(y, m, 1).strftime("%b %Y"),
            "revenue_paise": period["revenue_paise"],
            "orders": period["orders"],
            "partial": (y, m) == (local_now.year, local_now.month),
            "before_hellotable": bool(started_at and end <= started_at),
            "hellotable_started": bool(started_at and start <= started_at < end),
        })

    by_day: Dict[str, List[int]] = defaultdict(lambda: [0, 0])
    for o in orders:
        key = _when(o).astimezone(IST).date().isoformat()
        by_day[key][0] += int(o.get("total_paise") or 0)
        by_day[key][1] += 1
    today = local_now.date()
    started_day = started_at.astimezone(IST).date() if started_at else None
    daily = []
    for back in range(DAILY_DAYS - 1, -1, -1):
        day = today - timedelta(days=back)
        revenue, count = by_day.get(day.isoformat(), [0, 0])
        daily.append({"date": day.isoformat(), "revenue_paise": revenue, "orders": count, "hellotable_started": day == started_day})

    ai_orders = [o for o in window if o.get("source") == "ai_waiter"]
    suggested = [i for o in window for i in o.get("items", []) if i.get("source") == "suggestion"]
    dealt = [o for o in window if o.get("applied_deal_code")]
    attribution = {
        "ai_waiter": {"orders": len(ai_orders), "revenue_paise": sum(int(o.get("total_paise") or 0) for o in ai_orders)},
        "suggestions": {
            "items": sum(int(i.get("quantity") or 0) for i in suggested),
            "revenue_paise": sum(int(i.get("line_total_paise") or 0) for i in suggested),
        },
        "deals": {
            "orders": len(dealt),
            "revenue_paise": sum(int(o.get("total_paise") or 0) for o in dealt),
            "discount_paise": sum(int(o.get("discount_paise") or 0) for o in dealt),
        },
    }

    return {
        "generated_at": now,
        "started_at": started_at,
        "window_days": WINDOW_DAYS,
        "baseline": {
            "monthly_sales_paise": int(baseline.get("monthly_sales_paise") or 0),
            "monthly_orders": int(baseline.get("monthly_orders") or 0),
            "recorded_at": as_utc(baseline.get("recorded_at")),
        } if baseline else None,
        "vs_baseline": vs_baseline,
        "this_month": this_month,
        "last_30_days": last_30,
        "monthly": monthly,
        "daily": daily,
        "attribution": attribution,
        "guests": await _guests(db, cafe_id, window, window_start),
        "funnel": await _funnel(
            db,
            cafe_id,
            _between(orders, now - timedelta(days=funnel_days), now),
            now - timedelta(days=funnel_days),
            funnel_days=funnel_days,
        ),
        "items": await _items(db, cafe_id, window, prev_window),
    }


async def record_event(db, cafe_id: str, event_type: str, visitor_id: str, table_number: Optional[str]) -> None:
    """One record per guest, type and IST day, so a reload or a second visit that day counts once."""
    now = utcnow()
    await db.diner_events.update_one(
        {"cafe_id": cafe_id, "type": event_type, "visitor_id": visitor_id, "day": now.astimezone(IST).date().isoformat()},
        {"$setOnInsert": {"created_at": now, "table_number": table_number}},
        upsert=True,
    )
