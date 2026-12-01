"""
The health monitor runs every minute inside the backend:

  * records an uptime check (database answers, how fast),
  * notes which restaurant panels are connected live,
  * evaluates the alert rules below and opens / resolves alerts in `platform_alerts`,
  * sends each newly opened alert to the alert webhook (Slack, Discord or any URL), when one is set.

Rules look at real data: AI calls and quota errors, orders waiting too long, payments nobody checked, failed
subscription charges and payout transfers, failed Razorpay webhooks, server errors, background tasks that
stopped, and restaurant panels that went offline while orders were open.
"""
import asyncio
import time
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional
import httpx
from app.config import settings
from app.logging import logger
from app.modules.platform.service import get_platform_settings
from app.timeutil import IST, utcnow

CHECK_INTERVAL_SECONDS = 60
SEVERITY_ORDER = {"critical": 0, "warning": 1, "info": 2}

_tasks: Dict[str, asyncio.Task] = {}
_last_run: Dict[str, Any] = {"at": None, "ms": None, "error": None}


def register_task(name: str, task: asyncio.Task) -> None:
    """Background loops started at startup; the monitor alerts when one of them stops."""
    _tasks[name] = task


def task_states() -> List[Dict[str, Any]]:
    out = []
    for name, task in _tasks.items():
        state = "running"
        detail = None
        if task.done():
            state = "stopped"
            if not task.cancelled() and task.exception():
                detail = f"{type(task.exception()).__name__}: {task.exception()}"
        out.append({"name": name, "state": state, "detail": detail})
    return out


def live_connections() -> Dict[str, Dict[str, int]]:
    """Open WebSocket connections in this server process, per restaurant: staff panels and diners."""
    from app.modules.realtime import router as realtime_router

    hub = realtime_router._hub_instance
    per: Dict[str, Dict[str, int]] = {}
    if hub is None:
        return per
    for conn in list(hub.connections):
        row = per.setdefault(conn.cafe_id, {"staff": 0, "diners": 0})
        if conn.role == "customer":
            row["diners"] += 1
        elif conn.role in ("owner", "staff"):
            row["staff"] += 1  # a support "view as" connection is not the restaurant's staff
    return per


def today_start_utc() -> datetime:
    return utcnow().astimezone(IST).replace(hour=0, minute=0, second=0, microsecond=0)


def month_start_utc() -> datetime:
    return today_start_utc().replace(day=1)


def ai_cost_paise(prompt_tokens: int, completion_tokens: int, platform: Dict[str, Any]) -> int:
    """Cost in paise from the per-million-token prices (in rupees) set in the health settings."""
    rupees = (prompt_tokens * float(platform.get("ai_price_input_per_m_inr") or 0)
              + completion_tokens * float(platform.get("ai_price_output_per_m_inr") or 0)) / 1_000_000
    return int(round(rupees * 100))


async def ai_totals(db, since: datetime, cafe_id: Optional[str] = None) -> Dict[str, Any]:
    match: Dict[str, Any] = {"created_at": {"$gte": since}}
    if cafe_id:
        match["cafe_id"] = cafe_id
    rows = await db.ai_calls.aggregate([
        {"$match": match},
        {"$group": {
            "_id": None, "calls": {"$sum": 1}, "failed": {"$sum": {"$cond": ["$ok", 0, 1]}},
            "quota": {"$sum": {"$cond": ["$quota", 1, 0]}}, "prompt": {"$sum": "$prompt_tokens"},
            "completion": {"$sum": "$completion_tokens"}, "latency": {"$avg": "$latency_ms"},
        }},
    ]).to_list(length=1)
    r = rows[0] if rows else {}
    return {
        "calls": int(r.get("calls") or 0), "failed": int(r.get("failed") or 0), "quota_errors": int(r.get("quota") or 0),
        "prompt_tokens": int(r.get("prompt") or 0), "completion_tokens": int(r.get("completion") or 0),
        "avg_latency_ms": int(r.get("latency") or 0),
    }


# --------------------------------------------------------------------------- rules

def _alert(key: str, severity: str, title: str, detail: str, link: str, area: str) -> Dict[str, Any]:
    return {"key": key, "severity": severity, "title": title, "detail": detail, "link": link, "area": area}


async def _cafe_names(db, ids) -> Dict[str, str]:
    from bson import ObjectId

    oids = [ObjectId(i) for i in ids if i and ObjectId.is_valid(i)]
    docs = await db.cafes.find({"_id": {"$in": oids}}, {"name": 1}).to_list(length=len(oids) or 1)
    return {str(d["_id"]): d.get("name") or "Restaurant" for d in docs}


async def evaluate(db, platform: Dict[str, Any], db_ok: bool, db_ms: Optional[int]) -> List[Dict[str, Any]]:
    now = utcnow()
    fired: List[Dict[str, Any]] = []

    # ---- system
    if not db_ok:
        fired.append(_alert("db.down", "critical", "Database is not answering", "Every screen and order is affected.", "/admin/health", "system"))
        return fired
    if db_ms is not None and db_ms > 1500:
        fired.append(_alert("db.slow", "warning", f"Database is slow ({db_ms} ms)", "Pages and orders may feel slow.", "/admin/health", "system"))
    for t in task_states():
        if t["state"] == "stopped":
            fired.append(_alert(f"task.{t['name']}", "critical", f"Background job stopped: {t['name']}",
                                t["detail"] or "It is no longer running. Restart the backend.", "/admin/health", "system"))
    from app.modules.realtime import outbox

    stuck = await outbox.stuck_count(db)
    if stuck:
        fired.append(_alert("outbox.stuck", "critical", f"{stuck} order event(s) not delivered to the kitchen",
                            "Orders were saved but their KOT / new-order alert has not gone out for over 2 minutes. "
                            "Check the outbox relay and server errors.", "/admin/health", "system"))
    from app.core import jobs

    queue = await jobs.stats(db)
    if queue["dead_last_15_min"]:
        fired.append(_alert("jobs.dead", "warning", f"{queue['dead_last_15_min']} background job(s) failed for good in 15 minutes",
                            "They used up their retries. Inspect and replay them on the Jobs page.", "/admin/jobs", "system"))
    if queue["oldest_waiting_seconds"] > 300:
        fired.append(_alert("jobs.backlog", "critical" if queue["oldest_waiting_seconds"] > 1800 else "warning",
                            f"Background jobs are {queue['oldest_waiting_seconds'] // 60} min behind",
                            "Phone alerts and other background work are delayed. Check that the job workers are running.",
                            "/admin/jobs", "system"))
    since15 = now - timedelta(minutes=15)
    server_errors = await db.error_events.count_documents({"source": "server", "created_at": {"$gte": since15}})
    if server_errors >= 5:
        fired.append(_alert("errors.server", "critical" if server_errors >= 25 else "warning",
                            f"{server_errors} server errors in 15 minutes", "See Errors on the health page.", "/admin/health", "errors"))
    client_errors = await db.error_events.count_documents({"source": {"$ne": "server"}, "created_at": {"$gte": since15}})
    if client_errors >= 10:
        fired.append(_alert("errors.client", "warning", f"{client_errors} app crashes reported in 15 minutes",
                            "Diners' or staff phones are hitting an error. See Errors.", "/admin/health", "errors"))

    # ---- AI
    providers = settings.ai_providers()
    if platform.get("ai_waiter_enabled") and not providers:
        fired.append(_alert("ai.not_configured", "warning", "AI waiter is on but no AI key is set",
                            "Diners see no AI waiter. Set AI_API_KEY on the server.", "/admin/health", "ai"))
    if providers:
        hour = now - timedelta(hours=1)
        quota_models = set(await db.ai_calls.distinct("model", {"quota": True, "created_at": {"$gte": hour}}))
        ok_after = set(await db.ai_calls.distinct("model", {"ok": True, "created_at": {"$gte": now - timedelta(minutes=10)}}))
        all_models = {p[2] for p in providers}
        exhausted = quota_models - ok_after
        if exhausted and exhausted >= all_models:
            fired.append(_alert("ai.quota", "critical", "AI quota used up: the AI waiter cannot answer",
                                f"Every model hit its limit ({', '.join(sorted(exhausted))}). Add billing or another key; free-tier limits reset daily.",
                                "/admin/health", "ai"))
        elif exhausted:
            fired.append(_alert("ai.quota", "warning", f"AI quota used up on {', '.join(sorted(exhausted))}",
                                "The backup model is answering. If it runs out too, the AI waiter stops.", "/admin/health", "ai"))
        recent = await ai_totals(db, since15)
        non_quota_fail = recent["failed"] - recent["quota_errors"]
        if recent["calls"] >= 5 and non_quota_fail / recent["calls"] >= 0.5:
            fired.append(_alert("ai.failing", "critical", f"AI calls failing ({non_quota_fail} of {recent['calls']} in 15 min)",
                                "The provider is down or overloaded. Diners get 'AI waiter is busy'.", "/admin/health", "ai"))
        limit = int(platform.get("ai_daily_call_limit") or 0)
        if limit:
            today = await db.ai_calls.count_documents({"created_at": {"$gte": today_start_utc()}})
            if today >= limit:
                fired.append(_alert("ai.daily_limit", "critical", f"AI daily limit reached ({today}/{limit} calls)",
                                    "Further calls today will likely fail on quota.", "/admin/health", "ai"))
            elif today >= 0.8 * limit:
                fired.append(_alert("ai.daily_limit", "warning", f"AI usage at {round(today * 100 / limit)}% of the daily limit",
                                    f"{today} of {limit} calls used today.", "/admin/health", "ai"))
        budget = int(round(float(platform.get("ai_monthly_budget_inr") or 0) * 100))
        if budget:
            month = await ai_totals(db, month_start_utc())
            spent = ai_cost_paise(month["prompt_tokens"], month["completion_tokens"], platform)
            if spent >= budget:
                fired.append(_alert("ai.budget", "warning", f"AI spend ₹{spent / 100:,.0f} is over this month's budget",
                                    f"Budget ₹{budget / 100:,.0f}.", "/admin/health", "ai"))

    # ---- orders
    stuck_min = int(platform.get("stuck_order_minutes") or 15)
    stuck_rows = await db.orders.aggregate([
        {"$match": {"$or": [
            {"order_status": "new", "created_at": {"$lte": now - timedelta(minutes=stuck_min)}},
            {"order_status": "preparing", "updated_at": {"$lte": now - timedelta(minutes=stuck_min * 3)}},
            {"order_status": "ready", "updated_at": {"$lte": now - timedelta(minutes=30)}},
        ], "created_at": {"$gte": now - timedelta(hours=12)}}},
        {"$group": {"_id": "$cafe_id", "n": {"$sum": 1}}},
    ]).to_list(length=200)
    if stuck_rows:
        names = await _cafe_names(db, [r["_id"] for r in stuck_rows])
        total = sum(r["n"] for r in stuck_rows)
        detail = ", ".join(f"{names.get(r['_id'], 'Restaurant')} ({r['n']})" for r in sorted(stuck_rows, key=lambda r: -r["n"])[:6])
        fired.append(_alert("orders.stuck", "warning", f"{total} order{'s' if total != 1 else ''} stuck",
                            f"Not accepted within {stuck_min} min, or not moving: {detail}.", "/admin/health", "orders"))
    verify_min = int(platform.get("payment_verify_minutes") or 10)
    unchecked = await db.orders.count_documents({"payment_status": "submitted", "updated_at": {"$lte": now - timedelta(minutes=verify_min)},
                                                 "created_at": {"$gte": now - timedelta(hours=12)}})
    if unchecked:
        fired.append(_alert("payments.unverified", "warning", f"{unchecked} UPI payment{'s' if unchecked != 1 else ''} not checked",
                            f"Diners sent a UPI reference over {verify_min} min ago and staff have not confirmed it.", "/admin/orders", "payments"))

    # ---- money
    past_due = await db.cafes.count_documents({"billing.status": "past_due"})
    unpaid = await db.cafes.count_documents({"billing.status": "unpaid"})
    if past_due:
        fired.append(_alert("billing.past_due", "warning", f"{past_due} subscription payment{'s' if past_due != 1 else ''} failed",
                            "Razorpay is retrying; the grace period is running.", "/admin/billing", "payments"))
    if unpaid:
        fired.append(_alert("billing.unpaid", "info", f"{unpaid} restaurant{'s' if unpaid != 1 else ''} unpaid",
                            "Downgraded or ordering paused until they pay.", "/admin/billing", "payments"))
    failed_transfers = await db.gateway_payments.count_documents({"status": "captured", "transfer_status": {"$in": ["failed", "reversed"]}})
    if failed_transfers:
        fired.append(_alert("payouts.failed", "critical", f"{failed_transfers} payout transfer{'s' if failed_transfers != 1 else ''} failed",
                            "A restaurant's share did not reach it. Check the Route account, then pay it by hand.", "/admin/settlements", "payments"))
    day = now - timedelta(hours=24)
    stalled = await db.gateway_payments.count_documents({"status": "captured", "transfer_status": "pending", "captured_at": {"$lte": now - timedelta(hours=6)}})
    if stalled:
        fired.append(_alert("payouts.stalled", "warning", f"{stalled} payout transfer{'s' if stalled != 1 else ''} pending over 6 hours",
                            "Check that transfer.* events reach the webhook.", "/admin/money-model", "payments"))
    bad_hooks = await db.billing_webhook_events.count_documents({"processed": False, "received_at": {"$gte": day}})
    if bad_hooks:
        fired.append(_alert("webhooks.failed", "warning", f"{bad_hooks} Razorpay event{'s' if bad_hooks != 1 else ''} failed to apply",
                            "See Subscriptions & Billing → Razorpay events.", "/admin/billing", "payments"))

    # ---- support
    waiting = await db.support_tickets.count_documents({
        "status": "open", "last_message_by": "restaurant", "last_message_at": {"$lte": now - timedelta(minutes=30)},
        "$or": [{"priority": "urgent"}, {"last_message_at": {"$lte": now - timedelta(hours=8)}}],
    })
    if waiting:
        fired.append(_alert("support.waiting", "warning", f"{waiting} support ticket{'s' if waiting != 1 else ''} waiting for an answer",
                            "Urgent ones over 30 minutes, others over 8 hours.", "/admin/support", "support"))

    # ---- live connections: a panel offline while orders are open
    open_rows = await db.orders.aggregate([
        {"$match": {"order_status": {"$in": ["new", "preparing", "ready"]}, "created_at": {"$gte": now - timedelta(hours=3)}}},
        {"$group": {"_id": "$cafe_id", "n": {"$sum": 1}}},
    ]).to_list(length=500)
    if open_rows:
        presence = {p["_id"]: p async for p in db.realtime_presence.find({"_id": {"$in": [r["_id"] for r in open_rows]}})}
        offline = []
        for r in open_rows:
            seen = (presence.get(r["_id"]) or {}).get("last_staff_seen")
            if seen is not None and seen.tzinfo is None:
                from datetime import timezone

                seen = seen.replace(tzinfo=timezone.utc)
            if not seen or seen < now - timedelta(minutes=10):
                offline.append(r)
        if offline:
            names = await _cafe_names(db, [r["_id"] for r in offline])
            detail = ", ".join(f"{names.get(r['_id'], 'Restaurant')} ({r['n']} open)" for r in offline[:6])
            fired.append(_alert("realtime.offline", "warning", f"{len(offline)} restaurant panel{'s' if len(offline) != 1 else ''} offline with open orders",
                                f"No staff screen connected for 10+ minutes: {detail}. New orders may go unseen.", "/admin/health", "realtime"))
    return fired


# --------------------------------------------------------------------------- alerts

async def notify(platform: Dict[str, Any], alert: Dict[str, Any], resolved: bool = False) -> Optional[str]:
    url = (platform.get("alert_webhook_url") or "").strip()
    if not url:
        return None
    icon = "✅" if resolved else {"critical": "🔴", "warning": "🟠", "info": "🔵"}.get(alert["severity"], "•")
    name = platform.get("platform_name") or "HelloTable"
    text = f"{icon} {name}: {'Resolved: ' if resolved else ''}{alert['title']}" + ("" if resolved else f"\n{alert['detail']}")
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            res = await client.post(url, json={"text": text, "content": text})
        return None if res.status_code < 400 else f"Webhook answered {res.status_code}"
    except httpx.HTTPError as exc:
        return f"Webhook failed: {exc.__class__.__name__}"


async def apply_alerts(db, platform: Dict[str, Any], fired: List[Dict[str, Any]]) -> Dict[str, int]:
    now = utcnow()
    opened = resolved = 0
    keys = {a["key"] for a in fired}
    for a in fired:
        existing = await db.platform_alerts.find_one({"_id": a["key"]})
        fields = {k: a[k] for k in ("severity", "title", "detail", "link", "area")}
        if existing and existing.get("status") == "open":
            await db.platform_alerts.update_one({"_id": a["key"]}, {"$set": {**fields, "last_seen": now}, "$inc": {"checks": 1}})
            continue
        await db.platform_alerts.update_one({"_id": a["key"]}, {
            "$set": {**fields, "status": "open", "first_seen": now, "last_seen": now, "checks": 1,
                     "acknowledged_at": None, "acknowledged_by": None, "resolved_at": None},
        }, upsert=True)
        await db.alert_events.insert_one({"key": a["key"], "event": "opened", "severity": a["severity"], "title": a["title"], "created_at": now})
        error = await notify(platform, a)
        await db.platform_alerts.update_one({"_id": a["key"]}, {"$set": {"notified_at": now if error is None else None, "notify_error": error}})
        opened += 1
    async for stale in db.platform_alerts.find({"status": "open", "_id": {"$nin": list(keys)}}):
        await db.platform_alerts.update_one({"_id": stale["_id"]}, {"$set": {"status": "resolved", "resolved_at": now}})
        await db.alert_events.insert_one({"key": stale["_id"], "event": "resolved", "severity": stale.get("severity"), "title": stale.get("title"), "created_at": now})
        if stale.get("severity") != "info":
            await notify(platform, stale, resolved=True)
        resolved += 1
    return {"opened": opened, "resolved": resolved, "open": len(keys)}


async def run_checks(db) -> Dict[str, Any]:
    started = time.monotonic()
    now = utcnow()
    db_ok, db_ms = True, None
    try:
        t0 = time.monotonic()
        await db.command("ping")
        db_ms = int((time.monotonic() - t0) * 1000)
    except Exception:
        db_ok = False
    platform = await get_platform_settings(db) if db_ok else {}
    if not db_ok:
        fired = await evaluate(db, platform, False, None)
        for a in fired:
            await notify(platform, a)
        return {"db_ok": False, "alerts": fired}

    await db.health_checks.insert_one({"at": now, "db_ok": True, "db_ms": db_ms})
    for cafe_id, counts in live_connections().items():
        update: Dict[str, Any] = {"staff": counts["staff"], "diners": counts["diners"], "checked_at": now}
        if counts["staff"]:
            update["last_staff_seen"] = now
        await db.realtime_presence.update_one({"_id": cafe_id}, {"$set": update}, upsert=True)
    await db.realtime_presence.update_many({"checked_at": {"$lt": now}}, {"$set": {"staff": 0, "diners": 0}})

    fired = await evaluate(db, platform, True, db_ms)
    result = await apply_alerts(db, platform, fired)
    _last_run.update({"at": now, "ms": int((time.monotonic() - started) * 1000), "error": None})
    return {"db_ok": True, "db_ms": db_ms, **result}


def last_run() -> Dict[str, Any]:
    return dict(_last_run)


async def run_monitor(db) -> None:
    await asyncio.sleep(20)  # let startup finish first
    while True:
        try:
            await run_checks(db)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            _last_run.update({"at": utcnow(), "error": str(exc)[:300]})
            logger.error(f"Health monitor run failed: {exc}")
        await asyncio.sleep(CHECK_INTERVAL_SECONDS)
