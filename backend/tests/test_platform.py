from datetime import datetime, timedelta, timezone
import pytest
from app.timeutil import IST
from tests.conftest import bearer, order_doc


def last_month_stamp():
    """A timestamp safely inside the previous IST calendar month."""
    now = datetime.now(timezone.utc).astimezone(IST)
    first_of_this = now.replace(day=1, hour=12, minute=0, second=0, microsecond=0)
    return (first_of_this - timedelta(days=5)).astimezone(timezone.utc)


def period_of(stamp):
    local = stamp.astimezone(IST)
    return f"{local.year:04d}-{local.month:02d}"


@pytest.mark.asyncio
async def test_plans_seeded_listed_and_editable(client, world):
    h = bearer(world["admin"])
    plans = (await client.get("/v1/admin/plans", headers=h)).json()
    assert [p["key"] for p in plans] == ["free", "pro", "enterprise"]
    free = plans[0]
    assert free["id"] == "plan_free" and free["features"] and free["badge"] and free["cafes_count"] == 3  # all fixture cafes are on free
    assert plans[1]["price_monthly"] == 2999.0 and plans[1]["commission_rate"] == 3.5

    res = await client.patch("/v1/admin/plans/plan_pro", json={"price_monthly": 3499, "commission_rate": 3.0, "max_tables": 30}, headers=h)
    assert res.status_code == 200
    assert res.json()["price_monthly"] == 3499.0 and res.json()["price_monthly_paise"] == 349900 and res.json()["max_tables"] == 30
    assert (await client.patch("/v1/admin/plans/plan_pro", json={"commission_rate": 150}, headers=h)).status_code == 422
    assert (await client.patch("/v1/admin/plans/plan_pro", json={}, headers=h)).status_code == 400
    assert (await client.patch("/v1/admin/plans/plan_nope", json={"max_tables": 3}, headers=h)).status_code == 404
    assert (await client.patch("/v1/admin/plans/plan_pro", json={"max_tables": 3}, headers=bearer(world["owner_a"]))).status_code == 403


@pytest.mark.asyncio
async def test_platform_settings_roundtrip_and_validation(client, world):
    h = bearer(world["admin"])
    defaults = (await client.get("/v1/admin/settings", headers=h)).json()
    assert defaults["platform_name"] == "Cafe AI Platform Hub" and defaults["emergency_pause_orders"] is False

    saved = await client.put("/v1/admin/settings", json={"default_commission_rate": 4.5, "auto_expire_unpaid_mins": 30, "ai_upsell_enabled": False}, headers=h)
    assert saved.status_code == 200
    again = (await client.get("/v1/admin/settings", headers=h)).json()
    assert again["default_commission_rate"] == 4.5 and again["auto_expire_unpaid_mins"] == 30
    assert again["ai_upsell_enabled"] is False and again["platform_name"] == "Cafe AI Platform Hub"  # untouched keys persist
    assert (await client.put("/v1/admin/settings", json={"gst_percentage": 500}, headers=h)).status_code == 422
    assert await world["db"].audit_logs.count_documents({"action": "platform.settings"}) == 1


@pytest.mark.asyncio
async def test_settlements_are_computed_from_paid_orders_and_settle_once(client, world):
    db = world["db"]
    stamp = last_month_stamp()
    await db.cafes.update_one({"slug": "cafe-alpha"}, {"$set": {"commission_rate": 5.0}})
    await db.orders.insert_many([
        order_doc(world["cafe_a"], order_status="completed", payment_status="paid", total_paise=100000, created_at=stamp),
        order_doc(world["cafe_a"], order_status="completed", payment_status="verified", total_paise=50000, created_at=stamp),
        order_doc(world["cafe_a"], order_status="completed", payment_status="unpaid", total_paise=77700, created_at=stamp),  # not collected
        order_doc(world["cafe_a"], order_status="cancelled", payment_status="paid", total_paise=88800, created_at=stamp),
        order_doc(world["cafe_b"], order_status="completed", payment_status="paid", total_paise=20000, created_at=stamp),
    ])
    h = bearer(world["admin"])
    rows = (await client.get("/v1/admin/settlements", headers=h)).json()
    alpha = next(r for r in rows if r["cafe_id"] == world["cafe_a"])
    assert alpha["period"] == period_of(stamp) and alpha["status"] == "pending"
    assert alpha["orders_count"] == 2 and alpha["gross_paise"] == 150000
    assert alpha["commission_paise"] == 7500 and alpha["net_payable_paise"] == 142500 and alpha["gateway_fee_paise"] == 0
    assert alpha["cycle_period"] and alpha["payout_date"] is None
    assert len(rows) == 2

    bad = await client.post(f"/v1/admin/settlements/{alpha['id']}/settle", json={"utr": "no"}, headers=h)
    assert bad.status_code == 422
    paid = await client.post(f"/v1/admin/settlements/{alpha['id']}/settle", json={"utr": "utr9988776655"}, headers=h)
    assert paid.status_code == 200 and paid.json()["status"] == "settled" and paid.json()["utr"] == "UTR9988776655"
    assert paid.json()["payout_date"].startswith("Paid on ")
    assert (await client.post(f"/v1/admin/settlements/{alpha['id']}/settle", json={"utr": "UTR1122334455"}, headers=h)).status_code == 409
    assert (await client.post("/v1/admin/settlements/000000000000000000000000/settle", json={"utr": "UTR1122334455"}, headers=h)).status_code == 404

    # a late order in a settled month must not rewrite the paid-out amounts
    await db.orders.insert_one(order_doc(world["cafe_a"], order_status="completed", payment_status="paid", total_paise=999999, created_at=stamp))
    regenerated = await client.post("/v1/admin/settlements/generate", json={"period": period_of(stamp)}, headers=h)
    again = next(r for r in regenerated.json() if r["cafe_id"] == world["cafe_a"])
    assert again["gross_paise"] == 150000 and again["status"] == "settled"
    pending_beta = next(r for r in regenerated.json() if r["cafe_id"] == world["cafe_b"])
    assert pending_beta["status"] == "pending"

    # owners see only their own payouts; the filter works
    mine = (await client.get("/v1/admin/settlements", headers=bearer(world["owner_a"]))).json()
    assert [r["cafe_id"] for r in mine] == [world["cafe_a"]]
    assert (await client.post(f"/v1/admin/settlements/{alpha['id']}/settle", json={"utr": "UTR1122334455"}, headers=bearer(world["owner_a"]))).status_code == 403
    only_pending = (await client.get("/v1/admin/settlements", params={"status": "pending"}, headers=h)).json()
    assert [r["cafe_id"] for r in only_pending] == [world["cafe_b"]]
    assert (await client.post("/v1/admin/settlements/generate", json={"period": "2026-13"}, headers=h)).status_code == 422


@pytest.mark.asyncio
async def test_addons_crud(client, world):
    h = bearer(world["admin"])
    created = await client.post("/v1/admin/addons", json={"name": "Extra Cheese", "category": "Burgers", "price": 25.5, "is_veg": True}, headers=h)
    assert created.status_code == 201
    addon = created.json()
    assert addon["price"] == 25.5 and addon["price_paise"] == 2550 and addon["in_stock"] is True
    await world["db"].addons.create_index([("name_lower", 1)], unique=True)
    assert (await client.post("/v1/admin/addons", json={"name": "extra cheese", "price": 1}, headers=h)).status_code == 400

    toggled = await client.patch(f"/v1/admin/addons/{addon['id']}", json={"in_stock": False}, headers=h)
    assert toggled.json()["in_stock"] is False and toggled.json()["name"] == "Extra Cheese"
    assert [a["id"] for a in (await client.get("/v1/admin/addons", headers=h)).json()] == [addon["id"]]
    assert (await client.delete(f"/v1/admin/addons/{addon['id']}", headers=h)).status_code == 200
    assert (await client.delete(f"/v1/admin/addons/{addon['id']}", headers=h)).status_code == 404
    assert (await client.get("/v1/admin/addons", headers=bearer(world["owner_a"]))).status_code == 403


@pytest.mark.asyncio
async def test_platform_categories_seed_count_and_delete(client, world):
    h = bearer(world["admin"])
    await world["db"].platform_categories.create_index([("name_lower", 1)], unique=True)
    cats = (await client.get("/v1/admin/categories", headers=h)).json()
    assert len(cats) == 7 and {"Burgers", "Desserts"} <= {c["name"] for c in cats}
    await world["db"].menu_items.insert_one({"cafe_id": world["cafe_a"], "name": "Zinger", "category": "burgers", "price_paise": 100, "status": "published"})
    counted = {c["name"]: c["itemCount"] for c in (await client.get("/v1/admin/categories", headers=h)).json()}
    assert counted["Burgers"] == 1  # matched case-insensitively across cafes

    created = await client.post("/v1/admin/categories", json={"name": "Sides", "icon": "🥗"}, headers=h)
    assert created.status_code == 201 and created.json()["itemCount"] == 0
    assert (await client.post("/v1/admin/categories", json={"name": "sides"}, headers=h)).status_code == 400
    assert (await client.delete(f"/v1/admin/categories/{created.json()['id']}", headers=h)).status_code == 200
    assert (await client.delete(f"/v1/admin/categories/{created.json()['id']}", headers=h)).status_code == 404


@pytest.mark.asyncio
async def test_food_moderation_controls_diner_visibility(client, world):
    h = bearer(world["admin"])
    foods = (await client.get("/v1/admin/foods", params={"cafe_id": world["cafe_a"]}, headers=h)).json()
    assert len(foods) == 4 and foods[0]["status"] == "approved" and foods[0]["cafe_name"] == "Cafe Alpha"
    food = foods[0]
    assert food["price"] == food["price_paise"] / 100 and food["is_veg"] is True

    rejected = await client.post(f"/v1/admin/foods/{food['id']}/reject", headers=h)
    assert rejected.status_code == 200 and rejected.json()["status"] == "rejected"
    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert food["id"] not in {i["id"] for i in menu["items"]}

    assert (await client.post(f"/v1/admin/foods/{food['id']}/approve", headers=h)).json()["status"] == "approved"
    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert food["id"] in {i["id"] for i in menu["items"]}

    patched = await client.patch(f"/v1/admin/foods/{food['id']}", json={"price": 199.0, "is_available": False, "is_veg": False}, headers=h)
    assert patched.json()["price_paise"] == 19900 and patched.json()["is_available"] is False and patched.json()["is_veg"] is False
    pending = (await client.get("/v1/admin/foods", params={"status": "rejected"}, headers=h)).json()
    assert pending == []

    created = await client.post("/v1/admin/foods", json={"cafe_id": world["cafe_a"], "name": "Admin Dish", "category": "Snacks", "price": 80}, headers=h)
    assert created.status_code == 201 and created.json()["status"] == "approved"
    assert (await client.post("/v1/admin/foods", json={"cafe_id": "ffffffffffffffffffffffff", "name": "x", "category": "y", "price": 1}, headers=h)).status_code == 404
    assert (await client.delete(f"/v1/admin/foods/{created.json()['id']}", headers=h)).status_code == 200
    assert (await client.post(f"/v1/admin/foods/{food['id']}/reject", headers=bearer(world["owner_a"]))).status_code == 403


@pytest.mark.asyncio
async def test_ai_logs_and_summary(client, world):
    db = world["db"]
    now = datetime.now(timezone.utc)
    await db.ai_conversations.insert_many([
        {"cafe_id": world["cafe_a"], "table_number": "4", "customer_query": "something spicy", "ai_response": "Try the paneer roll",
         "items_recommended": ["Paneer Tikka Roll"], "converted_to_order": True, "order_value_paise": 18900, "latency_ms": 300, "created_at": now},
        {"cafe_id": world["cafe_a"], "table_number": "1", "customer_query": "hi", "ai_response": "Hello!", "converted_to_order": False,
         "order_value_paise": 0, "latency_ms": 100, "created_at": now - timedelta(minutes=5)},
    ])
    h = bearer(world["admin"])
    logs = (await client.get("/v1/admin/ai-logs", headers=h)).json()
    assert [l["customer_query"] for l in logs] == ["something spicy", "hi"]  # newest first
    assert logs[0]["cafe_name"] == "Cafe Alpha" and logs[0]["items_recommended"] == ["Paneer Tikka Roll"] and logs[0]["converted_to_order"]

    summary = (await client.get("/v1/admin/ai-logs/summary", headers=h)).json()
    assert summary == {"chats": 2, "converted": 1, "conversion_pct": 50.0, "order_value_paise": 18900, "avg_latency_ms": 200}
    empty = (await client.get("/v1/admin/ai-logs/summary", params={"cafe_id": world["cafe_b"]}, headers=h)).json()
    assert empty["chats"] == 0 and empty["conversion_pct"] == 0.0
    assert (await client.get("/v1/admin/ai-logs", headers=bearer(world["owner_a"]))).status_code == 403


@pytest.mark.asyncio
async def test_ai_waiter_can_be_disabled_platform_wide(client, world):
    sess = (await client.post("/v1/sessions", json={"qr_token": (await world["db"].tables.find_one({"cafe_id": world["cafe_a"]}))["qr_token"]})).json()
    headers = {"X-Customer-Session": sess["session_token"]}
    await client.put("/v1/admin/settings", json={"ai_waiter_enabled": False}, headers=bearer(world["admin"]))
    res = await client.post("/v1/chat", json={"messages": [{"role": "user", "content": "hello"}]}, headers=headers)
    assert res.status_code == 503
    assert (await client.get("/v1/public/platform-status")).json()["ai_waiter_enabled"] is False


@pytest.mark.asyncio
async def test_ai_waiter_reports_unavailable_when_no_provider_key(client, world, monkeypatch):
    from app.config import settings
    db = world["db"]
    sess = (await client.post("/v1/sessions", json={"qr_token": (await db.tables.find_one({"cafe_id": world["cafe_a"]}))["qr_token"]})).json()
    headers = {"X-Customer-Session": sess["session_token"]}

    monkeypatch.setattr(settings, "AI_API_KEY", None)
    monkeypatch.setattr(settings, "AI_FALLBACK_API_KEY", None)
    assert (await client.get("/v1/public/platform-status")).json()["ai_waiter_enabled"] is False  # so the diner hides the tab
    res = await client.post("/v1/chat", json={"messages": [{"role": "user", "content": "hi"}]}, headers=headers)
    assert res.status_code == 503 and "not set up" in res.json()["detail"]

    monkeypatch.setattr(settings, "AI_API_KEY", "configured")
    assert (await client.get("/v1/public/platform-status")).json()["ai_waiter_enabled"] is True


@pytest.mark.asyncio
async def test_explicit_refresh_bypasses_the_settlement_throttle(client, world):
    db = world["db"]
    h = bearer(world["admin"])
    assert (await client.get("/v1/admin/settlements", headers=h)).json() == []  # primes the throttle window
    stamp = last_month_stamp()
    await db.orders.insert_one(order_doc(world["cafe_a"], order_status="completed", payment_status="paid", total_paise=50000, created_at=stamp))
    assert (await client.get("/v1/admin/settlements", headers=h)).json() == []  # throttled: still the cached view
    fresh = (await client.get("/v1/admin/settlements", params={"refresh": True}, headers=h)).json()
    assert [r["gross_paise"] for r in fresh] == [50000]
