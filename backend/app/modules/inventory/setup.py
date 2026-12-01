"""
Inventory levels and the setup wizard (M5c, PR 1).

Levels (the owner picks; switching never loses data):
    simple    portions per dish (the Stock page), as before
    smart     Smart Simple: only the key ingredients the owner picks (paneer, chicken, butter ...) are tracked,
              with the same ledger, recipes and automatic deduction as Full
    advanced  Full: every raw material, multi-stage recipes, vendors, purchase orders

Key-ingredient suggestions are explainable: an ingredient this restaurant already uses ranks by what it cost in the
last 30 days; otherwise a built-in list of common costly ingredients is matched against the menu (dish names,
descriptions, sections) and ranked by "dishes that use it × typical price".
"""
import re
from datetime import timedelta
from typing import Any, Dict, List, Tuple

from app.timeutil import utcnow

LEVELS = ("simple", "smart", "advanced")
TRACKING = ("smart", "advanced")  # levels that track ingredients through the ledger

# name, base unit, category, typical price in paise per kg / L / piece, words that point to it on a menu
CATALOG: List[Tuple[str, str, str, int, Tuple[str, ...]]] = [
    ("Mutton", "g", "Meat", 75000, ("mutton", "lamb", "gosht", "keema", "rogan josh", "nihari")),
    ("Prawns", "g", "Seafood", 65000, ("prawn", "shrimp", "jhinga")),
    ("Chicken", "g", "Meat", 25000, ("chicken", "murgh", "tikka", "tandoori", "biryani", "kebab", "wings", "lollipop", "65")),
    ("Fish", "g", "Seafood", 40000, ("fish", "machli", "pomfret", "surmai", "basa")),
    ("Paneer", "g", "Dairy", 40000, ("paneer", "cottage cheese")),
    ("Cashew", "g", "Dry fruits", 90000, ("cashew", "kaju", "korma", "shahi", "malai kofta", "navratan")),
    ("Butter", "g", "Dairy", 55000, ("butter", "makhani", "makhan", "pav bhaji", "dal makhani")),
    ("Ghee", "g", "Dairy", 65000, ("ghee", "desi ghee", "halwa", "laddoo")),
    ("Cheese", "g", "Dairy", 50000, ("cheese", "pizza", "mozzarella", "cheesy", "burger")),
    ("Fresh cream", "ml", "Dairy", 30000, ("cream", "malai", "makhani", "creamy", "alfredo")),
    ("Basmati rice", "g", "Grains", 12000, ("biryani", "pulao", "rice", "fried rice", "jeera rice", "chawal")),
    ("Cooking oil", "ml", "Oils", 16000, ("fried", "fry", "pakora", "pakoda", "samosa", "fries", "manchurian", "chilli", "bhatura")),
    ("Milk", "ml", "Dairy", 6000, ("milk", "chai", "tea", "coffee", "shake", "lassi", "kheer", "latte", "cappuccino")),
    ("Coffee", "g", "Beverages", 120000, ("coffee", "espresso", "latte", "cappuccino", "americano", "mocha", "cold brew")),
    ("Ice cream", "ml", "Desserts", 30000, ("ice cream", "sundae", "shake", "falooda", "brownie")),
    ("Chocolate", "g", "Desserts", 60000, ("chocolate", "choco", "brownie", "mocha", "oreo")),
    ("Eggs", "pcs", "Poultry", 700, ("egg", "anda", "omelette", "bhurji")),
    ("Mushroom", "g", "Vegetables", 20000, ("mushroom", "khumb")),
    ("Maida", "g", "Grains", 4000, ("naan", "kulcha", "pizza", "momo", "bhatura", "paratha", "roti")),
    ("Curd", "g", "Dairy", 8000, ("curd", "dahi", "raita", "lassi", "marinated", "tikka")),
    ("Soya chaap", "g", "Vegetables", 25000, ("chaap", "soya")),
    ("Noodles", "g", "Grains", 15000, ("noodle", "chowmein", "hakka", "maggi", "ramen")),
    ("Tomato", "g", "Vegetables", 4000, ("tomato", "makhani", "curry", "gravy", "masala")),
    ("Onion", "g", "Vegetables", 3500, ("onion", "pyaaz", "do pyaza", "masala", "curry")),
    ("Potato", "g", "Vegetables", 3000, ("aloo", "potato", "fries", "samosa", "dum aloo")),
]
TOP = 20


def _words(text: str) -> str:
    return " " + re.sub(r"[^a-z0-9 ]+", " ", (text or "").lower()) + " "


def match_menu(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Catalogue ingredients the menu points to, with the dishes that use them, most costly first."""
    out = []
    for name, base, category, price, words in CATALOG:
        dishes = []
        for it in items:
            text = _words(f"{it.get('name', '')} {it.get('description', '')} {it.get('category', '')}")
            if any(f" {w} " in text or (len(w) > 4 and w in text) for w in words):
                dishes.append(it.get("name"))
        if dishes:
            out.append({"name": name, "base": base, "category": category, "typical_paise": price, "dishes": dishes[:8],
                        "dish_count": len(dishes), "score": len(dishes) * price,
                        "reason": f"In {len(dishes)} dish{'es' if len(dishes) > 1 else ''}, about ₹{price // 100}/{'piece' if base == 'pcs' else ('L' if base == 'ml' else 'kg')}"})
    return sorted(out, key=lambda r: -r["score"])


async def suggestions(db, cafe_id: str) -> List[Dict[str, Any]]:
    """Up to 20 key ingredients to track: by real cost used when there is history, then from the menu."""
    since = utcnow() - timedelta(days=30)
    used: Dict[str, int] = {}
    async for m in db.stock_movements.find({"cafe_id": cafe_id, "kind": "sale", "at": {"$gte": since}}, {"ingredient_id": 1, "qty_milli": 1, "cost_mp": 1}):
        used[m["ingredient_id"]] = used.get(m["ingredient_id"], 0) + (-int(m["qty_milli"]) * int(m.get("cost_mp") or 0)) // 1_000_000
    existing = {i["name_lower"]: i async for i in db.ingredients.find({"cafe_id": cafe_id, "archived": {"$ne": True}})}
    by_id = {str(i["_id"]): i for i in existing.values()}
    out: List[Dict[str, Any]] = []
    for ing_id, paise in sorted(used.items(), key=lambda kv: -kv[1]):
        ing = by_id.get(ing_id)
        if ing and paise > 0:
            out.append({"name": ing["name"], "base": ing.get("base") or "g", "category": ing.get("category") or "", "existing_id": ing_id,
                        "key": bool(ing.get("key")), "reason": f"₹{paise // 100} used in the last 30 days", "dishes": []})
    menu = await db.menu_items.find({"cafe_id": cafe_id, "status": {"$ne": "draft"}}, {"name": 1, "description": 1, "category": 1}).to_list(length=2000)
    for s in match_menu(menu):
        if any(o["name"].lower() == s["name"].lower() for o in out):
            continue
        ing = existing.get(s["name"].lower())
        out.append({"name": s["name"], "base": s["base"], "category": s["category"], "existing_id": str(ing["_id"]) if ing else None,
                    "key": bool(ing and ing.get("key")), "reason": s["reason"], "dishes": s["dishes"]})
    return out[:TOP]


async def status(db, cafe_id: str, level: str) -> Dict[str, Any]:
    """Where the owner is in the setup: each step done or not, so the wizard can resume."""
    q = {"cafe_id": cafe_id, "archived": {"$ne": True}}
    ingredients = await db.ingredients.count_documents(q)
    key = await db.ingredients.count_documents({**q, "key": True})
    dishes = await db.menu_items.count_documents({"cafe_id": cafe_id, "status": {"$ne": "draft"}})
    with_recipe = len({r["target"].split(":")[1] for r in await db.recipes.find({"cafe_id": cafe_id, "target": {"$regex": "^item:"}}, {"target": 1}).to_list(length=5000)})
    stocked = await db.ingredients.count_documents({**q, **({"key": True} if level == "smart" else {}), "on_hand_milli": {"$gt": 0}})
    tracked = key if level == "smart" else ingredients
    return {
        "level": level,
        "steps": [
            {"key": "level", "done": level in TRACKING, "label": "Choose how much to track"},
            {"key": "ingredients", "done": tracked > 0, "label": "Pick the key ingredients" if level == "smart" else "Add raw materials", "count": tracked},
            {"key": "recipes", "done": dishes > 0 and with_recipe > 0, "label": "Give dishes their recipes", "count": with_recipe, "of": dishes},
            {"key": "stock", "done": tracked > 0 and stocked > 0, "label": "Enter today's stock", "count": stocked, "of": tracked},
        ],
    }
