"""
One pricing rule for every cart line and every order line: the dish (or its chosen size) plus its add-ons,
plus, for a combo, the extra price of the options picked; always read from the cafe's own menu. Nothing the
browser or the AI says about money is trusted.
"""
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Sequence

from app.modules.menu.combos import is_combo, resolve_combo
from app.modules.menu.stock import is_sold_out


@dataclass
class PricedLine:
    name: str  # "Paneer Tikka (Half)" when a size was chosen
    unit_price_paise: int
    variant_id: Optional[str] = None
    variant_name: Optional[str] = None
    add_ons: List[Dict[str, Any]] = field(default_factory=list)  # [{id, name, price_paise}]
    combo_picks: List[Dict[str, str]] = field(default_factory=list)  # [{group_id, item_id}]
    combo_parts: List[Dict[str, Any]] = field(default_factory=list)  # [{item_id, name, quantity, group_name...}]


def orderable_problem(item: Optional[Dict[str, Any]], hidden_categories: Sequence[str] = ()) -> Optional[str]:
    """Why a dish cannot be ordered right now, or None when it can."""
    if not item or item.get("status", "published") != "published":
        return "That dish is no longer on the menu."
    section = (item.get("category") or "").strip().lower()
    if section in hidden_categories:
        reasons = getattr(hidden_categories, "reasons", {})
        if section in reasons and "only" in reasons[section]:
            return f"'{item['name']}' {reasons[section]}"
        return f"'{item['name']}' is not being served right now."
    if not item.get("is_available", True) or is_sold_out(item):
        return f"'{item['name']}' is currently sold out."
    return None


def price_line(
    item: Dict[str, Any],
    variant_id: Optional[str] = None,
    add_on_ids: Sequence[str] = (),
    combo_picks: Optional[Sequence[Any]] = None,
    components: Optional[Dict[str, Dict[str, Any]]] = None,
) -> PricedLine:
    """
    Prices one line from the menu document. Raises ValueError for a size, add-on or combo choice the dish does
    not offer. A combo needs `components` (menu.combos.load_components) to know the dishes inside it.
    """
    name = item["name"]
    unit = int(item["price_paise"])
    variant_name = None
    variants = item.get("variants") or []
    if variant_id:
        variant = next((v for v in variants if str(v.get("id")) == str(variant_id)), None)
        if not variant:
            raise ValueError(f"The size you picked for '{name}' is no longer offered.")
        unit = int(variant["price_paise"])
        variant_name = variant["name"]
        name = f"{name} ({variant_name})"

    offered = {str(a["id"]): a for a in item.get("add_ons") or []}
    add_ons = []
    for add_on_id in dict.fromkeys(str(a) for a in add_on_ids):  # each add-on once, in the order given
        add_on = offered.get(add_on_id)
        if not add_on:
            raise ValueError(f"'{item['name']}' does not offer that add-on.")
        add_ons.append({"id": add_on_id, "name": add_on["name"], "price_paise": int(add_on["price_paise"])})
        unit += int(add_on["price_paise"])

    parts: List[Dict[str, Any]] = []
    picks: List[Dict[str, str]] = []
    if is_combo(item):
        parts, picks, extra = resolve_combo(item, components or {}, combo_picks)
        unit += extra

    return PricedLine(
        name=name, unit_price_paise=unit, variant_id=variant_id or None, variant_name=variant_name, add_ons=add_ons,
        combo_picks=picks, combo_parts=parts,
    )
