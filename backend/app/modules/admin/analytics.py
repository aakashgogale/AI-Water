import asyncio
import time
from collections import defaultdict
from datetime import datetime
from typing import Any, Dict, Iterable, List, Optional
from app.logging import logger
from app.modules.platform.service import DEFAULT_SETTINGS, get_platform_settings, rupees
from app.timeutil import IST, as_utc, ist_day_start, month_bounds, utcnow

DEAD_STATUSES = ("cancelled", "expired")
ACTIVE_STATUSES = ("awaiting_payment", "new", "preparing", "ready", "served")
KITCHEN_STATUSES = ("new", "preparing", "ready")
COLLECTED_STATUSES = ("paid", "verified")
CASH_METHODS = {"cash", "counter"}
REPORT_ORDER_CAP = 5000

# Business thresholds for the CRM tier badge.
VIP_MIN_SPEND_PAISE = 500_000
VIP_MIN_ORDERS = 10


# ------------------------------------------------------------------ order helpers

def history_time(order: Dict[str, Any], status: str) -> Optional[datetime]:
    for entry in order.get("status_history", []) or []:
        if entry.get("status") == f"order:{status}":
            return as_utc(entry.get("timestamp"))
    return None


def _minutes(start: Optional[datetime], end: Optional[datetime]) -> Optional[float]:
    if not start or not end or end < start:
        return None
    return (end - start).total_seconds() / 60.0


def prep_minutes(order: Dict[str, Any]) -> Optional[float]:
    return _minutes(history_time(order, "preparing"), history_time(order, "ready"))


def order_to_ready_minutes(order: Dict[str, Any]) -> Optional[float]:
    return _minutes(as_utc(order.get("created_at")), history_time(order, "ready"))


def _mean(values: Iterable[Optional[float]]) -> int:
    nums = [v for v in values if v is not None]
    return int(round(sum(nums) / len(nums))) if nums else 0


def is_live(order: Dict[str, Any]) -> bool:
    return order.get("order_status") not in DEAD_STATUSES


def is_collected(order: Dict[str, Any]) -> bool:
    return order.get("payment_status") in COLLECTED_STATUSES


def payment_method_of(order: Dict[str, Any]) -> str:
    payments = order.get("payments") or []
    if payments and payments[-1].get("method"):
        return str(payments[-1]["method"])
    return str(order.get("payment_method") or "unspecified")


# ------------------------------------------------------------------ cafe dashboard

async def cafe_overview(db, cafe_id: str) -> Dict[str, Any]:
    start = ist_day_start()
    today = await db.orders.find(
        {"cafe_id": cafe_id, "created_at": {"$gte": start}},
        {"order_status": 1, "payment_status": 1, "total_paise": 1, "created_at": 1, "status_history": 1},
    ).to_list(length=5000)

    live = [o for o in today if is_live(o)]
    gross = sum(int(o.get("total_paise", 0)) for o in live)
    collected = sum(int(o.get("total_paise", 0)) for o in live if is_collected(o))

    active_rows = await db.orders.aggregate([
        {"$match": {"cafe_id": cafe_id, "order_status": {"$in": list(ACTIVE_STATUSES)}}},
        {"$group": {"_id": "$order_status", "n": {"$sum": 1}}},
    ]).to_list(length=20)
    active = {status: 0 for status in ACTIVE_STATUSES}
    for row in active_rows:
        active[row["_id"]] = int(row["n"])

    to_verify, open_calls = await asyncio.gather(
        db.orders.count_documents({"cafe_id": cafe_id, "payment_status": "submitted"}),
        db.staff_calls.count_documents({"cafe_id": cafe_id, "status": "open"}),
    )

    return {
        "gross_sales_paise": gross,
        "orders": len(live),
        "collected_paise": collected,
        "outstanding_paise": max(0, gross - collected),
        "avg_order_value_paise": gross // len(live) if live else 0,
        "avg_prep_minutes": _mean(prep_minutes(o) for o in live),
        "cancelled": len(today) - len(live),
        "active": active,
        "payments_to_verify": to_verify,
        "open_calls": open_calls,
    }


# ------------------------------------------------------------------ reports

async def report_summary(
    db,
    cafe_id: Optional[str],
    start: Optional[datetime],
    end: Optional[datetime],
    growth_unlocked: bool = True,
) -> Dict[str, Any]:
    from app.modules.admin.insights import report_insights

    query: Dict[str, Any] = {}
    if cafe_id:
        query["cafe_id"] = cafe_id
    if start or end:
        query["created_at"] = {}
        if start:
            query["created_at"]["$gte"] = start
        if end:
            query["created_at"]["$lt"] = end

    orders = await db.orders.find(
        query,
        {
            "order_status": 1, "payment_status": 1, "payment_method": 1, "payments": 1, "items": 1,
            "total_paise": 1, "discount_paise": 1, "table_number": 1, "order_type": 1, "created_at": 1, "status_history": 1,
            # For the insights: who built the order, which guest, which promo code.
            "cafe_id": 1, "source": 1, "session_id": 1, "customer_phone": 1, "applied_deal_code": 1,
        },
    ).sort("created_at", -1).limit(REPORT_ORDER_CAP + 1).to_list(length=REPORT_ORDER_CAP + 1)
    truncated = len(orders) > REPORT_ORDER_CAP
    orders = orders[:REPORT_ORDER_CAP]

    live = [o for o in orders if is_live(o)]
    gross = sum(int(o.get("total_paise", 0)) for o in live)
    collected = sum(int(o.get("total_paise", 0)) for o in live if is_collected(o))
    discounts = sum(int(o.get("discount_paise", 0)) for o in live)

    status_counts: Dict[str, int] = defaultdict(int)
    for o in orders:
        status_counts[o.get("order_status", "unknown")] += 1

    daily: Dict[str, Dict[str, int]] = {}
    hourly = {h: {"hour": h, "orders": 0, "revenue_paise": 0} for h in range(24)}
    tables: Dict[str, Dict[str, Any]] = {}
    items: Dict[str, Dict[str, Any]] = {}
    methods: Dict[str, int] = defaultdict(int)

    for o in live:
        created = as_utc(o.get("created_at"))
        total = int(o.get("total_paise", 0))
        local = created.astimezone(IST) if created else None
        if local:
            day = daily.setdefault(local.date().isoformat(), {"orders": 0, "revenue_paise": 0})
            day["orders"] += 1
            day["revenue_paise"] += total
            hourly[local.hour]["orders"] += 1
            hourly[local.hour]["revenue_paise"] += total

        # Parcel and phone orders have no table; they share one row in "sales by table".
        place = "Parcel & phone" if o.get("order_type") in ("takeaway", "phone") else str(o.get("table_number", "?"))
        table = tables.setdefault(place, {"orders": 0, "revenue_paise": 0})
        table["orders"] += 1
        table["revenue_paise"] += total

        for item in o.get("items", []) or []:
            entry = items.setdefault(item.get("name", "Item"), {"quantity": 0, "revenue_paise": 0})
            entry["quantity"] += int(item.get("quantity", 0))
            entry["revenue_paise"] += int(item.get("line_total_paise", 0))

        if is_collected(o):
            methods[payment_method_of(o)] += total

    return {
        "date_from": start,
        "date_to": end,
        "cafe_id": cafe_id,
        "orders": len(live),
        "gross_sales_paise": gross,
        "collected_paise": collected,
        "outstanding_paise": max(0, gross - collected),
        "avg_order_value_paise": gross // len(live) if live else 0,
        "discounts_paise": discounts,
        "avg_prep_minutes": _mean(prep_minutes(o) for o in live),
        "avg_order_to_ready_minutes": _mean(order_to_ready_minutes(o) for o in live),
        "daily": [{"date": d, **v} for d, v in sorted(daily.items())],
        "hourly": [hourly[h] for h in range(24)],
        "top_items": [
            {"name": name, **v}
            for name, v in sorted(items.items(), key=lambda kv: kv[1]["quantity"], reverse=True)[:10]
        ],
        "payment_methods": dict(methods),
        "tables": [
            {"table_number": n, **v}
            for n, v in sorted(tables.items(), key=lambda kv: kv[1]["revenue_paise"], reverse=True)
        ],
        "status_counts": dict(status_counts),
        "truncated": truncated,
        "insights": await report_insights(db, cafe_id, start, end, orders, growth_unlocked=growth_unlocked),
    }


# ------------------------------------------------------------------ customers

def customer_tier(orders: int, spend_paise: int) -> str:
    if spend_paise >= VIP_MIN_SPEND_PAISE or orders >= VIP_MIN_ORDERS:
        return "VIP"
    return "Regular" if orders > 1 else "New"


async def customer_directory(
    db,
    cafe_id: Optional[str],
    q: Optional[str],
    consent_only: bool,
    limit: int,
) -> List[Dict[str, Any]]:
    import re

    query: Dict[str, Any] = {}
    if cafe_id:
        query["cafe_id"] = cafe_id
    if q:
        pattern = re.escape(q.strip())
        query["$or"] = [
            {"name": {"$regex": pattern, "$options": "i"}},
            {"phone": {"$regex": pattern, "$options": "i"}},
        ]
    customers = await db.customers.find(query).sort("created_at", -1).limit(limit).to_list(length=limit)
    if not customers:
        return []

    phones = list({c.get("phone") for c in customers if c.get("phone")})
    cafe_ids = list({c.get("cafe_id") for c in customers})

    order_rows, consent_rows = await asyncio.gather(
        db.orders.aggregate([
            {"$match": {"cafe_id": {"$in": cafe_ids}, "customer_phone": {"$in": phones}, "order_status": {"$nin": list(DEAD_STATUSES)}}},
            {"$group": {
                "_id": {"c": "$cafe_id", "p": "$customer_phone"},
                "orders": {"$sum": 1},
                "spend": {"$sum": "$total_paise"},
                "last": {"$max": "$created_at"},
                "sessions": {"$addToSet": "$session_id"},
            }},
        ]).to_list(length=None),
        db.consents.aggregate([
            {"$match": {"cafe_id": {"$in": cafe_ids}, "phone": {"$in": phones}}},
            {"$sort": {"timestamp": -1}},
            {"$group": {
                "_id": {"c": "$cafe_id", "p": "$phone"},
                "consent": {"$first": "$marketing_consent"},
                "at": {"$first": "$timestamp"},
            }},
        ]).to_list(length=None),
    )
    stats = {(r["_id"]["c"], r["_id"]["p"]): r for r in order_rows}
    consents = {(r["_id"]["c"], r["_id"]["p"]): r for r in consent_rows}

    result = []
    for c in customers:
        key = (c.get("cafe_id"), c.get("phone"))
        s = stats.get(key, {})
        consent = consents.get(key)
        has_consent = bool(consent and consent.get("consent"))
        if consent_only and not has_consent:
            continue
        orders = int(s.get("orders", 0))
        spend = int(s.get("spend", 0))
        result.append({
            "id": str(c["_id"]),
            "cafe_id": c.get("cafe_id", ""),
            "name": c.get("name"),
            "phone": c.get("phone", ""),
            "email": c.get("email"),
            "city": c.get("city"),
            "status": c.get("status", "active"),
            "marketing_consent": has_consent,
            "consent_timestamp": consent.get("at") if consent else None,
            "created_at": c.get("created_at"),
            "orders": orders,
            "visits": len([x for x in s.get("sessions", []) if x]) or orders,
            "total_spend_paise": spend,
            "last_order_at": s.get("last"),
            "tier": customer_tier(orders, spend),
        })
    return result


# ------------------------------------------------------------------ platform dashboard

_PLATFORM_CACHE: Dict[str, Any] = {"value": None, "expires": 0.0}
_PLATFORM_TTL_SECONDS = 10.0
_MIX_COLORS = {"online": "#10b981", "cash": "#f59e0b", "cancelled": "#f43f5e"}


async def _month_revenue(db, year: int, month: int) -> Dict[str, Any]:
    start, end = month_bounds(year, month)
    rows = await db.orders.aggregate([
        {"$match": {
            "created_at": {"$gte": start, "$lt": end},
            "order_status": {"$nin": list(DEAD_STATUSES)},
            "payment_status": {"$in": list(COLLECTED_STATUSES)},
        }},
        {"$group": {"_id": None, "rev": {"$sum": "$total_paise"}, "n": {"$sum": 1}}},
    ]).to_list(length=1)
    row = rows[0] if rows else {"rev": 0, "n": 0}
    label = datetime(year, month, 1).strftime("%b")
    return {"month": label, "revenue_paise": int(row["rev"]), "orders": int(row["n"])}


def _recent_months(count: int) -> List[tuple]:
    local = utcnow().astimezone(IST)
    year, month = local.year, local.month
    months = []
    for _ in range(count):
        months.append((year, month))
        year, month = (year - 1, 12) if month == 1 else (year, month - 1)
    return list(reversed(months))


async def platform_overview(db) -> Dict[str, Any]:
    """Dashboards poll this; a short per-process cache keeps the grouped scans cheap."""
    if _PLATFORM_CACHE["value"] is not None and _PLATFORM_CACHE["expires"] > time.monotonic():
        return _PLATFORM_CACHE["value"]
    value = await _compute_platform_overview(db)
    _PLATFORM_CACHE["value"] = value
    _PLATFORM_CACHE["expires"] = time.monotonic() + _PLATFORM_TTL_SECONDS
    return value


async def _compute_platform_overview(db) -> Dict[str, Any]:
    day_start = ist_day_start()
    settings_doc = await get_platform_settings(db)

    cafes_task = db.cafes.find(
        {}, {"plan": 1, "platform_status": 1, "status": 1, "platform_is_active": 1, "commission_rate": 1}
    ).to_list(length=20000)
    plans_task = db.plans.find({}).to_list(length=50)
    order_groups_task = db.orders.aggregate([
        {"$group": {
            "_id": {"c": "$cafe_id", "s": "$order_status", "p": "$payment_status", "m": "$payment_method"},
            "n": {"$sum": 1},
            "rev": {"$sum": "$total_paise"},
        }},
    ]).to_list(length=None)
    table_groups_task = db.orders.aggregate([
        {"$match": {"order_status": {"$in": list(ACTIVE_STATUSES)}}},
        {"$group": {"_id": {"c": "$cafe_id", "t": "$table_number"}}},
    ]).to_list(length=None)
    recent_done_task = db.orders.find(
        {"order_status": "completed"}, {"created_at": 1, "updated_at": 1, "status_history": 1}
    ).sort("created_at", -1).limit(200).to_list(length=200)
    ai_task = db.ai_conversations.aggregate([
        {"$group": {
            "_id": None,
            "chats": {"$sum": 1},
            "value": {"$sum": {"$cond": [{"$eq": ["$converted_to_order", True]}, "$order_value_paise", 0]}},
        }},
    ]).to_list(length=1)

    (cafes, plans, order_groups, table_groups, recent_done, ai_rows, months, counts) = await asyncio.gather(
        cafes_task, plans_task, order_groups_task, table_groups_task, recent_done_task, ai_task,
        asyncio.gather(*[_month_revenue(db, y, m) for y, m in _recent_months(6)]),
        asyncio.gather(
            db.menu_items.count_documents({}),
            db.menu_categories.distinct("name"),
            db.customers.count_documents({}),
            db.qr_scans.count_documents({"created_at": {"$gte": day_start}}),
            db.staff_calls.count_documents({"status": "resolved"}),
        ),
    )
    total_foods, category_names, total_customers, qr_scans_today, calls_handled = counts

    # Cafes: approval pipeline, commission rates and recurring subscription revenue.
    plan_price = {p.get("key"): int(p.get("price_monthly_paise", 0)) for p in plans}
    rate_by_cafe: Dict[str, float] = {}
    pending = 0
    live_cafes = 0
    mrr_paise = 0
    for c in cafes:
        state = str(c.get("platform_status") or c.get("status") or "approved").lower()
        rate_by_cafe[str(c["_id"])] = float(c.get("commission_rate", DEFAULT_SETTINGS["default_commission_rate"]))
        if state in ("pending", "pending_approval"):
            pending += 1
        elif state == "approved" and c.get("platform_is_active", True):
            live_cafes += 1
            if (c.get("billing") or {}).get("status") in ("active", "past_due"):
                mrr_paise += plan_price.get(c.get("plan") or "free", 0)

    # Orders: one grouped pass yields every counter and revenue figure.
    total_orders = cancelled = completed = pending_orders = utr_pending = cash_orders = online_orders = 0
    collected_paise = 0
    commission_paise = 0
    earning_cafes = set()
    for g in order_groups:
        key, n, rev = g["_id"], int(g["n"]), int(g["rev"])
        total_orders += n
        if key["s"] in DEAD_STATUSES:
            cancelled += n
            continue
        if key["s"] == "completed":
            completed += n
        if key["s"] in ACTIVE_STATUSES:
            pending_orders += n
        if key["p"] == "submitted":
            utr_pending += n
        if str(key.get("m") or "").lower() in CASH_METHODS:
            cash_orders += n
        else:
            online_orders += n
        if key["p"] in COLLECTED_STATUSES:
            collected_paise += rev
            earning_cafes.add(key["c"])
    # Commission exists only on online payments that went through the platform (commission model).
    from app.modules.money.service import ledger_totals

    commission_paise = (await ledger_totals(db))["commission_paise"]

    ai = ai_rows[0] if ai_rows else {"chats": 0, "value": 0}
    processed = total_orders - cancelled
    done_rows = [r for r in recent_done if r.get("updated_at") and r.get("created_at")]

    return {
        # Legacy summary keys
        "total_cafes": len(cafes),
        "active_cafes": live_cafes,
        "pending_approvals": pending,
        # Dashboard
        "gross_revenue": rupees(collected_paise),
        "gross_revenue_paise": collected_paise,
        "commission_earned": rupees(commission_paise),
        "commission_earned_paise": commission_paise,
        "orders_processed": processed,
        "active_tables": len(table_groups),
        "kds_tickets_active": sum(
            int(g["n"]) for g in order_groups if g["_id"]["s"] in KITCHEN_STATUSES
        ),
        "table_calls_handled": calls_handled,
        "ai_waiter_conversations": int(ai["chats"]),
        "ai_upsell_revenue": rupees(int(ai["value"])),
        "total_restaurants": len(cafes),
        "restaurant_request_pending": pending,
        "total_foods": total_foods,
        "total_categories": len([n for n in category_names if n]),
        "total_customers": total_customers,
        "total_orders": total_orders,
        "pending_orders": pending_orders,
        "completed_orders": completed,
        "total_cash_orders": cash_orders,
        "total_online_orders": online_orders,
        "total_cancelled_orders": cancelled,
        "utr_verification_pending": utr_pending,
        "restaurants_earning": rupees(collected_paise - commission_paise),
        "saas_subscription_revenue": rupees(mrr_paise),
        "platform_total": rupees(commission_paise + mrr_paise),
        "avg_prep_time_mins": _mean(prep_minutes(r) for r in recent_done),
        "avg_table_turn_mins": _mean(_minutes(as_utc(r["created_at"]), as_utc(r["updated_at"])) for r in done_rows),
        "qr_scans_today": qr_scans_today,
        "platform_uptime_pct": await _db_ping_pct(db),
        "revenue_trajectory": [
            {"month": m["month"], "revenue": rupees(m["revenue_paise"]), "orders": m["orders"]} for m in months
        ],
        "order_mix": [
            {"label": "Online / UPI", "value": online_orders, "color": _MIX_COLORS["online"]},
            {"label": "Cash / Counter", "value": cash_orders, "color": _MIX_COLORS["cash"]},
            {"label": "Cancelled", "value": cancelled, "color": _MIX_COLORS["cancelled"]},
        ],
    }


async def _db_ping_pct(db) -> float:
    try:
        await db.command("ping")
        return 100.0
    except Exception as exc:
        logger.warning(f"Database ping failed: {exc}")
        return 0.0


def reset_overview_cache() -> None:
    _PLATFORM_CACHE["value"] = None
    _PLATFORM_CACHE["expires"] = 0.0
