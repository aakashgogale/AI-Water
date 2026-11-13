import hashlib
import hmac
import json
import time
from datetime import datetime, timedelta, timezone
import pytest
from app.modules.billing import gst
from app.modules.billing.razorpay import set_provider_override
from app.modules.billing.service import sweep_billing
from app.modules.platform import service as platform_service
from tests.conftest import bearer, make_user

KEY_SECRET = "test_key_secret"
WEBHOOK_SECRET = "whsec_test"
PRO_WITH_GST = 353882  # 2,999.00 + 18% GST
ENT_WITH_GST = 943882  # 7,999.00 + 18% GST


class FakeRazorpay:
    """Behaves like Razorpay's Subscriptions API, in memory."""

    name = "razorpay"
    key_id = "rzp_test_fake"

    def __init__(self):
        self.plans, self.subs, self.calls = {}, {}, []
        self._webhook_secret = WEBHOOK_SECRET

    async def create_plan(self, name, amount_paise, description, notes):
        pid = f"plan_{len(self.plans) + 1}"
        self.plans[pid] = amount_paise
        self.calls.append(("create_plan", amount_paise))
        return pid

    async def create_subscription(self, plan_id, start_at, notes):
        sid = f"sub_{len(self.subs) + 1}"
        self.subs[sid] = {"id": sid, "status": "created", "plan_id": plan_id, "notes": notes, "start_at": start_at,
                          "short_url": f"https://rzp.io/i/{sid}", "paid_count": 0}
        self.calls.append(("create_subscription", plan_id, start_at))
        return dict(self.subs[sid])

    async def fetch_subscription(self, sid):
        return dict(self.subs[sid])

    async def cancel_subscription(self, sid, at_cycle_end):
        self.calls.append(("cancel", sid, at_cycle_end))
        if not at_cycle_end:
            self.subs[sid]["status"] = "cancelled"
        return dict(self.subs[sid])

    async def pause_subscription(self, sid):
        self.subs[sid]["status"] = "paused"
        return dict(self.subs[sid])

    async def resume_subscription(self, sid):
        self.subs[sid]["status"] = "active"
        return dict(self.subs[sid])

    def verify_checkout(self, payment_id, sid, signature):
        expected = hmac.new(KEY_SECRET.encode(), f"{payment_id}|{sid}".encode(), hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, signature)

    def verify_webhook(self, body, signature):
        return hmac.compare_digest(hmac.new(WEBHOOK_SECRET.encode(), body, hashlib.sha256).hexdigest(), signature)

    def set(self, sid, status, **extra):
        now = int(time.time())
        self.subs[sid].update({"status": status, "current_start": now, "current_end": now + 30 * 86400, "charge_at": now + 30 * 86400, **extra})
        return dict(self.subs[sid])


@pytest.fixture
def razorpay():
    fake = FakeRazorpay()
    set_provider_override(fake)
    yield fake
    set_provider_override(None)


_event_seq = [0]


async def _webhook(client, event, sub, payment=None, secret=WEBHOOK_SECRET, event_id=None):
    _event_seq[0] += 1
    payload = {"subscription": {"entity": sub}}
    if payment:
        payload["payment"] = {"entity": payment}
    body = json.dumps({"entity": "event", "event": event, "payload": payload}).encode()
    sig = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return await client.post("/v1/billing/webhooks/razorpay", content=body, headers={
        "x-razorpay-signature": sig, "x-razorpay-event-id": event_id or f"evt_{_event_seq[0]}", "content-type": "application/json",
    })


def _payment(pid, amount):
    return {"id": pid, "amount": amount, "status": "captured", "method": "upi", "created_at": int(time.time())}


async def _settings(client, world, **values):
    res = await client.put("/v1/admin/settings", json=values, headers=bearer(world["admin"]))
    assert res.status_code == 200, res.text
    platform_service.invalidate_settings_cache()


async def _details(client, owner, gstin="29ABCDE1234F1Z5", state="29"):
    res = await client.put("/v1/billing/details", json={
        "legal_name": "Alpha Foods Pvt Ltd", "gstin": gstin, "address": "12 MG Road, Bengaluru", "state_code": state,
    }, headers=bearer(owner))
    assert res.status_code == 200, res.text


def test_gst_split_years_and_amounts():
    assert gst.with_gst(299900, 18) == PRO_WITH_GST
    intra = gst.split_tax(PRO_WITH_GST, 18, "29", "29")
    assert intra["taxable_paise"] == 299900 and intra["cgst_paise"] + intra["sgst_paise"] == 53982 and intra["igst_paise"] == 0
    inter = gst.split_tax(PRO_WITH_GST, 18, "29", "27")
    assert inter["igst_paise"] == 53982 and not inter["intra_state"]
    assert gst.financial_year(datetime(2026, 3, 31, 20, 0, tzinfo=timezone.utc)) == "2026-27"  # 1 April in IST
    assert gst.financial_year(datetime(2026, 3, 1, tzinfo=timezone.utc)) == "2025-26"
    assert gst.valid_gstin("29ABCDE1234F1Z5") and not gst.valid_gstin("99ABCDE1234F1Z5") and not gst.valid_gstin("29ABC")


@pytest.mark.asyncio
async def test_approval_starts_a_trial_and_a_mandate_charges_after_it(client, world, razorpay):
    db = world["db"]
    pending = world["pending"]
    assert (await client.post(f"/v1/admin/cafes/{pending}/approve", headers=bearer(world["admin"]))).status_code == 200
    cafe = await db.cafes.find_one({"_id": __import__("bson").ObjectId(pending)})
    assert cafe["plan"] == "pro" and cafe["billing"]["status"] == "trialing" and cafe["commission_rate"] == 3.5

    owner = world["owner_p"]
    await db.staff_users.update_one({"email": "owner@pending.com"}, {"$set": {"is_active": True}})
    h = bearer(owner)
    me = (await client.get("/v1/billing/me", headers=h)).json()
    assert me["online_billing"] and me["billing"]["status"] == "trialing"
    assert next(p for p in me["plans"] if p["key"] == "pro")["price_with_gst_paise"] == PRO_WITH_GST

    no_details = await client.post("/v1/billing/checkout", json={"plan_key": "pro"}, headers=h)
    assert no_details.status_code == 400 and "billing details" in no_details.json()["detail"]
    bad_gst = await client.put("/v1/billing/details", json={"legal_name": "X Co", "gstin": "27ABCDE1234F1Z5", "address": "Somewhere 1", "state_code": "29"}, headers=h)
    assert bad_gst.status_code == 400
    await _details(client, owner)

    checkout = (await client.post("/v1/billing/checkout", json={"plan_key": "pro"}, headers=h)).json()
    assert checkout["key_id"] == "rzp_test_fake" and checkout["amount_paise"] == PRO_WITH_GST
    trial_end = cafe["billing"]["trial_ends_at"]
    assert razorpay.calls[-1][2] == int(trial_end.replace(tzinfo=timezone.utc).timestamp() if trial_end.tzinfo is None else trial_end.timestamp())
    sid = checkout["subscription_id"]

    # Checkout says it worked; a forged signature is refused, the real one is accepted.
    forged = await client.post("/v1/billing/verify", json={"razorpay_payment_id": "pay_auth", "razorpay_subscription_id": sid, "razorpay_signature": "x" * 64}, headers=h)
    assert forged.status_code == 400
    razorpay.set(sid, "authenticated")
    sig = hmac.new(KEY_SECRET.encode(), f"pay_auth|{sid}".encode(), hashlib.sha256).hexdigest()
    ok = (await client.post("/v1/billing/verify", json={"razorpay_payment_id": "pay_auth", "razorpay_subscription_id": sid, "razorpay_signature": sig}, headers=h)).json()
    assert ok["status"] == "trialing" and ok["mandate"] and ok["subscription_id"] == sid

    # Trial over: the first monthly charge arrives by webhook and makes a GST invoice, once.
    first = await _webhook(client, "subscription.charged", razorpay.set(sid, "active", paid_count=1), _payment("pay_1", PRO_WITH_GST), event_id="evt_charge_1")
    assert first.status_code == 200
    again = await _webhook(client, "subscription.charged", razorpay.subs[sid], _payment("pay_1", PRO_WITH_GST), event_id="evt_charge_1")
    assert again.json().get("duplicate") is True
    me = (await client.get("/v1/billing/me", headers=h)).json()
    assert me["billing"]["status"] == "active" and len(me["invoices"]) == 1
    inv = me["invoices"][0]
    assert inv["total_paise"] == PRO_WITH_GST and inv["taxable_paise"] == 299900 and inv["buyer"]["gstin"] == "29ABCDE1234F1Z5"
    assert inv["number"].startswith("HT/") and inv["cgst_paise"] + inv["sgst_paise"] == 53982
    printed = await client.get(f"/v1/billing/invoices/{inv['id']}/print", headers=h)
    assert printed.status_code == 200 and "Tax Invoice" in printed.text and "29ABCDE1234F1Z5" in printed.text
    assert (await client.get(f"/v1/billing/invoices/{inv['id']}/print", headers=bearer(world["owner_a"]))).status_code == 404

    assert (await _webhook(client, "subscription.charged", razorpay.subs[sid], secret="wrong")).status_code == 400


@pytest.mark.asyncio
async def test_failed_payments_get_grace_then_the_unpaid_rule(client, world, razorpay):
    db = world["db"]
    owner = world["owner_a"]
    h = bearer(owner)
    await _details(client, owner, gstin=None, state="27")
    sid = (await client.post("/v1/billing/checkout", json={"plan_key": "pro"}, headers=h)).json()["subscription_id"]
    await _webhook(client, "subscription.activated", razorpay.set(sid, "active"))
    await _webhook(client, "subscription.charged", razorpay.subs[sid], _payment("pay_a", PRO_WITH_GST))
    inv = (await client.get("/v1/billing/invoices", headers=h)).json()[0]
    assert inv["igst_paise"] == 0 and inv["buyer"]["state_code"] == "27"  # no platform GSTIN yet: treated as intra-state

    await _settings(client, world, billing_unpaid_action="pause", billing_grace_days=2)
    await _webhook(client, "subscription.pending", razorpay.set(sid, "pending"))
    cafe = (await client.get("/v1/cafes/me", headers=h)).json()
    assert cafe["billing"]["status"] == "past_due" and cafe["ordering_state"]["open"]  # still trading during grace

    await db.cafes.update_one({"_id": __import__("bson").ObjectId(world["cafe_a"])}, {"$set": {"billing.grace_ends_at": datetime.now(timezone.utc) - timedelta(minutes=1)}})
    assert (await sweep_billing(db))["unpaid"] == 1
    cafe = (await client.get("/v1/cafes/me", headers=h)).json()
    assert cafe["billing"]["status"] == "unpaid" and cafe["ordering_state"]["reason"] == "billing" and not cafe["ordering_state"]["open"]

    # Razorpay's retry succeeds: everything comes back.
    await _webhook(client, "subscription.charged", razorpay.set(sid, "active"), _payment("pay_b", PRO_WITH_GST))
    cafe = (await client.get("/v1/cafes/me", headers=h)).json()
    assert cafe["billing"]["status"] == "active" and cafe["ordering_state"]["open"] and cafe["plan"] == "pro"

    # Retries exhausted with the downgrade rule: straight to the free plan.
    await _settings(client, world, billing_unpaid_action="downgrade")
    await _webhook(client, "subscription.halted", razorpay.set(sid, "halted"))
    cafe = (await client.get("/v1/cafes/me", headers=h)).json()
    assert cafe["billing"]["status"] == "unpaid" and cafe["plan"] == "free" and cafe["ordering_state"]["open"]


@pytest.mark.asyncio
async def test_trials_without_a_mandate_end_on_the_free_plan(client, world, razorpay):
    db = world["db"]
    h = bearer(world["owner_b"])
    assert (await client.post("/v1/billing/trial", json={"plan_key": "enterprise"}, headers=h)).json()["status"] == "trialing"
    assert (await client.post("/v1/billing/trial", json={"plan_key": "pro"}, headers=h)).status_code == 400  # once only
    await db.cafes.update_one({"_id": __import__("bson").ObjectId(world["cafe_b"])}, {"$set": {"billing.trial_ends_at": datetime.now(timezone.utc) - timedelta(hours=1)}})
    assert (await sweep_billing(db))["trials_ended"] == 1
    cafe = (await client.get("/v1/cafes/me", headers=h)).json()
    assert cafe["plan"] == "free" and cafe["billing"]["status"] == "free"


@pytest.mark.asyncio
async def test_upgrades_start_now_and_downgrades_wait_for_the_month_end(client, world, razorpay):
    owner = world["owner_a"]
    h = bearer(owner)
    await _details(client, owner)
    pro = (await client.post("/v1/billing/checkout", json={"plan_key": "pro"}, headers=h)).json()["subscription_id"]
    await _webhook(client, "subscription.activated", razorpay.set(pro, "active"))

    up = (await client.post("/v1/billing/checkout", json={"plan_key": "enterprise"}, headers=h)).json()
    assert up["starts_at"] is None and up["amount_paise"] == ENT_WITH_GST
    await _webhook(client, "subscription.authenticated", razorpay.set(up["subscription_id"], "authenticated"))
    me = (await client.get("/v1/billing/me", headers=h)).json()["billing"]
    assert me["plan"] == "pro" and me["pending_plan_key"] == "enterprise"  # not switched until paid
    await _webhook(client, "subscription.activated", razorpay.set(up["subscription_id"], "active"))
    me = (await client.get("/v1/billing/me", headers=h)).json()["billing"]
    assert me["plan"] == "enterprise" and me["subscription_id"] == up["subscription_id"]
    assert ("cancel", pro, False) in razorpay.calls  # the old plan stops at once

    down = (await client.post("/v1/billing/checkout", json={"plan_key": "pro"}, headers=h)).json()
    assert down["starts_at"] is not None
    await _webhook(client, "subscription.authenticated", razorpay.set(down["subscription_id"], "authenticated"))
    assert ("cancel", up["subscription_id"], True) in razorpay.calls  # enterprise runs to the month's end
    await _webhook(client, "subscription.cancelled", razorpay.set(up["subscription_id"], "cancelled"))
    assert (await client.get("/v1/billing/me", headers=h)).json()["billing"]["plan"] == "enterprise"  # not dropped to free
    await _webhook(client, "subscription.activated", razorpay.set(down["subscription_id"], "active"))
    me = (await client.get("/v1/billing/me", headers=h)).json()["billing"]
    assert me["plan"] == "pro" and me["status"] == "active"
    assert ("create_plan", PRO_WITH_GST) in razorpay.calls and len([c for c in razorpay.calls if c == ("create_plan", PRO_WITH_GST)]) == 1


@pytest.mark.asyncio
async def test_admin_billing_screens_and_roles(client, world, razorpay):
    db, h = world["db"], bearer(world["admin"])
    support = await make_user(db, "sup@hellotable.app", "platform_admin", "platform_admin")
    finance = await make_user(db, "fin@hellotable.app", "platform_admin", "platform_admin")
    await db.staff_users.update_one({"email": "sup@hellotable.app"}, {"$set": {"admin_role": "support"}})
    await db.staff_users.update_one({"email": "fin@hellotable.app"}, {"$set": {"admin_role": "finance"}})

    overview = (await client.get("/v1/admin/billing/overview", headers=bearer(support))).json()
    assert overview["provider"]["configured"] and overview["provider"]["webhook_url"].endswith("/v1/billing/webhooks/razorpay")
    cafe_a = world["cafe_a"]
    assert (await client.post(f"/v1/admin/billing/cafes/{cafe_a}/trial", json={"days": 7}, headers=bearer(support))).status_code == 403
    trial = await client.post(f"/v1/admin/billing/cafes/{cafe_a}/trial", json={"plan_key": "pro", "days": 7}, headers=bearer(finance))
    assert trial.status_code == 200 and trial.json()["status"] == "trialing"
    extended = (await client.post(f"/v1/admin/billing/cafes/{cafe_a}/trial", json={"days": 5}, headers=h)).json()
    assert extended["trial_ends_at"] > trial.json()["trial_ends_at"]
    manual = (await client.post(f"/v1/admin/billing/cafes/{cafe_a}/manual-plan", json={"plan_key": "enterprise"}, headers=h)).json()
    assert manual["status"] == "manual" and manual["plan"] == "enterprise"
    listed = (await client.get("/v1/admin/billing/cafes", params={"status": "manual"}, headers=h)).json()
    assert [c["id"] for c in listed] == [cafe_a]
    detail = (await client.get(f"/v1/admin/billing/cafes/{cafe_a}", headers=h)).json()
    assert any("without billing" in a["message"] for a in detail["activity"])

    bad = await client.put("/v1/admin/settings", json={"billing_gstin": "29BAD"}, headers=h)
    assert bad.status_code == 400
    await _settings(client, world, billing_gstin="29AAACH1234A1Z5", billing_legal_name="HelloTable Technologies Pvt Ltd")
    assert (await client.get("/v1/admin/billing/overview", headers=h)).json()["settings"]["billing_state_code"] == "29"
