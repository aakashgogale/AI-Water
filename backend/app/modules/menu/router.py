import re
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from bson import ObjectId
from pymongo.errors import DuplicateKeyError
from app.modules.platform.entitlements import feature_enabled, gate
from app.database import get_database
from app.modules.auth_tenancy.dependencies import get_customer_session, require_roles
from app.modules.auth_tenancy.models import CustomerSessionInfo, StaffUserResponse, UserRole
from app.modules.cafes.public import public_charges, public_storefront, resolve_public_cafe
from app.modules.cafes.repository import CafeRepository
from app.modules.cafes.upi import cafe_upi_id
from app.modules.menu.models import (
    DealCreate,
    DealResponse,
    MenuCategoryCreate,
    MenuCategoryResponse,
    MenuItemCreate,
    MenuItemResponse,
    MenuItemUpdate,
)
from app.modules.cafes.hours import ordering_state, unorderable_sections
from app.modules.menu.stock import apply_daily_restock, today_ist, tomorrow_ist
from app.modules.menu.repository import DealRepository, MenuCategoryRepository, MenuRepository
from app.modules.menu.serializers import normalize_doc_id, normalize_item, normalize_public_item
from app.modules.menu.suggestions import suggest_for_cart
from app.modules.menu import combos as combo_rules
from app.modules.platform.service import get_platform_settings

router = APIRouter(prefix="/v1", tags=["Menu & Deals"])


@router.get("/public/menu")
async def get_public_menu(
    cafe_slug: Optional[str] = Query(None, max_length=80, description="Cafe slug identifier"),
    cafe_id: Optional[str] = Query(None, max_length=64, description="Cafe ID identifier"),
    db=Depends(get_database),
):
    """Public menu for diner mobile web: the cafe's active categories, published items and live deals."""
    cafe = await resolve_public_cafe(db, cafe_slug, cafe_id)
    cid = str(cafe["_id"])

    await apply_daily_restock(db, cid)
    items = await MenuRepository(db).get_published_menu(cid)
    categories = await MenuCategoryRepository(db).get_categories(cid)
    deals = await DealRepository(db).get_active_deals(cid)
    # Switched-off sections and sections outside their time slot (breakfast at night) are not offered.
    hidden = await unorderable_sections(db, cid)
    items = [i for i in items if (i.get("category") or "").strip().lower() not in hidden]
    # Combos: only while the plan has them and the restaurant has them on; each one says what is inside.
    combos_on = await combo_rules.combos_active(db, cid, cafe)
    if not combos_on:
        items = [i for i in items if not combo_rules.is_combo(i)]
    components = await combo_rules.load_components(db, cid, items)
    categories = [c for c in categories if (c.get("name") or "").strip().lower() not in hidden]
    state = ordering_state(cafe)

    return {
        "cafe_id": cid,
        "cafe_name": cafe.get("name"),
        "cafe_slug": cafe.get("slug"),
        "is_accepting_orders": state["open"],
        "ordering": public_ordering(state),
        "tagline": cafe.get("tagline"),
        "storefront": public_storefront(cafe, custom=await feature_enabled(db, str(cafe["_id"]), "storefront_design")),
        "charges": public_charges(cafe),
        # Pay-by-UPI needs the restaurant's UPI ID; without one the diner is not offered UPI.
        "payments": _payment_options(cafe, await get_platform_settings(db)),
        "categories": [normalize_doc_id(c) for c in categories],
        "items": [public_menu_item(i, components) for i in items],
        "deals": [normalize_doc_id(d) for d in deals],
        "combos_enabled": combos_on,
    }


def public_menu_item(doc, components):
    """A dish as the diner app gets it; a combo also lists its dishes and choices, and is sold out with them."""
    item = normalize_public_item(doc)
    if combo_rules.is_combo(doc):
        item["combo"] = combo_rules.public_combo(doc, components)
        if combo_rules.combo_problem(doc, components):
            item["is_available"] = False
    item.pop("combo_items", None)
    item.pop("combo_choices", None)
    return item


async def _check_pure_veg(db, cafe_id, doc, current=None):
    """A pure veg restaurant cannot add a non-veg or egg dish (a combo's type follows its dishes)."""
    if "dietary_tags" not in doc:
        return
    from app.modules.cafes.public import cafe_food_type
    from app.modules.menu.serializers import food_type as dish_food_type

    if cafe_food_type(await CafeRepository(db).get_by_id(cafe_id)) != "veg":
        return
    if dish_food_type({"dietary_tags": doc.get("dietary_tags") or []}) != "veg":
        name = doc.get("name") or (current or {}).get("name") or "This dish"
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Your restaurant is set to Pure veg, so '{name}' can't be non-veg or egg. "
                   "Change the restaurant type in Settings if you now serve non-veg.",
        )


async def _combo_fields(db, current_user, doc, current=None):
    """Checks a combo being saved (plan, the restaurant's switch, its dishes) and returns the fields to store."""
    wants_combo = doc.get("is_combo") if "is_combo" in doc else bool((current or {}).get("is_combo"))
    if not wants_combo:
        if doc.get("is_combo") is False:
            doc["combo_items"], doc["combo_choices"] = [], []
        return doc
    if not {"is_combo", "combo_items", "combo_choices"} & set(doc):
        # Only the food type changed: it still follows the dishes inside (a broken combo keeps what was sent).
        if "dietary_tags" in doc:
            try:
                return await combo_rules.prepare_combo_fields(db, current_user.cafe_id, doc, current)
            except ValueError:
                return doc
        return doc
    await gate(db, current_user, "combos")
    cafe = await CafeRepository(db).get_by_id(current_user.cafe_id) or {}
    if cafe.get("combos_enabled", True) is False:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Combos are switched off for your restaurant. Turn them on in Settings to create or edit combos.",
        )
    try:
        return await combo_rules.prepare_combo_fields(db, current_user.cafe_id, doc, current)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


def _payment_options(cafe, platform):
    """
    How a diner may pay. Commission restaurants that are set up take online payments through the platform
    (the split pays the restaurant), so their own UPI ID is not offered; otherwise diners pay the restaurant
    directly by UPI when it has a UPI ID.
    """
    from app.modules.money.service import online_payments_ready, pay_first_active

    online = online_payments_ready(cafe, platform)
    return {
        "online": online,
        "upi": (not online) and bool(cafe_upi_id(cafe)),
        # Pay first: the diner pays now and the kitchen starts once it is confirmed, so cash and card are not offered.
        "pay_first": pay_first_active(cafe, platform),
    }


def public_ordering(state):
    """What the diner app shows: open or closed, the message, and when ordering reopens."""
    return {
        "open": state["open"],
        "reason": state["reason"],
        "message": state["message"],
        "next_open": state["next_open"].isoformat() if state.get("next_open") else None,
        "closes_at": state["closes_at"].isoformat() if state.get("closes_at") else None,
    }


def _ids(raw: str, cap: int) -> List[str]:
    return [i for i in (part.strip() for part in raw.split(",")) if i][:cap]


@router.get("/public/suggestions")
async def get_public_suggestions(
    cafe_slug: str = Query(..., min_length=1, max_length=80),
    cart: str = Query("", max_length=2000, description="Comma-separated ids of the dishes in the cart"),
    history: str = Query("", max_length=3000, description="Comma-separated ids of dishes this guest ordered before"),
    veg_only: bool = Query(False),
    limit: int = Query(8, ge=1, le=12),
    db=Depends(get_database),
):
    """'Complete your meal' dishes for the cart, each with the reason it is suggested."""
    cafe = await resolve_public_cafe(db, cafe_slug)
    items = await suggest_for_cart(db, str(cafe["_id"]), _ids(cart, 40), _ids(history, 80), veg_only, limit)
    return {"items": items}


@router.get("/menu")
async def get_menu(
    session: CustomerSessionInfo = Depends(get_customer_session),
    db=Depends(get_database),
):
    """Customer manual menu view (fallback). Shows published categories, items, and active deals."""
    items = await MenuRepository(db).get_published_menu(session.cafe_id)
    categories = await MenuCategoryRepository(db).get_categories(session.cafe_id)
    deals = await DealRepository(db).get_active_deals(session.cafe_id)

    return {
        "cafe_id": session.cafe_id,
        "table_number": session.table_number,
        "categories": [normalize_doc_id(c) for c in categories],
        "items": [normalize_item(i) for i in items],
        "deals": [normalize_doc_id(d) for d in deals],
    }


class DishMetaSuggestRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    category: Optional[str] = Field(default="", max_length=80)
    description: Optional[str] = Field(default="", max_length=500)
    food_type: Optional[str] = Field(default="", max_length=20)


@router.post("/menu/items/suggest-meta")
async def suggest_menu_item_meta(
    data: DishMetaSuggestRequest,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.STAFF)),
    db=Depends(get_database),
):
    """AI-assisted spice level and typical calorie estimate for one dish (reviewed by owner before saving)."""
    from app.modules.menu.ai_meta import suggest_dish_meta

    return await suggest_dish_meta(
        db=db,
        cafe_id=current_user.cafe_id,
        name=data.name,
        category=data.category or "",
        description=data.description or "",
        food_type=data.food_type or "",
    )


@router.get("/menu/combos/ideas")
async def get_combo_ideas(
    limit: int = Query(6, ge=1, le=12),
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.STAFF)),
    db=Depends(get_database),
):
    """Combo ideas from this restaurant's orders (dishes guests order together), each with a suggested price."""
    from app.modules.menu.combo_ideas import combo_ideas

    await gate(db, current_user, "combos")
    return await combo_ideas(db, current_user.cafe_id, limit)


@router.post("/menu/items", response_model=MenuItemResponse)
async def create_menu_item(
    data: MenuItemCreate,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.STAFF)),
    db=Depends(get_database),
):
    menu_repo = MenuRepository(db)
    doc = data.model_dump()
    doc["special_on"] = today_ist() if doc.pop("special_today", None) else None
    doc = await _combo_fields(db, current_user, doc)
    await _check_pure_veg(db, current_user.cafe_id, doc)
    await _check_code_free(db, current_user.cafe_id, doc.get("short_code"))
    try:
        item_id = await menu_repo.create_item(current_user.cafe_id, doc)
    except DuplicateKeyError:
        raise _code_taken(doc.get("short_code"))
    await CafeRepository(db).bump_cache_version(current_user.cafe_id)

    item_doc = await menu_repo.get_item(current_user.cafe_id, item_id)
    return MenuItemResponse(**normalize_item(item_doc))


@router.patch("/menu/items/{item_id}", response_model=MenuItemResponse)
async def update_menu_item(
    item_id: str,
    updates: MenuItemUpdate,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.STAFF)),
    db=Depends(get_database),
):
    menu_repo = MenuRepository(db)

    upd_dict = updates.model_dump(exclude_unset=True)
    if not upd_dict:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No update fields specified")
    if current_user.permissions is not None and "menu_edit" not in current_user.permissions \
            and not set(upd_dict) <= {"is_available", "sold_out_today"}:
        # A staff login trusted with "Mark dishes sold out" switches dishes in and out of stock, nothing more.
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="You can mark dishes sold out, but not edit them. Ask the owner for 'Edit the menu'.")
    if {"is_combo", "combo_items", "combo_choices", "dietary_tags"} & set(upd_dict):
        current = await menu_repo.get_item(current_user.cafe_id, item_id)
        if current is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Menu item not found")
        upd_dict = await _combo_fields(db, current_user, upd_dict, current)
        await _check_pure_veg(db, current_user.cafe_id, upd_dict, current)
    if "special_today" in upd_dict:
        upd_dict["special_on"] = today_ist() if upd_dict.pop("special_today") else None
    if "special_note" in upd_dict:
        upd_dict["special_note"] = (upd_dict["special_note"] or "").strip()
    if "is_available" in upd_dict or "sold_out_today" in upd_dict:
        # "Sold out today" switches the dish off until tomorrow; any other availability change is open-ended.
        today_only = bool(upd_dict.pop("sold_out_today", None))
        if today_only:
            upd_dict["is_available"] = False
        upd_dict["available_again_on"] = tomorrow_ist() if today_only else None
    if {"stock", "stock_daily", "track_stock"} & set(upd_dict):
        # A count typed today is today's count: the morning refill must not overwrite it until tomorrow.
        upd_dict["stock_reset_day"] = today_ist()
        if upd_dict.get("track_stock") and upd_dict.get("stock") is None:
            current = await menu_repo.get_item(current_user.cafe_id, item_id)
            if current is not None and current.get("stock") is None:
                upd_dict["stock"] = upd_dict.get("stock_daily") or 0

    clear_code = "short_code" in upd_dict and not upd_dict["short_code"]
    if clear_code:
        upd_dict.pop("short_code")
    elif upd_dict.get("short_code"):
        await _check_code_free(db, current_user.cafe_id, upd_dict["short_code"], item_id)
    try:
        updated = await menu_repo.update_item(current_user.cafe_id, item_id, upd_dict)
        if updated and clear_code:  # removed, not stored as empty (the unique index covers codes only)
            await db.menu_items.update_one({"_id": ObjectId(item_id) if ObjectId.is_valid(item_id) else item_id,
                                            "cafe_id": current_user.cafe_id}, {"$unset": {"short_code": ""}})
    except DuplicateKeyError:
        raise _code_taken(upd_dict.get("short_code"))
    if not updated:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Menu item not found")

    await CafeRepository(db).bump_cache_version(current_user.cafe_id)
    updated_doc = await menu_repo.get_item(current_user.cafe_id, item_id)
    return MenuItemResponse(**normalize_item(updated_doc))


async def _check_code_free(db, cafe_id: str, code, item_id=None) -> None:
    """409 when another dish of this restaurant already has `code` (the unique index also guards a same-moment race)."""
    if not code:
        return
    query = {"cafe_id": cafe_id, "short_code": code}
    if item_id:
        query["_id"] = {"$ne": ObjectId(item_id) if ObjectId.is_valid(item_id) else item_id}
    if await db.menu_items.find_one(query, {"_id": 1}):
        raise _code_taken(code)


def _code_taken(code) -> HTTPException:
    return HTTPException(status_code=status.HTTP_409_CONFLICT,
                         detail=f"Short code {code} is already used by another dish. Pick another one.")


@router.post("/menu/short-codes/auto")
async def auto_assign_short_codes(
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.STAFF)),
    db=Depends(get_database),
):
    """
    Gives every dish without a counter short code the next free number (1, 2, 3 ...), section by section in menu
    order. Codes already set are never changed, so running it again only fills dishes added since.
    """
    await gate(db, current_user, "pos_fast_billing")
    cafe_id = current_user.cafe_id
    sections = {c.get("name"): i for i, c in enumerate(
        await db.menu_categories.find({"cafe_id": cafe_id}, {"name": 1}).sort("sort_order", 1).to_list(500))}
    items = await db.menu_items.find({"cafe_id": cafe_id}, {"short_code": 1, "category": 1, "sort_order": 1, "name": 1}).to_list(10_000)
    taken = {str(i["short_code"]) for i in items if i.get("short_code")}
    missing = sorted((i for i in items if not i.get("short_code")),
                     key=lambda i: (sections.get(i.get("category"), 10_000), i.get("sort_order") or 0, (i.get("name") or "").lower()))
    assigned, number = 0, 0
    for item in missing:
        number += 1
        while str(number) in taken:
            number += 1
        try:
            res = await db.menu_items.update_one(
                {"_id": item["_id"], "cafe_id": cafe_id, "$or": [{"short_code": None}, {"short_code": {"$exists": False}}]},
                {"$set": {"short_code": str(number)}},
            )
        except DuplicateKeyError:  # someone typed this code meanwhile: skip it
            taken.add(str(number))
            continue
        if res.modified_count:
            taken.add(str(number))
            assigned += 1
    if assigned:
        await CafeRepository(db).bump_cache_version(cafe_id)
    return {"assigned": assigned, "dishes_with_codes": len(taken)}


@router.post("/menu/categories", response_model=MenuCategoryResponse)
async def create_category(
    data: MenuCategoryCreate,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.STAFF)),
    db=Depends(get_database),
):
    cat_repo = MenuCategoryRepository(db)
    cat_id = await cat_repo.create_category(current_user.cafe_id, data.model_dump())
    cat_doc = await cat_repo.find_by_id(current_user.cafe_id, cat_id)
    return MenuCategoryResponse(**normalize_doc_id(cat_doc))


@router.post("/menu/deals", response_model=DealResponse)
async def create_deal(
    data: DealCreate,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.STAFF)),
    db=Depends(get_database),
):
    await gate(db, current_user, "deals")
    deal_repo = DealRepository(db)
    try:
        deal_id = await deal_repo.insert_one(current_user.cafe_id, data.model_dump())
    except DuplicateKeyError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"A deal with code '{data.code}' already exists")
    deal_doc = await deal_repo.find_by_id(current_user.cafe_id, deal_id)
    return DealResponse(**normalize_doc_id(deal_doc))


@router.get("/public/cafe-info")
async def get_public_cafe_info(
    cafe_slug: str = Query(..., min_length=1, max_length=80),
    table_number: Optional[str] = Query(None, max_length=10),
    db=Depends(get_database),
):
    """What the diner welcome screen shows: the real cafe identity and whether the table in the link exists."""
    cafe = await resolve_public_cafe(db, cafe_slug)
    table_valid: Optional[bool] = None
    if table_number:
        table = await db.tables.find_one({"cafe_id": str(cafe["_id"]), "number": table_number.strip()}, {"is_active": 1})
        table_valid = bool(table and table.get("is_active", True))
    # Without a valid table (a restaurant-wide QR, or an old one), the guest picks from the real tables.
    tables = None
    if table_valid is not True:
        docs = await db.tables.find(
            {"cafe_id": str(cafe["_id"]), "is_active": {"$ne": False}}, {"number": 1, "name": 1}
        ).to_list(length=300)
        natural = lambda t: [int(p) if p.isdigit() else p.lower() for p in re.split(r"(\d+)", str(t.get("number", "")))]
        tables = [{"number": str(t["number"]), "name": t.get("name") or f"Table {t['number']}"} for t in sorted(docs, key=natural)]
    return {
        "cafe_name": cafe.get("name"),
        "cafe_slug": cafe.get("slug"),
        "tagline": cafe.get("tagline"),
        "cuisine": cafe.get("cuisine"),
        "is_accepting_orders": ordering_state(cafe)["open"],
        "ordering": public_ordering(ordering_state(cafe)),
        "table_number": table_number.strip() if table_number else None,
        "table_valid": table_valid,
        "tables": tables,
        "storefront": public_storefront(cafe, custom=await feature_enabled(db, str(cafe["_id"]), "storefront_design")),
    }
