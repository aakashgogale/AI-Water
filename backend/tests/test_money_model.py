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
async def test_there_is_no_commission_model(client, world, route):
    """HelloTable is subscription-only: commission can't be switched on, and old commission settings are ignored."""
    db, h = world["db"], bearer(world["admin"])
    menu = lambda: client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})  # noqa: E731

    refused = await client.put("/v1/admin/money-model", json={"model": "commission"}, headers=h)
    assert refused.status_code == 400 and "subscriptions only" in refused.json()["detail"]
    refused = await client.put(f"/v1/admin/money-model/cafes/{world['cafe_a']}", json={"override": "commission"}, headers=h)
    assert refused.status_code == 400

    # Even with commission left in the database and a payout account ready, guests pay the restaurant directly.
    await db.platform_settings.update_one({"_id": "global"}, {"$set": {"money_model": "commission"}}, upsert=True)
    await db.cafes.update_one({"slug": "cafe-alpha"}, {"$set": {"money_model": "commission", "route": {"account_id": ACCOUNT, "status": "activated"}}})
    from app.modules.platform.service import invalidate_settings_cache
    invalidate_settings_cache()
    assert (await menu()).json()["payments"] == {"upi": True, "online": False, "pay_first": False}
    item = str((await _menu_item(db, world["cafe_a"]))["_id"])
    online = await client.post("/v1/public/orders", json={
        "cafe_slug": "cafe-alpha", "table_number": "1", "guest_name": "Ria", "phone": "9876543210",
        "payment_method": "online", "items": [{"id": item, "quantity": 1}],
    })
    assert online.status_code == 400

    # Plans are always bought as subscriptions.
    await client.put("/v1/billing/details", json={"legal_name": "Alpha Foods", "address": "12 MG Road", "state_code": "29"}, headers=bearer(world["owner_a"]))
    checkout = await client.post("/v1/billing/checkout", json={"plan_key": "pro"}, headers=bearer(world["owner_a"]))
    assert "commission model" not in checkout.text

    support = await make_user(db, "sup2@hellotable.app", "platform_admin", "platform_admin")
    await db.staff_users.update_one({"email": "sup2@hellotable.app"}, {"$set": {"admin_role": "support"}})
    assert (await client.put("/v1/admin/money-model", json={"model": "subscription"}, headers=bearer(support))).status_code == 403


@pytest.mark.asyncio
async def test_online_is_refused_where_it_is_not_set_up(client, world, route):
    db = world["db"]
    item = str((await _menu_item(db, world["cafe_a"]))["_id"])
    res = await client.post("/v1/public/orders", json={
        "cafe_slug": "cafe-alpha", "table_number": "1", "guest_name": "Ria", "phone": "9876543210",
        "payment_method": "online", "items": [{"id": item, "quantity": 1}],
    })
    assert res.status_code == 400 and "counter" in res.json()["detail"]
