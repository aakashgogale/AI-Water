from datetime import timedelta
from typing import Any, Dict, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from app.config import settings
from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_admin
from app.modules.auth_tenancy.models import StaffUserResponse
from app.modules.health.errors import SOURCES, public_error, record_error
from app.modules.health.monitor import (
    ai_cost_paise,
    ai_totals,
    last_run,
    live_connections,
    month_start_utc,
    notify,
    run_checks,
    task_states,
    today_start_utc,
)
from app.modules.platform.service import audit, get_platform_settings, invalidate_settings_cache, update_platform_settings
from app.ratelimit import public_write_rate_limit
from app.modules.uploads.router import storage_status
from app.timeutil import utcnow

router = APIRouter(prefix="/v1", tags=["Platform health"])

HEALTH_SETTING_KEYS = (
    "alert_webhook_url", "stuck_order_minutes", "payment_verify_minutes", "ai_daily_call_limit",
    "ai_monthly_budget_inr", "ai_price_input_per_m_inr", "ai_price_output_per_m_inr",
)


class ClientError(BaseModel):
    source: str = Field(pattern="^(diner|panel|admin)$")
    message: str = Field(min_length=1, max_length=500)
    kind: Optional[str] = Field(default="Error", max_length=80)
    stack: Optional[str] = Field(default=None, max_length=4000)
    url: Optional[str] = Field(default=None, max_length=300)


class HealthSettings(BaseModel):
    alert_webhook_url: Optional[str] = Field(default=None, max_length=500)
    stuck_order_minutes: Optional[int] = Field(default=None, ge=3, le=240)
    payment_verify_minutes: Optional[int] = Field(default=None, ge=2, le=240)
    ai_daily_call_limit: Optional[int] = Field(default=None, ge=0, le=10_000_000)
    ai_monthly_budget_inr: Optional[float] = Field(default=None, ge=0, le=10_000_000)
    ai_price_input_per_m_inr: Optional[float] = Field(default=None, ge=0, le=100_000)
    ai_price_output_per_m_inr: Optional[float] = Field(default=None, ge=0, le=100_000)


def _uptime(checks: int, minutes: float) -> Optional[float]:
    """Share of the minutes in the window that have a successful check (no check = the server was down)."""
    if minutes <= 0:
        return None
    return round(min(100.0, checks * 100.0 / minutes), 2)


async def uptime_windows(db) -> Dict[str, Any]:
    now = utcnow()
    first = await db.health_checks.find_one({}, sort=[("at", 1)])
    out: Dict[str, Any] = {"since": first["at"] if first else None}
    for label, delta in (("24h", timedelta(hours=24)), ("7d", timedelta(days=7)), ("30d", timedelta(days=30))):
        start = now - delta
        if first:
            first_at = first["at"] if first["at"].tzinfo else first["at"].replace(tzinfo=now.tzinfo)
            start = max(start, first_at)
        minutes = (now - start).total_seconds() / 60
        ok = await db.health_checks.count_documents({"at": {"$gte": start}, "db_ok": True})
        out[label] = _uptime(ok, minutes) if first else None
    recent = await db.health_checks.find({}).sort("at", -1).to_list(length=60)
    out["db_ms_avg"] = int(sum(c.get("db_ms") or 0 for c in recent) / len(recent)) if recent else None
    # One bar per hour for the last 24 hours: share of minutes with a good check.
    bars = []
    for h in range(23, -1, -1):
        end = now - timedelta(hours=h)
        start = end - timedelta(hours=1)
        n = await db.health_checks.count_documents({"at": {"$gte": start, "$lt": end}, "db_ok": True})
        bars.append({"hour_end": end, "pct": min(100, round(n * 100 / 60))})
    out["hours"] = bars
    return out


async def ai_by_restaurant(db, since, platform) -> list:
    rows = await db.ai_calls.aggregate([
        {"$match": {"created_at": {"$gte": since}}},
        {"$group": {
            "_id": "$cafe_id", "calls": {"$sum": 1}, "failed": {"$sum": {"$cond": ["$ok", 0, 1]}},
            "quota": {"$sum": {"$cond": ["$quota", 1, 0]}}, "prompt": {"$sum": "$prompt_tokens"}, "completion": {"$sum": "$completion_tokens"},
            "estimated": {"$sum": {"$cond": ["$estimated", 1, 0]}}, "features": {"$addToSet": "$feature"},
        }},
        {"$sort": {"calls": -1}},
    ]).to_list(length=500)
    from app.modules.health.monitor import _cafe_names

    names = await _cafe_names(db, [r["_id"] for r in rows if r["_id"]])
    return [{
        "cafe_id": r["_id"], "name": names.get(r["_id"]) if r["_id"] else "Platform (no restaurant)",
        "calls": r["calls"], "failed": r["failed"], "quota_errors": r["quota"], "prompt_tokens": r["prompt"],
        "completion_tokens": r["completion"], "cost_paise": ai_cost_paise(r["prompt"], r["completion"], platform),
        "estimated_share": round(r["estimated"] * 100 / r["calls"]) if r["calls"] else 0, "features": sorted(f for f in r["features"] if f),
    } for r in rows]


@router.get("/admin/health")
async def health_dashboard(user: StaffUserResponse = Depends(require_admin("health.view")), db=Depends(get_database)):
    from app.modules.ai_waiter.llm_client import model_cooldowns
    from app.modules.billing.razorpay import get_provider

    platform = await get_platform_settings(db)
    now = utcnow()
    today = await ai_totals(db, today_start_utc())
    month = await ai_totals(db, month_start_utc())
    models = await db.ai_calls.aggregate([
        {"$match": {"created_at": {"$gte": now - timedelta(hours=24)}}},
        {"$group": {"_id": "$model", "calls": {"$sum": 1}, "failed": {"$sum": {"$cond": ["$ok", 0, 1]}},
                    "quota": {"$sum": {"$cond": ["$quota", 1, 0]}}, "latency": {"$avg": "$latency_ms"}, "last": {"$max": "$created_at"}}},
    ]).to_list(length=50)
    last_errors = {}
    for m in models:
        err = await db.ai_calls.find_one({"model": m["_id"], "ok": False}, sort=[("created_at", -1)])
        last_errors[m["_id"]] = err
    cooldowns = model_cooldowns()
    configured = [p[2] for p in settings.ai_providers()]
    ai_models = []
    for name in dict.fromkeys(configured + [m["_id"] for m in models]):
        m = next((x for x in models if x["_id"] == name), {})
        err = last_errors.get(name)
        ai_models.append({
            "model": name, "configured": name in configured, "calls_24h": m.get("calls", 0), "failed_24h": m.get("failed", 0),
            "quota_24h": m.get("quota", 0), "avg_latency_ms": int(m.get("latency") or 0), "last_call": m.get("last"),
            "cooling_down_s": cooldowns.get(name), "last_error": err.get("error") if err else None, "last_error_at": err.get("created_at") if err else None,
        })

    connections = live_connections()
    presence = await db.realtime_presence.find({}).to_list(length=1000)
    from app.modules.health.monitor import _cafe_names

    names = await _cafe_names(db, [p["_id"] for p in presence])
    realtime = [{
        "cafe_id": p["_id"], "name": names.get(p["_id"], "Restaurant"),
        "staff": connections.get(p["_id"], {}).get("staff", 0), "diners": connections.get(p["_id"], {}).get("diners", 0),
        "last_staff_seen": p.get("last_staff_seen"),
    } for p in presence]
    realtime.sort(key=lambda r: (-r["staff"], r["name"]))

    alerts = await db.platform_alerts.find({"status": "open"}).to_list(length=200)
    alerts.sort(key=lambda a: ({"critical": 0, "warning": 1}.get(a.get("severity"), 2), a.get("first_seen")))
    errors_open = await db.system_errors.count_documents({"resolved": False})
    errors_24h = await db.error_events.count_documents({"created_at": {"$gte": now - timedelta(hours=24)}})
    provider = get_provider()
    return {
        "checked_at": last_run().get("at"),
        "monitor": last_run(),
        "components": {
            "database": {"ok": True},
            "ai": {"configured": bool(configured), "enabled": bool(platform.get("ai_waiter_enabled"))},
            "payments": {"configured": provider is not None},
            "sentry": {"configured": bool(settings.SENTRY_DSN)},
            "alert_webhook": {"configured": bool((platform.get("alert_webhook_url") or "").strip())},
            # Logos, dish photos and documents: R2 buckets and why one fails (from startup and every upload).
            "storage": storage_status(),
        },
        "tasks": task_states(),
        "uptime": await uptime_windows(db),
        "alerts": [public_alert(a) for a in alerts],
        "ai": {
            "today": {**today, "cost_paise": ai_cost_paise(today["prompt_tokens"], today["completion_tokens"], platform)},
            "month": {**month, "cost_paise": ai_cost_paise(month["prompt_tokens"], month["completion_tokens"], platform)},
            "models": ai_models,
            "daily_call_limit": int(platform.get("ai_daily_call_limit") or 0),
            "monthly_budget_inr": float(platform.get("ai_monthly_budget_inr") or 0),
            "by_restaurant": await ai_by_restaurant(db, month_start_utc(), platform),
        },
        "realtime": {"restaurants": realtime, "staff_online": sum(r["staff"] for r in realtime), "diners_online": sum(r["diners"] for r in realtime)},
        "errors": {"open": errors_open, "last_24h": errors_24h},
        "settings": {k: platform.get(k) for k in HEALTH_SETTING_KEYS},
        "public_health_url": "/ready",
    }


def public_alert(a: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "key": a["_id"], "severity": a.get("severity"), "title": a.get("title"), "detail": a.get("detail"), "link": a.get("link"),
        "area": a.get("area"), "status": a.get("status"), "first_seen": a.get("first_seen"), "last_seen": a.get("last_seen"),
        "resolved_at": a.get("resolved_at"), "acknowledged_at": a.get("acknowledged_at"), "acknowledged_by": a.get("acknowledged_by"),
        "notify_error": a.get("notify_error"),
    }


@router.get("/admin/health/summary")
async def health_summary(user: StaffUserResponse = Depends(require_admin("health.view")), db=Depends(get_database)):
    """For the admin top bar: open alerts by severity (unacknowledged ones count)."""
    rows = await db.platform_alerts.find({"status": "open"}, {"severity": 1, "acknowledged_at": 1}).to_list(length=200)
    unacked = [r for r in rows if not r.get("acknowledged_at")]
    return {
        "open": len(rows),
        "critical": sum(1 for r in unacked if r.get("severity") == "critical"),
        "warning": sum(1 for r in unacked if r.get("severity") == "warning"),
        "unacknowledged": len(unacked),
    }


@router.get("/admin/health/alerts")
async def alert_history(
    days: int = Query(default=7, ge=1, le=90),
    user: StaffUserResponse = Depends(require_admin("health.view")),
    db=Depends(get_database),
):
    rows = await db.alert_events.find({"created_at": {"$gte": utcnow() - timedelta(days=days)}}).sort("created_at", -1).to_list(length=300)
    return [{"key": r["key"], "event": r["event"], "severity": r.get("severity"), "title": r.get("title"), "at": r["created_at"]} for r in rows]


@router.post("/admin/health/alerts/{key}/acknowledge")
async def acknowledge_alert(key: str, user: StaffUserResponse = Depends(require_admin("health.manage")), db=Depends(get_database)):
    res = await db.platform_alerts.update_one({"_id": key, "status": "open"}, {"$set": {"acknowledged_at": utcnow(), "acknowledged_by": user.email}})
    if not res.matched_count:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No open alert with that name")
    await audit(db, user, "health.alert_ack", "alert", key)
    return public_alert(await db.platform_alerts.find_one({"_id": key}))


@router.post("/admin/health/check-now")
async def check_now(user: StaffUserResponse = Depends(require_admin("health.manage")), db=Depends(get_database)):
    return await run_checks(db)


@router.post("/admin/health/test-alert")
async def test_alert(user: StaffUserResponse = Depends(require_admin("health.manage")), db=Depends(get_database)):
    platform = await get_platform_settings(db)
    if not (platform.get("alert_webhook_url") or "").strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Set an alert webhook URL first.")
    error = await notify(platform, {"severity": "info", "title": "Test alert", "detail": f"Sent by {user.email} from the health page. Alerts will arrive here."})
    if error:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, error)
    return {"sent": True}


@router.put("/admin/health/settings")
async def save_health_settings(data: HealthSettings, user: StaffUserResponse = Depends(require_admin("health.manage")), db=Depends(get_database)):
    changes = data.model_dump(exclude_unset=True)
    url = changes.get("alert_webhook_url")
    if url is not None:
        url = url.strip()
        if url and not url.startswith("https://"):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "The alert webhook must be an https:// URL.")
        changes["alert_webhook_url"] = url
    await update_platform_settings(db, changes, user.id)
    invalidate_settings_cache()
    await audit(db, user, "health.settings", "settings", "global", {k: ("set" if k == "alert_webhook_url" and v else v) for k, v in changes.items()})
    platform = await get_platform_settings(db)
    return {k: platform.get(k) for k in HEALTH_SETTING_KEYS}


@router.get("/admin/health/errors")
async def list_errors(
    show: str = Query(default="open", pattern="^(open|all)$"),
    source: Optional[str] = Query(default=None, max_length=10),
    user: StaffUserResponse = Depends(require_admin("health.view")),
    db=Depends(get_database),
):
    query: Dict[str, Any] = {} if show == "all" else {"resolved": False}
    if source in SOURCES:
        query["source"] = source
    rows = await db.system_errors.find(query).sort("last_seen", -1).to_list(length=200)
    return [public_error(r) for r in rows]


@router.post("/admin/health/errors/{error_id}/resolve")
async def resolve_error(error_id: str, user: StaffUserResponse = Depends(require_admin("health.manage")), db=Depends(get_database)):
    res = await db.system_errors.update_one({"_id": error_id}, {"$set": {"resolved": True, "resolved_by": user.email, "resolved_at": utcnow()}})
    if not res.matched_count:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Error not found")
    return {"resolved": True}


@router.get("/admin/health/ai-usage")
async def ai_usage(
    days: int = Query(default=30, ge=1, le=120),
    cafe_id: Optional[str] = None,
    user: StaffUserResponse = Depends(require_admin("health.view")),
    db=Depends(get_database),
):
    """Calls, tokens and cost per day (optionally for one restaurant)."""
    platform = await get_platform_settings(db)
    match: Dict[str, Any] = {"created_at": {"$gte": utcnow() - timedelta(days=days)}}
    if cafe_id:
        match["cafe_id"] = cafe_id
    rows = await db.ai_calls.aggregate([
        {"$match": match},
        {"$group": {"_id": {"$dateToString": {"format": "%Y-%m-%d", "date": "$created_at", "timezone": "Asia/Kolkata"}},
                    "calls": {"$sum": 1}, "failed": {"$sum": {"$cond": ["$ok", 0, 1]}}, "quota": {"$sum": {"$cond": ["$quota", 1, 0]}},
                    "prompt": {"$sum": "$prompt_tokens"}, "completion": {"$sum": "$completion_tokens"}}},
        {"$sort": {"_id": 1}},
    ]).to_list(length=200)
    return [{"day": r["_id"], "calls": r["calls"], "failed": r["failed"], "quota_errors": r["quota"],
             "tokens": r["prompt"] + r["completion"], "cost_paise": ai_cost_paise(r["prompt"], r["completion"], platform)} for r in rows]


# --------------------------------------------------------------------------- crashes reported by browsers

@router.post("/public/client-errors", status_code=204, dependencies=[Depends(public_write_rate_limit)])
async def report_client_error(data: ClientError, request: Request, db=Depends(get_database)):
    path = (data.url or "").split("?")[0][:200] or None
    await record_error(db, source=data.source, kind=(data.kind or "Error")[:80], message=data.message, where=path,
                       stack=data.stack, user_agent=request.headers.get("user-agent"))
