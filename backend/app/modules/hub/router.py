"""Aggregator Hub API (PR 1): channel settings (owner), the platform webhooks, and simulated orders for the mocks."""
import json
import secrets
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from app.config import settings
from app.core import flags
from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.hub import registry, service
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
