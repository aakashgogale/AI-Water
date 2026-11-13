import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.modules.platform.entitlements import FEATURES, ai_waiter_state, invalidate_entitlements, plan_entitlements
from app.config import settings
from app.database import get_database
from app.modules.admin import analytics
from app.modules.admin.scope import resolve_scope
from app.modules.auth_tenancy.dependencies import require_admin, require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.cafes.repository import CafeRepository
from app.modules.menu.repository import MenuRepository
from app.modules.menu.serializers import is_veg, normalize_item
from app.modules.platform.models import (
    AddonCreate,
    AddonResponse,
    AddonUpdate,
    AiLogResponse,
    AiSummaryResponse,
    PlanResponse,
    PlanUpdate,
    PlatformCategoryCreate,
    PlatformCategoryResponse,
    PlatformSettings,
    PlatformSettingsUpdate,
    SettlementGenerateRequest,
    SettlementResponse,
    SettleRequest,
)
from app.modules.platform.service import (
    audit,
    current_period,
    ensure_settlements,
    get_plan_by_key,
    get_platform_settings,
    list_plans,
    oid,
    plan_cafe_counts,
    previous_period,
    rupees,
    serialize_plan,
    serialize_settlement,
    settle_settlement,
    update_platform_settings,
)

router = APIRouter(prefix="/v1", tags=["Platform Administration"])

FOOD_STATUS_TO_DB = {"approved": "published", "rejected": "rejected", "pending_approval": "pending_approval", "draft": "draft"}
FOOD_STATUS_FROM_DB = {"published": "approved", "rejected": "rejected", "pending_approval": "pending_approval", "draft": "draft"}


# ----------------------------------------------------------------------------- public platform status

@router.get("/public/platform-status")
async def public_platform_status(cafe_slug: Optional[str] = Query(None, max_length=80), db=Depends(get_database)):
    """
    Lets the diner app show a banner when the platform has paused ordering or the AI waiter. With a cafe_slug the
    AI waiter flag also follows that restaurant's plan and its monthly AI reply limit.
    """
    s = await get_platform_settings(db)
    ai = bool(s["ai_waiter_enabled"] and settings.ai_configured)
    if ai and cafe_slug:
        cafe = await db.cafes.find_one({"slug": cafe_slug.strip().lower()}, {"_id": 1})
        if cafe:
            ai = (await ai_waiter_state(db, str(cafe["_id"])))["available"]
    return {
        "platform_name": s["platform_name"],
        "ordering_paused": s["emergency_pause_orders"],
        "ai_waiter_enabled": ai,
    }


# ----------------------------------------------------------------------------- settings

@router.get("/admin/settings", response_model=PlatformSettings)
async def get_settings(current_user: StaffUserResponse = Depends(require_admin("settings.view")), db=Depends(get_database)):
    return PlatformSettings(**await get_platform_settings(db))


@router.put("/admin/settings", response_model=PlatformSettings)
async def save_settings(
    updates: PlatformSettingsUpdate,
    current_user: StaffUserResponse = Depends(require_admin("settings.manage")),
    db=Depends(get_database),
):
    changes = updates.model_dump(exclude_unset=True)
    from app.modules.billing import gst

    if changes.get("billing_gstin"):
        changes["billing_gstin"] = changes["billing_gstin"].strip().upper()
        if not gst.valid_gstin(changes["billing_gstin"]):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The platform GSTIN does not look right.")
        changes["billing_state_code"] = changes["billing_gstin"][:2]
    if changes.get("billing_state_code") and changes["billing_state_code"] not in gst.STATES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown GST state code.")
    if "billing_trial_plan" in changes:
        changes["billing_trial_plan"] = changes["billing_trial_plan"].lower().strip()
        trial_plan = await get_plan_by_key(db, changes["billing_trial_plan"])
        if not trial_plan or not trial_plan.get("price_monthly_paise"):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The trial plan must be an existing paid plan.")
    saved = await update_platform_settings(db, changes, current_user.id)
    await audit(db, current_user, "platform.settings", "settings", "global", changes)
    return PlatformSettings(**saved)


# ----------------------------------------------------------------------------- plans

@router.get("/admin/plans/features")
async def plan_features(current_user: StaffUserResponse = Depends(require_admin("plans.view"))):
    """What a plan can include, for the Plans editor."""
    return [{"key": k, **v} for k, v in FEATURES.items()]


@router.get("/admin/plans", response_model=List[PlanResponse])
async def get_plans(current_user: StaffUserResponse = Depends(require_admin("plans.view")), db=Depends(get_database)):
    return await list_plans(db)


@router.patch("/admin/plans/{plan_id}", response_model=PlanResponse)
async def update_plan(
    plan_id: str,
    updates: PlanUpdate,
    current_user: StaffUserResponse = Depends(require_admin("plans.manage")),
    db=Depends(get_database),
):
    changes = updates.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No fields provided for update")
    if "price_monthly" in changes:
        changes["price_monthly_paise"] = int(round(changes.pop("price_monthly") * 100))
    if "entitlements" in changes:
        clean: Dict[str, Any] = {}
        for key, value in (changes.pop("entitlements") or {}).items():
            meta = FEATURES.get(key)
            if not meta:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Unknown plan feature '{key}'")
            if meta["type"] == "bool":
                clean[key] = bool(value)
            else:
                try:
                    clean[key] = max(0, int(value))
                except (TypeError, ValueError):
                    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"'{meta['label']}' needs a whole number (0 = no limit)")
        if "max_tables" in clean:
            changes["max_tables"] = clean.pop("max_tables") or 1000  # the plan field; 0 (no limit) is stored as a high cap
        for key, value in clean.items():
            changes[f"entitlements.{key}"] = value
    changes["updated_at"] = datetime.now(timezone.utc)

    updated = await db.plans.find_one_and_update({"_id": plan_id}, {"$set": changes}, return_document=ReturnDocument.AFTER)
    if not updated:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Plan not found")
    invalidate_entitlements()
    await audit(db, current_user, "plan.update", "plan", plan_id, {k: v for k, v in changes.items() if k != "updated_at"})
    analytics.reset_overview_cache()
    counts = await plan_cafe_counts(db)
    return serialize_plan(updated, counts.get(updated.get("key"), 0))


# ----------------------------------------------------------------------------- settlements

@router.get("/admin/settlements", response_model=List[SettlementResponse])
async def list_settlements(
    status_filter: Optional[str] = Query(None, alias="status", pattern="^(pending|settled|all)$"),
    cafe_id: Optional[str] = Query(None),
    period: Optional[str] = Query(None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$"),
    limit: int = Query(200, ge=1, le=500),
    refresh: bool = Query(False, description="Recompute immediately instead of using the short-lived refresh throttle"),
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN, admin_permission="finance.view")),
    db=Depends(get_database),
):
    """Per-cafe monthly payouts; the current and previous month are refreshed on read (throttled)."""
    now = current_period()
    await ensure_settlements(db, [previous_period(now), now], force=refresh and current_user.role == UserRole.PLATFORM_ADMIN)

    query: Dict[str, Any] = {}
    scope = resolve_scope(current_user, cafe_id)
    if scope:
        query["cafe_id"] = scope
    if status_filter and status_filter != "all":
        query["status"] = status_filter
    if period:
        query["period"] = period
    rows = await db.settlements.find(query).sort([("period", -1), ("net_payable_paise", -1)]).limit(limit).to_list(length=limit)
    return [SettlementResponse(**serialize_settlement(r)) for r in rows]


@router.post("/admin/settlements/generate", response_model=List[SettlementResponse])
async def generate_settlements(
    data: SettlementGenerateRequest,
    current_user: StaffUserResponse = Depends(require_admin("payments.manage")),
    db=Depends(get_database),
):
    """Backfills (or refreshes pending) settlements for any month, e.g. 2026-09."""
    period = data.period or previous_period(current_period())
    await ensure_settlements(db, [period], force=True)
    rows = await db.settlements.find({"period": period}).to_list(length=1000)
    return [SettlementResponse(**serialize_settlement(r)) for r in rows]


@router.post("/admin/settlements/{settlement_id}/settle", response_model=SettlementResponse)
async def settle(
    settlement_id: str,
    data: SettleRequest,
    current_user: StaffUserResponse = Depends(require_admin("payments.manage")),
    db=Depends(get_database),
):
    row = await db.settlements.find_one({"_id": oid(settlement_id)}, {"payout_method": 1, "transfers_failed": 1, "status": 1})
    if row and row.get("payout_method") == "razorpay_route" and not row.get("transfers_failed") and row.get("status") != "settled":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Razorpay Route pays this restaurant automatically. Record a manual payout only for transfers that failed.",
        )
    try:
        settled = await settle_settlement(db, settlement_id, data.utr, current_user)
    except DuplicateKeyError:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This UTR has already been used for another payout")
    if not settled:
        if not await db.settlements.find_one({"_id": oid(settlement_id)}, {"_id": 1}):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Settlement not found")
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This settlement has already been paid out")
    await audit(db, current_user, "settlement.settle", "settlement", settlement_id, {"utr": data.utr, "net_payable_paise": settled.get("net_payable_paise")})
    analytics.reset_overview_cache()
    return SettlementResponse(**serialize_settlement(settled))


# ----------------------------------------------------------------------------- add-ons

def _addon_view(doc: Dict[str, Any]) -> AddonResponse:
    paise = int(doc.get("price_paise", 0))
    return AddonResponse(
        id=str(doc["_id"]), name=doc["name"], category=doc.get("category", "General"),
        price=rupees(paise), price_paise=paise, is_veg=doc.get("is_veg", True), in_stock=doc.get("in_stock", True),
    )


@router.get("/admin/addons", response_model=List[AddonResponse])
async def list_addons(current_user: StaffUserResponse = Depends(require_admin("catalog.view")), db=Depends(get_database)):
    rows = await db.addons.find({}).sort("created_at", -1).to_list(length=1000)
    return [_addon_view(r) for r in rows]


@router.post("/admin/addons", response_model=AddonResponse, status_code=status.HTTP_201_CREATED)
async def create_addon(
    data: AddonCreate,
    current_user: StaffUserResponse = Depends(require_admin("catalog.manage")),
    db=Depends(get_database),
):
    doc = {
        "name": data.name.strip(), "name_lower": data.name.strip().lower(), "category": data.category.strip(),
        "price_paise": int(round(data.price * 100)), "is_veg": data.is_veg, "in_stock": True,
        "created_at": datetime.now(timezone.utc),
    }
    try:
        result = await db.addons.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Add-on '{data.name.strip()}' already exists")
    doc["_id"] = result.inserted_id
    return _addon_view(doc)


@router.patch("/admin/addons/{addon_id}", response_model=AddonResponse)
async def update_addon(
    addon_id: str,
    updates: AddonUpdate,
    current_user: StaffUserResponse = Depends(require_admin("catalog.manage")),
    db=Depends(get_database),
):
    changes = updates.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No fields provided for update")
    if "price" in changes:
        changes["price_paise"] = int(round(changes.pop("price") * 100))
    if "name" in changes:
        changes["name"] = changes["name"].strip()
        changes["name_lower"] = changes["name"].lower()
    try:
        updated = await db.addons.find_one_and_update({"_id": oid(addon_id)}, {"$set": changes}, return_document=ReturnDocument.AFTER)
    except DuplicateKeyError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Another add-on already uses that name")
    if not updated:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Add-on not found")
    return _addon_view(updated)


@router.delete("/admin/addons/{addon_id}")
async def delete_addon(addon_id: str, current_user: StaffUserResponse = Depends(require_admin("catalog.manage")), db=Depends(get_database)):
    result = await db.addons.delete_one({"_id": oid(addon_id)})
    if not result.deleted_count:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Add-on not found")
    return {"deleted": True, "addon_id": addon_id}


# ----------------------------------------------------------------------------- platform categories

DEFAULT_CATEGORIES = [
    ("Burgers", "🍔"), ("Pizzas", "🍕"), ("Rolls & Wraps", "🌯"), ("Beverages & Shakes", "🥤"),
    ("Appetizers & Fries", "🍟"), ("Desserts", "🍰"), ("Continental Mains", "🍲"),
]


@router.get("/admin/categories", response_model=List[PlatformCategoryResponse])
async def list_categories(current_user: StaffUserResponse = Depends(require_admin("catalog.view")), db=Depends(get_database)):
    if not await db.platform_categories.count_documents({}):
        for name, icon in DEFAULT_CATEGORIES:
            try:
                await db.platform_categories.insert_one({
                    "name": name, "name_lower": name.lower(), "icon": icon, "status": "active",
                    "created_at": datetime.now(timezone.utc),
                })
            except DuplicateKeyError:
                pass
    rows = await db.platform_categories.find({}).sort("created_at", 1).to_list(length=500)
    counts = {
        str(r["_id"]).lower(): int(r["n"])
        for r in await db.menu_items.aggregate([{"$group": {"_id": "$category", "n": {"$sum": 1}}}]).to_list(length=None)
        if r["_id"]
    }
    return [
        PlatformCategoryResponse(
            id=str(r["_id"]), name=r["name"], icon=r.get("icon", "🍽️"),
            itemCount=counts.get(r["name"].lower(), 0), status=r.get("status", "active"),
        )
        for r in rows
    ]


@router.post("/admin/categories", response_model=PlatformCategoryResponse, status_code=status.HTTP_201_CREATED)
async def create_category(
    data: PlatformCategoryCreate,
    current_user: StaffUserResponse = Depends(require_admin("catalog.manage")),
    db=Depends(get_database),
):
    name = data.name.strip()
    doc = {"name": name, "name_lower": name.lower(), "icon": data.icon, "status": "active", "created_at": datetime.now(timezone.utc)}
    try:
        result = await db.platform_categories.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Category '{name}' already exists")
    return PlatformCategoryResponse(id=str(result.inserted_id), name=name, icon=data.icon, itemCount=0)


@router.delete("/admin/categories/{category_id}")
async def delete_category(category_id: str, current_user: StaffUserResponse = Depends(require_admin("catalog.manage")), db=Depends(get_database)):
    result = await db.platform_categories.delete_one({"_id": oid(category_id)})
    if not result.deleted_count:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found")
    return {"deleted": True, "category_id": category_id}


# ----------------------------------------------------------------------------- AI waiter telemetry

@router.get("/admin/ai-logs", response_model=List[AiLogResponse])
async def list_ai_logs(
    cafe_id: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=200),
    current_user: StaffUserResponse = Depends(require_admin("ai.view")),
    db=Depends(get_database),
):
    query = {"cafe_id": cafe_id} if cafe_id else {}
    rows = await db.ai_conversations.find(query).sort("created_at", -1).limit(limit).to_list(length=limit)
    cafe_ids = list({r["cafe_id"] for r in rows})
    cafes = await db.cafes.find({"_id": {"$in": [oid(c) for c in cafe_ids]}}, {"name": 1}).to_list(length=len(cafe_ids) or 1)
    names = {str(c["_id"]): c.get("name", "") for c in cafes}
    return [
        AiLogResponse(
            id=str(r["_id"]), cafe_id=r["cafe_id"], cafe_name=names.get(r["cafe_id"], ""),
            table_number=str(r.get("table_number", "")), timestamp=r["created_at"],
            customer_query=r.get("customer_query", ""), ai_response=r.get("ai_response", ""),
            items_recommended=r.get("items_recommended", []), converted_to_order=bool(r.get("converted_to_order")),
            order_id=r.get("order_id"), order_value_paise=int(r.get("order_value_paise", 0)),
            latency_ms=int(r.get("latency_ms", 0)),
        )
        for r in rows
    ]


@router.get("/admin/ai-logs/summary", response_model=AiSummaryResponse)
async def ai_logs_summary(
    cafe_id: Optional[str] = Query(None),
    current_user: StaffUserResponse = Depends(require_admin("ai.view")),
    db=Depends(get_database),
):
    match = {"cafe_id": cafe_id} if cafe_id else {}
    rows = await db.ai_conversations.aggregate([
        {"$match": match},
        {"$group": {
            "_id": None,
            "chats": {"$sum": 1},
            "converted": {"$sum": {"$cond": [{"$eq": ["$converted_to_order", True]}, 1, 0]}},
            "value": {"$sum": {"$cond": [{"$eq": ["$converted_to_order", True]}, "$order_value_paise", 0]}},
            "latency": {"$avg": "$latency_ms"},
        }},
    ]).to_list(length=1)
    if not rows:
        return AiSummaryResponse()
    r = rows[0]
    chats, converted = int(r["chats"]), int(r["converted"])
    return AiSummaryResponse(
        chats=chats, converted=converted,
        conversion_pct=round(converted * 100 / chats, 1) if chats else 0.0,
        order_value_paise=int(r["value"]), avg_latency_ms=int(r.get("latency") or 0),
    )


# ----------------------------------------------------------------------------- food moderation (platform admin)

class AdminFoodCreate(BaseModel):
    cafe_id: str
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    category: str = Field(min_length=1, max_length=80)
    price: float = Field(ge=0, le=100000)
    is_veg: bool = True
    image_url: Optional[str] = Field(default=None, max_length=500)
    is_available: bool = True


class AdminFoodUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=500)
    category: Optional[str] = Field(default=None, min_length=1, max_length=80)
    price: Optional[float] = Field(default=None, ge=0, le=100000)
    is_veg: Optional[bool] = None
    image_url: Optional[str] = Field(default=None, max_length=500)
    is_available: Optional[bool] = None
    status: Optional[str] = Field(default=None, pattern="^(approved|rejected|pending_approval|draft)$")


def _food_view(doc: Dict[str, Any], cafe_name: str = "", orders_count: int = 0) -> Dict[str, Any]:
    item = normalize_item(doc)
    return {
        "id": item["id"],
        "name": item["name"],
        "description": item.get("description", ""),
        "cafe_id": item.get("cafe_id", ""),
        "cafe_name": cafe_name,
        "category": item.get("category", ""),
        "price": rupees(item.get("price_paise", 0)),
        "price_paise": item.get("price_paise", 0),
        "is_veg": is_veg(item),
        "image_url": item.get("image_url"),
        "is_available": item.get("is_available", True),
        "status": FOOD_STATUS_FROM_DB.get(item.get("status", "published"), "approved"),
        "badges": ["Popular"] if item.get("is_promoted") else [],
        "orders_count": orders_count,
    }


async def _foods_with_context(db, docs: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    if not docs:
        return []
    cafe_ids = list({d["cafe_id"] for d in docs})
    cafes = await db.cafes.find({"_id": {"$in": [oid(c) for c in cafe_ids]}}, {"name": 1}).to_list(length=len(cafe_ids))
    names = {str(c["_id"]): c.get("name", "") for c in cafes}
    item_ids = [str(d["_id"]) for d in docs]
    sold = {
        r["_id"]: int(r["qty"])
        for r in await db.orders.aggregate([
            {"$match": {"cafe_id": {"$in": cafe_ids}, "items.item_id": {"$in": item_ids}, "order_status": {"$nin": ["cancelled", "expired"]}}},
            {"$unwind": "$items"},
            {"$match": {"items.item_id": {"$in": item_ids}}},
            {"$group": {"_id": "$items.item_id", "qty": {"$sum": "$items.quantity"}}},
        ]).to_list(length=None)
    }
    return [_food_view(d, names.get(d["cafe_id"], ""), sold.get(str(d["_id"]), 0)) for d in docs]


@router.get("/admin/foods")
async def list_foods(
    cafe_id: Optional[str] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status", pattern="^(approved|rejected|pending_approval|draft|all)$"),
    q: Optional[str] = Query(None, max_length=60),
    limit: int = Query(200, ge=1, le=500),
    current_user: StaffUserResponse = Depends(require_admin("catalog.view")),
    db=Depends(get_database),
):
    query: Dict[str, Any] = {}
    if cafe_id:
        query["cafe_id"] = cafe_id
    if status_filter and status_filter != "all":
        query["status"] = FOOD_STATUS_TO_DB[status_filter]
    if q:
        query["name"] = {"$regex": re.escape(q.strip()), "$options": "i"}
    docs = await db.menu_items.find(query).sort("created_at", -1).limit(limit).to_list(length=limit)
    return await _foods_with_context(db, docs)


@router.post("/admin/foods", status_code=status.HTTP_201_CREATED)
async def create_food(
    data: AdminFoodCreate,
    current_user: StaffUserResponse = Depends(require_admin("catalog.manage")),
    db=Depends(get_database),
):
    if not await CafeRepository(db).get_by_id(data.cafe_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")
    repo = MenuRepository(db)
    item_id = await repo.create_item(data.cafe_id, {
        "name": data.name.strip(), "description": data.description, "category": data.category.strip(),
        "price_paise": int(round(data.price * 100)), "is_available": data.is_available, "is_promoted": False,
        "dietary_tags": ["veg"] if data.is_veg else ["non-veg"], "add_ons": [], "image_url": data.image_url,
        "status": "published",
    })
    await CafeRepository(db).bump_cache_version(data.cafe_id)
    return (await _foods_with_context(db, [await repo.get_item(data.cafe_id, item_id)]))[0]


async def _load_food(db, food_id: str) -> Dict[str, Any]:
    doc = await db.menu_items.find_one({"_id": oid(food_id)})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Food item not found")
    return doc


@router.patch("/admin/foods/{food_id}")
async def update_food(
    food_id: str,
    updates: AdminFoodUpdate,
    current_user: StaffUserResponse = Depends(require_admin("catalog.manage")),
    db=Depends(get_database),
):
    doc = await _load_food(db, food_id)
    changes = updates.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No fields provided for update")
    if "price" in changes:
        changes["price_paise"] = int(round(changes.pop("price") * 100))
    if "is_veg" in changes:
        tags = [t for t in doc.get("dietary_tags", []) if t not in ("veg", "non-veg")]
        changes["dietary_tags"] = tags + (["veg"] if changes.pop("is_veg") else ["non-veg"])
        changes["dietary"] = None
    if "status" in changes:
        changes["status"] = FOOD_STATUS_TO_DB[changes["status"]]
    changes["updated_at"] = datetime.now(timezone.utc)
    updated = await db.menu_items.find_one_and_update({"_id": doc["_id"]}, {"$set": changes}, return_document=ReturnDocument.AFTER)
    await CafeRepository(db).bump_cache_version(doc["cafe_id"])
    return (await _foods_with_context(db, [updated]))[0]


async def _moderate_food(db, actor: StaffUserResponse, food_id: str, target: str) -> Dict[str, Any]:
    doc = await _load_food(db, food_id)
    updated = await db.menu_items.find_one_and_update(
        {"_id": doc["_id"]},
        {"$set": {"status": FOOD_STATUS_TO_DB[target], "moderated_by": actor.email, "updated_at": datetime.now(timezone.utc)}},
        return_document=ReturnDocument.AFTER,
    )
    await CafeRepository(db).bump_cache_version(doc["cafe_id"])
    await audit(db, actor, f"food.{target}", "menu_item", food_id)
    return (await _foods_with_context(db, [updated]))[0]


@router.post("/admin/foods/{food_id}/approve")
async def approve_food(food_id: str, current_user: StaffUserResponse = Depends(require_admin("catalog.manage")), db=Depends(get_database)):
    return await _moderate_food(db, current_user, food_id, "approved")


@router.post("/admin/foods/{food_id}/reject")
async def reject_food(food_id: str, current_user: StaffUserResponse = Depends(require_admin("catalog.manage")), db=Depends(get_database)):
    return await _moderate_food(db, current_user, food_id, "rejected")


@router.delete("/admin/foods/{food_id}")
async def delete_food(food_id: str, current_user: StaffUserResponse = Depends(require_admin("catalog.manage")), db=Depends(get_database)):
    doc = await _load_food(db, food_id)
    await db.menu_items.delete_one({"_id": doc["_id"]})
    await CafeRepository(db).bump_cache_version(doc["cafe_id"])
    return {"deleted": True, "food_id": food_id}


# ----------------------------------------------------------------------------- audit trail

@router.get("/admin/audit-logs")
async def list_audit_logs(
    action: Optional[str] = Query(None, max_length=60, description="Action prefix, e.g. 'cafe.' or 'settlement.settle'"),
    target_type: Optional[str] = Query(None, max_length=30),
    actor: Optional[str] = Query(None, max_length=120, description="Actor email contains"),
    before: Optional[datetime] = Query(None, description="Cursor: only entries older than this timestamp"),
    limit: int = Query(50, ge=1, le=200),
    current_user: StaffUserResponse = Depends(require_admin("audit.view")),
    db=Depends(get_database),
):
    """Newest-first record of sensitive admin and owner actions. Page with `before` = last row's created_at."""
    query: Dict[str, Any] = {}
    if action:
        query["action"] = {"$regex": "^" + re.escape(action.strip()), "$options": "i"}
    if target_type:
        query["target_type"] = target_type.strip()
    if actor:
        query["actor_email"] = {"$regex": re.escape(actor.strip()), "$options": "i"}
    if before:
        query["created_at"] = {"$lt": before}
    rows = await db.audit_logs.find(query).sort("created_at", -1).limit(limit + 1).to_list(length=limit + 1)
    return {
        "entries": [
            {
                "id": str(r["_id"]), "actor_email": r.get("actor_email"), "actor_role": r.get("actor_role"),
                "action": r.get("action"), "target_type": r.get("target_type"), "target_id": r.get("target_id"),
                "meta": r.get("meta", {}), "created_at": r.get("created_at"),
            }
            for r in rows[:limit]
        ],
        "has_more": len(rows) > limit,
    }
