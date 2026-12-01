"""
Aggregator Hub (PR 1): channel settings, webhook intake and turning a platform order into our order, exactly once.

    hub_channels  {cafe_id, channel, enabled, webhook_key (unique), secret (encrypted), prep_minutes, mock_fail,
                   created_at, updated_at}
    hub_inbound   {cafe_id, channel, external_id, kind: order|cancel, payload, status: queued|done|failed,
                   order_id, error, received_at, done_at}   unique (cafe_id, channel, external_id, kind)
    orders        + {channel: {key, external_id, prepaid, delivery_by, address, rider_otp, packaging_paise}}
                  unique (cafe_id, channel.key, channel.external_id) where channel.key exists

Never lost, never doubled:
  1. The webhook is checked (signature), saved once by the platform's order id, answered 200 at once.
  2. A queue job (one lane per channel: job type "hub.ingest.<channel>", with that channel's circuit breaker) builds
     the order. The order is written with its kitchen event inside it (outbox), so the KOT happens exactly once, and
     the unique index on the channel's order id makes a second order impossible even if two workers race.
  3. Failures retry with backoff and end in the dead-letter queue, where an admin can replay them.
"""
import json
import secrets
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple

from bson import ObjectId
from pymongo.errors import DuplicateKeyError

from app.core import jobs
from app.modules.hub import registry
from app.modules.hub.adapters import AdapterError, ChannelOrder
from app.timeutil import utcnow


def _oid(value):
    return ObjectId(value) if isinstance(value, str) and ObjectId.is_valid(value) else value


def _encrypt(value: str) -> str:
    from app.modules.money.cafe_gateway import encrypt

    return encrypt(value)


def _decrypt(value: Optional[str]) -> Optional[str]:
    from app.modules.money.cafe_gateway import decrypt

    return decrypt(value)


async def program_on(db, cafe_id: str) -> bool:
    from app.core import flags
    from app.modules.platform.entitlements import feature_enabled

    return await flags.flag_on(db, "hub.channels", cafe_id) and await feature_enabled(db, cafe_id, "aggregator_hub")


# --------------------------------------------------------------------------- channel settings

def channel_view(key: str, cfg: Optional[Dict[str, Any]], base_url: str = "") -> Dict[str, Any]:
    meta = registry.CHANNELS[key]
    cfg = cfg or {}
    out = {"key": key, "label": meta["label"], "external": meta["external"], "colour": meta["colour"], "enabled": bool(cfg.get("enabled")),
           "prep_minutes": int(cfg.get("prep_minutes") or meta.get("prep_minutes") or 15), "mock": meta["external"] and not meta.get("partner")}
    if meta["external"] and cfg.get("webhook_key"):
        out["webhook_url"] = f"{base_url.rstrip('/')}/v1/public/hub/{key}/{cfg['webhook_key']}"
    return out


async def configure(db, cafe_id: str, key: str, changes: Dict[str, Any]) -> Tuple[Dict[str, Any], Optional[str]]:
    """(channel settings, the new webhook secret: shown once when a channel is first switched on or the secret rotated)."""
    if key not in registry.EXTERNAL:
        raise AdapterError("Only external channels are set up here")
    now = utcnow()
    current = await db.hub_channels.find_one({"cafe_id": cafe_id, "channel": key}) or {}
    sets: Dict[str, Any] = {"updated_at": now}
    for k in ("enabled", "mock_fail"):
        if k in changes and changes[k] is not None:
            sets[k] = bool(changes[k])
    if changes.get("prep_minutes") is not None:
        n = int(changes["prep_minutes"])
        if not 5 <= n <= 120:
            raise AdapterError("Prep time is 5 to 120 minutes")
        sets["prep_minutes"] = n
    new_secret = None
    if not current.get("webhook_key"):
        sets["webhook_key"] = secrets.token_urlsafe(18)  # the restaurant's own webhook address for this channel
    if not current.get("secret") or changes.get("rotate_secret"):
        new_secret = secrets.token_urlsafe(32)
        sets["secret"] = _encrypt(new_secret)
    await db.hub_channels.update_one({"cafe_id": cafe_id, "channel": key}, {"$set": sets, "$setOnInsert": {"created_at": now}}, upsert=True)
    return await db.hub_channels.find_one({"cafe_id": cafe_id, "channel": key}), new_secret


# --------------------------------------------------------------------------- intake (the webhook)

async def intake(db, channel: str, webhook_key: str, headers: Dict[str, str], body: bytes) -> Dict[str, Any]:
    """Checks, saves once and queues a platform message. Raises LookupError (404) / SignatureError (401) / AdapterError (400)."""
    adapter = registry.adapter(channel)
    if adapter is None:
        raise LookupError("Unknown channel")
    cfg = await db.hub_channels.find_one({"channel": channel, "webhook_key": webhook_key})
    if not cfg or not cfg.get("enabled"):
        raise LookupError("This channel is not switched on")
    adapter.verify(_decrypt(cfg.get("secret")) or "", {k.lower(): v for k, v in headers.items()}, body)
    try:
        payload = json.loads(body or b"{}")
    except ValueError:
        raise AdapterError("Not JSON")
    parsed = adapter.parse_order(payload)  # validates now, so a bad message is refused rather than queued
    cafe_id = cfg["cafe_id"]
    doc = {"_id": ObjectId(), "cafe_id": cafe_id, "channel": channel, "external_id": parsed.external_id, "kind": parsed.kind,
           "payload": payload, "status": "queued", "received_at": utcnow()}
    try:
        await db.hub_inbound.insert_one(doc)
    except DuplicateKeyError:  # the platform sent it again: already saved (and queued) the first time
        return {"duplicate": True, "external_id": parsed.external_id}
    await jobs.enqueue(db, f"hub.ingest.{channel}", {"inbound_id": str(doc["_id"])}, cafe_id=cafe_id, dedupe_key=f"hub-in:{doc['_id']}")
    return {"duplicate": False, "external_id": parsed.external_id}


# --------------------------------------------------------------------------- the order

def _items(co: ChannelOrder) -> list:
    items = []
    for line in co.lines:
        add_ons = [{"id": f"ext:{i}", "name": a["name"], "price_paise": a["price_paise"]} for i, a in enumerate(line.add_ons)]
        unit = line.unit_price_paise + sum(a["price_paise"] for a in line.add_ons)
        items.append({"item_id": line.item_id or f"ext:{line.external_item_id}", "name": line.name, "variant_id": line.variant_id,
                      "quantity": line.quantity, "unit_price_paise": line.unit_price_paise, "selected_add_ons": add_ons,
                      "special_instructions": line.note or None, "line_total_paise": unit * line.quantity})
    return items


async def create_order(db, cafe: Dict[str, Any], channel: str, co: ChannelOrder, cfg: Dict[str, Any]) -> Tuple[Dict[str, Any], bool]:
    """(order, created). The channel's own prices are kept (never re-priced); stock is held; one KOT via the outbox."""
    from app.modules.menu.stock import StockError, give_back, reserve_stock
    from app.modules.orders.service import make_order_no
    from app.modules.pos.service import event_data, next_token
    from app.modules.realtime import outbox

    cafe_id = str(cafe["_id"])
    existing = await db.orders.find_one({"cafe_id": cafe_id, "channel.key": channel, "channel.external_id": co.external_id})
    if existing:
        return existing, False
    now = utcnow()
    order_id = ObjectId()
    items = _items(co)
    label = registry.label(channel)
    doc: Dict[str, Any] = {
        "_id": order_id, "order_no": make_order_no(order_id), "cafe_id": cafe_id, "table_id": "", "table_number": "",
        "order_type": "takeaway", "token_no": await next_token(db, cafe_id, now), "session_id": secrets.token_hex(12),
        "public_token": secrets.token_urlsafe(18), "source": channel, "created_by": label,
        "order_status": "new", "payment_status": "paid" if co.prepaid else "unpaid", "payment_method": channel if co.prepaid else None,
        "items": items, "subtotal_paise": co.subtotal_paise, "discount_paise": co.discount_paise, "tax_paise": co.tax_paise,
        "service_charge_paise": 0, "total_paise": co.total_paise, "special_instructions": co.note or None,
        "customer_name": co.customer_name, "customer_phone": None, "staff_called": False, "payments": [],
        "channel": {"key": channel, "label": label, "external_id": co.external_id, "prepaid": co.prepaid, "delivery_by": co.delivery_by,
                    "address": co.address, "rider_otp": co.rider_otp, "packaging_paise": co.packaging_paise,
                    "placed_at": co.placed_at, "prep_minutes": int(cfg.get("prep_minutes") or registry.CHANNELS[channel].get("prep_minutes") or 15)},
        "status_history": [{"status": "order:new", "actor_type": "channel", "actor_name": label, "timestamp": now,
                            "notes": f"{label} order {co.external_id}"}],
        "created_at": now, "updated_at": now,
    }
    try:
        doc["stock_lines"] = await reserve_stock(db, cafe_id, items)
    except StockError as exc:
        # The guest already paid the platform: the order still comes in, flagged, for the team to accept or reject.
        doc["stock_lines"] = []
        doc["stock_short"] = str(exc)
    from app.modules.hub import growth

    bag = await growth.bag_qr_for(db, cafe)  # "order direct next time" on the slip that goes in the bag
    if bag:
        doc["channel"]["bag_qr"] = bag
    entry = outbox.new_entry("order.created", event_data(doc))
    if entry:
        doc["outbox"] = [entry]
    try:
        await db.orders.insert_one(doc)
    except DuplicateKeyError:  # another worker made it first
        await give_back(db, cafe_id, doc["stock_lines"])
        return await db.orders.find_one({"cafe_id": cafe_id, "channel.key": channel, "channel.external_id": co.external_id}), False
    if outbox.should_publish(entry):
        await outbox.dispatch(db, cafe_id, doc["_id"], entry, event_type="order.created", data=event_data(doc))
    return doc, True


async def _ingest(db, job: Dict[str, Any]) -> None:
    """Queue job: one saved platform message becomes (or cancels) an order. Safe to run twice."""
    inbound = await db.hub_inbound.find_one({"_id": _oid(job["payload"]["inbound_id"])})
    if not inbound or inbound.get("status") == "done":
        return
    channel = inbound["channel"]
    adapter = registry.adapter(channel)
    try:
        co = adapter.parse_order(inbound["payload"])
    except AdapterError as exc:
        await db.hub_inbound.update_one({"_id": inbound["_id"]}, {"$set": {"status": "failed", "error": str(exc)}})
        raise jobs.PermanentError(str(exc))
    cafe = await db.cafes.find_one({"_id": _oid(inbound["cafe_id"])})
    cfg = await db.hub_channels.find_one({"cafe_id": inbound["cafe_id"], "channel": channel}) or {}
    if co.kind == "cancel":
        order = await cancel_order(db, inbound["cafe_id"], channel, co)
    else:
        order, created = await create_order(db, cafe, channel, co, cfg)
        if created:
            from app.modules.hub import inbox

            await inbox.maybe_auto_accept(db, order)
    await db.hub_inbound.update_one({"_id": inbound["_id"]}, {"$set": {"status": "done", "done_at": utcnow(),
                                                                       "order_id": str(order["_id"]) if order else None}})


async def cancel_order(db, cafe_id: str, channel: str, co: ChannelOrder) -> Optional[Dict[str, Any]]:
    """The platform cancelled: the order is cancelled (stock given back), unless it never arrived."""
    from app.modules.menu.stock import release_order_stock
    from app.modules.realtime import outbox

    order = await db.orders.find_one({"cafe_id": cafe_id, "channel.key": channel, "channel.external_id": co.external_id})
    if not order:
        raise RuntimeError(f"Cancel for {co.external_id} came before the order")  # retried with backoff; dead-lettered if it never comes
    if order["order_status"] in ("cancelled", "expired", "completed"):
        return order
    now = utcnow()
    entry = outbox.new_entry("order.status_changed", {"order_id": str(order["_id"]), "to_status": "cancelled", "source": channel})
    update = outbox.with_entry({"$set": {"order_status": "cancelled", "updated_at": now},
                                "$push": {"status_history": {"status": "order:cancelled", "actor_type": "channel", "actor_name": registry.label(channel),
                                                             "timestamp": now, "notes": co.reason or "Cancelled on the platform"}}}, entry)
    res = await db.orders.update_one({"_id": order["_id"], "order_status": order["order_status"]}, update)
    if not res.modified_count:
        raise jobs.RetryLater(1, "The order changed meanwhile")
    order = await db.orders.find_one({"_id": order["_id"]})
    await release_order_stock(db, order)
    if outbox.should_publish(entry):
        await outbox.dispatch(db, cafe_id, order["_id"], entry, event_type="order.status_changed",
                              data={"order_id": str(order["_id"]), "to_status": "cancelled", "source": channel})
    return order


# --------------------------------------------------------------------------- status back to the platform

async def tell_platform(db, order: Dict[str, Any], action: str, data: Optional[Dict[str, Any]] = None) -> str:
    """Queues accept / reject / ready / picked_up for the order's platform (its own lane, retried, dead-lettered)."""
    ch = order.get("channel") or {}
    if ch.get("key") not in registry.EXTERNAL:
        return ""
    return await jobs.enqueue(db, f"hub.out.{ch['key']}", {"order_id": str(order["_id"]), "action": action, "data": data or {}},
                              cafe_id=order["cafe_id"], dedupe_key=f"hub-out:{order['_id']}:{action}")


async def _outbound(db, job: Dict[str, Any]) -> None:
    p = job["payload"]
    order = await db.orders.find_one({"_id": _oid(p["order_id"])})
    if not order:
        raise jobs.PermanentError("Order gone")
    key = order["channel"]["key"]
    cfg = await db.hub_channels.find_one({"cafe_id": order["cafe_id"], "channel": key}) or {}
    result = await registry.adapter(key).send(p["action"], order["channel"]["external_id"], p.get("data") or {}, cfg)
    await db.hub_outbound_log.insert_one({"cafe_id": order["cafe_id"], "channel": key, "order_id": str(order["_id"]), "action": p["action"],
                                          "result": result, "at": utcnow()})


def register_jobs() -> None:
    """One lane per channel: its own job types and circuit breaker, so a failing channel never holds up the others."""
    for key in registry.EXTERNAL:
        jobs.register(f"hub.ingest.{key}", _ingest, max_attempts=8, timeout_seconds=30.0, base_delay_seconds=2.0, max_delay_seconds=300.0)
        jobs.register(f"hub.out.{key}", _outbound, max_attempts=8, timeout_seconds=20.0, provider=f"hub:{key}",
                      base_delay_seconds=5.0, max_delay_seconds=600.0)


register_jobs()


def mock_payload(menu_items, external_id: str, *, cod: bool = False) -> Dict[str, Any]:
    """A realistic mock order from up to 3 of the restaurant's dishes (for "Simulate an order" and tests)."""
    items = []
    for i, m in enumerate(menu_items[:3]):
        price = int(m.get("price_paise") or 10000) / 100
        items.append({"id": f"P{i + 1}-{str(m['_id'])[-6:]}", "item_id": str(m["_id"]), "name": m.get("name"), "quantity": 1 + i % 2, "price": price})
    subtotal = sum(x["price"] * x["quantity"] for x in items)
    tax = round(subtotal * 0.05, 2)
    return {"event": "order.placed", "order_id": external_id, "placed_at": datetime.now(timezone.utc).isoformat(),
            "customer": {"name": "Test Guest", "phone": "XXXXXX1234"}, "items": items,
            "charges": {"subtotal": subtotal, "tax": tax, "packaging": 10, "discount": 0, "total": round(subtotal + tax + 10, 2)},
            "payment": "cod" if cod else "prepaid", "delivery": {"by": "platform", "rider_otp": f"{secrets.randbelow(10000):04d}"}}

