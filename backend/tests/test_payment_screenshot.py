"""
A diner who paid the restaurant's UPI ID directly (no payment gateway, so no merchant ID) sends a screenshot of
the payment as proof, with or without the UTR. Staff open it from the order through a short-lived link.
"""
import io

import pytest
from bson import ObjectId
from PIL import Image

from app.modules.uploads import router as uploads
from tests.conftest import bearer


def png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), "white").save(buf, format="PNG")
    return buf.getvalue()


@pytest.fixture
def local_storage(tmp_path, monkeypatch):
    """Screenshots land in a temporary folder: never in backend/uploads, and never in a real R2 bucket."""
    monkeypatch.setattr(uploads, "r2_configured", lambda: False)
    monkeypatch.setattr(uploads, "LOCAL_UPLOADS_DIR", tmp_path)
    return tmp_path


async def upi_order(client, db, cafe_id):
    item = await db.menu_items.find_one({"cafe_id": cafe_id, "name": "Classic Cold Coffee"})
    res = await client.post("/v1/public/orders", json={
        "cafe_slug": "cafe-alpha", "table_number": "2", "guest_name": "Ravi", "phone": "98765 43210",
        "items": [{"id": str(item["_id"]), "quantity": 1}], "payment_method": "upi",
    })
    assert res.status_code == 200, res.text
    order = res.json()
    assert order["orderStatus"] == "awaiting_payment"
    return order


async def send_screenshot(client, order, *, token=None, utr=None, content=None, filename="paid.png", content_type="image/png"):
    data = {"token": token or order["trackingToken"]}
    if utr:
        data["utr"] = utr
    return await client.post(
        f"/v1/public/orders/{order['id']}/payment-screenshot",
        data=data,
        files={"file": (filename, content if content is not None else png_bytes(), content_type)},
    )


@pytest.mark.asyncio
async def test_screenshot_without_utr_goes_to_staff_and_they_can_open_it(client, world, local_storage):
    db = world["db"]
    order = await upi_order(client, db, world["cafe_a"])

    res = await send_screenshot(client, order)
    assert res.status_code == 200, res.text
    assert res.json()["paymentStatus"] == "submitted"
    assert res.json()["orderStatus"] == "awaiting_payment"  # still waits for staff to confirm

    saved = await db.orders.find_one({"_id": ObjectId(order["id"])})
    attempt = saved["payments"][-1]
    assert attempt["utr"] is None
    assert attempt["screenshot_key"].startswith(f"{world['cafe_a']}/payment-proofs/")
    assert attempt["screenshot_url"] is None  # never a link the diner chose
    assert (local_storage / attempt["screenshot_key"]).read_bytes()[:4] == b"\x89PNG"

    # The restaurant panel's order view carries the attempt, so it knows there is a screenshot to show.
    panel = await client.get(f"/v1/admin/orders/{order['id']}", headers=bearer(world["staff_a"]))
    assert panel.status_code == 200, panel.text
    assert panel.json()["payments"][-1]["screenshot_key"] == attempt["screenshot_key"]

    link = await client.get(f"/v1/orders/{order['id']}/payments/{attempt['attempt_id']}/screenshot", headers=bearer(world["staff_a"]))
    assert link.status_code == 200, link.text
    assert link.json()["url"] == f"/uploads/{attempt['screenshot_key']}"

    # Staff approve it as they would a UTR: the order goes to the kitchen.
    ok = await client.post(f"/v1/orders/{order['id']}/verify-payment", json={"action": "approve"}, headers=bearer(world["owner_a"]))
    assert ok.status_code == 200, ok.text
    assert (await db.orders.find_one({"_id": ObjectId(order["id"])}))["payment_status"] == "verified"


@pytest.mark.asyncio
async def test_screenshot_with_utr_keeps_both(client, world, local_storage):
    db = world["db"]
    order = await upi_order(client, db, world["cafe_a"])
    res = await send_screenshot(client, order, utr="utr123456789012")
    assert res.status_code == 200, res.text
    attempt = (await db.orders.find_one({"_id": ObjectId(order["id"])}))["payments"][-1]
    assert attempt["utr"] == "UTR123456789012"
    assert attempt["screenshot_key"]


@pytest.mark.asyncio
async def test_only_the_restaurants_staff_can_open_the_screenshot(client, world, local_storage):
    db = world["db"]
    order = await upi_order(client, db, world["cafe_a"])
    assert (await send_screenshot(client, order)).status_code == 200
    attempt = (await db.orders.find_one({"_id": ObjectId(order["id"])}))["payments"][-1]
    path = f"/v1/orders/{order['id']}/payments/{attempt['attempt_id']}/screenshot"

    assert (await client.get(path, headers=bearer(world["owner_b"]))).status_code == 404  # another restaurant
    assert (await client.get(path)).status_code in (401, 403)  # not signed in
    assert (await client.get(f"/v1/orders/{order['id']}/payments/nope/screenshot", headers=bearer(world["owner_a"]))).status_code == 404


@pytest.mark.asyncio
async def test_bad_requests_store_nothing(client, world, local_storage):
    db = world["db"]
    order = await upi_order(client, db, world["cafe_a"])

    assert (await send_screenshot(client, order, token="wrong-token-123")).status_code == 404
    assert (await send_screenshot(client, order, content=b"not an image at all", filename="x.txt", content_type="text/plain")).status_code == 400
    assert (await send_screenshot(client, order, utr="!!")).status_code == 400
    assert not list(local_storage.rglob("*.*"))  # nothing was kept for refused requests
    assert (await db.orders.find_one({"_id": ObjectId(order["id"])}))["payment_status"] == "unpaid"

    # Once a payment is with staff, another screenshot is refused before anything is stored.
    assert (await send_screenshot(client, order)).status_code == 200
    stored = len(list(local_storage.rglob("*.*")))
    again = await send_screenshot(client, order)
    assert again.status_code == 400
    assert len(list(local_storage.rglob("*.*"))) == stored


@pytest.mark.asyncio
async def test_a_rejected_payment_can_be_proved_again_with_a_screenshot(client, world, local_storage):
    db = world["db"]
    order = await upi_order(client, db, world["cafe_a"])
    sub = await client.post(f"/v1/public/orders/{order['id']}/payment-submission",
                            json={"token": order["trackingToken"], "utr": "UTR999988887777"})
    assert sub.status_code == 200, sub.text
    rej = await client.post(f"/v1/orders/{order['id']}/verify-payment",
                            json={"action": "reject", "rejection_reason": "Not received"}, headers=bearer(world["owner_a"]))
    assert rej.status_code == 200, rej.text

    res = await send_screenshot(client, order)
    assert res.status_code == 200, res.text
    assert res.json()["paymentStatus"] == "submitted"
