import asyncio
from datetime import date
from typing import Any, Dict, Optional

from pymongo.errors import DuplicateKeyError

from app.modules.platform.entitlements import feature_enabled
from app.config import settings
from app.logging import logger
from app.modules.briefs.service import brief_day_for, build_brief, template_params
from app.modules.briefs.whatsapp import send_template
from app.modules.cafes.models import DailyBriefSettings
from app.modules.cafes.public import cafe_is_live
from app.timeutil import IST, utcnow

CHECK_INTERVAL_SECONDS = 300


def brief_settings(cafe: Dict[str, Any]) -> DailyBriefSettings:
    try:
        return DailyBriefSettings(**(cafe.get("daily_brief") or {}))
    except Exception:
        return DailyBriefSettings()


async def deliver(db, cafe: Dict[str, Any], day: date, to: str, trigger: str, claim: bool) -> Dict[str, Any]:
    """
    Builds and sends one day's summary. With `claim`, the (cafe, day) record is inserted first so that two
    workers, or a restart, never send the same day twice; a manual send just records the latest attempt.
    """
    cafe_id = str(cafe["_id"])
    now = utcnow()
    record = {"cafe_id": cafe_id, "date": day.isoformat(), "to": to, "trigger": trigger, "status": "sending", "created_at": now}
    if claim:
        # The unique (cafe_id, date) index makes this safe across workers; the upsert keeps it safe without it.
        try:
            res = await db.brief_deliveries.update_one(
                {"cafe_id": cafe_id, "date": record["date"]},
                {"$setOnInsert": {k: v for k, v in record.items() if k not in ("cafe_id", "date")}},
                upsert=True,
            )
        except DuplicateKeyError:
            return {"status": "skipped"}
        if res.upserted_id is None:
            return {"status": "skipped"}
    else:
        await db.brief_deliveries.update_one(
            {"cafe_id": cafe_id, "date": record["date"]}, {"$set": {k: v for k, v in record.items() if k not in ("cafe_id", "date")}}, upsert=True
        )
    brief = await build_brief(db, cafe, day)
    ok, detail = await send_template(to, template_params(brief))
    result = {"status": "sent" if ok else "failed", "message_id": detail if ok else None, "error": None if ok else detail, "finished_at": utcnow()}
    await db.brief_deliveries.update_one({"cafe_id": cafe_id, "date": record["date"]}, {"$set": result})
    return {**record, **result}


async def send_due_briefs(db, now=None) -> int:
    """Sends each opted-in restaurant's summary once its chosen hour has passed. Returns how many were sent."""
    if not settings.whatsapp_configured:
        return 0
    now = now or utcnow()
    hour = now.astimezone(IST).hour
    sent = 0
    cafes = await db.cafes.find({"daily_brief.enabled": True, "daily_brief.whatsapp_number": {"$nin": [None, ""]}}).to_list(length=5_000)
    for cafe in cafes:
        if not await feature_enabled(db, str(cafe["_id"]), "whatsapp_daily_report"):
            continue  # the plan no longer includes it
        cfg = brief_settings(cafe)
        if not cafe_is_live(cafe) or not cfg.whatsapp_number or hour < cfg.send_hour:
            continue
        try:
            outcome = await deliver(db, cafe, brief_day_for(cfg.send_hour, now), cfg.whatsapp_number, "scheduled", claim=True)
            sent += outcome.get("status") == "sent"
        except Exception as exc:
            logger.error(f"Daily summary for cafe {cafe.get('_id')} failed: {exc}")
    return sent


async def run_brief_scheduler(db, interval: Optional[int] = None) -> None:
    while True:
        try:
            if settings.DAILY_BRIEF_SCHEDULER_ENABLED:
                await send_due_briefs(db)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.error(f"Daily summary scheduler iteration failed: {exc}")
        await asyncio.sleep(interval or CHECK_INTERVAL_SECONDS)
