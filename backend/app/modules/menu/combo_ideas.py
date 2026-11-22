"""
Smart combo ideas for the restaurant panel, learnt from this restaurant's own orders.

  1. Dishes guests already order together (at least MIN_TOGETHER times in the recent orders) become a combo,
     with a drink or dessert added when guests usually have one with that pair.
  2. When there are too few orders to learn from, the most popular dishes are paired with a drink.

A drink in an idea becomes a "Choose your drink" choice among the popular drinks of a similar price (dearer ones
cost the difference), and the suggested price is about 10-15% under the separate price, ending in 9 (Rs 249).
The owner reviews and edits every idea in the combo editor before anything reaches the menu.
"""
from typing import Any, Dict, List, Optional, Set, Tuple

from app.modules.cafes.hours import unorderable_sections
from app.modules.menu.combos import is_combo, part_orderable
from app.modules.menu.repository import MenuRepository
from app.modules.menu.serializers import food_type
from app.modules.menu.suggestions import _kind, _order_stats

MIN_TOGETHER = 3
MAX_DRINK_OPTIONS = 4
DRINK_PRICE_BAND = 0.35  # drinks within 35% of the picked one's price are offered as alternatives


def _price(item: Dict[str, Any]) -> int:
    return int(item.get("price_paise") or 0)


def suggested_price(separate_paise: int, dishes: int) -> int:
    """About 10% off for two dishes, 15% for three or more, ending in 9 rupees (Rs 249, Rs 319)."""
    off = 0.10 if dishes <= 2 else 0.15
    rupees = int(separate_paise * (1 - off) / 100)
    rupees = max(rupees - rupees % 10 - 1, 1) if rupees >= 20 else max(rupees, 1)
    return min(rupees * 100, max(separate_paise - 100, 100))


def _drink_choice(drink: Dict[str, Any], drinks: List[Dict[str, Any]], counts) -> Dict[str, Any]:
    """"Choose your drink": the picked drink plus popular drinks of a similar price; dearer ones cost the difference."""
    base = _price(drink)
    near = [
        d for d in drinks
        if str(d["_id"]) != str(drink["_id"]) and base and abs(_price(d) - base) <= base * DRINK_PRICE_BAND
    ]
    near.sort(key=lambda d: (-counts.get(str(d["_id"]), 0), _price(d)))
    options = [drink] + near[: MAX_DRINK_OPTIONS - 1]
    return {
        "id": "drink",
        "name": "Choose your drink",
        "quantity": 1,
        "options": [
            {"item_id": str(d["_id"]), "name": d["name"], "price_paise": _price(d),
             "extra_price_paise": max(0, _price(d) - base)}
            for d in options
        ],
    }


def _idea(
    dishes: List[Dict[str, Any]], reason: str, drinks: List[Dict[str, Any]], counts, together: int = 0
) -> Dict[str, Any]:
    foods = [d for d in dishes if _kind(d) != "drink"]
    drink = next((d for d in dishes if _kind(d) == "drink"), None)
    fixed = [d for d in dishes if d is not drink]
    choices = [_drink_choice(drink, drinks, counts)] if drink else []
    separate = sum(_price(d) for d in dishes)
    price = suggested_price(separate, len(dishes))
    lead = (foods or dishes)[0]
    name = f"{lead['name']} Combo" if len(lead["name"]) <= 28 else "Meal Combo"
    kinds = [food_type(d) for d in dishes]
    kind = "non-veg" if "non-veg" in kinds else "egg" if "egg" in kinds else "veg"
    return {
        "key": "+".join(sorted(str(d["_id"]) for d in dishes)),
        "name": name,
        "description": " + ".join(d["name"] for d in fixed) + (" + a drink of your choice" if drink else ""),
        "items": [{"item_id": str(d["_id"]), "name": d["name"], "quantity": 1, "price_paise": _price(d)} for d in fixed],
        "choices": choices,
        "separate_price_paise": separate,
        "suggested_price_paise": price,
        "savings_paise": separate - price,
        "food_type": kind,
        "image_url": next((d.get("image_url") for d in foods + dishes if d.get("image_url")), None),
        "reason": reason,
        "together": together,
    }


async def combo_ideas(db, cafe_id: str, limit: int = 6) -> Dict[str, Any]:
    hidden = await unorderable_sections(db, cafe_id)
    menu_items = await MenuRepository(db).get_published_menu(cafe_id)
    menu = {
        str(i["_id"]): i for i in menu_items
        if part_orderable(i) and _price(i) > 0 and (i.get("category") or "").strip().lower() not in hidden
    }
    existing: Set[frozenset] = set()
    for combo in (i for i in menu_items if is_combo(i)):
        ids = {str(c.get("item_id")) for c in combo.get("combo_items") or []}
        for group in combo.get("combo_choices") or []:
            ids |= {str(o.get("item_id")) for o in (group.get("options") or [])[:1]}
        existing.add(frozenset(ids))

    counts, pairs = await _order_stats(db, cafe_id)
    drinks = sorted((i for i in menu.values() if _kind(i) == "drink"), key=lambda d: -counts.get(str(d["_id"]), 0))
    sweets = [i for i in menu.values() if _kind(i) == "sweet"]

    ideas: List[Dict[str, Any]] = []
    used: Set[frozenset] = set(existing)

    def add(dishes: List[Dict[str, Any]], reason: str, together: int = 0) -> None:
        key = frozenset(str(d["_id"]) for d in dishes)
        if len(key) < 2 or key in used or any(key <= u or u <= key for u in existing if u):
            return
        used.add(key)
        ideas.append(_idea(dishes, reason, drinks, counts, together))

    # 1. Pairs guests already order together, strongest first; add the drink/dessert they usually have with it.
    seen_pairs: List[Tuple[int, str, str]] = []
    for a, partners in pairs.items():
        for b, n in partners.items():
            if a < b and n >= MIN_TOGETHER and a in menu and b in menu:
                seen_pairs.append((n, a, b))
    seen_pairs.sort(reverse=True)
    for n, a, b in seen_pairs:
        if len(ideas) >= limit:
            break
        dishes = [menu[a], menu[b]]
        if all(_kind(d) != "food" for d in dishes):
            continue  # two drinks or two desserts is not a meal
        kinds = {_kind(d) for d in dishes}
        third: Optional[Dict[str, Any]] = None
        for c, m in sorted(((c, min(pairs[a][c], pairs[b][c])) for c in menu if c not in (a, b)), key=lambda x: -x[1]):
            if m < MIN_TOGETHER - 1:
                break
            if _kind(menu[c]) not in kinds and _kind(menu[c]) in ("drink", "sweet"):
                third = menu[c]
                break
        add(dishes + ([third] if third else []), f"Ordered together {n} times recently", n)

    # 2. Not enough history: the most popular dishes (or the ones the restaurant recommends) with a drink.
    if len(ideas) < limit and drinks:
        foods = sorted(
            (i for i in menu.values() if _kind(i) == "food"),
            key=lambda i: (-counts.get(str(i["_id"]), 0), not i.get("is_promoted"), not i.get("is_chefs_special"), _price(i)),
        )
        drink = drinks[0]
        for food in foods:
            if len(ideas) >= limit:
                break
            popular = counts.get(str(food["_id"]), 0)
            reason = f"Your most ordered dishes with a drink ({popular} orders)" if popular else "A popular pairing: a main dish with a drink"
            dishes = [food, drink]
            if sweets and _price(food) >= 15000:
                dishes.append(min(sweets, key=_price))
            add(dishes, reason)

    return {"ideas": ideas[:limit], "learnt_from_orders": any(i["together"] for i in ideas)}
