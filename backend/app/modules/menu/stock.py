"""
Optional stock count per dish.

A dish with "track stock" on has a number of portions left. Every order (QR, AI waiter, counter) takes its
portions atomically, so two guests can never both get the last brownie; a cancelled or expired order gives
them back. At 0 the dish is sold out everywhere until someone restocks it. A dish can refill itself every
morning ("20 brownies a day"). Dishes without tracking behave exactly as before.
"""

from collections import OrderedDict
from typing import Any, Dict, Iterable, List, Optional

from bson import ObjectId
from pymongo import ReturnDocument

from app.logging import logger
from app.timeutil import IST, utcnow

DEFAULT_LOW_AT = 3


class StockError(ValueError):
    """Not enough portions left; the message is shown to the guest or the staff as is."""


def _oid(item_id: str):
    return ObjectId(item_id) if ObjectId.is_valid(str(item_id)) else item_id


def today_ist() -> str:
    return utcnow().astimezone(IST).date().isoformat()


def tomorrow_ist() -> str:
    from datetime import timedelta

    return (utcnow().astimezone(IST).date() + timedelta(days=1)).isoformat()


def is_tracked(item: Optional[Dict[str, Any]]) -> bool:
    return bool(item and item.get("track_stock") and item.get("stock") is not None)


def stock_left(item: Optional[Dict[str, Any]]) -> Optional[int]:
    return int(item["stock"]) if is_tracked(item) else None


def is_sold_out(item: Optional[Dict[str, Any]]) -> bool:
    left = stock_left(item)
    return left is not None and left <= 0


def is_low(item: Optional[Dict[str, Any]]) -> bool:
    left = stock_left(item)
    return left is not None and 0 < left <= int(item.get("stock_low_at") or DEFAULT_LOW_AT)


def shortage_message(item: Dict[str, Any], wanted: int) -> str:
    left = max(0, stock_left(item) or 0)
    name = item.get("name") or "This dish"
    if left <= 0:
        return f"'{name}' is sold out."
    return f"Only {left} left of '{name}' (you asked for {wanted})."


async def apply_daily_restock(db, cafe_id: str) -> int:
    """
    Refills dishes that restock every morning, once per IST day (checked lazily whenever stock is read), and puts
    back dishes that were marked "sold out for today" once that day is over.
    """
    today = today_ist()
    back = await db.menu_items.update_many(
        {"cafe_id": cafe_id, "is_available": False, "available_again_on": {"$ne": None, "$lte": today}},
        {"$set": {"is_available": True, "available_again_on": None}},
    )
    if back.modified_count:
        await db.cafes.update_one({"_id": _oid(cafe_id)}, {"$inc": {"cache_version": 1}})
    docs = await db.menu_items.find(
        {"cafe_id": cafe_id, "track_stock": True, "stock_daily": {"$ne": None}, "stock_reset_day": {"$ne": today}},
        {"stock_daily": 1},
    ).to_list(length=500)
    refilled = 0
    for doc in docs:
        if doc.get("stock_daily") is None:
            continue
        result = await db.menu_items.update_one(
            {"_id": doc["_id"], "stock_reset_day": {"$ne": today}},
            {"$set": {"stock": int(doc["stock_daily"]), "stock_reset_day": today}},
        )
        refilled += result.modified_count
    return refilled


def _wanted(lines: Iterable[Dict[str, Any]]) -> "OrderedDict[str, int]":
    """Portions per dish for these lines; a combo line also needs each dish inside it (per combo ordered)."""
    wanted: "OrderedDict[str, int]" = OrderedDict()
    for line in lines:
        item_id = str(line.get("item_id"))
        qty = int(line.get("quantity") or 0)
        wanted[item_id] = wanted.get(item_id, 0) + qty
        for part in line.get("combo_parts") or []:
            part_id = str(part.get("item_id"))
            wanted[part_id] = wanted.get(part_id, 0) + qty * int(part.get("quantity") or 1)
    return wanted


def portions_needed(lines: Iterable[Dict[str, Any]]) -> Dict[str, int]:
    return dict(_wanted(lines))


def first_shortage(docs: Dict[str, Dict[str, Any]], needed: Dict[str, int], only: Iterable[str]) -> Optional[str]:
    """The message for the first counted dish among `only` that has fewer portions than needed, else None."""
    for item_id in dict.fromkeys(str(i) for i in only):
        doc = docs.get(item_id)
        if is_tracked(doc) and needed.get(item_id, 0) > int(doc["stock"]):
            return shortage_message(doc, needed[item_id])
    return None


async def check_stock(db, cafe_id: str, lines: Iterable[Dict[str, Any]]) -> None:
    """Raises StockError when a tracked dish has fewer portions than the lines ask for (nothing is taken)."""
    await apply_daily_restock(db, cafe_id)
    for item_id, qty in _wanted(lines).items():
        item = await db.menu_items.find_one({"_id": _oid(item_id), "cafe_id": cafe_id}, {"name": 1, "track_stock": 1, "stock": 1})
        if is_tracked(item) and qty > item["stock"]:
            raise StockError(shortage_message(item, qty))


async def reserve_stock(db, cafe_id: str, lines: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Takes the ordered portions of every tracked dish, all or nothing. Returns what was taken
    ([{item_id, quantity}]) to store on the order, so a cancellation can give exactly that back.
    """
    await apply_daily_restock(db, cafe_id)
    taken: List[Dict[str, Any]] = []
    changed: List[Dict[str, Any]] = []
    for item_id, qty in _wanted(lines).items():
        if qty <= 0:
            continue
        after = await db.menu_items.find_one_and_update(
            {"_id": _oid(item_id), "cafe_id": cafe_id, "track_stock": True, "stock": {"$gte": qty}},
            {"$inc": {"stock": -qty}},
            return_document=ReturnDocument.AFTER,
        )
        if after is not None:
            taken.append({"item_id": item_id, "quantity": qty})
            changed.append(after)
            continue
        item = await db.menu_items.find_one({"_id": _oid(item_id), "cafe_id": cafe_id}, {"name": 1, "track_stock": 1, "stock": 1})
        if is_tracked(item):
            await give_back(db, cafe_id, taken)
            raise StockError(shortage_message(item, qty))
        # Not tracked: unlimited, nothing to take.
    await _announce(db, cafe_id, changed)
    # Ingredients with "auto sold-out" (when the owner has it on): held here too, all or nothing with the portions.
    from app.modules.inventory import guard

    try:
        taken += await guard.hold_ingredients(db, cafe_id, lines)
    except StockError:
        await give_back(db, cafe_id, taken)
        raise
    return taken


async def give_back(db, cafe_id: str, taken: Iterable[Dict[str, Any]]) -> None:
    taken = list(taken)
    held = [line for line in taken if line.get("ingredient_id")]
    if held:
        from app.modules.inventory import guard

        await guard.release(db, cafe_id, held)
    changed = []
    for line in (line for line in taken if line.get("item_id")):
        after = await db.menu_items.find_one_and_update(
            {"_id": _oid(line["item_id"]), "cafe_id": cafe_id, "track_stock": True},
            {"$inc": {"stock": int(line["quantity"])}},
            return_document=ReturnDocument.AFTER,
        )
        if after:
            changed.append(after)
    await _announce(db, cafe_id, changed)


async def release_order_stock(db, order: Dict[str, Any]) -> bool:
    """Gives a cancelled/expired order's portions back, once (safe to call twice)."""
    if not order or not order.get("stock_lines") or order.get("stock_released"):
        return False
    claimed = await db.orders.find_one_and_update(
        {"_id": order["_id"], "stock_released": {"$ne": True}},
        {"$set": {"stock_released": True}},
    )
    if not claimed:
        return False
    from app.modules.inventory import guard

    await give_back(db, order["cafe_id"], [line for line in order["stock_lines"] if line.get("item_id")])
    await guard.release_for_order(db, {**order, "order_status": "cancelled"})  # ingredient holds, once
    return True


async def set_stock(db, cafe_id: str, item_id: str, *, value: Optional[int] = None, add: Optional[int] = None) -> Optional[Dict[str, Any]]:
    """Restock or correct a count from the panel: set an exact number, or add/remove a few (never below 0)."""
    query = {"_id": _oid(item_id), "cafe_id": cafe_id}
    if value is not None:
        update = {"$set": {"stock": max(0, int(value)), "track_stock": True, "stock_reset_day": today_ist()}}
    else:
        current = await db.menu_items.find_one(query, {"stock": 1})
        if not current:
            return None
        base = int(current.get("stock") or 0)
        update = {"$set": {"stock": max(0, base + int(add or 0)), "track_stock": True, "stock_reset_day": today_ist()}}
    after = await db.menu_items.find_one_and_update(query, update, return_document=ReturnDocument.AFTER)
    if after:
        await _announce(db, cafe_id, [after], force=True)
    return after


async def _announce(db, cafe_id: str, items: List[Dict[str, Any]], force: bool = False) -> None:
    """Tells open panels (and the menu cache) that a count changed; low and sold-out dishes get a toast."""
    if not items:
        return
    try:
        from app.modules.cafes.repository import CafeRepository
        from app.modules.realtime.event_bus import EventBus

        await CafeRepository(db).bump_cache_version(cafe_id)
        bus = EventBus(db)
        for item in items:
            if force or is_low(item) or is_sold_out(item):
                await bus.publish(
                    cafe_id=cafe_id,
                    event_type="menu.stock",
                    data={
                        "item_id": str(item["_id"]),
                        "name": item.get("name"),
                        "stock": stock_left(item),
                        "low_at": int(item.get("stock_low_at") or DEFAULT_LOW_AT),
                        "sold_out": is_sold_out(item),
                        "manual": force,
                    },
                )
    except Exception as exc:  # a stock count must never fail an order because a notification did
        logger.warning(f"Stock notification failed: {exc}")
