"""
AI purchase-bill scan (M5b): a photo of a supplier's bill becomes a DRAFT goods receipt that a person checks and
saves. Nothing is stored or posted from the photo itself.

Same provider settings and fallback as the menu reader (menu_import/extractor.py). The model's answer is never
trusted: every number is re-validated here, lines are matched to the restaurant's own ingredients by name (a doubtful
match is flagged, not guessed), and the draft is only a suggestion on screen.
"""
import asyncio
import base64
import json
import re
import time
from typing import Any, Dict, List, Optional, Tuple

from openai import AsyncOpenAI

from app.config import settings
from app.logging import logger
from app.modules.health.ai_usage import note_ai_call, usage_of
from app.modules.inventory.units import UNITS

TIMEOUT_SECONDS = 60
MAX_LINES = 80

PROMPT = """You read photos of Indian supplier bills / purchase invoices for a restaurant.
Return JSON only:
{"vendor_name": str|null, "vendor_gstin": str|null, "invoice_no": str|null, "invoice_date": "YYYY-MM-DD"|null,
 "lines": [{"name": str, "quantity": number, "unit": "kg"|"g"|"l"|"ml"|"pcs"|"dozen"|null, "amount": number}],
 "tax_amount": number|null, "total_amount": number|null}
Rules: "amount" is the line total in rupees (not the rate). Copy names as printed. Never invent lines or numbers;
use null when unreadable."""


class ScanError(ValueError):
    pass


def _words(text: str) -> set:
    return {w for w in re.split(r"[^a-z0-9]+", (text or "").lower()) if len(w) > 1}


def match_ingredient(name: str, ingredients: List[Dict[str, Any]]) -> Tuple[Optional[Dict[str, Any]], float]:
    """Best ingredient for a bill line by word overlap (0-1). Below 0.5 the caller flags it for the person to choose."""
    want = _words(name)
    best, score = None, 0.0
    for ing in ingredients:
        have = _words(ing.get("name"))
        if not want or not have:
            continue
        s = len(want & have) / len(have)
        if s > score:
            best, score = ing, s
    return best, round(score, 2)


def _paise(value) -> Optional[int]:
    try:
        rupees = float(value)
    except (TypeError, ValueError):
        return None
    if rupees < 0 or rupees > 10_000_000:
        return None
    return int(round(rupees * 100))


def normalize(raw: Dict[str, Any], ingredients: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Turns the model's answer into a reviewed-on-screen draft: clean numbers, matched ingredients, flags."""
    lines = []
    for line in (raw.get("lines") or [])[:MAX_LINES]:
        name = str(line.get("name") or "").strip()[:80]
        amount = _paise(line.get("amount"))
        try:
            quantity = float(line.get("quantity"))
        except (TypeError, ValueError):
            quantity = None
        if not name or amount is None:
            continue
        unit = str(line.get("unit") or "").lower() or None
        match, score = match_ingredient(name, ingredients)
        problems = []
        if match is None or score < 0.5:
            problems.append("Choose the ingredient")
        if not quantity or quantity <= 0:
            problems.append("Check the quantity")
        if unit and match and (unit not in UNITS or UNITS[unit][0] != match.get("base")):
            problems.append(f"'{unit}' does not fit {match.get('name')}")
            unit = None
        lines.append({"name": name, "quantity": quantity, "unit": unit, "amount_paise": amount,
                      "ingredient_id": str(match["_id"]) if match and score >= 0.5 else None,
                      "suggested_ingredient": match.get("name") if match else None, "match_score": score, "problems": problems})
    tax = _paise(raw.get("tax_amount"))
    total = _paise(raw.get("total_amount"))
    lines_sum = sum(l["amount_paise"] for l in lines)
    notes = []
    if total is not None and abs(lines_sum + (tax or 0) - total) > 100:
        notes.append("The lines and tax do not add up to the bill's total: check them against the bill.")
    return {"vendor_name": (raw.get("vendor_name") or None), "vendor_gstin": (raw.get("vendor_gstin") or None),
            "invoice_no": (str(raw.get("invoice_no")) if raw.get("invoice_no") else None), "invoice_date": raw.get("invoice_date"),
            "lines": lines, "tax_paise": tax or 0, "total_paise": total, "notes": notes}


async def read_bill(image: bytes, content_type: str) -> Dict[str, Any]:
    """The model's raw answer for one bill photo (tries every configured provider)."""
    providers = settings.ai_providers()
    if not providers:
        raise ScanError("Bill scanning needs the AI service, which is not configured on this server.")
    encoded = base64.b64encode(image).decode("ascii")
    messages = [{"role": "system", "content": PROMPT}, {"role": "user", "content": [
        {"type": "text", "text": "Read this bill."},
        {"type": "image_url", "image_url": {"url": f"data:{content_type};base64,{encoded}"}}]}]
    last = None
    for base_url, api_key, model in providers:
        started = time.monotonic()
        try:
            async with AsyncOpenAI(base_url=base_url, api_key=api_key, timeout=TIMEOUT_SECONDS, max_retries=0) as client:
                response = await client.chat.completions.create(model=model, messages=messages, temperature=0,
                                                                response_format={"type": "json_object"})
            await note_ai_call(model, started=started, usage=usage_of(response))
            text = response.choices[0].message.content if response.choices else ""
            return json.loads(re.sub(r"^```(json)?|```$", "", (text or "").strip()).strip() or "{}")
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            last = exc
            await note_ai_call(model, started=started, error=exc)
            logger.warning(f"Bill scan failed with {model}: {exc}")
    raise ScanError("The bill reader is unavailable right now. Enter the bill by hand or try again in a few minutes.") from last
