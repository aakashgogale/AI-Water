from datetime import datetime, timedelta, timezone
import pytest
from app.config import settings
from app.modules.health import monitor
from app.modules.health.ai_usage import ai_scope, note_ai_call
from app.modules.health.errors import record_exception
from app.modules.platform import service as platform_service
from tests.conftest import bearer, make_user, order_doc

NOW = lambda: datetime.now(timezone.utc)  # noqa: E731


@pytest.fixture(autouse=True)
def fake_ping(monkeypatch):
    """The in-memory test database has no ping command; the real one does."""
    async def ping(self, *args, **kwargs):
        return {"ok": 1}

    from mongomock_motor import AsyncMongoMockDatabase

    monkeypatch.setattr(AsyncMongoMockDatabase, "command", ping, raising=False)


class Hook:
    def __init__(self):
        self.sent = []

    def install(self, monkeypatch):
        hook = self

        class Client:
            def __init__(self, *a, **k):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *a):
                return False

            async def post(self, url, json):
                hook.sent.append((url, json["text"]))

                class R:
                    status_code = 200
                return R()

        monkeypatch.setattr(monitor.httpx, "AsyncClient", Client)
        return self


async def _settings(db, **values):
    await db.platform_settings.update_one({"_id": "global"}, {"$set": values}, upsert=True)
    platform_service.invalidate_settings_cache()


@pytest.mark.asyncio
async def test_ai_usage_is_recorded_per_restaurant_and_quota_raises_an_alert(client, world, monkeypatch):
    db = world["db"]
    monkeypatch.setattr(settings, "AI_API_KEY", "test-key")
    monkeypatch.setattr(settings, "AI_FALLBACK_API_KEY", None)
    monkeypatch.setattr(settings, "AI_MODEL", "gemini-main")
    monkeypatch.setattr(settings, "AI_FALLBACK_MODEL", "gemini-backup")
    assert [m for _, _, m in settings.ai_providers()] == ["gemini-main", "gemini-backup"]
    hook = Hook().install(monkeypatch)
    await _settings(db, alert_webhook_url="https://hooks.example.com/x", ai_price_input_per_m_inr=100.0, ai_price_output_per_m_inr=1000.0)

    with ai_scope(db, "ai_waiter", world["cafe_a"]):
        t = __import__("time").monotonic()
        await note_ai_call("gemini-main", started=t, error=type("RateLimit", (Exception,), {"status_code": 429})("429 RESOURCE_EXHAUSTED quota"))
        await note_ai_call("gemini-backup", started=t, usage={"prompt_tokens": 10000, "completion_tokens": 1000})
    first = await monitor.run_checks(db)
    alert = await db.platform_alerts.find_one({"_id": "ai.quota"})
    assert alert["status"] == "open" and alert["severity"] == "warning" and "gemini-main" in alert["title"]
    assert first["opened"] >= 1 and any("AI quota" in text for _, text in hook.sent)

    # The backup runs out too: the AI waiter cannot answer.
    await db.ai_calls.delete_many({"model": "gemini-backup"})
    with ai_scope(db, "ai_waiter", world["cafe_a"]):
        await note_ai_call("gemini-backup", started=t, error=Exception("quota exceeded"))
    await monitor.run_checks(db)
    assert (await db.platform_alerts.find_one({"_id": "ai.quota"}))["severity"] == "critical"

    dash = (await client.get("/v1/admin/health", headers=bearer(world["admin"]))).json()
    row = next(r for r in dash["ai"]["by_restaurant"] if r["cafe_id"] == world["cafe_a"])
    assert row["calls"] == 2 and row["quota_errors"] == 2  # both models hit quota (the earlier success was removed above)
    assert dash["ai"]["today"]["calls"] == 2 and {m["model"] for m in dash["ai"]["models"]} >= {"gemini-main", "gemini-backup"}
    assert any(a["key"] == "ai.quota" for a in dash["alerts"])

    # Quota back: the alert resolves itself and says so.
    await db.ai_calls.update_many({}, {"$set": {"created_at": NOW() - timedelta(hours=2)}})
    await monitor.run_checks(db)
    assert (await db.platform_alerts.find_one({"_id": "ai.quota"}))["status"] == "resolved"
    assert any(text.startswith("✅") for _, text in hook.sent)
    history = (await client.get("/v1/admin/health/alerts", headers=bearer(world["admin"]))).json()
    assert [e["event"] for e in history if e["key"] == "ai.quota"][:2] == ["resolved", "opened"]


@pytest.mark.asyncio
async def test_cost_uses_the_token_prices(world):
    platform = {"ai_price_input_per_m_inr": 26.0, "ai_price_output_per_m_inr": 210.0}
    assert monitor.ai_cost_paise(1_000_000, 0, platform) == 2600
    assert monitor.ai_cost_paise(0, 100_000, platform) == 2100


@pytest.mark.asyncio
async def test_stuck_orders_unchecked_payments_and_offline_panels(client, world):
    db = world["db"]
    old = NOW() - timedelta(minutes=40)
    await db.orders.insert_many([
        order_doc(world["cafe_a"], order_status="new", created_at=old, updated_at=old),
        order_doc(world["cafe_b"], order_status="served", payment_status="submitted", created_at=old, updated_at=old),
    ])
    await monitor.run_checks(db)
    open_keys = {a["_id"] for a in await db.platform_alerts.find({"status": "open"}).to_list(length=50)}
    assert {"orders.stuck", "payments.unverified", "realtime.offline"} <= open_keys
    stuck = await db.platform_alerts.find_one({"_id": "orders.stuck"})
    assert "Cafe Alpha (1)" in stuck["detail"]

    # A staff screen connects and the order is accepted: those alerts close.
    await db.realtime_presence.update_one({"_id": world["cafe_a"]}, {"$set": {"last_staff_seen": NOW()}}, upsert=True)
    await db.orders.update_many({"cafe_id": world["cafe_a"]}, {"$set": {"order_status": "preparing", "updated_at": NOW()}})
    await monitor.run_checks(db)
    assert (await db.platform_alerts.find_one({"_id": "orders.stuck"}))["status"] == "resolved"
    assert (await db.platform_alerts.find_one({"_id": "realtime.offline"}))["status"] == "resolved"


@pytest.mark.asyncio
async def test_errors_are_grouped_and_crashes_from_phones_are_reported(client, world):
    db = world["db"]
    for order_id in ("6650a1b2c3d4e5f6a7b8c9d0", "6650a1b2c3d4e5f6a7b8c9d1"):
        try:
            raise KeyError(f"order {order_id} has no table")
        except KeyError as exc:
            await record_exception(db, exc, path="/v1/orders/{order_id}", method="POST")
    res = await client.post("/v1/public/client-errors", json={
        "source": "diner", "message": "Cannot read properties of undefined (reading 'items')", "kind": "TypeError",
        "url": "https://app.example.com/user/cart?x=1",
    })
    assert res.status_code == 204
    assert (await client.post("/v1/public/client-errors", json={"source": "hacker", "message": "x"})).status_code == 422

    h = bearer(world["admin"])
    errors = (await client.get("/v1/admin/health/errors", headers=h)).json()
    server = next(e for e in errors if e["source"] == "server")
    assert server["count"] == 2 and server["kind"] == "KeyError" and server["where"] == "/v1/orders/{order_id}"
    diner = next(e for e in errors if e["source"] == "diner")
    assert diner["where"] == "https://app.example.com/user/cart"
    assert (await client.post(f"/v1/admin/health/errors/{server['id']}/resolve", headers=h)).status_code == 200
    assert all(e["id"] != server["id"] for e in (await client.get("/v1/admin/health/errors", headers=h)).json())


@pytest.mark.asyncio
async def test_uptime_roles_settings_and_the_top_bar_count(client, world, monkeypatch):
    db = world["db"]
    hook = Hook().install(monkeypatch)
    h = bearer(world["admin"])
    finance = await make_user(db, "fin9@hellotable.app", "platform_admin", "platform_admin")
    await db.staff_users.update_one({"email": "fin9@hellotable.app"}, {"$set": {"admin_role": "finance"}})
    await db.orders.insert_one(order_doc(world["cafe_a"], order_status="new", created_at=NOW() - timedelta(minutes=60)))

    assert (await client.post("/v1/admin/health/check-now", headers=bearer(finance))).status_code == 403
    assert (await client.post("/v1/admin/health/check-now", headers=h)).json()["db_ok"] is True
    dash = (await client.get("/v1/admin/health", headers=bearer(finance))).json()
    assert dash["uptime"]["24h"] is not None and len(dash["uptime"]["hours"]) == 24
    assert {t for t in dash["components"]} >= {"database", "ai", "payments", "sentry", "alert_webhook"}

    summary = (await client.get("/v1/admin/health/summary", headers=h)).json()
    assert summary["warning"] >= 1
    acked = await client.post("/v1/admin/health/alerts/orders.stuck/acknowledge", headers=h)
    assert acked.status_code == 200 and acked.json()["acknowledged_by"] == world["admin"]["email"]
    assert (await client.get("/v1/admin/health/summary", headers=h)).json()["unacknowledged"] < summary["unacknowledged"]

    assert (await client.put("/v1/admin/health/settings", json={"alert_webhook_url": "http://insecure"}, headers=h)).status_code == 400
    saved = (await client.put("/v1/admin/health/settings", json={"alert_webhook_url": "https://hooks.example.com/abc", "stuck_order_minutes": 20}, headers=h)).json()
    assert saved["stuck_order_minutes"] == 20
    assert (await client.post("/v1/admin/health/test-alert", headers=h)).json()["sent"] is True
    assert hook.sent and "Test alert" in hook.sent[-1][1]
