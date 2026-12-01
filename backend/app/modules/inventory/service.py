"""
Advanced inventory (M5): raw materials, recipes and an append-only stock ledger.

    ingredients      {cafe_id, name, name_lower, kind: raw|prep, base: g|ml|pcs, category, pack_milli,
                      min_milli, par_milli, on_hand_milli, avg_cost_mp, archived}
    recipes          {cafe_id, target, lines, yield_milli, wastage_bp, version, updated_at}  (see recipes.py)
    recipe_versions  every saved version, kept
    stock_movements  {cafe_id, ingredient_id, kind, qty_milli (signed), cost_mp, key (unique per restaurant),
                      ref: {order_id | note | reason}, at, by}

`on_hand_milli` is a projection of the ledger (the sum of an ingredient's movements); `rebuild` recomputes it.
Money is integer paise; a unit cost is in millipaise per base unit (avg_cost_mp: 40,000 = 40 paise a gram).

Orders: whenever an order changes, `reconcile_order` works out what it should have consumed by now (its live dishes;
nothing once cancelled or expired) and posts only the difference from what the ledger already holds for it, keyed by
the order's `updated_at`. Replaying the same change posts nothing; a stale event re-reads the current order.
"""
import asyncio
from datetime import timedelta
from typing import Any, Dict, List, Optional

from bson import ObjectId
from fastapi import HTTPException, status
from pymongo.errors import DuplicateKeyError

from app.logging import logger
from app.modules.inventory import recipes as rcp
from app.modules.inventory.units import show
from app.timeutil import utcnow

COUNTED = {"new", "preparing", "ready", "served", "completed"}  # orders whose dishes are being or were made
SWEEP_SECONDS = 60


def _oid(value):
    return ObjectId(value) if isinstance(value, str) and ObjectId.is_valid(value) else value


def _id(doc) -> str:
    return str(doc["_id"])


async def mode(db, cafe_id: str) -> str:
    cafe = await db.cafes.find_one({"_id": _oid(cafe_id)}, {"inventory_mode": 1})
    return (cafe or {}).get("inventory_mode") or "simple"


async def advanced_cafes(db) -> List[str]:
    """Restaurants whose orders take ingredients from stock (Smart Simple and Full)."""
    return [str(c["_id"]) async for c in db.cafes.find({"inventory_mode": {"$in": ["smart", "advanced"]}}, {"_id": 1})]


# --------------------------------------------------------------------------- ingredients

def ingredient_view(doc: Dict[str, Any]) -> Dict[str, Any]:
    on_hand = int(doc.get("on_hand_milli") or 0)
    low = doc.get("min_milli") is not None and on_hand <= int(doc["min_milli"])
    return {
        "id": _id(doc), "name": doc.get("name"), "kind": doc.get("kind", "raw"), "base": doc.get("base"),
        "category": doc.get("category") or "", "pack_milli": doc.get("pack_milli"),
        "min_milli": doc.get("min_milli"), "par_milli": doc.get("par_milli"), "on_hand_milli": on_hand,
        "on_hand_text": show(on_hand, doc.get("base") or "g"), "avg_cost_mp": int(doc.get("avg_cost_mp") or 0),
        "low": bool(low), "archived": bool(doc.get("archived")), "key": bool(doc.get("key")),
        "guard": bool(doc.get("guard")), "held_milli": int(doc.get("held_milli") or 0),
    }


async def get_ingredient(db, cafe_id: str, ingredient_id: str) -> Dict[str, Any]:
    doc = await db.ingredients.find_one({"_id": _oid(ingredient_id), "cafe_id": cafe_id})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ingredient not found")
    return doc


# --------------------------------------------------------------------------- the ledger

async def post(db, cafe_id: str, ingredient: Dict[str, Any], kind: str, qty_milli: int, key: str, *,
               ref: Optional[Dict[str, Any]] = None, by: Optional[str] = None, cost_mp: Optional[int] = None) -> bool:
    """
    Appends one movement and moves the projection by it. The key is unique per restaurant, so posting the same thing
    twice is a no-op (returns False). A crash between the two writes leaves a drift that `rebuild` repairs.
    """
    if not qty_milli:
        return False
    doc = {
        "cafe_id": cafe_id, "ingredient_id": _id(ingredient), "kind": kind, "qty_milli": int(qty_milli), "key": key,
        "cost_mp": int(ingredient.get("avg_cost_mp") or 0) if cost_mp is None else int(cost_mp),
        "ref": ref or {}, "at": utcnow(), "by": by,
    }
    try:
        await db.stock_movements.insert_one(doc)
    except DuplicateKeyError:
        return False
    after = await db.ingredients.find_one_and_update(
        {"_id": ingredient["_id"], "cafe_id": cafe_id},
        {"$inc": {"on_hand_milli": int(qty_milli)}, "$set": {"last_movement_at": doc["at"]}},
        return_document=True,
    )
    if after and qty_milli < 0 and after.get("min_milli") is not None:
        before = int(after.get("on_hand_milli") or 0) - int(qty_milli)
        if before > int(after["min_milli"]) >= int(after.get("on_hand_milli") or 0):
            from app.modules.realtime.event_bus import EventBus

            await EventBus(db).publish(cafe_id=cafe_id, event_type="inventory.low", data={
                "ingredient_id": _id(after), "name": after.get("name"),
                "on_hand": show(int(after.get("on_hand_milli") or 0), after.get("base") or "g")})
    if after and after.get("guard"):
        from app.modules.inventory import guard

        await guard.refresh(db, cafe_id)  # dishes switch off / back on with this ingredient
    return True


async def _recipes(db, cafe_id: str) -> Dict[str, Dict[str, Any]]:
    return {r["target"]: r async for r in db.recipes.find({"cafe_id": cafe_id})}


async def reconcile_order(db, order_id: str) -> int:
    """Brings the ledger in line with what this order consumes now. Returns the movements posted."""
    from app.modules.inventory import guard

    order = await db.orders.find_one({"_id": _oid(order_id)})
    if not order:
        return 0
    if await mode(db, order["cafe_id"]) not in ("smart", "advanced"):
        await guard.release_for_order(db, order)
        return 0
    cafe_id = order["cafe_id"]
    stamp = order.get("updated_at") or order.get("created_at")
    live = [i for i in order.get("items") or []] if order.get("order_status") in COUNTED else []
    try:
        target = rcp.order_consumption(live, await _recipes(db, cafe_id))
    except rcp.RecipeError as exc:
        logger.error(f"Inventory: order {order_id} not deducted: {exc}")
        return 0
    posted: Dict[str, int] = {}
    async for row in db.stock_movements.aggregate([
        {"$match": {"cafe_id": cafe_id, "ref.order_id": str(order["_id"])}},
        {"$group": {"_id": "$ingredient_id", "qty": {"$sum": "$qty_milli"}}},
    ]):
        posted[row["_id"]] = int(row["qty"])
    count = 0
    for ingredient_id in set(target) | set(posted):
        delta = -int(target.get(ingredient_id, 0)) - posted.get(ingredient_id, 0)
        if not delta:
            continue
        ingredient = await db.ingredients.find_one({"_id": _oid(ingredient_id), "cafe_id": cafe_id})
        if not ingredient:
            continue
        key = f"order:{order['_id']}:{ingredient_id}:{stamp.isoformat() if stamp else ''}"
        kind = "sale" if delta < 0 else "sale_reversal"
        if await post(db, cafe_id, ingredient, kind, delta, key, ref={"order_id": str(order["_id"]), "order_no": order.get("order_no")}):
            count += 1
    await db.orders.update_one({"_id": order["_id"], "updated_at": order.get("updated_at")},
                               {"$set": {"inventory_synced_at": order.get("updated_at")}})
    await guard.release_for_order(db, order)  # after the sale is posted, so the stock never looks free in between
    return count


ORDER_EVENTS = {"order.created", "order.status_changed", "payment.approved", "order.items_unavailable"}


def on_domain_event(event):
    """EventBus subscriber: an order changed, so its stock is brought up to date (in the background)."""
    if event.event_type not in ORDER_EVENTS or not (event.data or {}).get("order_id"):
        return None
    from app.database import get_database

    async def run():
        try:
            await reconcile_order(get_database(), str(event.data["order_id"]))
        except Exception as exc:  # the sweeper retries
            logger.warning(f"Inventory update for order {event.data.get('order_id')} failed: {exc}")

    return run()


async def sweep_once(db) -> int:
    """Safety net: orders of advanced-mode restaurants changed in the last 2 days whose stock is behind."""
    cafes = await advanced_cafes(db)
    if not cafes:
        return 0
    since = utcnow() - timedelta(days=2)
    done = 0
    async for o in db.orders.find({"cafe_id": {"$in": cafes}, "updated_at": {"$gte": since}},
                                  {"updated_at": 1, "inventory_synced_at": 1}).limit(2000):
        if o.get("inventory_synced_at") != o.get("updated_at"):
            await reconcile_order(db, str(o["_id"]))
            done += 1
    return done


async def run_sweeper(db) -> None:
    while True:
        try:
            await sweep_once(db)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning(f"Inventory sweeper failed: {exc}")
        await asyncio.sleep(SWEEP_SECONDS)


# --------------------------------------------------------------------------- manual movements

async def purchase(db, cafe_id: str, ingredient: Dict[str, Any], qty_milli: int, total_paise: int, key: str, by: str,
                   note: str = "") -> Dict[str, Any]:
    """Stock in. The average cost moves to include what was just bought (moving average)."""
    if qty_milli <= 0 or total_paise < 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Enter the quantity bought and what it cost")
    unit_cost = total_paise * 1_000_000 // qty_milli  # millipaise per base unit
    on_hand = max(0, int(ingredient.get("on_hand_milli") or 0))
    old = int(ingredient.get("avg_cost_mp") or 0)
    new_avg = unit_cost if on_hand == 0 or old == 0 else (on_hand * old + qty_milli * unit_cost) // (on_hand + qty_milli)
    if await post(db, cafe_id, ingredient, "purchase", qty_milli, key, ref={"note": note, "total_paise": total_paise}, by=by, cost_mp=unit_cost):
        from app.modules.inventory import margins

        await margins.note_purchase(db, cafe_id, ingredient, unit_cost)  # before the average moves
        await db.ingredients.update_one({"_id": ingredient["_id"]}, {"$set": {"avg_cost_mp": int(new_avg)}})
    return await get_ingredient(db, cafe_id, _id(ingredient))


async def make_batch(db, cafe_id: str, prep: Dict[str, Any], made_milli: int, ref: str, by: str) -> Dict[str, Any]:
    """
    "Made 5 L": the inputs come out of stock (batch_out) and the prep goes in (batch_in) at what the inputs cost. Each
    line is keyed by `ref`, so sending it again posts nothing more.
    """
    if made_milli <= 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Say how much was made")
    recipes = await _recipes(db, cafe_id)
    if not (recipes.get(f"prep:{_id(prep)}") or {}).get("batch"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Switch on 'Made in batches' in this prep's recipe first")
    try:
        inputs = rcp.batch_inputs(recipes, _id(prep), made_milli)
    except rcp.RecipeError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    cost_mp, used, short = 0, [], []
    for ingredient_id, qty in inputs.items():
        ing = await db.ingredients.find_one({"_id": _oid(ingredient_id), "cafe_id": cafe_id})
        if not ing:
            continue
        cost_mp += qty * int(ing.get("avg_cost_mp") or 0)
        await post(db, cafe_id, ing, "batch_out", -qty, f"batch:{ref}:{ingredient_id}", ref={"batch": ref, "prep_id": _id(prep)}, by=by)
        after = await db.ingredients.find_one({"_id": ing["_id"]}, {"on_hand_milli": 1})
        used.append({"ingredient_id": ingredient_id, "name": ing.get("name"), "qty_milli": qty, "text": show(qty, ing.get("base") or "g")})
        if int((after or {}).get("on_hand_milli") or 0) < 0:
            short.append(ing.get("name"))
    unit_cost = cost_mp // made_milli
    on_hand = max(0, int(prep.get("on_hand_milli") or 0))
    old = int(prep.get("avg_cost_mp") or 0)
    new_avg = unit_cost if on_hand == 0 or old == 0 else (on_hand * old + made_milli * unit_cost) // (on_hand + made_milli)
    if await post(db, cafe_id, prep, "batch_in", made_milli, f"batch:{ref}:in", ref={"batch": ref}, by=by, cost_mp=unit_cost):
        await db.ingredients.update_one({"_id": prep["_id"]}, {"$set": {"avg_cost_mp": int(new_avg)}})
    return {"prep": ingredient_view(await get_ingredient(db, cafe_id, _id(prep))), "used": used, "cost_paise": cost_mp // 1_000_000,
            "short": short}


async def count(db, cafe_id: str, ingredient: Dict[str, Any], counted_milli: int, key: str, by: str) -> Dict[str, Any]:
    """A physical count: the ledger gets the difference (the variance) so stock equals what was counted."""
    if counted_milli < 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="A count cannot be below zero")
    variance = counted_milli - int(ingredient.get("on_hand_milli") or 0)
    await post(db, cafe_id, ingredient, "count", variance, key, ref={"counted_milli": counted_milli}, by=by)
    return {"variance_milli": variance, "variance_text": show(variance, ingredient.get("base") or "g"),
            "variance_paise": variance * int(ingredient.get("avg_cost_mp") or 0) // 1_000_000}


async def rebuild(db, cafe_id: str, apply: bool) -> List[Dict[str, Any]]:
    """Recomputes every ingredient's stock from the ledger. Lists differences; with `apply`, fixes them."""
    sums: Dict[str, int] = {}
    async for row in db.stock_movements.aggregate([
        {"$match": {"cafe_id": cafe_id}}, {"$group": {"_id": "$ingredient_id", "qty": {"$sum": "$qty_milli"}}}]):
        sums[row["_id"]] = int(row["qty"])
    out = []
    async for ing in db.ingredients.find({"cafe_id": cafe_id}):
        want, have = sums.get(_id(ing), 0), int(ing.get("on_hand_milli") or 0)
        if want != have:
            out.append({"ingredient_id": _id(ing), "name": ing.get("name"), "projection_milli": have, "ledger_milli": want})
            if apply:
                await db.ingredients.update_one({"_id": ing["_id"]}, {"$set": {"on_hand_milli": want}})
    return out


# --------------------------------------------------------------------------- costs and reports

async def dish_costs(db, cafe_id: str) -> List[Dict[str, Any]]:
    """Per dish (and size): what its recipe costs at today's average prices, its margin and food cost %."""
    recipes = await _recipes(db, cafe_id)
    costs = {_id(i): int(i.get("avg_cost_mp") or 0) async for i in db.ingredients.find({"cafe_id": cafe_id})}
    out = []
    async for item in db.menu_items.find({"cafe_id": cafe_id, "status": {"$ne": "archived"}}).sort("name", 1):
        options = [(None, item.get("name"), int(item.get("price_paise") or 0))]
        options += [(v.get("id"), f"{item.get('name')} ({v.get('name')})", int(v.get("price_paise") or 0)) for v in item.get("variants") or []]
        for variant_id, name, price in options:
            if not rcp._dish_recipe(recipes, _id(item), variant_id):
                continue
            needs = rcp.dish_needs(recipes, _id(item), variant_id)
            cost = sum(q * costs.get(i, 0) for i, q in needs.items()) // 1_000_000
            out.append({"item_id": _id(item), "variant_id": variant_id, "name": name, "price_paise": price,
                        "cost_paise": cost, "margin_paise": price - cost,
                        "food_cost_bp": (cost * 10_000 // price) if price else None})
    return out


async def food_cost(db, cafe_id: str, start, end) -> Dict[str, Any]:
    """Sales in the period against the cost of what those orders took from stock (at the cost when taken)."""
    cost = 0
    async for m in db.stock_movements.find({"cafe_id": cafe_id, "kind": {"$in": ["sale", "sale_reversal"]},
                                            "at": {"$gte": start, "$lt": end}}, {"qty_milli": 1, "cost_mp": 1}):
        cost += -int(m["qty_milli"]) * int(m.get("cost_mp") or 0)
    cost //= 1_000_000
    sales = 0
    async for o in db.orders.find({"cafe_id": cafe_id, "created_at": {"$gte": start, "$lt": end},
                                   "order_status": {"$in": list(COUNTED)}}, {"subtotal_paise": 1, "discount_paise": 1}):
        sales += int(o.get("subtotal_paise") or 0) - int(o.get("discount_paise") or 0)
    return {"sales_paise": sales, "cost_paise": cost, "food_cost_bp": (cost * 10_000 // sales) if sales else None}


async def consumption(db, cafe_id: str, start, end) -> List[Dict[str, Any]]:
    names = {_id(i): (i.get("name"), i.get("base") or "g") async for i in db.ingredients.find({"cafe_id": cafe_id})}
    out = []
    async for row in db.stock_movements.aggregate([
        {"$match": {"cafe_id": cafe_id, "kind": {"$in": ["sale", "sale_reversal", "wastage"]}, "at": {"$gte": start, "$lt": end}}},
        {"$group": {"_id": {"i": "$ingredient_id", "k": "$kind"}, "qty": {"$sum": "$qty_milli"}}}]):
        name, base = names.get(row["_id"]["i"], ("Removed ingredient", "g"))
        out.append({"ingredient_id": row["_id"]["i"], "name": name, "kind": row["_id"]["k"],
                    "used_milli": -int(row["qty"]), "used_text": show(-int(row["qty"]), base)})
    return sorted(out, key=lambda r: (r["name"] or "", r["kind"]))

