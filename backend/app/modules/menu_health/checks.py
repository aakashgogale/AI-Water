"""
Rule-based menu checks: fast, free and deterministic, so the health screen always has something to show
without the AI. Each issue says what is wrong, why it matters, and (when possible) the exact fix.
"""

import re
from collections import defaultdict
from typing import Any, Dict, List, Optional

from app.modules.menu.serializers import food_type

MIN_DESCRIPTION_CHARS = 15

# Whole words in a dish name/description that mean meat, fish or seafood.
NON_VEG_WORDS = {
    "chicken", "mutton", "lamb", "goat", "beef", "pork", "bacon", "ham", "salami", "pepperoni", "sausage",
    "sausages", "fish", "prawn", "prawns", "shrimp", "shrimps", "crab", "lobster", "squid", "calamari", "tuna",
    "salmon", "seafood", "meat", "keema", "kheema", "murg", "murgh", "gosht", "tangdi", "meatball", "meatballs",
    "anchovy", "anchovies", "turkey", "duck", "quail", "pomfret", "surmai", "rawas", "bangda", "basa",
}
EGG_WORDS = {"egg", "eggs", "omelette", "omelet", "anda", "mayo-egg"}
# "Eggless cake" and "egg-free" are veg; strip these phrases before looking for egg words.
EGG_FREE = re.compile(r"\begg[\s-]?(less|free)\b|\b(without|no)\s+eggs?\b", re.I)
# Strong signs a dish is vegetarian (used only when a dish is tagged non-veg).
VEG_WORDS = {
    "paneer", "veg", "vegetable", "vegetables", "aloo", "dal", "daal", "chole", "rajma", "mushroom", "gobi",
    "palak", "corn", "soya", "tofu", "margherita", "cheese", "coffee", "tea", "latte", "cappuccino", "espresso",
    "mocha", "shake", "milkshake", "juice", "lassi", "mojito", "lemonade", "smoothie", "brownie", "cake",
    "pastry", "ice", "cream", "kulfi", "gulab", "jamun", "fries", "salad",
}

# Common menu misspellings -> correct word (matched as whole words, case kept).
SPELLING = {
    "expresso": "espresso", "expreso": "espresso", "espreso": "espresso",
    "cappucino": "cappuccino", "capuccino": "cappuccino", "cappucinno": "cappuccino", "capucino": "cappuccino",
    "machiato": "macchiato", "macchato": "macchiato", "frappuchino": "frappuccino",
    "panner": "paneer", "paner": "paneer", "chiken": "chicken", "chikken": "chicken", "chicekn": "chicken",
    "sandwitch": "sandwich", "sandwhich": "sandwich", "sanwich": "sandwich",
    "choclate": "chocolate", "chocolatte": "chocolate", "chocalate": "chocolate", "chocolet": "chocolate",
    "vanila": "vanilla", "strawbery": "strawberry", "stawberry": "strawberry", "mojitto": "mojito",
    "manchurain": "manchurian", "manchuriyan": "manchurian", "noodels": "noodles", "nodles": "noodles",
    "piza": "pizza", "pizzza": "pizza", "burgur": "burger", "frys": "fries", "masla": "masala",
    "mayonaise": "mayonnaise", "mayonnaisse": "mayonnaise", "chesse": "cheese", "capcicum": "capsicum",
    "tomatoe": "tomato", "potatoe": "potato", "brocolli": "broccoli", "brocoli": "broccoli",
    "spagetti": "spaghetti", "spagheti": "spaghetti", "mozarella": "mozzarella", "mozzarela": "mozzarella",
    "mozerella": "mozzarella", "jalepeno": "jalapeno", "hazlenut": "hazelnut", "hazelnutt": "hazelnut",
    "carmel": "caramel", "caramal": "caramel", "cinamon": "cinnamon", "cinnammon": "cinnamon",
    "desert": "dessert", "deserts": "desserts", "icecream": "ice cream", "milkshak": "milkshake",
    "brownine": "brownie", "browny": "brownie", "lemonad": "lemonade", "biscut": "biscuit", "bisucit": "biscuit",
    "americcano": "americano", "amricano": "americano", "croissent": "croissant", "crossiant": "croissant",
}

SMALL_WORDS = {"a", "an", "and", "of", "with", "in", "on", "the", "or", "to", "n", "&"}


def _words(text: str) -> List[str]:
    return re.findall(r"[a-z]+", (text or "").lower())


def suggested_diet(item: Dict[str, Any]) -> Optional[Dict[str, str]]:
    """What the dish's own words say about veg/egg/non-veg, if that disagrees with how it is tagged."""
    text = f"{item.get('name') or ''} {item.get('description') or ''}"
    words = set(_words(text))
    egg_words = set(_words(EGG_FREE.sub(" ", text))) & EGG_WORDS
    current = food_type(item)
    meat = sorted(words & NON_VEG_WORDS)
    if re.search(r"\bnon[\s-]?veg\b", text, re.I):  # "Non-Veg Platter" says so itself
        meat = meat or ["non-veg"]
    if meat and current != "non-veg":
        return {"value": "non-veg", "because": f"the dish mentions “{meat[0]}”"}
    if not meat and egg_words and current == "veg":
        return {"value": "egg", "because": f"the dish mentions “{sorted(egg_words)[0]}”"}
    if current == "non-veg" and not meat and not egg_words:
        veg = sorted(words & VEG_WORDS)
        because = f"it looks like a vegetarian dish (“{veg[0]}”)" if veg else "nothing in its name mentions meat, fish or egg"
        return {"value": "veg", "because": because, "weak": "" if veg else "1"}
    return None


def _fix_word(word: str, fixed: str) -> str:
    if word.isupper():
        return fixed.upper()
    if word[:1].isupper():
        return fixed[:1].upper() + fixed[1:]
    return fixed


def spelling_fix(name: str) -> Optional[str]:
    """The name with common misspellings corrected, or None when nothing changes."""
    def swap(match: "re.Match[str]") -> str:
        word = match.group(0)
        fixed = SPELLING.get(word.lower())
        return _fix_word(word, fixed) if fixed else word

    fixed = re.sub(r"[A-Za-z]+", swap, name)
    return fixed if fixed != name else None


def title_case(name: str) -> str:
    parts = name.split(" ")
    out = []
    for i, part in enumerate(parts):
        low = part.lower()
        out.append(low if i and low in SMALL_WORDS else low[:1].upper() + low[1:])
    return " ".join(out)


def format_fix(name: str) -> Optional[Dict[str, str]]:
    """Stray spaces, all-lowercase or SHOUTING names: the tidy version and why."""
    tidy = re.sub(r"\s+", " ", name).strip()
    letters = re.sub(r"[^A-Za-z]", "", tidy)
    reason = "has extra spaces" if tidy != name else ""
    if letters and letters.islower():
        tidy, reason = title_case(tidy), "is all lowercase"
    elif len(letters) > 4 and letters.isupper():
        tidy, reason = title_case(tidy), "is in capital letters"
    return {"value": tidy, "because": reason} if reason and tidy != name else None


def has_price(item: Dict[str, Any]) -> bool:
    return int(item.get("price_paise") or 0) > 0 or any(int(v.get("price_paise") or 0) > 0 for v in item.get("variants") or [])


def run_checks(items: List[Dict[str, Any]], categories: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Every rule-based issue for these (normalized) menu items."""
    section_names = {(c.get("name") or "").strip().lower(): c.get("name") for c in categories if c.get("name")}
    by_name = defaultdict(list)
    for item in items:
        by_name[((item.get("category") or "").strip().lower(), re.sub(r"\s+", " ", (item.get("name") or "").strip().lower()))].append(item)

    issues: List[Dict[str, Any]] = []

    def add(item, kind, severity, title, detail, fix=None, suggestion=None):
        issues.append({
            "item_id": item["id"], "type": kind, "severity": severity, "title": title, "detail": detail,
            "fix": fix, "suggestion": suggestion, "source": "rules",
        })

    for item in items:
        name = item.get("name") or ""

        diet = suggested_diet(item)
        if diet:
            label = {"veg": "Veg", "egg": "Egg", "non-veg": "Non-veg"}[diet["value"]]
            current = {"veg": "Veg", "egg": "Egg", "non-veg": "Non-veg"}[food_type(item)]
            add(
                item, "diet", "low" if diet.get("weak") else "high",
                f"Marked {current}, probably {label}",
                f"It shows under the {current} filter, but {diet['because']}. Guests filtering by Veg rely on this.",
                fix="diet", suggestion={"value": diet["value"], "label": f"Mark as {label}"},
            )

        category = (item.get("category") or "").strip()
        if section_names and category.lower() not in section_names:
            add(
                item, "section", "high",
                "Section is not on the menu" if category else "No section",
                f"“{category}” is not one of your menu sections, so guests browsing by section never see this dish."
                if category else "Guests browsing by section never see this dish.",
                fix="section", suggestion=None,
            )

        spelled = spelling_fix(name)
        if spelled:
            add(item, "spelling", "medium", "Possible spelling mistake", f"Did you mean “{spelled}”?",
                fix="rename", suggestion={"value": spelled, "label": f"Rename to “{spelled}”"})
        else:
            tidy = format_fix(name)
            if tidy:
                add(item, "spelling", "low", "Name formatting", f"The name {tidy['because']}.",
                    fix="rename", suggestion={"value": tidy["value"], "label": f"Rename to “{tidy['value']}”"})

        if not (item.get("image_url") or "").strip():
            add(item, "photo", "medium", "No photo", "Dishes with a photo get ordered noticeably more often.", fix="ai_photo")

        description = (item.get("description") or "").strip()
        if len(description) < MIN_DESCRIPTION_CHARS:
            add(
                item, "description", "low",
                "No description" if not description else "Description is very short",
                "A line about taste and ingredients helps guests choose and helps the AI Waiter recommend it.",
                fix="ai_description",
            )

        if not has_price(item):
            add(item, "price", "high", "Price is ₹0", "Guests can order this dish for free. Set a price or a portion price.", fix="edit")

    for (_, _), dupes in by_name.items():
        if len(dupes) > 1:
            for item in dupes[1:]:
                add(item, "duplicate", "medium", "Listed twice",
                    f"Another dish with the same name is in the same section. Guests see it twice.", fix="edit")

    return issues
