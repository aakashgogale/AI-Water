import pytest
from tests.conftest import bearer


async def menu_item(db, cafe_id, name="Classic Cold Coffee"):
    return await db.menu_items.find_one({"cafe_id": cafe_id, "name": name})


def order_payload(item_id, **over):
    body = {"cafe_slug": "cafe-alpha", "table_number": "2", "guest_name": "Ravi", "phone": "98765 43210",
            "items": [{"id": item_id, "quantity": 2}], "payment_method": "counter"}
    body.update(over)
    return body


@pytest.mark.asyncio
async def test_public_menu_resolves_only_live_cafes(client, world):
    res = await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})
    assert res.status_code == 200
    data = res.json()
    assert data["cafe_slug"] == "cafe-alpha" and len(data["items"]) == 4
    item = data["items"][0]
    assert item["price"] == item["price_paise"] / 100 and item["isVeg"] is True

    assert (await client.get("/v1/public/menu", params={"cafe_slug": "no-such-cafe"})).status_code == 404
    # a cafe still awaiting approval is invisible to diners
    assert (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-pending"})).status_code == 404


@pytest.mark.asyncio
async def test_public_order_is_priced_from_the_database_not_the_browser(client, world):
    db = world["db"]
    item = await menu_item(db, world["cafe_a"])
    body = order_payload(str(item["_id"]), price=1, total_amount=1, payment_status="Paid Online")
    body["items"][0].update({"price": 0.01, "name": "Free coffee"})
    res = await client.post("/v1/public/orders", json=body)
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["totalAmount"] == 240.0  # 2 x Rs 120, whatever the client claimed
    assert data["orderId"].startswith("ORD-") and data["trackingToken"]

    order = await db.orders.find_one({"order_no": data["orderId"]})
    assert order["total_paise"] == 24000
    assert order["items"][0]["name"] == item["name"]
    assert order["payment_status"] == "unpaid"  # a client claiming "Paid Online" proves nothing
    assert order["customer_phone"] == "9876543210"
    assert order["table_number"] == "2"
    assert await db.customers.find_one({"cafe_id": world["cafe_a"], "phone": "9876543210"})


@pytest.mark.asyncio
async def test_public_order_rejects_bad_input(client, world):
    db = world["db"]
    item = str((await menu_item(db, world["cafe_a"]))["_id"])
    other_cafe_item = str((await menu_item(db, world["cafe_b"]))["_id"])

    assert (await client.post("/v1/public/orders", json=order_payload("not-an-id"))).status_code == 400
    assert (await client.post("/v1/public/orders", json=order_payload(other_cafe_item))).status_code == 400
    assert (await client.post("/v1/public/orders", json=order_payload(item, table_number="99"))).status_code == 400
    assert (await client.post("/v1/public/orders", json=order_payload(item, payment_method="bitcoin"))).status_code == 400
    assert (await client.post("/v1/public/orders", json=order_payload(item, items=[]))).status_code == 400  # empty cart
    assert (await client.post("/v1/public/orders", json=order_payload(item, cafe_slug="ghost"))).status_code == 404
    assert (await client.post("/v1/public/orders", json=order_payload(item, cafe_slug="cafe-pending"))).status_code == 404

    await db.menu_items.update_one({"_id": (await menu_item(db, world["cafe_a"]))["_id"]}, {"$set": {"is_available": False}})
    assert (await client.post("/v1/public/orders", json=order_payload(item))).status_code == 400
    assert await db.orders.count_documents({}) == 0


@pytest.mark.asyncio
async def test_orders_blocked_when_cafe_pauses_or_platform_pauses(client, world):
    db = world["db"]
    item = str((await menu_item(db, world["cafe_a"]))["_id"])

    res = await client.patch("/v1/cafes/settings", json={"is_accepting_orders": False}, headers=bearer(world["staff_a"]))
    assert res.status_code == 200 and res.json()["is_accepting_orders"] is False  # staff may toggle this one setting
    assert (await client.post("/v1/public/orders", json=order_payload(item))).status_code == 403
    assert (await client.patch("/v1/cafes/settings", json={"is_accepting_orders": True}, headers=bearer(world["staff_a"]))).status_code == 200
    assert (await client.post("/v1/public/orders", json=order_payload(item))).status_code == 200

    forbidden = await client.patch("/v1/cafes/settings", json={"name": "Hacked"}, headers=bearer(world["staff_a"]))
    assert forbidden.status_code == 403

    paused = await client.put("/v1/admin/settings", json={"emergency_pause_orders": True}, headers=bearer(world["admin"]))
    assert paused.status_code == 200
    blocked = await client.post("/v1/public/orders", json=order_payload(item))
    assert blocked.status_code == 503
    assert (await client.get("/v1/public/platform-status")).json()["ordering_paused"] is True


@pytest.mark.asyncio
async def test_utr_submission_and_order_tracking(client, world):
    db = world["db"]
    item = str((await menu_item(db, world["cafe_a"]))["_id"])
    res = await client.post("/v1/public/orders", json=order_payload(item, payment_method="upi", utr="ab123456789"))
    assert res.status_code == 200
    data = res.json()
    order = await db.orders.find_one({"order_no": data["orderId"]})
    assert order["payment_status"] == "submitted"
    assert order["payments"][0]["utr"] == "AB123456789" and order["payments"][0]["method"] == "manual_upi"

    # staff see it in the "to verify" count and can approve it
    overview = await client.get("/v1/admin/overview", headers=bearer(world["owner_a"]))
    assert overview.json()["payments_to_verify"] == 1
    ok = await client.post(f"/v1/orders/{data['id']}/verify-payment", json={"action": "approve"}, headers=bearer(world["owner_a"]))
    assert ok.status_code == 200 and ok.json()["payment_status"] == "verified"

    # tracking needs the unguessable token
    token = data["trackingToken"]
    live = await client.get(f"/v1/public/orders/{data['id']}", params={"token": token})
    assert live.status_code == 200 and live.json()["paymentStatus"] == "verified"
    assert (await client.get(f"/v1/public/orders/{data['id']}", params={"token": "wrong-token-value"})).status_code == 404

    # a diner can submit evidence later using the same token
    cash = await client.post("/v1/public/orders", json=order_payload(item))
    cash_data = cash.json()
    sub = await client.post(
        f"/v1/public/orders/{cash_data['id']}/payment-submission", json={"token": cash_data["trackingToken"], "utr": "ZZ9988776655"}
    )
    assert sub.status_code == 200 and sub.json()["paymentStatus"] == "submitted"
    wrong = await client.post(
        f"/v1/public/orders/{cash_data['id']}/payment-submission", json={"token": "nope-nope-nope", "utr": "ZZ9988776655"}
    )
    assert wrong.status_code == 404


@pytest.mark.asyncio
async def test_blocked_diner_cannot_order(client, world):
    db = world["db"]
    item = str((await menu_item(db, world["cafe_a"]))["_id"])
    assert (await client.post("/v1/public/orders", json=order_payload(item))).status_code == 200
    customer = await db.customers.find_one({"phone": "9876543210"})

    res = await client.patch(f"/v1/admin/customers/{customer['_id']}", json={"status": "inactive"}, headers=bearer(world["admin"]))
    assert res.status_code == 200 and res.json()["status"] == "inactive"
    assert (await client.post("/v1/public/orders", json=order_payload(item))).status_code == 403
    # owners cannot flip this platform-level switch
    assert (await client.patch(f"/v1/admin/customers/{customer['_id']}", json={"status": "active"}, headers=bearer(world["owner_a"]))).status_code == 403


@pytest.mark.asyncio
async def test_staff_call_lifecycle_and_realtime_event_names(client, world):
    db = world["db"]
    res = await client.post("/v1/public/staff-calls", json={"cafe_slug": "cafe-alpha", "table_number": "3", "reason": "water", "notes": "no ice"})
    assert res.status_code == 200
    call_id = res.json()["id"]
    assert (await client.post("/v1/public/staff-calls", json={"cafe_slug": "cafe-alpha", "table_number": "99"})).status_code == 400

    # panel contract: status=active, staff role allowed, note exposed
    active = await client.get("/v1/admin/staff-calls", params={"status": "active"}, headers=bearer(world["staff_a"]))
    assert active.status_code == 200
    assert [c["id"] for c in active.json()] == [call_id] and active.json()[0]["note"] == "no ice"

    ack = await client.post(f"/v1/admin/staff-calls/{call_id}/acknowledge", headers=bearer(world["staff_a"]))
    assert ack.status_code == 200 and ack.json()["status"] == "acknowledged" and ack.json()["acknowledged_by"]
    assert (await client.post(f"/v1/admin/staff-calls/{call_id}/acknowledge", headers=bearer(world["staff_a"]))).status_code == 409
    done = await client.post(f"/v1/admin/staff-calls/{call_id}/resolve", headers=bearer(world["staff_a"]))
    assert done.status_code == 200 and done.json()["status"] == "resolved"
    assert (await client.post(f"/v1/admin/staff-calls/{call_id}/resolve", headers=bearer(world["staff_a"]))).status_code == 409
    assert (await client.post(f"/v1/admin/staff-calls/{call_id}/explode", headers=bearer(world["staff_a"]))).status_code == 404

    # another cafe's staff cannot touch it
    assert (await client.post(f"/v1/admin/staff-calls/{call_id}/resolve", headers=bearer(world["owner_b"]))).status_code == 404

    types = {e["event_type"] for e in await db.events.find({"cafe_id": world["cafe_a"]}).to_list(length=50)}
    assert {"staff.called", "staff_call.updated"} <= types


@pytest.mark.asyncio
async def test_public_order_redeems_deal_codes_server_side(client, world):
    db = world["db"]
    item = str((await menu_item(db, world["cafe_a"]))["_id"])
    # 2 x Rs 120 = Rs 240; WELCOME50 = 50% capped at Rs 100, minimum order Rs 200
    ok = await client.post("/v1/public/orders", json=order_payload(item, deal_code=" welcome50 "))
    assert ok.status_code == 200, ok.text
    data = ok.json()
    assert data["discount"] == 100.0 and data["totalAmount"] == 140.0 and data["dealCode"] == "WELCOME50"
    stored = await db.orders.find_one({"order_no": data["orderId"]})
    assert stored["discount_paise"] == 10000 and stored["total_paise"] == 14000 and stored["subtotal_paise"] == 24000

    below_min = order_payload(item, items=[{"id": item, "quantity": 1}], deal_code="WELCOME50")  # Rs 120 < Rs 200
    res = await client.post("/v1/public/orders", json=below_min)
    assert res.status_code == 400 and "at least" in res.json()["detail"]
    assert (await client.post("/v1/public/orders", json=order_payload(item, deal_code="NOPE"))).status_code == 400
    assert await db.orders.count_documents({}) == 1  # rejected attempts never create orders

    # the code is not stackable with a cheaper client claim: the discount cannot be forged
    forged = await client.post("/v1/public/orders", json=order_payload(item, discount=240, total_amount=0))
    assert forged.json()["totalAmount"] == 240.0


@pytest.mark.asyncio
async def test_expired_or_future_deals_are_not_redeemable(client, world):
    from datetime import datetime, timedelta, timezone
    db = world["db"]
    now = datetime.now(timezone.utc)
    item = str((await menu_item(db, world["cafe_a"]))["_id"])
    await db.deals.insert_many([
        {"cafe_id": world["cafe_a"], "code": "OLD10", "title": "Old", "discount_type": "percentage", "discount_value": 10,
         "is_active": True, "valid_until": now - timedelta(days=1), "condition": {"min_cart_total_paise": 0}},
        {"cafe_id": world["cafe_a"], "code": "SOON10", "title": "Soon", "discount_type": "percentage", "discount_value": 10,
         "is_active": True, "valid_from": now + timedelta(days=1), "condition": {"min_cart_total_paise": 0}},
        {"cafe_id": world["cafe_a"], "code": "FLAT30", "title": "Flat", "discount_type": "flat_paise", "discount_value": 3000,
         "is_active": True, "condition": {"min_cart_total_paise": 0}},
    ])
    for code in ("OLD10", "SOON10"):
        res = await client.post("/v1/public/orders", json=order_payload(item, deal_code=code))
        assert res.status_code == 400 and "expired" in res.json()["detail"].lower(), code
    flat = await client.post("/v1/public/orders", json=order_payload(item, deal_code="FLAT30"))
    assert flat.status_code == 200 and flat.json()["totalAmount"] == 210.0

    # the cart flow shares the same rule
    sess = (await client.post("/v1/public/sessions", json={"cafe_slug": "cafe-alpha", "table_number": "1"})).json()
    h = {"X-Customer-Session": sess["session_token"]}
    await client.post("/v1/cart/items", json={"item_id": item, "quantity": 2}, headers=h)
    assert (await client.post("/v1/cart/apply-deal", json={"code": "OLD10"}, headers=h)).status_code == 400
    assert (await client.post("/v1/cart/apply-deal", json={"code": "FLAT30"}, headers=h)).json()["discount_paise"] == 3000

@pytest.mark.asyncio
async def test_owner_storefront_look_reaches_diners(client, world):
    default = (await client.get("/v1/public/cafe-info", params={"cafe_slug": "cafe-alpha"})).json()["storefront"]
    assert default["theme_color"] == "amber" and default["show_specials"] is True and default["logo_url"] is None

    look = {"theme_color": "emerald", "logo_url": "/uploads/logo.png", "welcome_message": "Namaste!",
            "announcement": "Live music at 8", "wifi_name": "Alpha-Guest", "wifi_password": "chai1234",
            "show_specials": False, "show_categories": True}
    res = await client.patch("/v1/cafes/settings", json={"storefront": look}, headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    assert res.json()["storefront"]["theme_color"] == "emerald"
    assert res.json()["storefront_updated_at"]  # publishing time shown in the panel

    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert menu["storefront"]["announcement"] == "Live music at 8" and menu["storefront"]["show_specials"] is False
    info = (await client.get("/v1/public/cafe-info", params={"cafe_slug": "cafe-alpha"})).json()
    assert info["storefront"]["wifi_name"] == "Alpha-Guest"

    # only known accent presets are accepted, and floor staff cannot restyle the page
    bad = await client.patch("/v1/cafes/settings", json={"storefront": {"theme_color": "neon"}}, headers=bearer(world["owner_a"]))
    assert bad.status_code == 422
    staff = await client.patch("/v1/cafes/settings", json={"storefront": look}, headers=bearer(world["staff_a"]))
    assert staff.status_code == 403


@pytest.mark.asyncio
async def test_sizes_are_priced_from_the_database_and_off_categories_are_hidden(client, world):
    db = world["db"]
    item = await menu_item(db, world["cafe_a"])
    item_id = str(item["_id"])
    sizes = [{"id": "half", "name": "Half", "price_paise": 8000}, {"id": "full", "name": "Full", "price_paise": 15000}]
    res = await client.patch(f"/v1/menu/items/{item_id}", json={"variants": sizes, "preparation_time": "10-20 mins"},
                             headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    assert res.json()["variants"][1]["name"] == "Full" and res.json()["preparation_time"] == "10-20 mins"

    order = await client.post("/v1/public/orders", json=order_payload(item_id, items=[
        {"id": item_id, "variant_id": "half", "quantity": 2},
        {"id": item_id, "variant_id": "full", "quantity": 1},
    ]))
    assert order.status_code == 200, order.text
    assert order.json()["totalAmount"] == 310.0  # 2 x Rs 80 + 1 x Rs 150
    stored = await db.orders.find_one({"cafe_id": world["cafe_a"]}, sort=[("created_at", -1)])
    assert {i["name"] for i in stored["items"]} == {f"{item['name']} (Half)", f"{item['name']} (Full)"}

    gone = await client.post("/v1/public/orders", json=order_payload(item_id, items=[{"id": item_id, "variant_id": "xl", "quantity": 1}]))
    assert gone.status_code == 400

    # switching a category off hides its dishes from diners and stops them being ordered
    cat = await db.menu_categories.find_one({"cafe_id": world["cafe_a"], "name": item["category"]})
    if not cat:
        await db.menu_categories.insert_one({"cafe_id": world["cafe_a"], "name": item["category"], "sort_order": 0, "is_active": True})
        cat = await db.menu_categories.find_one({"cafe_id": world["cafe_a"], "name": item["category"]})
    off = await client.patch(f"/v1/admin/menu/categories/{cat['_id']}", json={"is_active": False, "image_url": "/uploads/c.png"},
                             headers=bearer(world["owner_a"]))
    assert off.status_code == 200 and off.json()["image_url"] == "/uploads/c.png"
    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert item_id not in {i["id"] for i in menu["items"]}
    assert (await client.post("/v1/public/orders", json=order_payload(item_id))).status_code == 400


@pytest.mark.asyncio
async def test_new_restaurant_starts_without_demo_dishes_or_coupons(client, world):
    res = await client.post("/v1/auth/register-owner", json={
        "cafe_name": "Fresh Start Cafe", "name": "Asha", "email": "asha@freshstartcafe.com", "phone": "9876500002",
        "password": "FreshStart#2026", "business_type": "cafe", "city": "Pune", "address": "1 MG Road", "upi_id": "fresh@okhdfcbank",
    })
    assert res.status_code == 200, res.text
    db = world["db"]
    cafe = await db.cafes.find_one({"name": "Fresh Start Cafe"})
    cafe_id = str(cafe["_id"])
    assert await db.tables.count_documents({"cafe_id": cafe_id}) == 0  # the restaurant says how many tables it has, in its panel
    assert await db.menu_items.count_documents({"cafe_id": cafe_id}) == 0
    assert await db.menu_categories.count_documents({"cafe_id": cafe_id}) == 0
    assert await db.deals.count_documents({"cafe_id": cafe_id}) == 0  # no 50%-off coupon the owner never made


@pytest.mark.asyncio
async def test_public_menu_shares_the_rates_the_order_total_uses(client, world):
    db = world["db"]
    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert menu["charges"] == {"gst_percent": 0.0, "service_charge_percent": 0.0}  # GST off by default

    await db.cafes.update_one(
        {"slug": "cafe-alpha"},
        {"$set": {"tax_config": {"gst_enabled": True, "gst_rate_percent": 5.0, "service_charge_percent": 10.0}}},
    )
    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert menu["charges"] == {"gst_percent": 5.0, "service_charge_percent": 10.0}

    # The cart's bill uses the same rule: Rs 240 - Rs 100 off = Rs 140, + 5% GST (Rs 7) + 10% service (Rs 14)
    item = str((await menu_item(db, world["cafe_a"]))["_id"])
    data = (await client.post("/v1/public/orders", json=order_payload(item, deal_code="WELCOME50"))).json()
    assert data["discount"] == 100.0 and data["totalAmount"] == 161.0


@pytest.mark.asyncio
async def test_banner_link_reaches_diners_and_rejects_unsafe_links(client, world):
    for link in ("https://instagram.com/cafealpha", "/user/menu?category=drinks"):
        res = await client.patch("/v1/cafes/settings", json={"storefront": {"banner_link": f"  {link} "}}, headers=bearer(world["owner_a"]))
        assert res.status_code == 200, res.text
        menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
        assert menu["storefront"]["banner_link"] == link

    for bad in ("javascript:alert(1)", "//evil.example", "data:text/html,hi", "instagram.com/cafe"):
        res = await client.patch("/v1/cafes/settings", json={"storefront": {"banner_link": bad}}, headers=bearer(world["owner_a"]))
        assert res.status_code == 422, bad

    cleared = await client.patch("/v1/cafes/settings", json={"storefront": {"banner_link": "  "}}, headers=bearer(world["owner_a"]))
    assert cleared.json()["storefront"]["banner_link"] is None


@pytest.mark.asyncio
async def test_veg_non_veg_and_egg_follow_the_panel_rule(client, world):
    db = world["db"]
    base = {"cafe_id": world["cafe_a"], "category": "Quick Bites & Snacks", "price_paise": 10000, "status": "published",
            "is_available": True, "description": ""}
    await db.menu_items.insert_many([
        {**base, "name": "No Tag Fries", "dietary_tags": []},  # the panel shows an untagged dish as Veg
        {**base, "name": "Egg Roll", "dietary_tags": ["egg"]},
        {**base, "name": "Chicken Roll", "dietary_tags": ["Non-Veg"]},
        {**base, "name": "Jain Bowl", "dietary_tags": ["veg", "jain"]},
    ])
    items = {i["name"]: i for i in (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()["items"]}
    assert (items["No Tag Fries"]["foodType"], items["No Tag Fries"]["isVeg"]) == ("veg", True)
    assert (items["Egg Roll"]["foodType"], items["Egg Roll"]["isVeg"]) == ("egg", False)
    assert (items["Chicken Roll"]["foodType"], items["Chicken Roll"]["isVeg"]) == ("non-veg", False)
    assert items["Jain Bowl"]["foodType"] == "veg"


@pytest.mark.asyncio
async def test_upi_orders_tell_the_diner_whom_to_pay(client, world):
    db = world["db"]
    assert (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()["payments"] == {"upi": True, "online": False, "pay_first": False}

    item = str((await menu_item(db, world["cafe_a"]))["_id"])
    upi = (await client.post("/v1/public/orders", json=order_payload(item, payment_method="upi"))).json()
    assert upi["upi"] == {"payee": "cafe@okaxis", "name": upi["cafeName"]}
    tracked = (await client.get(f"/v1/public/orders/{upi['id']}", params={"token": upi["trackingToken"]})).json()
    assert tracked["upi"]["payee"] == "cafe@okaxis"

    # once a reference is sent, or for counter orders, there is nothing to pay by UPI
    paid = await client.post(f"/v1/public/orders/{upi['id']}/payment-submission", json={"token": upi["trackingToken"], "utr": "UTR123456"})
    assert paid.status_code == 200 and "upi" not in paid.json()
    assert "upi" not in (await client.post("/v1/public/orders", json=order_payload(item))).json()

    # a restaurant without a UPI ID is not offered as UPI
    await db.cafes.update_one({"slug": "cafe-alpha"}, {"$set": {"upi_id": ""}})
    assert (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()["payments"] == {"upi": False, "online": False, "pay_first": False}


@pytest.mark.asyncio
async def test_sign_up_keeps_the_cuisine_typed_and_never_invents_a_tagline(client, world):
    res = await client.post("/v1/auth/register-owner", json={
        "cafe_name": "Naga Kitchen", "name": "Imli", "email": "imli@nagakitchen.com", "phone": "9876500003",
        "password": "NagaKitchen#2026", "business_type": "restaurant", "cuisine": "Naga", "city": "Pune",
        "address": "2 FC Road", "upi_id": "naga@okhdfcbank",
    })
    assert res.status_code == 200, res.text
    cafe = await world["db"].cafes.find_one({"name": "Naga Kitchen"})
    assert cafe["cuisine"] == "Naga"
    assert cafe["tagline"] is None  # used to be "Artisan Restaurant & Handcrafted Dining", shown to diners


@pytest.mark.asyncio
async def test_a_link_without_a_valid_table_lists_the_real_tables(client, world):
    db = world["db"]
    cafe_id = world["cafe_a"]
    await db.tables.insert_many([
        {"cafe_id": cafe_id, "number": "10", "name": "Terrace 10", "is_active": True},
        {"cafe_id": cafe_id, "number": "11", "name": "Old 11", "is_active": False},
    ])
    info = (await client.get("/v1/public/cafe-info", params={"cafe_slug": "cafe-alpha"})).json()
    numbers = [t["number"] for t in info["tables"]]
    assert "10" in numbers and "11" not in numbers  # switched-off tables are not offered
    assert numbers.index("2") < numbers.index("10")  # natural order, not "10" before "2"
    assert {"number": "10", "name": "Terrace 10"} in info["tables"]

    wrong = (await client.get("/v1/public/cafe-info", params={"cafe_slug": "cafe-alpha", "table_number": "99"})).json()
    assert wrong["table_valid"] is False and wrong["tables"]
    right = (await client.get("/v1/public/cafe-info", params={"cafe_slug": "cafe-alpha", "table_number": "2"})).json()
    assert right["table_valid"] is True and right["tables"] is None  # a normal table scan stays light


@pytest.mark.asyncio
async def test_order_tracking_shows_stage_times_and_prep_estimate(client, world):
    from datetime import datetime, timedelta, timezone
    from app.modules.orders import router as orders_router

    db = world["db"]
    orders_router._prep_cache.clear()
    item = str((await menu_item(db, world["cafe_a"]))["_id"])
    data = (await client.post("/v1/public/orders", json=order_payload(item))).json()
    assert data["prepEstimateMinutes"] == orders_router.DEFAULT_PREP_MINUTES  # no history yet
    assert [s["status"] for s in data["timeline"]] == ["new"] and data["placedAt"]

    moved = await client.post(f"/v1/orders/{data['id']}/transition", json={"to_status": "preparing"}, headers=bearer(world["owner_a"]))
    assert moved.status_code == 200, moved.text
    live = (await client.get(f"/v1/public/orders/{data['id']}", params={"token": data["trackingToken"]})).json()
    assert live["orderStatus"] == "preparing"
    assert [s["status"] for s in live["timeline"]] == ["new", "preparing"]
    assert live["stageSince"] == live["timeline"][-1]["at"]
    assert live["stageSince"].endswith(("+00:00", "Z"))  # aware UTC, so phones compute ages correctly

    # Once the restaurant has finished orders, a dish with no prep time of its own (and too little history of
    # its own) is estimated at the restaurant's typical preparing -> ready time. An order keeps the estimate
    # it was placed with, so the new time shows on the next order.
    start = datetime(2026, 11, 1, 12, 0, tzinfo=timezone.utc)
    for minutes in (6, 8, 30):
        await db.orders.insert_one({
            "cafe_id": world["cafe_a"], "created_at": start, "order_status": "completed",
            "status_history": [
                {"status": "order:preparing", "timestamp": start},
                {"status": "order:ready", "timestamp": start + timedelta(minutes=minutes)},
            ],
        })
    orders_router._prep_cache.clear()
    live = (await client.get(f"/v1/public/orders/{data['id']}", params={"token": data["trackingToken"]})).json()
    assert live["prepEstimateMinutes"] == orders_router.DEFAULT_PREP_MINUTES  # unchanged for this order
    later = (await client.post("/v1/public/orders", json=order_payload(item))).json()
    assert later["prepEstimateMinutes"] == 8 and later["estimateSource"] == "typical"  # median of 6, 8, 30
