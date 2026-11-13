"""
AI help for the menu health check: a whole-menu review (dishes in the wrong section, spelling, veg/non-veg),
short descriptions, and dish photos. Every AI suggestion is validated against the real menu before it is
shown, and nothing is written to the menu until the restaurant clicks a fix.
"""

import asyncio
import difflib
import json
import re
from typing import Any, Dict, List, Optional, Tuple

import httpx
from openai import AsyncOpenAI
import time
from app.modules.health.ai_usage import note_ai_call, usage_of

from app.config import settings
from app.logging import logger
from app.modules.menu.serializers import food_type
from app.modules.menu_import.images import DISH_PROMPT, QuotaError, _compress, generate_image, images_available
from app.modules.uploads.router import StorageError, store_bytes

REVIEW_TIMEOUT_SECONDS = 90
MAX_REVIEW_ITEMS = 300
MAX_DESCRIPTION_BATCH = 20
DIETS = ("veg", "egg", "non-veg")

REVIEW_PROMPT = """You check an Indian restaurant's menu for mistakes. You get the menu sections and every dish
(id, name, section, food type, description). Report ONLY clear mistakes:

- "section": the dish is plainly in the wrong section (e.g. a cold coffee under Desserts). The suggestion MUST be
  one of the given section names, written exactly.
- "spelling": the dish name has a spelling mistake. The suggestion is the corrected full name; keep the
  restaurant's wording and capitalisation otherwise. Regional spellings (biriyani, parantha) are fine.
- "diet": the food type is wrong. The suggestion is one of "veg", "egg" (contains egg, no meat) or "non-veg".

Do not report style preferences, missing descriptions or photos. When unsure, report nothing.
Answer with JSON only: {"issues": [{"id": "...", "type": "section"|"spelling"|"diet", "suggestion": "...",
"reason": "one short sentence for the restaurant owner"}]}"""

DESCRIPTION_PROMPT = """Write menu descriptions for an Indian restaurant. For each dish, one appetising sentence,
8 to 18 words, about taste and main ingredients. Plain words, no emojis, no prices, no exclamation marks, and
do not invent claims (no "best in town", no health claims). If a dish name is unclear, describe it simply.
Answer with JSON only: {"descriptions": [{"id": "...", "text": "..."}]}"""


class AIUnavailable(Exception):
    """No AI provider configured, or every provider failed."""


def ai_available() -> bool:
    return bool(settings.ai_providers())


async def _ask_json(system: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    providers = settings.ai_providers()
    if not providers:
        raise AIUnavailable("The AI service is not configured on this server.")
    messages = [{"role": "system", "content": system}, {"role": "user", "content": json.dumps(payload, ensure_ascii=False)}]
    last: Optional[Exception] = None
    for base_url, api_key, model in providers:
        started = time.monotonic()
        try:
            async with AsyncOpenAI(base_url=base_url, api_key=api_key, timeout=REVIEW_TIMEOUT_SECONDS, max_retries=1) as client:
                response = await client.chat.completions.create(
                    model=model, messages=messages, temperature=0, response_format={"type": "json_object"},
                )
            await note_ai_call(model, started=started, usage=usage_of(response))
            raw = (response.choices[0].message.content if response.choices else "") or ""
            raw = re.sub(r"^```(?:json)?|```$", "", raw.strip(), flags=re.M).strip()
            return json.loads(raw)
        except Exception as exc:  # try the next provider
            last = exc
            await note_ai_call(model, started=started, error=exc)
            logger.warning(f"Menu health AI call failed on {model}: {exc}")
    raise AIUnavailable(f"The AI service did not answer. Please try again in a minute. ({type(last).__name__})")


def _close_enough(old: str, new: str) -> bool:
    """A spelling fix keeps most of the name; anything else is the model renaming the dish."""
    return 0.6 <= difflib.SequenceMatcher(None, old.lower(), new.lower()).ratio() < 1.0


async def review_menu(items: List[Dict[str, Any]], sections: List[str]) -> List[Dict[str, Any]]:
    """AI issues for the menu, already checked against the real dishes and sections."""
    sample = items[:MAX_REVIEW_ITEMS]
    data = await _ask_json(REVIEW_PROMPT, {
        "sections": sections,
        "dishes": [
            {"id": i["id"], "name": i.get("name"), "section": i.get("category"), "food_type": food_type(i),
             "description": (i.get("description") or "")[:160]}
            for i in sample
        ],
    })
    by_id = {i["id"]: i for i in sample}
    section_lookup = {s.lower(): s for s in sections}
    issues: List[Dict[str, Any]] = []
    seen = set()
    for raw in data.get("issues") or []:
        if not isinstance(raw, dict):
            continue
        item = by_id.get(str(raw.get("id")))
        kind = raw.get("type")
        suggestion = str(raw.get("suggestion") or "").strip()
        reason = str(raw.get("reason") or "").strip()[:200]
        if not item or (item["id"], kind) in seen or not suggestion:
            continue
        if kind == "section":
            target = section_lookup.get(suggestion.lower())
            if not target or target.lower() == (item.get("category") or "").strip().lower():
                continue
            issue = {"title": f"Probably belongs in “{target}”", "fix": "section",
                     "suggestion": {"value": target, "label": f"Move to {target}"}, "severity": "medium"}
        elif kind == "spelling":
            if not _close_enough(item.get("name") or "", suggestion):
                continue
            issue = {"title": "Possible spelling mistake", "fix": "rename",
                     "suggestion": {"value": suggestion[:120], "label": f"Rename to “{suggestion[:120]}”"}, "severity": "medium"}
        elif kind == "diet":
            value = suggestion.lower().replace("_", "-").replace("nonveg", "non-veg").replace("non veg", "non-veg")
            if value not in DIETS or value == food_type(item):
                continue
            label = {"veg": "Veg", "egg": "Egg", "non-veg": "Non-veg"}[value]
            issue = {"title": f"Probably {label}", "fix": "diet",
                     "suggestion": {"value": value, "label": f"Mark as {label}"}, "severity": "high"}
        else:
            continue
        seen.add((item["id"], kind))
        issues.append({
            "item_id": item["id"], "type": kind, "detail": reason or "Suggested by the AI menu check.", "source": "ai",
            # What the dish looked like when checked: the issue is dropped once the dish is edited.
            "fingerprint": fingerprint(item),
            **issue,
        })
    return issues


def fingerprint(item: Dict[str, Any]) -> str:
    return "|".join([(item.get("name") or "").strip().lower(), (item.get("category") or "").strip().lower(), food_type(item)])


async def write_descriptions(items: List[Dict[str, Any]]) -> Dict[str, str]:
    """Draft descriptions (not saved) for up to MAX_DESCRIPTION_BATCH dishes: {item_id: text}."""
    batch = items[:MAX_DESCRIPTION_BATCH]
    data = await _ask_json(DESCRIPTION_PROMPT, {
        "dishes": [{"id": i["id"], "name": i.get("name"), "section": i.get("category"), "food_type": food_type(i)} for i in batch],
    })
    wanted = {i["id"] for i in batch}
    out: Dict[str, str] = {}
    for row in data.get("descriptions") or []:
        if not isinstance(row, dict):
            continue
        item_id, text = str(row.get("id")), re.sub(r"\s+", " ", str(row.get("text") or "")).strip()
        if item_id in wanted and 10 <= len(text) <= 300:
            out[item_id] = text
    return out


async def make_photo(cafe_id: str, item: Dict[str, Any]) -> str:
    """Generates, compresses and stores a photo for the dish; returns its public URL."""
    if not images_available():
        raise AIUnavailable("AI photos are not set up on this server (they need the Google AI key with billing on).")
    detail = f" ({item['description']})" if item.get("description") else ""
    prompt = DISH_PROMPT.format(name=item.get("name") or "a dish", detail=detail)
    async with httpx.AsyncClient() as client:
        data = await generate_image(client, prompt)  # may raise QuotaError
    if not data:
        raise AIUnavailable("The AI could not draw this dish. Try again, or upload a photo.")
    content, ext, content_type = _compress(data)
    try:
        stored = await asyncio.to_thread(store_bytes, cafe_id, content, ext, content_type, "menu")
    except StorageError as exc:
        raise AIUnavailable(str(exc))
    return stored.url


__all__ = ["AIUnavailable", "QuotaError", "ai_available", "images_available", "review_menu", "write_descriptions", "make_photo", "fingerprint"]
