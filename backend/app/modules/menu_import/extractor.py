"""
Reads a printed menu from photos with the configured vision-capable model (OpenAI-compatible API, the same
provider settings as the AI waiter) and turns the answer into clean draft items. The model's output is never
trusted as-is: every field is re-validated, clipped and normalised here, and anything doubtful is flagged for
the owner instead of guessed.
"""
import asyncio
import base64
import json
import re
from typing import Any, Dict, List, Optional, Tuple

from openai import APIConnectionError, APIStatusError, APITimeoutError, AsyncOpenAI
import time
from app.modules.health.ai_usage import note_ai_call, usage_of

from app.config import settings
from app.logging import logger
from app.modules.menu_import.models import MAX_IMPORT_ITEMS, MAX_PRICE_PAISE

MAX_CATEGORIES = 60
EXTRACTION_TIMEOUT_SECONDS = 90
# Providers often answer 429/503 during short demand spikes; wait and retry before giving up.
RETRY_DELAYS_SECONDS = (2, 5)


def _is_temporary(exc: Exception) -> bool:
    if isinstance(exc, (APIConnectionError, APITimeoutError)):
        return True
    return isinstance(exc, APIStatusError) and exc.status_code in (429, 500, 502, 503, 504)

SYSTEM_PROMPT = """You read restaurant menus from photos and return them as JSON. Rules:
- Work through every photo from the very top to the bottom, section by section. Include EVERY section (the
  first one at the top too) and EVERY dish in it. Never skip or merge sections.
- Copy dish and category names exactly as printed (fix only obvious OCR noise). Never invent dishes.
- Prices are Indian Rupees. Return plain numbers (no symbols): "Rs 120/-" -> 120.
- If a dish has several prices for portions or sizes (Half/Full, Small/Medium/Large, Regular/Large,
  Quarter/Half/Full, 6"/12"), put them in "sizes" and set "price" to the smallest one.
- If a price is unreadable or missing, set "price" to null. Do not guess.
- "diet": "veg", "non-veg" or "egg" only when the menu shows it (green/red mark, section title, words like
  chicken, mutton, fish, prawn, egg, paneer, veg). Drinks are "veg": coffee, tea, shakes, smoothies, juices,
  mocktails, soft drinks, soda and water (milk counts as veg in India). Cakes, brownies and other bakes are null
  unless the menu says eggless or with egg. Otherwise null.
- "description": the line printed under the dish, copied as is, with "description_by_ai": false. If the menu prints
  none, write one short appetising line (6 to 14 words) describing what the dish is, based only on its name and
  section, with "description_by_ai": true. No prices, no claims like "best" or "award-winning", no invented
  ingredients beyond what the dish name clearly implies.
- Dishes without a visible section go in category "Menu".
- Ignore addresses, phone numbers, taxes, terms and decorative text.
Return only this JSON object:
{"categories":[{"name":"...","items":[{"name":"...","description":"...","description_by_ai":false,"price":120,"diet":"veg","sizes":[{"name":"Half","price":120}]}]}],"dish_count":8,"notes":"anything unreadable or uncertain, else empty"}
"dish_count" is the total number of dishes you can see across all photos; it must equal the dishes you listed."""


class MenuExtractionError(Exception):
    """The photos could not be read into a menu (provider down, not a menu, unreadable answer)."""


def _clean_text(value: Any, max_len: int) -> str:
    text = re.sub(r"\s+", " ", str(value or "")).strip()
    return text[:max_len].strip()


def _to_paise(value: Any) -> Optional[int]:
    """Rupees (number or "Rs 120/-" style text) to paise; None when missing, zero, negative or absurd."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, str):
        match = re.search(r"\d+(?:[.,]\d{1,2})?", value.replace(",", ""))
        if not match:
            return None
        value = match.group(0)
    try:
        paise = round(float(value) * 100)
    except (TypeError, ValueError):
        return None
    if paise <= 0 or paise > MAX_PRICE_PAISE:
        return None
    return paise


def _diet(value: Any) -> Optional[str]:
    text = str(value or "").strip().lower().replace("_", "-").replace(" ", "-")
    if text in {"veg", "vegetarian", "pure-veg"}:
        return "veg"
    if text in {"non-veg", "nonveg", "non-vegetarian"}:
        return "non-veg"
    if text in {"egg", "eggetarian", "contains-egg"}:
        return "egg"
    return None


def _parse_json(raw: str) -> Dict[str, Any]:
    text = (raw or "").strip()
    fenced = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if fenced:
        text = fenced.group(1).strip()
    if not text.startswith("{"):
        start, end = text.find("{"), text.rfind("}")
        if start == -1 or end <= start:
            raise MenuExtractionError("The menu reader returned no usable data. Try a clearer photo.")
        text = text[start : end + 1]
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise MenuExtractionError("The menu reader returned no usable data. Try a clearer photo.") from exc
    if not isinstance(data, dict):
        raise MenuExtractionError("The menu reader returned no usable data. Try a clearer photo.")
    return data


def _claimed_count(data: Dict[str, Any]) -> int:
    try:
        return max(0, int(data.get("dish_count") or 0))
    except (TypeError, ValueError):
        return 0


def normalize_extraction(data: Dict[str, Any]) -> Tuple[List[Dict[str, Any]], str]:
    """Model JSON -> validated draft items (dicts matching ImportItem) and the model's notes."""
    items: List[Dict[str, Any]] = []
    categories = data.get("categories") if isinstance(data.get("categories"), list) else []
    for category in categories[:MAX_CATEGORIES]:
        if not isinstance(category, dict):
            continue
        category_name = _clean_text(category.get("name"), 80) or "Menu"
        for raw in category.get("items") or []:
            if not isinstance(raw, dict) or len(items) >= MAX_IMPORT_ITEMS:
                continue
            name = _clean_text(raw.get("name"), 120)
            if not name:
                continue
            variants = []
            seen_sizes = set()
            for size in raw.get("sizes") or []:
                if not isinstance(size, dict):
                    continue
                size_name = _clean_text(size.get("name"), 40)
                if not size_name or size_name.lower() in seen_sizes:
                    continue
                seen_sizes.add(size_name.lower())
                variants.append({"name": size_name, "price_paise": _to_paise(size.get("price"))})
                if len(variants) == 12:
                    break
            price = _to_paise(raw.get("price"))
            if price is None:
                size_prices = [v["price_paise"] for v in variants if v["price_paise"]]
                price = min(size_prices) if size_prices else None
            description = _clean_text(raw.get("description"), 500)
            items.append({
                "key": f"i{len(items) + 1}",
                "name": name,
                "description": description,
                "description_ai": bool(description) and raw.get("description_by_ai") is True,
                "category": category_name,
                "price_paise": price,
                "diet": _diet(raw.get("diet")),
                "variants": variants,
                "include": True,
            })
    return items, _clean_text(data.get("notes"), 500)


def _providers() -> List[Tuple[str, str, str]]:
    return settings.ai_providers()


async def extract_menu_from_images(images: List[Tuple[bytes, str]]) -> Tuple[List[Dict[str, Any]], str]:
    """Photos (bytes, content type) -> (draft items, notes). Tries the fallback provider if the main one fails."""
    providers = _providers()
    if not providers:
        raise MenuExtractionError("Menu photo import needs the AI service, which is not configured on this server.")

    content: List[Dict[str, Any]] = [{"type": "text", "text": f"These {len(images)} photo(s) are pages of one restaurant menu. Extract it."}]
    for data, content_type in images:
        encoded = base64.b64encode(data).decode("ascii")
        content.append({"type": "image_url", "image_url": {"url": f"data:{content_type};base64,{encoded}"}})
    messages = [{"role": "system", "content": SYSTEM_PROMPT}, {"role": "user", "content": content}]

    last_error: Optional[Exception] = None
    for base_url, api_key, model in providers:
        async with AsyncOpenAI(base_url=base_url, api_key=api_key, timeout=EXTRACTION_TIMEOUT_SECONDS, max_retries=0) as client:
            for attempt in range(len(RETRY_DELAYS_SECONDS) + 1):
                started = time.monotonic()
                try:
                    response = await client.chat.completions.create(
                        model=model,
                        messages=messages,
                        temperature=0,
                        response_format={"type": "json_object"},
                    )
                    await note_ai_call(model, started=started, usage=usage_of(response))
                    raw = response.choices[0].message.content if response.choices else ""
                    data = _parse_json(raw)
                    items, notes = normalize_extraction(data)
                    if 0 < len(items) < _claimed_count(data):
                        # The model saw more dishes than it listed (it sometimes drops a whole section): ask once more
                        # and keep whichever answer is more complete.
                        logger.warning(f"Menu reader listed {len(items)} of {_claimed_count(data)} dishes; reading again")
                        again = await client.chat.completions.create(
                            model=model, messages=messages, temperature=0, response_format={"type": "json_object"}
                        )
                        try:
                            second, second_notes = normalize_extraction(_parse_json(again.choices[0].message.content if again.choices else ""))
                        except MenuExtractionError:
                            second, second_notes = [], ""
                        if len(second) > len(items):
                            items, notes = second, second_notes
                    if not items:
                        raise MenuExtractionError("No dishes were found in these photos. Make sure the whole menu is visible and in focus.")
                    return items, notes
                except MenuExtractionError:
                    raise
                except Exception as exc:  # provider/network errors: retry if temporary, else try the next provider
                    last_error = exc
                    await note_ai_call(model, started=started, error=exc)
                    logger.warning(f"Menu extraction attempt {attempt + 1} failed with model {model}: {exc}")
                    if not _is_temporary(exc) or attempt == len(RETRY_DELAYS_SECONDS):
                        break
                    await asyncio.sleep(RETRY_DELAYS_SECONDS[attempt])
    logger.error(f"Menu extraction failed on every provider: {last_error}")
    raise MenuExtractionError("The menu reader is unavailable right now. Please try again in a few minutes.")
