"""
Add-on PR 2: the kiosk running the diner app. A kiosk screen gets a pickup session (no table) from its device token;
the same cart and checkout then make a parcel order with a token, source "kiosk". Table sessions are unchanged.
"""
import pytest

from tests.conftest import bearer
from tests.test_screens import _pair, _setup


@pytest.mark.asyncio
async def test_kiosk_pickup_session_orders_a_parcel(client, world):
    db = world["db"]
    await _setup(world)
    _, device, _ = await _pair(client, world, "kiosk", {"mode": "diner_app", "exit_pin": "2468"})
    who = (await client.get("/v1/device/screen", headers=device)).json()
    assert who["config"]["mode"] == "diner_app" and who["config"]["exit_pin"] == "2468"
    res = await client.post("/v1/device/kiosk/session", headers=device)
    assert res.status_code == 200, res.text
    sess = res.json()
    assert sess["cafe_slug"] == "cafe-alpha"
    headers = {"X-Customer-Session": sess["session_token"]}
    item = await db.menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})
    assert (await client.post("/v1/cart/items", json={"item_id": str(item["_id"]), "quantity": 2}, headers=headers)).status_code == 200
    order = await client.post("/v1/public/orders", json={"cafe_slug": "cafe-alpha", "payment_method": "counter", "guest_name": "Meera"}, headers=headers)
    assert order.status_code == 200, order.text
    doc = await db.orders.find_one({"cafe_id": world["cafe_a"], "source": "kiosk"})
    assert doc["order_type"] == "takeaway" and doc["token_no"] and doc["table_number"] == "" and doc["table_id"] == ""
    # A table session still orders for its table.
    table_sess = (await client.post("/v1/public/sessions", json={"cafe_slug": "cafe-alpha", "table_number": "2"})).json()
    th = {"X-Customer-Session": table_sess["session_token"]}
    await client.post("/v1/cart/items", json={"item_id": str(item["_id"]), "quantity": 1}, headers=th)
    assert (await client.post("/v1/public/orders", json={"cafe_slug": "cafe-alpha", "payment_method": "counter"}, headers=th)).status_code == 200
    dine = await db.orders.find_one({"cafe_id": world["cafe_a"], "table_number": "2"})
    assert dine.get("order_type") in (None, "dine_in") and not dine.get("token_no")
    # Only kiosk screens get pickup sessions; a bad PIN is refused when saved.
    _, board, _ = await _pair(client, world, "menu_board")
    assert (await client.post("/v1/device/kiosk/session", headers=board)).status_code == 403
    screen_id = (await client.get("/v1/screens", headers=bearer(world["owner_a"]))).json()["items"][0]["id"]
    bad = await client.patch(f"/v1/screens/{screen_id}", json={"config": {"exit_pin": "12"}}, headers=bearer(world["owner_a"]))
    assert bad.status_code == 400
