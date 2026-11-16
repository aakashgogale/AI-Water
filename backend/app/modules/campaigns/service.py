"""
WhatsApp campaigns: a restaurant sends an offer to the guests who opted in, from one screen.

  compose     the AI writes the offer line from the owner's one-line goal (3 versions), or a plain fallback
  ideas       suggestions worked out from the restaurant's own data (a slow weekday, guests who stopped coming...)
  create      checks the audience, plan quota, promo code and quiet hours, then schedules the send
  dispatch    a background loop sends due campaigns: consent re-checked, weekly cap per guest, monthly quota,
              each guest at most once per campaign (safe across restarts and workers)
  webhook     Meta's delivery/read receipts, and "STOP" replies that record the guest's opt-out
  results     sent, delivered, read; orders with the campaign's code and orders from recipients within 7 days

Messages go out through one Meta-approved marketing template (settings.WHATSAPP_MARKETING_TEMPLATE) with five
values; TEMPLATE_PREVIEW below is its wording, used for the preview the owner sees before sending.
"""

import asyncio
import re
from datetime import datetime, time, timedelta, timezone
from urllib.parse import quote
from typing import Any, Dict, List, Optional

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.config import settings
from app.logging import logger
from app.modules.briefs.whatsapp import send_template
from app.modules.campaigns.audience import SEGMENTS, audience, clean_params, describe, first_name
from app.modules.customers.phone import clean_phone
from app.modules.menu.repository import DealRepository
from app.modules.platform.entitlements import entitlements_for, feature_enabled, month_start, plan_limit_error
from app.modules.platform.service import get_platform_settings
from app.timeutil import IST, as_utc, utcnow

TEMPLATE_PREVIEW = "Hi {1}! {2} has something for you: {3} {4} Order here: {5} Reply STOP to stop offers."
MESSAGE_MIN, MESSAGE_MAX = 10, 300
SEND_CONCURRENCY = 5
ATTRIBUTION_DAYS = 7
STALE_SENDING = timedelta(minutes=15)  # a send interrupted by a restart is picked up again after this
DISPATCH_INTERVAL_SECONDS = 30
DELIVERED_STATES = ("sent", "delivered", "read")
STATUS_RANK = {"queued": 0, "sending": 1, "sent": 2, "delivered": 3, "read": 4}
STOP_WORDS = {"stop", "stop promotions", "stop offers", "unsubscribe", "opt out", "optout", "band", "band karo", "cancel"}

DEAD = ("cancelled", "expired")


class CampaignError(ValueError):
    """Something the owner can fix (shown as is)."""


# ----------------------------------------------------------------------------- settings and limits

async def campaign_settings(db) -> Dict[str, Any]:
    p = await get_platform_settings(db)
    return {
        "enabled": bool(p.get("campaigns_enabled", True)),
        "cost_paise": int(p.get("campaign_message_cost_paise") or 0),
        "weekly_cap": max(1, int(p.get("campaign_weekly_cap") or 2)),
        "send_from_hour": int(p.get("campaign_send_from_hour") if p.get("campaign_send_from_hour") is not None else 10),
        "send_until_hour": int(p.get("campaign_send_until_hour") if p.get("campaign_send_until_hour") is not None else 21),
    }


def in_send_window(when: datetime, cfg: Dict[str, Any]) -> bool:
    start, end = cfg["send_from_hour"], cfg["send_until_hour"]
    if start >= end:  # no quiet hours configured
        return True
    return start <= as_utc(when).astimezone(IST).hour < end


def next_window_start(when: datetime, cfg: Dict[str, Any]) -> datetime:
    local = as_utc(when).astimezone(IST)
    day = local.date() if local.hour < cfg["send_from_hour"] else local.date() + timedelta(days=1)
    return datetime.combine(day, time(cfg["send_from_hour"]), tzinfo=IST).astimezone(timezone.utc)


async def quota(db, cafe_id: str) -> Dict[str, Any]:
    """This month's campaign messages against the plan (limit 0 = no limit)."""
    _, ent = await entitlements_for(db, cafe_id)
    used = await db.campaign_messages.count_documents(
        # Offers the owner sends from their own WhatsApp cost nothing, so they don't use the plan's messages.
        {"cafe_id": cafe_id, "status": {"$in": list(DELIVERED_STATES)}, "sent_at": {"$gte": month_start()}, "channel": {"$ne": "manual"}}
    )
    limit = int(ent.get("campaign_messages_per_month") or 0)
    return {"limit": limit, "used": used, "remaining": None if not limit else max(0, limit - used)}


def clean_message(text: str) -> str:
    """One line (template values can't hold line breaks or long gaps), trimmed to the limit."""
    text = re.sub(r"https?://\S+", "", str(text or ""))
    text = " ".join(text.split())
    return text[:MESSAGE_MAX].strip()


def menu_link(cafe: Dict[str, Any]) -> str:
    return f"{settings.PUBLIC_APP_URL.rstrip('/')}/user/welcome?cafe={cafe.get('slug') or ''}"


def code_line(code: Optional[str]) -> str:
    return f"Use code {code}." if code else "No code needed."


def template_values(guest_name: str, cafe: Dict[str, Any], message: str, code: Optional[str]) -> List[str]:
    return [first_name(guest_name), str(cafe.get("name") or "us"), message, code_line(code), menu_link(cafe)]


def preview(cafe: Dict[str, Any], message: str, code: Optional[str], guest_name: str = "Ravi") -> str:
    text = TEMPLATE_PREVIEW
    for i, value in enumerate(template_values(guest_name, cafe, message or "…", code), start=1):
        text = text.replace(f"{{{i}}}", value)
    return text


def manual_text(guest_name: str, cafe: Dict[str, Any], message: str, code: Optional[str]) -> str:
    """The full message for sending from the restaurant's own WhatsApp (no template there, so it is plain text)."""
    v = template_values(guest_name, cafe, message, code)
    return f"Hi {v[0]}! {v[1]} has something for you: {v[2]} {v[3]}\nOrder here: {v[4]}\n\nReply STOP if you'd rather not get offers from us."


def wa_link(phone: str, text: str) -> str:
    """Opens WhatsApp on the restaurant's phone with this guest and the message ready; they only tap Send."""
    return f"https://wa.me/91{phone}?text={quote(text)}"


# ----------------------------------------------------------------------------- AI: write the offer

COMPOSE_PROMPT = """You write WhatsApp offer messages for an Indian restaurant, sent to its own guests who opted in.
The text goes into an approved template: "Hi <name>! <restaurant> has something for you: <YOUR TEXT> <promo code
line> Order here: <link>". Write ONLY <YOUR TEXT>.

Rules: one or two short sentences, at most 200 characters, no line breaks, at most one emoji, no links, no phone
numbers, do not repeat the guest's or restaurant's name, do not mention the promo code (the template adds it).
Never invent discounts, prices, dates or dishes that are not in the brief, the promo or the dish list. If a promo is
given, describe exactly that offer. Warm, specific and honest; no ALL CAPS, no pressure tactics.
Language: "en" = English, "hi" = Hindi in Devanagari, "hinglish" = Hindi written in Roman letters.
Answer with JSON only: {"variants": ["...", "...", "..."]}: three different angles on the same offer."""

LANGUAGES = {"en": "English", "hi": "Hindi", "hinglish": "Hinglish"}


def _deal_summary(deal: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not deal:
        return None
    from app.modules.menu.deals import deal_min_total

    kind = str(getattr(deal.get("discount_type"), "value", deal.get("discount_type")) or "percentage")
    value = int(deal.get("discount_value") or 0)
    # Percentage deals store the percent; flat deals store paise.
    off = f"{value}% off" if kind == "percentage" else f"Rs {value // 100} off" if value else ""
    minimum = deal_min_total(deal)
    return {"code": deal.get("code"), "title": deal.get("title"), "discount": off,
            "minimum_order": f"Rs {minimum // 100}" if minimum else None}


async def find_deal(db, cafe_id: str, code: Optional[str]) -> Optional[Dict[str, Any]]:
    code = (code or "").strip().upper()
    if not code:
        return None
    deal = await DealRepository(db).get_by_code(cafe_id, code)
    if not deal:
        raise CampaignError(f"Promo code {code} is not active. Turn it on in Deals, or send without a code.")
    return deal


async def compose(db, cafe: Dict[str, Any], goal: str, language: str = "en", deal_code: Optional[str] = None) -> Dict[str, Any]:
    """Three offer lines for the owner to pick from; without an AI service, their own goal tidied up."""
    from app.modules.menu_health.ai import AIUnavailable, _ask_json, ai_available

    goal = " ".join(str(goal or "").split())[:300]
    if len(goal) < 4:
        raise CampaignError("Tell us in a few words what the offer is, e.g. “20% off pizzas this weekend”.")
    language = language if language in LANGUAGES else "en"
    cafe_id = str(cafe["_id"])
    deal = await find_deal(db, cafe_id, deal_code)
    specials = await db.menu_items.find(
        {"cafe_id": cafe_id, "special_on": utcnow().astimezone(IST).date().isoformat()}, {"name": 1}
    ).to_list(length=10)

    variants: List[str] = []
    used_ai = False
    if ai_available():
        try:
            data = await _ask_json(COMPOSE_PROMPT, {
                "brief": goal, "language": language, "restaurant_cuisine": cafe.get("cuisine"),
                "promo": _deal_summary(deal), "todays_specials": [s["name"] for s in specials],
            })
            for raw in data.get("variants") or []:
                text = clean_message(raw)[:220]
                if len(text) >= MESSAGE_MIN and text.lower() not in {v.lower() for v in variants}:
                    variants.append(text)
            used_ai = bool(variants)
        except AIUnavailable as exc:
            logger.warning(f"Campaign compose fell back without AI: {exc}")
    if not variants:
        base = goal[0].upper() + goal[1:]
        variants = [clean_message(base if base.endswith((".", "!", "?")) else f"{base}.")]
    return {"variants": variants[:3], "ai": used_ai, "previews": [preview(cafe, v, deal and deal.get("code")) for v in variants[:3]]}


# ----------------------------------------------------------------------------- ideas from the data

async def ideas(db, cafe: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Ready-made campaigns worth sending now, each with the reason from this restaurant's own numbers."""
    cafe_id = str(cafe["_id"])
    out: List[Dict[str, Any]] = []
    sizes = {key: len(await audience(db, cafe_id, key, {"days": 30} if key == "lapsed" else None))
             for key in ("lapsed", "regulars", "new", "all")}

    if sizes["lapsed"]:
        out.append({"key": "winback", "title": "Win back guests who stopped coming",
                    "reason": f"{sizes['lapsed']} guests who opted in haven't ordered in 30 days.",
                    "segment": "lapsed", "segment_params": {"days": 30},
                    "goal": "We miss you! A small treat on your next visit this week."})

    since = utcnow() - timedelta(days=56)
    orders = await db.orders.find(
        {"cafe_id": cafe_id, "created_at": {"$gte": since}, "order_status": {"$nin": list(DEAD)}}, {"created_at": 1, "total_paise": 1}
    ).to_list(length=20000)
    by_day: Dict[int, int] = {d: 0 for d in range(7)}
    days_seen = set()
    for o in orders:
        local = as_utc(o["created_at"]).astimezone(IST)
        by_day[local.weekday()] += int(o.get("total_paise") or 0)
        days_seen.add(local.date())
    if len(days_seen) >= 14 and sizes["all"]:
        slow = min(by_day, key=by_day.get)
        busiest = max(by_day.values()) or 1
        if by_day[slow] < busiest * 0.7:
            name = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][slow]
            out.append({"key": "slow_day", "title": f"Fill up your {name}s",
                        "reason": f"{name} is your quietest day: {round(by_day[slow] * 100 / busiest)}% of your best day's sales over the last 8 weeks.",
                        "segment": "all", "segment_params": {},
                        "goal": f"A {name} special: come in this {name} for an offer."})

    specials = await db.menu_items.find(
        {"cafe_id": cafe_id, "special_on": utcnow().astimezone(IST).date().isoformat(), "is_available": {"$ne": False}}, {"name": 1}
    ).to_list(length=3)
    if specials and sizes["regulars"]:
        dish = specials[0]["name"]
        out.append({"key": "special", "title": f"Tell regulars about today's special",
                    "reason": f"{dish} is today's special and {sizes['regulars']} regulars would like to know.",
                    "segment": "regulars", "segment_params": {},
                    "goal": f"Today's special is {dish}. Come try it today."})

    if sizes["new"]:
        out.append({"key": "second_visit", "title": "Turn first-timers into regulars",
                    "reason": f"{sizes['new']} guests have ordered only once. A second visit is the step that makes regulars.",
                    "segment": "new", "segment_params": {},
                    "goal": "Thanks for visiting us! Here's a little something for your second visit."})

    if sizes["regulars"] and len(out) < 4:
        out.append({"key": "thank_regulars", "title": "Thank your regulars",
                    "reason": f"{sizes['regulars']} guests have ordered 3 or more times.",
                    "segment": "regulars", "segment_params": {},
                    "goal": "A thank-you offer for being one of our regulars."})
    return out[:4]


# ----------------------------------------------------------------------------- create / cancel

def parse_send_at(value: Optional[str]) -> Optional[datetime]:
    if not value:
        return None
    try:
        when = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        raise CampaignError("Pick a valid date and time to send.")
    if when.tzinfo is None:
        when = when.replace(tzinfo=IST)
    return when.astimezone(timezone.utc)


async def create_campaign(db, cafe: Dict[str, Any], user, data: Dict[str, Any]) -> Dict[str, Any]:
    cafe_id = str(cafe["_id"])
    cfg = await campaign_settings(db)
    manual = data.get("channel") == "manual"
    if not cfg["enabled"]:
        raise CampaignError("WhatsApp campaigns are paused by HelloTable right now. Please try again later.")
    if not manual and not settings.whatsapp_configured:
        raise CampaignError("Automatic WhatsApp sending is not set up yet. Send from your own WhatsApp instead (free).")

    segment = data.get("segment") or "all"
    if segment not in SEGMENTS:
        raise CampaignError("Choose who should get this offer.")
    try:
        params = clean_params(segment, data.get("segment_params"))
    except ValueError as exc:
        raise CampaignError(str(exc))
    message = clean_message(data.get("message"))
    if len(message) < MESSAGE_MIN:
        raise CampaignError("Write the offer (at least a short sentence).")
    deal = await find_deal(db, cafe_id, data.get("deal_code"))
    recipients = await audience(db, cafe_id, segment, params)
    if not recipients:
        raise CampaignError("Nobody in this audience has said yes to offers yet. Guests opt in at checkout.")

    if manual:
        return await _create_manual(db, cafe, user, segment, params, message, deal, recipients, cfg)

    q = await quota(db, cafe_id)
    if q["limit"] and len(recipients) > q["remaining"]:
        raise await plan_limit_error(
            db, cafe_id, "campaign_messages_per_month",
            f"This audience is {len(recipients)} guests but your plan has {q['remaining']} campaign messages left this month.",
            need=q["used"] + len(recipients),
        )

    now = utcnow()
    send_at = parse_send_at(data.get("send_at"))
    note = None
    if send_at is None:
        send_at = now
        if not in_send_window(now, cfg):
            send_at = next_window_start(now, cfg)
            note = f"Offers only go out between {cfg['send_from_hour']}:00 and {cfg['send_until_hour']}:00, so this one is scheduled for the next morning."
    else:
        if send_at < now - timedelta(minutes=2):
            raise CampaignError("That time has already passed. Pick a time in the future.")
        if send_at > now + timedelta(days=30):
            raise CampaignError("Campaigns can be scheduled up to 30 days ahead.")
        if not in_send_window(send_at, cfg):
            raise CampaignError(f"Offers go out between {cfg['send_from_hour']}:00 and {cfg['send_until_hour']}:00 so guests aren't disturbed. Pick a time in that window.")

    name = " ".join(str(data.get("name") or "").split())[:80] or f"{describe(segment, params)} · {send_at.astimezone(IST):%d %b}"
    doc = {
        "cafe_id": cafe_id, "name": name, "segment": segment, "segment_params": params, "audience_label": describe(segment, params),
        "message": message, "deal_code": deal.get("code") if deal else None, "status": "scheduled", "scheduled_at": send_at,
        "audience_estimate": len(recipients), "created_by": getattr(user, "name", None) or getattr(user, "email", None),
        "created_at": now, "updated_at": now, "stats": {"sent": 0, "failed": 0, "skipped": 0, "delivered": 0, "read": 0},
    }
    res = await db.campaigns.insert_one(doc)
    doc["_id"] = res.inserted_id
    return {**serialize(doc), "note": note}


async def cancel_campaign(db, cafe_id: str, campaign_id: str) -> Dict[str, Any]:
    if not ObjectId.is_valid(campaign_id):
        raise CampaignError("Campaign not found.")
    doc = await db.campaigns.find_one_and_update(
        {"_id": ObjectId(campaign_id), "cafe_id": cafe_id, "status": "scheduled"},
        {"$set": {"status": "cancelled", "updated_at": utcnow()}}, return_document=ReturnDocument.AFTER,
    )
    if not doc:
        raise CampaignError("Only a campaign that hasn't started sending can be cancelled.")
    return serialize(doc)


def serialize(doc: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": str(doc["_id"]), "name": doc.get("name"), "segment": doc.get("segment"), "segment_params": doc.get("segment_params") or {},
        "audience_label": doc.get("audience_label"), "message": doc.get("message"), "deal_code": doc.get("deal_code"),
        "status": doc.get("status"), "channel": doc.get("channel") or "api",
        "scheduled_at": as_utc(doc.get("scheduled_at")), "started_at": as_utc(doc.get("started_at")),
        "finished_at": as_utc(doc.get("finished_at")), "audience_estimate": doc.get("audience_estimate", 0),
        "stats": doc.get("stats") or {}, "error": doc.get("error"), "created_by": doc.get("created_by"), "created_at": as_utc(doc.get("created_at")),
    }


# ----------------------------------------------------------------------------- from the owner's own WhatsApp (free)

async def _create_manual(db, cafe, user, segment, params, message, deal, recipients, cfg) -> Dict[str, Any]:
    """
    A campaign the owner sends from their own WhatsApp: each opted-in guest gets their own ready-made message
    and link (one tap opens WhatsApp with it filled in). Free, so it doesn't use the plan's messages; the
    weekly cap per guest still applies, and guests who reply STOP are marked by the owner and opted out.
    """
    cafe_id = str(cafe["_id"])
    now = utcnow()
    code = deal.get("code") if deal else None
    doc = {
        "cafe_id": cafe_id, "name": f"{describe(segment, params)} · {now.astimezone(IST):%d %b}", "segment": segment,
        "segment_params": params, "audience_label": describe(segment, params), "message": message, "deal_code": code,
        "status": "manual", "channel": "manual", "scheduled_at": now, "started_at": now, "audience_estimate": len(recipients),
        "created_by": getattr(user, "name", None) or getattr(user, "email", None), "created_at": now, "updated_at": now,
        "stats": {},
    }
    res = await db.campaigns.insert_one(doc)
    doc["_id"] = res.inserted_id
    already = await _sent_this_week(db, cafe_id, [r["phone"] for r in recipients])
    for guest in recipients:
        capped = already.get(guest["phone"], 0) >= cfg["weekly_cap"]
        try:
            await db.campaign_messages.insert_one({
                "campaign_id": doc["_id"], "cafe_id": cafe_id, "phone": guest["phone"], "name": guest["name"], "channel": "manual",
                "status": "skipped" if capped else "queued", "error": f"Already got {cfg['weekly_cap']} offers this week" if capped else None,
                "text": manual_text(guest["name"], cafe, message, code), "created_at": now,
            })
        except DuplicateKeyError:
            continue
    doc["stats"] = await refresh_stats(db, doc["_id"])
    return {**serialize(doc), "note": None}


async def mark_manual(db, cafe_id: str, campaign_id: str, message_id: str, action: str) -> Dict[str, Any]:
    """The owner sent one guest's message ("sent"), or the guest asked to stop ("stop": recorded as a 'no' to offers)."""
    if not (ObjectId.is_valid(campaign_id) and ObjectId.is_valid(message_id)):
        raise CampaignError("Not found.")
    camp = await db.campaigns.find_one({"_id": ObjectId(campaign_id), "cafe_id": cafe_id, "channel": "manual"})
    msg = await db.campaign_messages.find_one({"_id": ObjectId(message_id), "campaign_id": ObjectId(campaign_id)}) if camp else None
    if not msg:
        raise CampaignError("Not found.")
    now = utcnow()
    if action == "stop":
        await db.consents.insert_one({
            "cafe_id": cafe_id, "phone": msg["phone"], "marketing_consent": False, "wording_version": "owner-marked-stop",
            "source": "whatsapp_stop_manual", "timestamp": now,
        })
        await db.campaign_messages.update_one({"_id": msg["_id"]}, {"$set": {"status": "opted_out", "updated_at": now}})
    elif msg.get("status") in ("queued", "skipped", "failed"):
        await db.campaign_messages.update_one({"_id": msg["_id"]}, {"$set": {"status": "sent", "sent_at": now, "error": None}})
    stats = await refresh_stats(db, camp["_id"])
    if not stats["pending"] and camp.get("status") == "manual":
        await _finish(db, camp["_id"], "sent")
    return {"stats": stats}


async def finish_manual(db, cafe_id: str, campaign_id: str) -> Dict[str, Any]:
    """Done for now: guests not sent to are left out of this campaign."""
    if not ObjectId.is_valid(campaign_id):
        raise CampaignError("Not found.")
    camp = await db.campaigns.find_one({"_id": ObjectId(campaign_id), "cafe_id": cafe_id, "channel": "manual"})
    if not camp:
        raise CampaignError("Not found.")
    await db.campaign_messages.update_many({"campaign_id": camp["_id"], "status": "queued"},
                                           {"$set": {"status": "skipped", "error": "Not sent"}})
    await refresh_stats(db, camp["_id"])
    await _finish(db, camp["_id"], "sent")
    return serialize(await db.campaigns.find_one({"_id": camp["_id"]}))


# ----------------------------------------------------------------------------- sending

async def _sent_this_week(db, cafe_id: str, phones: List[str]) -> Dict[str, int]:
    rows = await db.campaign_messages.aggregate([
        {"$match": {"cafe_id": cafe_id, "phone": {"$in": phones}, "status": {"$in": list(DELIVERED_STATES)},
                    "sent_at": {"$gte": utcnow() - timedelta(days=7)}}},
        {"$group": {"_id": "$phone", "n": {"$sum": 1}}},
    ]).to_list(length=None)
    return {r["_id"]: int(r["n"]) for r in rows}


async def refresh_stats(db, campaign_id) -> Dict[str, int]:
    rows = await db.campaign_messages.aggregate([
        {"$match": {"campaign_id": campaign_id}}, {"$group": {"_id": "$status", "n": {"$sum": 1}}},
    ]).to_list(length=None)
    counts = {r["_id"]: int(r["n"]) for r in rows}
    stats = {
        # "sent" counts everything that left, however far it got since.
        "sent": counts.get("sent", 0) + counts.get("delivered", 0) + counts.get("read", 0),
        "delivered": counts.get("delivered", 0) + counts.get("read", 0),
        "read": counts.get("read", 0),
        "failed": counts.get("failed", 0),
        "skipped": counts.get("skipped", 0),
        "pending": counts.get("queued", 0),  # manual campaigns: still to send from the owner's WhatsApp
        "opted_out": counts.get("opted_out", 0),
    }
    await db.campaigns.update_one({"_id": campaign_id}, {"$set": {"stats": stats}})
    return stats


async def _finish(db, campaign_id, status: str, error: Optional[str] = None) -> None:
    await db.campaigns.update_one(
        {"_id": campaign_id}, {"$set": {"status": status, "error": error, "finished_at": utcnow(), "updated_at": utcnow()}}
    )


async def run_campaign(db, camp: Dict[str, Any], cfg: Dict[str, Any]) -> Dict[str, int]:
    """Sends one claimed campaign to its audience as it is now. Each guest gets it at most once."""
    from app.modules.cafes.public import cafe_is_live

    cid = camp["_id"]
    cafe_id = camp["cafe_id"]
    cafe = await db.cafes.find_one({"_id": ObjectId(cafe_id)}) if ObjectId.is_valid(cafe_id) else None
    if not cafe or not cafe_is_live(cafe):
        await _finish(db, cid, "failed", "The restaurant is not live, so nothing was sent.")
        return {}
    if not await feature_enabled(db, cafe_id, "whatsapp_campaigns"):
        await _finish(db, cid, "failed", "Campaigns are no longer part of the restaurant's plan.")
        return {}

    recipients = await audience(db, cafe_id, camp["segment"], camp.get("segment_params"))
    already = await _sent_this_week(db, cafe_id, [r["phone"] for r in recipients])
    q = await quota(db, cafe_id)
    room = q["remaining"]  # None = no limit
    gate = asyncio.Semaphore(SEND_CONCURRENCY)

    async def one(guest: Dict[str, Any]) -> None:
        nonlocal room
        base = {"campaign_id": cid, "cafe_id": cafe_id, "phone": guest["phone"], "name": guest["name"]}
        try:  # the unique (campaign_id, phone) index makes a resumed send skip guests already handled
            await db.campaign_messages.insert_one({**base, "status": "queued", "created_at": utcnow()})
        except DuplicateKeyError:
            return
        skip = None
        if already.get(guest["phone"], 0) >= cfg["weekly_cap"]:
            skip = f"Already got {cfg['weekly_cap']} offers this week"
        elif room is not None and room <= 0:
            skip = "Monthly campaign messages used up"
        if skip:
            await db.campaign_messages.update_one({**base}, {"$set": {"status": "skipped", "error": skip}})
            return
        if room is not None:
            room -= 1
        async with gate:
            ok, detail = await send_template(
                f"91{guest['phone']}", template_values(guest["name"], cafe, camp["message"], camp.get("deal_code")),
                template=settings.WHATSAPP_MARKETING_TEMPLATE,
            )
        await db.campaign_messages.update_one({**base}, {"$set": {
            "status": "sent" if ok else "failed", "wa_message_id": detail if ok and detail else None,
            "error": None if ok else detail, "sent_at": utcnow(),
        }})

    await asyncio.gather(*(one(g) for g in recipients))
    stats = await refresh_stats(db, cid)
    if stats["sent"] == 0 and stats["failed"]:
        failure = await db.campaign_messages.find_one({"campaign_id": cid, "status": "failed"}, {"error": 1})
        await _finish(db, cid, "failed", (failure or {}).get("error") or "WhatsApp refused the messages.")
    else:
        await _finish(db, cid, "sent")
    return stats


async def dispatch_due(db, now: Optional[datetime] = None) -> int:
    """Sends every campaign whose time has come (and resumes ones a restart interrupted). Returns how many."""
    if not settings.whatsapp_configured:
        return 0
    cfg = await campaign_settings(db)
    now = now or utcnow()
    if not cfg["enabled"] or not in_send_window(now, cfg):
        return 0
    done = 0
    while True:
        camp = await db.campaigns.find_one_and_update(
            {"$or": [
                {"status": "scheduled", "scheduled_at": {"$lte": now}},
                {"status": "sending", "started_at": {"$lt": now - STALE_SENDING}},
            ]},
            {"$set": {"status": "sending", "started_at": now, "updated_at": now}},
            sort=[("scheduled_at", 1)], return_document=ReturnDocument.AFTER,
        )
        if not camp:
            return done
        try:
            await run_campaign(db, camp, cfg)
        except Exception as exc:  # one broken campaign must not stop the others
            logger.error(f"Campaign {camp['_id']} failed: {exc}")
            await _finish(db, camp["_id"], "failed", "Sending stopped because of an error. Please try again.")
        done += 1


async def run_campaign_dispatcher(db, interval: Optional[int] = None) -> None:
    while True:
        try:
            if settings.CAMPAIGN_DISPATCHER_ENABLED:
                await dispatch_due(db)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.error(f"Campaign dispatcher iteration failed: {exc}")
        await asyncio.sleep(interval or DISPATCH_INTERVAL_SECONDS)


# ----------------------------------------------------------------------------- webhook from Meta

def is_stop(text: str) -> bool:
    return re.sub(r"[^\w\s]", "", str(text or "")).strip().lower() in STOP_WORDS


async def opt_out(db, phone: str) -> int:
    """A STOP reply: the guest gets no more offers from any restaurant that messaged them or holds their consent."""
    phone = clean_phone(phone)
    if not phone:
        return 0
    cafe_ids = set(await db.consents.distinct("cafe_id", {"phone": phone}))
    cafe_ids |= set(await db.campaign_messages.distinct("cafe_id", {"phone": phone}))
    now = utcnow()
    for cafe_id in cafe_ids:
        await db.consents.insert_one({
            "cafe_id": cafe_id, "phone": phone, "marketing_consent": False, "wording_version": "whatsapp-stop",
            "source": "whatsapp_stop", "timestamp": now,
        })
    return len(cafe_ids)


async def handle_webhook(db, payload: Dict[str, Any]) -> Dict[str, int]:
    """Delivery and read receipts move a message forward (never back); STOP replies opt the guest out."""
    receipts = stops = 0
    touched = set()
    for entry in payload.get("entry") or []:
        for change in entry.get("changes") or []:
            value = change.get("value") or {}
            for st in value.get("statuses") or []:
                state = st.get("status")
                msg = await db.campaign_messages.find_one({"wa_message_id": st.get("id")}, {"status": 1, "campaign_id": 1})
                if not msg:
                    continue
                if state == "failed":
                    errors = st.get("errors") or [{}]
                    update = {"status": "failed", "error": str(errors[0].get("title") or errors[0].get("message") or "Not delivered")[:200]}
                elif STATUS_RANK.get(state, -1) > STATUS_RANK.get(msg.get("status"), -1):
                    update = {"status": state, f"{state}_at": utcnow()}
                else:
                    continue
                await db.campaign_messages.update_one({"_id": msg["_id"]}, {"$set": update})
                touched.add(msg["campaign_id"])
                receipts += 1
            for m in value.get("messages") or []:
                text = (m.get("text") or {}).get("body") or (m.get("button") or {}).get("text") or (m.get("button") or {}).get("payload") or ""
                if is_stop(text):
                    await opt_out(db, m.get("from"))
                    stops += 1
    for cid in touched:
        await refresh_stats(db, cid)
    return {"receipts": receipts, "stops": stops}


# ----------------------------------------------------------------------------- results

async def results(db, camp: Dict[str, Any], cost_paise: int) -> Dict[str, Any]:
    """What the campaign achieved: messages, orders with its code, and orders from recipients in the week after."""
    cafe_id = camp["cafe_id"]
    started = as_utc(camp.get("started_at"))
    out: Dict[str, Any] = {"cost_paise": (camp.get("stats") or {}).get("sent", 0) * cost_paise}
    if not started:
        return {**out, "code_orders": 0, "code_revenue_paise": 0, "orders": 0, "revenue_paise": 0, "guests_ordered": 0}

    code_orders = []
    if camp.get("deal_code"):
        code_orders = await db.orders.find(
            {"cafe_id": cafe_id, "applied_deal_code": camp["deal_code"], "created_at": {"$gte": started}, "order_status": {"$nin": list(DEAD)}},
            {"total_paise": 1},
        ).to_list(length=5000)
    phones = await db.campaign_messages.distinct("phone", {"campaign_id": camp["_id"], "status": {"$in": list(DELIVERED_STATES)}})
    recipient_orders = await db.orders.find(
        {"cafe_id": cafe_id, "customer_phone": {"$in": phones}, "order_status": {"$nin": list(DEAD)},
         "created_at": {"$gte": started, "$lt": started + timedelta(days=ATTRIBUTION_DAYS)}},
        {"total_paise": 1, "customer_phone": 1},
    ).to_list(length=5000) if phones else []
    return {
        **out,
        "code_orders": len(code_orders),
        "code_revenue_paise": sum(int(o.get("total_paise") or 0) for o in code_orders),
        "orders": len(recipient_orders),
        "revenue_paise": sum(int(o.get("total_paise") or 0) for o in recipient_orders),
        "guests_ordered": len({o["customer_phone"] for o in recipient_orders}),
        "attribution_days": ATTRIBUTION_DAYS,
    }
