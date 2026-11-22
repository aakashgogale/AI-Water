"""
Staff phone alerts (Web Push).

A staff member turns alerts on in the panel; the browser gives us an encrypted "push subscription" for that
phone. When something needs a person (a new QR order, a UPI payment to check, a table calling, an unhappy
guest, a dish selling out) the server encrypts a short message and hands it to the phone's push service
(Google, Apple, Mozilla, Microsoft), which wakes the phone even when the panel is closed.

Keys: VAPID_PRIVATE_KEY / VAPID_PUBLIC_KEY from the environment when set; otherwise a key pair is made once and
kept in the database, so alerts work out of the box and survive restarts.
"""

import asyncio
import base64
import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse

from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid02
from pymongo.errors import DuplicateKeyError

from app.config import settings
from app.logging import logger

KINDS = {
    "orders": "New orders",
    "payments": "UPI payments to check",
    "calls": "Table requests",
    "complaints": "Unhappy guests",
    "stock": "Dishes selling out",
}
DEFAULT_KINDS = ["orders", "payments", "calls", "complaints"]
TTL_SECONDS = 15 * 60          # an alert older than this is no longer useful
MAX_FAILURES = 5               # a device that keeps failing is dropped
SEND_CONCURRENCY = 8

# Only real push services: the server never posts to an address a browser could point at the inside network.
PUSH_HOSTS = (
    "fcm.googleapis.com", "android.googleapis.com", "updates.push.services.mozilla.com",
    "push.services.mozilla.com", "web.push.apple.com", "push.apple.com", "notify.windows.com",
)

_key_cache: Optional[Tuple[Vapid02, str]] = None


def allowed_endpoint(endpoint: str) -> bool:
    try:
        url = urlparse(endpoint)
    except ValueError:
        return False
    host = (url.hostname or "").lower()
    return url.scheme == "https" and any(host == h or host.endswith("." + h) for h in PUSH_HOSTS)


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def _public_b64(vapid: Vapid02) -> str:
    raw = vapid.public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return _b64url(raw)


async def vapid_keys(db) -> Tuple[Vapid02, str]:
    """(signing key, public key for the browser), from the environment or made once and stored."""
    global _key_cache
    if _key_cache:
        return _key_cache
    env_private = (getattr(settings, "VAPID_PRIVATE_KEY", "") or "").strip()
    if env_private:
        vapid = Vapid02.from_pem(env_private.replace("\\n", "\n").encode()) if "BEGIN" in env_private else Vapid02.from_string(env_private)
    else:
        doc = await db.platform_secrets.find_one({"_id": "vapid"})
        if not doc:
            fresh = Vapid02()
            fresh.generate_keys()
            try:
                await db.platform_secrets.insert_one({
                    "_id": "vapid", "private_pem": fresh.private_pem().decode(), "created_at": datetime.now(timezone.utc),
                })
            except DuplicateKeyError:
                pass  # another worker made it first: use theirs
            doc = await db.platform_secrets.find_one({"_id": "vapid"})
        vapid = Vapid02.from_pem(doc["private_pem"].encode())
    _key_cache = (vapid, _public_b64(vapid))
    return _key_cache


def reset_key_cache() -> None:
    global _key_cache
    _key_cache = None


# ----------------------------------------------------------------------------- what each event says

def _money(paise: Any) -> str:
    try:
        return f"₹{int(paise) / 100:,.0f}"
    except (TypeError, ValueError):
        return ""


def message_for(event_type: str, data: Dict[str, Any]) -> Optional[Tuple[str, Dict[str, Any]]]:
    """(kind, notification) for events worth waking a phone for; None for everything else."""
    place = data.get("place") or (f"Table {data['table_number']}" if data.get("table_number") else "A table")
    if event_type == "order.created" and data.get("source") != "staff":
        waiting = data.get("order_status") == "awaiting_payment"
        return "orders", {
            "title": f"New order · {place}",
            "body": f"{_money(data.get('total_paise'))}{' · waiting for payment' if waiting else ' · tap to accept'}"
                    + (f"\nNote: {data['note']}" if data.get("note") else ""),
            "url": "/restaurant/orders", "tag": f"order-{data.get('order_id')}", "urgent": not waiting,
        }
    if event_type == "payment.submitted":
        return "payments", {
            "title": f"UPI payment to check · {place}",
            "body": f"{_money(data.get('amount_paise'))} · UTR {data.get('utr') or 'not given'}",
            "url": "/restaurant/payments", "tag": f"pay-{data.get('order_id')}", "urgent": True,
        }
    if event_type == "payment.after_close":
        refunding = data.get("refund_status") in ("processed", "pending")
        next_step = ("refunded to the guest automatically" if refunding
                     else "refund it or keep it: open the order" if data.get("refund_status") == "held"
                     else "refund failed: open the order to retry it")
        return "payments", {
            "title": f"Paid after the order was {data.get('order_status') or 'closed'} · {place}",
            "body": f"{_money(data.get('amount_paise'))} · order {data.get('order_no') or ''} · {next_step}",
            "url": "/restaurant/history", "tag": f"late-pay-{data.get('order_id')}", "urgent": not refunding,
        }
    if event_type == "staff.called":
        reason = {"water": "wants water", "bill": "asked for the bill", "help": "needs help", "cutlery": "needs cutlery"}.get(data.get("reason"), "is calling")
        return "calls", {
            "title": f"{place} {reason}", "body": data.get("note") or "Tap to open table requests",
            "url": "/restaurant/calls", "tag": f"call-{data.get('call_id') or data.get('id') or data.get('table_number')}", "urgent": True,
        }
    if event_type == "feedback.created" and data.get("sentiment") == "negative":
        who = " · wants the manager" if data.get("wants_manager") else ""
        return "complaints", {
            "title": f"{place} is unhappy ({data.get('rating')}★)", "body": f"Go to the table now{who}",
            "url": "/restaurant/reviews", "tag": f"feedback-{data.get('feedback_id')}", "urgent": True,
        }
    if event_type == "menu.stock" and data.get("sold_out") and not data.get("manual"):
        return "stock", {
            "title": f"{data.get('name')} is sold out", "body": "Hidden from guests until you restock it",
            "url": "/restaurant/stock", "tag": f"stock-{data.get('item_id')}", "urgent": False,
        }
    return None


# ----------------------------------------------------------------------------- sending

def _send_sync(subscription: Dict[str, Any], payload: str, vapid: Vapid02, urgent: bool) -> int:
    """One encrypted push (pywebpush is blocking, so this runs in a worker thread). Returns the HTTP status."""
    from pywebpush import WebPushException, webpush

    try:
        resp = webpush(
            subscription_info={"endpoint": subscription["endpoint"], "keys": subscription["keys"]},
            data=payload,
            vapid_private_key=vapid,
            vapid_claims={"sub": settings.VAPID_SUBJECT},
            ttl=TTL_SECONDS,
            timeout=10,
            headers={"Urgency": "high" if urgent else "normal"},
        )
        return getattr(resp, "status_code", 201)
    except WebPushException as exc:
        return getattr(exc.response, "status_code", 0) or 0
    except Exception as exc:  # network trouble: count as a failure, try again next time
        logger.warning(f"Push send failed: {exc}")
        return 0


async def send_to(db, subscriptions: List[Dict[str, Any]], note: Dict[str, Any], collection: str = "push_subscriptions") -> Dict[str, int]:
    """Sends one notification to these devices; forgets devices the push service says are gone."""
    if not subscriptions:
        return {"sent": 0, "failed": 0, "removed": 0}
    vapid, _ = await vapid_keys(db)
    payload = json.dumps({**note, "sent_at": datetime.now(timezone.utc).isoformat()}, ensure_ascii=False)
    gate = asyncio.Semaphore(SEND_CONCURRENCY)
    store = db[collection]

    async def one(sub):
        async with gate:
            code = await asyncio.to_thread(_send_sync, sub, payload, vapid, bool(note.get("urgent")))
        now = datetime.now(timezone.utc)
        if 200 <= code < 300:
            await store.update_one({"_id": sub["_id"]}, {"$set": {"last_ok_at": now, "fail_count": 0}})
            return "sent"
        if code in (404, 410):  # unsubscribed or expired on the phone
            await store.delete_one({"_id": sub["_id"]})
            return "removed"
        updated = await store.find_one_and_update(
            {"_id": sub["_id"]}, {"$inc": {"fail_count": 1}, "$set": {"last_error_at": now, "last_error_code": code}}, return_document=True,
        )
        if updated and updated.get("fail_count", 0) >= MAX_FAILURES:
            await store.delete_one({"_id": sub["_id"]})
            return "removed"
        return "failed"

    results = await asyncio.gather(*(one(s) for s in subscriptions))
    return {k: results.count(k) for k in ("sent", "failed", "removed")}


async def notify(db, cafe_id: str, event_type: str, data: Dict[str, Any]) -> Optional[Dict[str, int]]:
    """Called for every published event: alerts the restaurant's phones that asked for this kind."""
    found = message_for(event_type, data or {})
    if not found:
        return None
    kind, note = found
    subs = await db.push_subscriptions.find({"cafe_id": cafe_id, "kinds": kind}).to_list(length=200)
    if not subs:
        return None
    try:
        return await send_to(db, subs, note)
    except Exception as exc:  # an alert must never break the request that caused it
        logger.warning(f"Push notify failed for {event_type}: {exc}")
        return None
