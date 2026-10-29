from typing import List, Optional
from pydantic import BaseModel
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, status

from app.database import get_database
from app.modules.admin.repository import StaffCallRepository
from app.modules.auth_tenancy.dependencies import get_current_user, get_customer_session
from app.modules.auth_tenancy.models import CustomerSessionInfo, StaffUserResponse
from app.modules.realtime.event_bus import EventBus
from app.modules.staff_calls.models import StaffCallCreate, StaffCallResponse

router = APIRouter(prefix="/v1/staff-calls", tags=["Staff Calls"])


class PublicStaffCallCreate(BaseModel):
    cafe_slug: Optional[str] = None
    cafe_id: Optional[str] = None
    table_number: str = "1"
    reason: Optional[str] = "water"
    notes: Optional[str] = None


@router.post("/public")
async def create_public_staff_call(
    data: PublicStaffCallCreate,
    db=Depends(get_database),
):
    """
    Public table assistance call triggered by diner.
    Broadcasts staff.called domain event over WebSockets to ring staff buzzers.
    """
    cafe = None
    if data.cafe_slug:
        cafe = await db.cafes.find_one({"slug": data.cafe_slug.lower().strip()})
    if not cafe and data.cafe_id:
        try:
            oid = ObjectId(data.cafe_id) if ObjectId.is_valid(data.cafe_id) else None
            if oid:
                cafe = await db.cafes.find_one({"_id": oid})
        except Exception:
            pass
    if not cafe:
        cafe = await db.cafes.find_one(sort=[("created_at", -1)])
        if not cafe:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No active cafe found")

    cafe_id = str(cafe["_id"])
    repo = StaffCallRepository(db)
    reason = data.reason or "other"

    call_id = await repo.create_call(
        cafe_id=cafe_id,
        data={
            "table_number": str(data.table_number),
            "reason": reason,
            "session_id": f"pub_{data.table_number}",
            "notes": data.notes,
        },
    )

    event_bus = EventBus(db)
    # Publish both event types for maximum listener compatibility
    await event_bus.publish(
        cafe_id=cafe_id,
        event_type="staff.called",
        data={
            "call_id": call_id,
            "table_number": str(data.table_number),
            "reason": reason,
        },
    )
    await event_bus.publish(
        cafe_id=cafe_id,
        event_type="staff.call_created",
        data={
            "call_id": call_id,
            "table_number": str(data.table_number),
            "reason": reason,
        },
    )

    return {
        "id": call_id,
        "table_number": str(data.table_number),
        "reason": reason,
        "status": "open",
        "cafe_name": cafe.get("name"),
    }


@router.post("", response_model=StaffCallResponse, status_code=status.HTTP_201_CREATED)
async def create_staff_call(
    data: StaffCallCreate,
    session: CustomerSessionInfo = Depends(get_customer_session),
    db=Depends(get_database),
):
    """
    Customer table entry creates a staff assistance call (e.g., water, cutlery, manual bill).
    Publishes realtime domain event to notify kitchen / floor staff.
    """
    repo = StaffCallRepository(db)
    call_id = await repo.create_call(
        cafe_id=session.cafe_id,
        data={
            "table_number": session.table_number,
            "reason": data.reason or "Assistance Requested",
            "session_id": session.session_id,
        },
    )

    event_bus = EventBus(db)
    await event_bus.publish(
        cafe_id=session.cafe_id,
        event_type="staff.call_created",
        data={
            "call_id": call_id,
            "table_number": session.table_number,
            "reason": data.reason,
            "session_id": session.session_id,
        },
    )

    call_doc = await repo.get_call_by_id(session.cafe_id, call_id)
    if not call_doc:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Failed to retrieve created staff call")

    call_doc["id"] = str(call_doc["_id"])
    return StaffCallResponse(**call_doc)


@router.get("", response_model=List[StaffCallResponse])
async def list_open_staff_calls(
    current_user: StaffUserResponse = Depends(get_current_user),
    db=Depends(get_database),
):
    """Staff lists open assistance calls for their cafe ordered chronologically."""
    repo = StaffCallRepository(db)
    calls = await repo.get_open_calls(current_user.cafe_id)
    for c in calls:
        c["id"] = str(c["_id"])
    return [StaffCallResponse(**c) for c in calls]


@router.post("/{call_id}/acknowledge", response_model=StaffCallResponse)
async def acknowledge_staff_call(
    call_id: str,
    current_user: StaffUserResponse = Depends(get_current_user),
    db=Depends(get_database),
):
    """Staff acknowledges a call, notifying that an attendant is heading to the table."""
    repo = StaffCallRepository(db)
    updated = await repo.resolve_call(
        cafe_id=current_user.cafe_id,
        call_id=call_id,
        staff_name=current_user.name or current_user.email,
        action="acknowledge",
    )
    if not updated:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Staff call not found")

    event_bus = EventBus(db)
    await event_bus.publish(
        cafe_id=current_user.cafe_id,
        event_type="staff.call_acknowledged",
        data={
            "call_id": call_id,
            "table_number": updated.get("table_number"),
            "staff_name": current_user.name,
        },
    )

    updated["id"] = str(updated["_id"])
    return StaffCallResponse(**updated)


@router.post("/{call_id}/resolve", response_model=StaffCallResponse)
async def resolve_staff_call(
    call_id: str,
    current_user: StaffUserResponse = Depends(get_current_user),
    db=Depends(get_database),
):
    """Staff marks an assistance call as fully resolved."""
    repo = StaffCallRepository(db)
    updated = await repo.resolve_call(
        cafe_id=current_user.cafe_id,
        call_id=call_id,
        staff_name=current_user.name or current_user.email,
        action="resolve",
    )
    if not updated:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Staff call not found")

    event_bus = EventBus(db)
    await event_bus.publish(
        cafe_id=current_user.cafe_id,
        event_type="staff.call_resolved",
        data={
            "call_id": call_id,
            "table_number": updated.get("table_number"),
            "staff_name": current_user.name,
        },
    )

    updated["id"] = str(updated["_id"])
    return StaffCallResponse(**updated)
