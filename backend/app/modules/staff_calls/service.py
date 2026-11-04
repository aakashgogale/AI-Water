from typing import Any, Dict, Optional
from fastapi import HTTPException, status
from app.modules.admin.repository import StaffCallRepository
from app.modules.auth_tenancy.models import StaffUserResponse
from app.modules.realtime.event_bus import EventBus


def serialize_call(doc: Dict[str, Any]) -> Dict[str, Any]:
    call = dict(doc)
    call["id"] = str(call.pop("_id", call.get("id", "")))
    call["note"] = call.pop("notes", None)
    call.setdefault("session_id", "")
    return call


async def raise_call(
    db,
    cafe: Dict[str, Any],
    table_number: str,
    reason: str,
    notes: Optional[str],
    session_id: str,
) -> Dict[str, Any]:
    """Creates a staff call and notifies the floor. `staff.called` rings the panel buzzer."""
    cafe_id = str(cafe["_id"])
    repo = StaffCallRepository(db)
    call_id = await repo.create_call(
        cafe_id=cafe_id,
        data={"table_number": table_number, "reason": reason, "session_id": session_id, "notes": notes},
    )
    payload = {
        "call_id": call_id,
        "table_number": str(table_number),
        "reason": reason,
        "session_id": session_id,
    }
    bus = EventBus(db)
    await bus.publish(cafe_id=cafe_id, event_type="staff.called", data=payload)
    await bus.publish(cafe_id=cafe_id, event_type="staff.call_created", data=payload)
    return {
        "id": call_id,
        "table_number": str(table_number),
        "reason": reason,
        "status": "open",
        "cafe_name": cafe.get("name"),
    }


async def act_on_call(db, user: StaffUserResponse, call_id: str, action: str) -> Dict[str, Any]:
    """Acknowledge or resolve a call belonging to the user's cafe."""
    if action not in ("acknowledge", "resolve"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown staff call action")

    repo = StaffCallRepository(db)
    updated = await repo.resolve_call(
        cafe_id=user.cafe_id,
        call_id=call_id,
        staff_name=user.name or user.email,
        action=action,
    )
    if not updated:
        existing = await repo.get_call_by_id(user.cafe_id, call_id)
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Staff call not found")
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Call is already {existing.get('status')}",
        )

    payload = {
        "call_id": call_id,
        "table_number": updated.get("table_number"),
        "staff_name": user.name,
        "status": updated.get("status"),
    }
    bus = EventBus(db)
    legacy = "staff.call_acknowledged" if action == "acknowledge" else "staff.call_resolved"
    await bus.publish(cafe_id=user.cafe_id, event_type=legacy, data=payload)
    await bus.publish(cafe_id=user.cafe_id, event_type="staff_call.updated", data=payload)
    return serialize_call(updated)
