"""
How long an order will take, from the dishes in it.

Each dish's time comes from the best source there is:
  1. the prep time the restaurant typed on the dish ("10-15 min", "20 mins", "1 hr"), upper end of a range,
  2. otherwise what the kitchen has actually taken for that dish, learned from its recent orders,
  3. otherwise the restaurant's typical order time (cafe_prep_estimate in the orders router).

An order is ready when its slowest dish is, plus a little for a large order. Learned times are cached per
restaurant for a few minutes, since every open tracker asks every few seconds.
"""
import math
import re
import time
from statistics import median
from typing import Any, Dict, Iterable, List, Optional, Tuple
from bson import ObjectId
from app.modules.admin.analytics import prep_minutes

LEARN_FROM_ORDERS = 300      # recent orders that reached "ready"
LEARN_MAX_DISHES = 3         # only orders this small say much about one dish's time
LEARN_MIN_SAMPLES = 3
MIN_MINUTES, MAX_MINUTES = 3, 120
_TTL_SECONDS = 300
_learned_cache: Dict[str, Tuple[float, Dict[str, int]]] = {}

_NUMBER = re.compile(r"\d+(?:\.\d+)?")


def parse_prep_time(text: Optional[str]) -> Optional[int]:
    """Minutes from what a restaurant typed: "15", "10-15 min", "20 mins", "1 hr", "1.5 hours". None if unclear."""
    if not text:
        return None
    raw = str(text).strip().lower()
    numbers = [float(n) for n in _NUMBER.findall(raw)]
    if not numbers:
        return None
    minutes = max(numbers[:2])  # a range: promise its upper end
    if re.search(r"\b(h|hr|hrs|hour|hours)\b", raw) and not re.search(r"\bmin", raw):
        minutes *= 60
    if minutes <= 0:
        return None
    return int(min(max(math.ceil(minutes), MIN_MINUTES), MAX_MINUTES))


def invalidate(cafe_id: Optional[str] = None) -> None:
    if cafe_id is None:
        _learned_cache.clear()
    else:
        _learned_cache.pop(cafe_id, None)


async def learned_dish_minutes(db, cafe_id: str) -> Dict[str, int]:
    """{item_id: typical minutes from "preparing" to "ready"} for dishes with enough small recent orders."""
    hit = _learned_cache.get(cafe_id)
    now = time.monotonic()
    if hit and now - hit[0] < _TTL_SECONDS:
        return hit[1]
    learned: Dict[str, int] = {}
    try:
        docs = (
            await db.orders.find(
                {"cafe_id": cafe_id, "status_history.status": "order:ready"},
                {"status_history": 1, "items.item_id": 1},
            )
            .sort("created_at", -1)
            .limit(LEARN_FROM_ORDERS)
            .to_list(length=LEARN_FROM_ORDERS)
        )
        samples: Dict[str, List[float]] = {}
        for order in docs:
            minutes = prep_minutes(order)
            if minutes is None or not (0 < minutes <= 180):
                continue
            dishes = {str(i.get("item_id")) for i in order.get("items") or [] if i.get("item_id")}
            if not dishes or len(dishes) > LEARN_MAX_DISHES:
                continue
            for dish in dishes:
                samples.setdefault(dish, []).append(minutes)
        learned = {
            dish: int(min(max(round(median(values)), MIN_MINUTES), MAX_MINUTES))
            for dish, values in samples.items()
            if len(values) >= LEARN_MIN_SAMPLES
        }
    except Exception:  # an estimate must never break ordering or tracking
        learned = hit[1] if hit else {}
    _learned_cache[cafe_id] = (now, learned)
    return learned


async def typed_dish_minutes(db, cafe_id: str, item_ids: Iterable[str]) -> Dict[str, int]:
    ids = [i for i in dict.fromkeys(str(x) for x in item_ids if x)]
    if not ids:
        return {}
    lookup = [ObjectId(i) for i in ids if ObjectId.is_valid(i)] + ids
    rows = await db.menu_items.find({"_id": {"$in": lookup}, "cafe_id": cafe_id}, {"preparation_time": 1}).to_list(length=len(ids) * 2)
    typed = {}
    for row in rows:
        minutes = parse_prep_time(row.get("preparation_time"))
        if minutes:
            typed[str(row["_id"])] = minutes
    return typed


def combine(items: List[Dict[str, Any]], typed: Dict[str, int], learned: Dict[str, int], typical: int) -> Dict[str, Any]:
    """The order's minutes and where they came from, from each dish's minutes."""
    per_dish = []
    units = 0
    for item in items:
        dish = str(item.get("item_id") or "")
        units += int(item.get("quantity") or 1)
        if dish in typed:
            per_dish.append((typed[dish], "dish"))
        elif dish in learned:
            per_dish.append((learned[dish], "history"))
        else:
            per_dish.append((typical, "typical"))
    if not per_dish:
        return {"minutes": typical, "source": "typical"}
    minutes, source = max(per_dish, key=lambda p: p[0])
    # A big order takes a bit longer than its slowest dish: a minute for every two plates past four, up to five.
    minutes += min(5, max(0, units - 4) // 2)
    return {"minutes": int(min(max(minutes, MIN_MINUTES), MAX_MINUTES)), "source": source}


async def order_estimate(db, order: Dict[str, Any], typical: int) -> Dict[str, Any]:
    """{"minutes", "source"} for this order; `typical` is the restaurant's usual order time."""
    cafe_id = order.get("cafe_id")
    items = order.get("items") or []
    try:
        typed = await typed_dish_minutes(db, cafe_id, (i.get("item_id") for i in items))
        learned = await learned_dish_minutes(db, cafe_id)
    except Exception:
        typed, learned = {}, {}
    return combine(items, typed, learned, typical)


async def orders_ahead(db, order: Dict[str, Any]) -> int:
    """Orders at this restaurant the kitchen has to deal with before this one (placed earlier, not ready yet)."""
    if order.get("order_status") not in ("new", "awaiting_payment"):
        return 0
    try:
        return await db.orders.count_documents({
            "cafe_id": order.get("cafe_id"),
            "order_status": {"$in": ["new", "preparing"]},
            "created_at": {"$lt": order.get("created_at")},
            "_id": {"$ne": order.get("_id")},
        })
    except Exception:
        return 0
