"""
Dish insights: what happens to each dish between a guest seeing it and ordering it again.

Only a table-ordering menu can see this. A POS knows what sold; HelloTable also knows which dishes guests looked at
and skipped, put in the cart and took out, and came back for. Each dish gets a verdict judged against this
restaurant's own typical dish, plus the one thing most likely to help.

"Seen" = the dish card was on the guest's screen for about a second (the diner app reports it once per guest,
dish and day). Guests are told apart by a random id kept on their phone; nothing personal is stored.
"""
from collections import defaultdict
from datetime import timedelta
from statistics import median
from typing import Any, Dict, List, Optional, Set

from bson import ObjectId

from app.modules.feedback.service import dish_votes
from app.modules.menu.repository import MenuRepository, hidden_category_names
from app.timeutil import IST, as_utc, utcnow

DISH_EVENT_TYPES = ("view", "add")
EXCLUDED_STATUSES = ["cancelled", "expired"]
MIN_SEEN = 10  # fewer guests than this and a verdict would be guesswork
MAX_EVENTS = 300_000

VERDICTS = {
    "star": {"label": "Star", "tone": "green"},
    "hidden_gem": {"label": "Hidden gem", "tone": "violet"},
    "skipped": {"label": "Seen but skipped", "tone": "amber"},
    "low_interest": {"label": "Low interest", "tone": "red"},
    "unseen": {"label": "Not seen", "tone": "gray"},
    "learning": {"label": "Not enough data", "tone": "gray"},
}


async def record_dish_events(db, cafe_id: str, visitor_id: str, views: List[str], adds: List[str]) -> int:
    """Stores what one guest saw and added; each guest counts once per dish, step and IST day."""
    wanted = {i for i in views + adds if ObjectId.is_valid(i)}
    if not wanted:
        return 0
    known = await db.menu_items.find(
        {"cafe_id": cafe_id, "_id": {"$in": [ObjectId(i) for i in wanted]}}, {"_id": 1}
    ).to_list(length=len(wanted))
    known_ids = {str(d["_id"]) for d in known}
    now = utcnow()
    day = now.astimezone(IST).date().isoformat()
    stored = 0
    for kind, ids in (("view", views), ("add", adds)):
        for item_id in dict.fromkeys(ids):
            if item_id not in known_ids:
                continue
            await db.dish_events.update_one(
                {"cafe_id": cafe_id, "item_id": item_id, "type": kind, "visitor_id": visitor_id, "day": day},
                {"$setOnInsert": {"created_at": now}},
                upsert=True,
            )
            stored += 1
    return stored


def _pct(part: float, whole: float) -> Optional[float]:
    return round(min(part / whole, 1.0) * 100, 1) if whole else None


def _advice(d: Dict[str, Any], typical_conv: Optional[float], category_price: Dict[str, float]) -> List[str]:
    """Concrete next steps for one dish, most useful first."""
    tips: List[str] = []
    v = d["verdict"]
    if not d["is_available"]:
        tips.append("It is marked out of stock, so guests cannot order it. Turn it back on when you have it.")
    if v == "unseen":
        tips.append("No guest has scrolled to it. Move it higher in its category or mark it as a special.")
    if v in ("skipped", "low_interest"):
        if not d["has_photo"]:
            tips.append("Add a photo. Dishes without one are easy to scroll past.")
        if not d["has_description"]:
            tips.append("Add a one-line description that says what makes it good.")
        typical = category_price.get(d["category"])
        if typical and d["price_paise"] > typical * 1.3:
            tips.append(f"It costs more than most dishes in {d['category']}. Try a smaller size or a combo.")
    if v == "hidden_gem":
        tips.append("Guests who find it usually order it. Mark it as a special so more people see it.")
    if v == "star":
        tips.append("Keep it near the top and use it in combos and deals.")
    if v == "low_interest" and not tips:
        tips.append("Few guests look at it and few order it. Consider replacing it or changing the recipe.")
    if d["cart_drop_pct"] is not None and d["added"] >= 5 and d["cart_drop_pct"] >= 50:
        tips.append(f"{d['cart_drop_pct']:.0f}% of guests who add it leave without ordering it. Check the price and the sizes.")
    if d["dislikes"] >= 2 and d["dislikes"] > d["likes"]:
        tips.append(f"{d['dislikes']} guests gave it a thumbs down. Taste it with your chef.")
    if v == "skipped" and not tips:
        tips.append("Many guests see it but few order it. Try a better photo, a lower price or a new name.")
    return tips


async def dish_insights(db, cafe_id: str, days: int = 30) -> Dict[str, Any]:
    now = utcnow()
    since = now - timedelta(days=days)
    prev_since = since - timedelta(days=days)

    hidden = await hidden_category_names(db, cafe_id)
    menu = [
        i for i in await MenuRepository(db).get_published_menu(cafe_id)
        if (i.get("category") or "").strip().lower() not in hidden
    ]

    seen: Dict[str, Set[str]] = defaultdict(set)
    added: Dict[str, Set[str]] = defaultdict(set)
    browsers: Set[str] = set()
    events = await db.dish_events.find(
        {"cafe_id": cafe_id, "created_at": {"$gte": since}}, {"item_id": 1, "type": 1, "visitor_id": 1}
    ).to_list(length=MAX_EVENTS)
    for e in events:
        (seen if e["type"] == "view" else added)[e["item_id"]].add(e["visitor_id"])
        browsers.add(e["visitor_id"])
    first_event = await db.dish_events.find_one({"cafe_id": cafe_id}, {"created_at": 1}, sort=[("created_at", 1)])

    orders = await db.orders.find(
        {"cafe_id": cafe_id, "created_at": {"$gte": prev_since}, "order_status": {"$nin": EXCLUDED_STATUSES}},
        {"created_at": 1, "visitor_id": 1, "customer_phone": 1, "items.item_id": 1, "items.quantity": 1, "items.line_total_paise": 1},
    ).to_list(length=100_000)

    qty: Dict[str, int] = defaultdict(int)
    prev_qty: Dict[str, int] = defaultdict(int)
    revenue: Dict[str, int] = defaultdict(int)
    order_count: Dict[str, int] = defaultdict(int)
    ordered_by: Dict[str, Set[str]] = defaultdict(set)
    phone_days: Dict[str, Dict[str, Set[str]]] = defaultdict(lambda: defaultdict(set))
    for o in orders:
        created = as_utc(o["created_at"])
        current = created >= since
        for i in o.get("items", []):
            item_id = str(i.get("item_id"))
            q = int(i.get("quantity") or 0)
            if not current:
                prev_qty[item_id] += q
                continue
            qty[item_id] += q
            revenue[item_id] += int(i.get("line_total_paise") or 0)
            order_count[item_id] += 1
            if o.get("visitor_id"):
                ordered_by[item_id].add(o["visitor_id"])
            if o.get("customer_phone"):
                phone_days[item_id][o["customer_phone"]].add(created.astimezone(IST).date().isoformat())

    feedback = await db.feedback.find({"cafe_id": cafe_id, "created_at": {"$gte": since}}, {"dishes": 1}).to_list(length=20_000)
    votes = dish_votes(feedback)

    rows: List[Dict[str, Any]] = []
    for item in menu:
        item_id = str(item["_id"])
        n_seen = len(seen.get(item_id, ()))
        n_added = len(added.get(item_id, ()))
        # Only orders from guests whose visit was tracked count toward conversion, so the rate never passes 100%.
        converted = len(ordered_by.get(item_id, set()) & (seen.get(item_id, set()) | added.get(item_id, set())))
        converted_from_cart = len(ordered_by.get(item_id, set()) & added.get(item_id, set()))
        guests = phone_days.get(item_id, {})
        repeat = sum(1 for days_ in guests.values() if len(days_) > 1)
        v = votes.get(item_id, {})
        rows.append({
            "item_id": item_id,
            "name": item.get("name"),
            "category": item.get("category") or "Other",
            "price_paise": int(item.get("price_paise") or 0),
            "image_url": item.get("image_url"),
            "has_photo": bool(item.get("image_url")),
            "has_description": bool((item.get("description") or "").strip()),
            "is_available": bool(item.get("is_available", True)),
            "is_promoted": bool(item.get("is_promoted")),
            "seen": n_seen,
            "added": n_added,
            "ordered_guests": converted,
            "orders": order_count.get(item_id, 0),
            "quantity": qty.get(item_id, 0),
            "prev_quantity": prev_qty.get(item_id, 0),
            "revenue_paise": revenue.get(item_id, 0),
            "conversion_pct": _pct(converted, n_seen),
            "add_rate_pct": _pct(n_added, n_seen),
            "cart_drop_pct": round(100 - _pct(converted_from_cart, n_added), 1) if n_added else None,
            "repeat_guests": repeat,
            "repeat_pct": _pct(repeat, len(guests)),
            "likes": v.get("likes", 0),
            "dislikes": v.get("dislikes", 0),
        })

    # Judge each dish against this restaurant's own typical dish, not an outside benchmark.
    measured = [r for r in rows if r["seen"] >= MIN_SEEN]
    typical_conv = median(r["conversion_pct"] for r in measured) if measured else None
    typical_seen = median(r["seen"] for r in measured) if measured else None
    by_category: Dict[str, List[int]] = defaultdict(list)
    for r in rows:
        by_category[r["category"]].append(r["price_paise"])
    category_price = {c: median(p) for c, p in by_category.items() if len(p) >= 3}
    avg_price = {r["item_id"]: (r["revenue_paise"] / r["quantity"]) if r["quantity"] else r["price_paise"] for r in rows}
    tracking = bool(browsers)

    for r in rows:
        if not tracking:
            verdict = "learning"
        elif r["seen"] == 0:
            verdict = "unseen"
        elif r["seen"] < MIN_SEEN or typical_conv is None:
            verdict = "learning"
        else:
            converts = r["conversion_pct"] >= typical_conv
            visible = r["seen"] >= typical_seen
            verdict = ("star" if visible else "hidden_gem") if converts else ("skipped" if visible else "low_interest")
        r["verdict"] = verdict
        # What the dish would have added had it converted like the typical dish (only for dishes below it).
        missed = 0
        if typical_conv is not None and verdict in ("skipped", "low_interest"):
            missed = max(0.0, r["seen"] * (typical_conv - (r["conversion_pct"] or 0)) / 100)
        r["missed_orders"] = round(missed, 1)
        r["missed_revenue_paise"] = int(missed * avg_price[r["item_id"]])
        r["advice"] = _advice(r, typical_conv, category_price)

    priority = {"skipped": 0, "hidden_gem": 1, "low_interest": 2, "unseen": 3, "star": 4, "learning": 5}
    actions = sorted(
        (r for r in rows if r["advice"] and r["verdict"] not in ("learning", "star")),
        key=lambda r: (-r["missed_revenue_paise"], priority[r["verdict"]], -r["seen"]),
    )
    counts = {k: sum(1 for r in rows if r["verdict"] == k) for k in VERDICTS}
    total_seen_guests = len(browsers)
    tracked_orderers = len(set().union(*ordered_by.values()) & browsers) if ordered_by else 0

    return {
        "days": days,
        "generated_at": now,
        "tracking_since": as_utc(first_event["created_at"]) if first_event else None,
        "min_seen": MIN_SEEN,
        "typical_conversion_pct": round(typical_conv, 1) if typical_conv is not None else None,
        "typical_seen": typical_seen,
        "verdicts": VERDICTS,
        "summary": {
            "dishes": len(rows),
            "browsing_guests": total_seen_guests,
            "ordering_guests": tracked_orderers,
            "browse_to_order_pct": _pct(tracked_orderers, total_seen_guests),
            "missed_revenue_paise": sum(r["missed_revenue_paise"] for r in rows),
            "counts": counts,
        },
        "actions": [
            {k: r[k] for k in ("item_id", "name", "category", "verdict", "seen", "conversion_pct", "missed_revenue_paise", "advice", "image_url")}
            for r in actions[:6]
        ],
        "dishes": sorted(rows, key=lambda r: (-r["seen"], -r["quantity"], r["name"] or "")),
    }
