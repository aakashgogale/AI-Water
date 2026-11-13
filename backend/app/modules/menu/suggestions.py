"""
"Complete your meal" suggestions for the diner's cart, learnt from what guests at this restaurant really order.

Each dish not in the cart is scored on four signals:
  - ordered together: of the orders that had a cart dish, how many also had this one (this restaurant's orders);
  - this guest ordered it before (dish ids from the orders saved on their phone);
  - it fills a gap in the meal: a drink when the cart has none, something sweet when there is no dessert;
  - how popular it is here, plus the restaurant's own "popular" flag.
"""
import re
import time
from collections import Counter, defaultdict
from typing import Any, Dict, List, Set, Tuple
from app.modules.cafes.hours import unorderable_sections
from app.modules.menu.stock import is_sold_out
from app.modules.menu.repository import MenuRepository
from app.modules.menu.serializers import food_type, normalize_public_item

ORDERS_LOOKED_AT = 1000  # the most recent orders are enough to see what goes together
STATS_CACHE_S = 300
MIN_TIMES_TOGETHER = 2  # one order is a coincidence, two is a pattern

DRINK_SECTION_WORDS = ("drink", "beverage", "brew", "juice", "shake", "lassi", "coffee", "tea", "chai", "mocktail", "cooler",
                       "smoothie", "soda", "espresso", "blended", "frappe", "cold coffee", "hot chocolate")
DRINK_NAME_WORDS = ("drink", "juice", "lassi", "shake", "coffee", "chai", "soda", "mocktail", "smoothie", "cooler", "water", "lemonade",
                    "buttermilk", "tea", "espresso", "expresso", "americano", "cappuccino", "latte", "macchiato", "mocha", "matcha",
                    "frappe", "cold brew", "hot chocolate", "mojito", "cola", "coke", "pepsi", "sprite", "jaljeera", "shikanji", "nimbu pani")
SWEET_WORDS = ("dessert", "sweet", "ice cream", "kulfi", "cake", "brownie", "pastry", "gulab jamun", "rasmalai", "halwa", "mithai", "falooda")
# "Sweet" alone says little in a dish name (Sweet Corn, Sweet Lassi); it only counts as a section name.
SWEET_NAME_WORDS = tuple(w for w in SWEET_WORDS if w != "sweet")

# Shown under the dish name only for what guests actually did; drink/dessert/food gaps are a guess from the
# menu's wording, so they rank dishes but make no claim on screen.
REASONS = {
    "together": "Often ordered together",
    "before": "You ordered this before",
}

_stats_cache: Dict[str, Tuple[float, Counter, Dict[str, Counter]]] = {}


def _has_word(text: str, words) -> bool:
    # Whole words only (plural allowed), so "steak" is not tea and "cakes" is still cake.
    return any(re.search(f"(?<![a-z]){re.escape(w)}s?(?![a-z])", text) for w in words)


def _kind(item: Dict[str, Any]) -> str:
    section = (item.get("category") or "").lower()
    name = (item.get("name") or "").lower()
    # The restaurant's section says it best; in a dish name, a drink word wins ("Sweet Lassi" is a drink).
    if _has_word(section, SWEET_WORDS):
        return "sweet"
    # "milk" names a drink only at the end ("Butter Milk", "Badam Milk"), not in "Milk Cake".
    if _has_word(section, DRINK_SECTION_WORDS) or _has_word(name, DRINK_NAME_WORDS) or name.split()[-1:] == ["milk"]:
        return "drink"
    if _has_word(name, SWEET_NAME_WORDS):
        return "sweet"
    return "food"


async def _order_stats(db, cafe_id: str) -> Tuple[Counter, Dict[str, Counter]]:
    """(orders per dish, orders per pair of dishes) over the restaurant's recent orders, cached briefly."""
    cached = _stats_cache.get(cafe_id)
    if cached and time.monotonic() - cached[0] < STATS_CACHE_S:
        return cached[1], cached[2]
    orders = await (
        db.orders.find({"cafe_id": cafe_id, "order_status": {"$nin": ["cancelled", "expired"]}}, {"items.item_id": 1})
        .sort("created_at", -1)
        .limit(ORDERS_LOOKED_AT)
        .to_list(length=ORDERS_LOOKED_AT)
    )
    counts: Counter = Counter()
    pairs: Dict[str, Counter] = defaultdict(Counter)
    for order in orders:
        ids = {str(i["item_id"]) for i in order.get("items", []) if i.get("item_id")}
        counts.update(ids)
        for a in ids:
            pairs[a].update(ids - {a})
    _stats_cache[cafe_id] = (time.monotonic(), counts, pairs)
    return counts, pairs


async def suggest_for_cart(
    db,
    cafe_id: str,
    cart_ids: List[str],
    history_ids: List[str],
    veg_only: bool = False,
    limit: int = 8,
) -> List[Dict[str, Any]]:
    hidden = await unorderable_sections(db, cafe_id)
    menu = {
        str(i["_id"]): i
        for i in await MenuRepository(db).get_published_menu(cafe_id)
        if i.get("is_available", True) and not is_sold_out(i) and (i.get("category") or "").strip().lower() not in hidden
    }
    in_cart: Set[str] = {c for c in cart_ids if c in menu}
    ordered_before: Set[str] = set(history_ids)
    counts, pairs = await _order_stats(db, cafe_id)
    most_ordered = max(counts.values(), default=0) or 1
    cart_kinds = {_kind(menu[c]) for c in in_cart}

    scored = []
    for item_id, item in menu.items():
        if item_id in in_cart or (veg_only and food_type(item) != "veg"):
            continue
        together = max(
            (pairs[c][item_id] / counts[c] for c in in_cart if counts.get(c) and pairs[c][item_id] >= MIN_TIMES_TOGETHER),
            default=0.0,
        )
        before = item_id in ordered_before
        kind = _kind(item)
        # A part the meal is missing (a drink, something sweet, or food when the cart is only drinks); another
        # drink or dessert still goes with a meal, just less strongly.
        fills_gap = bool(in_cart) and kind not in cart_kinds and (kind != "food" or cart_kinds <= {"drink", "sweet"})
        goes_with = bool(in_cart) and kind in ("drink", "sweet") and "food" in cart_kinds
        popularity = counts.get(item_id, 0) / most_ordered
        score = (3 * together + (1.5 if before else 0) + (0.8 if fills_gap else 0.25 if goes_with else 0)
                 + 0.4 * popularity + (0.2 if item.get("is_promoted") else 0))
        if score <= 0:
            continue
        reason = (
            "together" if together >= 0.15
            else "before" if before
            else kind if fills_gap or goes_with
            else "popular"
        )
        scored.append((score, bool(item.get("image_url")), -item.get("price_paise", 0), reason, item))

    # Equal scores: dishes with a photo first (they show better on the card), then the cheaper add-on.
    scored.sort(key=lambda s: (s[0], s[1], s[2]), reverse=True)
    # Some variety: no more than three from one section, and no more than half the row of one kind (drinks...).
    picked, per_section, per_kind = [], Counter(), Counter()
    for _, _, _, reason, item in scored:
        section, kind = (item.get("category") or "").lower(), _kind(item)
        if per_section[section] >= 3 or per_kind[kind] >= max(2, limit // 2):
            continue
        per_section[section] += 1
        per_kind[kind] += 1
        picked.append({**normalize_public_item(item), "reason": REASONS.get(reason)})
        if len(picked) >= limit:
            break
    return picked
