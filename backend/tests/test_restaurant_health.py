from datetime import datetime, timedelta, timezone
import pytest
from bson import ObjectId
from tests.conftest import bearer, make_user, order_doc

NOW = lambda: datetime.now(timezone.utc)  # noqa: E731


async def _rows(client, world):
    res = await client.get("/v1/admin/restaurant-health", headers=bearer(world["admin"]))
    assert res.status_code == 200, res.text
    return res.json()


def _row(data, cafe_id):
    return next(r for r in data["restaurants"] if r["id"] == cafe_id)


@pytest.mark.asyncio
async def test_every_live_restaurant_is_assessed_from_its_own_data(client, world):
    db = world["db"]
    a, b = world["cafe_a"], world["cafe_b"]
    old = NOW() - timedelta(days=40)
    await db.cafes.update_one({"_id": ObjectId(b)}, {"$set": {"created_at": NOW() - timedelta(days=20)}})

    # Alpha: busy last month, quiet now; one served order never paid; guests open the menu but rarely order.
    await db.orders.insert_many(
        [order_doc(a, order_status="completed", payment_status="paid", created_at=old - timedelta(hours=i)) for i in range(12)]
        + [order_doc(a, order_status="served", payment_status="unpaid", total_paise=45000, created_at=NOW() - timedelta(days=2), visitor_id="v1")]
    )
    await db.diner_events.insert_many([
        {"cafe_id": a, "type": "scan", "visitor_id": f"v{i}", "day": "x", "created_at": NOW() - timedelta(days=1)} for i in range(1, 26)
    ])
    data = await _rows(client, world)
    alpha, beta = _row(data, a), _row(data, b)
    assert {r["id"] for r in data["restaurants"]} >= {a, b} and world["pending"] not in {r["id"] for r in data["restaurants"]}

    m = alpha["metrics"]
    assert m["orders_30d"] == 1 and m["orders_prev_30d"] == 12 and m["unpaid_served"] == 1 and m["unpaid_served_paise"] == 45000
    assert m["qr_visitors_30d"] == 25 and m["qr_orders_30d"] == 1 and m["conversion_pct"] == 4 and m["active_tables"] == 4
    keys = {s["key"] for s in alpha["signals"]}
    assert {"dropping", "unpaid_served", "conversion", "photos"} <= keys
    assert alpha["menu"]["photos_pct"] == 0 and alpha["menu"]["items"] > 0
    assert alpha["level"] == "at_risk"

    # Beta: live for 20 days and never took an order.
    assert "never_ordered" in {s["key"] for s in beta["signals"]} and beta["level"] == "at_risk"
    assert data["counts"]["at_risk"] >= 2 and data["totals"]["unpaid_served_paise"] == 45000


@pytest.mark.asyncio
async def test_a_restaurant_doing_well_is_healthy(client, world):
    db = world["db"]
    a = world["cafe_a"]
    await db.menu_items.update_many({"cafe_id": a}, {"$set": {"image_url": "/uploads/x.jpg",
                                                              "description": "Freshly made with house spices and herbs."}})
    await db.orders.insert_many([
        order_doc(a, order_status="completed", payment_status="paid", created_at=NOW() - timedelta(days=i % 20), table_id=f"t{i % 4}")
        for i in range(15)
    ])
    await db.staff_users.update_one({"email": "owner@alpha.com"}, {"$set": {"last_login_at": NOW()}})
    alpha = _row(await _rows(client, world), a)
    assert alpha["menu"]["photos_pct"] == 100 and alpha["level"] == "healthy", alpha["signals"]
    assert alpha["score"] >= 80


@pytest.mark.asyncio
async def test_detail_lists_the_problems_and_support_logs_what_they_did(client, world):
    db = world["db"]
    a = world["cafe_a"]
    await db.orders.insert_one(order_doc(a, order_status="served", payment_status="unpaid", total_paise=30000, created_at=NOW() - timedelta(hours=5)))
    await db.menu_items.update_one({"cafe_id": a, "name": "Signature Crispy Burger"}, {"$set": {"dietary_tags": ["veg"], "name": "Chicken Crispy Burger"}})
    h = bearer(world["admin"])
    detail = (await client.get(f"/v1/admin/restaurant-health/{a}", headers=h)).json()
    assert detail["unpaid_orders"][0]["total_paise"] == 30000
    assert any(p["type"] == "photo" for p in detail["menu_problems"])
    assert any(p["type"] == "diet" and p["dish"] == "Chicken Crispy Burger" for p in detail["menu_problems"])
    assert "veg_tags" in {s["key"] for s in detail["signals"]}

    support = await make_user(db, "sup5@hellotable.app", "platform_admin", "platform_admin")
    finance = await make_user(db, "fin5@hellotable.app", "platform_admin", "platform_admin")
    await db.staff_users.update_one({"email": "sup5@hellotable.app"}, {"$set": {"admin_role": "support"}})
    await db.staff_users.update_one({"email": "fin5@hellotable.app"}, {"$set": {"admin_role": "finance"}})
    note = {"outcome": "called", "note": "Owner will add photos this week"}
    assert (await client.post(f"/v1/admin/restaurant-health/{a}/followups", json=note, headers=bearer(finance))).status_code == 403
    assert (await client.post(f"/v1/admin/restaurant-health/{a}/followups", json=note, headers=bearer(support))).status_code == 201
    assert (await client.post(f"/v1/admin/restaurant-health/{a}/followups", json={"outcome": "bribed"}, headers=bearer(support))).status_code == 422
    assert (await client.get("/v1/admin/restaurant-health", headers=bearer(finance))).status_code == 200
    row = _row(await _rows(client, world), a)
    assert row["last_followup"]["by"] == "sup5@hellotable.app" and row["last_followup"]["note"].startswith("Owner will")
    assert (await client.get(f"/v1/admin/restaurant-health/{world['pending']}", headers=h)).status_code == 404
