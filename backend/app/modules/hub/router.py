"""Aggregator Hub API (PR 1): channel settings (owner), the platform webhooks, and simulated orders for the mocks."""
import json
import re
import secrets
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from app.config import settings
from app.core import flags
from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.hub import delivery, inbox, menusync, registry, service
from app.modules.hub.adapters import AdapterError, MockAdapter, SignatureError
from app.modules.platform.entitlements import check_count, gate
from app.modules.platform.service import audit
from app.ratelimit import check_rate_limit, client_ip

router = APIRouter(prefix="/v1/hub", tags=["Aggregator hub"])
public_router = APIRouter(prefix="/v1/public/hub", tags=["Aggregator hub (platform webhooks)"])
OWNER = require_roles(UserRole.OWNER)
STAFF = require_roles(UserRole.OWNER, UserRole.STAFF)


async def _on(db, user: StaffUserResponse) -> None:
    if not await flags.flag_on(db, "hub.channels", user.cafe_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Online orders are not switched on for this restaurant")
    await gate(db, user, "aggregator_hub")


def _base_url(request: Request) -> str:
    return getattr(settings, "PUBLIC_API_URL", None) or str(request.base_url)


@router.get("/channels")
async def list_channels(request: Request, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    saved = {c["channel"]: c async for c in db.hub_channels.find({"cafe_id": user.cafe_id})}
    return [service.channel_view(k, saved.get(k), _base_url(request)) for k in registry.CHANNELS]


class ChannelChange(BaseModel):
    enabled: Optional[bool] = None
    prep_minutes: Optional[int] = Field(default=None, ge=5, le=120)
    rotate_secret: bool = False
    mock_fail: Optional[bool] = None  # mocks only: make the channel fail, to see retries and the dead-letter queue


@router.put("/channels/{key}")
async def set_channel(key: str, data: ChannelChange, request: Request, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """Switch a platform on (its webhook address and a secret are made; the secret is shown only now) or change it."""
    await _on(db, user)
    if key not in registry.EXTERNAL:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown channel")
    if data.enabled:
        current = await db.hub_channels.count_documents({"cafe_id": user.cafe_id, "enabled": True, "channel": {"$ne": key}})
        await check_count(db, user.cafe_id, "max_channels", current, 1, "online channels")
    try:
        cfg, secret = await service.configure(db, user.cafe_id, key, data.model_dump())
    except AdapterError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    await audit(db, user, "hub.channel", "channel", key, {k: v for k, v in data.model_dump().items() if k != "rotate_secret"} | {"rotated": bool(secret)})
    return {**service.channel_view(key, cfg, _base_url(request)), **({"webhook_secret": secret} if secret else {})}


@router.post("/channels/{key}/simulate")
async def simulate(key: str, cod: bool = False, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """Mock channels only: sends a signed test order from your menu through the real webhook path."""
    await _on(db, user)
    meta = registry.CHANNELS.get(key)
    if not meta or not meta["external"] or meta.get("partner"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only mock channels can be simulated")
    cfg = await db.hub_channels.find_one({"cafe_id": user.cafe_id, "channel": key})
    if not cfg or not cfg.get("enabled"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Switch the channel on first")
    menu = await db.menu_items.find({"cafe_id": user.cafe_id, "is_available": {"$ne": False}, "status": {"$ne": "draft"}}).to_list(length=3)
    if not menu:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Add dishes to your menu first")
    body = json.dumps(service.mock_payload(menu, f"SIM-{secrets.token_hex(4).upper()}", cod=cod)).encode()
    headers = {"x-hub-signature": MockAdapter.sign(service._decrypt(cfg["secret"]) or "", body)}
    return await service.intake(db, key, cfg["webhook_key"], headers, body)  # the job workers make the order within a second


@router.get("/inbound")
async def inbound(status_filter: Optional[str] = None, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """What the platforms sent (newest first), and whether each became an order: for checking a channel."""
    await _on(db, user)
    q = {"cafe_id": user.cafe_id, **({"status": status_filter} if status_filter else {})}
    rows = await db.hub_inbound.find(q, {"payload": 0}).sort("received_at", -1).limit(100).to_list(100)
    return [{"id": str(r["_id"]), "channel": r["channel"], "external_id": r["external_id"], "kind": r["kind"], "status": r["status"],
             "order_id": r.get("order_id"), "error": r.get("error"), "received_at": r["received_at"]} for r in rows]


# --------------------------------------------------------------------------- the platforms' webhooks

@public_router.post("/{channel}/{webhook_key}")
async def webhook(channel: str, webhook_key: str, request: Request, db=Depends(get_database)):
    """Saved once by the platform's order id and answered at once; the order is built by the queue."""
    wait = check_rate_limit(f"hub-webhook:{client_ip(request)}", 600, 60)
    if wait is not None:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Slow down", headers={"Retry-After": str(wait)})
    body = await request.body()
    if len(body) > 256_000:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Too large")
    try:
        return await service.intake(db, channel, webhook_key, dict(request.headers), body)
    except LookupError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown webhook")
    except SignatureError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Bad signature")
    except AdapterError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


# --------------------------------------------------------------------------- the inbox (whoever handles orders)

def _actor(user: StaffUserResponse):
    return {"type": "staff", "id": str(user.id), "name": getattr(user, "name", None) or user.email}


def _inbox_error(exc: inbox.InboxError):
    return HTTPException(status_code=exc.status_code, detail=exc.detail)


@router.get("/inbox")
async def get_inbox(channel: Optional[str] = None, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    return await inbox.inbox(db, user.cafe_id, channel)


class AcceptIn(BaseModel):
    prep_minutes: Optional[int] = Field(default=None, ge=5, le=120)


class RejectIn(BaseModel):
    reason: str = Field(min_length=3, max_length=120)


class PickupIn(BaseModel):
    otp: Optional[str] = Field(default=None, max_length=8)


@router.post("/orders/{order_id}/accept")
async def accept_order(order_id: str, data: AcceptIn, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    try:
        o = await inbox.accept(db, user.cafe_id, order_id, data.prep_minutes, _actor(user))
    except inbox.InboxError as exc:
        raise _inbox_error(exc)
    return inbox.view(o)


@router.post("/orders/{order_id}/reject")
async def reject_order(order_id: str, data: RejectIn, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    try:
        o = await inbox.reject(db, user.cafe_id, order_id, data.reason.strip(), _actor(user))
    except inbox.InboxError as exc:
        raise _inbox_error(exc)
    await audit(db, user, "hub.reject", "order", order_id, {"reason": data.reason})
    return inbox.view(o)


@router.post("/orders/{order_id}/ready")
async def ready_order(order_id: str, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    try:
        return inbox.view(await inbox.ready(db, user.cafe_id, order_id, _actor(user)))
    except inbox.InboxError as exc:
        raise _inbox_error(exc)


@router.post("/orders/{order_id}/picked-up")
async def pickup_order(order_id: str, data: PickupIn, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    try:
        return inbox.view(await inbox.picked_up(db, user.cafe_id, order_id, data.otp, _actor(user)))
    except inbox.InboxError as exc:
        raise _inbox_error(exc)


class AutoAcceptIn(BaseModel):
    enabled: bool
    from_time: str = Field(default="11:00", alias="from", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    to_time: str = Field(default="23:00", alias="to", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    max_open: int = Field(default=12, ge=1, le=200)


@router.put("/channels/{key}/auto-accept")
async def set_auto_accept(key: str, data: AutoAcceptIn, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _on(db, user)
    if key not in registry.EXTERNAL:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown channel")
    rule = {"enabled": data.enabled, "from": data.from_time, "to": data.to_time, "max_open": data.max_open}
    await db.hub_channels.update_one({"cafe_id": user.cafe_id, "channel": key}, {"$set": {"auto_accept": rule}}, upsert=True)
    await audit(db, user, "hub.auto_accept", "channel", key, rule)
    return rule


class OverloadIn(BaseModel):
    raise_enabled: Optional[bool] = None
    raise_at_open: Optional[int] = Field(default=None, ge=1, le=500)
    extra_minutes: Optional[int] = Field(default=None, ge=0, le=60)
    pause_enabled: Optional[bool] = None
    pause_at_open: Optional[int] = Field(default=None, ge=1, le=500)
    pause_minutes: Optional[int] = Field(default=None, ge=5, le=120)


@router.get("/overload")
async def get_overload(user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    return {**await inbox.overload_settings(db, user.cafe_id), "open": await inbox.open_tickets(db, user.cafe_id)}


@router.put("/overload")
async def set_overload(data: OverloadIn, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    from bson import ObjectId

    await _on(db, user)
    changes = data.model_dump(exclude_none=True)
    if changes:
        await db.cafes.update_one({"_id": ObjectId(user.cafe_id) if ObjectId.is_valid(user.cafe_id) else user.cafe_id},
                                  {"$set": {f"hub_overload.{k}": v for k, v in changes.items()}})
        await audit(db, user, "hub.overload", "cafe", user.cafe_id, changes)
    return await inbox.overload_settings(db, user.cafe_id)


# --------------------------------------------------------------------------- menu sync

class MenuRule(BaseModel):
    percent: Optional[float] = Field(default=None, ge=-50, le=100)  # +12 = 12% more on this platform
    round_to_paise: Optional[int] = Field(default=None, ge=1, le=10_000)
    sections: Optional[List[str]] = Field(default=None, max_length=100)
    overrides: Optional[Dict[str, Dict[str, Any]]] = None  # {item_id: {price_paise?, hidden?}}


@router.get("/menu/{channel}")
async def menu_preview(channel: str, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """What this platform would show, and the difference from what it shows now."""
    await _on(db, user)
    if channel not in registry.EXTERNAL:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown channel")
    return await menusync.preview(db, user.cafe_id, channel)


@router.put("/menu/{channel}/rules")
async def menu_rules(channel: str, data: MenuRule, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """Price rule and choices for one platform. Only that platform's prices change (never dine-in, QR or counter)."""
    await _on(db, user)
    if channel not in registry.EXTERNAL:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown channel")
    sets: Dict[str, Any] = {}
    if data.percent is not None:
        sets["menu.percent_bp"] = round(data.percent * 100)
    if data.round_to_paise is not None:
        sets["menu.round_to"] = data.round_to_paise
    if data.sections is not None:
        sets["menu.sections"] = [str(x)[:80] for x in data.sections]
    if data.overrides is not None:
        clean = {}
        for item_id, ov in data.overrides.items():
            entry = {}
            if ov.get("price_paise") is not None:
                entry["price_paise"] = max(0, int(ov["price_paise"]))
            if ov.get("hidden"):
                entry["hidden"] = True
            if entry:
                clean[str(item_id)[:40]] = entry
        sets["menu.overrides"] = clean
    if sets:
        await db.hub_channels.update_one({"cafe_id": user.cafe_id, "channel": channel}, {"$set": sets}, upsert=True)
        await audit(db, user, "hub.menu_rules", "channel", channel, sets)
    return await menusync.preview(db, user.cafe_id, channel)


@router.post("/menu/{channel}/publish")
async def menu_publish(channel: str, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _on(db, user)
    cfg = await db.hub_channels.find_one({"cafe_id": user.cafe_id, "channel": channel})
    if not cfg or not cfg.get("enabled"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Switch the channel on first")
    job = await menusync.publish(db, user.cafe_id, channel)
    await audit(db, user, "hub.menu_publish", "channel", channel, {"job": job})
    return {"queued": True, "job_id": job}


class Availability(BaseModel):
    available: bool


@router.post("/menu/items/{item_id}/availability")
async def item_availability(item_id: str, data: Availability, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """One tap: sold out (or back) here and on every platform."""
    from bson import ObjectId

    await _on(db, user)
    res = await db.menu_items.update_one({"_id": ObjectId(item_id) if ObjectId.is_valid(item_id) else item_id, "cafe_id": user.cafe_id},
                                         {"$set": {"is_available": data.available}, "$unset": {"auto_off": ""}})
    if not res.matched_count:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dish not found")
    queued = await menusync.sync_stock(db, user.cafe_id)
    await audit(db, user, "hub.item_availability", "menu_item", item_id, {"available": data.available})
    return {"available": data.available, "platforms_told": queued}


# --------------------------------------------------------------------------- phone orders and delivery (every plan, H5)

def _delivery_error(exc: delivery.DeliveryError):
    return HTTPException(status_code=exc.status_code, detail=exc.detail)


def _id(value):
    from bson import ObjectId

    return ObjectId(value) if isinstance(value, str) and ObjectId.is_valid(value) else value


@router.get("/callers/{phone}")
async def caller(phone: str, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """Who is calling: name, past orders, favourite dishes and saved addresses at this restaurant."""
    try:
        return await delivery.caller(db, user.cafe_id, phone)
    except delivery.DeliveryError as exc:
        raise _delivery_error(exc)


class AddressIn(BaseModel):
    label: str = Field(default="Home", max_length=30)
    address: str = Field(min_length=5, max_length=300)
    landmark: str = Field(default="", max_length=120)
    consent: bool = False  # the guest said yes to saving it (H6)


@router.post("/callers/{phone}/addresses")
async def add_address(phone: str, data: AddressIn, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    try:
        out = await delivery.save_address(db, user.cafe_id, phone, data.label, data.address, data.landmark, data.consent)
    except delivery.DeliveryError as exc:
        raise _delivery_error(exc)
    await audit(db, user, "hub.address_saved", "guest", phone[-4:], {"label": data.label})
    return out


@router.delete("/callers/{phone}/addresses/{address_id}")
async def remove_address(phone: str, address_id: str, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    res = await db.customer_addresses.delete_one({"_id": _id(address_id), "cafe_id": user.cafe_id})
    if not res.deleted_count:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Address not found")
    return {"removed": True}


class RiderIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    phone: str = Field(default="", max_length=24)


@router.get("/riders")
async def list_riders(user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    rows = await db.riders.find({"cafe_id": user.cafe_id, "active": True}).sort("name", 1).to_list(100)
    out = []
    for r in rows:
        busy = await db.orders.count_documents({"cafe_id": user.cafe_id, "delivery.rider_id": str(r["_id"]),
                                                "order_status": {"$in": ["new", "preparing", "ready", "served"]}})
        out.append({"id": str(r["_id"]), "name": r["name"], "phone": r.get("phone"), "open_orders": busy})
    return out


@router.post("/riders")
async def add_rider(data: RiderIn, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """Adds a rider; their link (no login) is shown once: send it to them on WhatsApp."""
    out = await delivery.add_rider(db, user.cafe_id, data.name, data.phone)
    await audit(db, user, "hub.rider_add", "rider", out["id"], {"name": data.name})
    token = out.pop("token")
    return {**out, "link_path": f"/rider/{token}"}


@router.delete("/riders/{rider_id}")
async def remove_rider(rider_id: str, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    res = await db.riders.update_one({"_id": _id(rider_id), "cafe_id": user.cafe_id}, {"$set": {"active": False, "token_hash": f"removed:{rider_id}"}})
    if not res.matched_count:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rider not found")
    await audit(db, user, "hub.rider_remove", "rider", rider_id, {})
    return {"removed": True}


class AssignIn(BaseModel):
    rider_id: str = Field(min_length=1, max_length=40)


@router.post("/orders/{order_id}/rider")
async def assign_rider(order_id: str, data: AssignIn, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    try:
        o = await delivery.assign(db, user.cafe_id, order_id, data.rider_id)
    except delivery.DeliveryError as exc:
        raise _delivery_error(exc)
    return delivery.rider_view(o)


class PartnerIn(BaseModel):
    provider: str = Field(default="mock_delivery", max_length=40)


@router.post("/orders/{order_id}/delivery-partner")
async def book_partner(order_id: str, data: PartnerIn, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    try:
        job = await delivery.book_partner(db, user.cafe_id, order_id, data.provider)
    except delivery.DeliveryError as exc:
        raise _delivery_error(exc)
    return {"queued": True, "job_id": job}


# The rider's own page (no login: the link's token).

@public_router.get("/rider/{token}")
async def rider_home(token: str, db=Depends(get_database)):
    try:
        rider = await delivery.rider_by_token(db, token)
    except delivery.DeliveryError as exc:
        raise _delivery_error(exc)
    cafe = await db.cafes.find_one({"_id": _id(rider["cafe_id"])}, {"name": 1, "phone": 1, "address": 1}) or {}
    return {"rider": rider["name"], "restaurant": {"name": cafe.get("name"), "phone": cafe.get("phone"), "address": cafe.get("address")},
            "orders": await delivery.rider_orders(db, rider)}


class StepIn(BaseModel):
    code: Optional[str] = Field(default=None, max_length=8)


@public_router.post("/rider/{token}/orders/{order_id}/{step}")
async def rider_step(token: str, order_id: str, step: str, data: StepIn, request: Request, db=Depends(get_database)):
    wait = check_rate_limit(f"rider:{client_ip(request)}", 60, 300)
    if wait is not None:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many tries", headers={"Retry-After": str(wait)})
    try:
        rider = await delivery.rider_by_token(db, token)
        return await delivery.rider_step(db, rider, order_id, step.replace("-", "_"), data.code)
    except delivery.DeliveryError as exc:
        raise _delivery_error(exc)


# --------------------------------------------------------------------------- payout reconciliation (owner)

class TermsIn(BaseModel):
    commission_percent: Optional[float] = Field(default=None, ge=0, le=60)
    commission_gst_percent: Optional[float] = Field(default=None, ge=0, le=28)
    fees_paise: Optional[int] = Field(default=None, ge=0, le=100_000)
    tolerance_paise: Optional[int] = Field(default=None, ge=0, le=10_000)


@router.put("/reconcile/{channel}/terms")
async def set_terms(channel: str, data: TermsIn, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """The commission and fees agreed with the platform (from your contract): what every payout line is checked against."""
    from app.modules.hub import recon

    await _on(db, user)
    if channel not in registry.EXTERNAL:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown channel")
    sets = {}
    if data.commission_percent is not None:
        sets["terms.commission_bp"] = round(data.commission_percent * 100)
    if data.commission_gst_percent is not None:
        sets["terms.commission_gst_bp"] = round(data.commission_gst_percent * 100)
    if data.fees_paise is not None:
        sets["terms.fees_paise"] = data.fees_paise
    if data.tolerance_paise is not None:
        sets["terms.tolerance_paise"] = data.tolerance_paise
    if sets:
        await db.hub_channels.update_one({"cafe_id": user.cafe_id, "channel": channel}, {"$set": sets}, upsert=True)
        await audit(db, user, "hub.terms", "channel", channel, sets)
    return recon.terms_of(await db.hub_channels.find_one({"cafe_id": user.cafe_id, "channel": channel}))


@router.post("/reconcile/{channel}/import")
async def import_payout(channel: str, request: Request, date_from: str, date_to: str, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """Upload the platform's payout CSV (as the request body) for a period; every line is checked and the result kept."""
    import datetime as dt

    from app.modules.hub import recon

    await _on(db, user)
    if channel not in registry.EXTERNAL:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown channel")
    try:
        d_from, d_to = dt.date.fromisoformat(date_from), dt.date.fromisoformat(date_to)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Dates look like 2026-12-01")
    if d_to < d_from or (d_to - d_from).days > 62:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Pick a period of up to 2 months")
    body = await request.body()
    if not body or len(body) > 10_000_000:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Send the payout CSV (up to 10 MB)")
    try:
        out = await recon.reconcile(db, user.cafe_id, channel, recon.read_csv(body), d_from, d_to)
    except AdapterError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    doc = {"cafe_id": user.cafe_id, "channel": channel, "period": {"from": date_from, "to": date_to}, "results": out["results"],
           "summary": out["summary"], "terms": out["terms"], "imported_at": recon.utcnow(), "imported_by": getattr(user, "name", None) or user.email}
    res = await db.hub_payouts.insert_one(doc)
    await audit(db, user, "hub.payout_import", "channel", channel, {"period": doc["period"], **{k: out["summary"][k] for k in ("lines", "flagged")}})
    return {"id": str(res.inserted_id), "summary": out["summary"]}


@router.get("/reconcile/batches")
async def payout_batches(user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _on(db, user)
    rows = await db.hub_payouts.find({"cafe_id": user.cafe_id}, {"results": 0}).sort("imported_at", -1).limit(50).to_list(50)
    return [{"id": str(r["_id"]), "channel": r["channel"], "period": r["period"], "summary": r["summary"], "imported_at": r["imported_at"]} for r in rows]


async def _batch(db, user, batch_id: str):
    batch = await db.hub_payouts.find_one({"_id": _id(batch_id), "cafe_id": user.cafe_id})
    if not batch:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payout not found")
    return batch


@router.get("/reconcile/batches/{batch_id}")
async def payout_batch(batch_id: str, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """The flagged lines, and profit after commission per order and per dish."""
    from app.modules.hub import recon

    await _on(db, user)
    batch = await _batch(db, user, batch_id)
    return {"id": batch_id, "channel": batch["channel"], "period": batch["period"], "summary": batch["summary"], "terms": batch["terms"],
            "flagged": [r for r in batch["results"] if r["flags"]], "profit": await recon.profit(db, user.cafe_id, batch["results"])}


@router.get("/reconcile/batches/{batch_id}/dispute.csv")
async def dispute_pack(batch_id: str, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """Every flagged line with our evidence (placed time, items, our total, status), ready to send to the platform."""
    from fastapi.responses import Response

    from app.modules.hub import recon

    await _on(db, user)
    batch = await _batch(db, user, batch_id)
    ids = [_id(r["order_id"]) for r in batch["results"] if r.get("order_id") and r["flags"]]
    orders = {str(o["_id"]): o for o in await db.orders.find({"_id": {"$in": ids}, "cafe_id": user.cafe_id}).to_list(len(ids) or 1)}
    await audit(db, user, "hub.dispute_export", "payout", batch_id, {})
    return Response(content=recon.dispute_csv(batch, orders).encode("utf-8"), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{batch["channel"]}-dispute-{batch["period"]["from"]}.csv"'})


# --------------------------------------------------------------------------- growth (owner)

class GrowthIn(BaseModel):
    bag_qr: Optional[bool] = None
    offer_code: Optional[str] = Field(default=None, max_length=32)
    whatsapp: Optional[str] = Field(default=None, max_length=16)
    caption: Optional[str] = Field(default=None, max_length=48)


@router.get("/growth")
async def get_growth(month: Optional[str] = None, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """Commission paid to platforms this month against what direct orders (bag QR offer code) saved."""
    import datetime as dt

    from app.modules.hub import growth

    await _on(db, user)
    try:
        d = dt.date.fromisoformat(f"{month}-01") if month else dt.datetime.now(dt.timezone.utc).date()
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Months look like 2026-12")
    return {"settings": await growth.settings_for(db, user.cafe_id), **await growth.dashboard(db, user.cafe_id, d)}


@router.put("/growth")
async def set_growth(data: GrowthIn, user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    from app.modules.hub import growth

    await _on(db, user)
    sets = {}
    if data.offer_code is not None:
        code = data.offer_code.strip().upper()
        if code and not await db.deals.find_one({"cafe_id": user.cafe_id, "code": {"$regex": f"^{re.escape(code)}$", "$options": "i"}}):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Create the deal {code} first (Menu > Deals), then use it here")
        sets["hub_growth.offer_code"] = code
    if data.whatsapp is not None:
        digits = "".join(ch for ch in data.whatsapp if ch.isdigit())
        sets["hub_growth.whatsapp"] = digits if len(digits) > 10 else (f"91{digits}" if len(digits) == 10 else "")
    if data.caption is not None:
        sets["hub_growth.caption"] = data.caption.strip()
    if data.bag_qr is not None:
        sets["hub_growth.bag_qr"] = data.bag_qr
    if sets:
        from bson import ObjectId

        await db.cafes.update_one({"_id": ObjectId(user.cafe_id) if ObjectId.is_valid(user.cafe_id) else user.cafe_id}, {"$set": sets})
        await audit(db, user, "hub.growth", "cafe", user.cafe_id, sets)
    return await growth.settings_for(db, user.cafe_id)
