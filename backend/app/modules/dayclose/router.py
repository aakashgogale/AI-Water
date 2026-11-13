from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.database import get_database
from app.modules.admin.scope import require_cafe_scope
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.dayclose.service import close_day, close_history, day_summary, today_ist
from app.modules.platform.service import audit
from app.modules.realtime.event_bus import EventBus

router = APIRouter(prefix="/v1/day-close", tags=["Day close"])
# Owners and the staff who handle the counter both close the day; every close records who did it.
CAN_CLOSE = require_roles(UserRole.OWNER, UserRole.STAFF, UserRole.PLATFORM_ADMIN)
OLDEST_DAYS = 120
MAX_AMOUNT_PAISE = 10_000_000_00  # ₹1 crore: anything larger is a typo


def _parse_day(value: Optional[str]) -> date:
    if not value:
        return today_ist()
    try:
        day = date.fromisoformat(value)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Use a date like 2026-11-10")
    if day > today_ist():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="That day has not happened yet")
    if day < today_ist() - timedelta(days=OLDEST_DAYS):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Day close goes back about four months")
    return day


class DayCloseRequest(BaseModel):
    day: Optional[str] = Field(default=None, description="YYYY-MM-DD (IST); today when empty")
    counted_cash_paise: int = Field(ge=0, le=MAX_AMOUNT_PAISE)
    counted_upi_paise: int = Field(ge=0, le=MAX_AMOUNT_PAISE)
    counted_card_paise: int = Field(ge=0, le=MAX_AMOUNT_PAISE)
    opening_cash_paise: int = Field(default=0, ge=0, le=MAX_AMOUNT_PAISE)
    notes: Optional[str] = Field(default=None, max_length=500)


@router.get("")
async def get_day(
    day: Optional[str] = Query(None, description="YYYY-MM-DD (IST); today when empty"),
    cafe_id: Optional[str] = Query(None, description="Platform admins: the cafe to read"),
    current_user: StaffUserResponse = Depends(CAN_CLOSE),
    db=Depends(get_database),
):
    """Recorded collections by method, unpaid orders and the saved close (if any) for one day."""
    return await day_summary(db, require_cafe_scope(current_user, cafe_id), _parse_day(day))


@router.post("")
async def post_close(
    data: DayCloseRequest,
    cafe_id: Optional[str] = Query(None),
    current_user: StaffUserResponse = Depends(CAN_CLOSE),
    db=Depends(get_database),
):
    scope = require_cafe_scope(current_user, cafe_id)
    day = _parse_day(data.day)
    result = await close_day(
        db,
        scope,
        day,
        counted={"cash": data.counted_cash_paise, "manual_upi": data.counted_upi_paise, "card": data.counted_card_paise},
        opening_cash_paise=data.opening_cash_paise,
        notes=data.notes,
        closed_by=current_user.name or current_user.email,
        closed_by_id=current_user.id,
    )
    close = result["close"]
    await audit(db, current_user, "day.closed", "cafe", scope, {
        "day": close["day"], "difference_paise": close["total_difference_paise"], "unpaid_orders": close["unpaid_orders"],
    })
    # Other screens of the same restaurant refresh their Day close view.
    await EventBus(db).publish(cafe_id=scope, event_type="day.closed", data={"day": close["day"]})
    return result


@router.get("/history")
async def get_history(
    limit: int = Query(30, ge=1, le=120),
    cafe_id: Optional[str] = Query(None),
    current_user: StaffUserResponse = Depends(CAN_CLOSE),
    db=Depends(get_database),
):
    return await close_history(db, require_cafe_scope(current_user, cafe_id), limit)
