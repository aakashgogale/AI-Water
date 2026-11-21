"""
Support tools.

Tickets      A restaurant (owner or staff) asks for help from its panel; platform admins answer, assign, change
             status and keep internal notes on the ticket that the restaurant never sees. Each side sees what
             is new for it.
Notes        Internal notes per restaurant, for admins only, pinnable.
View as      A platform admin opens the restaurant's own panel read-only for 30 minutes, with a reason. Every
             session (who, why, how many requests, last page) is kept and shown to the restaurant too.
"""
import uuid
from datetime import timedelta
from typing import Any, Dict, List, Optional
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from pymongo import ReturnDocument
from app.database import get_database
from app.modules.auth_tenancy.dependencies import check_admin_permission, get_current_user, require_admin, require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.auth_tenancy.security import create_access_token
from app.modules.platform.service import audit
from app.modules.realtime.event_bus import EventBus
from app.timeutil import utcnow

router = APIRouter(prefix="/v1", tags=["Support"])

CATEGORIES = ("orders", "payments", "menu", "tables_qr", "billing", "technical", "account", "other")
PRIORITIES = ("normal", "urgent")
STATUSES = ("open", "waiting_on_restaurant", "resolved", "closed")
VIEW_AS_MINUTES = 30


def RESTAURANT(user: StaffUserResponse = Depends(get_current_user)) -> StaffUserResponse:
    """The restaurant's own owner or staff (or a support "view as" session, which is read-only)."""
    if user.role not in (UserRole.OWNER, UserRole.STAFF):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Support tickets are raised from a restaurant's panel.")
    return user


def oid(value: str):
    return ObjectId(value) if ObjectId.is_valid(str(value)) else value


# =========================================================================== models

class TicketCreate(BaseModel):
    subject: str = Field(min_length=4, max_length=140)
    category: str = Field(default="other", pattern="^(" + "|".join(CATEGORIES) + ")$")
    priority: str = Field(default="normal", pattern="^(normal|urgent)$")
    message: str = Field(min_length=5, max_length=5000)
    page: Optional[str] = Field(default=None, max_length=200)


class MessageCreate(BaseModel):
    body: str = Field(min_length=1, max_length=5000)


class AdminMessage(MessageCreate):
    internal: bool = False


class TicketUpdate(BaseModel):
    status: Optional[str] = Field(default=None, pattern="^(" + "|".join(STATUSES) + ")$")
    priority: Optional[str] = Field(default=None, pattern="^(normal|urgent)$")
    assigned_to: Optional[str] = Field(default=None, max_length=64)  # admin id, or "" to unassign


class NoteCreate(BaseModel):
    body: str = Field(min_length=1, max_length=4000)
    pinned: bool = False


class NoteUpdate(BaseModel):
    body: Optional[str] = Field(default=None, min_length=1, max_length=4000)
    pinned: Optional[bool] = None


class ViewAsStart(BaseModel):
    cafe_id: str = Field(max_length=64)
    reason: str = Field(min_length=5, max_length=300)
    ticket_id: Optional[str] = Field(default=None, max_length=64)
    mode: Optional[str] = Field(default="read_only", description="'read_only' or 'manage'")


# =========================================================================== helpers

async def _next_number(db) -> str:
    doc = await db.counters.find_one_and_update(
        {"cafe_id": "platform", "key": "support_ticket"}, {"$inc": {"seq": 1}}, upsert=True, return_document=ReturnDocument.AFTER
    )
    return f"T-{int(doc['seq']):05d}"


def public_ticket(t: Dict[str, Any], for_support: bool = False) -> Dict[str, Any]:
    out = {
        "id": str(t["_id"]), "number": t.get("number"), "cafe_id": t.get("cafe_id"), "cafe_name": t.get("cafe_name"),
        "subject": t.get("subject"), "category": t.get("category"), "priority": t.get("priority"), "status": t.get("status"),
        "created_by": t.get("created_by"), "created_at": t.get("created_at"), "updated_at": t.get("updated_at"),
        "last_message_at": t.get("last_message_at"), "last_message_by": t.get("last_message_by"),
        "messages_count": int(t.get("messages_count") or 0), "page": t.get("page"),
        "unread": bool(t.get("unread_for_support") if for_support else t.get("unread_for_restaurant")),
        "assigned_to": t.get("assigned_to"),
    }
    if for_support:
        out["first_response_at"] = t.get("first_response_at")
    return out


def public_message(m: Dict[str, Any]) -> Dict[str, Any]:
    return {"id": str(m["_id"]), "author_type": m.get("author_type"), "author_name": m.get("author_name"), "body": m.get("body"),
            "internal": bool(m.get("internal")), "created_at": m.get("created_at")}


async def _own_ticket(db, user: StaffUserResponse, ticket_id: str) -> Dict[str, Any]:
    t = await db.support_tickets.find_one({"_id": oid(ticket_id), "cafe_id": user.cafe_id})
    if not t:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ticket not found")
    return t


async def _ticket(db, ticket_id: str) -> Dict[str, Any]:
    t = await db.support_tickets.find_one({"_id": oid(ticket_id)})
    if not t:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ticket not found")
    return t


async def _add_message(db, ticket_id, author_type: str, author_name: str, author_id: str, body: str, internal: bool = False) -> Dict[str, Any]:
    now = utcnow()
    doc = {"ticket_id": str(ticket_id), "author_type": author_type, "author_name": author_name, "author_id": author_id,
           "body": body.strip(), "internal": internal, "created_at": now}
    res = await db.support_messages.insert_one(doc)
    doc["_id"] = res.inserted_id
    return doc


def _restaurant_author(user: StaffUserResponse) -> str:
    return f"{user.name or user.email} ({user.role.value})"


# =========================================================================== restaurant panel

@router.get("/support/tickets")
async def my_tickets(user: StaffUserResponse = Depends(RESTAURANT), db=Depends(get_database)):
    rows = await db.support_tickets.find({"cafe_id": user.cafe_id}).sort("last_message_at", -1).to_list(length=200)
    return [public_ticket(t) for t in rows]


@router.get("/support/unread")
async def my_unread(user: StaffUserResponse = Depends(RESTAURANT), db=Depends(get_database)):
    return {"unread": await db.support_tickets.count_documents({"cafe_id": user.cafe_id, "unread_for_restaurant": True})}


@router.post("/support/tickets", status_code=status.HTTP_201_CREATED)
async def create_ticket(data: TicketCreate, user: StaffUserResponse = Depends(RESTAURANT), db=Depends(get_database)):
    cafe = await db.cafes.find_one({"_id": oid(user.cafe_id)}, {"name": 1})
    now = utcnow()
    doc = {
        "number": await _next_number(db), "cafe_id": user.cafe_id, "cafe_name": (cafe or {}).get("name"),
        "subject": data.subject.strip(), "category": data.category, "priority": data.priority, "status": "open",
        "page": data.page, "created_by": {"id": user.id, "name": user.name or user.email, "role": user.role.value},
        "assigned_to": None, "created_at": now, "updated_at": now, "last_message_at": now, "last_message_by": "restaurant",
        "messages_count": 1, "unread_for_support": True, "unread_for_restaurant": False,
    }
    res = await db.support_tickets.insert_one(doc)
    doc["_id"] = res.inserted_id
    await _add_message(db, res.inserted_id, "restaurant", _restaurant_author(user), user.id, data.message)
    return public_ticket(doc)


@router.get("/support/tickets/{ticket_id}")
async def my_ticket(ticket_id: str, user: StaffUserResponse = Depends(RESTAURANT), db=Depends(get_database)):
    t = await _own_ticket(db, user, ticket_id)
    if t.get("unread_for_restaurant") and not user.read_only:
        await db.support_tickets.update_one({"_id": t["_id"]}, {"$set": {"unread_for_restaurant": False}})
    msgs = await db.support_messages.find({"ticket_id": str(t["_id"]), "internal": {"$ne": True}}).sort("created_at", 1).to_list(length=500)
    return {**public_ticket(t), "messages": [public_message(m) for m in msgs]}


@router.post("/support/tickets/{ticket_id}/messages", status_code=status.HTTP_201_CREATED)
async def reply_as_restaurant(ticket_id: str, data: MessageCreate, user: StaffUserResponse = Depends(RESTAURANT), db=Depends(get_database)):
    t = await _own_ticket(db, user, ticket_id)
    if t.get("status") == "closed":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This ticket is closed. Open a new one, please.")
    msg = await _add_message(db, t["_id"], "restaurant", _restaurant_author(user), user.id, data.body)
    await db.support_tickets.update_one({"_id": t["_id"]}, {
        "$set": {"status": "open", "updated_at": msg["created_at"], "last_message_at": msg["created_at"], "last_message_by": "restaurant",
                 "unread_for_support": True},
        "$inc": {"messages_count": 1},
    })
    return public_message(msg)


@router.post("/support/tickets/{ticket_id}/close")
async def close_my_ticket(ticket_id: str, user: StaffUserResponse = Depends(RESTAURANT), db=Depends(get_database)):
    t = await _own_ticket(db, user, ticket_id)
    await db.support_tickets.update_one({"_id": t["_id"]}, {"$set": {"status": "resolved", "updated_at": utcnow(), "unread_for_support": True}})
    await _add_message(db, t["_id"], "system", "HelloTable", user.id, f"{_restaurant_author(user)} marked this as solved.")
    return public_ticket(await _ticket(db, ticket_id))


@router.get("/support/view-as-log")
async def my_view_as_log(user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)), db=Depends(get_database)):
    """Transparency for the owner: when the platform's support team looked at this panel, and why."""
    rows = await db.support_view_sessions.find({"cafe_id": user.cafe_id}).sort("started_at", -1).to_list(length=50)
    return [{"admin_name": r.get("admin_name"), "reason": r.get("reason"), "started_at": r.get("started_at"),
             "ended_at": r.get("ended_at") or r.get("expires_at")} for r in rows]


@router.post("/support/view-as/end")
async def end_view_as(user: StaffUserResponse = Depends(get_current_user), db=Depends(get_database)):
    """Ends the support view the caller is in (the only change a read-only view may make)."""
    if not user.view_as_session:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This is not a support view.")
    await db.support_view_sessions.update_one({"_id": user.view_as_session, "ended_at": None}, {"$set": {"ended_at": utcnow()}})
    return {"ended": True}


# =========================================================================== platform admins: tickets

@router.get("/admin/support/summary")
async def support_summary(user: StaffUserResponse = Depends(require_admin("support.view")), db=Depends(get_database)):
    active = {"status": {"$in": ["open", "waiting_on_restaurant"]}}
    return {
        "open": await db.support_tickets.count_documents({"status": "open"}),
        "unread": await db.support_tickets.count_documents({"unread_for_support": True, **active}),
        "urgent": await db.support_tickets.count_documents({"priority": "urgent", "status": "open"}),
        "unassigned": await db.support_tickets.count_documents({"assigned_to": None, "status": "open"}),
        "mine": await db.support_tickets.count_documents({"assigned_to.id": user.id, **active}),
    }


@router.get("/admin/support/tickets")
async def admin_tickets(
    status_filter: Optional[str] = Query(default=None, alias="status", max_length=30),
    assigned: Optional[str] = Query(default=None, pattern="^(me|none|any)$"),
    cafe_id: Optional[str] = None,
    q: Optional[str] = Query(default=None, max_length=80),
    user: StaffUserResponse = Depends(require_admin("support.view")),
    db=Depends(get_database),
):
    query: Dict[str, Any] = {}
    if status_filter == "active":
        query["status"] = {"$in": ["open", "waiting_on_restaurant"]}
    elif status_filter in STATUSES:
        query["status"] = status_filter
    if assigned == "me":
        query["assigned_to.id"] = user.id
    elif assigned == "none":
        query["assigned_to"] = None
    if cafe_id:
        query["cafe_id"] = cafe_id
    if q:
        import re

        rx = {"$regex": re.escape(q.strip()), "$options": "i"}
        query["$or"] = [{"subject": rx}, {"cafe_name": rx}, {"number": rx}]
    rows = await db.support_tickets.find(query).to_list(length=500)
    rank = {"open": 0, "waiting_on_restaurant": 1, "resolved": 2, "closed": 3}
    rows.sort(key=lambda t: (rank.get(t.get("status"), 9), 0 if t.get("priority") == "urgent" else 1,
                             -(t.get("last_message_at") or t["created_at"]).timestamp()))
    counts = {s: await db.support_tickets.count_documents({"status": s}) for s in STATUSES}
    return {"counts": counts, "tickets": [public_ticket(t, for_support=True) for t in rows]}


@router.get("/admin/support/tickets/{ticket_id}")
async def admin_ticket(ticket_id: str, user: StaffUserResponse = Depends(require_admin("support.view")), db=Depends(get_database)):
    t = await _ticket(db, ticket_id)
    if t.get("unread_for_support"):
        await db.support_tickets.update_one({"_id": t["_id"]}, {"$set": {"unread_for_support": False}})
    msgs = await db.support_messages.find({"ticket_id": str(t["_id"])}).sort("created_at", 1).to_list(length=1000)
    cafe = await db.cafes.find_one({"_id": oid(t["cafe_id"])}, {"name": 1, "owner_email": 1, "phone": 1, "city": 1, "plan": 1, "billing": 1, "slug": 1})
    other = await db.support_tickets.find({"cafe_id": t["cafe_id"], "_id": {"$ne": t["_id"]}}).sort("created_at", -1).to_list(length=10)
    return {
        **public_ticket(t, for_support=True),
        "messages": [public_message(m) for m in msgs],
        "restaurant": {
            "id": t["cafe_id"], "name": (cafe or {}).get("name"), "owner_email": (cafe or {}).get("owner_email"), "phone": (cafe or {}).get("phone"),
            "city": (cafe or {}).get("city"), "plan": (cafe or {}).get("plan"), "billing_status": ((cafe or {}).get("billing") or {}).get("status") or "free",
        },
        "other_tickets": [public_ticket(o, for_support=True) for o in other],
    }


@router.post("/admin/support/tickets/{ticket_id}/messages", status_code=status.HTTP_201_CREATED)
async def admin_reply(ticket_id: str, data: AdminMessage, user: StaffUserResponse = Depends(require_admin("support.manage")), db=Depends(get_database)):
    t = await _ticket(db, ticket_id)
    msg = await _add_message(db, t["_id"], "support", f"{user.name or user.email} · HelloTable support", user.id, data.body, internal=data.internal)
    if data.internal:
        await db.support_tickets.update_one({"_id": t["_id"]}, {"$set": {"updated_at": msg["created_at"]}})
        return public_message(msg)
    changes: Dict[str, Any] = {
        "updated_at": msg["created_at"], "last_message_at": msg["created_at"], "last_message_by": "support",
        "unread_for_restaurant": True, "unread_for_support": False,
    }
    if t.get("status") == "open":
        changes["status"] = "waiting_on_restaurant"
    if not t.get("first_response_at"):
        changes["first_response_at"] = msg["created_at"]
    if not t.get("assigned_to"):
        changes["assigned_to"] = {"id": user.id, "email": user.email, "name": user.name}
    await db.support_tickets.update_one({"_id": t["_id"]}, {"$set": changes, "$inc": {"messages_count": 1}})
    await EventBus(db).publish(cafe_id=t["cafe_id"], event_type="support.replied",
                               data={"ticket_id": str(t["_id"]), "number": t.get("number"), "subject": t.get("subject")})
    return public_message(msg)


@router.patch("/admin/support/tickets/{ticket_id}")
async def admin_update_ticket(ticket_id: str, data: TicketUpdate, user: StaffUserResponse = Depends(require_admin("support.manage")), db=Depends(get_database)):
    t = await _ticket(db, ticket_id)
    fields = data.model_dump(exclude_unset=True)
    changes: Dict[str, Any] = {"updated_at": utcnow()}
    notes: List[str] = []
    if "status" in fields and fields["status"] != t.get("status"):
        changes["status"] = fields["status"]
        notes.append(f"status → {fields['status'].replace('_', ' ')}")
        if fields["status"] in ("resolved", "closed"):
            changes["unread_for_restaurant"] = True
    if "priority" in fields and fields["priority"] != t.get("priority"):
        changes["priority"] = fields["priority"]
        notes.append(f"priority → {fields['priority']}")
    if "assigned_to" in fields:
        if not fields["assigned_to"]:
            changes["assigned_to"] = None
            notes.append("unassigned")
        else:
            admin = await db.staff_users.find_one({"_id": oid(fields["assigned_to"]), "role": "platform_admin", "is_active": {"$ne": False}})
            if not admin:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, "That admin does not exist or is switched off.")
            changes["assigned_to"] = {"id": str(admin["_id"]), "email": admin["email"], "name": admin.get("name")}
            notes.append(f"assigned to {admin.get('name') or admin['email']}")
    await db.support_tickets.update_one({"_id": t["_id"]}, {"$set": changes})
    if notes:
        await _add_message(db, t["_id"], "system", user.name or user.email, user.id, f"{user.name or user.email}: " + ", ".join(notes), internal=True)
        if "status" in changes and changes["status"] in ("resolved", "closed"):
            await _add_message(db, t["_id"], "system", "HelloTable", user.id, "HelloTable support marked this as solved. Reply here if it is not.")
            await EventBus(db).publish(cafe_id=t["cafe_id"], event_type="support.replied",
                                       data={"ticket_id": str(t["_id"]), "number": t.get("number"), "subject": t.get("subject")})
    return public_ticket(await _ticket(db, ticket_id), for_support=True)


@router.get("/admin/support/admins")
async def support_admins(user: StaffUserResponse = Depends(require_admin("support.view")), db=Depends(get_database)):
    """Who a ticket can be assigned to."""
    rows = await db.staff_users.find({"role": "platform_admin", "is_active": {"$ne": False}}, {"email": 1, "name": 1, "admin_role": 1}).to_list(length=200)
    return [{"id": str(r["_id"]), "email": r["email"], "name": r.get("name"), "admin_role": r.get("admin_role") or "super_admin"} for r in rows]


# =========================================================================== platform admins: internal notes

def public_note(n: Dict[str, Any], me: str) -> Dict[str, Any]:
    return {"id": str(n["_id"]), "cafe_id": n["cafe_id"], "body": n.get("body"), "pinned": bool(n.get("pinned")),
            "author_id": n.get("author_id"), "author": n.get("author"), "created_at": n.get("created_at"),
            "updated_at": n.get("updated_at"), "mine": n.get("author_id") == me}


@router.get("/admin/support/notes/{cafe_id}")
async def list_notes(cafe_id: str, user: StaffUserResponse = Depends(require_admin("support.view")), db=Depends(get_database)):
    rows = await db.restaurant_notes.find({"cafe_id": cafe_id}).sort([("pinned", -1), ("created_at", -1)]).to_list(length=200)
    return [public_note(n, user.id) for n in rows]


@router.post("/admin/support/notes/{cafe_id}", status_code=status.HTTP_201_CREATED)
async def add_note(cafe_id: str, data: NoteCreate, user: StaffUserResponse = Depends(require_admin("support.manage")), db=Depends(get_database)):
    if not ObjectId.is_valid(cafe_id) or not await db.cafes.find_one({"_id": ObjectId(cafe_id)}, {"_id": 1}):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Restaurant not found")
    now = utcnow()
    doc = {"cafe_id": cafe_id, "body": data.body.strip(), "pinned": data.pinned, "author_id": user.id,
           "author": user.name or user.email, "created_at": now, "updated_at": now}
    res = await db.restaurant_notes.insert_one(doc)
    doc["_id"] = res.inserted_id
    return public_note(doc, user.id)


@router.patch("/admin/support/notes/note/{note_id}")
async def edit_note(note_id: str, data: NoteUpdate, user: StaffUserResponse = Depends(require_admin("support.manage")), db=Depends(get_database)):
    note = await db.restaurant_notes.find_one({"_id": oid(note_id)})
    if not note:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Note not found")
    fields = data.model_dump(exclude_unset=True)
    if "body" in fields and note.get("author_id") != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the person who wrote a note can change its text.")
    if "body" in fields:
        fields["body"] = fields["body"].strip()
    updated = await db.restaurant_notes.find_one_and_update({"_id": note["_id"]}, {"$set": {**fields, "updated_at": utcnow()}},
                                                            return_document=ReturnDocument.AFTER)
    return public_note(updated, user.id)


@router.delete("/admin/support/notes/note/{note_id}")
async def delete_note(note_id: str, user: StaffUserResponse = Depends(require_admin("support.manage")), db=Depends(get_database)):
    note = await db.restaurant_notes.find_one({"_id": oid(note_id)})
    if not note:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Note not found")
    if note.get("author_id") != user.id and user.admin_role != "super_admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the author or a super admin can delete a note.")
    await db.restaurant_notes.delete_one({"_id": note["_id"]})
    await audit(db, user, "support.note_deleted", "cafe", note["cafe_id"], {"body": (note.get("body") or "")[:200]})
    return {"deleted": True}


# =========================================================================== platform admins: view as restaurant

@router.post("/admin/support/view-as")
async def start_view_as(data: ViewAsStart, user: StaffUserResponse = Depends(require_admin("support.impersonate")), db=Depends(get_database)):
    """A login to the restaurant's panel. Super admins can open with full edit access (mode='manage')."""
    cafe = await db.cafes.find_one({"_id": oid(data.cafe_id)}, {"name": 1, "slug": 1, "business_type": 1})
    if not cafe:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Restaurant not found")
    admin = await db.staff_users.find_one({"_id": oid(user.id)}, {"token_version": 1, "name": 1})
    now = utcnow()
    session_id = uuid.uuid4().hex
    expires = now + timedelta(minutes=VIEW_AS_MINUTES)
    is_manage = data.mode == "manage" and user.admin_role == "super_admin"
    mode_str = "manage" if is_manage else "read_only"
    await db.support_view_sessions.insert_one({
        "_id": session_id, "cafe_id": data.cafe_id, "cafe_name": cafe.get("name"), "admin_id": user.id, "admin_email": user.email,
        "admin_name": user.name or user.email, "reason": data.reason.strip(), "ticket_id": data.ticket_id,
        "mode": mode_str, "started_at": now, "expires_at": expires, "ended_at": None, "requests": 0,
    })
    await audit(db, user, "support.view_as", "cafe", data.cafe_id, {"reason": data.reason.strip(), "session": session_id, "ticket_id": data.ticket_id, "mode": mode_str})
    if data.ticket_id and ObjectId.is_valid(data.ticket_id):
        await _add_message(db, oid(data.ticket_id), "system", user.name or user.email, user.id,
                           f"{user.name or user.email} opened the restaurant's panel ({mode_str}): {data.reason.strip()}", internal=True)
    admin_title = "Super Admin" if is_manage else "HelloTable support"
    token = create_access_token({
        "sub": user.id, "email": user.email, "name": f"{user.name or user.email} ({admin_title})",
        "role": UserRole.OWNER.value, "cafe_id": data.cafe_id, "tv": int((admin or {}).get("token_version") or 0),
        "view_as": {"session": session_id, "mode": mode_str},
    }, expires_delta=timedelta(minutes=VIEW_AS_MINUTES))
    return {
        "session_id": session_id,
        "expires_at": expires,
        # The restaurant panel stores this as its login, for this browser tab only.
        "panel_session": {
            "access_token": token, "token_type": "bearer", "role": "owner", "cafe_id": data.cafe_id,
            "name": f"{user.name or user.email} ({admin_title})", "cafe_name": cafe.get("name"), "cafe_slug": cafe.get("slug"),
            "business_type": cafe.get("business_type") or "restaurant", "status": "approved",
            "view_as": {
                "session_id": session_id,
                "admin": user.name or user.email,
                "expires_at": expires.isoformat(),
                "reason": data.reason.strip(),
                "mode": mode_str,
            },
        },
    }


@router.get("/admin/support/view-as-sessions")
async def view_as_sessions(
    cafe_id: Optional[str] = None,
    user: StaffUserResponse = Depends(require_admin("support.view")),
    db=Depends(get_database),
):
    query = {"cafe_id": cafe_id} if cafe_id else {}
    rows = await db.support_view_sessions.find(query).sort("started_at", -1).to_list(length=200)
    now = utcnow()
    out = []
    for r in rows:
        exp = r.get("expires_at")
        if exp is not None and exp.tzinfo is None:
            from datetime import timezone

            exp = exp.replace(tzinfo=timezone.utc)
        out.append({
            "id": r["_id"], "cafe_id": r.get("cafe_id"), "cafe_name": r.get("cafe_name"), "admin_email": r.get("admin_email"),
            "admin_name": r.get("admin_name"), "reason": r.get("reason"), "ticket_id": r.get("ticket_id"), "started_at": r.get("started_at"),
            "ended_at": r.get("ended_at"), "expires_at": exp, "requests": int(r.get("requests") or 0), "last_path": r.get("last_path"),
            "active": not r.get("ended_at") and exp is not None and exp > now,
        })
    return out


@router.post("/admin/support/view-as-sessions/{session_id}/end")
async def admin_end_view_as(session_id: str, user: StaffUserResponse = Depends(require_admin("support.view")), db=Depends(get_database)):
    s = await db.support_view_sessions.find_one({"_id": session_id})
    if not s:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Session not found")
    if s.get("admin_id") != user.id:
        check_admin_permission(user, "admins.manage")  # ending someone else's session is for super admins
    await db.support_view_sessions.update_one({"_id": session_id, "ended_at": None}, {"$set": {"ended_at": utcnow()}})
    return {"ended": True}
