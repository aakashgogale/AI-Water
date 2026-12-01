from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.modules.platform.entitlements import gate
from app.config import settings
from app.database import get_database
from app.modules.admin.scope import require_cafe_scope
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.briefs.scheduler import brief_settings, deliver
from app.modules.briefs.service import brief_day_for, brief_history, build_brief, share_url, today_ist, whatsapp_text
from app.modules.cafes.repository import CafeRepository
from app.modules.platform.service import audit
from app.timeutil import as_utc

router = APIRouter(prefix="/v1/briefs", tags=["Daily report"])
OWNER = require_roles(UserRole.OWNER, UserRole.PLATFORM_ADMIN)
OLDEST_DAYS = 400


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
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Reports go back about a year")
    return day


async def _cafe(db, cafe_id: str):
    cafe = await CafeRepository(db).get_by_id(cafe_id)
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cafe not found")
    return cafe


def _delivery(doc):
    if not doc:
        return None
    return {
        "status": doc.get("status"),
        "to": doc.get("to"),
        "trigger": doc.get("trigger"),
        "error": doc.get("error"),
        "at": as_utc(doc.get("finished_at") or doc.get("created_at")),
    }


@router.get("/daily")
async def get_daily_brief(
    day: Optional[str] = Query(None, alias="date", description="IST day, YYYY-MM-DD; today when left out"),
    cafe_id: Optional[str] = Query(None),
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER, UserRole.STAFF, UserRole.PLATFORM_ADMIN)),
    db=Depends(get_database),
):
    scope = require_cafe_scope(current_user, cafe_id)
    cafe = await _cafe(db, scope)
    the_day = _parse_day(day)
    brief = await build_brief(db, cafe, the_day)
    text = whatsapp_text(brief)
    cfg = brief_settings(cafe)
    if current_user.role == UserRole.STAFF:  # the Reports right: the figures, not the owner's WhatsApp settings
        return {"brief": brief, "whatsapp_text": text}
    delivery = await db.brief_deliveries.find_one({"cafe_id": scope, "date": the_day.isoformat()})
    return {
        "brief": brief,
        "whatsapp_text": text,
        "share_url": share_url(text, cfg.whatsapp_number),
        "delivery": _delivery(delivery),
        "whatsapp": {
            "server_ready": settings.whatsapp_configured,
            "enabled": cfg.enabled,
            "number": cfg.whatsapp_number,
            "send_hour": cfg.send_hour,
            "covers": "same_day" if cfg.send_hour >= 12 else "previous_day",
            "next_report_date": brief_day_for(cfg.send_hour).isoformat(),
        },
    }


@router.get("/history")
async def get_brief_history(
    days: int = Query(14, ge=1, le=60),
    cafe_id: Optional[str] = Query(None),
    current_user: StaffUserResponse = Depends(OWNER),
    db=Depends(get_database),
):
    return await brief_history(db, require_cafe_scope(current_user, cafe_id), days)


@router.post("/daily/send")
async def send_daily_brief(
    day: Optional[str] = Query(None, alias="date"),
    current_user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)),
    db=Depends(get_database),
):
    """Sends the chosen day's summary to the owner's WhatsApp now (the automatic send still happens as set)."""
    await gate(db, current_user, "whatsapp_daily_report")
    cafe = await _cafe(db, current_user.cafe_id)
    cfg = brief_settings(cafe)
    if not settings.whatsapp_configured:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Automatic WhatsApp sending is not set up on the server yet. Use \"Share on WhatsApp\" instead.",
        )
    if not cfg.whatsapp_number:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Add your WhatsApp number first.")
    outcome = await deliver(db, cafe, _parse_day(day), cfg.whatsapp_number, "manual", claim=False)
    await audit(db, current_user, "cafe.daily_brief_sent", "cafe", current_user.cafe_id, {"date": day, "status": outcome["status"]})
    if outcome["status"] != "sent":
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=outcome.get("error") or "WhatsApp did not accept the message")
    return _delivery(outcome)
