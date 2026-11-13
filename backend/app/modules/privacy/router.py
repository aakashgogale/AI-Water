from datetime import datetime, timedelta
from typing import Any, Dict, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, EmailStr, Field
from pymongo import ReturnDocument
from app.database import get_database
from app.modules.auth_tenancy.dependencies import get_current_user, require_admin, require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.platform.service import audit, get_platform_settings, invalidate_settings_cache, update_platform_settings
from app.modules.privacy import service
from app.ratelimit import public_write_rate_limit
from app.timeutil import utcnow

router = APIRouter(prefix="/v1", tags=["Diner privacy"])

TYPE_PATTERN = "^(" + "|".join(service.REQUEST_TYPES) + ")$"
SETTING_KEYS = (
    "privacy_mask_for_admins", "privacy_request_sla_days", "privacy_contact_email", "privacy_officer_name",
    "retention_enabled", "retention_personal_months", "retention_inactive_customer_months", "retention_ai_chat_days",
)


class PublicRequest(BaseModel):
    type: str = Field(pattern=TYPE_PATTERN)
    phone: str = Field(min_length=10, max_length=20)
    name: str = Field(min_length=1, max_length=80)
    email: Optional[EmailStr] = None
    cafe_slug: Optional[str] = Field(default=None, max_length=80)
    message: str = Field(default="", max_length=2000)


class RestaurantRequest(BaseModel):
    type: str = Field(pattern=TYPE_PATTERN)
    phone: str = Field(min_length=10, max_length=20)
    name: str = Field(default="", max_length=80)
    message: str = Field(default="", max_length=2000)


class RequestUpdate(BaseModel):
    status: Optional[str] = Field(default=None, pattern="^(received|verifying|completed|rejected)$")
    note: Optional[str] = Field(default=None, max_length=2000)
    verified: Optional[bool] = None
    verification_method: Optional[str] = Field(default=None, max_length=120)


class Act(BaseModel):
    reason: str = Field(default="", max_length=500)
    corrected_name: Optional[str] = Field(default=None, max_length=80)


class Reveal(BaseModel):
    reason: str = Field(min_length=5, max_length=300)


class PrivacySettings(BaseModel):
    privacy_mask_for_admins: Optional[bool] = None
    privacy_request_sla_days: Optional[int] = Field(default=None, ge=1, le=90)
    privacy_contact_email: Optional[str] = Field(default=None, max_length=254)
    privacy_officer_name: Optional[str] = Field(default=None, max_length=120)
    retention_enabled: Optional[bool] = None
    retention_personal_months: Optional[int] = Field(default=None, ge=3, le=120)
    retention_inactive_customer_months: Optional[int] = Field(default=None, ge=3, le=120)
    retention_ai_chat_days: Optional[int] = Field(default=None, ge=7, le=3650)


async def _number(db) -> str:
    doc = await db.counters.find_one_and_update({"cafe_id": "platform", "key": "privacy_request"}, {"$inc": {"seq": 1}},
                                                upsert=True, return_document=ReturnDocument.AFTER)
    return f"P-{int(doc['seq']):05d}"


async def _create(db, *, type_: str, phone: str, name: str, email: Optional[str], cafe_id: Optional[str], message: str, source: str, by: Optional[str] = None) -> Dict[str, Any]:
    s = await service.privacy_settings(db)
    now = utcnow()
    doc = {
        "number": await _number(db), "type": type_, "phone": phone, "name": name.strip(), "email": email, "cafe_id": cafe_id,
        "message": message.strip(), "source": source, "raised_by": by, "status": "received", "verified": False,
        "created_at": now, "due_at": now + timedelta(days=int(s["privacy_request_sla_days"])), "history": [{"at": now, "event": f"Received ({source})"}],
    }
    if type_ == "withdraw_consent":
        # Saying no to marketing needs no proof of identity: it is applied at once.
        n = await service.withdraw_consent(db, phone, cafe_id)
        doc.update({"status": "completed", "completed_at": now, "result": {"restaurants": n}})
        doc["history"].append({"at": now, "event": f"Marketing consent withdrawn at {n} restaurant(s)"})
    res = await db.privacy_requests.insert_one(doc)
    doc["_id"] = res.inserted_id
    return doc


def public_request(r: Dict[str, Any], full: bool = False) -> Dict[str, Any]:
    out = {
        "id": str(r["_id"]), "number": r.get("number"), "type": r.get("type"), "type_label": service.REQUEST_TYPES.get(r.get("type")),
        "status": r.get("status"), "created_at": r.get("created_at"), "due_at": r.get("due_at"), "completed_at": r.get("completed_at"),
        "phone_masked": service.mask_phone(r.get("phone")), "name": r.get("name"), "cafe_id": r.get("cafe_id"),
        "source": r.get("source"), "verified": bool(r.get("verified")), "result": r.get("result"),
    }
    if full:
        out.update({"email": r.get("email"), "message": r.get("message"), "raised_by": r.get("raised_by"), "history": r.get("history") or [],
                    "rejection_reason": r.get("rejection_reason"), "verification_method": r.get("verification_method")})
    return out


# =========================================================================== diners

@router.get("/public/privacy")
async def privacy_info(db=Depends(get_database)):
    """What the privacy page tells diners: who to contact and how long requests take."""
    s = await service.privacy_settings(db)
    platform = await get_platform_settings(db)
    return {
        "platform_name": platform.get("platform_name"), "contact_email": s.get("privacy_contact_email") or None,
        "officer_name": s.get("privacy_officer_name") or None, "sla_days": int(s["privacy_request_sla_days"]),
        "request_types": [{"key": k, "label": v} for k, v in service.REQUEST_TYPES.items()],
        "retention": {"enabled": bool(s.get("retention_enabled")), "personal_months": int(s["retention_personal_months"])},
    }


@router.post("/public/privacy-requests", status_code=status.HTTP_201_CREATED, dependencies=[Depends(public_write_rate_limit)])
async def diner_request(data: PublicRequest, db=Depends(get_database)):
    phone = service.clean_phone(data.phone)
    if not phone:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Enter the 10-digit mobile number you ordered with.")
    cafe_id = None
    if data.cafe_slug:
        cafe = await db.cafes.find_one({"slug": data.cafe_slug.strip().lower()}, {"_id": 1})
        cafe_id = str(cafe["_id"]) if cafe else None
    doc = await _create(db, type_=data.type, phone=phone, name=data.name, email=data.email, cafe_id=cafe_id, message=data.message, source="diner")
    return {"number": doc["number"], "status": doc["status"], "due_at": doc["due_at"], "type_label": service.REQUEST_TYPES[data.type]}


@router.get("/public/privacy-requests/{number}")
async def diner_request_status(number: str, phone: str = Query(..., min_length=10, max_length=20), db=Depends(get_database)):
    r = await db.privacy_requests.find_one({"number": number.strip().upper(), "phone": service.clean_phone(phone)})
    if not r:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No request with that number for this mobile number.")
    return {"number": r["number"], "type_label": service.REQUEST_TYPES.get(r["type"]), "status": r["status"],
            "created_at": r["created_at"], "due_at": r["due_at"], "completed_at": r.get("completed_at"),
            "rejection_reason": r.get("rejection_reason")}


# =========================================================================== restaurants

@router.post("/privacy/requests", status_code=status.HTTP_201_CREATED)
async def restaurant_request(data: RestaurantRequest, user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)), db=Depends(get_database)):
    """A guest asked the restaurant in person; the restaurant passes it on (the platform verifies and acts)."""
    if user.role != UserRole.OWNER:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the restaurant owner can raise a privacy request.")
    phone = service.clean_phone(data.phone)
    if not phone:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Enter the guest's 10-digit mobile number.")
    doc = await _create(db, type_=data.type, phone=phone, name=data.name or "", email=None, cafe_id=user.cafe_id,
                        message=data.message, source="restaurant", by=user.email)
    return public_request(doc)


@router.get("/privacy/requests")
async def restaurant_requests(user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)), db=Depends(get_database)):
    rows = await db.privacy_requests.find({"cafe_id": user.cafe_id}).sort("created_at", -1).to_list(length=200)
    return [public_request(r) for r in rows]


@router.get("/privacy/access-log")
async def restaurant_access_log(user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)), db=Depends(get_database)):
    """For the owner: when the platform looked at this restaurant's guest data."""
    rows = await db.pii_access_log.find({"cafe_id": user.cafe_id, "actor_role": "platform_admin"}).sort("created_at", -1).to_list(length=100)
    return [{"actor": r.get("actor_name") or r.get("actor_email"), "action": r.get("action"), "reason": r.get("reason"),
             "subject": r.get("subject"), "at": r.get("created_at")} for r in rows]


# =========================================================================== platform admins

@router.get("/admin/privacy/requests")
async def admin_requests(
    status_filter: Optional[str] = Query(default=None, alias="status", max_length=20),
    user: StaffUserResponse = Depends(require_admin("privacy.view")),
    db=Depends(get_database),
):
    query: Dict[str, Any] = {}
    if status_filter == "open":
        query["status"] = {"$in": ["received", "verifying"]}
    elif status_filter:
        query["status"] = status_filter
    rows = await db.privacy_requests.find(query).sort("created_at", -1).to_list(length=500)
    now = utcnow()
    out = []
    for r in rows:
        item = public_request(r)
        due = r.get("due_at")
        item["overdue"] = r["status"] in ("received", "verifying") and due is not None and (due if due.tzinfo else due.replace(tzinfo=now.tzinfo)) < now
        out.append(item)
    counts = {s: await db.privacy_requests.count_documents({"status": s}) for s in ("received", "verifying", "completed", "rejected")}
    return {"counts": counts, "requests": out}


async def _req(db, req_id: str) -> Dict[str, Any]:
    r = await db.privacy_requests.find_one({"_id": service.oid(req_id)})
    if not r:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Request not found")
    return r


@router.get("/admin/privacy/requests/{req_id}")
async def admin_request(req_id: str, user: StaffUserResponse = Depends(require_admin("privacy.view")), db=Depends(get_database)):
    r = await _req(db, req_id)
    summary = await service.subject_summary(db, r["phone"], r.get("cafe_id"))
    await service.log_access(db, user, "request_view", cafe_id=r.get("cafe_id"), subject=r["phone"], detail=r["number"])
    return {**public_request(r, full=True), "data_held": summary}


@router.patch("/admin/privacy/requests/{req_id}")
async def admin_update_request(req_id: str, data: RequestUpdate, user: StaffUserResponse = Depends(require_admin("privacy.manage")), db=Depends(get_database)):
    r = await _req(db, req_id)
    changes = data.model_dump(exclude_unset=True)
    note = changes.pop("note", None)
    events = []
    if changes.get("verified"):
        changes.setdefault("status", "verifying" if r["status"] == "received" else r["status"])
        events.append(f"Identity verified by {user.email}" + (f" ({changes.get('verification_method')})" if changes.get("verification_method") else ""))
    if "status" in changes and changes["status"] != r["status"]:
        events.append(f"Status: {changes['status']} ({user.email})")
        if changes["status"] == "rejected":
            changes["rejection_reason"] = note or "Not specified"
            changes["completed_at"] = utcnow()
    if note:
        events.append(f"Note by {user.email}: {note}")
    update: Dict[str, Any] = {"$set": {**changes, "updated_at": utcnow()}}
    if events:
        update["$push"] = {"history": {"$each": [{"at": utcnow(), "event": e} for e in events]}}
    await db.privacy_requests.update_one({"_id": r["_id"]}, update)
    return public_request(await _req(db, req_id), full=True)


def _must_be_verified(r: Dict[str, Any]) -> None:
    if not r.get("verified"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Verify the person first (e.g. call the number, or match a recent order) and mark the request verified.")
    if r["status"] in ("completed", "rejected"):
        raise HTTPException(status.HTTP_409_CONFLICT, "This request is already closed.")


@router.post("/admin/privacy/requests/{req_id}/export")
async def admin_export(req_id: str, user: StaffUserResponse = Depends(require_admin("privacy.manage")), db=Depends(get_database)):
    """The person's data as JSON, to send them; completes an access request."""
    r = await _req(db, req_id)
    if r["type"] == "access":
        _must_be_verified(r)
    data = await service.export_subject(db, r["phone"], r.get("cafe_id"))
    await service.log_access(db, user, "export", cafe_id=r.get("cafe_id"), subject=r["phone"], reason=f"Request {r['number']}", count=len(data["orders"]))
    if r["type"] == "access":
        await db.privacy_requests.update_one({"_id": r["_id"]}, {"$set": {"status": "completed", "completed_at": utcnow(), "result": {"orders": len(data["orders"])}},
                                                                 "$push": {"history": {"at": utcnow(), "event": f"Data exported by {user.email}"}}})
    await audit(db, user, "privacy.export", "privacy_request", req_id, {"number": r["number"]})
    return data


@router.post("/admin/privacy/requests/{req_id}/erase")
async def admin_erase(req_id: str, data: Act, user: StaffUserResponse = Depends(require_admin("privacy.manage")), db=Depends(get_database)):
    r = await _req(db, req_id)
    if r["type"] != "erasure":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Only an erasure request deletes data.")
    _must_be_verified(r)
    result = await service.erase_subject(db, r["phone"], r.get("cafe_id"))
    await service.log_access(db, user, "erase", cafe_id=r.get("cafe_id"), subject=r["phone"], reason=data.reason or f"Request {r['number']}")
    await db.privacy_requests.update_one({"_id": r["_id"]}, {
        "$set": {"status": "completed", "completed_at": utcnow(), "result": result, "phone": service.phone_hash(r["phone"]),
                 "phone_masked_at_erasure": service.mask_phone(r["phone"])},
        "$push": {"history": {"at": utcnow(), "event": f"Data erased by {user.email}: {result}"}},
    })
    await audit(db, user, "privacy.erase", "privacy_request", req_id, {"number": r["number"], **result})
    return {"result": result}


@router.post("/admin/privacy/requests/{req_id}/correct")
async def admin_correct(req_id: str, data: Act, user: StaffUserResponse = Depends(require_admin("privacy.manage")), db=Depends(get_database)):
    r = await _req(db, req_id)
    if r["type"] != "correction":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Only a correction request changes data.")
    _must_be_verified(r)
    if not (data.corrected_name or "").strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Enter the corrected name.")
    n = await service.correct_subject(db, r["phone"], data.corrected_name, r.get("cafe_id"))
    await db.privacy_requests.update_one({"_id": r["_id"]}, {"$set": {"status": "completed", "completed_at": utcnow(), "result": {"guest_records": n}},
                                                             "$push": {"history": {"at": utcnow(), "event": f"Name corrected by {user.email}"}}})
    await audit(db, user, "privacy.correct", "privacy_request", req_id, {"number": r["number"]})
    return {"result": {"guest_records": n}}


@router.post("/admin/privacy/customers/{customer_id}/reveal")
async def reveal_customer(customer_id: str, data: Reveal, user: StaffUserResponse = Depends(require_admin("privacy.reveal")), db=Depends(get_database)):
    """The full phone and email of one guest, with a reason that goes into the access log."""
    c = await db.customers.find_one({"_id": service.oid(customer_id)})
    if not c:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Guest not found")
    await service.log_access(db, user, "reveal", cafe_id=c.get("cafe_id"), subject=c.get("phone"), reason=data.reason.strip())
    return {"id": customer_id, "phone": c.get("phone"), "email": c.get("email")}


@router.get("/admin/privacy/access-log")
async def access_log(
    action: Optional[str] = Query(default=None, max_length=30),
    actor: Optional[str] = Query(default=None, max_length=120),
    cafe_id: Optional[str] = None,
    before: Optional[datetime] = None,
    user: StaffUserResponse = Depends(require_admin("privacy.view")),
    db=Depends(get_database),
):
    query: Dict[str, Any] = {}
    if action:
        query["action"] = action
    if actor:
        import re

        query["actor_email"] = {"$regex": re.escape(actor), "$options": "i"}
    if cafe_id:
        query["cafe_id"] = cafe_id
    if before:
        query["created_at"] = {"$lt": before}
    rows = await db.pii_access_log.find(query).sort("created_at", -1).to_list(length=201)
    cafes = {str(c["_id"]): c.get("name") async for c in db.cafes.find({}, {"name": 1})}
    return {
        "entries": [{"id": str(r["_id"]), "actor": r.get("actor_name") or r.get("actor_email"), "actor_email": r.get("actor_email"),
                     "role": r.get("actor_role"), "support_view": r.get("support_view"), "action": r.get("action"),
                     "restaurant": cafes.get(r.get("cafe_id")) if r.get("cafe_id") else "All restaurants", "subject": r.get("subject"),
                     "count": r.get("count"), "reason": r.get("reason"), "detail": r.get("detail"), "at": r.get("created_at")} for r in rows[:200]],
        "has_more": len(rows) > 200,
    }


@router.get("/admin/privacy/settings")
async def get_privacy_settings(user: StaffUserResponse = Depends(require_admin("privacy.view")), db=Depends(get_database)):
    s = await service.privacy_settings(db)
    last = await db.privacy_retention_runs.find_one({}, sort=[("at", -1)])
    return {"settings": {k: s.get(k) for k in SETTING_KEYS}, "preview": await service.retention_preview(db),
            "last_run": {k: v for k, v in (last or {}).items() if k != "_id"} or None}


@router.put("/admin/privacy/settings")
async def save_privacy_settings(data: PrivacySettings, user: StaffUserResponse = Depends(require_admin("privacy.manage")), db=Depends(get_database)):
    changes = data.model_dump(exclude_unset=True)
    await update_platform_settings(db, changes, user.id)
    invalidate_settings_cache()
    await audit(db, user, "privacy.settings", "settings", "global", changes)
    return await get_privacy_settings(user, db)


@router.post("/admin/privacy/retention/run")
async def run_retention_now(user: StaffUserResponse = Depends(require_admin("privacy.manage")), db=Depends(get_database)):
    result = await service.run_retention(db, by=user.email, force=True)
    await audit(db, user, "privacy.retention_run", "settings", "global", result)
    return result
