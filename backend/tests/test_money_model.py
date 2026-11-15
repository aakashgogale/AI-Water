import hashlib
import hmac
import json
import time
import pytest
from app.modules.billing.razorpay import set_provider_override
from app.modules.money.service import split
from tests.conftest import bearer, make_user
from tests.test_billing import KEY_SECRET, WEBHOOK_SECRET, FakeRazorpay

ACCOUNT = "acc_AlphaFoods123"


class FakeRoute(FakeRazorpay):
    def __init__(self):
        super().__init__()
        self.orders, self.payments = {}, {}
        self.accounts = {ACCOUNT: {"id": ACCOUNT, "status": "activated", "legal_business_name": "Alpha Foods Pvt Ltd"}}

    async def create_order(self, amount_paise, receipt, notes, transfers):
        oid = f"order_{len(self.orders) + 1}"
        self.orders[oid] = {"id": oid, "amount": amount_paise, "notes": notes, "transfers": transfers}
        return dict(self.orders[oid])

    async def fetch_payment(self, pid):
        return dict(self.payments[pid])

    async def fetch_linked_account(self, account_id):
        from app.modules.billing.razorpay import BillingProviderError

        if account_id not in self.accounts:
            raise BillingProviderError("Razorpay: The id provided does not exist")
        return dict(self.accounts[account_id])

    def verify_order_payment(self, order_id, payment_id, signature):
        expected = hmac.new(KEY_SECRET.encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, signature)

    def pay(self, order_id, pid, method="upi"):
        self.payments[pid] = {"id": pid, "order_id": order_id, "amount": self.orders[order_id]["amount"], "status": "captured",
                              "method": method, "fee": 472, "tax": 72, "created_at": int(time.time())}
        return self.payments[pid]


@pytest.fixture
def route():
    fake = FakeRoute()
    set_provider_override(fake)
    yield fake
    set_provider_override(None)


async def _hook(client, event, entity_key, entity, event_id):
    body = json.dumps({"event": event, "payload": {entity_key: {"entity": entity}}}).encode()
    sig = hmac.new(WEBHOOK_SECRET.encode(), body, hashlib.sha256).hexdigest()
    return await client.post("/v1/billing/webhooks/razorpay", content=body,
                             headers={"x-razorpay-signature": sig, "x-razorpay-event-id": event_id, "content-type": "application/json"})


async def _menu_item(db, cafe_id):
    return await db.menu_items.find_one({"cafe_id": cafe_id, "name": "Classic Cold Coffee"})


def test_split_never_exceeds_the_payment():
    assert split(10000, 5.0) == {"commission_paise": 500, "transfer_paise": 9500}
    assert split(999, 3.5) == {"commission_paise": 35, "transfer_paise": 964}
    assert split(100, 150) == {"commission_paise": 100, "transfer_paise": 0}


@pytest.mark.asyncio
async def test_the_admin_toggle_and_per_restaurant_override(client, world, route):
    db, h = world["db"], bearer(world["admin"])
    menu = lambda: client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})  # noqa: E731
    assert (await menu()).json()["payments"] == {"upi": True, "online": False, "pay_first": False}  # subscription: pay the restaurant directly

    assert (await client.put("/v1/admin/money-model", json={"model": "commission"}, headers=h)).status_code == 200
    view = (await client.get("/v1/admin/money-model", headers=h)).json()
    alpha = next(c for c in view["cafes"] if c["id"] == world["cafe_a"])
    assert view["platform_model"] == "commission" and alpha["model"] == "commission" and not alpha["online_ready"]
    assert "linked account" in alpha["problem"]
    assert (await menu()).json()["payments"] == {"upi": True, "online": False, "pay_first": False}  # not set up yet: still direct UPI

    bad = await client.put(f"/v1/admin/money-model/cafes/{world['cafe_a']}", json={"route_account_id": "12345"}, headers=h)
    assert bad.status_code == 400
    missing = (await client.put(f"/v1/admin/money-model/cafes/{world['cafe_a']}", json={"route_account_id": "acc_Nope000000"}, headers=h)).json()
    assert missing["route"]["status"] == "not_found" and not missing["online_ready"]
    ready = (await client.put(f"/v1/admin/money-model/cafes/{world['cafe_a']}", json={"route_account_id": ACCOUNT}, headers=h)).json()
    assert ready["online_ready"] and ready["route"]["name"] == "Alpha Foods Pvt Ltd"
    assert (await menu()).json()["payments"] == {"upi": False, "online": True, "pay_first": False}  # UPI now goes through the platform

    # One restaurant can stay on subscription while the platform default is commission.
    beta = (await client.put(f"/v1/admin/money-model/cafes/{world['cafe_b']}", json={"override": "subscription"}, headers=h)).json()
    assert beta["model"] == "subscription" and beta["override"] == "subscription"
    back = (await client.put(f"/v1/admin/money-model/cafes/{world['cafe_b']}", json={"override": None}, headers=h)).json()
    assert back["model"] == "commission" and back["override"] is None

    # Plan fees belong to the subscription model.
    await client.put("/v1/billing/details", json={"legal_name": "Alpha Foods", "address": "12 MG Road", "state_code": "29"}, headers=bearer(world["owner_a"]))
    blocked = await client.post("/v1/billing/checkout", json={"plan_key": "pro"}, headers=bearer(world["owner_a"]))
    assert blocked.status_code == 400 and "commission model" in blocked.json()["detail"]

    support = await make_user(db, "sup2@hellotable.app", "platform_admin", "platform_admin")
    await db.staff_users.update_one({"email": "sup2@hellotable.app"}, {"$set": {"admin_role": "support"}})
    assert (await client.put("/v1/admin/money-model", json={"model": "subscription"}, headers=bearer(support))).status_code == 403
    assert (await client.put(f"/v1/admin/money-model/cafes/{world['cafe_a']}", json={"override": None}, headers=bearer(support))).status_code == 403
    assert (await client.get("/v1/admin/money-model", headers=bearer(support))).status_code == 200


@pytest.mark.asyncio
async def test_an_online_payment_is_split_and_reaches_the_reports(client, world, route):
    db, h = world["db"], bearer(world["admin"])
    await db.cafes.update_one({"slug": "cafe-alpha"}, {"$set": {"commission_rate": 5.0}})
    await client.put("/v1/admin/money-model", json={"model": "commission"}, headers=h)
    await client.put(f"/v1/admin/money-model/cafes/{world['cafe_a']}", json={"route_account_id": ACCOUNT}, headers=h)

    item = str((await _menu_item(db, world["cafe_a"]))["_id"])
    placed = await client.post("/v1/public/orders", json={
        "cafe_slug": "cafe-alpha", "table_number": "1", "guest_name": "Ria", "phone": "9876543210",
        "payment_method": "online", "items": [{"id": item, "quantity": 2}],
    })
    assert placed.status_code == 200, placed.text
    order = placed.json()
    total = round(order["totalAmount"] * 100)
    gw = order["gateway"]
    assert order["paymentStatus"] == "unpaid" and order["payOnline"] and gw["amount_paise"] == total
    transfers = route.orders[gw["razorpay_order_id"]]["transfers"]
    assert transfers[0]["account"] == ACCOUNT and transfers[0]["amount"] == total - round(total * 0.05)

    # Asking again gives the same Razorpay order instead of a second one.
    token = order["trackingToken"]
    again = (await client.post(f"/v1/public/orders/{order['id']}/gateway-order", json={"token": token})).json()
    assert again["razorpay_order_id"] == gw["razorpay_order_id"] and len(route.orders) == 1

    payment = route.pay(gw["razorpay_order_id"], "pay_Diner001")
    forged = await client.post(f"/v1/public/orders/{order['id']}/gateway-verify", json={
        "token": token, "razorpay_order_id": gw["razorpay_order_id"], "razorpay_payment_id": payment["id"], "razorpay_signature": "0" * 64})
    assert forged.status_code == 400
    sig = hmac.new(KEY_SECRET.encode(), f"{gw['razorpay_order_id']}|{payment['id']}".encode(), hashlib.sha256).hexdigest()
    paid = (await client.post(f"/v1/public/orders/{order['id']}/gateway-verify", json={
        "token": token, "razorpay_order_id": gw["razorpay_order_id"], "razorpay_payment_id": payment["id"], "razorpay_signature": sig})).json()
    assert paid["paymentStatus"] == "paid" and paid["paymentMethod"] == "online" and not paid.get("payOnline")

    # The webhook for the same payment changes nothing more.
    assert (await _hook(client, "payment.captured", "payment", payment, "evt_cap_1")).status_code == 200
    stored = await db.orders.find_one({"order_no": order["orderId"]})
    assert len([p for p in stored["payments"] if p.get("gateway_payment_id")]) == 1
    assert (await client.post(f"/v1/public/orders/{order['id']}/gateway-order", json={"token": token})).status_code == 409

    await _hook(client, "transfer.processed", "transfer", {"id": "trf_1", "source": payment["id"], "status": "processed",
                                                           "recipient_settlement_id": "setl_1"}, "evt_trf_1")
    rows = (await client.get("/v1/admin/settlements", params={"refresh": True}, headers=h)).json()
    alpha = next(r for r in rows if r["cafe_id"] == world["cafe_a"])
    assert alpha["gross_paise"] == total and alpha["commission_paise"] == round(total * 0.05) and alpha["gateway_fee_paise"] == 472
    assert alpha["status"] == "settled" and alpha["payout_method"] == "razorpay_route"

    overview = (await client.get("/v1/admin/overview", headers=h)).json()
    assert overview["commission_earned_paise"] == round(total * 0.05)
    money = (await client.get("/v1/admin/money-model", headers=h)).json()
    assert money["this_month"]["commission_paise"] == round(total * 0.05) and money["pending_transfers"] == 0
    log = (await client.get("/v1/admin/money-model/payments", headers=h)).json()
    assert log[0]["transfer_status"] == "processed" and log[0]["payment_id"] == "pay_Diner001"


@pytest.mark.asyncio
async def test_online_is_refused_where_it_is_not_set_up(client, world, route):
    db = world["db"]
    item = str((await _menu_item(db, world["cafe_a"]))["_id"])
    res = await client.post("/v1/public/orders", json={
        "cafe_slug": "cafe-alpha", "table_number": "1", "guest_name": "Ria", "phone": "9876543210",
        "payment_method": "online", "items": [{"id": item, "quantity": 1}],
    })
    assert res.status_code == 400 and "counter" in res.json()["detail"]
