"""
AI recipe drafts (M5c PR 2): dish names → a draft recipe per dish (ingredient, quantity per portion, unit) for the
owner to review. Nothing is saved here. Every line is matched to the restaurant's ingredients and its unit checked;
in Smart Simple, lines for ingredients that aren't tracked are listed apart (the owner can add them as key).
"""
import asyncio
import json
import re
import time
from typing import Any, Dict, List

from app.config import settings
from app.logging import logger
from app.modules.inventory.bill_scan import match_ingredient
from app.modules.inventory.units import UnitError, to_milli

TIMEOUT_SECONDS = 60
MAX_DISHES = 25
MAX_LINES = 12
MAX_PORTION_MILLI = 2_000_000  # 2 kg / 2 L / 2000 pieces of one thing in one portion is a mistake
UNIT_BASE = {"g": "g", "kg": "g", "ml": "ml", "l": "ml", "pcs": "pcs", "dozen": "pcs"}

PROMPT = """You are an experienced Indian restaurant chef. For each dish, estimate the standard recipe for ONE portion.
Return JSON only: {"dishes": [{"id": str, "lines": [{"ingredient": str, "quantity": number, "unit": "g"|"kg"|"ml"|"l"|"pcs"}]}]}
Rules: use the restaurant's ingredient names exactly when they fit; add another ingredient only when the dish needs it.
At most 12 lines per dish, the main ones first; skip salt, water and spices under 5 g. Quantities are for one portion
(use the size given). Never invent dishes; use the ids given."""


class DraftError(ValueError):
    pass


async def ask_model(messages: List[Dict[str, Any]]) -> Dict[str, Any]:
    """The model's JSON answer (tries every configured provider). Tests replace this."""
    from openai import AsyncOpenAI

    from app.modules.health.ai_usage import note_ai_call, usage_of

    providers = settings.ai_providers()
    if not providers:
        raise DraftError("Recipe drafts need the AI service, which is not configured on this server.")
    last = None
    for base_url, api_key, model in providers:
        started = time.monotonic()
        try:
            async with AsyncOpenAI(base_url=base_url, api_key=api_key, timeout=TIMEOUT_SECONDS, max_retries=0) as client:
                response = await client.chat.completions.create(model=model, messages=messages, temperature=0.2,
                                                                response_format={"type": "json_object"})
            await note_ai_call(model, started=started, usage=usage_of(response))
            text = response.choices[0].message.content if response.choices else ""
            return json.loads(re.sub(r"^```(json)?|```$", "", (text or "").strip()).strip() or "{}")
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            last = exc
            await note_ai_call(model, started=started, error=exc)
            logger.warning(f"Recipe draft failed with {model}: {exc}")
    raise DraftError("The recipe helper is unavailable right now. Try again in a few minutes.") from last


def normalize(answer: Dict[str, Any], dishes: List[Dict[str, Any]], ingredients: List[Dict[str, Any]], smart: bool) -> List[Dict[str, Any]]:
    """The model's answer as reviewable drafts, one per requested dish (in the request's order)."""
    by_id = {str(d["_id"]): d for d in dishes}
    answered = {str(d.get("id")): d for d in (answer.get("dishes") or []) if isinstance(d, dict)}
    out = []
    for dish_id, dish in by_id.items():
        lines, skipped, seen = [], [], set()
        for raw in (answered.get(dish_id) or {}).get("lines") or []:
            if not isinstance(raw, dict) or len(lines) >= MAX_LINES:
                continue
            name = str(raw.get("ingredient") or "").strip()[:80]
            unit = str(raw.get("unit") or "").strip().lower()
            try:
                quantity = float(raw.get("quantity"))
            except (TypeError, ValueError):
                continue
            if not name or unit not in UNIT_BASE or quantity <= 0:
                continue
            match, score = match_ingredient(name, ingredients)
            ing = match if match is not None and score >= 0.5 else None
            base = (ing or {}).get("base") or UNIT_BASE[unit]
            try:
                milli = to_milli(f"{quantity:g}", unit, base, (ing or {}).get("pack_milli"))
            except UnitError:
                continue  # e.g. "200 ml" of something counted in pieces: leave it out rather than guess
            if milli <= 0 or milli > MAX_PORTION_MILLI:
                continue
            key = str(ing["_id"]) if ing else name.lower()
            if key in seen:
                continue
            seen.add(key)
            line = {"name": ing["name"] if ing else name, "ingredient_id": str(ing["_id"]) if ing else None, "new": ing is None,
                    "base": base, "quantity": f"{quantity:g}", "unit": unit, "key": bool(ing and ing.get("key"))}
            if smart and not line["key"]:
                skipped.append(line)
            else:
                lines.append(line)
        out.append({"dish_id": dish_id, "dish_name": dish.get("name"), "lines": lines, "not_tracked": skipped})
    return out


async def draft(db, cafe_id: str, dish_ids: List[str], smart: bool) -> List[Dict[str, Any]]:
    from bson import ObjectId

    ids = [ObjectId(d) for d in dict.fromkeys(dish_ids) if ObjectId.is_valid(d)][:MAX_DISHES]
    dishes = await db.menu_items.find({"cafe_id": cafe_id, "_id": {"$in": ids}}, {"name": 1, "description": 1, "category": 1, "variants": 1}).to_list(length=MAX_DISHES)
    if not dishes:
        raise DraftError("Pick dishes from your menu")
    ingredients = await db.ingredients.find({"cafe_id": cafe_id, "archived": {"$ne": True}}, {"name": 1, "base": 1, "key": 1, "pack_milli": 1}).to_list(length=2000)
    menu = [{"id": str(d["_id"]), "name": d.get("name"), "section": d.get("category"), "about": (d.get("description") or "")[:120],
             "size": (d.get("variants") or [{}])[0].get("name") if d.get("variants") else None} for d in dishes]
    known = [f"{i['name']} ({i.get('base') or 'g'})" for i in ingredients if not smart or i.get("key")]
    messages = [{"role": "system", "content": PROMPT},
                {"role": "user", "content": json.dumps({"restaurant_ingredients": known, "dishes": menu}, ensure_ascii=False)}]
    answer = await ask_model(messages)
    has = {r["target"].split(":", 1)[1] async for r in db.recipes.find({"cafe_id": cafe_id, "target": {"$in": [f"item:{d['_id']}" for d in dishes]}}, {"target": 1})}
    drafts = normalize(answer, dishes, ingredients, smart)
    for d in drafts:
        d["has_recipe"] = d["dish_id"] in has
    return drafts
