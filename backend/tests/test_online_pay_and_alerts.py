"""
In-menu online payment on the restaurant's own Razorpay account, and the guest's order alerts and time estimate.
"""
import hashlib
import hmac
import json
import time
import pytest
from bson import ObjectId
from app.modules.billing.razorpay import set_provider_override
from app.modules.money import cafe_gateway
from app.modules.orders import estimate
from app.modules.orders.estimate import combine, parse_prep_time
from app.modules.push import service as push_service
from tests.conftest import bearer, order_doc

KEY_ID = "rzp_test_AlphaKeys1234"
KEY_SECRET = "alpha_secret_value_123456"


class FakeCafeGateway:
    """Razorpay's Orders and Payments API for one restaurant's account, in memory."""

    name = "razorpay"
    key_id = KEY_ID

    def __init__(self):
        self.orders, self.payments, self.created, self.refunded = {}, {}, [], []

    async def create_order(self, amount_paise, receipt, notes, transfers=None):
        oid = f"order_{len(self.orders) + 1}"
        self.orders[oid] = {"id": oid, "amount": amount_paise, "notes": notes}
        self.created.append({"amount": amount_paise, "transfers": transfers, "notes": notes})
        return dict(self.orders[oid])

    async def fetch_payment(self, pid):
        return dict(self.payments[pid])

    async def fetch_order_payments(self, order_id):
        return {"items": [dict(p) for p in self.payments.values() if p["order_id"] == order_id]}

    async def capture_payment(self, pid, amount):
        self.payments[pid]["status"] = "captured"
        return dict(self.payments[pid])

    async def refund_payment(self, payment_id, amount_paise, notes, receipt):
        self.refunded.append((payment_id, amount_paise))
        return {"id": f"rfnd_{len(self.refunded)}", "status": "processed"}

    def verify_order_payment(self, order_id, payment_id, signature):
        expected = hmac.new(KEY_SECRET.encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, signature)

    def pay(self, order_id, pid, status="captured", amount=None):
        self.payments[pid] = {"id": pid, "order_id": order_id, "amount": amount or self.orders[order_id]["amount"],
                              "status": status, "method": "upi", "fee": 0, "tax": 0, "created_at": int(time.time())}
        return self.payments[pid]


@pytest.fixture
def gateway():
    fake = FakeCafeGateway()
    set_provider_override(fake)
    yield fake
    set_provider_override(None)


async def _connect(client, world):
    return await client.put("/v1/cafes/payment-gateway", json={"key_id": KEY_ID, "key_secret": KEY_SECRET}, headers=bearer(world["owner_a"]))


async def _item(db, cafe_id, name="Classic Cold Coffee"):
    return await db.menu_items.find_one({"cafe_id": cafe_id, "name": name})


async def _order_online(client, db, cafe_id):
    item = str((await _item(db, cafe_id))["_id"])
    res = await client.post("/v1/public/orders", json={
        "cafe_slug": "cafe-alpha", "table_number": "1", "guest_name": "Ria", "phone": "9876543210",
        "payment_method": "online", "items": [{"id": item, "quantity": 1}],
    })
    assert res.status_code == 200, res.text
    return res.json()


def _sign(rp_order, pid):
    return hmac.new(KEY_SECRET.encode(), f"{rp_order}|{pid}".encode(), hashlib.sha256).hexdigest()


# --------------------------------------------------------------------------- connecting

@pytest.mark.asyncio
async def test_owner_connects_their_own_gateway_and_the_secret_never_leaves(client, world, gateway):
    db, h = world["db"], bearer(world["owner_a"])
    assert (await client.get("/v1/cafes/payment-gateway", headers=h)).json()["connected"] is False

    bad = await client.put("/v1/cafes/payment-gateway", json={"key_id": "pk_live_123456789", "key_secret": KEY_SECRET}, headers=h)
    assert bad.status_code == 400 and "rzp_live_" in bad.json()["detail"]
    staff = await client.put("/v1/cafes/payment-gateway", json={"key_id": KEY_ID, "key_secret": KEY_SECRET}, headers=bearer(world["staff_a"]))
    assert staff.status_code == 403

    res = await _connect(client, world)
    assert res.status_code == 200, res.text
    view = res.json()
    assert view["connected"] and view["active"] and view["mode"] == "test" and view["key_id"] == KEY_ID
    assert view["webhook_path"] == f"/v1/public/payments/razorpay/{world['cafe_a']}"
    assert len(view["webhook_secret"]) > 20
    assert KEY_SECRET not in res.text and "key_secret" not in res.text

    stored = (await db.cafes.find_one({"_id": ObjectId(world["cafe_a"])}))["payment_gateway"]
    assert KEY_SECRET not in json.dumps(stored, default=str)  # encrypted at rest
    assert cafe_gateway.decrypt(stored["key_secret_enc"]) == KEY_SECRET
    # The cafe's normal settings response never carries it either.
    me = await client.get("/v1/cafes/me", headers=h)
    assert "payment_gateway" not in me.json() and KEY_SECRET not in me.text

    # Reconnecting keeps the webhook secret already pasted into Razorpay.
    again = (await _connect(client, world)).json()
    assert again["webhook_secret"] == view["webhook_secret"]

    paused = (await client.patch("/v1/cafes/payment-gateway", json={"enabled": False}, headers=h)).json()
    assert paused["connected"] and not paused["active"]
    gone = (await client.delete("/v1/cafes/payment-gateway", headers=h)).json()
    assert gone["connected"] is False


@pytest.mark.asyncio
async def test_menu_offers_online_payment_only_when_connected_and_allowed(client, world, gateway):
    db = world["db"]
    menu = lambda: client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})  # noqa: E731
    assert (await menu()).json()["payments"]["online"] is False

    await _connect(client, world)
    assert (await menu()).json()["payments"] == {"online": True, "upi": False, "pay_first": False}
    await db.cafes.update_one({"_id": ObjectId(world["cafe_a"])}, {"$set": {"payment_mode": "pay_now", "upi_id": None}})
    assert (await menu()).json()["payments"]["pay_first"] is True  # online alone is enough for pay first

    # Platform admins can switch in-menu payment off for everyone.
    await client.put("/v1/admin/settings", json={"diner_online_payments": False}, headers=bearer(world["admin"]))
    from app.modules.platform.service import invalidate_settings_cache
    invalidate_settings_cache()
    assert (await menu()).json()["payments"]["online"] is False
    # Another restaurant is never affected by Alpha's keys.
    assert (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-beta"})).json()["payments"]["online"] is False


# --------------------------------------------------------------------------- paying

@pytest.mark.asyncio
async def test_pay_first_order_confirms_itself_after_checkout(client, world, gateway):
    db = world["db"]
    await _connect(client, world)
    await db.cafes.update_one({"_id": ObjectId(world["cafe_a"])}, {"$set": {"payment_mode": "pay_now"}})
    order = await _order_online(client, db, world["cafe_a"])
    assert order["orderStatus"] == "awaiting_payment"
    checkout = order["gateway"]
    assert checkout["key_id"] == KEY_ID  # the restaurant's own account
    assert gateway.created[0]["transfers"] is None  # no split, no commission
    ledger = await db.gateway_payments.find_one({"_id": checkout["razorpay_order_id"]})
    assert ledger["gateway"] == "cafe" and ledger["commission_paise"] == 0 and ledger["transfer_paise"] == ledger["amount_paise"]

    gateway.pay(checkout["razorpay_order_id"], "pay_1")
    token = order["trackingToken"]
    bad = await client.post(f"/v1/public/orders/{order['id']}/gateway-verify", json={
        "token": token, "razorpay_order_id": checkout["razorpay_order_id"], "razorpay_payment_id": "pay_1", "razorpay_signature": "nope"})
    assert bad.status_code == 400
    ok = await client.post(f"/v1/public/orders/{order['id']}/gateway-verify", json={
        "token": token, "razorpay_order_id": checkout["razorpay_order_id"], "razorpay_payment_id": "pay_1",
        "razorpay_signature": _sign(checkout["razorpay_order_id"], "pay_1")})
    assert ok.status_code == 200, ok.text
    body = ok.json()
    assert body["paymentStatus"] == "paid" and body["orderStatus"] == "new" and body["prepEstimateMinutes"] >= 3
    saved = await db.orders.find_one({"_id": ObjectId(order["id"])})
    assert saved["payments"][-1]["verified_by"] == "razorpay"  # no UTR, no staff check
    # The kitchen heard about the payment through the order outbox: published once, nothing left on the order.
    assert not saved.get("outbox")
    approved = await db.events.find({"event_type": "payment.approved", "data.order_id": order["id"]}).to_list(5)
    assert len(approved) == 1 and approved[0].get("event_id")


@pytest.mark.asyncio
async def test_a_lost_confirmation_is_found_by_the_order_tracker(client, world, gateway):
    """The guest paid but closed the page before the confirmation came back: tracking asks Razorpay."""
    db = world["db"]
    await _connect(client, world)
    await db.cafes.update_one({"_id": ObjectId(world["cafe_a"])}, {"$set": {"payment_mode": "pay_now"}})
    order = await _order_online(client, db, world["cafe_a"])
    track = lambda: client.get(f"/v1/public/orders/{order['id']}", params={"token": order["trackingToken"]})  # noqa: E731
    assert (await track()).json()["paymentStatus"] == "unpaid"

    # An authorised (not yet captured) payment is captured so the restaurant gets the money.
    gateway.pay(order["gateway"]["razorpay_order_id"], "pay_9", status="authorized")
    await db.gateway_payments.update_many({}, {"$unset": {"checked_at": ""}})
    body = (await track()).json()
    assert body["paymentStatus"] == "paid" and body["orderStatus"] == "new"
    assert gateway.payments["pay_9"]["status"] == "captured"


@pytest.mark.asyncio
async def test_restaurant_webhook_confirms_payments_and_checks_the_signature(client, world, gateway):
    db = world["db"]
    view = (await _connect(client, world)).json()
    order = await _order_online(client, db, world["cafe_a"])
    rp_order = order["gateway"]["razorpay_order_id"]
    payment = gateway.pay(rp_order, "pay_w1")
    body = json.dumps({"event": "payment.captured", "payload": {"payment": {"entity": payment}}}).encode()
    url = view["webhook_path"]

    forged = await client.post(url, content=body, headers={"x-razorpay-signature": "bad", "content-type": "application/json"})
    assert forged.status_code == 400
    # Beta's address can't be used to mark Alpha's order paid.
    beta = await client.post(f"/v1/public/payments/razorpay/{world['cafe_b']}", content=body,
                             headers={"x-razorpay-signature": "x", "content-type": "application/json"})
    assert beta.status_code == 400

    sig = hmac.new(view["webhook_secret"].encode(), body, hashlib.sha256).hexdigest()
    headers = {"x-razorpay-signature": sig, "x-razorpay-event-id": "evt_1", "content-type": "application/json"}
    assert (await client.post(url, content=body, headers=headers)).status_code == 200
    assert (await client.post(url, content=body, headers=headers)).json().get("duplicate") is True
    saved = await db.orders.find_one({"_id": ObjectId(order["id"])})
    assert saved["payment_status"] == "paid" and saved["payment_method"] == "online"


async def _deliver(client, url, secret, event, payment, event_id):
    body = json.dumps({"event": event, "payload": {"payment": {"entity": payment}}}).encode()
    sig = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return await client.post(url, content=body, headers={
        "x-razorpay-signature": sig, "x-razorpay-event-id": event_id, "content-type": "application/json"})


@pytest.mark.asyncio
async def test_a_webhook_that_fails_is_retried_not_dropped(client, world, gateway, monkeypatch):
    """A failure answers 503 so Razorpay sends it again, and the retry is applied (not skipped as a duplicate)."""
    db = world["db"]
    view = (await _connect(client, world)).json()
    order = await _order_online(client, db, world["cafe_a"])
    payment = gateway.pay(order["gateway"]["razorpay_order_id"], "pay_r1")
    from app.modules.money import router as money_router

    real = money_router.record_capture

    async def broken(*args, **kwargs):
        raise RuntimeError("database hiccup")

    monkeypatch.setattr(money_router, "record_capture", broken)
    first = await _deliver(client, view["webhook_path"], view["webhook_secret"], "payment.captured", payment, "evt_r1")
    assert first.status_code == 503
    assert (await db.billing_webhook_events.find_one({"_id": f"cafe:{world['cafe_a']}:evt_r1"}))["processed"] is False

    monkeypatch.setattr(money_router, "record_capture", real)
    again = await _deliver(client, view["webhook_path"], view["webhook_secret"], "payment.captured", payment, "evt_r1")
    assert again.status_code == 200 and not again.json().get("duplicate")
    assert (await db.orders.find_one({"_id": ObjectId(order["id"])}))["payment_status"] == "paid"
    third = await _deliver(client, view["webhook_path"], view["webhook_secret"], "payment.captured", payment, "evt_r1")
    assert third.json().get("duplicate") is True


@pytest.mark.asyncio
async def test_an_authorized_payment_that_cannot_be_captured_is_retried(client, world, gateway, monkeypatch):
    db = world["db"]
    view = (await _connect(client, world)).json()
    order = await _order_online(client, db, world["cafe_a"])
    payment = gateway.pay(order["gateway"]["razorpay_order_id"], "pay_a1", status="authorized")
    from app.modules.billing.razorpay import BillingProviderError

    async def refuse(pid, amount):
        raise BillingProviderError("Razorpay is down")

    monkeypatch.setattr(gateway, "capture_payment", refuse)
    res = await _deliver(client, view["webhook_path"], view["webhook_secret"], "payment.authorized", payment, "evt_a1")
    assert res.status_code == 503
    monkeypatch.undo()
    res = await _deliver(client, view["webhook_path"], view["webhook_secret"], "payment.authorized", payment, "evt_a1")
    assert res.status_code == 200
    assert (await db.orders.find_one({"_id": ObjectId(order["id"])}))["payment_status"] == "paid"


@pytest.mark.asyncio
async def test_already_captured_payment_is_not_retried_forever(client, world, gateway, monkeypatch):
    """Auto-capture is on in Razorpay: our capture call fails, but the payment is captured, so the order is paid."""
    db = world["db"]
    view = (await _connect(client, world)).json()
    order = await _order_online(client, db, world["cafe_a"])
    payment = dict(gateway.pay(order["gateway"]["razorpay_order_id"], "pay_c1"))  # captured at Razorpay
    payment["status"] = "authorized"  # but the event says authorized
    from app.modules.billing.razorpay import BillingProviderError

    async def already(pid, amount):
        raise BillingProviderError("This payment has already been captured")

    monkeypatch.setattr(gateway, "capture_payment", already)
    res = await _deliver(client, view["webhook_path"], view["webhook_secret"], "payment.authorized", payment, "evt_c1")
    assert res.status_code == 200
    assert (await db.orders.find_one({"_id": ObjectId(order["id"])}))["payment_status"] == "paid"


@pytest.mark.asyncio
async def test_webhook_still_confirms_payments_after_owner_switches_online_pay_off(client, world, gateway):
    db = world["db"]
    view = (await _connect(client, world)).json()
    order = await _order_online(client, db, world["cafe_a"])
    payment = gateway.pay(order["gateway"]["razorpay_order_id"], "pay_off")
    off = await client.patch("/v1/cafes/payment-gateway", json={"enabled": False}, headers=bearer(world["owner_a"]))
    assert off.status_code == 200, off.text
    res = await _deliver(client, view["webhook_path"], view["webhook_secret"], "payment.captured", payment, "evt_off")
    assert res.status_code == 200
    assert (await db.orders.find_one({"_id": ObjectId(order["id"])}))["payment_status"] == "paid"


@pytest.mark.asyncio
async def test_a_payment_after_the_order_expired_is_flagged_for_staff(client, world, gateway):
    db = world["db"]
    view = (await _connect(client, world)).json()
    order = await _order_online(client, db, world["cafe_a"])
    await db.orders.update_one({"_id": ObjectId(order["id"])}, {"$set": {"order_status": "expired"}})
    payment = gateway.pay(order["gateway"]["razorpay_order_id"], "pay_late")
    res = await _deliver(client, view["webhook_path"], view["webhook_secret"], "payment.captured", payment, "evt_late")
    assert res.status_code == 200
    saved = await db.orders.find_one({"_id": ObjectId(order["id"])})
    assert saved["payment_status"] == "paid" and saved["paid_after_close"] is True and saved["order_status"] == "expired"
    # Nothing will be made, so the whole amount went back to the guest through Razorpay on its own.
    [refund] = saved["refunds"]
    assert refund["reason"] == "paid_after_close" and refund["status"] == "processed"
    assert refund["amount_paise"] == payment["amount"] and gateway.refunded == [("pay_late", payment["amount"])]
    event = await db.events.find_one({"event_type": "payment.after_close", "data.order_id": order["id"]})
    assert event["data"]["refund_status"] == "processed"
    # Not a kitchen event: the outbox entry saved with the payment was dropped, so the relay never sends it later.
    assert not saved.get("outbox")
    assert await db.events.count_documents({"event_type": "payment.approved", "data.order_id": order["id"]}) == 0
    # Razorpay sends the payment again (another event): no second refund.
    again = await _deliver(client, view["webhook_path"], view["webhook_secret"], "order.paid", payment, "evt_late2")
    assert again.status_code == 200 and gateway.refunded == [("pay_late", payment["amount"])]
    tracked = (await client.get(f"/v1/public/orders/{order['id']}", params={"token": order["trackingToken"]})).json()
    assert tracked["refund"]["state"] == "refunded"


@pytest.mark.asyncio
async def test_a_late_refund_razorpay_refuses_can_be_retried_by_staff(client, world, gateway, monkeypatch):
    from app.modules.billing.razorpay import BillingProviderError

    db = world["db"]
    view = (await _connect(client, world)).json()
    order = await _order_online(client, db, world["cafe_a"])
    await db.orders.update_one({"_id": ObjectId(order["id"])}, {"$set": {"order_status": "cancelled"}})
    payment = gateway.pay(order["gateway"]["razorpay_order_id"], "pay_late_f")

    async def refuse(*args, **kwargs):
        raise BillingProviderError("Not enough balance to refund")

    monkeypatch.setattr(gateway, "refund_payment", refuse)
    res = await _deliver(client, view["webhook_path"], view["webhook_secret"], "payment.captured", payment, "evt_lf")
    assert res.status_code == 200  # the payment itself is recorded; the refund waits for staff
    [refund] = (await db.orders.find_one({"_id": ObjectId(order["id"])}))["refunds"]
    assert refund["status"] == "failed"
    monkeypatch.undo()
    retry = await client.post(f"/v1/orders/{order['id']}/refunds/{refund['refund_id']}/done", headers=bearer(world["owner_a"]))
    assert retry.status_code == 200, retry.text
    assert retry.json()["paid_after_close"] is True and retry.json()["refunds"][0]["status"] == "processed"


@pytest.mark.asyncio
async def test_sweeper_waits_while_the_guest_is_in_checkout(client, world, gateway):
    from datetime import timedelta
    from app.modules.orders.sweeper import expire_unpaid_orders
    from app.timeutil import utcnow

    db = world["db"]
    await _connect(client, world)
    await db.cafes.update_one({"_id": ObjectId(world["cafe_a"])}, {"$set": {"payment_mode": "pay_now"}})
    order = await _order_online(client, db, world["cafe_a"])
    assert order["orderStatus"] == "awaiting_payment"
    old = utcnow() - timedelta(hours=1)
    await db.orders.update_one({"_id": ObjectId(order["id"])}, {"$set": {"created_at": old}})
    await expire_unpaid_orders(db)
    assert (await db.orders.find_one({"_id": ObjectId(order["id"])}))["order_status"] == "awaiting_payment"

    await db.gateway_payments.update_many({"order_id": order["id"]}, {"$set": {"created_at": old, "opened_at": old}})
    await expire_unpaid_orders(db)
    assert (await db.orders.find_one({"_id": ObjectId(order["id"])}))["order_status"] == "expired"


@pytest.mark.asyncio
async def test_a_short_payment_never_marks_the_order_paid(client, world, gateway):
    db = world["db"]
    await _connect(client, world)
    order = await _order_online(client, db, world["cafe_a"])
    rp_order = order["gateway"]["razorpay_order_id"]
    gateway.pay(rp_order, "pay_s", amount=100)
    from app.modules.money.service import record_capture

    assert await record_capture(db, gateway.payments["pay_s"], cafe_id=world["cafe_a"]) is None
    assert (await db.orders.find_one({"_id": ObjectId(order["id"])}))["payment_status"] != "paid"


# --------------------------------------------------------------------------- time estimate

def test_prep_times_are_read_the_way_restaurants_type_them():
    assert parse_prep_time("15") == 15
    assert parse_prep_time("10-20 mins") == 20
    assert parse_prep_time("12 min") == 12
    assert parse_prep_time("1 hr") == 60
    assert parse_prep_time("1.5 hours") == 90
    assert parse_prep_time("1") == 3  # never promise less than a few minutes
    assert parse_prep_time("quick") is None and parse_prep_time("") is None and parse_prep_time(None) is None


def test_an_order_takes_as_long_as_its_slowest_dish():
    items = [{"item_id": "a", "quantity": 1}, {"item_id": "b", "quantity": 1}, {"item_id": "c", "quantity": 1}]
    assert combine(items, {"a": 8}, {"b": 22}, typical=12) == {"minutes": 22, "source": "history"}
    assert combine(items[:1], {"a": 8}, {}, typical=12) == {"minutes": 8, "source": "dish"}
    assert combine([{"item_id": "z", "quantity": 1}], {}, {}, typical=12) == {"minutes": 12, "source": "typical"}
    big = [{"item_id": "a", "quantity": 10}]
    assert combine(big, {"a": 10}, {}, typical=12)["minutes"] == 13  # a big order takes a little longer


@pytest.mark.asyncio
async def test_guest_sees_an_estimate_from_the_dishes_they_ordered(client, world):
    db, cafe_id = world["db"], world["cafe_a"]
    item = await _item(db, cafe_id)
    await db.menu_items.update_one({"_id": item["_id"]}, {"$set": {"preparation_time": "18-25 mins"}})
    res = await client.post("/v1/public/orders", json={
        "cafe_slug": "cafe-alpha", "table_number": "1", "guest_name": "Ria", "phone": "9876543210",
        "payment_method": "counter", "items": [{"id": str(item["_id"]), "quantity": 1}],
    })
    body = res.json()
    assert body["prepEstimateMinutes"] == 25 and body["estimateSource"] == "dish"
    # Stored on the order, so the countdown doesn't move when the menu is edited later.
    await db.menu_items.update_one({"_id": item["_id"]}, {"$set": {"preparation_time": "5 min"}})
    tracked = (await client.get(f"/v1/public/orders/{body['id']}", params={"token": body["trackingToken"]})).json()
    assert tracked["prepEstimateMinutes"] == 25 and tracked["ordersAhead"] == 0


@pytest.mark.asyncio
async def test_dishes_without_a_prep_time_learn_it_from_the_kitchen(world):
    from datetime import datetime, timedelta, timezone

    db, cafe_id = world["db"], world["cafe_a"]
    estimate.invalidate()
    start = datetime.now(timezone.utc) - timedelta(hours=1)
    for mins in (9, 11, 10, 12):
        await db.orders.insert_one(order_doc(cafe_id, items=[{"item_id": "dosa", "quantity": 1}], order_status="ready", status_history=[
            {"status": "order:new", "timestamp": start}, {"status": "order:preparing", "timestamp": start},
            {"status": "order:ready", "timestamp": start + timedelta(minutes=mins)}]))
    learned = await estimate.learned_dish_minutes(db, cafe_id)
    assert learned["dosa"] in (10, 11)
    assert (await estimate.order_estimate(db, {"cafe_id": cafe_id, "items": [{"item_id": "dosa", "quantity": 1}]}, typical=20))["source"] == "history"


# --------------------------------------------------------------------------- guest alerts

@pytest.mark.asyncio
async def test_guest_gets_a_phone_alert_when_the_order_is_ready(client, world, monkeypatch):
    db = world["db"]
    sent = []
    monkeypatch.setattr(push_service, "_send_sync", lambda sub, payload, vapid, urgent: sent.append(json.loads(payload)) or 201)
    item = str((await _item(db, world["cafe_a"]))["_id"])
    order = (await client.post("/v1/public/orders", json={
        "cafe_slug": "cafe-alpha", "table_number": "3", "guest_name": "Ria", "phone": "9876543210",
        "payment_method": "counter", "items": [{"id": item, "quantity": 1}],
    })).json()
    sub = {"token": order["trackingToken"], "endpoint": "https://fcm.googleapis.com/fcm/send/abc123def456",
           "keys": {"p256dh": "B" * 40, "auth": "authkey12345"}}
    assert (await client.get("/v1/public/push/config")).json()["public_key"]
    evil = await client.post(f"/v1/public/orders/{order['id']}/alerts", json={**sub, "endpoint": "https://10.0.0.1/steal-everything"})
    assert evil.status_code == 400
    wrong = await client.post(f"/v1/public/orders/{order['id']}/alerts", json={**sub, "token": "wrong-token-123"})
    assert wrong.status_code == 404
    assert (await client.post(f"/v1/public/orders/{order['id']}/alerts", json=sub)).status_code == 200

    import asyncio
    from app.modules.push.guest import notify_guest
    from app.modules.realtime import event_bus

    h = bearer(world["owner_a"])
    for step in ("preparing", "ready"):
        assert (await client.post(f"/v1/orders/{order['id']}/transition", json={"to_status": step}, headers=h)).status_code == 200
        await notify_guest(db, world["cafe_a"], {"order_id": order["id"], "order_status": step})  # no-op if the bus already sent it
        # The bus sends in the background: it may have marked the alert sent and still be delivering it.
        await asyncio.gather(*list(event_bus._PENDING_TASKS), return_exceptions=True)
    titles = [n["title"] for n in sent]
    assert titles.count("Your order is being prepared") == 1 and titles.count("Your order is ready!") == 1
    assert "Table 3" in [n for n in sent if n["title"] == "Your order is ready!"][0]["body"]


# --------------------------------------------------------------------------- late payments: auto-refund switch

async def _late_payment(client, world, gateway, pid, event_id):
    """An online order that expired, then got paid; returns (order, saved order)."""
    db = world["db"]
    view = (await client.get("/v1/cafes/payment-gateway", headers=bearer(world["owner_a"]))).json()
    order = await _order_online(client, db, world["cafe_a"])
    await db.orders.update_one({"_id": ObjectId(order["id"])}, {"$set": {"order_status": "expired"}})
    payment = gateway.pay(order["gateway"]["razorpay_order_id"], pid)
    res = await _deliver(client, view["webhook_path"], view["webhook_secret"], "payment.captured", payment, event_id)
    assert res.status_code == 200, res.text
    return order, await db.orders.find_one({"_id": ObjectId(order["id"])})


@pytest.mark.asyncio
async def test_auto_refund_switch_is_on_by_default_owner_only_and_audited(client, world, gateway):
    db = world["db"]
    view = (await _connect(client, world)).json()
    assert view["auto_refund_late"] is True

    off = await client.patch("/v1/cafes/payment-gateway", json={"auto_refund_late": False}, headers=bearer(world["owner_a"]))
    assert off.status_code == 200 and off.json()["auto_refund_late"] is False
    assert off.json()["enabled"] is True  # the other switch is untouched
    entry = await db.audit_logs.find_one({"action": "payment_gateway.settings"})
    assert entry is not None

    # Guards: nothing to change, unknown fields, wrong types, staff instead of owner.
    assert (await client.patch("/v1/cafes/payment-gateway", json={}, headers=bearer(world["owner_a"]))).status_code == 400
    assert (await client.patch("/v1/cafes/payment-gateway", json={"auto_refund": False}, headers=bearer(world["owner_a"]))).status_code == 422
    assert (await client.patch("/v1/cafes/payment-gateway", json={"auto_refund_late": "maybe"}, headers=bearer(world["owner_a"]))).status_code == 422
    if world.get("staff_a"):
        assert (await client.patch("/v1/cafes/payment-gateway", json={"auto_refund_late": True}, headers=bearer(world["staff_a"]))).status_code == 403

    # Reconnecting (new keys) keeps the owner's choice.
    again = (await _connect(client, world)).json()
    assert again["auto_refund_late"] is False

    # A corrupt stored value never turns automatic refunds off.
    await db.cafes.update_one({"_id": ObjectId(world["cafe_a"])}, {"$set": {"payment_gateway.auto_refund_late": "no"}})
    assert (await client.get("/v1/cafes/payment-gateway", headers=bearer(world["owner_a"]))).json()["auto_refund_late"] is True


@pytest.mark.asyncio
async def test_switch_off_holds_late_payment_until_staff_refunds_it(client, world, gateway):
    await _connect(client, world)
    await client.patch("/v1/cafes/payment-gateway", json={"auto_refund_late": False}, headers=bearer(world["owner_a"]))
    order, saved = await _late_payment(client, world, gateway, "pay_h1", "evt_h1")
    [refund] = saved["refunds"]
    assert refund["status"] == "held" and gateway.refunded == []  # no money moved on its own
    event = await world["db"].events.find_one({"event_type": "payment.after_close", "data.order_id": order["id"]})
    assert event["data"]["refund_status"] == "held"
    tracked = (await client.get(f"/v1/public/orders/{order['id']}", params={"token": order["trackingToken"]})).json()
    assert tracked["refund"]["state"] == "held"

    url = f"/v1/orders/{order['id']}/refunds/{refund['refund_id']}/done"
    sent = await client.post(url, headers=bearer(world["owner_a"]))
    assert sent.status_code == 200 and sent.json()["refunds"][0]["status"] == "processed"
    assert gateway.refunded == [("pay_h1", refund["amount_paise"])]
    # A second tap can't refund twice, and a refunded payment can't be kept.
    assert (await client.post(url, headers=bearer(world["owner_a"]))).status_code == 409
    keep = await client.post(f"/v1/orders/{order['id']}/refunds/{refund['refund_id']}/keep", headers=bearer(world["owner_a"]))
    assert keep.status_code == 409 and len(gateway.refunded) == 1


@pytest.mark.asyncio
async def test_owner_can_keep_a_held_late_payment_and_then_it_cannot_be_refunded(client, world, gateway):
    db = world["db"]
    await _connect(client, world)
    await client.patch("/v1/cafes/payment-gateway", json={"auto_refund_late": False}, headers=bearer(world["owner_a"]))
    order, saved = await _late_payment(client, world, gateway, "pay_k1", "evt_k1")
    refund_id = saved["refunds"][0]["refund_id"]
    keep_url = f"/v1/orders/{order['id']}/refunds/{refund_id}/keep"

    if world.get("staff_a"):
        assert (await client.post(keep_url, headers=bearer(world["staff_a"]))).status_code == 403
    # Another restaurant's owner can't touch it.
    assert (await client.post(keep_url, headers=bearer(world["owner_b"]))).status_code == 404

    kept = await client.post(keep_url, headers=bearer(world["owner_a"]))
    assert kept.status_code == 200, kept.text
    assert kept.json()["refunds"][0]["status"] == "kept"
    assert await db.audit_logs.find_one({"action": "order.late_payment_kept"})
    assert (await client.post(f"/v1/orders/{order['id']}/refunds/{refund_id}/done", headers=bearer(world["owner_a"]))).status_code == 409
    assert gateway.refunded == []
    tracked = (await client.get(f"/v1/public/orders/{order['id']}", params={"token": order["trackingToken"]})).json()
    assert tracked["refund"] is None  # nothing is coming back to the guest


@pytest.mark.asyncio
async def test_only_late_payments_can_be_kept(client, world, gateway):
    """A refund for dishes the kitchen couldn't make is owed to the guest: the owner can't keep it."""
    db = world["db"]
    await _connect(client, world)
    order = await _order_online(client, db, world["cafe_a"])
    await db.orders.update_one({"_id": ObjectId(order["id"])}, {"$push": {"refunds": {
        "refund_id": "r_dish", "amount_paise": 100, "method": "online", "status": "failed", "reason": None}}})
    res = await client.post(f"/v1/orders/{order['id']}/refunds/r_dish/keep", headers=bearer(world["owner_a"]))
    assert res.status_code == 409
