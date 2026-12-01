"""
Recipe maths, with no database: what an order consumes, ingredient by ingredient.

Recipes are keyed by what they make:
    item:<item id>                       the dish
    variant:<item id>:<variant id>       a size (replaces the dish's recipe when present)
    addon:<item id>:<add-on id>          an add-on (added on top)
    prep:<ingredient id>                 a semi-finished ingredient (gravy, dough): makes `yield_milli` of it

    {lines: [{ingredient_id, qty_milli}], yield_milli (preps), wastage_bp (basis points: 500 = 5% extra)}

A line may use a prep; preps are exploded into what they are made of (multi-stage), so stock is taken from raw
materials, except a prep tracked as a batch (`batch: true`): it is made ahead ("Made 5 L") and orders take it from its
own stock. Dish costs always explode everything, so a dish's cost is right before the first batch is made. Exact fractions are used all the way and rounded once per order (half up, to the thousandth of a unit).
"""
from fractions import Fraction
from typing import Any, Dict, Iterable, Optional

MAX_DEPTH = 6


class RecipeError(ValueError):
    pass


def _scaled(recipe: Dict[str, Any], amount: Fraction) -> Dict[str, Fraction]:
    """Each line of `recipe` times `amount`, with the recipe's wastage on top."""
    extra = Fraction(10_000 + int(recipe.get("wastage_bp") or 0), 10_000)
    return {str(l["ingredient_id"]): Fraction(int(l["qty_milli"])) * amount * extra for l in recipe.get("lines") or []}


def explode(needs: Dict[str, Fraction], recipes: Dict[str, Dict[str, Any]], depth: int = 0, stock: bool = True) -> Dict[str, Fraction]:
    """Replaces every prep in `needs` (ingredient id -> milli) with what it is made of, recursively. With `stock`, a
    batch-tracked prep stays as itself (it is taken from its own stock)."""
    if depth > MAX_DEPTH:
        raise RecipeError("A recipe uses itself (or is nested more than 6 levels deep)")
    out: Dict[str, Fraction] = {}
    for ingredient_id, qty in needs.items():
        prep = recipes.get(f"prep:{ingredient_id}")
        if prep and int(prep.get("yield_milli") or 0) > 0 and not (stock and prep.get("batch")):
            batches = qty / int(prep["yield_milli"])
            for raw, amount in explode(_scaled(prep, batches), recipes, depth + 1, stock).items():
                out[raw] = out.get(raw, 0) + amount
        else:
            out[ingredient_id] = out.get(ingredient_id, 0) + qty
    return out


def _dish_recipe(recipes, item_id: str, variant_id: Optional[str]) -> Optional[Dict[str, Any]]:
    if variant_id and f"variant:{item_id}:{variant_id}" in recipes:
        return recipes[f"variant:{item_id}:{variant_id}"]
    return recipes.get(f"item:{item_id}")


def line_needs(line: Dict[str, Any], recipes: Dict[str, Dict[str, Any]]) -> Dict[str, Fraction]:
    """What one order line takes (before exploding preps): the dish (or size), its add-ons, or a combo's dishes."""
    qty = Fraction(int(line.get("quantity") or 0))
    item_id = str(line.get("item_id"))
    needs: Dict[str, Fraction] = {}

    def add(recipe, times: Fraction):
        for k, v in _scaled(recipe, times).items():
            needs[k] = needs.get(k, 0) + v

    own = _dish_recipe(recipes, item_id, line.get("variant_id"))
    parts = line.get("combo_parts") or []
    if own:
        add(own, qty)
    elif parts:  # a combo without its own recipe: the recipes of the dishes inside it
        for part in parts:
            recipe = recipes.get(f"item:{part.get('item_id')}")
            if recipe:
                add(recipe, qty * int(part.get("quantity") or 1))
    for add_on in line.get("selected_add_ons") or []:
        recipe = recipes.get(f"addon:{item_id}:{add_on.get('id')}")
        if recipe:
            add(recipe, qty)
    return needs


def order_consumption(lines: Iterable[Dict[str, Any]], recipes: Dict[str, Dict[str, Any]], stock: bool = True) -> Dict[str, int]:
    """Ingredient id -> milli the order takes from stock (rounded half up once, per ingredient)."""
    total: Dict[str, Fraction] = {}
    for line in lines:
        for k, v in explode(line_needs(line, recipes), recipes, stock=stock).items():
            total[k] = total.get(k, 0) + v
    return {k: _round(v) for k, v in total.items() if _round(v) != 0}


def dish_needs(recipes, item_id: str, variant_id: Optional[str] = None) -> Dict[str, int]:
    """Raw materials for one portion of a dish (for its cost: batches exploded too)."""
    return order_consumption([{"item_id": item_id, "variant_id": variant_id, "quantity": 1}], recipes, stock=False)


def batch_inputs(recipes: Dict[str, Dict[str, Any]], prep_id: str, made_milli: int) -> Dict[str, int]:
    """What making `made_milli` of a prep takes from stock (other batch preps from their own stock)."""
    recipe = recipes.get(f"prep:{prep_id}")
    if not recipe or int(recipe.get("yield_milli") or 0) <= 0:
        raise RecipeError("This prep has no recipe yet: say what one batch uses and makes")
    needs = explode(_scaled(recipe, Fraction(int(made_milli), int(recipe["yield_milli"]))), recipes, depth=1)
    return {k: _round(v) for k, v in needs.items() if _round(v) != 0}


def _round(value: Fraction) -> int:
    return int((value * 2 + (1 if value >= 0 else -1)) // 2) if value.denominator != 1 else int(value)


def check_cycles(recipes: Dict[str, Dict[str, Any]], target: str) -> None:
    """Refuses saving a prep recipe that (directly or indirectly) uses the prep itself."""
    if not target.startswith("prep:"):
        return
    me = target.split(":", 1)[1]

    def uses(prep_id: str, depth: int) -> bool:
        if depth > MAX_DEPTH:
            return True
        recipe = recipes.get(f"prep:{prep_id}") or {}
        for line in recipe.get("lines") or []:
            child = str(line["ingredient_id"])
            if child == me or uses(child, depth + 1):
                return True
        return False

    if uses(me, 0):
        raise RecipeError("This recipe would use itself (directly or through another prep)")
