"""
The restaurant's UPI QR code: uploaded in Settings, shown to diners next to the UPI payment link. Restaurants
without a merchant UPI ID rely on it, since UPI apps refuse payment links to personal UPI IDs.
"""
import pytest

from tests.conftest import bearer

QR = "https://pub-example.r2.dev/cafe/qr.png"


async def upi_order(client, db, cafe_id):
    item = await db.menu_items.find_one({"cafe_id": cafe_id, "name": "Classic Cold Coffee"})
    res = await client.post("/v1/public/orders", json={
        "cafe_slug": "cafe-alpha", "table_number": "2", "guest_name": "Ravi", "phone": "98765 43210",
        "items": [{"id": str(item["_id"]), "quantity": 1}], "payment_method": "upi",
    })
    assert res.status_code == 200, res.text
    return res.json()


@pytest.mark.asyncio
async def test_owner_sets_and_clears_the_qr(client, world):
    res = await client.patch("/v1/cafes/settings", json={"upi_qr_url": QR}, headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    assert res.json()["upi_qr_url"] == QR

    res = await client.patch("/v1/cafes/settings", json={"upi_qr_url": ""}, headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    assert res.json()["upi_qr_url"] is None


@pytest.mark.asyncio
async def test_only_uploaded_images_are_accepted(client, world):
    for bad in ("javascript:alert(1)", "http://plain-http.example/qr.png", "data:image/png;base64,AAAA"):
        res = await client.patch("/v1/cafes/settings", json={"upi_qr_url": bad}, headers=bearer(world["owner_a"]))
        assert res.status_code == 422, bad
    res = await client.patch("/v1/cafes/settings", json={"upi_qr_url": "/uploads/cafe/qr.png"}, headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text


@pytest.mark.asyncio
async def test_staff_cannot_change_the_qr(client, world):
    res = await client.patch("/v1/cafes/settings", json={"upi_qr_url": QR}, headers=bearer(world["staff_a"]))
    assert res.status_code == 403


@pytest.mark.asyncio
async def test_diners_get_the_qr_with_the_upi_details(client, world):
    db = world["db"]
    order = await upi_order(client, db, world["cafe_a"])
    assert "qr" not in order["upi"]  # no QR uploaded: same as before, the link and UPI ID only

    await client.patch("/v1/cafes/settings", json={"upi_qr_url": QR}, headers=bearer(world["owner_a"]))
    order = await upi_order(client, db, world["cafe_a"])
    assert order["upi"]["qr"] == QR
    assert order["upi"]["payee"]  # the UPI ID and link are still there

    tracked = await client.get(f"/v1/public/orders/{order['id']}", params={"token": order["trackingToken"]})
    assert tracked.status_code == 200 and tracked.json()["upi"]["qr"] == QR


# ------------------------------------------------------------------ "Pay with our QR" (no merchant UPI ID)

async def set_cafe(db, cafe_id, **fields):
    from bson import ObjectId

    await db.cafes.update_one({"_id": ObjectId(cafe_id)}, {"$set": fields})


async def menu_payments(client):
    return (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()["payments"]


@pytest.mark.asyncio
async def test_owner_switches_to_paying_by_qr(client, world):
    res = await client.patch("/v1/cafes/settings", json={"upi_pay_with": "qr", "upi_qr_url": QR}, headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    assert res.json()["upi_pay_with"] == "qr"
    bad = await client.patch("/v1/cafes/settings", json={"upi_pay_with": "cash"}, headers=bearer(world["owner_a"]))
    assert bad.status_code == 422


@pytest.mark.asyncio
async def test_qr_only_restaurant_takes_upi_without_a_upi_id(client, world):
    db = world["db"]
    await set_cafe(db, world["cafe_a"], upi_id="", upi_pay_with="qr", upi_qr_url=QR)

    assert (await menu_payments(client))["upi"] is True
    order = await upi_order(client, db, world["cafe_a"])
    assert order["orderStatus"] == "awaiting_payment"  # held for the payment, like a UPI ID
    assert order["upi"] == {"payee": "", "name": order["upi"]["name"], "qr": QR, "mode": "qr"}

    # Proof works the same way: staff verify it and the order goes to the kitchen.
    sub = await client.post(f"/v1/public/orders/{order['id']}/payment-submission",
                            json={"token": order["trackingToken"], "utr": "UTR123123123123"})
    assert sub.status_code == 200, sub.text
    ok = await client.post(f"/v1/orders/{order['id']}/verify-payment", json={"action": "approve"}, headers=bearer(world["owner_a"]))
    assert ok.status_code == 200, ok.text


@pytest.mark.asyncio
async def test_pay_first_works_with_only_a_qr(client, world):
    db = world["db"]
    await set_cafe(db, world["cafe_a"], payment_mode="pay_now", upi_id="", upi_pay_with="qr", upi_qr_url=QR)
    assert (await menu_payments(client))["pay_first"] is True


@pytest.mark.asyncio
async def test_qr_mode_without_a_qr_falls_back_to_the_upi_id(client, world):
    db = world["db"]
    # Chose QR but never uploaded one, and no UPI ID either: diners can't pay by UPI, so nothing waits for it.
    await set_cafe(db, world["cafe_a"], upi_id="", upi_pay_with="qr", upi_qr_url=None)
    assert (await menu_payments(client))["upi"] is False
    order = await upi_order_allowing_kitchen(client, db, world["cafe_a"])
    assert order["orderStatus"] == "new"

    # With a UPI ID it is the usual link, without "mode".
    await set_cafe(db, world["cafe_a"], upi_id="alpha@okaxis")
    order = await upi_order(client, db, world["cafe_a"])
    assert order["upi"]["payee"] == "alpha@okaxis" and "mode" not in order["upi"]


async def upi_order_allowing_kitchen(client, db, cafe_id):
    item = await db.menu_items.find_one({"cafe_id": cafe_id, "name": "Classic Cold Coffee"})
    res = await client.post("/v1/public/orders", json={
        "cafe_slug": "cafe-alpha", "table_number": "2", "guest_name": "Ravi", "phone": "98765 43210",
        "items": [{"id": str(item["_id"]), "quantity": 1}], "payment_method": "upi",
    })
    assert res.status_code == 200, res.text
    return res.json()
