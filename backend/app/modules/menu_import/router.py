"""
Menu photo import. The flow is deliberately two-step:

1. POST /v1/menu/imports reads the photos into a *draft* stored in `menu_imports`. Nothing reaches the live
   menu, so diners cannot see a wrong name or price. Optionally, AI photos for the categories and dishes are
   made in the background (images.py) and kept in the draft too.
2. The restaurant reviews and edits the draft (PUT), then the owner publishes it (POST .../publish), which
   creates the missing categories and the ticked dishes on the live menu in one go. A draft can be discarded.
"""
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from bson import ObjectId
from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile, status
from pymongo import ReturnDocument

from app.modules.platform.entitlements import gate
from app.config import settings
from app.database import get_database
from app.logging import logger
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.cafes.repository import CafeRepository
from app.modules.menu.models import MenuItemCreate
from app.modules.menu_import.extractor import MenuExtractionError, extract_menu_from_images
from app.modules.health.ai_usage import ai_scope
from app.modules.menu_import.images import category_key, generate_import_images, images_available, images_state
from app.modules.menu_import.models import (
    ImportItem,
    MenuImportResponse,
    MenuImportSummary,
    MenuImportUpdate,
)
from app.modules.uploads.router import sniff_content_type
from app.ratelimit import check_rate_limit

router = APIRouter(prefix="/v1/menu/imports", tags=["Menu Import"])

MENU_EDITORS = (UserRole.OWNER, UserRole.STAFF)
MAX_PHOTOS = 5
MAX_PHOTO_BYTES = 8 * 1024 * 1024
PHOTO_TYPES = {"image/jpeg", "image/png", "image/webp"}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _oid(import_id: str) -> ObjectId:
    if not ObjectId.is_valid(import_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Import not found")
    return ObjectId(import_id)


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip().lower())


async def _get_import(db, cafe_id: str, import_id: str) -> Dict[str, Any]:
    doc = await db.menu_imports.find_one({"_id": _oid(import_id), "cafe_id": cafe_id})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Import not found")
    return doc


async def _annotate(db, cafe_id: str, items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Marks dishes already on the live menu and anything that must be fixed before publishing."""
    existing = await db.menu_items.find({"cafe_id": cafe_id}, {"name": 1}).to_list(length=2000)
    by_name = {_norm(e.get("name", "")): str(e["_id"]) for e in existing}
    seen: Dict[tuple, int] = {}
    for item in items:
        key = (_norm(item["name"]), _norm(item["category"]))
        seen[key] = seen.get(key, 0) + 1

    # A pure veg restaurant's dishes are veg, whatever the photo reading guessed.
    from app.modules.cafes.public import cafe_food_type

    pure_veg = cafe_food_type(await db.cafes.find_one({"_id": ObjectId(cafe_id) if ObjectId.is_valid(str(cafe_id)) else cafe_id}, {"food_type": 1})) == "veg"
    out = []
    for item in items:
        if pure_veg:
            item = {**item, "diet": "veg"}
        problems = []
        variants = item.get("variants") or []
        v_prices = [v.get("price_paise") for v in variants if v.get("price_paise")]
        if not item.get("price_paise") and v_prices:
            item["price_paise"] = min(v_prices)
        if not item.get("price_paise"):
            problems.append("Add a price")
        if not item.get("diet"):
            problems.append("Mark veg, non-veg or egg")
        if any(not v.get("price_paise") for v in variants):
            problems.append("Add a price for every size")
        names = [_norm(v.get("name", "")) for v in variants]
        if len(set(names)) != len(names):
            problems.append("Two sizes have the same name")
        if seen[(_norm(item["name"]), _norm(item["category"]))] > 1:
            problems.append("Listed twice in this import")
        out.append({**item, "duplicate_of": by_name.get(_norm(item["name"])), "problems": problems})
    return out


async def _response(db, doc: Dict[str, Any]) -> MenuImportResponse:
    items = await _annotate(db, doc["cafe_id"], doc.get("items") or [])
    photos = doc.get("images") or {}
    for item in items:
        item["image_url"] = photos.get(item["key"])
    by_key = doc.get("category_images") or {}
    category_images = {i["category"]: by_key[category_key(i["category"])] for i in items if category_key(i["category"]) in by_key}
    return MenuImportResponse(
        id=str(doc["_id"]),
        cafe_id=doc["cafe_id"],
        status=doc["status"],
        photo_count=doc.get("photo_count", 0),
        items=[ImportItem(**i) for i in items],
        notes=doc.get("notes") or None,
        created_by=doc.get("created_by"),
        created_at=doc["created_at"],
        updated_at=doc["updated_at"],
        published_at=doc.get("published_at"),
        published_item_count=doc.get("published_item_count", 0),
        created_category_count=doc.get("created_category_count", 0),
        images_status=images_state(doc),
        images_total=doc.get("images_total", 0),
        images_done=doc.get("images_done", 0),
        images_failed=doc.get("images_failed", 0),
        images_error=doc.get("images_error"),
        category_images=category_images,
    )


def _stored(item: ImportItem) -> Dict[str, Any]:
    # duplicate_of, problems and image_url are server-side; never store client-sent values.
    return item.model_dump(exclude={"duplicate_of", "problems", "image_url"})


@router.get("/config")
async def menu_import_config(current_user: StaffUserResponse = Depends(require_roles(*MENU_EDITORS))):
    """Lets the panel say up front whether photo import can run (it needs the AI service) and its limits."""
    return {
        "available": settings.ai_configured,
        "images_available": settings.ai_configured and images_available(),
        "max_photos": MAX_PHOTOS,
        "max_photo_mb": MAX_PHOTO_BYTES // (1024 * 1024),
    }


@router.post("", response_model=MenuImportResponse, status_code=status.HTTP_201_CREATED)
async def create_menu_import(
    background: BackgroundTasks,
    files: List[UploadFile] = File(..., description="1-5 photos of the printed menu (JPEG, PNG or WebP, up to 8 MB each)"),
    generate_images: bool = Form(False, description="Also create AI photos for the categories and dishes (in the background)"),
    current_user: StaffUserResponse = Depends(require_roles(*MENU_EDITORS)),
    db=Depends(get_database),
):
    await gate(db, current_user, "ai_menu_tools", "Reading a menu from photos")
    """Reads menu photos into a draft for review. Nothing is added to the live menu here. With generate_images,
    AI photos are created in the background; the draft is returned straight away and shows their progress."""
    if not 1 <= len(files) <= MAX_PHOTOS:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Upload between 1 and {MAX_PHOTOS} photos of your menu.")

    retry_after = check_rate_limit(f"menu-import:{current_user.cafe_id}", settings.RATE_LIMIT_MENU_IMPORT_PER_HOUR, 3600)
    if retry_after is not None:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many menu imports in the last hour. Please try again later.",
            headers={"Retry-After": str(retry_after)},
        )

    images = []
    for upload in files:
        data = await upload.read(MAX_PHOTO_BYTES + 1)
        if len(data) > MAX_PHOTO_BYTES:
            raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail=f"'{upload.filename}' is larger than 8 MB.")
        content_type = sniff_content_type(data)
        if content_type not in PHOTO_TYPES:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"'{upload.filename}' is not a JPEG, PNG or WebP photo.")
        images.append((data, content_type))

    try:
        with ai_scope(db, "menu_import", current_user.cafe_id):
            items, notes = await extract_menu_from_images(images)
    except MenuExtractionError as exc:
        raise HTTPException(status_code=422, detail=str(exc))

    annotated = await _annotate(db, current_user.cafe_id, items)
    for item in annotated:
        # Dishes already on the menu start unticked, so publishing never duplicates them by accident.
        if item["duplicate_of"]:
            item["include"] = False
    now = _now()
    doc = {
        "cafe_id": current_user.cafe_id,
        "status": "review",
        "photo_count": len(images),
        "items": [_stored(ImportItem(**i)) for i in annotated],
        "notes": notes,
        "created_by": current_user.name,
        "created_at": now,
        "updated_at": now,
        "images": {},
        "category_images": {},
        "images_status": "off",
    }
    want_images = generate_images and images_available()
    if want_images:
        doc.update({"images_status": "running", "images_updated_at": now})
    result = await db.menu_imports.insert_one(doc)
    doc["_id"] = result.inserted_id
    if want_images:
        background.add_task(generate_import_images, db, str(result.inserted_id))
    logger.info(f"Menu import {result.inserted_id} for cafe {current_user.cafe_id}: {len(items)} dishes read from {len(images)} photo(s)")
    return await _response(db, doc)


@router.get("", response_model=List[MenuImportSummary])
async def list_menu_imports(
    current_user: StaffUserResponse = Depends(require_roles(*MENU_EDITORS)),
    db=Depends(get_database),
):
    """Drafts still waiting for review, newest first."""
    docs = await db.menu_imports.find(
        {"cafe_id": current_user.cafe_id, "status": "review"}, {"items": 1, "status": 1, "photo_count": 1, "created_at": 1, "updated_at": 1}
    ).sort("created_at", -1).to_list(length=10)
    return [
        MenuImportSummary(
            id=str(d["_id"]),
            status=d["status"],
            item_count=len(d.get("items") or []),
            photo_count=d.get("photo_count", 0),
            created_at=d["created_at"],
            updated_at=d["updated_at"],
        )
        for d in docs
    ]


@router.get("/{import_id}", response_model=MenuImportResponse)
async def get_menu_import(
    import_id: str,
    current_user: StaffUserResponse = Depends(require_roles(*MENU_EDITORS)),
    db=Depends(get_database),
):
    return await _response(db, await _get_import(db, current_user.cafe_id, import_id))


@router.put("/{import_id}", response_model=MenuImportResponse)
async def save_menu_import(
    import_id: str,
    data: MenuImportUpdate,
    current_user: StaffUserResponse = Depends(require_roles(*MENU_EDITORS)),
    db=Depends(get_database),
):
    """Saves the reviewed draft. Still not live."""
    keys = [i.key for i in data.items]
    if len(set(keys)) != len(keys):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Each dish in the import needs a unique key.")
    doc = await db.menu_imports.find_one_and_update(
        {"_id": _oid(import_id), "cafe_id": current_user.cafe_id, "status": "review"},
        {"$set": {"items": [_stored(i) for i in data.items], "updated_at": _now()}},
        return_document=ReturnDocument.AFTER,
    )
    if not doc:
        await _get_import(db, current_user.cafe_id, import_id)  # 404 if it does not exist
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This import was already published or discarded.")
    return await _response(db, doc)


@router.post("/{import_id}/images", response_model=MenuImportResponse)
async def create_missing_images(
    import_id: str,
    background: BackgroundTasks,
    current_user: StaffUserResponse = Depends(require_roles(*MENU_EDITORS)),
    db=Depends(get_database),
):
    await gate(db, current_user, "ai_menu_tools", "AI photos")
    """(Re)creates AI photos for ticked dishes and categories that don't have one yet."""
    if not images_available():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="AI photos are not available on this server.")
    doc = await _get_import(db, current_user.cafe_id, import_id)
    if doc["status"] != "review":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This import was already published or discarded.")
    if images_state(doc) == "running":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Photos are still being created for this import.")
    now = _now()
    doc = await db.menu_imports.find_one_and_update(
        {"_id": doc["_id"]},
        {"$set": {"images_status": "running", "images_error": None, "images_updated_at": now}},
        return_document=ReturnDocument.AFTER,
    )
    background.add_task(generate_import_images, db, import_id)
    return await _response(db, doc)


@router.post("/{import_id}/publish", response_model=MenuImportResponse)
async def publish_menu_import(
    import_id: str,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)),
    db=Depends(get_database),
):
    """The owner's approval: creates missing categories and every ticked dish on the live menu."""
    cafe_id = current_user.cafe_id
    doc = await _get_import(db, cafe_id, import_id)
    if doc["status"] != "review":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This import was already published or discarded.")

    chosen = [i for i in await _annotate(db, cafe_id, doc.get("items") or []) if i.get("include")]
    if not chosen:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Tick at least one dish to publish.")
    blocked = [i for i in chosen if i["problems"]]
    if blocked:
        names = ", ".join(i["name"] for i in blocked[:3]) + ("…" if len(blocked) > 3 else "")
        raise HTTPException(
            status_code=422,
            detail=f"{len(blocked)} dish(es) need attention before publishing: {names}",
        )

    # Build and validate every record before writing anything.
    now = _now()
    item_docs = []
    for item in chosen:
        raw_variants = [v for v in (item.get("variants") or []) if v.get("price_paise")]
        sorted_variants = sorted(raw_variants, key=lambda v: v.get("price_paise") or 0)
        variants = [
            {"id": f"{re.sub(r'[^a-z0-9]+', '-', v['name'].lower()).strip('-')[:30] or 'size'}-{n}", "name": v["name"], "price_paise": v["price_paise"]}
            for n, v in enumerate(sorted_variants, start=1)
        ]
        effective_price = sorted_variants[0]["price_paise"] if sorted_variants else item["price_paise"]
        menu_item = MenuItemCreate(
            name=item["name"],
            description=item.get("description") or "",
            category=item["category"].strip(),
            price_paise=effective_price,
            dietary_tags=[item["diet"]],
            variants=variants,
            image_url=(doc.get("images") or {}).get(item["key"]) if item.get("use_image", True) else None,
            status="published",
        ).model_dump(mode="json", exclude={"short_code"})  # no counter code yet: leave the field out
        item_docs.append({**menu_item, "cafe_id": cafe_id, "import_id": str(doc["_id"]), "created_at": now, "updated_at": now})

    # Lock the draft so a double click cannot publish it twice.
    locked = await db.menu_imports.update_one({"_id": doc["_id"], "status": "review"}, {"$set": {"status": "publishing"}})
    if locked.modified_count == 0:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This import is already being published.")

    try:
        existing = await db.menu_categories.find({"cafe_id": cafe_id}).to_list(length=500)
        known = {_norm(c.get("name", "")): c for c in existing}
        next_order = max([c.get("sort_order", 0) for c in existing] or [-1]) + 1
        category_photos = doc.get("category_images") or {}
        new_categories = []
        for item in item_docs:
            key = _norm(item["category"])
            photo = category_photos.get(category_key(item["category"]))
            if key in known:
                current = known[key]
                item["category"] = current["name"]  # attach to the restaurant's existing spelling
                if photo and not current.get("image_url") and current.get("_id"):
                    # An existing category without a photo gets the AI one; a photo the owner set is never replaced.
                    await db.menu_categories.update_one({"_id": current["_id"]}, {"$set": {"image_url": photo}})
                    current["image_url"] = photo
            else:
                created = {"cafe_id": cafe_id, "name": item["category"], "sort_order": next_order, "is_active": True, "image_url": photo}
                known[key] = created
                new_categories.append(created)
                next_order += 1
        if new_categories:
            await db.menu_categories.insert_many(new_categories)
        await db.menu_items.insert_many(item_docs)
    except Exception:
        await db.menu_imports.update_one({"_id": doc["_id"]}, {"$set": {"status": "review"}})
        raise

    published = await db.menu_imports.find_one_and_update(
        {"_id": doc["_id"]},
        {"$set": {
            "status": "published",
            "published_at": now,
            "published_by": current_user.name,
            "published_item_count": len(item_docs),
            "created_category_count": len(new_categories),
            "updated_at": now,
        }},
        return_document=ReturnDocument.AFTER,
    )
    await CafeRepository(db).bump_cache_version(cafe_id)
    logger.info(f"Menu import {doc['_id']} published for cafe {cafe_id}: {len(item_docs)} dishes, {len(new_categories)} new categories")
    return await _response(db, published)


@router.delete("/{import_id}", response_model=MenuImportResponse)
async def discard_menu_import(
    import_id: str,
    current_user: StaffUserResponse = Depends(require_roles(*MENU_EDITORS)),
    db=Depends(get_database),
):
    doc = await db.menu_imports.find_one_and_update(
        {"_id": _oid(import_id), "cafe_id": current_user.cafe_id, "status": "review"},
        {"$set": {"status": "discarded", "updated_at": _now()}},
        return_document=ReturnDocument.AFTER,
    )
    if not doc:
        await _get_import(db, current_user.cafe_id, import_id)
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This import was already published or discarded.")
    return await _response(db, doc)
