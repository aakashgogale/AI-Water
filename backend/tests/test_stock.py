import asyncio

import pytest

from app.modules.orders.models import OrderStatus
from app.modules.orders.repository import OrderRepository
from tests.conftest import bearer


async def _item(db, cafe_id, name):
    return str((await db.menu_items.find_one({"cafe_id": cafe_id, "name": name}))["_id"])


async def _stock(db, item_id):
    from bson import ObjectId
    return (await db.menu_items.find_one({"_id": ObjectId(item_id)}))["stock"]


def order(item, qty=1):
    return {"cafe_slug": "cafe-alpha", "table_number": "2", "guest_name": "Ravi",
            "items": [{"id": item, "quantity": qty}], "payment_method": "counter"}


@pytest.mark.asyncio
async def test_orders_take_stock_and_the_dish_sells_out(client, world):
    db = world["db"]
    fries = await _item(db, world["cafe_a"], "Masala French Fries")
    coffee = await _item(db, world["cafe_a"], "Classic Cold Coffee")
    res = await client.patch(f"/v1/menu/items/{fries}", json={"track_stock": True, "stock": 3, "stock_low_at": 1}, headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    assert res.json()["track_stock"] is True and res.json()["stock"] == 3

    first = await client.post("/v1/public/orders", json=order(fries, 2))
    assert first.status_code == 200 and await _stock(db, fries) == 1
    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    row = next(i for i in menu["items"] if i["id"] == fries)
    assert row["stock_left"] == 1 and "stock" not in row          # "Only 1 left"; the raw count stays private

    too_many = await client.post("/v1/public/orders", json=order(fries, 2))
    assert too_many.status_code == 400 and "Only 1 left" in too_many.json()["detail"]
    assert await _stock(db, fries) == 1                            # a refused order takes nothing

    last = await client.post("/v1/public/orders", json=order(fries, 1))
    assert last.status_code == 200 and await _stock(db, fries) == 0
    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert next(i for i in menu["items"] if i["id"] == fries)["is_available"] is False   # sold out for guests
    sold_out = await client.post("/v1/public/orders", json=order(fries))
    assert sold_out.status_code == 400 and "sold out" in sold_out.json()["detail"]
    pos = await client.post("/v1/pos/orders", json={"order_type": "takeaway", "items": [{"id": fries}]}, headers=bearer(world["staff_a"]))
    assert pos.status_code == 400                                   # the counter cannot sell it either
    event = await db.events.find_one({"event_type": "menu.stock", "data.sold_out": True})
    assert event and event["data"]["name"] == "Masala French Fries"

    # A dish without tracking is unlimited, exactly as before.
    assert (await client.post("/v1/public/orders", json=order(coffee, 40))).status_code == 200

    # Cancelling gives the portions back, once.
    oid = first.json()["id"]
    cancel = await client.post(f"/v1/orders/{oid}/transition", json={"to_status": "cancelled"}, headers=bearer(world["owner_a"]))
    assert cancel.status_code == 200 and await _stock(db, fries) == 2
    again = await client.post(f"/v1/orders/{oid}/transition", json={"to_status": "cancelled"}, headers=bearer(world["owner_a"]))
    assert again.status_code == 400 and await _stock(db, fries) == 2

    # Expiry (the unpaid-order sweeper uses the same transition) also gives them back.
    expiring = (await client.post("/v1/public/orders", json=order(fries, 1))).json()
    assert await _stock(db, fries) == 1
    await OrderRepository(db).atomic_transition_order(world["cafe_a"], expiring["id"], [OrderStatus.NEW], OrderStatus.EXPIRED, "sweeper")
    assert await _stock(db, fries) == 2


@pytest.mark.asyncio
async def test_two_guests_cannot_both_get_the_last_portion(client, world):
    db = world["db"]
    fries = await _item(db, world["cafe_a"], "Masala French Fries")
    await client.patch(f"/v1/menu/items/{fries}", json={"track_stock": True, "stock": 1}, headers=bearer(world["owner_a"]))
    results = await asyncio.gather(*(client.post("/v1/public/orders", json=order(fries)) for _ in range(3)))
    assert sorted(r.status_code for r in results) == [200, 400, 400]
    assert await _stock(db, fries) == 0


@pytest.mark.asyncio
async def test_restock_screen_and_morning_refill(client, world):
    db = world["db"]
    fries = await _item(db, world["cafe_a"], "Masala French Fries")
    roll = await _item(db, world["cafe_a"], "Paneer Tikka Roll")

    # Turning tracking on from the stock screen (staff can do this mid-service).
    res = await client.post(f"/v1/stock/{fries}", json={"set": 0}, headers=bearer(world["staff_a"]))
    assert res.status_code == 200 and res.json()["state"] == "sold_out"
    rows = (await client.get("/v1/stock", headers=bearer(world["staff_a"]))).json()
    assert rows[0]["id"] == fries and rows[-1]["state"] == "untracked"    # sold out first
    added = await client.post(f"/v1/stock/{fries}", json={"add": 5}, headers=bearer(world["staff_a"]))
    assert added.json()["stock"] == 5 and added.json()["state"] == "ok"
    fewer = await client.post(f"/v1/stock/{fries}", json={"add": -9}, headers=bearer(world["staff_a"]))
    assert fewer.json()["stock"] == 0                                       # never below zero
    assert (await client.post(f"/v1/stock/{fries}", json={"set": -1}, headers=bearer(world["staff_a"]))).status_code == 422
    assert (await client.post(f"/v1/stock/{fries}", json={"set": 1, "add": 1}, headers=bearer(world["staff_a"]))).status_code == 422
    assert (await client.post(f"/v1/stock/{fries}", json={"set": 1}, headers=bearer(world["owner_b"]))).status_code == 404

    # "20 rolls every morning": yesterday's leftovers are replaced by today's batch.
    await client.patch(f"/v1/menu/items/{roll}", json={"track_stock": True, "stock": 2, "stock_daily": 20}, headers=bearer(world["owner_a"]))
    assert await _stock(db, roll) == 2                                       # typed today: today's count is kept
    await db.menu_items.update_one({"name": "Paneer Tikka Roll"}, {"$set": {"stock_reset_day": "2000-01-01"}})
    rows = (await client.get("/v1/stock", headers=bearer(world["staff_a"]))).json()
    assert next(r for r in rows if r["id"] == roll)["stock"] == 20
    await client.post("/v1/public/orders", json=order(roll, 3))
    rows = (await client.get("/v1/stock", headers=bearer(world["staff_a"]))).json()
    assert next(r for r in rows if r["id"] == roll)["stock"] == 17           # not refilled twice in a day

    # Turning tracking off makes the dish unlimited again.
    await client.patch(f"/v1/menu/items/{fries}", json={"track_stock": False}, headers=bearer(world["owner_a"]))
    assert (await client.post("/v1/public/orders", json=order(fries, 10))).status_code == 200
