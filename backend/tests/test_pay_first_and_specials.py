"""Pay first (the kitchen waits for payment) and today's special (ends at midnight on its own)."""
from datetime import timedelta

import pytest
from bson import ObjectId

from app.modules.menu.stock import today_ist
from app.timeutil import IST, utcnow
from tests.conftest import bearer


async def menu_item(db, cafe_id, name="Classic Cold Coffee"):
    return await db.menu_items.find_one({"cafe_id": cafe_id, "name": name})


def order_payload(item_id, **over):
    body = {"cafe_slug": "cafe-alpha", "table_number": "2", "guest_name": "Ravi", "phone": "98765 43210",
            "items": [{"id": item_id, "quantity": 1}], "payment_method": "counter"}
    body.update(over)
    return body


async def set_cafe(db, cafe_id, **fields):
    await db.cafes.update_one({"_id": ObjectId(cafe_id)}, {"$set": fields})


async def public_menu(client):
    res = await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})
    assert res.status_code == 200, res.text
    return res.json()


@pytest.mark.asyncio
async def test_pay_first_holds_the_order_until_paid_and_refuses_cash(client, world):
    db = world["db"]
    await set_cafe(db, world["cafe_a"], payment_mode="pay_now", upi_id="alpha@okaxis")
    item = str((await menu_item(db, world["cafe_a"]))["_id"])

    assert (await public_menu(client))["payments"]["pay_first"] is True

    for method in ("counter", "cash", "card"):
        res = await client.post("/v1/public/orders", json=order_payload(item, payment_method=method))
        assert res.status_code == 400, method

    res = await client.post("/v1/public/orders", json=order_payload(item, payment_method="upi"))
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["orderStatus"] == "awaiting_payment"
    assert data["upi"]["payee"] == "alpha@okaxis"  # the diner is shown who to pay

    # Paid with the order: still waits for the staff to confirm the UTR before the kitchen starts.
    res = await client.post("/v1/public/orders", json=order_payload(item, payment_method="upi", utr="ab123456789"))
    assert res.status_code == 200, res.text
    assert res.json()["orderStatus"] == "awaiting_payment"
    assert res.json()["paymentStatus"] == "submitted"


@pytest.mark.asyncio
async def test_pay_first_without_a_way_to_pay_sends_orders_to_the_kitchen(client, world):
    db = world["db"]
    await set_cafe(db, world["cafe_a"], payment_mode="pay_now", upi_id="")
    item = str((await menu_item(db, world["cafe_a"]))["_id"])

    assert (await public_menu(client))["payments"]["pay_first"] is False
    res = await client.post("/v1/public/orders", json=order_payload(item))
    assert res.status_code == 200, res.text
    assert res.json()["orderStatus"] == "new"


@pytest.mark.asyncio
async def test_pay_after_is_unchanged(client, world):
    db = world["db"]
    item = str((await menu_item(db, world["cafe_a"]))["_id"])  # cafe A is pay after, with a UPI ID
    assert (await public_menu(client))["payments"]["pay_first"] is False
    res = await client.post("/v1/public/orders", json=order_payload(item))
    assert res.status_code == 200, res.text
    assert res.json()["orderStatus"] == "new"


@pytest.mark.asyncio
async def test_pay_after_holds_an_order_the_diner_chose_to_pay_by_upi(client, world):
    db = world["db"]
    item = str((await menu_item(db, world["cafe_a"]))["_id"])  # cafe A is pay after, with a UPI ID

    # Cash and card still go straight to the kitchen.
    for method in ("counter", "cash", "card"):
        res = await client.post("/v1/public/orders", json=order_payload(item, payment_method=method))
        assert res.status_code == 200, res.text
        assert res.json()["orderStatus"] == "new", method

    # UPI chosen: the kitchen waits for the payment, and staff approval releases it.
    res = await client.post("/v1/public/orders", json=order_payload(item, payment_method="upi"))
    assert res.status_code == 200, res.text
    order = res.json()
    assert order["orderStatus"] == "awaiting_payment"
    sub = await client.post(f"/v1/public/orders/{order['id']}/payment-submission",
                            json={"token": order["trackingToken"], "utr": "UTR555566667777"})
    assert sub.status_code == 200 and sub.json()["orderStatus"] == "awaiting_payment"
    ok = await client.post(f"/v1/orders/{order['id']}/verify-payment", json={"action": "approve"}, headers=bearer(world["owner_a"]))
    assert ok.status_code == 200, ok.text
    assert (await db.orders.find_one({"_id": ObjectId(order["id"])}))["order_status"] == "new"


@pytest.mark.asyncio
async def test_pay_after_upi_without_a_upi_id_is_not_held(client, world):
    db = world["db"]
    await set_cafe(db, world["cafe_a"], upi_id="")
    item = str((await menu_item(db, world["cafe_a"]))["_id"])
    res = await client.post("/v1/public/orders", json=order_payload(item, payment_method="upi"))
    assert res.status_code == 200, res.text
    assert res.json()["orderStatus"] == "new"  # nothing to pay to, so it must not wait


@pytest.mark.asyncio
async def test_approving_a_late_upi_payment_keeps_the_order_where_it_is(client, world):
    db = world["db"]
    item = str((await menu_item(db, world["cafe_a"]))["_id"])
    res = await client.post("/v1/public/orders", json=order_payload(item))  # pays at the counter, goes to the kitchen
    order = res.json()
    await db.orders.update_one({"_id": ObjectId(order["id"])}, {"$set": {"order_status": "served"}})
    sub = await client.post(f"/v1/public/orders/{order['id']}/payment-submission",
                            json={"token": order["trackingToken"], "utr": "UTR111122223333"})
    assert sub.status_code == 200, sub.text
    ok = await client.post(f"/v1/orders/{order['id']}/verify-payment", json={"action": "approve"}, headers=bearer(world["owner_a"]))
    assert ok.status_code == 200, ok.text
    saved = await db.orders.find_one({"_id": ObjectId(order["id"])})
    assert saved["payment_status"] == "verified"
    assert saved["order_status"] == "served"  # not sent back to "new"


@pytest.mark.asyncio
async def test_todays_special_is_set_from_the_panel_and_lapses_at_midnight(client, world):
    db = world["db"]
    item = await menu_item(db, world["cafe_a"])
    item_id = str(item["_id"])

    res = await client.patch(f"/v1/menu/items/{item_id}", json={"special_today": True, "special_note": "  Chef's pick "},
                             headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    assert res.json()["special_today"] is True
    assert res.json()["special_note"] == "Chef's pick"
    assert (await db.menu_items.find_one({"_id": item["_id"]}))["special_on"] == today_ist()

    dish = next(i for i in (await public_menu(client))["items"] if i["id"] == item_id)
    assert dish["isSpecialToday"] is True and dish["specialNote"] == "Chef's pick"
    assert "special_on" not in dish

    # Marked yesterday: no longer today's special, without anyone switching it off.
    yesterday = (utcnow().astimezone(IST) - timedelta(days=1)).date().isoformat()
    await db.menu_items.update_one({"_id": item["_id"]}, {"$set": {"special_on": yesterday}})
    dish = next(i for i in (await public_menu(client))["items"] if i["id"] == item_id)
    assert dish["isSpecialToday"] is False and dish["specialNote"] == ""

    res = await client.patch(f"/v1/menu/items/{item_id}", json={"special_today": False}, headers=bearer(world["owner_a"]))
    assert res.status_code == 200 and res.json()["special_today"] is False
    assert (await db.menu_items.find_one({"_id": item["_id"]}))["special_on"] is None


@pytest.mark.asyncio
async def test_staff_share_the_table_bill_on_whatsapp(client, world):
    db = world["db"]
    item = str((await menu_item(db, world["cafe_a"]))["_id"])
    res = await client.post("/v1/public/orders", json=order_payload(item, table_number="2"))
    assert res.status_code == 200, res.text
    order_id, token = res.json()["id"], res.json()["trackingToken"]

    res = await client.get("/v1/floor/tables/2/bill/share", headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    share = res.json()
    assert share["phone"] == "919876543210"  # the number the guest gave, in WhatsApp's form
    assert "Table 2" in share["text"] and "Classic Cold Coffee x1" in share["text"] and "₹120" in share["text"]
    assert share["links"] == [f"http://localhost:3000/bill/{order_id}?token={token}"]
    assert share["due_paise"] == share["total_paise"] > 0

    # The share link opens the guest's bill.
    bill = await client.get(f"/v1/public/orders/{order_id}/bill", params={"token": token})
    assert bill.status_code == 200

    res = await client.get(f"/v1/floor/orders/{order_id}/bill/share", headers=bearer(world["owner_a"]))
    assert res.status_code == 200 and res.json()["phone"] == "919876543210"

    # Another restaurant never sees this table's or this order's bill.
    assert (await client.get(f"/v1/floor/orders/{order_id}/bill/share", headers=bearer(world["owner_b"]))).status_code == 404
    assert (await client.get("/v1/floor/tables/3/bill/share", headers=bearer(world["owner_a"]))).status_code == 404  # nothing open


@pytest.mark.asyncio
async def test_the_signup_placeholder_upi_is_never_used(client, world):
    db = world["db"]
    await set_cafe(db, world["cafe_a"], payment_mode="pay_now", upi_id="cafe@upi")
    item = str((await menu_item(db, world["cafe_a"]))["_id"])

    payments = (await public_menu(client))["payments"]
    assert payments["pay_first"] is False and payments["upi"] is False  # nobody's account: not offered
    res = await client.post("/v1/public/orders", json=order_payload(item))
    assert res.status_code == 200 and res.json()["orderStatus"] == "new"  # straight to the kitchen, not stuck


@pytest.mark.asyncio
async def test_admin_controls_how_diners_pay(client, world):
    db, a = world["db"], world["cafe_a"]
    await set_cafe(db, a, upi_id="cafe@upi")
    admin = bearer(world["admin"])

    res = await client.patch(f"/v1/admin/cafes/{a}", json={"payment_mode": "pay_now", "upi_id": " alpha@okaxis "}, headers=admin)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["payment_mode"] == "pay_now" and body["upi_id"] == "alpha@okaxis" and body["pay_first_active"] is True
    assert (await public_menu(client))["payments"]["pay_first"] is True

    res = await client.patch(f"/v1/admin/cafes/{a}", json={"payment_mode": "pay_after"}, headers=admin)
    assert res.json()["payment_mode"] == "pay_after" and res.json()["pay_first_active"] is False
    assert (await client.patch(f"/v1/admin/cafes/{a}", json={"upi_id": "not a upi"}, headers=admin)).status_code == 422
    assert (await client.patch(f"/v1/admin/cafes/{a}", json={"payment_mode": "pay_now"}, headers=bearer(world["owner_a"]))).status_code in (401, 403)
