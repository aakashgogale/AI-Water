from typing import List, Optional
from pydantic import BaseModel, Field
from fastapi import APIRouter, Depends, HTTPException, status

from app.database import get_database
from app.modules.admin.repository import StaffCallRepository
from app.modules.auth_tenancy.dependencies import get_current_user, get_customer_session
from app.modules.auth_tenancy.models import CustomerSessionInfo, StaffUserResponse
from app.modules.cafes.public import resolve_public_cafe
from app.modules.cafes.repository import CafeRepository
from app.modules.staff_calls.models import StaffCallCreate, StaffCallResponse
from app.modules.staff_calls.service import act_on_call, raise_call, serialize_call
from app.ratelimit import public_write_rate_limit

router = APIRouter(prefix="/v1/staff-calls", tags=["Staff Calls"])
public_router = APIRouter(prefix="/v1/public", tags=["Staff Calls"])


class PublicStaffCallCreate(BaseModel):
    cafe_slug: Optional[str] = Field(default=None, max_length=80)
    cafe_id: Optional[str] = Field(default=None, max_length=64)
    table_number: str = Field(default="1", min_length=1, max_length=10)
    reason: Optional[str] = Field(default="water", max_length=100)
    notes: Optional[str] = Field(default=None, max_length=300)


async def _create_public_call(data: PublicStaffCallCreate, db):
    cafe = await resolve_public_cafe(db, data.cafe_slug, data.cafe_id)
    table_number = data.table_number.strip()
    if not await db.tables.find_one({"cafe_id": str(cafe["_id"]), "number": table_number}, {"_id": 1}):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown table. Please rescan the QR code.")
    return await raise_call(
        db, cafe, table_number, data.reason or "other", data.notes, session_id=f"pub_{table_number}"
    )


@router.post("/public", dependencies=[Depends(public_write_rate_limit)])
async def create_public_staff_call(data: PublicStaffCallCreate, db=Depends(get_database)):
    """Diner (no login) rings for assistance; the floor is notified over WebSocket."""
    return await _create_public_call(data, db)


@public_router.post("/staff-calls", dependencies=[Depends(public_write_rate_limit)])
async def create_public_staff_call_alias(data: PublicStaffCallCreate, db=Depends(get_database)):
    return await _create_public_call(data, db)


@router.post("", response_model=StaffCallResponse, status_code=status.HTTP_201_CREATED)
async def create_staff_call(
    data: StaffCallCreate,
    session: CustomerSessionInfo = Depends(get_customer_session),
    db=Depends(get_database),
):
    """Customer session creates a staff assistance call (water, cutlery, bill ...)."""
    cafe = await CafeRepository(db).get_by_id(session.cafe_id)
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")
    created = await raise_call(
        db, cafe, session.table_number, data.reason or "Assistance Requested", data.notes, session.session_id
    )
    doc = await StaffCallRepository(db).get_call_by_id(session.cafe_id, created["id"])
    if not doc:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Failed to retrieve created staff call")
    return StaffCallResponse(**serialize_call(doc))


@router.get("", response_model=List[StaffCallResponse])
async def list_open_staff_calls(
    current_user: StaffUserResponse = Depends(get_current_user),
    db=Depends(get_database),
):
    """Staff lists open assistance calls for their cafe ordered chronologically."""
    calls = await StaffCallRepository(db).get_open_calls(current_user.cafe_id)
    return [StaffCallResponse(**serialize_call(c)) for c in calls]


@router.post("/{call_id}/acknowledge", response_model=StaffCallResponse)
async def acknowledge_staff_call(
    call_id: str,
    current_user: StaffUserResponse = Depends(get_current_user),
    db=Depends(get_database),
):
    return StaffCallResponse(**await act_on_call(db, current_user, call_id, "acknowledge"))


@router.post("/{call_id}/resolve", response_model=StaffCallResponse)
async def resolve_staff_call(
    call_id: str,
    current_user: StaffUserResponse = Depends(get_current_user),
    db=Depends(get_database),
):
    return StaffCallResponse(**await act_on_call(db, current_user, call_id, "resolve"))
