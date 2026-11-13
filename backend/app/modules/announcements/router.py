from datetime import datetime, timedelta, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator
from app.config import settings
from app.database import get_database
from app.modules.announcements import service
from app.modules.announcements.email import announcement_html, send_email
from app.modules.auth_tenancy.dependencies import get_current_user, require_admin
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.briefs.whatsapp import send_template
from app.modules.platform.service import audit, get_platform_settings
from app.timeutil import as_utc, utcnow

router = APIRouter(prefix="/v1", tags=["Announcements"])


class Audience(BaseModel):
    plans: List[str] = Field(default_factory=list, max_length=20)
    cities: List[str] = Field(default_factory=list, max_length=50)
    billing_statuses: List[str] = Field(default_factory=list, max_length=10)
    money_model: Optional[str] = Field(default=None, pattern="^(subscription|commission)$")
    cafe_ids: List[str] = Field(default_factory=list, max_length=2000)


class Channels(BaseModel):
    panel: bool = True
    email: bool = False
    whatsapp: bool = False


class AnnouncementIn(BaseModel):
    title: str = Field(min_length=3, max_length=120)
    body: str = Field(min_length=3, max_length=5000)
    kind: str = Field(default="general", pattern="^(" + "|".join(service.KINDS) + ")$")
    severity: str = Field(default="info", pattern="^(info|warning|critical)$")
    banner: bool = False
    audience: Audience = Field(default_factory=Audience)
    channels: Channels = Field(default_factory=Channels)
    ends_at: Optional[datetime] = None

    @field_validator("channels")
    @classmethod
    def one_channel(cls, v: Channels) -> Channels:
        if not (v.panel or v.email or v.whatsapp):
            raise ValueError("Pick at least one way to send it.")
        return v


class AnnouncementPatch(BaseModel):
    title: Optional[str] = Field(default=None, min_length=3, max_length=120)
    body: Optional[str] = Field(default=None, min_length=3, max_length=5000)
    kind: Optional[str] = Field(default=None, pattern="^(" + "|".join(service.KINDS) + ")$")
    severity: Optional[str] = Field(default=None, pattern="^(info|warning|critical)$")
    banner: Optional[bool] = None
    audience: Optional[Audience] = None
    channels: Optional[Channels] = None
    ends_at: Optional[datetime] = None


class ScheduleIn(BaseModel):
    starts_at: datetime


class TestSend(BaseModel):
    channel: str = Field(pattern="^(email|whatsapp)$")
    to: str = Field(min_length=5, max_length=254)


def _restaurant(user: StaffUserResponse = Depends(get_current_user)) -> StaffUserResponse:
    if user.role not in (UserRole.OWNER, UserRole.STAFF):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Announcements are read from a restaurant's panel.")
    return user


async def _get(db, ann_id: str):
    a = await db.announcements.find_one({"_id": service.oid(ann_id)})
    if not a:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Announcement not found")
    return a


def _aware(dt: Optional[datetime]) -> Optional[datetime]:
    return dt.replace(tzinfo=timezone.utc) if dt is not None and dt.tzinfo is None else dt


# =========================================================================== restaurant panel

@router.get("/announcements")
async def my_announcements(user: StaffUserResponse = Depends(_restaurant), db=Depends(get_database)):
    now = utcnow()
    deliveries = {d["announcement_id"]: d for d in await db.announcement_deliveries.find({"cafe_id": user.cafe_id}).to_list(length=500)}
    if not deliveries:
        return {"items": [], "unread": 0, "banners": []}
    anns = await db.announcements.find({"_id": {"$in": [service.oid(i) for i in deliveries]}, **service.visible_filter(now)}).sort("sent_at", -1).to_list(length=200)
    items = []
    for a in anns:
        d = deliveries[str(a["_id"])]
        items.append({**{k: v for k, v in service.public_announcement(a).items() if k not in ("audience", "audience_label", "stats", "channels", "created_by")},
                      "read": bool(d.get("read_at")), "dismissed": bool(d.get("dismissed_at"))})
    return {
        "items": items,
        "unread": sum(1 for i in items if not i["read"]),
        "banners": [i for i in items if i["banner"] and not i["dismissed"]],
    }


async def _mark(db, user: StaffUserResponse, ann_id: str, field: str) -> dict:
    res = await db.announcement_deliveries.update_one(
        {"announcement_id": ann_id, "cafe_id": user.cafe_id, field: None},
        {"$set": {field: utcnow(), f"{field.split('_')[0]}_by": user.name or user.email}},
    )
    exists = await db.announcement_deliveries.find_one({"announcement_id": ann_id, "cafe_id": user.cafe_id}, {"_id": 1})
    if not exists:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Announcement not found")
    if res.modified_count and field == "read_at":
        await service.refresh_stats(db, ann_id)
    return {"ok": True}


@router.post("/announcements/{ann_id}/read")
async def mark_read(ann_id: str, user: StaffUserResponse = Depends(_restaurant), db=Depends(get_database)):
    return await _mark(db, user, ann_id, "read_at")


@router.post("/announcements/{ann_id}/dismiss")
async def dismiss_banner(ann_id: str, user: StaffUserResponse = Depends(_restaurant), db=Depends(get_database)):
    await _mark(db, user, ann_id, "read_at")
    return await _mark(db, user, ann_id, "dismissed_at")


# =========================================================================== platform admins

@router.get("/admin/announcements/channels")
async def channel_status(user: StaffUserResponse = Depends(require_admin("announcements.view"))):
    return {
        "panel": True,
        "email": settings.email_configured,
        "email_from": settings.SMTP_FROM or settings.SMTP_USER,
        "whatsapp": settings.whatsapp_configured,
        "whatsapp_template": settings.WHATSAPP_ANNOUNCE_TEMPLATE,
    }


@router.post("/admin/announcements/audience-preview")
async def audience_preview(audience: Audience, user: StaffUserResponse = Depends(require_admin("announcements.view")), db=Depends(get_database)):
    cafes = await service.resolve_audience(db, audience.model_dump())
    who = [service.contacts(c) for c in cafes]
    return {
        "count": len(cafes),
        "with_email": sum(1 for w in who if w["email"]),
        "with_whatsapp": sum(1 for w in who if w["whatsapp"]),
        "label": service.audience_label(audience.model_dump()),
        "sample": [c.get("name") for c in cafes[:12]],
    }


@router.get("/admin/announcements/options")
async def audience_options(user: StaffUserResponse = Depends(require_admin("announcements.view")), db=Depends(get_database)):
    """What an audience can be narrowed by, from the live data."""
    cafes = await db.cafes.find({"platform_status": "approved"}, {"name": 1, "city": 1, "plan": 1}).sort("name", 1).to_list(length=5000)
    plans = await db.plans.find({}, {"key": 1, "name": 1}).to_list(length=50)
    return {
        "plans": [{"key": p["key"], "name": p.get("name")} for p in plans],
        "cities": sorted({c.get("city") for c in cafes if c.get("city")}),
        "restaurants": [{"id": str(c["_id"]), "name": c.get("name"), "city": c.get("city"), "plan": c.get("plan")} for c in cafes],
        "billing_statuses": ["free", "trialing", "active", "past_due", "unpaid", "manual", "cancelled"],
    }


@router.get("/admin/announcements")
async def list_announcements(user: StaffUserResponse = Depends(require_admin("announcements.view")), db=Depends(get_database)):
    rows = await db.announcements.find({}).sort("created_at", -1).to_list(length=300)
    return [service.public_announcement(a) for a in rows]


@router.post("/admin/announcements", status_code=status.HTTP_201_CREATED)
async def create_announcement(data: AnnouncementIn, user: StaffUserResponse = Depends(require_admin("announcements.manage")), db=Depends(get_database)):
    doc = {**data.model_dump(), "status": "draft", "created_by": user.email, "created_at": utcnow(), "stats": {}}
    doc["ends_at"] = _aware(doc.get("ends_at"))
    res = await db.announcements.insert_one(doc)
    doc["_id"] = res.inserted_id
    return service.public_announcement(doc)


@router.get("/admin/announcements/{ann_id}")
async def announcement_detail(ann_id: str, user: StaffUserResponse = Depends(require_admin("announcements.view")), db=Depends(get_database)):
    a = await _get(db, ann_id)
    rows = await db.announcement_deliveries.find({"announcement_id": ann_id}).sort("cafe_name", 1).to_list(length=5000)
    return {
        **service.public_announcement(a),
        "deliveries": [{
            "cafe_id": r["cafe_id"], "cafe_name": r.get("cafe_name"), "read_at": r.get("read_at"), "read_by": r.get("read_by"),
            "dismissed_at": r.get("dismissed_at"), "email": r.get("email") or {}, "whatsapp": r.get("whatsapp") or {},
        } for r in rows],
    }


@router.patch("/admin/announcements/{ann_id}")
async def edit_announcement(ann_id: str, data: AnnouncementPatch, user: StaffUserResponse = Depends(require_admin("announcements.manage")), db=Depends(get_database)):
    a = await _get(db, ann_id)
    changes = data.model_dump(exclude_unset=True)
    if a["status"] not in ("draft", "scheduled"):
        # After sending, only the end date can change (e.g. a downtime notice that should stay up longer).
        if set(changes) - {"ends_at"}:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "It has gone out already. Only the end date can change; send a new announcement instead.")
    if "channels" in changes and not any(changes["channels"].values()):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Pick at least one way to send it.")
    if "ends_at" in changes:
        changes["ends_at"] = _aware(changes["ends_at"])
    await db.announcements.update_one({"_id": a["_id"]}, {"$set": {**changes, "updated_at": utcnow()}})
    return service.public_announcement(await _get(db, ann_id))


@router.delete("/admin/announcements/{ann_id}")
async def delete_draft(ann_id: str, user: StaffUserResponse = Depends(require_admin("announcements.manage")), db=Depends(get_database)):
    a = await _get(db, ann_id)
    if a["status"] not in ("draft", "scheduled"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "A sent announcement cannot be deleted. Withdraw it to hide it from panels.")
    await db.announcements.delete_one({"_id": a["_id"]})
    return {"deleted": True}


@router.post("/admin/announcements/{ann_id}/send")
async def send_now(ann_id: str, user: StaffUserResponse = Depends(require_admin("announcements.manage")), db=Depends(get_database)):
    a = await _get(db, ann_id)
    sent = await service.publish(db, a["_id"], by=user.email)
    if not sent:
        raise HTTPException(status.HTTP_409_CONFLICT, "This announcement has already been sent.")
    await audit(db, user, "announcement.sent", "announcement", ann_id, {"title": a["title"], "recipients": (sent.get("stats") or {}).get("recipients")})
    return service.public_announcement(sent)


@router.post("/admin/announcements/{ann_id}/schedule")
async def schedule(ann_id: str, data: ScheduleIn, user: StaffUserResponse = Depends(require_admin("announcements.manage")), db=Depends(get_database)):
    a = await _get(db, ann_id)
    when = _aware(data.starts_at)
    if when <= utcnow() + timedelta(minutes=1):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Pick a time in the future, or send it now.")
    if a["status"] not in ("draft", "scheduled"):
        raise HTTPException(status.HTTP_409_CONFLICT, "This announcement has already been sent.")
    await db.announcements.update_one({"_id": a["_id"]}, {"$set": {"status": "scheduled", "starts_at": when, "scheduled_by": user.email}})
    await audit(db, user, "announcement.scheduled", "announcement", ann_id, {"starts_at": when.isoformat()})
    return service.public_announcement(await _get(db, ann_id))


@router.post("/admin/announcements/{ann_id}/unschedule")
async def unschedule(ann_id: str, user: StaffUserResponse = Depends(require_admin("announcements.manage")), db=Depends(get_database)):
    res = await db.announcements.update_one({"_id": service.oid(ann_id), "status": "scheduled"}, {"$set": {"status": "draft", "starts_at": None}})
    if not res.modified_count:
        raise HTTPException(status.HTTP_409_CONFLICT, "It is not scheduled.")
    return service.public_announcement(await _get(db, ann_id))


@router.post("/admin/announcements/{ann_id}/withdraw")
async def withdraw(ann_id: str, user: StaffUserResponse = Depends(require_admin("announcements.manage")), db=Depends(get_database)):
    """Hides a sent announcement from every panel (emails and WhatsApp messages already sent stay sent)."""
    res = await db.announcements.update_one({"_id": service.oid(ann_id), "status": "sent"}, {"$set": {"status": "withdrawn", "withdrawn_at": utcnow()}})
    if not res.modified_count:
        raise HTTPException(status.HTTP_409_CONFLICT, "Only a sent announcement can be withdrawn.")
    await audit(db, user, "announcement.withdrawn", "announcement", ann_id)
    return service.public_announcement(await _get(db, ann_id))


@router.post("/admin/announcements/{ann_id}/retry")
async def retry_failed(ann_id: str, user: StaffUserResponse = Depends(require_admin("announcements.manage")), db=Depends(get_database)):
    a = await _get(db, ann_id)
    if a["status"] != "sent":
        raise HTTPException(status.HTTP_409_CONFLICT, "Only a sent announcement can be retried.")
    stats = await service.deliver_external(db, ann_id, only_failed=True)
    return {"stats": stats}


@router.post("/admin/announcements/test")
async def test_send(data: TestSend, user: StaffUserResponse = Depends(require_admin("announcements.manage")), db=Depends(get_database)):
    product = (await get_platform_settings(db)).get("platform_name") or "HelloTable"
    if data.channel == "email":
        ok, info = await send_email(data.to, f"[{product}] Test announcement", "This is a test from the admin console.",
                                    announcement_html(product, "Test announcement", "This is a test from the admin console.", "Test", None))
    else:
        number = service.whatsapp_number(data.to)
        if not number:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "That does not look like a phone number.")
        ok, info = await send_template(number, ["Test announcement", f"This is a test from the {product} admin console."],
                                       template=settings.WHATSAPP_ANNOUNCE_TEMPLATE)
    if not ok:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, info)
    return {"sent": True, "id": info}
