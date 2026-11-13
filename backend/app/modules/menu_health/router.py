from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.modules.platform.entitlements import gate
from app.modules.health.ai_usage import ai_scope
from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.cafes.repository import CafeRepository
from app.modules.menu.repository import MenuRepository
from app.modules.menu.serializers import NON_VEG_TAGS, food_type, normalize_item
from app.modules.menu_health import ai
from app.modules.menu_health.checks import run_checks
from app.modules.platform.service import audit

router = APIRouter(prefix="/v1/menu-health", tags=["Menu health"])
MENU_EDITORS = require_roles(UserRole.OWNER, UserRole.STAFF)

SEVERITY_RANK = {"high": 0, "medium": 1, "low": 2}
SEVERITY_WEIGHT = {"high": 3, "medium": 2, "low": 1}
TYPE_ORDER = ["diet", "price", "section", "spelling", "duplicate", "photo", "description"]
DIET_TAGS = NON_VEG_TAGS | {"veg", "vegetarian", "egg", "eggetarian", "contains egg"}


async def _menu(db, cafe_id: str):
    items = [normalize_item(i) for i in await db.menu_items.find({"cafe_id": cafe_id}).to_list(length=1000)]
    categories = await db.menu_categories.find({"cafe_id": cafe_id}).sort("sort_order", 1).to_list(length=200)
    return items, categories


async def _state(db, cafe_id: str) -> Dict[str, Any]:
    return await db.menu_health.find_one({"cafe_id": cafe_id}) or {}


async def build_report(db, cafe_id: str) -> Dict[str, Any]:
    items, categories = await _menu(db, cafe_id)
    state = await _state(db, cafe_id)
    cafe = await CafeRepository(db).get_by_id(cafe_id) or {}
    by_id = {i["id"]: i for i in items}
    dismissed = set(state.get("dismissed") or [])

    issues = run_checks(items, categories)
    # Saved AI findings still apply only while the dish looks the way it did when checked.
    rule_keys = {(i["item_id"], i["type"]) for i in issues}
    for issue in state.get("ai_issues") or []:
        item = by_id.get(issue.get("item_id"))
        if item and issue.get("fingerprint") == ai.fingerprint(item) and (issue["item_id"], issue["type"]) not in rule_keys:
            issues.append(issue)

    shown, hidden = [], 0
    for issue in issues:
        key = f"{issue['item_id']}:{issue['type']}"
        if key in dismissed:
            hidden += 1
            continue
        item = by_id[issue["item_id"]]
        shown.append({
            **{k: v for k, v in issue.items() if k != "fingerprint"},
            "id": f"{key}:{issue.get('source', 'rules')}",
            "item": {
                "id": item["id"], "name": item.get("name"), "category": item.get("category"),
                "image_url": item.get("image_url"), "description": item.get("description") or "",
                "food_type": food_type(item), "price_paise": item.get("price_paise", 0),
                "is_available": item.get("is_available", True),
            },
        })
    shown.sort(key=lambda i: (SEVERITY_RANK.get(i["severity"], 3), TYPE_ORDER.index(i["type"]) if i["type"] in TYPE_ORDER else 9, (i["item"]["name"] or "").lower()))

    counts = {t: 0 for t in TYPE_ORDER}
    penalty: Dict[str, int] = {}
    for issue in shown:
        counts[issue["type"]] = counts.get(issue["type"], 0) + 1
        penalty[issue["item_id"]] = min(6, penalty.get(issue["item_id"], 0) + SEVERITY_WEIGHT.get(issue["severity"], 1))
    total_items = len(items)
    score = 100 if not total_items else max(0, round(100 - 100 * sum(penalty.values()) / (6 * total_items)))

    ai_checked_at = state.get("ai_checked_at")
    return {
        "score": score,
        "items": total_items,
        "healthy_items": total_items - len(penalty),
        "counts": counts,
        "issues": shown,
        "dismissed": hidden,
        "sections": [c.get("name") for c in categories if c.get("name")],
        "ai": {
            "available": ai.ai_available(),
            "photos_available": ai.images_available(),
            "checked_at": ai_checked_at.replace(tzinfo=timezone.utc) if ai_checked_at and not ai_checked_at.tzinfo else ai_checked_at,
            # The menu changed since the last AI check (any edit bumps the cafe's cache version).
            "stale": bool(ai_checked_at) and state.get("ai_menu_version") != cafe.get("cache_version"),
        },
    }


async def _item(db, cafe_id: str, item_id: str) -> Dict[str, Any]:
    doc = await MenuRepository(db).get_item(cafe_id, item_id)
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Menu item not found")
    return normalize_item(doc)


async def _save(db, cafe_id: str, item_id: str, updates: Dict[str, Any]) -> None:
    await MenuRepository(db).update_item(cafe_id, item_id, updates)
    await CafeRepository(db).bump_cache_version(cafe_id)


# ----------------------------------------------------------------------------- endpoints

@router.get("")
async def get_report(current_user: StaffUserResponse = Depends(MENU_EDITORS), db=Depends(get_database)):
    """Every open menu problem, worst first, with a 0-100 health score."""
    return await build_report(db, current_user.cafe_id)


@router.post("/ai-review")
async def run_ai_review(current_user: StaffUserResponse = Depends(MENU_EDITORS), db=Depends(get_database)):
    """Asks the AI to read the whole menu; its validated findings are kept until the menu changes."""
    await gate(db, current_user, "ai_menu_tools", "The AI menu review")
    items, categories = await _menu(db, current_user.cafe_id)
    if not items:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Add some dishes first.")
    try:
        with ai_scope(db, "menu_health", current_user.cafe_id):
            found = await ai.review_menu(items, [c.get("name") for c in categories if c.get("name")])
    except ai.AIUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc))
    cafe = await CafeRepository(db).get_by_id(current_user.cafe_id) or {}
    await db.menu_health.update_one(
        {"cafe_id": current_user.cafe_id},
        {"$set": {"ai_issues": found, "ai_checked_at": datetime.now(timezone.utc), "ai_menu_version": cafe.get("cache_version")}},
        upsert=True,
    )
    return await build_report(db, current_user.cafe_id)


class FixRequest(BaseModel):
    item_id: str = Field(min_length=1, max_length=64)
    action: Literal["diet", "section", "rename", "description"]
    value: str = Field(min_length=1, max_length=500)


@router.post("/fix")
async def apply_fix(data: FixRequest, current_user: StaffUserResponse = Depends(MENU_EDITORS), db=Depends(get_database)):
    """Applies one suggested fix to a dish and returns the refreshed report."""
    cafe_id = current_user.cafe_id
    item = await _item(db, cafe_id, data.item_id)
    value = data.value.strip()

    if data.action == "diet":
        value = value.lower()
        if value not in ai.DIETS:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Choose veg, egg or non-veg")
        tags = [t for t in item.get("dietary_tags") or [] if str(t).strip().lower() not in DIET_TAGS]
        updates = {"dietary_tags": [*tags, value]}
    elif data.action == "section":
        sections = {(c.get("name") or "").strip().lower(): c["name"] for c in await db.menu_categories.find({"cafe_id": cafe_id}).to_list(length=200) if c.get("name")}
        target = sections.get(value.lower())
        if not target:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="That section is not on your menu")
        updates = {"category": target}
    elif data.action == "rename":
        if len(value) > 120:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Dish names can be up to 120 characters")
        updates = {"name": value}
    else:
        updates = {"description": value[:500]}

    await _save(db, cafe_id, data.item_id, updates)
    await audit(db, current_user, "menu.health_fix", "menu_item", data.item_id, {"action": data.action, "value": value[:120]})
    return await build_report(db, cafe_id)


class DescriptionRequest(BaseModel):
    item_ids: List[str] = Field(min_length=1, max_length=ai.MAX_DESCRIPTION_BATCH)


@router.post("/descriptions")
async def draft_descriptions(data: DescriptionRequest, current_user: StaffUserResponse = Depends(MENU_EDITORS), db=Depends(get_database)):
    """AI-written description drafts for review; nothing is saved until the restaurant applies them."""
    await gate(db, current_user, "ai_menu_tools", "AI descriptions")
    items = [normalize_item(d) for d in await MenuRepository(db).get_items_by_ids(current_user.cafe_id, data.item_ids)]
    if not items:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Menu item not found")
    try:
        drafts = await ai.write_descriptions(items)
    except ai.AIUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc))
    return {"drafts": drafts}


@router.post("/photo/{item_id}")
async def create_photo(item_id: str, current_user: StaffUserResponse = Depends(MENU_EDITORS), db=Depends(get_database)):
    """Draws a photo for the dish with AI and puts it on the menu (it can be replaced later in the editor)."""
    await gate(db, current_user, "ai_menu_tools", "AI photos")
    item = await _item(db, current_user.cafe_id, item_id)
    try:
        url = await ai.make_photo(current_user.cafe_id, item)
    except ai.QuotaError as exc:
        raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail=str(exc))
    except ai.AIUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc))
    await _save(db, current_user.cafe_id, item_id, {"image_url": url})
    await audit(db, current_user, "menu.health_photo", "menu_item", item_id, {})
    return {"image_url": url}


class DismissRequest(BaseModel):
    item_id: str = Field(min_length=1, max_length=64)
    type: str = Field(min_length=1, max_length=20)


@router.post("/dismiss")
async def dismiss_issue(data: DismissRequest, current_user: StaffUserResponse = Depends(MENU_EDITORS), db=Depends(get_database)):
    """Hides one finding the restaurant knows is fine (e.g. a dish that really is non-veg)."""
    await db.menu_health.update_one(
        {"cafe_id": current_user.cafe_id}, {"$addToSet": {"dismissed": f"{data.item_id}:{data.type}"}}, upsert=True,
    )
    return await build_report(db, current_user.cafe_id)


@router.post("/dismissed/clear")
async def restore_dismissed(current_user: StaffUserResponse = Depends(MENU_EDITORS), db=Depends(get_database)):
    """Shows every hidden finding again."""
    await db.menu_health.update_one({"cafe_id": current_user.cafe_id}, {"$set": {"dismissed": []}}, upsert=True)
    return await build_report(db, current_user.cafe_id)
