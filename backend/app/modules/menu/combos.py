"""
Combo meals: several dishes sold together at one price ("Burger + Fries + a drink of your choice, Rs 249").

A combo is an ordinary menu item with `is_combo` on. Its price is the item's own price (or the chosen size's);
it lists the dishes that always come with it (`combo_items`) and the groups the guest chooses from
(`combo_choices`, one pick per group, each option optionally costing a little extra). Its dishes are real menu
items, so everything follows them live:

  - a combo is orderable only while every fixed dish, and at least one option of every choice group, is;
  - ordering a combo takes stock from each dish in it (and from the combo itself when it counts stock);
  - the KOT lists the dishes inside, and a dish routed to another kitchen station prints there;
  - the "separately" price the guest sees is the dishes' own prices added up, so the saving is always true.

Combos are a plan feature ("combos") and each restaurant can also switch them off in Settings; when either is
off they disappear from the diner menu, the AI waiter and the POS, and carts drop them.
"""
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

from bson import ObjectId

from app.modules.menu.stock import is_sold_out

ORDER = {"veg": 0, "egg": 1, "non-veg": 2}


def _oid(value: Any):
    return ObjectId(str(value)) if ObjectId.is_valid(str(value)) else value


def is_combo(item: Optional[Dict[str, Any]]) -> bool:
    return bool(item and item.get("is_combo"))


async def combos_active(db, cafe_id: str, cafe: Optional[Dict[str, Any]] = None) -> bool:
    """Whether this restaurant sells combos now: its plan includes them and it has not switched them off."""
    from app.modules.platform.entitlements import feature_enabled

    if not await feature_enabled(db, cafe_id, "combos"):
        return False
    if cafe is None or "combos_enabled" not in cafe:
        cafe = await db.cafes.find_one({"_id": _oid(cafe_id)}, {"combos_enabled": 1}) or {}
    return cafe.get("combos_enabled", True) is not False


def fixed_parts(item: Dict[str, Any]) -> List[Dict[str, Any]]:
    return [c for c in item.get("combo_items") or [] if c.get("item_id")]


def choice_groups(item: Dict[str, Any]) -> List[Dict[str, Any]]:
    return [g for g in item.get("combo_choices") or [] if g.get("id") and g.get("options")]


def component_ids(item: Dict[str, Any]) -> List[str]:
    """Every dish a combo can contain: the fixed ones and every option of every choice group."""
    ids = [str(c["item_id"]) for c in fixed_parts(item)]
    for group in choice_groups(item):
        ids.extend(str(o["item_id"]) for o in group.get("options") or [] if o.get("item_id"))
    return list(dict.fromkeys(ids))


async def load_components(db, cafe_id: str, items: Iterable[Optional[Dict[str, Any]]]) -> Dict[str, Dict[str, Any]]:
    """The menu documents of every dish inside the given combos, by id (one query)."""
    ids: List[str] = []
    for item in items:
        if is_combo(item):
            ids.extend(component_ids(item))
    ids = list(dict.fromkeys(ids))
    if not ids:
        return {}
    docs = await db.menu_items.find({"cafe_id": cafe_id, "_id": {"$in": [_oid(i) for i in ids]}}).to_list(length=len(ids))
    return {str(d["_id"]): d for d in docs}


def part_orderable(doc: Optional[Dict[str, Any]]) -> bool:
    """A dish can go into a combo right now: on the menu, switched on, not sold out and not a combo itself."""
    return bool(
        doc
        and doc.get("status", "published") == "published"
        and doc.get("is_available", True)
        and not is_sold_out(doc)
        and not is_combo(doc)
    )


def combo_problem(item: Dict[str, Any], components: Dict[str, Dict[str, Any]], combos_on: bool = True) -> Optional[str]:
    """Why a combo cannot be ordered right now, or None when it can (None for any dish that is not a combo)."""
    if not is_combo(item):
        return None
    name = item.get("name") or "This combo"
    if not combos_on:
        return f"'{name}' is not available right now."
    fixed, groups = fixed_parts(item), choice_groups(item)
    if not fixed and not groups:
        return f"'{name}' is not set up yet."
    for part in fixed:
        doc = components.get(str(part["item_id"]))
        if not part_orderable(doc):
            inside = (doc or {}).get("name")
            return f"'{name}' is sold out" + (f" ({inside} has run out)." if inside else ".")
    for group in groups:
        if not any(part_orderable(components.get(str(o.get("item_id")))) for o in group.get("options") or []):
            return f"'{name}' is sold out (no {group.get('name') or 'choice'} left)."
    return None


def picks_map(picks: Optional[Sequence[Any]]) -> Dict[str, str]:
    """[{group_id, item_id}] (dicts or models) as {group_id: item_id}."""
    out: Dict[str, str] = {}
    for pick in picks or []:
        group_id = pick.get("group_id") if isinstance(pick, dict) else getattr(pick, "group_id", None)
        item_id = pick.get("item_id") if isinstance(pick, dict) else getattr(pick, "item_id", None)
        if group_id and item_id:
            out[str(group_id)] = str(item_id)
    return out


def resolve_combo(
    item: Dict[str, Any], components: Dict[str, Dict[str, Any]], picks: Optional[Sequence[Any]] = None
) -> Tuple[List[Dict[str, Any]], List[Dict[str, str]], int]:
    """
    The dishes in one combo as ordered: (parts, picks, extra paise). A choice group with a single dish left
    needs no pick. Raises ValueError for a missing pick or one the combo does not offer now.
    """
    name = item.get("name") or "this combo"
    chosen = picks_map(picks)
    groups = choice_groups(item)
    unknown = set(chosen) - {str(g["id"]) for g in groups}
    if unknown:
        raise ValueError(f"The choices for '{name}' have changed. Please choose again.")

    parts: List[Dict[str, Any]] = []
    for part in fixed_parts(item):
        doc = components.get(str(part["item_id"])) or {}
        parts.append({"item_id": str(part["item_id"]), "name": doc.get("name") or "Dish", "quantity": int(part.get("quantity") or 1)})

    extra = 0
    resolved: List[Dict[str, str]] = []
    for group in groups:
        group_id = str(group["id"])
        offered = {
            str(o["item_id"]): o for o in group.get("options") or [] if part_orderable(components.get(str(o.get("item_id"))))
        }
        pick = chosen.get(group_id)
        if not pick:
            if len(offered) != 1:
                raise ValueError(f"Choose {group.get('name') or 'an option'} for '{name}'.")
            pick = next(iter(offered))
        option = offered.get(pick)
        if not option:
            raise ValueError(f"That {group.get('name') or 'choice'} is not available for '{name}' right now.")
        add = int(option.get("extra_price_paise") or 0)
        extra += add
        resolved.append({"group_id": group_id, "item_id": pick})
        parts.append({
            "item_id": pick,
            "name": components[pick].get("name") or "Dish",
            "quantity": int(group.get("quantity") or 1),
            "group_id": group_id,
            "group_name": group.get("name"),
            "extra_price_paise": add,
        })
    return parts, resolved, extra


def separate_price_paise(item: Dict[str, Any], components: Dict[str, Dict[str, Any]]) -> int:
    """What the dishes cost bought one by one (the cheapest option of each choice group)."""
    total = 0
    for part in fixed_parts(item):
        doc = components.get(str(part["item_id"]))
        if doc:
            total += int(doc.get("price_paise") or 0) * int(part.get("quantity") or 1)
    for group in choice_groups(item):
        prices = [
            int(components[str(o["item_id"])].get("price_paise") or 0)
            for o in group.get("options") or []
            if str(o.get("item_id")) in components
        ]
        if prices:
            total += min(prices) * int(group.get("quantity") or 1)
    return total


def summary(item: Dict[str, Any], components: Dict[str, Dict[str, Any]]) -> str:
    """"Veg Burger + Fries + choice of Drink", for the AI waiter and short labels."""
    bits = []
    for part in fixed_parts(item):
        doc = components.get(str(part["item_id"]))
        if doc:
            qty = int(part.get("quantity") or 1)
            bits.append(f"{qty} x {doc['name']}" if qty > 1 else doc["name"])
    for group in choice_groups(item):
        bits.append(f"choice of {group.get('name') or 'dish'}")
    return " + ".join(bits)


def _food_type(doc: Dict[str, Any]) -> str:
    from app.modules.menu.serializers import food_type

    return food_type(doc)


def public_combo(item: Dict[str, Any], components: Dict[str, Dict[str, Any]]) -> Dict[str, Any]:
    """What the diner app shows: the dishes inside, the choices still available, and the saving."""
    items = []
    for part in fixed_parts(item):
        doc = components.get(str(part["item_id"]))
        if doc:
            items.append({
                "item_id": str(part["item_id"]),
                "name": doc.get("name"),
                "quantity": int(part.get("quantity") or 1),
                "food_type": _food_type(doc),
                "image_url": doc.get("image_url"),
            })
    choices = []
    for group in choice_groups(item):
        options = []
        for option in group.get("options") or []:
            doc = components.get(str(option.get("item_id")))
            if part_orderable(doc):
                options.append({
                    "item_id": str(option["item_id"]),
                    "name": doc.get("name"),
                    "extra_price_paise": int(option.get("extra_price_paise") or 0),
                    "food_type": _food_type(doc),
                    "image_url": doc.get("image_url"),
                })
        choices.append({"id": str(group["id"]), "name": group.get("name"), "quantity": int(group.get("quantity") or 1), "options": options})
    separate = separate_price_paise(item, components)
    price = int(item.get("price_paise") or 0)
    return {
        "items": items,
        "choices": choices,
        "separate_price_paise": separate,
        "savings_paise": max(0, separate - price),
    }


def panel_combo(item: Dict[str, Any], components: Dict[str, Dict[str, Any]]) -> Dict[str, Any]:
    """For the restaurant panel: the separate price and which dishes inside are missing or sold out."""
    problems = []
    for part in fixed_parts(item):
        doc = components.get(str(part["item_id"]))
        if not doc:
            problems.append("A dish in this combo was deleted from the menu.")
        elif not part_orderable(doc):
            problems.append(f"{doc.get('name')} is sold out or switched off.")
    for group in choice_groups(item):
        if not any(part_orderable(components.get(str(o.get("item_id")))) for o in group.get("options") or []):
            problems.append(f"No option of '{group.get('name')}' can be ordered.")
    return {
        "separate_price_paise": separate_price_paise(item, components),
        "summary": summary(item, components),
        "problems": problems,
    }


async def prepare_combo_fields(db, cafe_id: str, data: Dict[str, Any], current: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    Checks a combo being saved from the panel and returns the fields to store. Raises ValueError with a message
    for the owner. Its food type follows its dishes: a combo with a chicken burger is non-veg whatever was picked.
    """
    merged = {**(current or {}), **data}
    if not merged.get("is_combo"):
        if data.get("is_combo") is False:
            data["combo_items"], data["combo_choices"] = [], []
        return data

    own_id = str((current or {}).get("_id") or "")
    fixed = [dict(c) for c in merged.get("combo_items") or []]
    groups = [dict(g) for g in merged.get("combo_choices") or []]
    count = sum(int(c.get("quantity") or 1) for c in fixed) + sum(int(g.get("quantity") or 1) for g in groups)
    if count < 2:
        raise ValueError("A combo needs at least two dishes: add dishes that always come with it, or a choice.")
    group_ids = [str(g.get("id")) for g in groups]
    if len(set(group_ids)) != len(group_ids):
        raise ValueError("Two choice groups have the same id. Remove one and add it again.")
    for group in groups:
        group["name"] = str(group.get("name") or "").strip()
        if not group["name"]:
            raise ValueError("Give every choice a name, e.g. 'Choose your drink'.")
        seen, options = set(), []
        for option in group.get("options") or []:
            if str(option.get("item_id")) not in seen:
                seen.add(str(option.get("item_id")))
                options.append(option)
        if not options:
            raise ValueError(f"Add at least one dish to '{group['name']}'.")
        group["options"] = options

    probe = {"is_combo": True, "combo_items": fixed, "combo_choices": groups}
    ids = component_ids(probe)
    if own_id and own_id in ids:
        raise ValueError("A combo cannot contain itself.")
    docs = await load_components(db, cafe_id, [probe])
    for item_id in ids:
        doc = docs.get(item_id)
        if not doc:
            raise ValueError("A dish in this combo is not on your menu any more. Remove it and save again.")
        if is_combo(doc):
            raise ValueError(f"'{doc.get('name')}' is itself a combo; a combo can only contain dishes.")

    # Food type: the strictest of the combo's own mark, its fixed dishes, and any choice made only of such dishes.
    kinds = [_food_type({"dietary_tags": merged.get("dietary_tags") or []})]
    kinds += [_food_type(docs[str(c["item_id"])]) for c in fixed]
    for group in groups:
        kinds.append(min((_food_type(docs[str(o["item_id"])]) for o in group["options"]), key=ORDER.get))
    strictest = max(kinds, key=ORDER.get)
    tags = [t for t in merged.get("dietary_tags") or [] if str(t).lower() not in ("veg", "egg", "non-veg", "non_veg", "nonveg")]
    if strictest == "non-veg":
        tags = ["non-veg"] + [t for t in tags if t not in ("vegan", "jain")]
    elif strictest == "egg":
        tags = ["egg"] + [t for t in tags if t not in ("vegan", "jain")]
    else:
        tags = ["veg"] + tags

    data.update({"combo_items": fixed, "combo_choices": groups, "dietary_tags": tags})
    return data


def combo_part_label(part: Dict[str, Any]) -> str:
    """"2 x Veg Burger" or "Coke": one dish inside a combo, per combo."""
    qty = int(part.get("quantity") or 1)
    name = str(part.get("name") or "Dish")
    return f"{qty} x {name}" if qty > 1 else name
