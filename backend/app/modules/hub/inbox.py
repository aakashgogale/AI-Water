"""
The online-orders inbox (Hub PR 2): accept with a prep time, reject, ready, picked up (rider OTP), auto-accept rules,
and the overload watcher. Every change goes through the normal order transition (the event sits in the order's
outbox, so KOT, KDS and stock behave exactly as for any order) and is then told to the platform through its own lane.

Settings
    hub_channels.auto_accept = {enabled, from "11:00", to "23:00", max_open: 12}       per channel (default off, H2)
    cafes.hub_overload       = {raise_enabled: true, raise_at_open: 12, extra_minutes: 10,
                                pause_enabled: false, pause_at_open: 25, pause_minutes: 20}   (H4)
"""
import asyncio
from datetime import datetime, time, timedelta
from typing import Any, Dict, List, Optional

from bson import ObjectId

from app.logging import logger
from app.modules.hub import registry, service
from app.timeutil import IST, as_utc, ist_day_start, utcnow

OPEN = ("new", "preparing")
WATCH_SECONDS = 30
AUTO_DEFAULT = {"enabled": False, "from": "11:00", "to": "23:00", "max_open": 12}
OVERLOAD_DEFAULT = {"raise_enabled": True, "raise_at_open": 12, "extra_minutes": 10,
                    "pause_enabled": False, "pause_at_open": 25, "pause_minutes": 20}


class InboxError(ValueError):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code, self.detail = status_code, detail


def _oid(value):
    return ObjectId(value) if isinstance(value, str) and ObjectId.is_valid(value) else value


async def overload_settings(db, cafe_id: str) -> Dict[str, Any]:
    cafe = await db.cafes.find_one({"_id": _oid(cafe_id)}, {"hub_overload": 1, "hub_busy": 1})
    return {**OVERLOAD_DEFAULT, **((cafe or {}).get("hub_overload") or {})}


async def open_tickets(db, cafe_id: str) -> int:
    return await db.orders.count_documents({"cafe_id": cafe_id, "order_status": {"$in": list(OPEN)}, "created_at": {"$gte": ist_day_start()}})


async def busy_extra(db, cafe_id: str) -> int:
    cafe = await db.cafes.find_one({"_id": _oid(cafe_id)}, {"hub_busy": 1})
    return int(((cafe or {}).get("hub_busy") or {}).get("extra_minutes") or 0)


# --------------------------------------------------------------------------- the list

def view(o: Dict[str, Any]) -> Dict[str, Any]:
    ch = o.get("channel") or {}
    accepted = next((as_utc(h["timestamp"]) for h in o.get("status_history") or [] if h.get("status") == "order:preparing"), None)
    return {"id": str(o["_id"]), "order_no": o.get("order_no"), "token_no": o.get("token_no"), "status": o["order_status"],
            "channel": ch.get("key") or o.get("source") or "pos", "channel_label": ch.get("label") or registry.label(o.get("source") or "pos"),
            "external_id": ch.get("external_id"), "customer_name": o.get("customer_name"), "total_paise": o.get("total_paise"),
            "prepaid": ch.get("prepaid", o.get("payment_status") in ("paid", "verified")),
            "delivery_by": ch.get("delivery_by") or ("restaurant" if (o.get("delivery") or {}).get("address") else None),
            "address": ch.get("address") or (o.get("delivery") or {}).get("address") or "",
            "rider_name": (o.get("delivery") or {}).get("rider_name"), "needs_otp": bool(ch.get("rider_otp")), "stock_short": o.get("stock_short"),
            "items": [{"name": i.get("name"), "quantity": i.get("quantity")} for i in o.get("items") or []],
            "note": o.get("special_instructions"), "created_at": o.get("created_at"), "accepted_at": accepted,
            "prep_minutes": ch.get("accepted_prep_minutes") or ch.get("prep_minutes"), "ready_by": ch.get("ready_by")}


async def inbox(db, cafe_id: str, channel: Optional[str] = None) -> Dict[str, Any]:
    """Today's online and takeaway orders (every channel), by stage."""
    q: Dict[str, Any] = {"cafe_id": cafe_id, "created_at": {"$gte": ist_day_start()},
                         "$or": [{"channel.key": {"$exists": True}}, {"order_type": {"$in": ["takeaway", "phone"]}}]}
    if channel:
        q["$or"] = [{"channel.key": channel}] if channel in registry.EXTERNAL else [{"source": channel, "channel.key": {"$exists": False}}]
    rows = await db.orders.find(q).sort("created_at", -1).to_list(length=500)
    stages = {"new": [], "preparing": [], "ready": [], "done": []}
    for o in rows:
        s = o["order_status"]
        stages["new" if s == "new" else "preparing" if s == "preparing" else "ready" if s == "ready" else "done"].append(view(o))
    for k in ("new", "preparing", "ready"):
        stages[k].reverse()  # oldest first while it still needs work
    stages["done"] = stages["done"][:50]
    cafe = await db.cafes.find_one({"_id": _oid(cafe_id)}, {"hub_busy": 1})
    return {"stages": stages, "open": await open_tickets(db, cafe_id), "busy": (cafe or {}).get("hub_busy") or {}}


# --------------------------------------------------------------------------- actions

async def _transition(db, cafe_id: str, order_id: str, to: str, actor: Dict[str, Any], notes: Optional[str] = None) -> Dict[str, Any]:
    from app.modules.cafes.repository import CafeRepository
    from app.modules.cart.repository import CartRepository
    from app.modules.menu.repository import MenuRepository
    from app.modules.orders.models import OrderStatus
    from app.modules.orders.repository import OrderRepository
    from app.modules.orders.service import OrderService
    from app.modules.realtime import outbox

    entry = outbox.new_entry("order.status_changed", {"order_id": order_id, "to_status": to})
    svc = OrderService(order_repo=OrderRepository(db), cart_repo=CartRepository(db), menu_repo=MenuRepository(db), cafe_repo=CafeRepository(db))
    try:
        updated = await svc.transition_order(cafe_id=cafe_id, order_id=order_id, to_status=OrderStatus(to), actor_type=actor.get("type", "staff"),
                                             actor_id=actor.get("id"), actor_name=actor.get("name"), notes=notes, outbox_entry=entry)
    except ValueError as exc:
        raise InboxError(409, str(exc))
    await outbox.dispatch(db, cafe_id, order_id, entry, event_type="order.status_changed",
                          data={"order_id": order_id, "session_id": updated.get("session_id"), "order_status": updated.get("order_status"), "to_status": to})
    return updated


async def _order(db, cafe_id: str, order_id: str) -> Dict[str, Any]:
    o = await db.orders.find_one({"_id": _oid(order_id), "cafe_id": cafe_id})
    if not o:
        raise InboxError(404, "Order not found")
    return o


async def accept(db, cafe_id: str, order_id: str, prep_minutes: Optional[int], actor: Dict[str, Any]) -> Dict[str, Any]:
    o = await _order(db, cafe_id, order_id)
    ch = o.get("channel") or {}
    minutes = int(prep_minutes or ch.get("prep_minutes") or 15) + await busy_extra(db, cafe_id)
    minutes = max(5, min(120, minutes))
    updated = await _transition(db, cafe_id, order_id, "preparing", actor, f"Accepted, ready in {minutes} min")
    ready_by = utcnow() + timedelta(minutes=minutes)
    await db.orders.update_one({"_id": o["_id"]}, {"$set": {"channel.accepted_prep_minutes": minutes, "channel.ready_by": ready_by}})
    await service.tell_platform(db, updated, "accept", {"prep_minutes": minutes})
    return {**updated, "channel": {**ch, "accepted_prep_minutes": minutes, "ready_by": ready_by}}


async def reject(db, cafe_id: str, order_id: str, reason: str, actor: Dict[str, Any]) -> Dict[str, Any]:
    from app.modules.menu.stock import release_order_stock

    o = await _order(db, cafe_id, order_id)
    if o["order_status"] not in OPEN:
        raise InboxError(409, "Only new or preparing orders can be rejected")
    updated = await _transition(db, cafe_id, order_id, "cancelled", actor, f"Rejected: {reason}")
    await release_order_stock(db, updated)
    await service.tell_platform(db, updated, "reject", {"reason": reason})
    return updated


async def ready(db, cafe_id: str, order_id: str, actor: Dict[str, Any]) -> Dict[str, Any]:
    updated = await _transition(db, cafe_id, order_id, "ready", actor, "Ready for pickup")
    await service.tell_platform(db, updated, "ready")
    return updated


async def picked_up(db, cafe_id: str, order_id: str, otp: Optional[str], actor: Dict[str, Any]) -> Dict[str, Any]:
    """The rider (or guest) took it. A platform order with a rider OTP needs the OTP first."""
    o = await _order(db, cafe_id, order_id)
    want = (o.get("channel") or {}).get("rider_otp")
    if want and (otp or "").strip() != want:
        raise InboxError(400, "That OTP doesn't match. Ask the rider for the OTP on their app.")
    if o["order_status"] != "ready":
        raise InboxError(409, "Mark it ready first")
    await _transition(db, cafe_id, order_id, "served", actor, "Picked up" + (" (OTP checked)" if want else ""))
    updated = await _transition(db, cafe_id, order_id, "completed", actor, "Handed over")
    await service.tell_platform(db, updated, "picked_up")
    return updated


# --------------------------------------------------------------------------- auto-accept

def _in_window(now: datetime, start: str, end: str) -> bool:
    local = now.astimezone(IST).time()
    a, b = time.fromisoformat(start), time.fromisoformat(end)
    return a <= local < b if a < b else (local >= a or local < b)


async def maybe_auto_accept(db, order: Dict[str, Any]) -> bool:
    """Accepts a new platform order by itself when the channel's rule allows it right now."""
    ch = order.get("channel") or {}
    cfg = await db.hub_channels.find_one({"cafe_id": order["cafe_id"], "channel": ch.get("key")}) or {}
    rule = {**AUTO_DEFAULT, **(cfg.get("auto_accept") or {})}
    if not rule["enabled"] or order.get("stock_short") or order.get("order_status") != "new":
        return False
    if not _in_window(utcnow(), rule["from"], rule["to"]) or await open_tickets(db, order["cafe_id"]) > int(rule["max_open"]):
        return False
    try:
        await accept(db, order["cafe_id"], str(order["_id"]), None, {"type": "system", "name": "Auto-accept"})
    except InboxError:
        return False
    return True


# --------------------------------------------------------------------------- overload watcher

async def watch_cafe(db, cafe_id: str, now: Optional[datetime] = None) -> Dict[str, Any]:
    """Raises prep time (and, when allowed, pauses platforms) while the kitchen is overloaded; undoes it after."""
    now = now or utcnow()
    cfg = await overload_settings(db, cafe_id)
    n = await open_tickets(db, cafe_id)
    cafe = await db.cafes.find_one({"_id": _oid(cafe_id)}, {"hub_busy": 1})
    busy = (cafe or {}).get("hub_busy") or {}
    changes: Dict[str, Any] = {}
    extra = int(cfg["extra_minutes"]) if cfg["raise_enabled"] and n >= int(cfg["raise_at_open"]) else 0
    if extra != int(busy.get("extra_minutes") or 0):
        changes["extra_minutes"] = extra
    paused_until = as_utc(busy.get("paused_until"))
    channels = [c["channel"] async for c in db.hub_channels.find({"cafe_id": cafe_id, "enabled": True})]
    if cfg["pause_enabled"] and n >= int(cfg["pause_at_open"]) and not (paused_until and paused_until > now):
        until = now + timedelta(minutes=int(cfg["pause_minutes"]))
        changes["paused_until"] = until
        for key in channels:
            await _platform_call(db, cafe_id, key, "pause", {"until": until.isoformat()}, f"pause:{until.isoformat()}")
    elif paused_until and paused_until <= now:
        changes["paused_until"] = None
        for key in channels:
            await _platform_call(db, cafe_id, key, "resume", {}, f"resume:{paused_until.isoformat()}")
    if changes:
        await db.cafes.update_one({"_id": _oid(cafe_id)}, {"$set": {f"hub_busy.{k}": v for k, v in changes.items()},
                                                          "$push": {"hub_busy_log": {"$each": [{"at": now, "open": n, **changes}], "$slice": -50}}})
    return {"open": n, **changes}


async def _platform_call(db, cafe_id: str, key: str, action: str, data: Dict[str, Any], dedupe: str) -> None:
    from app.core import jobs

    await jobs.enqueue(db, f"hub.store.{key}", {"cafe_id": cafe_id, "action": action, "data": data}, cafe_id=cafe_id,
                       dedupe_key=f"hub-store:{cafe_id}:{key}:{dedupe}")


async def _store_job(db, job: Dict[str, Any]) -> None:
    """Restaurant-level calls to a platform (pause / resume / menu / stock): its own lane and breaker, like orders."""
    key = job["type"].rsplit(".", 1)[1]
    p = job["payload"]
    cfg = await db.hub_channels.find_one({"cafe_id": p["cafe_id"], "channel": key}) or {}
    result = await registry.adapter(key).send(p["action"], "", p.get("data") or {}, cfg)
    if p["action"] == "publish_menu":  # the platform took it: this is now what it shows
        from app.modules.hub import menusync

        await menusync.save_published(db, p["cafe_id"], key, (p.get("data") or {}).get("menu") or {})
    await db.hub_outbound_log.insert_one({"cafe_id": p["cafe_id"], "channel": key, "order_id": None, "action": p["action"], "result": result, "at": utcnow()})


def register_jobs() -> None:
    from app.core import jobs

    for key in registry.EXTERNAL:
        jobs.register(f"hub.store.{key}", _store_job, max_attempts=8, timeout_seconds=20.0, provider=f"hub:{key}",
                      base_delay_seconds=5.0, max_delay_seconds=600.0)


register_jobs()


async def run_watcher(db) -> None:
    while True:
        try:
            from app.modules.hub import menusync

            for cafe_id in await db.hub_channels.distinct("cafe_id", {"enabled": True}):
                await watch_cafe(db, cafe_id)
                await menusync.sync_stock(db, cafe_id)  # dishes switched off anywhere reach every platform
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning(f"Hub overload watcher failed: {exc}")
        await asyncio.sleep(WATCH_SECONDS)


def summarise(stages: Dict[str, List[Dict[str, Any]]]) -> Dict[str, int]:
    return {k: len(v) for k, v in stages.items()}
