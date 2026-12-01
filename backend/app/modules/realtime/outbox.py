"""
Order outbox: the kitchen never misses an order because the server stopped at the wrong moment.

The events that start or stop cooking (an order placed, its status changed, its payment approved) drive the KOT
printer, the panel's new-order ring and staff phone alerts. They used to be published *after* the order was
saved, so a crash, deploy or error in between left a saved order that nobody heard about: no KOT, no ring.

Now the event is written *inside the order document*, in the same single-document write that changes the order
(MongoDB applies one document's write atomically, so this needs no transaction and works on any deployment):

    entry = outbox.new_entry("order.created", data)      # 1. built before the write
    doc["outbox"] = [entry]  /  {"$push": push_entry(entry)}  # 2. saved with the order, atomically
    await outbox.dispatch(db, cafe_id, order_id, entry, data)  # 3. published, then removed from the order

Step 3 publishes exactly the payload the request built (identical to before). If the process dies before step 3
finishes, `run_relay` finds the entry a few seconds later and publishes it (`recovered: true`, with the order's
current status filled in). Each entry has an id that the event store keeps unique, so an entry published twice
(request and relay racing, or a crash after publishing but before removal) reaches the panels and the printer
once.

Kill switch: ORDER_OUTBOX_ENABLED=false makes `new_entry` return None, and every call site falls back to a plain
publish, as before.
"""
import asyncio
import uuid
from datetime import timedelta
from typing import Any, Dict, Optional

from app.config import settings
from app.logging import logger
from app.timeutil import utcnow

# Fields read from the order when the relay publishes a recovered entry, so listeners see the order as it is now.
LIVE_FIELDS = ("session_id", "order_status", "payment_status", "table_number")
RELAY_INTERVAL_SECONDS = 5
# The request publishes its entry within milliseconds; the relay only takes entries clearly left behind.
RELAY_AFTER_SECONDS = 10
RELAY_BATCH = 200


def enabled() -> bool:
    return bool(settings.ORDER_OUTBOX_ENABLED)


def new_entry(event_type: str, data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """An outbox entry to save with the order write, or None when the outbox is switched off."""
    if not enabled():
        return None
    return {"id": uuid.uuid4().hex, "type": event_type, "data": dict(data), "at": utcnow()}


def entry_of(doc: Optional[Dict[str, Any]], event_type: str) -> Optional[Dict[str, Any]]:
    """The order's not-yet-published entry of this type, if any (an order just saved, or one still in flight)."""
    return next((e for e in (doc or {}).get("outbox") or [] if e.get("type") == event_type), None)


def should_publish(entry: Optional[Dict[str, Any]]) -> bool:
    """
    Whether a request should publish now: always without the outbox (the old behaviour); with it, only when the
    order holds an unpublished entry. An idempotent retry that returns an order announced earlier announces nothing.
    """
    return entry is not None or not enabled()


def push_entry(entry: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """The `$push` fields that save `entry` with an update (empty when there is no entry)."""
    return {"outbox": entry} if entry else {}


def with_entry(update: Dict[str, Any], entry: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """`update` with `entry` added to its `$push` (keeps the update's other pushes)."""
    if not entry:
        return update
    merged = dict(update)
    merged["$push"] = {**(update.get("$push") or {}), **push_entry(entry)}
    return merged


def _oid(value: Any):
    from bson import ObjectId

    return ObjectId(value) if isinstance(value, str) and ObjectId.is_valid(value) else value


async def _remove(db, order_id: Any, entry_id: str) -> None:
    await db.orders.update_one({"_id": _oid(order_id)}, {"$pull": {"outbox": {"id": entry_id}}})


async def dispatch(
    db,
    cafe_id: str,
    order_id: Any,
    entry: Optional[Dict[str, Any]],
    data: Optional[Dict[str, Any]] = None,
    event_type: Optional[str] = None,
) -> None:
    """
    Publishes an event that was saved with the order (or, with no entry, publishes it directly as before), then
    removes the entry. Never raises: the order is already saved, and the relay retries a failed publish.
    """
    from app.modules.realtime.event_bus import EventBus

    kind = event_type or (entry or {}).get("type")
    payload = data if data is not None else (entry or {}).get("data") or {}
    try:
        event = await EventBus(db).publish(cafe_id=cafe_id, event_type=kind, data=payload, event_id=(entry or {}).get("id"))
    except Exception as exc:
        if not entry:
            raise  # no outbox entry to fall back on: same behaviour as a plain publish
        logger.warning(f"Publishing {kind} for order {order_id} failed; the outbox relay will retry: {exc}")
        return
    # Removed once the event store holds it (or already held it). If storing failed, the entry stays for the relay.
    if entry and (event is None or event.persisted):
        try:
            await _remove(db, order_id, entry["id"])
        except Exception as exc:
            logger.warning(f"Could not clear outbox entry {entry['id']} on order {order_id}: {exc}")


async def discard(db, order_id: Any, entry: Optional[Dict[str, Any]]) -> None:
    """Drops an entry that turned out not to apply (the write's outcome needs a different event)."""
    if entry:
        await _remove(db, order_id, entry["id"])


async def relay_once(db, now=None) -> int:
    """Publishes entries left on orders for longer than RELAY_AFTER_SECONDS. Returns how many it handled."""
    now = now or utcnow()
    cutoff = now - timedelta(seconds=RELAY_AFTER_SECONDS)
    handled = 0
    cursor = db.orders.find(
        {"outbox.at": {"$lt": cutoff}}, {"cafe_id": 1, "outbox": 1, **{f: 1 for f in LIVE_FIELDS}}
    ).limit(RELAY_BATCH)
    async for order in cursor:
        for entry in list(order.get("outbox") or []):
            at = entry.get("at")
            if at is not None and getattr(at, "tzinfo", None) is None:
                from datetime import timezone

                at = at.replace(tzinfo=timezone.utc)
            if at is None or at >= cutoff or not entry.get("id") or not entry.get("type"):
                continue
            data = {**{f: order.get(f) for f in LIVE_FIELDS}, **(entry.get("data") or {}), "recovered": True}
            data["order_status"] = order.get("order_status")
            data["payment_status"] = order.get("payment_status")
            await dispatch(db, order["cafe_id"], order["_id"], entry, data=data)
            handled += 1
    if handled:
        logger.warning(f"Outbox relay published {handled} order event(s) the request did not finish")
    return handled


async def stuck_count(db, older_than_seconds: int = 120) -> int:
    """Entries older than this (the relay keeps failing): shown and alerted on the platform health page."""
    return await db.orders.count_documents({"outbox.at": {"$lt": utcnow() - timedelta(seconds=older_than_seconds)}})


async def run_relay(db) -> None:
    while True:
        try:
            await relay_once(db)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.error(f"Outbox relay iteration failed: {exc}")
        await asyncio.sleep(RELAY_INTERVAL_SECONDS)
