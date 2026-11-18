"""
AI-assisted dish metadata suggestions (spice level and typical calories per serving) for the
restaurant panel's dish editor. Uses the configured LLM when available and falls back to a
culinary heuristic so the button works reliably even when no AI key is configured.
Nothing is saved automatically — the owner reviews and adjusts before saving.
"""
import json
import re
import time
from typing import Any, Dict, Optional

from openai import AsyncOpenAI

from app.config import settings
from app.logging import logger
from app.modules.health.ai_usage import note_ai_call, usage_of

_TIMEOUT_SECONDS = 15
_VALID_SPICE = {"mild", "medium", "hot"}

_SYSTEM_PROMPT = """You help Indian cafe and restaurant owners fill in optional menu details for one dish.
Given name, category, food_type and description, return JSON only:
{"spice_level": "mild"|"medium"|"hot"|null, "calories": 320, "reason": "short 5-12 word note"}

Rules:
- spice_level MUST be null for sweet dishes, desserts, coffee, tea, shakes, juices, water, plain breads, or anything non-spicy.
- Use "mild" for gently seasoned dishes (dal makhani, butter paneer, white sauce pasta, classic burger, plain fries).
- Use "medium" for standard masala/tikka/biryani/tandoori/chilli-garlic dishes.
- Use "hot" ONLY for clearly fiery dishes (peri peri, schezwan, vindaloo, kolhapuri, extra spicy, chilli chicken/paneer, jalapeno, angara).
- calories: typical realistic Indian restaurant single-serving estimate as a rounded integer (nearest 10 kcal, between 10 and 2000), or null if completely unclear.
- Plain JSON only, no markdown fences."""

_NON_SPICY_RE = re.compile(
    r"\b(coffee|espresso|americano|latte|cappuccino|mocha|frappe|tea|chai|shake|milkshake|smoothie|"
    r"juice|mojito|cooler|lemonade|soda|cola|coke|pepsi|sprite|water|lassi|cold\s+coffee|ice\s*cream|"
    r"brownie|cake|pastry|waffle|pancake|muffin|cookie|donut|tiramisu|cheesecake|gulab\s*jamun|"
    r"rasmalai|halwa|kulfi|sundae|dessert|sweet|chocolate|nutella|biscoff|truffle|kheer|jalebi|milk)\b",
    re.I,
)
_HOT_RE = re.compile(
    r"\b(hot|fiery|extra\s+spicy|spicy|peri\s*peri|schezwan|szechuan|vindaloo|kolhapuri|angara|"
    r"chilli|chili|jalapeno|habanero|sriracha|arrabbiata|pepper\s+fry|mirch|mirchi|dragon|65|guntur)\b",
    re.I,
)
_MEDIUM_RE = re.compile(
    r"\b(masala|tikka|tandoori|biryani|kadhai|kadai|karahi|bhuna|achari|chaat|bhel|samosa|pav\s+bhaji|"
    r"manchurian|hakka|noodles|fried\s+rice|momos|roll|kebab|kabab|curry|keema|rogan\s+josh|shawarma|taco|mexican)\b",
    re.I,
)
_MILD_RE = re.compile(
    r"\b(butter|makhani|malai|korma|dal|khichdi|pulao|pasta|alfredo|margherita|pizza|burger|sandwich|"
    r"wrap|fries|wedges|nuggets|omelette|toast|poha|upma|idli|dosa|paratha|naan|roti|kulcha|salad|soup|garlic\s+bread|maggi)\b",
    re.I,
)

# Typical single-serving calorie estimates (kcal) for common Indian cafe & restaurant dishes.
_CALORIE_HINTS = (
    (re.compile(r"\b(water|mineral|black\s+coffee|espresso|americano|green\s+tea)\b", re.I), 10),
    (re.compile(r"\b(lemonade|shikanji|mojito|cooler|iced\s+tea|soda)\b", re.I), 110),
    (re.compile(r"\b(masala\s+chai|chai|tea|cappuccino|latte)\b", re.I), 130),
    (re.compile(r"\b(soup|salad|idli)\b", re.I), 180),
    (re.compile(r"\b(cold\s+coffee|mocha|hot\s+chocolate|lassi)\b", re.I), 240),
    (re.compile(r"\b(milkshake|shake|smoothie|frappe|boba)\b", re.I), 320),
    (re.compile(r"\b(omelette|poha|upma|toast|garlic\s+bread|samosa|momos|bruschetta)\b", re.I), 260),
    (re.compile(r"\b(fries|wedges|nachos|chaat|bhel|nuggets|rings|maggi|dosa|sandwich|wrap|roll|taco)\b", re.I), 340),
    (re.compile(r"\b(brownie|cake|pastry|waffle|pancake|muffin|cheesecake|tiramisu|ice\s*cream|gulab\s*jamun|kulfi|sundae)\b", re.I), 360),
    (re.compile(r"\b(burger|pasta|noodles|fried\s+rice|manchurian|chilli\s+paneer|chilli\s+chicken|tikka|kebab|paratha|dal)\b", re.I), 440),
    (re.compile(r"\b(paneer|butter\s+chicken|curry|masala|kadhai|makhani|korma|shawarma)\b", re.I), 480),
    (re.compile(r"\b(pizza|biryani|thali|combo|bowl)\b", re.I), 560),
)


def heuristic_suggest(name: str, category: str = "", description: str = "", food_type: str = "") -> Dict[str, Any]:
    blob = " ".join(p for p in (name, category, description) if p)
    spice: Optional[str] = None
    if not _NON_SPICY_RE.search(blob):
        if _HOT_RE.search(blob):
            spice = "hot"
        elif _MEDIUM_RE.search(blob):
            spice = "medium"
        elif _MILD_RE.search(blob):
            spice = "mild"

    calories: Optional[int] = None
    for pat, kcal in _CALORIE_HINTS:
        if pat.search(blob):
            calories = kcal
            break
    if calories is None and name.strip():
        calories = 320 if food_type.lower() == "veg" else 380

    parts = []
    if spice:
        parts.append(f"{spice} spice")
    if calories is not None:
        parts.append(f"~{calories} kcal")
    reason = "Estimated " + " · ".join(parts) + " from dish name; adjust for your recipe." if parts else "Review before saving."
    return {
        "spice_level": spice,
        "calories": calories,
        "reason": reason,
        "source": "estimate",
    }


def _parse_json_reply(raw: str) -> Optional[Dict[str, Any]]:
    text = (raw or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.I | re.S).strip()
    try:
        parsed = json.loads(text)
    except Exception:
        m = re.search(r"\{.*\}", text, re.S)
        if not m:
            return None
        try:
            parsed = json.loads(m.group(0))
        except Exception:
            return None
    return parsed if isinstance(parsed, dict) else None


async def suggest_dish_meta(
    db,
    cafe_id: str,
    name: str,
    category: str = "",
    description: str = "",
    food_type: str = "",
) -> Dict[str, Any]:
    """Asks the configured AI provider for spice_level & calories; falls back cleanly to heuristic_suggest."""
    providers = settings.ai_providers()
    if not providers:
        return heuristic_suggest(name, category, description, food_type)

    payload = {
        "name": name.strip()[:120],
        "category": category.strip()[:80],
        "food_type": food_type.strip()[:20],
        "description": description.strip()[:300],
    }
    messages = [
        {"role": "system", "content": _SYSTEM_PROMPT},
        {"role": "user", "content": json.dumps(payload, ensure_ascii=False)},
    ]

    for base_url, api_key, model in providers:
        started = time.monotonic()
        try:
            async with AsyncOpenAI(base_url=base_url, api_key=api_key, timeout=_TIMEOUT_SECONDS, max_retries=0) as client:
                resp = await client.chat.completions.create(
                    model=model,
                    messages=messages,
                    temperature=0.2,
                    max_tokens=160,
                )
            content = (resp.choices[0].message.content or "") if resp.choices else ""
            if db is not None:
                try:
                    await note_ai_call(
                        db,
                        feature="menu_meta_suggest",
                        model=model,
                        cafe_id=cafe_id,
                        ok=True,
                        latency_ms=int((time.monotonic() - started) * 1000),
                        **usage_of(resp),
                    )
                except Exception:
                    pass
            parsed = _parse_json_reply(content)
            if not parsed:
                continue
            raw_spice = parsed.get("spice_level")
            spice = str(raw_spice).strip().lower() if isinstance(raw_spice, str) else None
            if spice not in _VALID_SPICE:
                spice = None
            raw_cal = parsed.get("calories")
            calories = None
            if isinstance(raw_cal, (int, float)) and not isinstance(raw_cal, bool):
                rounded = int(round(raw_cal / 10.0) * 10)
                if 0 <= rounded <= 5000:
                    calories = rounded
            reason = str(parsed.get("reason") or "AI estimate — review before saving.").strip()[:120]
            return {
                "spice_level": spice,
                "calories": calories,
                "reason": reason,
                "source": "ai",
            }
        except Exception as exc:
            logger.debug(f"AI dish meta suggest failed on {model}: {exc}")
            continue

    return heuristic_suggest(name, category, description, food_type)

