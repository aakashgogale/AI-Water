import asyncio
import pytest


async def _open_session(client, cafe_slug="cafe-alpha", table="1"):
    res = await client.post("/v1/public/sessions", json={"cafe_slug": cafe_slug, "table_number": table})
    assert res.status_code == 200, res.text
    data = res.json()
    return {
        "token": data["session_token"],
        "session_id": data["session_id"],
        "headers": {"X-Customer-Session": data["session_token"]},
    }


async def _menu_items(client, cafe_slug="cafe-alpha"):
    res = await client.get("/v1/public/menu", params={"cafe_slug": cafe_slug})
    assert res.status_code == 200, res.text
    return res.json()["items"]


@pytest.mark.asyncio
async def test_group_order_full_lifecycle(client, world):
    items = await _menu_items(client)
    assert len(items) >= 2
    dish_a, dish_b = items[0], items[1]

    # Two friends scan the same Table 1 QR
    rahul = await _open_session(client, "cafe-alpha", "1")
    priya = await _open_session(client, "cafe-alpha", "1")

    # Rahul adds an item BEFORE starting the group; it should migrate into the shared cart
    r = await client.post("/v1/cart/items", json={"item_id": dish_a["id"], "quantity": 1}, headers=rahul["headers"])
    assert r.status_code == 200

    # Rahul starts the group order
    r = await client.post("/v1/group-order", json={"name": "Rahul"}, headers=rahul["headers"])
    assert r.status_code == 200, r.text
    group = r.json()
    assert group["is_host"] is True
    assert group["host_name"] == "Rahul"
    assert group["total_items"] == 1
    assert len(group["code"]) == 6

    # Priya (same Table 1) auto-discovers the active group on her table!
    r = await client.get("/v1/group-order/current", headers=priya["headers"])
    assert r.status_code == 200
    state = r.json()
    assert state["active_group"] is None
    assert state["table_group"] is not None
    assert state["table_group"]["code"] == group["code"]
    assert state["table_group"]["host_name"] == "Rahul"

    # Priya also adds an item to her personal cart before joining
    r = await client.post("/v1/cart/items", json={"item_id": dish_b["id"], "quantity": 2}, headers=priya["headers"])
    assert r.status_code == 200

    # Priya joins the group on Table 1 (no code needed for same-table auto-join; her cart merges!)
    r = await client.post("/v1/group-order/join", json={"name": "Priya", "merge_cart": True}, headers=priya["headers"])
    assert r.status_code == 200, r.text
    joined = r.json()
    assert joined["is_host"] is False
    assert len(joined["participants"]) == 2
    assert joined["total_items"] == 3

    # Both Rahul and Priya see the exact same shared cart with per-person attribution
    cart_r = (await client.get("/v1/cart", headers=rahul["headers"])).json()
    cart_p = (await client.get("/v1/cart", headers=priya["headers"])).json()
    assert len(cart_r["items"]) == 2
    assert len(cart_p["items"]) == 2
    assert cart_r["group_id"] == group["group_id"]
    names_by_item = {line["item_id"]: line["added_by_name"] for line in cart_r["items"]}
    assert names_by_item[dish_a["id"]] == "Rahul"
    assert names_by_item[dish_b["id"]] == "Priya"

    # Priya ALSO adds dish_a -> stays a separate attributed line so everyone sees who added what
    r = await client.post("/v1/cart/items", json={"item_id": dish_a["id"], "quantity": 1}, headers=priya["headers"])
    assert r.status_code == 200
    cart_after = r.json()
    assert len(cart_after["items"]) == 3

    # Permissions: Priya CANNOT edit Rahul's line or clear the whole cart or place the order
    rahul_line = next(l for l in cart_after["items"] if l["added_by_session_id"] == rahul["session_id"])
    priya_line = next(l for l in cart_after["items"] if l["added_by_session_id"] == priya["session_id"])

    r = await client.patch(f"/v1/cart/items/{rahul_line['line_id']}", json={"quantity": 5}, headers=priya["headers"])
    assert r.status_code == 403

    r = await client.delete("/v1/cart", headers=priya["headers"])
    assert r.status_code == 403

    r = await client.post(
        "/v1/public/orders",
        json={"cafe_slug": "cafe-alpha", "table_number": "1", "guest_name": "Priya", "phone": "9876543210", "payment_method": "counter"},
        headers=priya["headers"],
    )
    assert r.status_code == 403
    assert "Rahul" in r.json()["detail"]

    # Priya CAN edit her own line
    r = await client.patch(f"/v1/cart/items/{priya_line['line_id']}", json={"quantity": 1}, headers=priya["headers"])
    assert r.status_code == 200

    # Priya marks herself ready; adding an item auto-unsets ready
    r = await client.patch("/v1/group-order/me", json={"is_ready": True}, headers=priya["headers"])
    assert r.status_code == 200
    p_me = next(p for p in r.json()["participants"] if p["session_id"] == priya["session_id"])
    assert p_me["is_ready"] is True

    # Host locks the cart -> Priya gets 423 Locked, Host can still edit
    r = await client.post("/v1/group-order/lock", json={"locked": True}, headers=rahul["headers"])
    assert r.status_code == 200
    assert r.json()["locked"] is True

    r = await client.post("/v1/cart/items", json={"item_id": dish_b["id"], "quantity": 1}, headers=priya["headers"])
    assert r.status_code == 423

    # Host places ONE combined group order
    r = await client.post(
        "/v1/public/orders",
        json={"cafe_slug": "cafe-alpha", "table_number": "1", "guest_name": "Rahul", "phone": "9876543210", "payment_method": "counter"},
        headers=rahul["headers"],
    )
    assert r.status_code == 200, r.text
    placed = r.json()
    assert placed["trackingToken"]
    assert placed["groupOrder"]["group_id"] == group["group_id"]
    assert set(placed["groupOrder"]["participants"]) == {"Rahul", "Priya"}
    assert len(placed["items"]) == 3
    assert any(i.get("addedByName") == "Priya" for i in placed["items"])

    # Shared cart is now empty for BOTH friends, group unlocked & stays active for Round 2
    assert (await client.get("/v1/cart", headers=rahul["headers"])).json()["items"] == []
    assert (await client.get("/v1/cart", headers=priya["headers"])).json()["items"] == []

    p_state = (await client.get("/v1/group-order/current", headers=priya["headers"])).json()["active_group"]
    assert p_state["locked"] is False
    assert p_state["last_order"]["order_id"] == placed["id"]
    assert p_state["last_order"]["tracking_token"] == placed["trackingToken"]
    # Ready flags reset for next round
    assert all(not p["is_ready"] for p in p_state["participants"])

    # Check group.order_placed event was persisted to event store for all participants
    ev = await world["db"].events.find_one({"cafe_id": world["cafe_a"], "event_type": "group.order_placed"})
    assert ev is not None
    assert set(ev["data"]["target_sessions"]) == {rahul["session_id"], priya["session_id"]}


@pytest.mark.asyncio
async def test_group_table_and_tenant_isolation(client, world):
    table1 = await _open_session(client, "cafe-alpha", "1")
    table2 = await _open_session(client, "cafe-alpha", "2")
    other_cafe = await _open_session(client, "cafe-beta", "1")

    r = await client.post("/v1/group-order", json={"name": "Amit"}, headers=table1["headers"])
    assert r.status_code == 200
    code = r.json()["code"]

    # Table 2 sees no table_group and cannot join Table 1's code
    t2_state = (await client.get("/v1/group-order/current", headers=table2["headers"])).json()
    assert t2_state["table_group"] is None
    r = await client.post("/v1/group-order/join", json={"name": "Neha", "code": code}, headers=table2["headers"])
    assert r.status_code == 400
    assert "Table 1" in r.json()["detail"]

    # Cafe Beta cannot join Cafe Alpha's code
    r = await client.post("/v1/group-order/join", json={"name": "Zara", "code": code}, headers=other_cafe["headers"])
    assert r.status_code == 404


@pytest.mark.asyncio
async def test_host_transfer_leave_promotion_and_concurrent_adds(client, world):
    items = await _menu_items(client)
    dish = items[0]

    a = await _open_session(client, "cafe-alpha", "2")
    b = await _open_session(client, "cafe-alpha", "2")
    c = await _open_session(client, "cafe-alpha", "2")

    g = (await client.post("/v1/group-order", json={"name": "Asha"}, headers=a["headers"])).json()
    await client.post("/v1/group-order/join", json={"name": "Bala", "code": g["code"]}, headers=b["headers"])
    await client.post("/v1/group-order/join", json={"name": "Charu", "code": g["code"]}, headers=c["headers"])

    # Concurrent additions from all 3 friends at once should never lose an item
    results = await asyncio.gather(
        client.post("/v1/cart/items", json={"item_id": dish["id"], "quantity": 1}, headers=a["headers"]),
        client.post("/v1/cart/items", json={"item_id": dish["id"], "quantity": 2}, headers=b["headers"]),
        client.post("/v1/cart/items", json={"item_id": dish["id"], "quantity": 3}, headers=c["headers"]),
    )
    assert all(r.status_code == 200 for r in results)

    cart = (await client.get("/v1/cart", headers=a["headers"])).json()
    assert sum(line["quantity"] for line in cart["items"]) == 6
    assert len(cart["items"]) == 3

    # Host transfers host to Charu
    r = await client.post("/v1/group-order/transfer-host", json={"target_session_id": c["session_id"]}, headers=a["headers"])
    assert r.status_code == 200
    assert r.json()["host_session_id"] == c["session_id"]

    # Charu (now host) kicks Asha and removes her items
    r = await client.delete(
        f"/v1/group-order/participants/{a['session_id']}", params={"remove_items": True}, headers=c["headers"]
    )
    assert r.status_code == 200
    assert len(r.json()["participants"]) == 2
    cart = (await client.get("/v1/cart", headers=c["headers"])).json()
    assert sum(line["quantity"] for line in cart["items"]) == 5

    # Charu leaves -> Bala is automatically promoted to host
    r = await client.post("/v1/group-order/leave", json={"remove_my_items": False}, headers=c["headers"])
    assert r.status_code == 200
    assert r.json()["new_host_name"] == "Bala"

    b_group = (await client.get("/v1/group-order/current", headers=b["headers"])).json()["active_group"]
    assert b_group["is_host"] is True

    # Bala closes the group -> shared cart cleared, no active group left
    r = await client.delete("/v1/group-order", headers=b["headers"])
    assert r.status_code == 200
    assert (await client.get("/v1/group-order/current", headers=b["headers"])).json()["active_group"] is None

