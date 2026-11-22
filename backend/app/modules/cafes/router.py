from datetime import datetime, timezone
from typing import Any, Dict, List
from fastapi import APIRouter, Depends, HTTPException, status
from app.modules.platform.entitlements import check_count, gate, plan_snapshot
from app.database import get_database
from app.modules.auth_tenancy.dependencies import get_current_user, require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.cafes.hours import legacy_label, ordering_state
from app.modules.cafes.models import CafeResponse, CafeUpdate, TableBulkCreate, TableCreate, TableResponse
from app.modules.cafes.public import table_qr_url
from app.modules.billing.service import billing_summary
from app.modules.cafes.repository import CafeRepository, TableRepository
from app.modules.platform.service import table_limit_for_plan

router = APIRouter(prefix="/v1", tags=["Cafes & Tables"])

# Floor staff may pause/resume incoming orders from the board, but nothing else.
STAFF_EDITABLE_FIELDS = {"is_accepting_orders"}


async def cafe_to_response(db, cafe: Dict[str, Any]) -> CafeResponse:
    """Includes the plan's table limit so the panel can explain it before a create is refused."""
    data = dict(cafe)
    data["id"] = str(cafe["_id"])
    data["table_limit"] = await table_limit_for_plan(db, cafe.get("plan"))
    data["ordering_state"] = ordering_state(cafe)
    data["billing"] = billing_summary(cafe)
    data["plan_info"] = await plan_snapshot(db, data["id"])
    return CafeResponse(**data)


def table_to_response(table: Dict[str, Any], slug: str) -> TableResponse:
    table = dict(table)
    table["id"] = str(table["_id"])
    table["qr_url"] = table_qr_url(slug, table.get("number"))
    return TableResponse(**table)


@router.get("/cafes/me", response_model=CafeResponse)
async def get_my_cafe(
    current_user: StaffUserResponse = Depends(get_current_user),
    db=Depends(get_database),
):
    repo = CafeRepository(db)
    cafe = await repo.get_by_id(current_user.cafe_id)
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")
    return await cafe_to_response(db, cafe)


@router.patch("/cafes/settings", response_model=CafeResponse)
async def update_cafe_settings(
    updates: CafeUpdate,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.STAFF)),
    db=Depends(get_database),
):
    repo = CafeRepository(db)
    update_data = updates.model_dump(mode="json", exclude_unset=True)
    if not update_data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No fields provided for update")
    if "storefront" in update_data:
        await gate(db, current_user, "storefront_design", "Designing your own storefront")
    if (update_data.get("daily_brief") or {}).get("enabled"):
        await gate(db, current_user, "whatsapp_daily_report", "The daily report on WhatsApp")
    if current_user.role == UserRole.STAFF and not set(update_data) <= STAFF_EDITABLE_FIELDS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the owner can change these settings",
        )
    if current_user.role == UserRole.STAFF and "pause_ordering" not in (current_user.permissions or []):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You don't have access to Pause ordering. Ask the owner to give you access in Staff.",
        )

    if update_data.get("food_type") == "veg":
        # Pure veg is a promise to guests: no non-veg or egg dish may be on the menu.
        from app.modules.menu.serializers import food_type as dish_food_type

        docs = await db.menu_items.find({"cafe_id": current_user.cafe_id}, {"name": 1, "dietary_tags": 1, "dietary": 1}).to_list(length=1000)
        not_veg = [d.get("name") or "A dish" for d in docs if dish_food_type(d) != "veg"]
        if not_veg:
            names = ", ".join(not_veg[:5]) + (f" and {len(not_veg) - 5} more" if len(not_veg) > 5 else "")
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"{len(not_veg)} dish{'es are' if len(not_veg) > 1 else ' is'} marked non-veg or egg: {names}. "
                       "Mark them veg or delete them, then choose Pure veg.",
            )

    if update_data.get("ordering_hours"):
        # Keep the old display text (shown on the diner menu) in step with the hours that are enforced.
        update_data["opening_time"] = legacy_label(update_data["ordering_hours"]["open"])
        update_data["closing_time"] = legacy_label(update_data["ordering_hours"]["close"])

    if "storefront" in update_data:
        # Saving the look publishes it: every table link and QR reads it live, so record when that happened.
        update_data["storefront_updated_at"] = datetime.now(timezone.utc)
        # One logo: the storefront's logo field and the profile logo are the same picture.
        if "logo_url" in (update_data["storefront"] or {}):
            update_data["logo_url"] = update_data["storefront"]["logo_url"]
    elif "logo_url" in update_data:
        update_data["storefront.logo_url"] = update_data["logo_url"]

    if not await repo.update(current_user.cafe_id, update_data):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")

    return await cafe_to_response(db, await repo.get_by_id(current_user.cafe_id))


@router.post("/tables", response_model=TableResponse)
async def create_table(
    data: TableCreate,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.STAFF)),
    db=Depends(get_database),
):
    cafe = await CafeRepository(db).get_by_id(current_user.cafe_id)
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")

    repo = TableRepository(db)
    number = data.number.strip()
    if await repo.get_by_number(current_user.cafe_id, number):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Table number '{number}' already exists",
        )

    if data.is_active:
        active = await db.tables.count_documents({"cafe_id": current_user.cafe_id, "is_active": {"$ne": False}})
        await check_count(db, current_user.cafe_id, "max_tables", active, 1, "active tables")

    payload = data.model_dump()
    payload["number"] = number
    table_id = await repo.create_table(current_user.cafe_id, payload)
    table_doc = await repo.find_by_id(current_user.cafe_id, table_id)
    return table_to_response(table_doc, cafe.get("slug", ""))


@router.post("/tables/bulk", response_model=List[TableResponse])
async def create_tables_bulk(
    data: TableBulkCreate,
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.STAFF)),
    db=Depends(get_database),
):
    """The restaurant says how many tables it has; each gets the next free number and its own QR code."""
    cafe = await CafeRepository(db).get_by_id(current_user.cafe_id)
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")

    repo = TableRepository(db)
    existing = await repo.find_all(current_user.cafe_id, limit=1000)
    active = sum(1 for t in existing if t.get("is_active", True))
    await check_count(db, current_user.cafe_id, "max_tables", active, data.count, "active tables")

    taken = {str(t.get("number", "")).strip().lower() for t in existing}
    numbers = [int(n) for n in taken if n.isdigit()]
    next_number = max(numbers) + 1 if numbers else 1
    created = []
    while len(created) < data.count:
        number = str(next_number)
        next_number += 1
        if number in taken:
            continue
        table_id = await repo.create_table(current_user.cafe_id, {
            "number": number, "name": None, "capacity": data.capacity, "is_active": True,
        })
        created.append(await repo.find_by_id(current_user.cafe_id, table_id))

    await CafeRepository(db).update(current_user.cafe_id, {"tables_count": len(existing) + len(created)})
    return [table_to_response(t, cafe.get("slug", "")) for t in created]


@router.get("/tables", response_model=List[TableResponse])
async def list_tables(
    current_user: StaffUserResponse = Depends(get_current_user),
    db=Depends(get_database),
):
    cafe = await CafeRepository(db).get_by_id(current_user.cafe_id)
    slug = cafe.get("slug", "") if cafe else ""
    tables = await TableRepository(db).find_all(current_user.cafe_id, limit=500)
    # Numeric-aware ordering so "10" follows "9" rather than "1".
    tables.sort(key=lambda t: (not str(t.get("number", "")).isdigit(), int(t["number"]) if str(t.get("number", "")).isdigit() else 0, str(t.get("number", ""))))
    return [table_to_response(t, slug) for t in tables]
