"""
Reservations and waitlist (M9), per restaurant.

    reservations      {cafe_id, code, client_ref (unique per restaurant), source: online|staff|phone|walk_in|<platform>,
                       name, phone, party_size, start_at, end_at, table_numbers, status, notes, overbooked,
                       notify: {confirm, confirm_tries, reminder, reminder_tries}, history[], seated_at, created_at, updated_at}
    reservation_locks {cafe_id, table, at (a 15-minute step), owner ("res:<id>" | "wait:<id>"), expires_at}
                      unique (cafe_id, table, at): one owner per table per step, so a table is never double-booked
                      (no transaction needed; a hold that loses a race gives back what it took).
    waitlist          {cafe_id, client_ref, name, phone, party_size, status: waiting|called|seated|left|no_show,
                       source: door|online, table_number, joined_at, called_at, seated_at, history[]}

Statuses: requested → confirmed → seated → completed, or cancelled / no_show. Every change is a compare-and-set.
Guest links carry "<id>.<signature>" (HMAC of the id), so nothing secret is stored and a retry gets the same link.
"""
import asyncio
import hashlib
import hmac
import secrets
import string
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional, Sequence, Tuple

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.logging import logger
from app.modules.reservations import engine
from app.modules.reservations.engine import ReservationError
from app.timeutil import IST, as_utc, utcnow

UPCOMING = ("requested", "confirmed")
HOLDING = ("requested", "confirmed", "seated")
WAITING = ("waiting", "called")
ACTIONS: Dict[str, Tuple[Tuple[str, ...], str]] = {
    "confirm": (("requested",), "confirmed"),
    "seat": (UPCOMING, "seated"),
    "complete": (("seated",), "completed"),
    "cancel": (UPCOMING, "cancelled"),
    "no_show": (UPCOMING, "no_show"),
}
WAIT_ACTIONS: Dict[str, Tuple[Tuple[str, ...], str]] = {
    "call": (("waiting", "called"), "called"),
    "seat": (WAITING, "seated"),
    "remove": (WAITING, "left"),
}
CODE_CHARS = string.ascii_uppercase.replace("O", "").replace("I", "") + "23456789"
SWEEP_SECONDS = 60
MAX_TRIES = 3


class NoTable(ReservationError):
    """No table is free (409)."""


class Conflict(ReservationError):
    """The booking changed meanwhile, or the action isn't allowed in its status (409)."""


def _oid(value):
    return ObjectId(value) if isinstance(value, str) and ObjectId.is_valid(value) else value


# --------------------------------------------------------------------------- settings

async def rules_for(db, cafe_id: str) -> Dict[str, Any]:
    cafe = await db.cafes.find_one({"_id": _oid(cafe_id)}, {"reservations": 1})
    return engine.settings_of(cafe or {})


async def program_on(db, cafe_id: str) -> bool:
    """The restaurant's switch, the platform flag and the plan must all allow it."""
    from app.core import flags
    from app.modules.platform.entitlements import feature_enabled

    return bool((await rules_for(db, cafe_id))["enabled"]) and await flags.flag_on(db, "reservations.booking", cafe_id) \
        and await feature_enabled(db, cafe_id, "reservations")


async def tables_of(db, cafe_id: str) -> List[Dict[str, Any]]:
    rows = await db.tables.find({"cafe_id": cafe_id}, {"number": 1, "capacity": 1, "is_active": 1}).to_list(length=500)
    return [{"number": str(t["number"]), "capacity": int(t.get("capacity") or 4), "is_active": t.get("is_active", True)} for t in rows]


# --------------------------------------------------------------------------- guest links

def link_token(kind: str, doc_id: str) -> str:
    from app.config import settings

    sig = hmac.new(settings.SECRET_KEY.encode(), f"{kind}:{doc_id}".encode(), hashlib.sha256).hexdigest()[:32]
    return f"{doc_id}.{sig}"


def read_token(kind: str, token: str) -> Optional[str]:
    doc_id, _, _sig = (token or "").partition(".")
    if not ObjectId.is_valid(doc_id) or not hmac.compare_digest(link_token(kind, doc_id), token or ""):
        return None
    return doc_id


# --------------------------------------------------------------------------- table locks

async def hold(db, cafe_id: str, owner: str, tables: Sequence[str], start: datetime, end: datetime) -> bool:
    """Holds every step of [start, end) on every table for `owner`, or nothing. Steps it already holds are kept."""
    taken: List[Any] = []
    for table in tables:
        for at in engine.lock_steps(start, end):
            try:
                res = await db.reservation_locks.update_one(
                    {"cafe_id": cafe_id, "table": str(table), "at": at, "owner": owner},
                    {"$setOnInsert": {"expires_at": at + timedelta(days=2)}}, upsert=True)
            except DuplicateKeyError:
                if taken:
                    await db.reservation_locks.delete_many({"_id": {"$in": taken}})
                return False
            if res.upserted_id is not None:
                taken.append(res.upserted_id)
    return True


async def hold_free_steps(db, cafe_id: str, owner: str, tables: Sequence[str], start: datetime, end: datetime) -> List[str]:
    """Seating now: holds whatever steps are free and returns the owners that hold the rest (bookings about to arrive)."""
    clashes: List[str] = []
    for table in tables:
        for at in engine.lock_steps(start, end):
            try:
                await db.reservation_locks.update_one(
                    {"cafe_id": cafe_id, "table": str(table), "at": at, "owner": owner},
                    {"$setOnInsert": {"expires_at": at + timedelta(days=2)}}, upsert=True)
            except DuplicateKeyError:
                other = await db.reservation_locks.find_one({"cafe_id": cafe_id, "table": str(table), "at": at})
                if other and other["owner"] not in clashes:
                    clashes.append(other["owner"])
    return clashes


async def release(db, cafe_id: str, owner: str, keep: Optional[Sequence[Tuple[str, datetime]]] = None) -> None:
    """Gives back the owner's steps, except `keep` [(table, at)]."""
    if not keep:
        await db.reservation_locks.delete_many({"cafe_id": cafe_id, "owner": owner})
        return
    wanted = {(str(t), as_utc(a)) for t, a in keep}
    drop = [r["_id"] async for r in db.reservation_locks.find({"cafe_id": cafe_id, "owner": owner})
            if (r["table"], as_utc(r["at"])) not in wanted]
    if drop:
        await db.reservation_locks.delete_many({"_id": {"$in": drop}})


async def busy_map(db, cafe_id: str, start: datetime, end: datetime, *, ignore: Optional[str] = None) -> Dict[str, set]:
    """table → the held steps in [start, end) (not counting `ignore`'s own)."""
    out: Dict[str, set] = {}
    async for r in db.reservation_locks.find({"cafe_id": cafe_id, "at": {"$gte": engine.floor_step(start), "$lt": end}}):
        if r["owner"] != ignore:
            out.setdefault(r["table"], set()).add(as_utc(r["at"]))
    return out


async def assign(db, cafe_id: str, owner: str, party: int, start: datetime, end: datetime,
                 wanted: Optional[Sequence[str]] = None) -> List[str]:
    """Holds `wanted` tables, or the smallest free table that seats the party. [] when none could be held."""
    if wanted:
        known = {t["number"] for t in await tables_of(db, cafe_id)}
        missing = [t for t in wanted if str(t) not in known]
        if missing:
            raise ReservationError(f"No table {', '.join(missing)}")
        return list(wanted) if await hold(db, cafe_id, owner, [str(t) for t in wanted], start, end) else []
    busy = await busy_map(db, cafe_id, start, end, ignore=owner)
    steps = set(engine.lock_steps(start, end))
    tables = await tables_of(db, cafe_id)
    for number in engine.free_candidates(tables, party, {t for t, s in busy.items() if s & steps}):
        if await hold(db, cafe_id, owner, [number], start, end):  # lost a race: try the next table
            return [number]
    return []


# --------------------------------------------------------------------------- bookings

def _history(status: str, actor: Optional[Dict[str, str]], note: Optional[str] = None) -> Dict[str, Any]:
    return {"status": status, "at": utcnow(), "by": (actor or {}).get("name") or (actor or {}).get("type") or "system",
            **({"note": note} if note else {})}


def _actor(user) -> Dict[str, str]:
    return {"type": "staff", "id": str(getattr(user, "id", "")), "name": getattr(user, "name", None) or getattr(user, "email", "") or "staff"}


async def _new_code(db, cafe_id: str) -> str:
    for _ in range(8):
        code = "".join(secrets.choice(CODE_CHARS) for _ in range(6))
        if not await db.reservations.find_one({"cafe_id": cafe_id, "code": code}, {"_id": 1}):
            return code
    raise ReservationError("Try again")


async def create(db, cafe_id: str, data: Dict[str, Any], *, source: str, actor: Optional[Dict[str, str]] = None,
                 online: bool = False, allow_overbook: bool = False, now: Optional[datetime] = None) -> Tuple[Dict[str, Any], bool]:
    """(booking, created). The same client_ref returns the first booking (a retry never books twice)."""
    from app.modules.customers.phone import clean_phone

    now = now or utcnow()
    rules = await rules_for(db, cafe_id)
    ref = str(data.get("client_ref") or "").strip()
    if not ref:
        raise ReservationError("client_ref is required")
    found = await db.reservations.find_one({"cafe_id": cafe_id, "client_ref": ref})
    if found:
        return found, False
    party = int(data["party_size"])
    start = as_utc(data["start_at"]).replace(second=0, microsecond=0)
    phone = clean_phone(data.get("phone"))
    name = str(data.get("name") or "").strip()[:60]
    if party < 1 or party > 100:
        raise ReservationError("Party size must be 1 to 100")
    if online:
        if not phone or not name:
            raise ReservationError("Enter your name and a 10-digit mobile number")
        engine.check_online(rules, start, party, now)
        upcoming = await db.reservations.count_documents(
            {"cafe_id": cafe_id, "phone": phone, "status": {"$in": list(UPCOMING)}, "start_at": {"$gte": now}})
        if upcoming >= int(rules["max_upcoming_per_phone"]):
            raise ReservationError("You already have bookings coming up here. Change one of those instead.")
    elif source != "walk_in" and start < now - timedelta(hours=12):
        raise ReservationError("That time has passed")
    end = start + timedelta(minutes=int(rules["turn_minutes"]))
    rid = ObjectId()
    owner = f"res:{rid}"
    tables = await assign(db, cafe_id, owner, party, start, end, data.get("table_numbers") or None)
    if not tables and not allow_overbook:
        raise NoTable(f"No table for {party} is free at {start.astimezone(IST):%d %b %H:%M}")
    status = "requested" if online and rules["review_online"] else ("seated" if source == "walk_in" else "confirmed")
    doc = {
        "_id": rid, "cafe_id": cafe_id, "code": await _new_code(db, cafe_id), "client_ref": ref, "source": source,
        "name": name or "Guest", "phone": phone, "party_size": party, "start_at": start, "end_at": end,
        "table_numbers": tables, "status": status, "notes": str(data.get("notes") or "").strip()[:300],
        "overbooked": not tables, "external_ref": data.get("external_ref"),
        "notify": {"confirm": None if phone and status == "confirmed" else "skip", "confirm_tries": 0,
                   "reminder": None if phone and start - now > timedelta(hours=int(rules["reminder_hours"])) else "skip", "reminder_tries": 0},
        "history": [_history(status, actor, "booked")], "created_at": now, "updated_at": now,
        **({"seated_at": now} if status == "seated" else {}),
    }
    try:
        await db.reservations.insert_one(doc)
    except DuplicateKeyError:  # the same client_ref raced in
        await release(db, cafe_id, owner)
        return await db.reservations.find_one({"cafe_id": cafe_id, "client_ref": ref}), False
    return doc, True


async def update(db, cafe_id: str, res_id: str, changes: Dict[str, Any], actor: Dict[str, str]) -> Dict[str, Any]:
    """Change the guest's details, or move the booking (time, party or tables): the new tables are held first."""
    from app.modules.customers.phone import clean_phone

    doc = await db.reservations.find_one({"_id": _oid(res_id), "cafe_id": cafe_id})
    if not doc:
        raise LookupError("Booking not found")
    if doc["status"] not in UPCOMING:
        raise Conflict(f"A {doc['status'].replace('_', '-')} booking can't be changed")
    sets: Dict[str, Any] = {}
    for key in ("name", "notes"):
        if key in changes and changes[key] is not None:
            sets[key] = str(changes[key]).strip()[: 60 if key == "name" else 300]
    if changes.get("phone") is not None:
        sets["phone"] = clean_phone(changes["phone"])
    moving = any(changes.get(k) is not None for k in ("start_at", "party_size", "table_numbers"))
    if moving:
        rules = await rules_for(db, cafe_id)
        start = as_utc(changes.get("start_at") or doc["start_at"]).replace(second=0, microsecond=0)
        party = int(changes.get("party_size") or doc["party_size"])
        end = start + timedelta(minutes=int(rules["turn_minutes"]))
        owner = f"res:{doc['_id']}"
        wanted = changes.get("table_numbers")
        tables = await assign(db, cafe_id, owner, party, start, end, wanted if wanted else None)
        if not tables and not changes.get("allow_overbook"):
            raise NoTable(f"No table for {party} is free at {start.astimezone(IST):%d %b %H:%M}")
        await release(db, cafe_id, owner, [(t, at) for t in tables for at in engine.lock_steps(start, end)])
        sets.update({"start_at": start, "end_at": end, "party_size": party, "table_numbers": tables, "overbooked": not tables})
        if as_utc(doc["start_at"]) != start:
            sets["notify.reminder"] = None if sets.get("phone", doc.get("phone")) else "skip"
            sets["notify.reminder_tries"] = 0
    if not sets:
        return doc
    sets["updated_at"] = utcnow()
    out = await db.reservations.find_one_and_update(
        {"_id": doc["_id"], "status": {"$in": list(UPCOMING)}},
        {"$set": sets, "$push": {"history": _history(doc["status"], actor, "changed")}}, return_document=ReturnDocument.AFTER)
    if not out:
        raise Conflict("The booking changed meanwhile; reload")
    return out


async def act(db, cafe_id: str, res_id: str, action: str, actor: Dict[str, str], *, tables: Optional[Sequence[str]] = None,
              reason: Optional[str] = None) -> Tuple[Dict[str, Any], List[str]]:
    """(booking, warnings). confirm | seat (optionally at other tables) | complete | cancel | no_show."""
    if action not in ACTIONS:
        raise ReservationError(f"Unknown action: {action}")
    allowed, to = ACTIONS[action]
    now = utcnow()
    sets: Dict[str, Any] = {"status": to, "updated_at": now}
    if action == "seat":
        sets["seated_at"] = now
        if tables:
            sets["table_numbers"] = [str(t) for t in tables]
    if action == "confirm":
        sets["notify.confirm"] = None
    if action in ("cancel", "no_show", "complete"):
        sets["ended_at"] = now
    doc = await db.reservations.find_one_and_update(
        {"_id": _oid(res_id), "cafe_id": cafe_id, "status": {"$in": list(allowed)}},
        {"$set": sets, "$push": {"history": _history(to, actor, reason)}}, return_document=ReturnDocument.AFTER)
    if not doc:
        found = await db.reservations.find_one({"_id": _oid(res_id), "cafe_id": cafe_id}, {"status": 1})
        if not found:
            raise LookupError("Booking not found")
        raise Conflict(f"The booking is {found['status'].replace('_', '-')}; it can't be {to.replace('_', '-')}")
    if not doc.get("phone"):
        await db.reservations.update_one({"_id": doc["_id"]}, {"$set": {"notify.confirm": "skip"}})
    owner = f"res:{doc['_id']}"
    warnings: List[str] = []
    if action == "seat":
        rules = await rules_for(db, cafe_id)
        start, end = now, now + timedelta(minutes=int(rules["turn_minutes"]))
        seat_at = doc.get("table_numbers") or []
        clashes = await hold_free_steps(db, cafe_id, owner, seat_at, start, end)
        await release(db, cafe_id, owner, [(t, at) for t in seat_at for at in engine.lock_steps(start, end)])
        await db.reservations.update_one({"_id": doc["_id"]}, {"$set": {"end_at": end}})
        warnings = await describe_clashes(db, cafe_id, clashes)
    elif action in ("cancel", "no_show", "complete"):
        await release(db, cafe_id, owner)
    return doc, warnings


async def describe_clashes(db, cafe_id: str, owners: Sequence[str]) -> List[str]:
    out = []
    for owner in owners:
        kind, _, oid = owner.partition(":")
        if kind == "res":
            r = await db.reservations.find_one({"_id": _oid(oid), "cafe_id": cafe_id}, {"name": 1, "start_at": 1, "party_size": 1, "table_numbers": 1})
            if r:
                out.append(f"Table {', '.join(r.get('table_numbers') or [])} is booked for {r['name']} ({r['party_size']}) "
                           f"at {as_utc(r['start_at']).astimezone(IST):%H:%M}")
        else:
            out.append("Part of that time is held by a waitlist party")
    return out


async def guest_stats(db, cafe_id: str, phones: Sequence[str]) -> Dict[str, Dict[str, int]]:
    """phone → {visits, no_shows, cancelled} at this restaurant."""
    out: Dict[str, Dict[str, int]] = {}
    phones = [p for p in set(phones) if p]
    if not phones:
        return out
    async for r in db.reservations.find({"cafe_id": cafe_id, "phone": {"$in": phones}, "status": {"$in": ["seated", "completed", "no_show", "cancelled"]}},
                                        {"phone": 1, "status": 1}):
        s = out.setdefault(r["phone"], {"visits": 0, "no_shows": 0, "cancelled": 0})
        s["visits" if r["status"] in ("seated", "completed") else "no_shows" if r["status"] == "no_show" else "cancelled"] += 1
    return out


async def availability(db, cafe_id: str, day, party: int, *, online: bool, now: Optional[datetime] = None) -> List[Dict[str, Any]]:
    """The day's start times and whether a table that seats the party is free for the whole turn."""
    now = now or utcnow()
    rules = await rules_for(db, cafe_id)
    times = engine.slot_times(day, rules)
    if not times:
        return []
    turn = timedelta(minutes=int(rules["turn_minutes"]))
    busy = await busy_map(db, cafe_id, times[0], times[-1] + turn)
    tables = engine.fitting_tables(await tables_of(db, cafe_id), party)
    out = []
    for at in times:
        if online:
            try:
                engine.check_online(rules, at, party, now)
            except ReservationError:
                continue
        steps = set(engine.lock_steps(at, at + turn))
        free = sum(1 for t in tables if not busy.get(t["number"], set()) & steps)
        out.append({"at": at, "available": free > 0, "tables_free": free})
    return out


# --------------------------------------------------------------------------- waitlist

async def waitlist_add(db, cafe_id: str, data: Dict[str, Any], *, source: str, actor: Optional[Dict[str, str]] = None) -> Tuple[Dict[str, Any], bool]:
    from app.modules.customers.phone import clean_phone

    ref = str(data.get("client_ref") or "").strip()
    if not ref:
        raise ReservationError("client_ref is required")
    found = await db.waitlist.find_one({"cafe_id": cafe_id, "client_ref": ref})
    if found:
        return found, False
    party = int(data["party_size"])
    if party < 1 or party > 100:
        raise ReservationError("Party size must be 1 to 100")
    phone = clean_phone(data.get("phone"))
    if source == "online":
        if not phone:
            raise ReservationError("Enter a 10-digit mobile number")
        if await db.waitlist.find_one({"cafe_id": cafe_id, "phone": phone, "status": {"$in": list(WAITING)}}, {"_id": 1}):
            raise ReservationError("You're already in the queue")
    now = utcnow()
    doc = {"_id": ObjectId(), "cafe_id": cafe_id, "client_ref": ref, "name": str(data.get("name") or "Guest").strip()[:60] or "Guest",
           "phone": phone, "party_size": party, "status": "waiting", "source": source, "notes": str(data.get("notes") or "").strip()[:200],
           "joined_at": now, "updated_at": now, "history": [_history("waiting", actor, "joined")]}
    try:
        await db.waitlist.insert_one(doc)
    except DuplicateKeyError:
        return await db.waitlist.find_one({"cafe_id": cafe_id, "client_ref": ref}), False
    return doc, True


async def table_free_times(db, cafe_id: str, now: datetime, turn_minutes: int) -> Dict[str, datetime]:
    """table → when it can next take a party for a whole turn: after its current guests (first order + turn) and
    clear of bookings and waitlist holds (looking 12 hours ahead)."""
    from app.modules.floor.service import ACTIVE

    occupied: Dict[str, datetime] = {}
    async for o in db.orders.find({"cafe_id": cafe_id, "order_status": {"$in": ACTIVE}, "order_type": {"$nin": ["takeaway", "phone"]},
                                   "table_number": {"$nin": [None, ""]}}, {"table_number": 1, "created_at": 1}):
        t, at = str(o["table_number"]), as_utc(o.get("created_at")) or now
        occupied[t] = min(occupied.get(t, at), at)
    turn = timedelta(minutes=turn_minutes)
    busy = await busy_map(db, cafe_id, now, now + timedelta(hours=12) + turn)
    step = timedelta(minutes=engine.LOCK_MINUTES)
    out: Dict[str, datetime] = {}
    for t in await tables_of(db, cafe_id):
        if not t["is_active"]:
            continue
        number = t["number"]
        at = max(now, occupied[number] + turn) if number in occupied else now
        at = max(engine.floor_step(at), engine.floor_step(now))
        held = busy.get(number, set())
        for _ in range(48):  # walk forward until a whole turn is clear
            if not held & set(engine.lock_steps(at, at + turn)):
                break
            at += step
        out[number] = max(at, now)
    return out


async def waitlist_board(db, cafe_id: str, now: Optional[datetime] = None) -> List[Dict[str, Any]]:
    """The queue in order, each with its place and estimated wait in minutes (None: no table seats the party)."""
    now = now or utcnow()
    rules = await rules_for(db, cafe_id)
    rows = await db.waitlist.find({"cafe_id": cafe_id, "status": {"$in": list(WAITING)}}).sort("joined_at", 1).to_list(length=300)
    tables = await tables_of(db, cafe_id)
    free = await table_free_times(db, cafe_id, now, int(rules["turn_minutes"]))
    waits = engine.queue_waits(now, tables, free, [int(r["party_size"]) for r in rows], int(rules["turn_minutes"]))
    return [{**r, "position": i + 1, "estimated_wait_minutes": waits[i]} for i, r in enumerate(rows)]


async def waitlist_act(db, cafe_id: str, entry_id: str, action: str, actor: Dict[str, str], *, table: Optional[str] = None,
                       cafe_name: str = "") -> Tuple[Dict[str, Any], List[str]]:
    if action not in WAIT_ACTIONS:
        raise ReservationError(f"Unknown action: {action}")
    allowed, to = WAIT_ACTIONS[action]
    now = utcnow()
    sets: Dict[str, Any] = {"status": to, "updated_at": now}
    if action == "call":
        sets["called_at"] = now
    if action == "seat":
        if not table:
            raise ReservationError("Pick a table")
        if str(table) not in {t["number"] for t in await tables_of(db, cafe_id)}:
            raise ReservationError(f"No table {table}")
        sets.update({"seated_at": now, "table_number": str(table)})
    doc = await db.waitlist.find_one_and_update(
        {"_id": _oid(entry_id), "cafe_id": cafe_id, "status": {"$in": list(allowed)}},
        {"$set": sets, "$push": {"history": _history(to, actor)}}, return_document=ReturnDocument.AFTER)
    if not doc:
        found = await db.waitlist.find_one({"_id": _oid(entry_id), "cafe_id": cafe_id}, {"status": 1})
        if not found:
            raise LookupError("Not in the waitlist")
        raise Conflict(f"This party is already {found['status'].replace('_', '-')}")
    warnings: List[str] = []
    if action == "call":
        sent = await send_whatsapp(doc.get("phone"), [doc["name"], cafe_name], "waitlist") if doc.get("phone") else None
        await db.waitlist.update_one({"_id": doc["_id"]}, {"$set": {"notified": bool(sent)}})
        doc["notified"] = bool(sent)
        if not sent:
            warnings.append("No WhatsApp sent: call out their name" if doc.get("phone") else "No mobile number: call out their name")
    if action == "seat":
        rules = await rules_for(db, cafe_id)
        clashes = await hold_free_steps(db, cafe_id, f"wait:{doc['_id']}", [str(table)], now, now + timedelta(minutes=int(rules["turn_minutes"])))
        warnings = await describe_clashes(db, cafe_id, clashes)
    if action == "remove":
        await release(db, cafe_id, f"wait:{doc['_id']}")
    return doc, warnings


# --------------------------------------------------------------------------- WhatsApp

async def send_whatsapp(phone: Optional[str], params: List[str], kind: str) -> Optional[bool]:
    """True sent, False failed (retry), None not set up (don't retry)."""
    from app.config import settings
    from app.modules.briefs.whatsapp import send_template

    if not phone or not settings.whatsapp_configured:
        return None
    template = {"confirm": settings.WHATSAPP_BOOKING_TEMPLATE, "reminder": settings.WHATSAPP_BOOKING_REMINDER_TEMPLATE,
                "waitlist": settings.WHATSAPP_WAITLIST_TEMPLATE}[kind]
    ok, _ = await send_template(f"91{phone[-10:]}", params, template)
    return bool(ok)


def manage_url(doc: Dict[str, Any]) -> str:
    from app.config import settings

    return f"{settings.PUBLIC_APP_URL.rstrip('/')}/booking/{link_token('res', str(doc['_id']))}"


async def _notify(db, doc: Dict[str, Any], kind: str, cafe_name: str) -> None:
    """Claims the message (so two workers never both send it), sends, and records the result; up to 3 tries."""
    field = f"notify.{kind}"
    claimed = await db.reservations.find_one_and_update({"_id": doc["_id"], field: None}, {"$set": {field: "sending", f"{field}_at": utcnow()}})
    if not claimed:
        return
    when = as_utc(doc["start_at"]).astimezone(IST)
    sent = await send_whatsapp(doc.get("phone"), [cafe_name, f"{when:%a %d %b, %I:%M %p}", str(doc["party_size"]), manage_url(doc)], kind)
    tries = int((doc.get("notify") or {}).get(f"{kind}_tries") or 0) + 1
    state = "sent" if sent else "off" if sent is None else ("failed" if tries >= MAX_TRIES else None)
    await db.reservations.update_one({"_id": doc["_id"]}, {"$set": {field: state, f"notify.{kind}_tries": tries}})


async def sweep_cafe(db, cafe_id: str, cafe_name: str, now: Optional[datetime] = None) -> Dict[str, int]:
    from app.modules.campaigns.service import campaign_settings, in_send_window

    now = now or utcnow()
    rules = await rules_for(db, cafe_id)
    done = {"confirm": 0, "reminder": 0, "no_show": 0, "completed": 0, "waitlist": 0}
    # A send that crashed half-way is tried again.
    await db.reservations.update_many({"cafe_id": cafe_id, "notify.confirm": "sending", "notify.confirm_at": {"$lt": now - timedelta(minutes=5)}},
                                      {"$set": {"notify.confirm": None}})
    await db.reservations.update_many({"cafe_id": cafe_id, "notify.reminder": "sending", "notify.reminder_at": {"$lt": now - timedelta(minutes=5)}},
                                      {"$set": {"notify.reminder": None}})
    async for doc in db.reservations.find({"cafe_id": cafe_id, "status": "confirmed", "notify.confirm": None, "start_at": {"$gt": now}}).limit(200):
        await _notify(db, doc, "confirm", cafe_name)
        done["confirm"] += 1
    if in_send_window(now, await campaign_settings(db)):
        soon = now + timedelta(hours=int(rules["reminder_hours"]))
        async for doc in db.reservations.find({"cafe_id": cafe_id, "status": "confirmed", "notify.reminder": None,
                                               "start_at": {"$gt": now, "$lte": soon}}).limit(200):
            await _notify(db, doc, "reminder", cafe_name)
            done["reminder"] += 1
    late = now - timedelta(minutes=int(rules["grace_minutes"]))
    async for doc in db.reservations.find({"cafe_id": cafe_id, "status": {"$in": list(UPCOMING)}, "start_at": {"$lt": late}}, {"_id": 1}).limit(500):
        try:
            await act(db, cafe_id, str(doc["_id"]), "no_show", {"type": "system"}, reason="not seated in time")
            done["no_show"] += 1
        except (Conflict, LookupError):
            pass
    async for doc in db.reservations.find({"cafe_id": cafe_id, "status": "seated", "end_at": {"$lt": now - timedelta(minutes=30)}}, {"_id": 1}).limit(500):
        try:
            await act(db, cafe_id, str(doc["_id"]), "complete", {"type": "system"}, reason="turn time over")
            done["completed"] += 1
        except (Conflict, LookupError):
            pass
    called_late = now - timedelta(minutes=int(rules["grace_minutes"]))
    res = await db.waitlist.update_many({"cafe_id": cafe_id, "status": "called", "called_at": {"$lt": called_late}},
                                        {"$set": {"status": "no_show", "updated_at": now}, "$push": {"history": _history("no_show", None, "did not come")}})
    stale = await db.waitlist.update_many({"cafe_id": cafe_id, "status": "waiting", "joined_at": {"$lt": now - timedelta(hours=12)}},
                                          {"$set": {"status": "left", "updated_at": now}, "$push": {"history": _history("left", None, "end of day")}})
    done["waitlist"] = res.modified_count + stale.modified_count
    return done


async def sweep_once(db) -> int:
    n = 0
    async for cafe in db.cafes.find({"reservations.enabled": True}, {"_id": 1, "name": 1}):
        out = await sweep_cafe(db, str(cafe["_id"]), cafe.get("name") or "")
        n += sum(out.values())
    return n


async def run_sweeper(db) -> None:
    while True:
        try:
            await sweep_once(db)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning(f"Reservations sweeper failed: {exc}")
        await asyncio.sleep(SWEEP_SECONDS)


def public_view(doc: Dict[str, Any]) -> Dict[str, Any]:
    """What a guest (or the booking link) may see."""
    return {"code": doc["code"], "name": doc["name"], "party_size": doc["party_size"], "start_at": doc["start_at"],
            "status": doc["status"], "notes": doc.get("notes") or ""}


def staff_view(doc: Dict[str, Any], stats: Optional[Dict[str, int]] = None) -> Dict[str, Any]:
    return {"id": str(doc["_id"]), "code": doc["code"], "source": doc["source"], "name": doc["name"], "phone": doc.get("phone") or "",
            "party_size": doc["party_size"], "start_at": doc["start_at"], "end_at": doc.get("end_at"), "table_numbers": doc.get("table_numbers") or [],
            "status": doc["status"], "notes": doc.get("notes") or "", "overbooked": bool(doc.get("overbooked")),
            "seated_at": doc.get("seated_at"), "notify": {k: v for k, v in (doc.get("notify") or {}).items() if k in ("confirm", "reminder")},
            "history": doc.get("history") or [], "guest": stats or {"visits": 0, "no_shows": 0, "cancelled": 0}}


def waitlist_view(doc: Dict[str, Any]) -> Dict[str, Any]:
    return {"id": str(doc["_id"]), "name": doc["name"], "phone": doc.get("phone") or "", "party_size": doc["party_size"],
            "status": doc["status"], "source": doc.get("source"), "notes": doc.get("notes") or "", "joined_at": doc["joined_at"],
            "called_at": doc.get("called_at"), "table_number": doc.get("table_number"), "notified": doc.get("notified"),
            "position": doc.get("position"), "estimated_wait_minutes": doc.get("estimated_wait_minutes")}
