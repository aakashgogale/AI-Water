"""
Margins (M5c PR 6): a target food cost (e.g. 30% of the price), dishes above it with a suggested new price, and
price-rise alerts when a purchase costs more than the ingredient's average by more than the alert threshold.
Nothing here changes a menu price: the owner decides.

    suggested price = cost ÷ target, rounded up to the next ₹5
"""
from datetime import timedelta
from typing import Any, Dict, List, Optional

from bson import ObjectId

from app.timeutil import utcnow

DEFAULTS = {"target_food_cost_bp": 3500, "price_alert_bp": 1000}  # 35% food cost; alert on a 10% rise
ROUND_TO = 500  # ₹5


def _oid(value):
    return ObjectId(value) if isinstance(value, str) and ObjectId.is_valid(value) else value


async def settings_for(db, cafe_id: str) -> Dict[str, int]:
    cafe = await db.cafes.find_one({"_id": _oid(cafe_id)}, {"inventory_margins": 1})
    saved = (cafe or {}).get("inventory_margins") or {}
    return {k: int(saved.get(k, v)) for k, v in DEFAULTS.items()}


def suggested_price(cost_paise: int, target_bp: int) -> Optional[int]:
    if target_bp <= 0 or cost_paise <= 0:
        return None
    raw = -(-cost_paise * 10_000 // target_bp)
    return -(-raw // ROUND_TO) * ROUND_TO


def over_target(dishes: List[Dict[str, Any]], target_bp: int) -> List[Dict[str, Any]]:
    out = []
    for d in dishes:
        if d.get("food_cost_bp") is not None and d["food_cost_bp"] > target_bp:
            out.append({**d, "suggested_price_paise": suggested_price(d["cost_paise"], target_bp)})
    return sorted(out, key=lambda d: -(d["food_cost_bp"] or 0))


async def note_purchase(db, cafe_id: str, ingredient: Dict[str, Any], unit_cost_mp: int) -> Optional[Dict[str, Any]]:
    """Records a price-rise alert when this purchase's unit cost is above the average by more than the threshold."""
    old = int(ingredient.get("avg_cost_mp") or 0)
    if old <= 0 or unit_cost_mp <= old:
        return None
    rise_bp = (unit_cost_mp - old) * 10_000 // old
    if rise_bp < (await settings_for(db, cafe_id))["price_alert_bp"]:
        return None
    alert = {"cafe_id": cafe_id, "ingredient_id": str(ingredient["_id"]), "name": ingredient.get("name"), "base": ingredient.get("base") or "g",
             "old_cost_mp": old, "new_cost_mp": unit_cost_mp, "rise_bp": int(rise_bp), "at": utcnow()}
    await db.price_alerts.insert_one(alert)
    try:
        from app.modules.realtime.event_bus import EventBus

        await EventBus(db).publish(cafe_id=cafe_id, event_type="inventory.price_up",
                                   data={"name": alert["name"], "rise_percent": round(rise_bp / 100, 1)})
    except Exception:
        pass
    return alert


async def report(db, cafe_id: str) -> Dict[str, Any]:
    from app.modules.inventory import recipes as rcp
    from app.modules.inventory.service import _recipes, dish_costs

    cfg = await settings_for(db, cafe_id)
    dishes = await dish_costs(db, cafe_id)
    recipes = await _recipes(db, cafe_id)
    alerts = await db.price_alerts.find({"cafe_id": cafe_id, "at": {"$gte": utcnow() - timedelta(days=14)}}).sort("at", -1).to_list(length=50)
    out_alerts = []
    for a in alerts:
        affected = []
        for d in dishes:
            try:
                needs = rcp.dish_needs(recipes, d["item_id"], d.get("variant_id"))
            except rcp.RecipeError:
                continue
            if a["ingredient_id"] in needs:
                affected.append({"name": d["name"], "food_cost_bp": d["food_cost_bp"], "over": (d["food_cost_bp"] or 0) > cfg["target_food_cost_bp"]})
        # avg cost is millipaise per g / ml / piece: that is paise per kg / L, or 1/1000 of it per piece
        price = (lambda mp: mp) if a["base"] in ("g", "ml") else (lambda mp: mp // 1000)
        out_alerts.append({"name": a["name"], "at": a["at"], "rise_percent": round(a["rise_bp"] / 100, 1),
                           "old_paise": price(a["old_cost_mp"]), "new_paise": price(a["new_cost_mp"]),
                           "per": {"g": "kg", "ml": "L"}.get(a["base"], "piece"), "dishes": affected})
    return {**cfg, "over_target": over_target(dishes, cfg["target_food_cost_bp"]), "price_alerts": out_alerts,
            "dishes_costed": len(dishes)}
