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
