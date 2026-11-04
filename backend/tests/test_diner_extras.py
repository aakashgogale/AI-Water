import pytest
from tests.conftest import bearer


async def first_item(db, cafe_id):
    return await db.menu_items.find_one({"cafe_id": cafe_id, "name": "Classic Cold Coffee"})


@pytest.mark.asyncio
async def test_public_session_unlocks_cart_order_and_bill(client, world):
    db = world["db"]
    res = await client.post("/v1/public/sessions", json={"cafe_slug": "cafe-alpha", "table_number": "2"})
    assert res.status_code == 200, res.text
    sess = res.json()
    assert sess["table_number"] == "2" and sess["cafe_name"] == "Cafe Alpha"
    headers = {"X-Customer-Session": sess["session_token"]}

    item = await first_item(db, world["cafe_a"])
    cart = await client.post("/v1/cart/items", json={"item_id": str(item["_id"]), "quantity": 2}, headers=headers)
    assert cart.status_code == 200 and cart.json()["subtotal_paise"] == 24000
    order = await client.post("/v1/orders", json={}, headers=headers)
    assert order.status_code == 200
    stored = await db.orders.find_one({"cafe_id": world["cafe_a"]})
    assert stored["public_token"] and stored["order_no"].startswith("ORD-") and stored["source"] == "qr_customer"

    # the token lets the diner open the bill and the live status without a session
    oid_ = order.json()["id"]
    bill = await client.get(f"/v1/public/orders/{oid_}/bill", params={"token": stored["public_token"]})
    assert bill.status_code == 200
    b = bill.json()
    assert b["total"] == 240.0 and b["items"][0]["quantity"] == 2 and b["bill_number"].startswith("FY")
    html = await client.get(f"/v1/public/orders/{oid_}/bill", params={"token": stored["public_token"], "format": "html"})
    assert html.status_code == 200 and "text/html" in html.headers["content-type"]
    assert (await client.get(f"/v1/public/orders/{oid_}/bill", params={"token": "wrong-token-xx"})).status_code == 404


@pytest.mark.asyncio
async def test_public_session_rejects_unknown_cafe_table_and_pending_cafe(client, world):
    assert (await client.post("/v1/public/sessions", json={"cafe_slug": "ghost", "table_number": "1"})).status_code == 404
    assert (await client.post("/v1/public/sessions", json={"cafe_slug": "cafe-pending", "table_number": "1"})).status_code == 404
    assert (await client.post("/v1/public/sessions", json={"cafe_slug": "cafe-alpha", "table_number": "99"})).status_code == 400


@pytest.mark.asyncio
async def test_bill_unavailable_for_cancelled_orders(client, world):
    db = world["db"]
    item = await first_item(db, world["cafe_a"])
    body = {"cafe_slug": "cafe-alpha", "table_number": "1", "items": [{"id": str(item["_id"]), "quantity": 1}]}
    data = (await client.post("/v1/public/orders", json=body)).json()
    ok = await client.get(f"/v1/public/orders/{data['id']}/bill", params={"token": data["trackingToken"]})
    assert ok.status_code == 200
    await db.orders.update_one({"order_no": data["orderId"]}, {"$set": {"order_status": "cancelled"}})
    gone = await client.get(f"/v1/public/orders/{data['id']}/bill", params={"token": data["trackingToken"]})
    assert gone.status_code == 409


@pytest.mark.asyncio
async def test_audit_log_listing_filters_and_paging(client, world):
    h = bearer(world["admin"])
    await client.post(f"/v1/admin/cafes/{world['pending']}/approve", headers=h)
    await client.post(f"/v1/admin/cafes/{world['cafe_b']}/suspend", headers=h)
    await client.put("/v1/admin/settings", json={"gst_percentage": 12}, headers=h)

    everything = (await client.get("/v1/admin/audit-logs", headers=h)).json()
    assert [e["action"] for e in everything["entries"]] == ["platform.settings", "cafe.suspend", "cafe.approve"]
    top = everything["entries"][0]
    assert top["actor_email"] == world["admin"]["email"] and top["actor_role"] == "platform_admin" and top["meta"] == {"gst_percentage": 12.0}

    cafes = (await client.get("/v1/admin/audit-logs", params={"action": "cafe."}, headers=h)).json()
    assert {e["action"] for e in cafes["entries"]} == {"cafe.suspend", "cafe.approve"}
    assert (await client.get("/v1/admin/audit-logs", params={"target_type": "settings"}, headers=h)).json()["entries"][0]["action"] == "platform.settings"
    assert (await client.get("/v1/admin/audit-logs", params={"actor": "nobody"}, headers=h)).json()["entries"] == []

    first_page = (await client.get("/v1/admin/audit-logs", params={"limit": 2}, headers=h)).json()
    assert len(first_page["entries"]) == 2 and first_page["has_more"] is True
    second = (await client.get("/v1/admin/audit-logs", params={"limit": 2, "before": first_page["entries"][-1]["created_at"]}, headers=h)).json()
    assert [e["action"] for e in second["entries"]] == ["cafe.approve"] and second["has_more"] is False

    assert (await client.get("/v1/admin/audit-logs", headers=bearer(world["owner_a"]))).status_code == 403


@pytest.mark.asyncio
async def test_public_cafe_info_for_welcome_screen(client, world):
    ok = await client.get("/v1/public/cafe-info", params={"cafe_slug": "cafe-alpha", "table_number": "2"})
    assert ok.status_code == 200
    body = ok.json()
    assert body["cafe_name"] == "Cafe Alpha" and body["table_valid"] is True and body["is_accepting_orders"] is True
    assert (await client.get("/v1/public/cafe-info", params={"cafe_slug": "cafe-alpha", "table_number": "99"})).json()["table_valid"] is False
    assert (await client.get("/v1/public/cafe-info", params={"cafe_slug": "cafe-alpha"})).json()["table_valid"] is None
    assert (await client.get("/v1/public/cafe-info", params={"cafe_slug": "cafe-pending"})).status_code == 404
