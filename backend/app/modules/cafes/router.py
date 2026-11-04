from datetime import datetime, timezone
from typing import Any, Dict, List
from fastapi import APIRouter, Depends, HTTPException, status
from app.database import get_database
from app.modules.auth_tenancy.dependencies import get_current_user, require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.cafes.models import CafeResponse, CafeUpdate, TableCreate, TableResponse
from app.modules.cafes.public import table_qr_url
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
    if current_user.role == UserRole.STAFF and not set(update_data) <= STAFF_EDITABLE_FIELDS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the owner can change these settings",
        )

    if "storefront" in update_data:
        # Saving the look publishes it: every table link and QR reads it live, so record when that happened.
        update_data["storefront_updated_at"] = datetime.now(timezone.utc)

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

    limit = await table_limit_for_plan(db, cafe.get("plan"))
    if limit is not None and await repo.count(current_user.cafe_id) >= limit:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Your plan allows up to {limit} tables. Upgrade your plan to add more.",
        )

    payload = data.model_dump()
    payload["number"] = number
    table_id = await repo.create_table(current_user.cafe_id, payload)
    table_doc = await repo.find_by_id(current_user.cafe_id, table_id)
    return table_to_response(table_doc, cafe.get("slug", ""))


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
