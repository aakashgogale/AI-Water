"""
The kitchen can't make something that was ordered: staff take it off the order, the total is worked out again,
anything paid for it is refunded, the dish can be switched off on the menu, and the guest is told.
"""
import json
import pytest
from bson import ObjectId
from app.modules.billing.razorpay import BillingProviderError, set_provider_override
from app.modules.menu import stock
from app.modules.orders.unavailable import money_after, take_off
from app.modules.push import service as push_service
from tests.conftest import bearer
from tests.test_online_pay_and_alerts import FakeCafeGateway, _connect, _sign


class RefundingGateway(FakeCafeGateway):
    def __init__(self):
        super().__init__()
        self.refunds, self.fail_next = [], False

    async def refund_payment(self, payment_id, amount_paise, notes, receipt):
        if self.fail_next:
            self.fail_next = False
            raise BillingProviderError("The refund amount is more than the amount left on the payment")
        self.refunds.append({"payment_id": payment_id, "amount": amount_paise, "notes": notes})
        return {"id": f"rfnd_{len(self.refunds)}", "status": "processed", "amount": amount_paise}


@pytest.fixture
def gateway():
    fake = RefundingGateway()
    set_provider_override(fake)
    yield fake
    set_provider_override(None)


async def dish(db, cafe_id, name):
    return await db.menu_items.find_one({"cafe_id": cafe_id, "name": name})


async def place(client, db, world, payment_method="counter", lines=(("Classic Cold Coffee", 2), ("Paneer Tikka Roll", 1)), table="2"):
    items = [{"id": str((await dish(db, world["cafe_a"], n))["_id"]), "quantity": q} for n, q in lines]
    res = await client.post("/v1/public/orders", json={
        "cafe_slug": "cafe-alpha", "table_number": table, "guest_name": "Ria", "phone": "9876543210",
        "payment_method": payment_method, "items": items,
    })
    assert res.status_code == 200, res.text
    return res.json()


async def saved(db, order_id):
    return await db.orders.find_one({"_id": ObjectId(order_id)})


def unavailable(client, world, order_id, lines, **extra):
    return client.post(f"/v1/orders/{order_id}/unavailable", json={"lines": lines, **extra}, headers=bearer(world["staff_a"]))


def test_portions_come_off_at_the_rates_the_order_was_placed_with():
    items = [{"item_id": "a", "name": "Coffee", "quantity": 2, "unit_price_paise": 12000, "line_total_paise": 24000},
             {"item_id": "b", "name": "Roll", "quantity": 1, "unit_price_paise": 16000, "line_total_paise": 16000}]
    kept, removed = take_off(items, {0: 1})
    assert [(i["name"], i["quantity"], i["line_total_paise"]) for i in kept] == [("Coffee", 1, 12000), ("Roll", 1, 16000)]
    assert removed == [{"item_id": "a", "name": "Coffee", "variant_name": None, "quantity": 1, "amount_paise": 12000}]
    # Placed at ₹400 - ₹40 off, 5% GST and 10% service: the rest keeps those rates and the discount in proportion.
    order = {"subtotal_paise": 40000, "discount_paise": 4000, "tax_paise": 1800, "service_charge_paise": 3600, "total_paise": 41400}
    assert money_after(order, kept) == {
        "subtotal_paise": 28000, "discount_paise": 2800, "tax_paise": 1260, "service_charge_paise": 2520, "total_paise": 28980}


@pytest.mark.asyncio
async def test_an_unpaid_order_just_costs_less_and_the_guest_is_told(client, world):
    db = world["db"]
    order = await place(client, db, world)
    before = await saved(db, order["id"])

    res = await unavailable(client, world, order["id"], [{"index": 0, "quantity": 1}], reason="Milk ran out")
    assert res.status_code == 200, res.text
    after = res.json()
    coffee_unit = before["items"][0]["unit_price_paise"]
    assert after["items"][0]["quantity"] == 1 and after["subtotal_paise"] == before["subtotal_paise"] - coffee_unit
    assert after["total_paise"] < before["total_paise"] and after["refunds"] == []
    assert after["unavailable_items"][0]["name"] == "Classic Cold Coffee" and after["unavailable_items"][0]["reason"] == "Milk ran out"
    assert any(h["status"] == "items:unavailable" for h in after["status_history"])

    # The guest's tracker shows what came off and the new total.
    track = (await client.get(f"/v1/public/orders/{order['id']}", params={"token": order["trackingToken"]})).json()
    assert track["unavailableItems"] == [{"name": "Classic Cold Coffee", "quantity": 1, "reason": "Milk ran out"}]
    assert track["totalAmount"] == after["total_paise"] / 100 and track["refund"] is None
    assert await db.events.count_documents({"cafe_id": world["cafe_a"], "event_type": "order.items_unavailable"}) == 1


@pytest.mark.asyncio
async def test_a_paid_cash_order_owes_a_refund_staff_mark_as_handed_back(client, world):
    db = world["db"]
    order = await place(client, db, world)
    paid = await client.post(f"/v1/admin/orders/{order['id']}/mark-paid", json={"method": "cash"}, headers=bearer(world["staff_a"]))
    assert paid.status_code == 200, paid.text
    before = await saved(db, order["id"])

    after = (await unavailable(client, world, order["id"], [{"index": 1, "quantity": 1}])).json()
    refund = after["refunds"][0]
    assert refund["status"] == "due" and refund["method"] == "cash"
    assert refund["amount_paise"] == before["total_paise"] - after["total_paise"] > 0
    track = (await client.get(f"/v1/public/orders/{order['id']}", params={"token": order["trackingToken"]})).json()
    assert track["refund"] == {"amount": refund["amount_paise"] / 100, "method": "cash", "state": "due"}

    done = await client.post(f"/v1/orders/{order['id']}/refunds/{refund['refund_id']}/done", headers=bearer(world["staff_a"]))
    assert done.status_code == 200 and done.json()["refunds"][0]["status"] == "done"
    assert (await client.post(f"/v1/orders/{order['id']}/refunds/{refund['refund_id']}/done", headers=bearer(world["staff_a"]))).status_code == 409
    track = (await client.get(f"/v1/public/orders/{order['id']}", params={"token": order["trackingToken"]})).json()
    assert track["refund"]["state"] == "refunded"


async def paid_online(client, db, world, gateway):
    await _connect(client, world)
    order = await place(client, db, world, payment_method="online")
    checkout = (await client.post(f"/v1/public/orders/{order['id']}/gateway-order", json={"token": order["trackingToken"]})).json()
    gateway.pay(checkout["razorpay_order_id"], "pay_9")
    ok = await client.post(f"/v1/public/orders/{order['id']}/gateway-verify", json={
        "token": order["trackingToken"], "razorpay_order_id": checkout["razorpay_order_id"], "razorpay_payment_id": "pay_9",
        "razorpay_signature": _sign(checkout["razorpay_order_id"], "pay_9")})
    assert ok.status_code == 200 and ok.json()["paymentStatus"] == "paid", ok.text
    return order, checkout["razorpay_order_id"]


@pytest.mark.asyncio
async def test_an_online_payment_is_refunded_through_the_restaurants_razorpay(client, world, gateway):
    db = world["db"]
    order, rp_order = await paid_online(client, db, world, gateway)
    before = await saved(db, order["id"])

    after = (await unavailable(client, world, order["id"], [{"index": 1, "quantity": 1}])).json()
    owed = before["total_paise"] - after["total_paise"]
    assert gateway.refunds == [{"payment_id": "pay_9", "amount": owed, "notes": gateway.refunds[0]["notes"]}]
    assert after["refunds"][0]["status"] == "processed" and after["refunds"][0]["gateway_refund_id"] == "rfnd_1"
    assert after["payment_status"] == "paid"  # what is left is still paid for
    ledger = await db.gateway_payments.find_one({"_id": rp_order})
    assert ledger["refunded_paise"] == owed
    track = (await client.get(f"/v1/public/orders/{order['id']}", params={"token": order["trackingToken"]})).json()
    assert track["refund"]["state"] == "refunded" and track["refund"]["method"] == "online"


@pytest.mark.asyncio
async def test_a_refund_razorpay_refuses_is_kept_and_can_be_retried(client, world, gateway):
    db = world["db"]
    order, _ = await paid_online(client, db, world, gateway)
    gateway.fail_next = True

    after = (await unavailable(client, world, order["id"], [{"index": 0, "quantity": 2}])).json()
    refund = after["refunds"][0]
    assert refund["status"] == "failed" and "more than the amount" in refund["error"]
    assert after["items"][0]["name"] == "Paneer Tikka Roll"  # the dish still came off: nothing is lost
    track = (await client.get(f"/v1/public/orders/{order['id']}", params={"token": order["trackingToken"]})).json()
    assert track["refund"]["state"] == "processing"  # the guest is not alarmed while staff retry

    retry = await client.post(f"/v1/orders/{order['id']}/refunds/{refund['refund_id']}/done", headers=bearer(world["staff_a"]))
    assert retry.status_code == 200 and retry.json()["refunds"][0]["status"] == "processed"
    assert len(gateway.refunds) == 1


@pytest.mark.asyncio
async def test_nothing_left_cancels_the_order_with_a_full_refund(client, world, gateway):
    db = world["db"]
    order, _ = await paid_online(client, db, world, gateway)
    before = await saved(db, order["id"])

    after = (await unavailable(client, world, order["id"], [{"index": 0, "quantity": 2}, {"index": 1, "quantity": 1}])).json()
    assert after["order_status"] == "cancelled"
    assert gateway.refunds[0]["amount"] == before["total_paise"]
    events = {e["event_type"] for e in await db.events.find({"cafe_id": world["cafe_a"]}).to_list(length=100)}
    assert {"order.items_unavailable", "order.status_changed"} <= events


@pytest.mark.asyncio
async def test_the_dish_can_be_switched_off_for_today_and_comes_back_tomorrow(client, world, monkeypatch):
    db = world["db"]
    order = await place(client, db, world)
    res = await unavailable(client, world, order["id"], [{"index": 1, "quantity": 1}], sold_out="today")
    assert res.status_code == 200, res.text
    roll = await dish(db, world["cafe_a"], "Paneer Tikka Roll")
    assert roll["is_available"] is False and roll["available_again_on"] == stock.tomorrow_ist()

    # Nobody can order it for the rest of the day...
    again = await client.post("/v1/public/orders", json={
        "cafe_slug": "cafe-alpha", "table_number": "3", "guest_name": "Ria", "payment_method": "counter",
        "items": [{"id": str(roll["_id"]), "quantity": 1}]})
    assert again.status_code == 400 and "sold out" in again.json()["detail"]

    # ...and the next morning it is back on the menu without anyone touching it.
    monkeypatch.setattr(stock, "today_ist", lambda: roll["available_again_on"])
    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert any(i["name"] == "Paneer Tikka Roll" and i.get("is_available", True) for i in menu["items"])
    assert (await dish(db, world["cafe_a"], "Paneer Tikka Roll"))["available_again_on"] is None


@pytest.mark.asyncio
async def test_the_menu_switch_offers_sold_out_for_today_and_a_manual_switch_clears_it(client, world):
    db = world["db"]
    roll = await dish(db, world["cafe_a"], "Paneer Tikka Roll")
    url = f"/v1/menu/items/{roll['_id']}"
    res = await client.patch(url, json={"sold_out_today": True}, headers=bearer(world["owner_a"]))
    assert res.status_code == 200 and res.json()["is_available"] is False and res.json()["available_again_on"] == stock.tomorrow_ist()
    res = await client.patch(url, json={"is_available": True}, headers=bearer(world["owner_a"]))
    assert res.json()["is_available"] is True and res.json()["available_again_on"] is None
    res = await client.patch(url, json={"is_available": False}, headers=bearer(world["owner_a"]))
    assert res.json()["available_again_on"] is None  # off until someone switches it back on


@pytest.mark.asyncio
async def test_guards(client, world):
    db = world["db"]
    order = await place(client, db, world)
    assert (await unavailable(client, world, order["id"], [{"index": 5, "quantity": 1}])).status_code == 400
    assert (await unavailable(client, world, str(ObjectId()), [{"index": 0, "quantity": 1}])).status_code == 404
    other = await client.post(f"/v1/orders/{order['id']}/unavailable", json={"lines": [{"index": 0, "quantity": 1}]}, headers=bearer(world["owner_b"]))
    assert other.status_code == 404  # another restaurant can't touch it

    # A UPI payment waiting for the staff's check must be settled first.
    await db.orders.update_one({"_id": ObjectId(order["id"])}, {"$set": {"payment_status": "submitted"}})
    assert (await unavailable(client, world, order["id"], [{"index": 0, "quantity": 1}])).status_code == 409
    # Served food can't be "not available".
    await db.orders.update_one({"_id": ObjectId(order["id"])}, {"$set": {"payment_status": "unpaid", "order_status": "served"}})
    assert (await unavailable(client, world, order["id"], [{"index": 0, "quantity": 1}])).status_code == 409


@pytest.mark.asyncio
async def test_a_guest_with_alerts_on_gets_a_phone_notification(client, world, monkeypatch):
    db = world["db"]
    order = await place(client, db, world)
    sub = await client.post(f"/v1/public/orders/{order['id']}/alerts", json={
        "token": order["trackingToken"], "endpoint": "https://fcm.googleapis.com/fcm/send/abc123def456",
        "keys": {"p256dh": "B" * 40, "auth": "authkey12345"}})
    assert sub.status_code == 200, sub.text
    sent = []
    monkeypatch.setattr(push_service, "_send_sync", lambda s, payload, vapid, urgent: sent.append(json.loads(payload)) or 201)

    await unavailable(client, world, order["id"], [{"index": 1, "quantity": 1}])
    assert sent and sent[0]["title"] == "Sorry, Paneer Tikka Roll is not available"
    assert "Your order total is now" in sent[0]["body"]
