"""Staff activity report (8.3): owners, and staff with the Reports right (checked by the permission rules)."""
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response

from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.platform.service import audit
from app.modules.staff_activity import service
from app.timeutil import ist_day_start, parse_range, utcnow

router = APIRouter(prefix="/v1/staff-activity", tags=["Staff activity"])
READER = require_roles(UserRole.OWNER, UserRole.STAFF)


def _range(date_from: Optional[str], date_to: Optional[str]):
    try:
        start = parse_range(date_from, end=False) or ist_day_start()
        end = parse_range(date_to, end=True) or utcnow()
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    if end <= start:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The end is before the start")
    if (end - start).days > 93:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Up to 3 months at a time")
    return start, end


@router.get("")
async def activity(date_from: Optional[str] = Query(None), date_to: Optional[str] = Query(None),
                   user: StaffUserResponse = Depends(READER), db=Depends(get_database)):
    start, end = _range(date_from, date_to)
    return await service.report(db, user.cafe_id, start, end)


@router.get("/export.csv")
async def activity_csv(date_from: Optional[str] = Query(None), date_to: Optional[str] = Query(None),
                       user: StaffUserResponse = Depends(READER), db=Depends(get_database)):
    start, end = _range(date_from, date_to)
    data = await service.report(db, user.cafe_id, start, end)
    await audit(db, user, "staff_activity.export", "cafe", user.cafe_id, {"from": start.isoformat(), "to": end.isoformat()})
    return Response(content=service.events_csv(data).encode("utf-8"), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="staff-activity.csv"'})


@router.get("/table-requests")
async def table_requests(date_from: Optional[str] = Query(None), date_to: Optional[str] = Query(None),
                         slow_after: int = Query(default=180, ge=30, le=3600),
                         user: StaffUserResponse = Depends(READER), db=Depends(get_database)):
    """How fast guests' calls are answered: overall, by table, staff, hour, source (button / phone / QR) and reason."""
    from app.modules.staff_activity import requests as table_requests_report

    start, end = _range(date_from, date_to)
    return await table_requests_report.report(db, user.cafe_id, start, end, slow_after)
