"""
AI photos for a menu import: one per category and one per ticked dish, generated in the background after the
menu is read so the owner can start reviewing straight away. Photos land in the import draft only; they reach
the live menu when the owner publishes. Uses the Gemini image model on the same Google AI key as the reader.
"""
import asyncio
import base64
import io
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import httpx
from bson import ObjectId

from app.config import settings
from app.logging import logger
from app.modules.uploads.router import StorageError, store_bytes

REQUEST_TIMEOUT_SECONDS = 90
RETRY_DELAYS_SECONDS = (3, 8)
MAX_SIDE_PX = 768
STALLED_AFTER_SECONDS = 15 * 60

BILLING_MESSAGE = (
    "AI photos need a paid Google AI plan. Turn on billing for this API key's project in Google AI Studio, "
    "then use \"Create missing photos\"."
)

DISH_PROMPT = (
    "Professional, appetising food photograph of {name}{detail}, as served in an Indian restaurant. "
    "One plated dish, centred, natural light, shallow depth of field, clean table. "
    "Realistic photo. No text, no letters, no logos, no watermark, no people."
)
CATEGORY_PROMPT = (
    "Professional, appetising food photograph representing the menu section \"{name}\" of an Indian restaurant: "
    "a small spread of typical dishes from this section{examples}. Natural light, realistic photo. "
    "No text, no letters, no logos, no watermark, no people."
)


class QuotaError(Exception):
    """The Google AI project has no quota for image generation (free tier or billing off)."""


def images_available() -> bool:
    """Image generation runs on Google's native Gemini API, so it needs a Google AI key and base URL."""
    return bool(
        settings.MENU_IMPORT_IMAGES_ENABLED
        and (settings.AI_API_KEY or "").strip()
        and settings.AI_IMAGE_MODEL
        and "generativelanguage.googleapis.com" in (settings.AI_BASE_URL or "")
    )


def category_key(name: str) -> str:
    """Mongo-safe map key for a category name (dots and $ are not allowed in field names)."""
    key = re.sub(r"\s+", " ", (name or "").strip().lower())
    return key.replace(".", "·").replace("$", "")


def _endpoint() -> str:
    base = (settings.AI_BASE_URL or "").split("/openai")[0].rstrip("/")
    return f"{base}/models/{settings.AI_IMAGE_MODEL}:generateContent"


def _compress(data: bytes) -> Tuple[bytes, str, str]:
    """Shrinks the PNG the model returns to a small WebP for fast menus; falls back to the original."""
    try:
        from PIL import Image

        with Image.open(io.BytesIO(data)) as img:
            img = img.convert("RGB")
            img.thumbnail((MAX_SIDE_PX, MAX_SIDE_PX))
            out = io.BytesIO()
            img.save(out, "WEBP", quality=80, method=4)
            return out.getvalue(), "webp", "image/webp"
    except Exception as exc:  # Pillow missing or an odd image: keep the original
        logger.warning(f"Could not compress generated image: {exc}")
        return data, "png", "image/png"


def _quota_error(response: httpx.Response) -> bool:
    if response.status_code != 429:
        return False
    text = response.text.lower()
    return "free_tier" in text or "billing" in text or "exceeded your current quota" in text


async def generate_image(client: httpx.AsyncClient, prompt: str) -> Optional[bytes]:
    """One photo for `prompt`. Retries temporary failures; raises QuotaError when the plan has no image quota."""
    body = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": "1:1"}},
    }
    headers = {"x-goog-api-key": settings.AI_API_KEY.strip()}
    for attempt in range(len(RETRY_DELAYS_SECONDS) + 1):
        try:
            response = await client.post(_endpoint(), json=body, headers=headers, timeout=REQUEST_TIMEOUT_SECONDS)
        except httpx.HTTPError as exc:
            logger.warning(f"Image generation request failed (attempt {attempt + 1}): {exc}")
        else:
            if response.status_code == 200:
                for candidate in response.json().get("candidates") or []:
                    for part in (candidate.get("content") or {}).get("parts") or []:
                        inline = part.get("inlineData") or part.get("inline_data")
                        if inline and inline.get("data"):
                            return base64.b64decode(inline["data"])
                return None  # answered without an image (e.g. safety block): skip this one
            if _quota_error(response):
                raise QuotaError(BILLING_MESSAGE)
            if response.status_code not in (429, 500, 502, 503, 504):
                logger.warning(f"Image generation refused ({response.status_code}): {response.text[:200]}")
                return None
            logger.warning(f"Image generation busy ({response.status_code}), attempt {attempt + 1}")
        if attempt < len(RETRY_DELAYS_SECONDS):
            await asyncio.sleep(RETRY_DELAYS_SECONDS[attempt])
    return None


def _jobs(doc: Dict[str, Any], skip_categories: frozenset = frozenset()) -> List[Tuple[str, str, str]]:
    """(kind, key, prompt) for every photo still missing: categories first, then ticked dishes. Categories the
    restaurant already has a photo for (`skip_categories`) keep their own."""
    images = doc.get("images") or {}
    category_images = doc.get("category_images") or {}
    items = [i for i in doc.get("items") or [] if i.get("include")]
    jobs: List[Tuple[str, str, str]] = []
    seen = set()
    for item in items:
        key = category_key(item["category"])
        if key in seen or key in category_images or key in skip_categories:
            continue
        seen.add(key)
        examples = [i["name"] for i in items if category_key(i["category"]) == key][:4]
        jobs.append(("category", key, CATEGORY_PROMPT.format(name=item["category"], examples=f" such as {', '.join(examples)}" if examples else "")))
    for item in items:
        if item["key"] in images:
            continue
        detail = f" ({item['description']})" if item.get("description") else ""
        jobs.append(("item", item["key"], DISH_PROMPT.format(name=item["name"], detail=detail)))
    return jobs[: settings.MENU_IMPORT_MAX_IMAGES]


async def generate_import_images(db, import_id: str) -> None:
    """Background task: fills the draft's photos and keeps progress counters current for the review screen."""
    oid = ObjectId(import_id)
    doc = await db.menu_imports.find_one({"_id": oid})
    if not doc or doc.get("status") != "review":
        return
    with_photo = await db.menu_categories.find(
        {"cafe_id": doc["cafe_id"], "image_url": {"$nin": [None, ""]}}, {"name": 1}
    ).to_list(length=500)
    jobs = _jobs(doc, frozenset(category_key(c.get("name", "")) for c in with_photo))
    now = datetime.now(timezone.utc)
    await db.menu_imports.update_one(
        {"_id": oid},
        {"$set": {"images_status": "running" if jobs else "done", "images_total": len(jobs), "images_done": 0,
                  "images_failed": 0, "images_error": None, "images_started_at": now, "images_updated_at": now}},
    )
    if not jobs:
        return

    semaphore = asyncio.Semaphore(max(1, settings.MENU_IMPORT_IMAGE_CONCURRENCY))
    stop = asyncio.Event()  # set on a quota error: every remaining request would fail the same way

    async def run(client: httpx.AsyncClient, kind: str, key: str, prompt: str) -> None:
        async with semaphore:
            if stop.is_set():
                return
            try:
                data = await generate_image(client, prompt)
            except QuotaError as exc:
                stop.set()
                await db.menu_imports.update_one({"_id": oid}, {"$set": {"images_error": str(exc)}})
                return
            if not data:
                await db.menu_imports.update_one({"_id": oid}, {"$inc": {"images_failed": 1}, "$set": {"images_updated_at": datetime.now(timezone.utc)}})
                return
            content, ext, content_type = _compress(data)
            try:
                stored = await asyncio.to_thread(store_bytes, doc["cafe_id"], content, ext, content_type, "menu-import")
            except StorageError as exc:
                # One photo that can't be stored should not stop the others.
                await db.menu_imports.update_one(
                    {"_id": oid},
                    {"$inc": {"images_failed": 1}, "$set": {"images_error": str(exc), "images_updated_at": datetime.now(timezone.utc)}},
                )
                return
            field = f"category_images.{key}" if kind == "category" else f"images.{key}"
            await db.menu_imports.update_one(
                {"_id": oid},
                {"$set": {field: stored.url, "images_updated_at": datetime.now(timezone.utc)}, "$inc": {"images_done": 1}},
            )

    try:
        async with httpx.AsyncClient() as client:
            await asyncio.gather(*(run(client, kind, key, prompt) for kind, key, prompt in jobs))
    except Exception as exc:
        logger.error(f"AI photos for import {import_id} stopped: {exc}")
        await db.menu_imports.update_one({"_id": oid}, {"$set": {"images_status": "failed", "images_error": "Photo generation stopped unexpectedly. Try again."}})
        return

    final = await db.menu_imports.find_one({"_id": oid}, {"images_done": 1, "images_total": 1, "images_error": 1})
    done, total = final.get("images_done", 0), final.get("images_total", 0)
    state = "done" if done >= total and not final.get("images_error") else "failed" if done == 0 else "partial"
    await db.menu_imports.update_one({"_id": oid}, {"$set": {"images_status": state, "images_updated_at": datetime.now(timezone.utc)}})
    logger.info(f"AI photos for import {import_id}: {done}/{total} ({state})")


def images_state(doc: Dict[str, Any]) -> str:
    """Stored status, except a run that stopped updating long ago (server restart) reads as stalled."""
    state = doc.get("images_status") or "off"
    updated = doc.get("images_updated_at")
    if state == "running" and updated:
        if updated.tzinfo is None:
            updated = updated.replace(tzinfo=timezone.utc)
        if (datetime.now(timezone.utc) - updated).total_seconds() > STALLED_AFTER_SECONDS:
            return "stalled"
    return state
