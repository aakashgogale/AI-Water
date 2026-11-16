"""WhatsApp campaigns for the restaurant owner, their settings for platform admins, and Meta's webhook."""

import hashlib
import hmac
import json
from typing import Any, Dict, List, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, Field

from app.config import settings
from app.database import get_database
from app.logging import logger
from app.modules.auth_tenancy.dependencies import require_admin, require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.campaigns import service
from app.modules.campaigns.audience import SEGMENTS, audience, clean_params, describe, masked, opted_in_guests
from app.modules.platform.entitlements import gate
from app.modules.platform.service import audit, update_platform_settings

router = APIRouter(prefix="/v1", tags=["Campaigns"])
OWNER = require_roles(UserRole.OWNER)


class ComposeRequest(BaseModel):
    goal: str = Field(min_length=1, max_length=300)
    language: str = Field(default="en", pattern="^(en|hi|hinglish)$")
    deal_code: Optional[str] = Field(default=None, max_length=32)


class CampaignCreate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=80)
    segment: str = Field(default="all", max_length=20)
    segment_params: Dict[str, Any] = Field(default_factory=dict)
    message: str = Field(min_length=1, max_length=400)
    deal_code: Optional[str] = Field(default=None, max_length=32)
    send_at: Optional[str] = Field(default=None, max_length=40)
    # "api": sent automatically through WhatsApp Cloud API (costs per message); "manual": from the owner's own
    # WhatsApp, one tap per guest (free).
    channel: str = Field(default="api", pattern="^(api|manual)$")


class CampaignSettingsUpdate(BaseModel):
    campaigns_enabled: Optional[bool] = None
    campaign_message_cost_paise: Optional[int] = Field(default=None, ge=0, le=10_000)
    campaign_weekly_cap: Optional[int] = Field(default=None, ge=1, le=14)
    campaign_send_from_hour: Optional[int] = Field(default=None, ge=0, le=23)
    campaign_send_until_hour: Optional[int] = Field(default=None, ge=1, le=24)


def _fail(exc: Exception) -> HTTPException:
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


async def _cafe(db, user: StaffUserResponse) -> Dict[str, Any]:
    await gate(db, user, "whatsapp_campaigns", "WhatsApp campaigns")
    cafe = await db.cafes.find_one({"_id": ObjectId(user.cafe_id)}) if ObjectId.is_valid(user.cafe_id) else None
    if not cafe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Restaurant not found")
    return cafe


# ----------------------------------------------------------------------------- restaurant owner

@router.get("/campaigns/overview")
async def overview(current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    """Everything the Campaigns page needs up front: readiness, quota, rules, audiences with live counts."""
    cafe = await _cafe(db, current_user)
    cafe_id = str(cafe["_id"])
    cfg = await service.campaign_settings(db)
    guests = await opted_in_guests(db, cafe_id)
    segments = []
    for key, meta in SEGMENTS.items():
        params = {"days": 30} if key == "lapsed" else {}
        count = None if key == "dish" else len(await audience(db, cafe_id, key, params))
        segments.append({"key": key, **meta, "count": count})
    dishes = await db.menu_items.distinct("name", {"cafe_id": cafe_id})
    return {
        "whatsapp_ready": settings.whatsapp_configured,
        "enabled": cfg["enabled"],
        "template": settings.WHATSAPP_MARKETING_TEMPLATE,
        "template_preview": service.TEMPLATE_PREVIEW,
        "opted_in": len(guests),
        "quota": await service.quota(db, cafe_id),
        "cost_paise": cfg["cost_paise"],
        "weekly_cap": cfg["weekly_cap"],
        "send_from_hour": cfg["send_from_hour"],
        "send_until_hour": cfg["send_until_hour"],
        "segments": segments,
        "dishes": sorted(dishes)[:300],
        "menu_link": service.menu_link(cafe),
    }


@router.get("/campaigns/audience")
async def audience_preview(
    segment: str = Query("all", max_length=20),
    days: Optional[int] = Query(None, ge=1, le=365),
    dish: Optional[str] = Query(None, max_length=120),
    current_user: StaffUserResponse = Depends(OWNER),
    db=Depends(get_database),
):
    """How many guests a segment reaches right now, with a few (masked) examples."""
    cafe = await _cafe(db, current_user)
    try:
        params = clean_params(segment, {"days": days, "dish": dish})
        rows = await audience(db, str(cafe["_id"]), segment, params)
    except ValueError as exc:
        raise _fail(exc)
    return {
        "segment": segment, "label": describe(segment, params), "count": len(rows),
        "sample": [{"name": r["name"] or "Guest", "phone": masked(r["phone"]), "orders": r["orders"]} for r in rows[:5]],
    }


@router.post("/campaigns/compose")
async def compose(data: ComposeRequest, current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    cafe = await _cafe(db, current_user)
    try:
        return await service.compose(db, cafe, data.goal, data.language, data.deal_code)
    except service.CampaignError as exc:
        raise _fail(exc)


@router.get("/campaigns/preview")
async def message_preview(
    message: str = Query("", max_length=400),
    deal_code: Optional[str] = Query(None, max_length=32),
    current_user: StaffUserResponse = Depends(OWNER),
    db=Depends(get_database),
):
    """The exact WhatsApp text a guest would get (the approved template filled in)."""
    cafe = await _cafe(db, current_user)
    code = (deal_code or "").strip().upper() or None
    return {"text": service.preview(cafe, service.clean_message(message), code)}


@router.get("/campaigns/ideas")
async def campaign_ideas(current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    cafe = await _cafe(db, current_user)
    return {"ideas": await service.ideas(db, cafe)}


@router.get("/campaigns")
async def list_campaigns(current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)) -> List[Dict[str, Any]]:
    cafe = await _cafe(db, current_user)
    cfg = await service.campaign_settings(db)
    rows = await db.campaigns.find({"cafe_id": str(cafe["_id"])}).sort("created_at", -1).limit(100).to_list(length=100)
    return [{**service.serialize(r), "results": await service.results(db, r, cfg["cost_paise"])} for r in rows]


@router.post("/campaigns")
async def create(data: CampaignCreate, current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    cafe = await _cafe(db, current_user)
    try:
        created = await service.create_campaign(db, cafe, current_user, data.model_dump())
    except service.CampaignError as exc:
        raise _fail(exc)
    await audit(db, current_user, "campaign.create", "campaign", created["id"],
                {"segment": created["segment"], "audience": created["audience_estimate"], "scheduled_at": str(created["scheduled_at"])})
    return created


@router.get("/campaigns/{campaign_id}")
async def campaign_detail(campaign_id: str, current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    cafe = await _cafe(db, current_user)
    doc = await db.campaigns.find_one({"_id": ObjectId(campaign_id), "cafe_id": str(cafe["_id"])}) if ObjectId.is_valid(campaign_id) else None
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Campaign not found")
    cfg = await service.campaign_settings(db)
    messages = await db.campaign_messages.find({"campaign_id": doc["_id"]}).sort("created_at", 1).limit(500).to_list(length=500)
    return {
        **service.serialize(doc),
        "results": await service.results(db, doc, cfg["cost_paise"]),
        # What guests actually get: the template's wording, or the plain message sent from the owner's WhatsApp.
        "preview": service.manual_text("Ravi", cafe, doc["message"], doc.get("deal_code")) if doc.get("channel") == "manual"
        else service.preview(cafe, doc["message"], doc.get("deal_code")),
        "recipients": [
            {
                "id": str(m["_id"]), "name": m.get("name") or "Guest", "phone": masked(m["phone"]), "status": m.get("status"),
                "error": m.get("error"),
                # Manual campaigns: the link that opens the owner's WhatsApp on this guest with the message filled in.
                "wa_link": service.wa_link(m["phone"], m["text"]) if m.get("channel") == "manual" and m.get("text") else None,
            }
            for m in messages
        ],
    }


@router.post("/campaigns/{campaign_id}/cancel")
async def cancel(campaign_id: str, current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    cafe = await _cafe(db, current_user)
    try:
        doc = await service.cancel_campaign(db, str(cafe["_id"]), campaign_id)
    except service.CampaignError as exc:
        raise _fail(exc)
    await audit(db, current_user, "campaign.cancel", "campaign", campaign_id, {})
    return doc


@router.post("/campaigns/{campaign_id}/recipients/{message_id}/{action}")
async def manual_recipient(
    campaign_id: str, message_id: str, action: str,
    current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database),
):
    """Manual campaigns: mark one guest's message as sent ("sent") or record that the guest asked to stop ("stop")."""
    if action not in ("sent", "stop"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown action")
    cafe = await _cafe(db, current_user)
    try:
        return await service.mark_manual(db, str(cafe["_id"]), campaign_id, message_id, action)
    except service.CampaignError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))


@router.post("/campaigns/{campaign_id}/finish")
async def finish_manual(campaign_id: str, current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    cafe = await _cafe(db, current_user)
    try:
        return await service.finish_manual(db, str(cafe["_id"]), campaign_id)
    except service.CampaignError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))


# ----------------------------------------------------------------------------- platform admin

@router.get("/admin/campaign-settings")
async def get_campaign_settings(current_user: StaffUserResponse = Depends(require_admin("settings.manage")), db=Depends(get_database)):
    cfg = await service.campaign_settings(db)
    sent = await db.campaign_messages.count_documents({"status": {"$in": list(service.DELIVERED_STATES)}})
    return {
        **cfg, "whatsapp_ready": settings.whatsapp_configured, "template": settings.WHATSAPP_MARKETING_TEMPLATE,
        "webhook_ready": bool(settings.WHATSAPP_APP_SECRET and settings.WHATSAPP_WEBHOOK_VERIFY_TOKEN),
        "messages_sent_total": sent, "campaigns_total": await db.campaigns.count_documents({}),
    }


@router.put("/admin/campaign-settings")
async def save_campaign_settings(
    data: CampaignSettingsUpdate,
    current_user: StaffUserResponse = Depends(require_admin("settings.manage")),
    db=Depends(get_database),
):
    changes = data.model_dump(exclude_unset=True)
    await update_platform_settings(db, changes, current_user.id)
    await audit(db, current_user, "campaign.settings", "platform", "settings", changes)
    return await get_campaign_settings(current_user, db)


# ----------------------------------------------------------------------------- Meta webhook

@router.get("/whatsapp/webhook")
async def verify_webhook(
    mode: str = Query("", alias="hub.mode"),
    token: str = Query("", alias="hub.verify_token"),
    challenge: str = Query("", alias="hub.challenge"),
):
    """Meta's one-time check when the webhook URL is saved in the app dashboard."""
    expected = settings.WHATSAPP_WEBHOOK_VERIFY_TOKEN or ""
    if mode == "subscribe" and expected and hmac.compare_digest(token, expected):
        return Response(content=challenge, media_type="text/plain")
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Verification failed")


@router.post("/whatsapp/webhook")
async def receive_webhook(request: Request, db=Depends(get_database)):
    """Delivery/read receipts and replies. Only requests signed with the app secret are accepted."""
    secret = settings.WHATSAPP_APP_SECRET or ""
    body = await request.body()
    if not secret:
        logger.warning("WhatsApp webhook called but WHATSAPP_APP_SECRET is not set; ignoring it.")
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Webhook not configured")
    signature = request.headers.get("X-Hub-Signature-256", "")
    expected = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(signature, expected):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Bad signature")
    try:
        payload = json.loads(body or b"{}")
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid JSON")
    return await service.handle_webhook(db, payload)
