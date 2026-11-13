from datetime import datetime, timezone
import pytest
from bson import ObjectId
from app.config import settings
from app.modules.platform.entitlements import DEFAULTS, invalidate_entitlements
from tests.conftest import bearer

DEAL = {"code": "SAVE10", "title": "10% off", "discount_type": "percentage", "discount_value": 10, "is_active": True}


async def _strict_free(db):
    """The free plan as shipped (the test world normally switches everything on)."""
    await db.plans.update_one({"key": "free"}, {"$unset": {"entitlements": ""}})
    invalidate_entitlements()


@pytest.mark.asyncio
async def test_free_plan_features_are_locked_with_an_upgrade_prompt(client, world, monkeypatch):
    db = world["db"]
    a = world["cafe_a"]
    owner = bearer(world["owner_a"])
    deal_id = (await db.deals.insert_one({"cafe_id": a, **DEAL, "valid_from": None, "valid_until": None})).inserted_id
    await db.cafes.update_one({"_id": ObjectId(a)}, {"$set": {"storefront": {"theme_color": "emerald", "welcome_message": "Namaste!"}}})
    await _strict_free(db)
    monkeypatch.setattr(settings, "AI_API_KEY", "configured")

    me = (await client.get("/v1/cafes/me", headers=owner)).json()["plan_info"]
    assert me["plan"] == "free" and me["entitlements"]["deals"] is False and me["upgrades"]["deals"]["key"] == "pro"
    assert me["usage"]["active_tables"] == 4

    locked = await client.post("/v1/menu/deals", json={**DEAL, "code": "NEW20"}, headers=owner)
    assert locked.status_code == 402 and "Upgrade to Growth Pro" in locked.json()["detail"] and locked.headers["X-Upgrade-Plan"] == "pro"
    assert (await client.patch(f"/v1/admin/menu/deals/{deal_id}", json={"is_active": False}, headers=owner)).status_code == 200  # switching off is fine
    await db.deals.update_one({"_id": deal_id}, {"$set": {"is_active": True}})
    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert menu["deals"] == []  # diners no longer see deals
    assert menu["storefront"]["welcome_message"] != "Namaste!"  # the standard look; the saved design is kept

    assert (await client.patch("/v1/cafes/settings", json={"storefront": {"theme_color": "rose"}}, headers=owner)).status_code == 402
    assert (await client.get("/v1/admin/customers", headers=owner)).status_code == 402
    assert (await client.get("/v1/admin/customers", headers=bearer(world["admin"]))).status_code == 200  # admins are never blocked
    assert (await client.get("/v1/growth", headers=owner)).status_code == 402
    assert (await client.post("/v1/menu-health/ai-review", headers=owner)).status_code == 402
    status = (await client.get("/v1/public/platform-status", params={"cafe_slug": "cafe-alpha"})).json()
    assert status["ai_waiter_enabled"] is False

    # The admin turns deals on for the free plan: it applies at once.
    res = await client.patch("/v1/admin/plans/plan_free", json={"entitlements": {"deals": True}}, headers=bearer(world["admin"]))
    assert res.status_code == 200 and res.json()["entitlements"]["deals"] is True and res.json()["entitlements"]["ai_waiter"] is False
    assert (await client.post("/v1/menu/deals", json={**DEAL, "code": "NEW20"}, headers=owner)).status_code == 200
    assert [d["code"] for d in (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()["deals"]]
    bad = await client.patch("/v1/admin/plans/plan_free", json={"entitlements": {"teleport": True}}, headers=bearer(world["admin"]))
    assert bad.status_code == 400


@pytest.mark.asyncio
async def test_ai_reply_limit_tables_and_staff_counts(client, world, monkeypatch):
    db = world["db"]
    a = world["cafe_a"]
    owner = bearer(world["owner_a"])
    monkeypatch.setattr(settings, "AI_API_KEY", "configured")
    h = bearer(world["admin"])
    await client.patch("/v1/admin/plans/plan_free", json={"entitlements": {"ai_messages_per_month": 2, "max_staff": 1, "max_tables": 4}}, headers=h)

    slug = {"cafe_slug": "cafe-alpha"}
    assert (await client.get("/v1/public/platform-status", params=slug)).json()["ai_waiter_enabled"] is True
    await db.ai_conversations.insert_many([{"cafe_id": a, "created_at": datetime.now(timezone.utc)} for _ in range(2)])
    assert (await client.get("/v1/public/platform-status", params=slug)).json()["ai_waiter_enabled"] is False  # used up this month
    assert (await client.get("/v1/public/platform-status")).json()["ai_waiter_enabled"] is True  # platform-wide flag unaffected

    # 4 of 4 tables active: a fifth, or switching one back on, needs an upgrade.
    assert (await client.post("/v1/tables", json={"number": "9"}, headers=owner)).status_code == 402
    t1 = await db.tables.find_one({"cafe_id": a, "number": "1"})
    await client.patch(f"/v1/admin/tables/{t1['_id']}", json={"is_active": False}, headers=owner)
    assert (await client.post("/v1/tables", json={"number": "9"}, headers=owner)).status_code == 200
    back_on = await client.patch(f"/v1/admin/tables/{t1['_id']}", json={"is_active": True}, headers=owner)
    assert back_on.status_code == 402 and "active tables" in back_on.json()["detail"]
    inactive = await client.post("/v1/tables", json={"number": "10", "is_active": False}, headers=owner)
    assert inactive.status_code == 200  # a switched-off table does not count

    staff = await client.post("/v1/auth/staff", json={"email": "two@alpha.com", "password": "abcdef12", "name": "Two", "role": "staff"}, headers=owner)
    assert staff.status_code == 402 and "staff logins" in staff.json()["detail"]


def test_defaults_match_the_plan_cards():
    assert DEFAULTS["free"]["ai_waiter"] is False and DEFAULTS["free"]["max_tables"] == 8
    assert DEFAULTS["pro"]["ai_waiter"] and DEFAULTS["pro"]["deals"] and DEFAULTS["enterprise"]["ai_messages_per_month"] == 0
