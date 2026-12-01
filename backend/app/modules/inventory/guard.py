"""
Auto sold-out from ingredients (M5c PR 4; approved D2, D3).

Off unless the owner switches it on, and then only for ingredients marked "auto sold-out" (`guard`).
- **Hold at order time.** Placing an order holds what it needs of each guarded ingredient with one atomic update
  (on hand − held ≥ quantity), so two orders racing for the last portion can't both win: the second one gets
  "just sold out". The hold sits in the order's `stock_lines` next to portion holds, so every order path (QR, counter,
  captain, kiosk) gets it, and a failed save gives it back.
- **Release.** When the order's stock is posted (the sale), or it is cancelled or expires, `release_for_order` gives
  the hold back once; the sale itself has already lowered the stock.
- **Dishes.** After any change to a guarded ingredient, a dish that can't be made once more is switched off with an
  `auto_off` note ("Paneer"), and switched back on when stock returns. A dish someone switched off by hand is never
  switched on by this.
"""
from typing import Any, Dict, Iterable, List

from bson import ObjectId

from app.logging import logger
from app.timeutil import utcnow

HOLD_STATUSES = ("awaiting_payment",)  # orders not yet in the kitchen keep their hold


def _oid(value):
    return ObjectId(value) if isinstance(value, str) and ObjectId.is_valid(value) else value


async def is_on(db, cafe_id: str) -> bool:
    cafe = await db.cafes.find_one({"_id": _oid(cafe_id)}, {"inventory_mode": 1, "inventory_auto_soldout": 1})
    return bool(cafe and cafe.get("inventory_auto_soldout") and cafe.get("inventory_mode") in ("smart", "advanced"))


async def _guarded(db, cafe_id: str) -> Dict[str, Dict[str, Any]]:
    return {str(i["_id"]): i async for i in db.ingredients.find({"cafe_id": cafe_id, "guard": True, "archived": {"$ne": True}})}


async def hold_ingredients(db, cafe_id: str, lines: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Holds the guarded ingredients these lines need, all or nothing. Raises StockError when one runs short."""
    from app.modules.inventory import recipes as rcp
    from app.modules.inventory.service import _recipes
    from app.modules.menu.stock import StockError

    if not await is_on(db, cafe_id):
        return []
    guarded = await _guarded(db, cafe_id)
    if not guarded:
        return []
    try:
        needs = rcp.order_consumption(list(lines), await _recipes(db, cafe_id))
    except rcp.RecipeError:
        return []  # a broken recipe never blocks ordering; the sweeper logs it
    taken: List[Dict[str, Any]] = []
    for ingredient_id, milli in needs.items():
        if ingredient_id not in guarded or milli <= 0:
            continue
        ok = await db.ingredients.find_one_and_update(
            {"_id": _oid(ingredient_id), "cafe_id": cafe_id,
             "$expr": {"$gte": [{"$subtract": [{"$ifNull": ["$on_hand_milli", 0]}, {"$ifNull": ["$held_milli", 0]}]}, milli]}},
            {"$inc": {"held_milli": milli}})
        if ok is None:
            await release(db, cafe_id, taken)
            raise StockError(f"Just sold out: not enough {guarded[ingredient_id].get('name')} left. Please pick something else.")
        taken.append({"ingredient_id": ingredient_id, "milli": milli})
    if taken:
        await refresh(db, cafe_id)
    return taken


async def release(db, cafe_id: str, entries: Iterable[Dict[str, Any]]) -> None:
    entries = [e for e in entries if e.get("ingredient_id")]
    for e in entries:
        await db.ingredients.update_one({"_id": _oid(e["ingredient_id"]), "cafe_id": cafe_id}, {"$inc": {"held_milli": -int(e["milli"])}})
    if entries:
        await refresh(db, cafe_id)


async def release_for_order(db, order: Dict[str, Any]) -> bool:
    """Gives the order's ingredient holds back once its sale is posted (or it ended). Safe to call again."""
    entries = [e for e in order.get("stock_lines") or [] if e.get("ingredient_id")]
    if not entries or order.get("order_status") in HOLD_STATUSES:
        return False
    claimed = await db.orders.find_one_and_update({"_id": order["_id"], "ingredient_holds_released": {"$ne": True}},
                                                  {"$set": {"ingredient_holds_released": True}})
    if not claimed:
        return False
    await release(db, order["cafe_id"], entries)
    return True


async def refresh(db, cafe_id: str) -> List[str]:
    """Switches dishes off (or back on) by whether the guarded ingredients cover one more portion. Returns changes."""
    from app.modules.inventory import recipes as rcp
    from app.modules.inventory.service import _recipes
    from app.modules.menu.stock import _announce

    try:
        on = await is_on(db, cafe_id)
        guarded = await _guarded(db, cafe_id) if on else {}
        recipes = await _recipes(db, cafe_id) if guarded else {}
        short: Dict[str, str] = {}
        for target in recipes:
            if not target.startswith("item:"):
                continue
            item_id = target.split(":", 1)[1]
            try:
                needs = rcp.order_consumption([{"item_id": item_id, "quantity": 1}], recipes)
            except rcp.RecipeError:
                continue
            for ing_id, milli in needs.items():
                ing = guarded.get(ing_id)
                if ing and int(ing.get("on_hand_milli") or 0) - int(ing.get("held_milli") or 0) < milli:
                    short[item_id] = ing.get("name") or "an ingredient"
                    break
        changed = []
        for item_id, reason in short.items():
            after = await db.menu_items.find_one_and_update(
                {"_id": _oid(item_id), "cafe_id": cafe_id, "is_available": {"$ne": False}},
                {"$set": {"is_available": False, "auto_off": {"reason": reason, "at": utcnow()}}}, return_document=True)
            if after:
                changed.append(after)
        async for item in db.menu_items.find({"cafe_id": cafe_id, "auto_off": {"$exists": True}, "is_available": False}):
            if str(item["_id"]) not in short:
                after = await db.menu_items.find_one_and_update({"_id": item["_id"], "auto_off": {"$exists": True}},
                                                                {"$set": {"is_available": True}, "$unset": {"auto_off": ""}}, return_document=True)
                if after:
                    changed.append(after)
        if changed:
            await _announce(db, cafe_id, changed, force=True)
        return [str(i["_id"]) for i in changed]
    except Exception as exc:  # never let availability bookkeeping break an order or a stock entry
        logger.warning(f"Auto sold-out refresh failed for {cafe_id}: {exc}")
        return []
