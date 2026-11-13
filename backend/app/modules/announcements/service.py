"""
Announcements: a platform admin writes a notice once and it reaches every chosen restaurant.

Audience   all live restaurants, narrowed by plan, city, billing status or money model, or a hand-picked list.
           It is worked out when the announcement goes out, so a restaurant approved yesterday is included.
Channels   panel (inbox, optionally a banner on every page until dismissed), email to the owner, WhatsApp
           (an approved template, since WhatsApp only lets a business start a chat with one).
Delivery   one row per restaurant in `announcement_deliveries`: whether the panel notice was read, and the
           email / WhatsApp result, so an admin sees exactly who got it and can retry the failures.
"""
import asyncio
import re
from datetime import timedelta
from typing import Any, Dict, List, Optional
from bson import ObjectId
from pymongo.errors import DuplicateKeyError
from app.config import settings
from app.logging import logger
from app.modules.announcements.email import announcement_html, send_email
from app.modules.briefs.whatsapp import send_template
from app.modules.platform.service import get_platform_settings
from app.timeutil import as_utc, utcnow

KINDS = {"feature": "New feature", "downtime": "Planned downtime", "policy": "Policy change", "billing": "Billing", "general": "Update"}
SEND_INTERVAL_SECONDS = 60
_sending: set = set()


def oid(value: str):
    return ObjectId(value) if ObjectId.is_valid(str(value)) else value


def whatsapp_number(raw: Optional[str]) -> Optional[str]:
    """Indian numbers in the form WhatsApp wants (country code, digits only)."""
    digits = re.sub(r"\D", "", raw or "")
    if len(digits) == 10:
        return f"91{digits}"
    if len(digits) == 12 and digits.startswith("91"):
        return digits
    if len(digits) == 11 and digits.startswith("0"):
        return f"91{digits[1:]}"
    return digits if 11 <= len(digits) <= 15 else None


def contacts(cafe: Dict[str, Any]) -> Dict[str, Optional[str]]:
    email = ((cafe.get("billing") or {}).get("details") or {}).get("email") or cafe.get("owner_email") or cafe.get("email")
    phone = (cafe.get("daily_brief") or {}).get("whatsapp_number") or cafe.get("phone")
    return {"email": (email or "").strip() or None, "whatsapp": whatsapp_number(phone)}


async def resolve_audience(db, audience: Dict[str, Any]) -> List[Dict[str, Any]]:
    """The live restaurants this audience means right now."""
    query: Dict[str, Any] = {"platform_status": "approved"}
    ids = [oid(i) for i in audience.get("cafe_ids") or []]
    if ids:
        query["_id"] = {"$in": ids}
    else:
        if audience.get("plans"):
            query["plan"] = {"$in": audience["plans"]}
        if audience.get("cities"):
            query["city"] = {"$in": audience["cities"]}
        if audience.get("billing_statuses"):
            statuses = audience["billing_statuses"]
            query["$or"] = [{"billing.status": {"$in": statuses}}] + ([{"billing.status": {"$exists": False}}] if "free" in statuses else [])
    cafes = await db.cafes.find(query, {"name": 1, "plan": 1, "city": 1, "owner_email": 1, "email": 1, "phone": 1, "billing": 1,
                                        "daily_brief": 1, "money_model": 1}).to_list(length=5000)
    model = audience.get("money_model")
    if model and not ids:
        from app.modules.money.service import effective_model

        platform = await get_platform_settings(db)
        cafes = [c for c in cafes if effective_model(c, platform) == model]
    return cafes


def audience_label(audience: Dict[str, Any]) -> str:
    if audience.get("cafe_ids"):
        return f"{len(audience['cafe_ids'])} chosen restaurant{'s' if len(audience['cafe_ids']) != 1 else ''}"
    parts = []
    if audience.get("plans"):
        parts.append("plan " + ", ".join(audience["plans"]))
    if audience.get("cities"):
        parts.append("in " + ", ".join(audience["cities"]))
    if audience.get("billing_statuses"):
        parts.append("billing " + ", ".join(s.replace("_", " ") for s in audience["billing_statuses"]))
    if audience.get("money_model"):
        parts.append(f"{audience['money_model']} model")
    return "All live restaurants" + (f" ({'; '.join(parts)})" if parts else "")


def plain_summary(body: str, limit: int = 900) -> str:
    text = re.sub(r"\s+", " ", body or "").strip()
    return text if len(text) <= limit else text[: limit - 1] + "…"


async def publish(db, ann_id: Any, by: str = "system") -> Optional[Dict[str, Any]]:
    """
    Sends the announcement: it appears in the chosen panels at once; email and WhatsApp go out in the background.
    Only a draft or a scheduled announcement can be published, and only once.
    """
    ann = await db.announcements.find_one_and_update(
        {"_id": oid(ann_id), "status": {"$in": ["draft", "scheduled"]}},
        {"$set": {"status": "sent", "sent_at": utcnow(), "sent_by": by}},
        return_document=True,
    )
    if not ann:
        return None
    cafes = await resolve_audience(db, ann.get("audience") or {})
    now = utcnow()
    rows = []
    for c in cafes:
        who = contacts(c)
        rows.append({
            "announcement_id": str(ann["_id"]), "cafe_id": str(c["_id"]), "cafe_name": c.get("name"), "created_at": now,
            "read_at": None, "read_by": None, "dismissed_at": None,
            "email": {"to": who["email"], "status": "pending" if ann["channels"].get("email") and who["email"] else ("no_address" if ann["channels"].get("email") else None)},
            "whatsapp": {"to": who["whatsapp"], "status": "pending" if ann["channels"].get("whatsapp") and who["whatsapp"] else ("no_number" if ann["channels"].get("whatsapp") else None)},
        })
    if rows:
        try:
            await db.announcement_deliveries.insert_many(rows, ordered=False)
        except Exception as exc:  # a retry of the same send: the unique index keeps one row per restaurant
            logger.info(f"Announcement deliveries partly existed: {exc}")
    await db.announcements.update_one({"_id": ann["_id"]}, {"$set": {"stats.recipients": len(rows)}})
    if ann["channels"].get("panel", True):
        from app.modules.realtime.event_bus import EventBus

        bus = EventBus(db)
        for row in rows:
            await bus.publish(cafe_id=row["cafe_id"], event_type="announcement.published",
                              data={"announcement_id": str(ann["_id"]), "title": ann["title"], "severity": ann.get("severity"), "banner": ann.get("banner")})
    if ann["channels"].get("email") or ann["channels"].get("whatsapp"):
        task = asyncio.create_task(deliver_external(db, str(ann["_id"])))
        _sending.add(task)
        task.add_done_callback(_sending.discard)
    return await db.announcements.find_one({"_id": ann["_id"]})


async def deliver_external(db, ann_id: str, only_failed: bool = False) -> Dict[str, int]:
    """Emails and WhatsApp messages for each pending (or failed, on a retry) restaurant, a few at a time."""
    ann = await db.announcements.find_one({"_id": oid(ann_id)})
    if not ann:
        return {}
    platform = await get_platform_settings(db)
    product = platform.get("platform_name") or "HelloTable"
    kind = KINDS.get(ann.get("kind"), "Update")
    subject = f"[{product}] {ann['title']}"
    text = f"{ann['title']}\n\n{ann['body']}\n\n— {product}"
    page = f"{settings.PUBLIC_APP_URL.rstrip('/')}/restaurant/updates" if getattr(settings, "PUBLIC_APP_URL", None) else None
    html_body = announcement_html(product, ann["title"], ann["body"], kind, page)
    wanted = ["failed"] if only_failed else ["pending"]
    gate = asyncio.Semaphore(4)

    async def one(row):
        async with gate:
            if ann["channels"].get("email") and (row.get("email") or {}).get("status") in wanted:
                ok, info = await send_email(row["email"]["to"], subject, text, html_body)
                await db.announcement_deliveries.update_one({"_id": row["_id"]}, {"$set": {
                    "email.status": "sent" if ok else "failed", "email.detail": info, "email.at": utcnow()}})
            if ann["channels"].get("whatsapp") and (row.get("whatsapp") or {}).get("status") in wanted:
                ok, info = await send_template(row["whatsapp"]["to"], [ann["title"][:60], plain_summary(ann["body"])],
                                               template=settings.WHATSAPP_ANNOUNCE_TEMPLATE)
                await db.announcement_deliveries.update_one({"_id": row["_id"]}, {"$set": {
                    "whatsapp.status": "sent" if ok else "failed", "whatsapp.detail": info, "whatsapp.at": utcnow()}})

    rows = await db.announcement_deliveries.find({"announcement_id": ann_id}).to_list(length=5000)
    await asyncio.gather(*(one(r) for r in rows))
    return await refresh_stats(db, ann_id)


async def refresh_stats(db, ann_id: str) -> Dict[str, int]:
    rows = await db.announcement_deliveries.find({"announcement_id": ann_id}, {"email.status": 1, "whatsapp.status": 1, "read_at": 1}).to_list(length=5000)
    stats = {"recipients": len(rows), "read": sum(1 for r in rows if r.get("read_at"))}
    for ch in ("email", "whatsapp"):
        for st in ("sent", "failed", "pending"):
            stats[f"{ch}_{st}"] = sum(1 for r in rows if (r.get(ch) or {}).get("status") == st)
        stats[f"{ch}_missing"] = sum(1 for r in rows if (r.get(ch) or {}).get("status") in ("no_address", "no_number"))
    await db.announcements.update_one({"_id": oid(ann_id)}, {"$set": {"stats": stats}})
    return stats


async def publish_due(db) -> int:
    """Publishes the scheduled announcements whose time has come."""
    due = await db.announcements.find({"status": "scheduled", "starts_at": {"$lte": utcnow()}}, {"_id": 1}).to_list(length=50)
    sent = 0
    for a in due:
        if await publish(db, a["_id"], by="schedule"):
            sent += 1
    return sent


async def run_scheduler(db) -> None:
    while True:
        try:
            await publish_due(db)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.error(f"Announcement scheduler failed: {exc}")
        await asyncio.sleep(SEND_INTERVAL_SECONDS)


def visible_filter(now) -> Dict[str, Any]:
    return {"status": "sent", "channels.panel": True, "$or": [{"ends_at": None}, {"ends_at": {"$gt": now}}]}


def public_announcement(a: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": str(a["_id"]), "title": a.get("title"), "body": a.get("body"), "kind": a.get("kind"), "kind_label": KINDS.get(a.get("kind"), "Update"),
        "severity": a.get("severity"), "banner": bool(a.get("banner")), "status": a.get("status"), "channels": a.get("channels"),
        "audience": a.get("audience"), "audience_label": audience_label(a.get("audience") or {}), "starts_at": a.get("starts_at"),
        "ends_at": a.get("ends_at"), "sent_at": a.get("sent_at"), "created_at": a.get("created_at"), "created_by": a.get("created_by"),
        "stats": a.get("stats") or {}, "withdrawn_at": a.get("withdrawn_at"),
    }
