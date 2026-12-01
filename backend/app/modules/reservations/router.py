"""Reservations and waitlist API (M9): staff (bookings, waitlist, settings), guests (booking link, waitlist link)."""
from datetime import date, datetime
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field

from app.core import flags
from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.cafes.public import resolve_public_cafe
from app.modules.platform.entitlements import gate
from app.modules.platform.service import audit
from app.modules.reservations import channels, engine, service
from app.modules.reservations.engine import ReservationError
from app.ratelimit import check_rate_limit, client_ip
from app.timeutil import IST, utcnow

router = APIRouter(prefix="/v1/reservations", tags=["Reservations"])
public_router = APIRouter(prefix="/v1/public", tags=["Reservations (guests)"])
STAFF = require_roles(UserRole.OWNER, UserRole.STAFF)
OWNER = require_roles(UserRole.OWNER)


def _fail(exc: Exception):
    if isinstance(exc, LookupError):
        return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc).strip("'\""))
    if isinstance(exc, (service.NoTable, service.Conflict)):
        return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


async def _on(db, user: StaffUserResponse) -> None:
    if not await flags.flag_on(db, "reservations.booking", user.cafe_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reservations are not switched on for this restaurant")
    await gate(db, user, "reservations")


def _actor(user: StaffUserResponse) -> Dict[str, str]:
    return {"type": "staff", "id": str(user.id), "name": getattr(user, "name", None) or user.email}


def _day(value: Optional[str]) -> date:
    if not value:
        return utcnow().astimezone(IST).date()
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Dates look like 2026-12-24")


def _limit(*pairs) -> None:
    for key, limit, window in pairs:
        wait = check_rate_limit(key, limit, window)
        if wait is not None:
            raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many tries. Please wait a few minutes.",
                                headers={"Retry-After": str(wait)})


# --------------------------------------------------------------------------- settings

@router.get("/settings")
async def get_settings(user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    cafe = await db.cafes.find_one({"_id": service._oid(user.cafe_id)}, {"slug": 1})
    return {**await service.rules_for(db, user.cafe_id), "slug": (cafe or {}).get("slug"), "lock_minutes": engine.LOCK_MINUTES}


@router.put("/settings")
async def put_settings(changes: Dict[str, Any], user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _on(db, user)
    try:
        clean = engine.clean_settings(changes)
    except (ReservationError, TypeError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    if clean:
        await db.cafes.update_one({"_id": service._oid(user.cafe_id)}, {"$set": {f"reservations.{k}": v for k, v in clean.items()}})
        await audit(db, user, "reservations.settings", "cafe", user.cafe_id, clean)
    return await get_settings(user, db)


# --------------------------------------------------------------------------- bookings (staff)

class BookingIn(BaseModel):
    client_ref: str = Field(min_length=4, max_length=64)
    name: str = Field(default="", max_length=60)
    phone: str = Field(default="", max_length=24)
    party_size: int = Field(ge=1, le=100)
    start_at: Optional[datetime] = None  # walk-ins: now
    table_numbers: List[str] = Field(default_factory=list, max_length=8)
    notes: str = Field(default="", max_length=300)
    source: str = Field(default="phone", pattern="^(phone|staff|walk_in)$")
    allow_overbook: bool = False


class BookingChange(BaseModel):
    name: Optional[str] = Field(default=None, max_length=60)
    phone: Optional[str] = Field(default=None, max_length=24)
    party_size: Optional[int] = Field(default=None, ge=1, le=100)
    start_at: Optional[datetime] = None
    table_numbers: Optional[List[str]] = Field(default=None, max_length=8)
    notes: Optional[str] = Field(default=None, max_length=300)
    allow_overbook: bool = False


class ActionIn(BaseModel):
    tables: List[str] = Field(default_factory=list, max_length=8)
    reason: Optional[str] = Field(default=None, max_length=120)


@router.get("")
async def list_day(day: Optional[str] = Query(default=None, alias="date"), user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """A day's bookings by time, with each guest's history here (visits, no-shows)."""
    await _on(db, user)
    d = _day(day)
    start, end = engine.day_bounds(d)
    rows = await db.reservations.find({"cafe_id": user.cafe_id, "start_at": {"$gte": start, "$lt": end}}).sort("start_at", 1).to_list(length=1000)
    stats = await service.guest_stats(db, user.cafe_id, [r.get("phone") for r in rows])
    items = [service.staff_view(r, stats.get(r.get("phone"))) for r in rows]
    live = [r for r in items if r["status"] in service.HOLDING]
    return {"date": d.isoformat(), "items": items, "tables": await service.tables_of(db, user.cafe_id),
            "summary": {"bookings": len(live), "covers": sum(r["party_size"] for r in live),
                        "seated": sum(1 for r in items if r["status"] == "seated"),
                        "no_shows": sum(1 for r in items if r["status"] == "no_show")}}


@router.get("/availability")
async def staff_availability(day: Optional[str] = Query(default=None, alias="date"), party: int = Query(default=2, ge=1, le=100),
                             user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    return {"slots": await service.availability(db, user.cafe_id, _day(day), party, online=False)}


@router.post("")
async def create_booking(data: BookingIn, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    body = data.model_dump()
    if data.source == "walk_in":
        body["start_at"] = utcnow()
    elif not data.start_at:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Pick a time")
    try:
        doc, created = await service.create(db, user.cafe_id, body, source=data.source, actor=_actor(user), allow_overbook=data.allow_overbook)
    except (ReservationError, LookupError) as exc:
        raise _fail(exc)
    if created:
        await audit(db, user, "reservation.create", "reservation", str(doc["_id"]),
                    {"party": doc["party_size"], "at": doc["start_at"].isoformat(), "tables": doc["table_numbers"], "overbooked": doc["overbooked"]})
    return {**service.staff_view(doc), "created": created, "manage_url": service.manage_url(doc)}


@router.patch("/{res_id}")
async def change_booking(res_id: str, data: BookingChange, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    try:
        doc = await service.update(db, user.cafe_id, res_id, data.model_dump(exclude_none=True) | {"allow_overbook": data.allow_overbook}, _actor(user))
    except (ReservationError, LookupError) as exc:
        raise _fail(exc)
    await audit(db, user, "reservation.change", "reservation", res_id, data.model_dump(exclude_none=True, mode="json"))
    return service.staff_view(doc)


@router.post("/{res_id}/{action}")
async def booking_action(res_id: str, action: str, data: Optional[ActionIn] = None, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """confirm | seat | complete | cancel | no-show"""
    await _on(db, user)
    data = data or ActionIn()
    try:
        doc, warnings = await service.act(db, user.cafe_id, res_id, action.replace("-", "_"), _actor(user), tables=data.tables or None, reason=data.reason)
    except (ReservationError, LookupError) as exc:
        raise _fail(exc)
    await audit(db, user, f"reservation.{action.replace('-', '_')}", "reservation", res_id, {"tables": data.tables, "reason": data.reason})
    return {**service.staff_view(doc), "warnings": warnings}


@router.get("/guests/{phone}")
async def guest(phone: str, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    from app.modules.customers.phone import clean_phone

    await _on(db, user)
    p = clean_phone(phone)
    return {"phone": p, **(await service.guest_stats(db, user.cafe_id, [p])).get(p, {"visits": 0, "no_shows": 0, "cancelled": 0})}


@router.post("/channels/{name}/ingest")
async def ingest(name: str, payload: Dict[str, Any], user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """A booking from a platform (only the mock until partner access): new, re-sent (no change) or cancelled."""
    await _on(db, user)
    try:
        out = await channels.ingest(db, user.cafe_id, name, payload)
    except (ReservationError, LookupError) as exc:
        raise _fail(exc)
    doc = out["booking"]
    return {"created": out["created"], "booking": service.staff_view(doc) if doc else None}


# --------------------------------------------------------------------------- waitlist (staff)

class WaitIn(BaseModel):
    client_ref: str = Field(min_length=4, max_length=64)
    name: str = Field(default="", max_length=60)
    phone: str = Field(default="", max_length=24)
    party_size: int = Field(ge=1, le=100)
    notes: str = Field(default="", max_length=200)


class WaitAction(BaseModel):
    table: Optional[str] = Field(default=None, max_length=20)


@router.get("/waitlist")
async def waitlist(user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    return {"items": [service.waitlist_view(r) for r in await service.waitlist_board(db, user.cafe_id)],
            "tables": await service.tables_of(db, user.cafe_id)}


@router.post("/waitlist")
async def waitlist_add(data: WaitIn, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    try:
        doc, created = await service.waitlist_add(db, user.cafe_id, data.model_dump(), source="door", actor=_actor(user))
    except ReservationError as exc:
        raise _fail(exc)
    return {**service.waitlist_view(doc), "created": created, "status_url": _wait_url(doc)}


@router.post("/waitlist/{entry_id}/{action}")
async def waitlist_action(entry_id: str, action: str, data: Optional[WaitAction] = None, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """call | seat (with a table) | remove"""
    await _on(db, user)
    cafe = await db.cafes.find_one({"_id": service._oid(user.cafe_id)}, {"name": 1})
    try:
        doc, warnings = await service.waitlist_act(db, user.cafe_id, entry_id, action, _actor(user), table=(data or WaitAction()).table,
                                                   cafe_name=(cafe or {}).get("name") or "")
    except (ReservationError, LookupError) as exc:
        raise _fail(exc)
    await audit(db, user, f"waitlist.{action}", "waitlist", entry_id, {"table": (data or WaitAction()).table})
    return {**service.waitlist_view(doc), "warnings": warnings}


def _wait_url(doc) -> str:
    from app.config import settings

    return f"{settings.PUBLIC_APP_URL.rstrip('/')}/waiting/{service.link_token('wait', str(doc['_id']))}"


# --------------------------------------------------------------------------- guests: booking link

async def _public(db, slug: str):
    cafe = await resolve_public_cafe(db, slug, None)
    cafe_id = str(cafe["_id"])
    if not await service.program_on(db, cafe_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="This restaurant doesn't take bookings online")
    return cafe, cafe_id


@public_router.get("/reservations/info")
async def public_info(cafe_slug: str = Query(min_length=1, max_length=80), db=Depends(get_database)):
    cafe = await resolve_public_cafe(db, cafe_slug, None)
    cafe_id = str(cafe["_id"])
    if not await service.program_on(db, cafe_id):
        return {"enabled": False, "name": cafe.get("name")}
    r = await service.rules_for(db, cafe_id)
    return {"enabled": True, "online": r["online"], "waitlist_online": r["waitlist_online"], "name": cafe.get("name"),
            "logo_url": cafe.get("logo_url"), "min_party": r["min_party"], "max_party_online": r["max_party_online"],
            "max_days_ahead": r["max_days_ahead"], "review_online": r["review_online"]}


@public_router.get("/reservations/availability")
async def public_availability(request: Request, cafe_slug: str = Query(min_length=1, max_length=80), day: str = Query(alias="date"),
                              party: int = Query(ge=1, le=50), db=Depends(get_database)):
    _limit((f"res-avail:{client_ip(request)}", 120, 600))
    _, cafe_id = await _public(db, cafe_slug)
    slots = await service.availability(db, cafe_id, _day(day), party, online=True)
    return {"slots": [{"at": s["at"], "available": s["available"]} for s in slots]}  # never how many tables


class PublicBooking(BaseModel):
    cafe_slug: str = Field(min_length=1, max_length=80)
    client_ref: str = Field(min_length=8, max_length=64)
    name: str = Field(min_length=1, max_length=60)
    phone: str = Field(min_length=10, max_length=24)
    party_size: int = Field(ge=1, le=50)
    start_at: datetime
    notes: str = Field(default="", max_length=300)


@public_router.post("/reservations")
async def public_book(data: PublicBooking, request: Request, db=Depends(get_database)):
    from app.modules.customers.phone import clean_phone

    _, cafe_id = await _public(db, data.cafe_slug)
    _limit((f"res-book-ip:{client_ip(request)}", 10, 3600), (f"res-book:{cafe_id}:{clean_phone(data.phone)}", 5, 3600))
    try:
        doc, created = await service.create(db, cafe_id, {**data.model_dump(), "client_ref": f"web:{data.client_ref}"},
                                            source="online", actor={"type": "guest"}, online=True)
    except (ReservationError, LookupError) as exc:
        raise _fail(exc)
    return {**service.public_view(doc), "created": created, "token": service.link_token("res", str(doc["_id"]))}


async def _booking_by_token(db, token: str):
    rid = service.read_token("res", token)
    doc = await db.reservations.find_one({"_id": service._oid(rid)}) if rid else None
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="This booking link isn't valid")
    return doc


@public_router.get("/reservations/manage/{token}")
async def public_manage(token: str, db=Depends(get_database)):
    doc = await _booking_by_token(db, token)
    cafe = await db.cafes.find_one({"_id": service._oid(doc["cafe_id"])}, {"name": 1, "slug": 1, "phone": 1, "address": 1})
    return {**service.public_view(doc), "restaurant": {"name": (cafe or {}).get("name"), "slug": (cafe or {}).get("slug"),
                                                       "phone": (cafe or {}).get("phone"), "address": (cafe or {}).get("address")}}


@public_router.post("/reservations/manage/{token}/cancel")
async def public_cancel(token: str, db=Depends(get_database)):
    doc = await _booking_by_token(db, token)
    try:
        doc, _ = await service.act(db, doc["cafe_id"], str(doc["_id"]), "cancel", {"type": "guest", "name": "guest"}, reason="cancelled by the guest")
    except (ReservationError, LookupError) as exc:
        raise _fail(exc)
    return service.public_view(doc)


# --------------------------------------------------------------------------- guests: waitlist link

class PublicWait(BaseModel):
    cafe_slug: str = Field(min_length=1, max_length=80)
    client_ref: str = Field(min_length=8, max_length=64)
    name: str = Field(min_length=1, max_length=60)
    phone: str = Field(min_length=10, max_length=24)
    party_size: int = Field(ge=1, le=50)


@public_router.post("/waitlist")
async def public_join(data: PublicWait, request: Request, db=Depends(get_database)):
    cafe, cafe_id = await _public(db, data.cafe_slug)
    if not (await service.rules_for(db, cafe_id))["waitlist_online"]:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ask at the door to join the waitlist")
    _limit((f"wait-join-ip:{client_ip(request)}", 10, 3600))
    try:
        doc, created = await service.waitlist_add(db, cafe_id, {**data.model_dump(), "client_ref": f"web:{data.client_ref}"},
                                                  source="online", actor={"type": "guest"})
    except ReservationError as exc:
        raise _fail(exc)
    return {"created": created, "token": service.link_token("wait", str(doc["_id"]))}


async def _wait_by_token(db, token: str):
    wid = service.read_token("wait", token)
    doc = await db.waitlist.find_one({"_id": service._oid(wid)}) if wid else None
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="This waitlist link isn't valid")
    return doc


@public_router.get("/waitlist/{token}")
async def public_wait_status(token: str, db=Depends(get_database)):
    doc = await _wait_by_token(db, token)
    cafe = await db.cafes.find_one({"_id": service._oid(doc["cafe_id"])}, {"name": 1})
    out = {"name": doc["name"], "party_size": doc["party_size"], "status": doc["status"], "restaurant": (cafe or {}).get("name"),
           "position": None, "estimated_wait_minutes": None}
    if doc["status"] in service.WAITING:
        for row in await service.waitlist_board(db, doc["cafe_id"]):
            if row["_id"] == doc["_id"]:
                out.update(position=row["position"], estimated_wait_minutes=row["estimated_wait_minutes"])
    return out


@public_router.post("/waitlist/{token}/cancel")
async def public_wait_cancel(token: str, db=Depends(get_database)):
    doc = await _wait_by_token(db, token)
    try:
        doc, _ = await service.waitlist_act(db, doc["cafe_id"], str(doc["_id"]), "remove", {"type": "guest", "name": "guest"})
    except (ReservationError, LookupError) as exc:
        raise _fail(exc)
    return {"status": doc["status"]}
