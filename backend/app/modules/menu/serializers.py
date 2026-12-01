from typing import Any, Dict
from app.modules.menu.models import AllergenInfo
from app.modules.menu.stock import is_low, is_sold_out, stock_left, today_ist


def normalize_item(doc: Dict[str, Any]) -> Dict[str, Any]:
    """
    Brings any stored menu item up to the full MenuItemBase shape. Items seeded by older versions
    (or by other tools) lack dietary_tags/allergens/add_ons, which the UI dereferences directly.
    """
    item = dict(doc)
    item["id"] = str(item.pop("_id", item.get("id", "")))
    if item.get("category_id"):
        item["category_id"] = str(item["category_id"])

    tags = [str(t) for t in (item.get("dietary_tags") or [])]
    legacy = item.get("dietary")
    if legacy and legacy not in tags:
        tags.append(str(legacy))
    item["dietary_tags"] = tags

    if not isinstance(item.get("allergens"), dict):
        item["allergens"] = AllergenInfo().model_dump()
    item["add_ons"] = item.get("add_ons") or []
    item["variants"] = item.get("variants") or []
    item["is_combo"] = bool(item.get("is_combo"))
    item["combo_items"] = item.get("combo_items") or [] if item["is_combo"] else []
    item["combo_choices"] = item.get("combo_choices") or [] if item["is_combo"] else []
    item.setdefault("preparation_time", None)
    item.setdefault("description", "")
    item.setdefault("is_available", True)
    item.setdefault("is_promoted", False)
    item.setdefault("spice_level", None)
    item["is_chefs_special"] = bool(item.get("is_chefs_special"))
    item["is_new"] = bool(item.get("is_new"))
    raw_cal = item.get("calories")
    item["calories"] = int(raw_cal) if isinstance(raw_cal, (int, float)) and not isinstance(raw_cal, bool) and raw_cal >= 0 else None
    item.setdefault("status", "published")
    item["special_note"] = item.get("special_note") or ""
    item["special_today"] = is_special_today(item)
    return item


def is_special_today(item: Dict[str, Any]) -> bool:
    """Marked as today's special for the current IST day (yesterday's mark has lapsed on its own)."""
    return bool(item.get("special_on")) and item.get("special_on") == today_ist()


NON_VEG_TAGS = {"non-veg", "non_veg", "nonveg", "non veg"}


def food_type(item: Dict[str, Any]) -> str:
    """"veg", "egg" or "non-veg", the same rule as the restaurant panel: a dish is veg unless tagged otherwise."""
    tags = {str(t).strip().lower() for t in item.get("dietary_tags") or []}
    if tags & NON_VEG_TAGS:
        return "non-veg"
    if "egg" in tags:
        return "egg"
    return "veg"


def is_veg(item: Dict[str, Any]) -> bool:
    return food_type(item) == "veg"


def normalize_public_item(doc: Dict[str, Any]) -> Dict[str, Any]:
    item = normalize_item(doc)
    item["price"] = round(item.get("price_paise", 0) / 100, 2)
    item["foodType"] = food_type(item)
    item["isVeg"] = item["foodType"] == "veg"
    item["isPopular"] = bool(item.get("is_promoted"))
    item["spiceLevel"] = item.get("spice_level") or None
    item["isChefsSpecial"] = bool(item.get("is_chefs_special"))
    item["isNew"] = bool(item.get("is_new"))
    item["calories"] = item.get("calories")
    item["isSpecialToday"] = item["special_today"]
    item["specialNote"] = item["special_note"] if item["special_today"] else ""
    item.pop("special_on", None)
    # Ran out: shown to guests exactly like a dish switched off. Low: "Only 2 left".
    if is_sold_out(item):
        item["is_available"] = False
    item["stock_left"] = stock_left(item) if is_low(item) else None
    for private in ("track_stock", "stock", "stock_low_at", "stock_daily", "stock_reset_day", "short_code", "pos_favourite"):
        item.pop(private, None)
    return item


def normalize_doc_id(doc: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(doc)
    out["id"] = str(out.pop("_id", out.get("id", "")))
    return out
