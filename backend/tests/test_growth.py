from datetime import timedelta

import pytest

from app.timeutil import utcnow
from tests.conftest import bearer

VISITOR = "visitor-abc12345"


async def add_order(db, cafe_id, days_ago, total_rupees, *, status="completed", items=None, **extra):
    total = int(total_rupees * 100)
    await db.orders.insert_one({
        "cafe_id": cafe_id, "order_status": status, "created_at": utcnow() - timedelta(days=days_ago),
        "total_paise": total, "discount_paise": 0, "source": "public_qr",
        "items": items or [{"item_id": "x", "name": "Coffee", "quantity": 1, "line_total_paise": total}],
        **extra,
    })


async def growth(client, world):
    res = await client.get("/v1/growth", headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    return res.json()


@pytest.mark.asyncio
async def test_last_30_days_against_the_30_before_and_the_owners_figures_from_before_hellotable(client, world):
    db, cafe = world["db"], world["cafe_a"]
    await add_order(db, cafe, 5, 200)
    await add_order(db, cafe, 6, 200)
    await add_order(db, cafe, 40, 100)
    await add_order(db, cafe, 3, 999, status="cancelled")  # cancelled orders are not sales

    g = await growth(client, world)
    assert g["last_30_days"]["now"]["revenue_paise"] == 40000 and g["last_30_days"]["now"]["orders"] == 2
    assert g["last_30_days"]["before"]["revenue_paise"] == 10000
    assert g["last_30_days"]["change_pct"]["revenue"] == 300.0
    assert g["baseline"] is None and g["vs_baseline"] is None
    assert sum(m["revenue_paise"] for m in g["monthly"]) >= 40000 and len(g["daily"]) == 60

    res = await client.put("/v1/growth/baseline", json={"monthly_sales_rupees": 250, "monthly_orders": 4}, headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    g = await growth(client, world)
    assert g["baseline"]["monthly_sales_paise"] == 25000
    assert g["vs_baseline"]["revenue_pct"] == 60.0 and g["vs_baseline"]["orders_pct"] == -50.0

    assert (await client.delete("/v1/growth/baseline", headers=bearer(world["owner_a"]))).status_code == 204
    assert (await growth(client, world))["baseline"] is None


@pytest.mark.asyncio
async def test_only_the_owner_sees_growth_and_sets_the_baseline(client, world):
    assert (await client.get("/v1/growth", headers=bearer(world["staff_a"]))).status_code == 403
    res = await client.put("/v1/growth/baseline", json={"monthly_sales_rupees": 1, "monthly_orders": 1}, headers=bearer(world["staff_a"]))
    assert res.status_code == 403
    bad = await client.put("/v1/growth/baseline", json={"monthly_sales_rupees": -5, "monthly_orders": 1}, headers=bearer(world["owner_a"]))
    assert bad.status_code == 422


@pytest.mark.asyncio
async def test_what_hellotable_brought_in_and_who_came_back(client, world):
    db, cafe = world["db"], world["cafe_a"]
    await add_order(db, cafe, 2, 300, source="ai_waiter")
    await add_order(db, cafe, 2, 150, items=[
        {"item_id": "a", "name": "Burger", "quantity": 1, "line_total_paise": 10000},
        {"item_id": "b", "name": "Cold Coffee", "quantity": 2, "line_total_paise": 5000, "source": "suggestion"},
    ])
    await add_order(db, cafe, 1, 90, applied_deal_code="WELCOME50", discount_paise=9000)
    # 9876500001 ordered 50 days ago and again now (returning); 9876500002 is new
    await add_order(db, cafe, 50, 100, customer_phone="9876500001")
    await add_order(db, cafe, 4, 100, customer_phone="9876500001")
    await add_order(db, cafe, 4, 100, customer_phone="9876500002")

    g = await growth(client, world)
    a = g["attribution"]
    assert a["ai_waiter"] == {"orders": 1, "revenue_paise": 30000}
    assert a["suggestions"] == {"items": 2, "revenue_paise": 5000}
    assert a["deals"] == {"orders": 1, "revenue_paise": 9000, "discount_paise": 9000}
    assert g["guests"]["new"] == 1 and g["guests"]["returning"] == 1 and g["guests"]["repeat_rate_pct"] == 50.0
    assert g["guests"]["orders_without_phone"] == 3


@pytest.mark.asyncio
async def test_the_visit_funnel_counts_each_guest_once_a_day(client, world):
    db = world["db"]
    for event in ("scan", "scan", "menu_view", "add_to_cart"):
        res = await client.post("/v1/public/events", json={"cafe_slug": "cafe-alpha", "type": event, "visitor_id": VISITOR, "table_number": "2"})
        assert res.status_code == 204, res.text
    await client.post("/v1/public/events", json={"cafe_slug": "cafe-alpha", "type": "scan", "visitor_id": "someone-else-999"})

    item = await db.menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})
    order = await client.post("/v1/public/orders", json={
        "cafe_slug": "cafe-alpha", "table_number": "2", "guest_name": "Ravi", "payment_method": "counter",
        "visitor_id": VISITOR, "items": [{"id": str(item["_id"]), "quantity": 1, "source": "suggestion"}],
    })
    assert order.status_code == 200, order.text
    stored = await db.orders.find_one({"order_no": order.json()["orderId"]})
    assert stored["visitor_id"] == VISITOR and stored["items"][0]["source"] == "suggestion"

    steps = {s["key"]: s for s in (await growth(client, world))["funnel"]["steps"]}
    assert [steps[k]["visitors"] for k in ("scan", "menu_view", "add_to_cart", "ordered")] == [2, 1, 1, 1]
    assert steps["ordered"]["pct_of_first"] == 50.0


@pytest.mark.asyncio
async def test_events_reject_unknown_steps_ids_and_restaurants(client, world):
    ok = {"cafe_slug": "cafe-alpha", "type": "scan", "visitor_id": VISITOR}
    assert (await client.post("/v1/public/events", json={**ok, "type": "purchase"})).status_code == 422
    assert (await client.post("/v1/public/events", json={**ok, "visitor_id": "bad id!"})).status_code == 422
    assert (await client.post("/v1/public/events", json={**ok, "cafe_slug": "no-such-cafe"})).status_code == 404
    # an unknown dish source is not stored
    item = await world["db"].menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})
    res = await client.post("/v1/public/orders", json={
        "cafe_slug": "cafe-alpha", "table_number": "2", "guest_name": "Ravi", "payment_method": "counter",
        "items": [{"id": str(item["_id"]), "quantity": 1, "source": "hacked"}],
    })
    stored = await world["db"].orders.find_one({"order_no": res.json()["orderId"]})
    assert stored["items"][0]["source"] is None


@pytest.mark.asyncio
async def test_dishes_rising_falling_and_not_ordered(client, world):
    db, cafe = world["db"], world["cafe_a"]
    burger = {"item_id": "b", "name": "Signature Crispy Burger", "quantity": 3, "line_total_paise": 30000}
    fries_now = {"item_id": "f", "name": "Masala French Fries", "quantity": 1, "line_total_paise": 10000}
    fries_before = {**fries_now, "quantity": 4}
    await add_order(db, cafe, 3, 400, items=[burger, fries_now])
    await add_order(db, cafe, 45, 400, items=[fries_before])

    items = (await growth(client, world))["items"]
    assert items["rising"][0] == {"name": "Signature Crispy Burger", "now": 3, "before": 0, "change": 3}
    assert items["falling"][0]["name"] == "Masala French Fries" and items["falling"][0]["change"] == -3
    assert "Classic Cold Coffee" in items["not_ordered"]  # on the menu, not ordered in 30 days


@pytest.mark.asyncio
async def test_orders_from_guests_never_seen_opening_the_link_do_not_inflate_the_funnel(client, world):
    db = world["db"]
    await client.post("/v1/public/events", json={"cafe_slug": "cafe-alpha", "type": "scan", "visitor_id": VISITOR})
    await add_order(db, world["cafe_a"], 1, 100, visitor_id=VISITOR)
    await add_order(db, world["cafe_a"], 1, 100, visitor_id="visited-before-tracking")
    steps = {s["key"]: s["visitors"] for s in (await growth(client, world))["funnel"]["steps"]}
    assert steps["scan"] == 1 and steps["ordered"] == 1


@pytest.mark.asyncio
async def test_funnel_checkout_step_monotonicity_biggest_drop_and_window(client, world):
    db, cafe = world["db"], world["cafe_a"]
    # 4 guests scan; 3 browse menu; 2 add to cart; 2 open checkout; 1 orders -> biggest drop is menu -> cart (1) or scan -> menu (1)
    for vid in ("guest-0001", "guest-0002", "guest-0003", "guest-0004"):
        assert (await client.post("/v1/public/events", json={"cafe_slug": "cafe-alpha", "type": "scan", "visitor_id": vid})).status_code == 204
    for vid in ("guest-0001", "guest-0002", "guest-0003", "guest-0004"):
        assert (await client.post("/v1/public/events", json={"cafe_slug": "cafe-alpha", "type": "menu_view", "visitor_id": vid})).status_code == 204
    # A returning visitor who only fired menu_view without scanning must NOT inflate menu_view above scan (never >100%)
    assert (await client.post("/v1/public/events", json={"cafe_slug": "cafe-alpha", "type": "menu_view", "visitor_id": "returning-no-scan"})).status_code == 204
    # Only 1 guest adds to cart and opens checkout (3 dropped between menu_view and add_to_cart!)
    assert (await client.post("/v1/public/events", json={"cafe_slug": "cafe-alpha", "type": "add_to_cart", "visitor_id": "guest-0001"})).status_code == 204
    assert (await client.post("/v1/public/events", json={"cafe_slug": "cafe-alpha", "type": "checkout_open", "visitor_id": "guest-0001"})).status_code == 204
    await add_order(db, cafe, 0, 200, visitor_id="guest-0001")

    # Older scan 20 days ago should show in 30d window, NOT in 7d window
    await db.diner_events.insert_one({
        "cafe_id": cafe, "type": "scan", "visitor_id": "old-guest-001", "day": "2026-01-01",
        "created_at": utcnow() - timedelta(days=20),
    })

    g7 = (await client.get("/v1/growth", params={"funnel_days": 7}, headers=bearer(world["owner_a"]))).json()["funnel"]
    steps7 = {s["key"]: s for s in g7["steps"]}
    assert [steps7[k]["visitors"] for k in ("scan", "menu_view", "add_to_cart", "checkout_open", "ordered")] == [4, 4, 1, 1, 1]
    assert steps7["menu_view"]["pct_of_first"] == 100.0
    assert g7["conversion_pct"] == 25.0
    assert g7["biggest_drop"]["from_key"] == "menu_view"
    assert g7["biggest_drop"]["to_key"] == "add_to_cart"
    assert g7["biggest_drop"]["dropped"] == 3
    assert g7["biggest_drop"]["drop_pct"] == 75.0
    assert g7["biggest_drop"]["tip"]

    g30 = (await client.get("/v1/growth", params={"funnel_days": 30}, headers=bearer(world["owner_a"]))).json()["funnel"]
    assert g30["steps"][0]["visitors"] == 5
