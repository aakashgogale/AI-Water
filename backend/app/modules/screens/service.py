"""
Front-of-house screens (M15): pairing, device tokens, and what each screen does.

    screen_pairings {code (6 digits, unique), poll_hash, expires_at (TTL), screen_id, device_token (only until the
                     screen collects it, then the pairing is deleted)}
    screens         {cafe_id, name, kind, config, token_hash (unique), revoked, created_at, paired_at, last_seen_at,
                     unknown_buttons [{button, action, at}], last_press {"<button>:<action>": at}}

The device keeps its token and sends it as X-Screen-Token; the server stores only its hash.
"""
import hashlib
import secrets
from datetime import timedelta
from typing import Any, Dict, List, Optional, Tuple

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.modules.screens import engine
from app.modules.screens.engine import ScreenError
from app.timeutil import as_utc, ist_day_start, utcnow

PAIR_MINUTES = 10
SEEN_EVERY = timedelta(seconds=60)
ONLINE_FOR = timedelta(minutes=2)
PRESS_DEDUPE = timedelta(seconds=30)


def _hash(token: str) -> str:
    return hashlib.sha256((token or "").encode()).hexdigest()


def _oid(value):
    return ObjectId(value) if isinstance(value, str) and ObjectId.is_valid(value) else value


async def program_on(db, cafe_id: str) -> bool:
    from app.core import flags
    from app.modules.platform.entitlements import feature_enabled

    return await flags.flag_on(db, "screens.foh", cafe_id) and await feature_enabled(db, cafe_id, "screens")


# --------------------------------------------------------------------------- pairing

async def start_pairing(db) -> Dict[str, Any]:
    """A code for the device to show, and a secret for it to collect its token with."""
    poll = secrets.token_urlsafe(24)
    for _ in range(10):
        code = f"{secrets.randbelow(1_000_000):06d}"
        try:
            await db.screen_pairings.insert_one({"code": code, "poll_hash": _hash(poll), "screen_id": None, "device_token": None,
                                                 "expires_at": utcnow() + timedelta(minutes=PAIR_MINUTES)})
        except DuplicateKeyError:
            continue
        return {"code": code, "poll_token": poll, "expires_in": PAIR_MINUTES * 60}
    raise ScreenError("Try again")


async def collect(db, poll_token: str) -> Optional[Dict[str, Any]]:
    """None: unknown or expired. {paired: False} still waiting. {paired: True, device_token} once (then forgotten)."""
    row = await db.screen_pairings.find_one({"poll_hash": _hash(poll_token), "expires_at": {"$gt": utcnow()}})
    if not row:
        return None
    if not row.get("device_token"):
        return {"paired": False}
    taken = await db.screen_pairings.find_one_and_delete({"_id": row["_id"], "device_token": row["device_token"]})
    if not taken:
        return None
    return {"paired": True, "device_token": taken["device_token"]}


async def pair(db, cafe_id: str, code: str, name: str, kind: str, config: Dict[str, Any]) -> Dict[str, Any]:
    if kind not in engine.KINDS:
        raise ScreenError(f"Unknown screen kind: {kind}")
    clean = engine.clean_config(kind, config)
    token = secrets.token_urlsafe(32)
    now = utcnow()
    doc = {"_id": ObjectId(), "cafe_id": cafe_id, "name": (name or engine.LABELS[kind]).strip()[:40], "kind": kind,
           "config": clean, "token_hash": _hash(token), "revoked": False, "created_at": now, "paired_at": now,
           "last_seen_at": None, "unknown_buttons": [], "last_press": {}}
    await db.screens.insert_one(doc)
    claimed = await db.screen_pairings.find_one_and_update(
        {"code": str(code).strip(), "expires_at": {"$gt": now}, "screen_id": None},
        {"$set": {"screen_id": str(doc["_id"]), "device_token": token}})
    if not claimed:
        await db.screens.delete_one({"_id": doc["_id"]})
        raise LookupError("That code is wrong or has expired. Open /screen on the device again for a new code.")
    return doc


async def device(db, token: Optional[str]) -> Optional[Dict[str, Any]]:
    """The screen behind a device token (not revoked), with its last-seen time kept roughly current."""
    if not token:
        return None
    screen = await db.screens.find_one({"token_hash": _hash(token), "revoked": False})
    if not screen:
        return None
    now = utcnow()
    seen = as_utc(screen.get("last_seen_at"))
    if not seen or now - seen > SEEN_EVERY:
        await db.screens.update_one({"_id": screen["_id"]}, {"$set": {"last_seen_at": now}})
    return screen


def view(screen: Dict[str, Any], now=None) -> Dict[str, Any]:
    now = now or utcnow()
    seen = as_utc(screen.get("last_seen_at"))
    return {"id": str(screen["_id"]), "name": screen["name"], "kind": screen["kind"], "kind_label": engine.LABELS[screen["kind"]],
            "config": engine.config_of(screen["kind"], screen.get("config")), "paired_at": screen.get("paired_at"),
            "last_seen_at": seen, "online": bool(seen and now - seen <= ONLINE_FOR),
            "unknown_buttons": screen.get("unknown_buttons") or []}


# --------------------------------------------------------------------------- token board

async def token_board(db, cafe_id: str, cfg: Dict[str, Any], now=None) -> Dict[str, Any]:
    now = now or utcnow()
    rows = await db.orders.find(
        {"cafe_id": cafe_id, "created_at": {"$gte": ist_day_start(now)}, "token_no": {"$ne": None},
         "order_status": {"$in": ["new", "preparing", "awaiting_payment", "ready"]}},
        {"token_no": 1, "order_type": 1, "order_status": 1, "status_history": 1, "created_at": 1, "updated_at": 1},
    ).to_list(length=500)
    return engine.token_board(rows, cfg, now)


# --------------------------------------------------------------------------- table buttons

async def press(db, screen: Dict[str, Any], button: str, action: str) -> Tuple[str, Optional[Dict[str, Any]]]:
    """('called', call) | ('duplicate', None) | ('unknown', None): one button press from a hub."""
    from app.modules.staff_calls.service import raise_call

    button = str(button).strip()[:32]
    if action not in engine.BUTTON_ACTIONS:
        raise ScreenError(f"Unknown button action: {action}")
    now = utcnow()
    cfg = engine.config_of("button_hub", screen.get("config"))
    spec = cfg["buttons"].get(button)
    if not spec:
        await db.screens.update_one({"_id": screen["_id"]}, {"$pull": {"unknown_buttons": {"button": button}}})
        await db.screens.update_one({"_id": screen["_id"]}, {"$push": {"unknown_buttons": {"$each": [{"button": button, "action": action, "at": now}], "$slice": -20}}})
        return "unknown", None
    key = f"last_press.{button}:{action}"
    fresh = await db.screens.find_one_and_update(
        {"_id": screen["_id"], "$or": [{key: {"$exists": False}}, {key: {"$lt": now - PRESS_DEDUPE}}]},
        {"$set": {key: now}}, return_document=ReturnDocument.AFTER)
    if not fresh:
        return "duplicate", None
    cafe = await db.cafes.find_one({"_id": _oid(screen["cafe_id"])})
    call = await raise_call(db, cafe, spec["table"], engine.BUTTON_ACTIONS[action], f"Table button {button}", session_id=f"button:{button}")
    return "called", call


def kiosk_upi(cafe: Dict[str, Any], total_paise: int, token_no: Optional[int]) -> Optional[Dict[str, Any]]:
    """The restaurant's UPI QR for the kiosk (the order stays unpaid until staff verify, as for any UPI payment)."""
    from urllib.parse import quote

    from app.modules.cafes.upi import cafe_upi_id

    upi = cafe_upi_id(cafe)
    if not upi:
        return None
    amount = f"{total_paise / 100:.2f}"
    note = f"Token {token_no}" if token_no else "Order"
    return {"upi_id": upi, "amount": amount,
            "link": f"upi://pay?pa={quote(upi)}&pn={quote(str(cafe.get('name') or 'Restaurant'))}&am={amount}&cu=INR&tn={quote(note)}"}


def screens_list(rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    now = utcnow()
    return [view(r, now) for r in rows]
