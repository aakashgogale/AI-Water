"""
M8 loyalty: earning on paid orders (once, reversed on cancel), redeeming at the counter and on the QR menu (held
before the order is saved, given back on failure or cancel), referrals with fraud guards, expiry, the guest's OTP
sign-in, and the rules (plan, permissions, tenants).
"""
from datetime import timedelta

import pytest
from bson import ObjectId

from app.core import flags
from app.database import INDEX_SPECS, _ensure_index
from app.modules.loyalty import engine, service
from app.modules.platform.entitlements import invalidate_entitlements
from app.timeutil import utcnow
from tests.conftest import bearer
from tests.test_staff_permissions import add_staff

RULES = {**engine.DEFAULTS, "enabled": True, "points_per_100": 10, "visit_bonus": 5, "point_value_paise": 10,
         "min_redeem": 50, "max_redeem_bp": 2000, "expiry_days": 180, "referrer_points": 100, "referee_points": 50}


def test_points_earned_on_what_was_paid_for_the_food():
    lines = [{"item_id": "a", "line_total_paise": 30_000}, {"item_id": "b", "line_total_paise": 10_000}]
    assert engine.earn_points(RULES, lines, 40_000, 0) == 40 + 5  # ₹400 -> 40 points + visit bonus
    assert engine.earn_points(RULES, lines, 40_000, 10_000) == 30 + 5  # on the bill after the discount
    double = {**RULES, "multipliers": {"a": 2}}
    assert engine.earn_points(double, lines, 40_000, 0) == 40 + 5 + 30  # dish "a" earns twice


def test_redemption_limits():
    assert engine.redeem(RULES, 500, 1000, 100_000) == (500, 5_000)  # 500 points = ₹50, within 20% of ₹1000
    assert engine.redeem(RULES, 900, 1000, 10_000) == (200, 2_000)  # capped at 20% of a ₹100 bill
    for wanted, balance, bill in ((2000, 1000, 100_000), (10, 1000, 100_000), (100, 1000, 1_000)):
        with pytest.raises(engine.LoyaltyError):
            engine.redeem(RULES, wanted, balance, bill)
    with pytest.raises(engine.LoyaltyError):
        engine.clean_settings({"max_redeem_bp": 20_000})


@pytest.fixture(autouse=True)
def fresh():
    flags.invalidate()
    invalidate_entitlements()
    yield
    flags.invalidate()
    invalidate_entitlements()


async def _setup(client, world):
    db, owner = world["db"], world["owner_a"]
    for spec in INDEX_SPECS:
        if spec[0] in ("loyalty_accounts", "loyalty_ledger", "loyalty_otps"):
            await _ensure_index(db, spec)
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.loyalty": True}})
    invalidate_entitlements()
    body = {k: v for k, v in RULES.items() if k != "multipliers"}
    res = await client.put("/v1/loyalty/settings", json=body, headers=bearer(owner))
    assert res.status_code == 200, res.text
    return str((await db.menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"}))["_id"])  # ₹120


async def _pos(client, world, dish, qty=1, **extra):
    res = await client.post("/v1/pos/orders", json={"order_type": "takeaway", "items": [{"id": dish, "quantity": qty}], **extra},
                            headers=bearer(world["staff_a"]))
    assert res.status_code == 200, res.text
    return res.json()


async def _balance(db, cafe, phone):
    acc = await db.loyalty_accounts.find_one({"cafe_id": cafe, "phone": phone}) or {}
    return int(acc.get("balance") or 0)


@pytest.mark.asyncio
async def test_points_follow_paid_orders_once_and_go_back_on_cancel(client, world):
    db, cafe = world["db"], world["cafe_a"]
    dish = await _setup(client, world)
    unpaid = await _pos(client, world, dish, 5, customer_phone="9876500001", customer_name="Ria")
    await service.reconcile_order(db, unpaid["id"])
    assert await _balance(db, cafe, "9876500001") == 0  # nothing until it is paid
    paid = await _pos(client, world, dish, 5, customer_phone="9876500001", customer_name="Ria", payment_method="cash")
    for _ in range(4):
        await service.reconcile_order(db, paid["id"])
    assert await _balance(db, cafe, "9876500001") == 60 + 5  # ₹600 -> 60 points + visit bonus, once
    res = await client.post(f"/v1/orders/{paid['id']}/transition", json={"to_status": "cancelled"}, headers=bearer(world["staff_a"]))
    assert res.status_code == 200
    await service.reconcile_order(db, paid["id"])
    assert await _balance(db, cafe, "9876500001") == 0


@pytest.mark.asyncio
async def test_redeeming_at_the_counter(client, world):
    db, cafe, staff = world["db"], world["cafe_a"], world["staff_a"]
    dish = await _setup(client, world)
    await service.post(db, cafe, "9876500002", "adjust", 300, "seed-1")
    look = (await client.get("/v1/loyalty/guests/9876500002", params={"bill_paise": 60_000}, headers=bearer(staff))).json()
    assert look["balance"] == 300 and look["max_redeem_points"] == 300  # 20% of ₹600 = ₹120 = 1200 points; has 300
    quote = (await client.post("/v1/pos/quote", json={"items": [{"id": dish, "quantity": 5}], "loyalty_phone": "9876500002",
                                                       "redeem_points": 300}, headers=bearer(staff))).json()
    assert quote["loyalty_points"] == 300 and quote["loyalty_discount_paise"] == 3_000 and quote["discount_paise"] == 3_000
    order = await _pos(client, world, dish, 5, loyalty_phone="9876500002", redeem_points=300, payment_method="cash")
    assert order["discount_paise"] == 3_000 and order["total_paise"] == 60_000 - 3_000
    assert order["customer_phone"] == "9876500002"
    assert await _balance(db, cafe, "9876500002") == 0
    too_much = await client.post("/v1/pos/orders", json={"order_type": "takeaway", "items": [{"id": dish}], "loyalty_phone": "9876500002",
                                                          "redeem_points": 100}, headers=bearer(staff))
    assert too_much.status_code == 400
    await service.reconcile_order(db, order["id"])
    earned = await _balance(db, cafe, "9876500002")
    assert earned == 57 + 5  # on ₹570 actually paid for the food
    await client.post(f"/v1/orders/{order['id']}/transition", json={"to_status": "cancelled"}, headers=bearer(staff))
    await service.reconcile_order(db, order["id"])
    assert await _balance(db, cafe, "9876500002") == 300  # the redeemed points back, the earned ones reversed
    assert await service.hold(db, cafe, "9876500002", 300, "same-order") and await service.hold(db, cafe, "9876500002", 0, "same-order")
    assert await _balance(db, cafe, "9876500002") == 0  # a retried hold for the same order takes nothing more


@pytest.mark.asyncio
async def test_referrals_reward_both_once_with_guards(client, world):
    db, cafe = world["db"], world["cafe_a"]
    dish = await _setup(client, world)
    referrer = await service.account(db, cafe, "9876500010")
    code = referrer["referral_code"]
    assert await service.apply_referral(db, cafe, "9876500010", code) == "You cannot use your own code"
    assert await service.apply_referral(db, cafe, "9876500011", "NOPE99") == "Unknown referral code"
    first = await _pos(client, world, dish, 1, customer_phone="9876500011", customer_name="New", payment_method="cash", referral_code=code)
    await service.reconcile_order(db, first["id"])
    await service.reconcile_order(db, first["id"])
    assert await _balance(db, cafe, "9876500010") == 100
    assert await _balance(db, cafe, "9876500011") == 12 + 5 + 50  # own points + welcome reward
    second = await _pos(client, world, dish, 1, customer_phone="9876500011", customer_name="New", payment_method="cash")
    await service.reconcile_order(db, second["id"])
    assert await _balance(db, cafe, "9876500010") == 100  # only the first paid order counts
    assert await service.apply_referral(db, cafe, "9876500011", code) == "Referral codes are for a first visit"


@pytest.mark.asyncio
async def test_points_lapse_without_a_visit(client, world):
    db, cafe = world["db"], world["cafe_a"]
    await _setup(client, world)
    await service.post(db, cafe, "9876500020", "adjust", 400, "seed-2")
    await db.loyalty_accounts.update_one({"cafe_id": cafe, "phone": "9876500020"}, {"$set": {"last_visit_at": utcnow() - timedelta(days=181)}})
    await service.sweep_once(db)
    await service.sweep_once(db)
    assert await _balance(db, cafe, "9876500020") == 0
    assert await db.loyalty_ledger.count_documents({"phone": "9876500020", "kind": "expire"}) == 1


@pytest.mark.asyncio
async def test_a_guest_signs_in_by_otp_and_uses_points_on_the_qr_menu(client, world):
    db, cafe = world["db"], world["cafe_a"]
    dish = await _setup(client, world)
    await service.post(db, cafe, "9876500030", "adjust", 200, "seed-3")
    sent = (await client.post("/v1/public/loyalty/otp", json={"cafe_slug": "cafe-alpha", "phone": "9876500030"})).json()
    assert sent["sent"] is False and len(sent["dev_code"]) == 6  # local development: no WhatsApp configured
    wrong = await client.post("/v1/public/loyalty/verify", json={"cafe_slug": "cafe-alpha", "phone": "9876500030", "code": "000000" if sent["dev_code"] != "000000" else "111111"})
    assert wrong.status_code == 400
    token = (await client.post("/v1/public/loyalty/verify", json={"cafe_slug": "cafe-alpha", "phone": "9876500030", "code": sent["dev_code"]})).json()["token"]
    me = (await client.get("/v1/public/loyalty/me", headers={"X-Loyalty-Token": token})).json()
    assert me["balance"] == 200 and me["referral_code"]
    body = {"cafe_slug": "cafe-alpha", "table_number": "2", "guest_name": "Ria", "payment_method": "counter",
            "items": [{"id": dish, "quantity": 5}], "loyalty_token": token, "redeem_points": 100}
    other = await client.post("/v1/public/orders", json={**body, "phone": "9876500099"})
    assert other.status_code == 403  # points belong to the verified phone
    res = await client.post("/v1/public/orders", json=body)
    assert res.status_code == 200, res.text
    order = await db.orders.find_one({"_id": ObjectId(res.json()["id"])})
    assert order["loyalty"] == {"points": 100, "discount_paise": 1_000} and order["customer_phone"] == "9876500030"
    assert await _balance(db, cafe, "9876500030") == 100
    no_token = await client.post("/v1/public/orders", json={**body, "loyalty_token": "forged"})
    assert no_token.status_code == 401


@pytest.mark.asyncio
async def test_plan_permissions_and_tenants(client, world):
    db, owner, staff = world["db"], world["owner_a"], world["staff_a"]
    assert (await client.get("/v1/loyalty/settings", headers=bearer(owner))).status_code == 402
    await _setup(client, world)
    cook = await add_staff(client, world, "cook@alpha.com", ["orders"])
    assert (await client.get("/v1/loyalty/guests/9876500040", headers=bearer(cook))).status_code == 403
    assert (await client.get("/v1/loyalty/guests/9876500040", headers=bearer(staff))).status_code == 200
    assert (await client.put("/v1/loyalty/settings", json={"min_redeem": 10}, headers=bearer(staff))).status_code == 403
    assert (await client.post("/v1/loyalty/guests/9876500040/adjust", json={"points": 50, "reason": "goodwill", "client_ref": "adj-1"},
                              headers=bearer(staff))).status_code == 403
    res = await client.post("/v1/loyalty/guests/9876500040/adjust", json={"points": 50, "reason": "goodwill", "client_ref": "adj-1"}, headers=bearer(owner))
    again = await client.post("/v1/loyalty/guests/9876500040/adjust", json={"points": 50, "reason": "goodwill", "client_ref": "adj-1"}, headers=bearer(owner))
    assert res.json()["balance"] == 50 and again.json() == {"recorded": False, "balance": 50}
    # Points belong to one restaurant.
    await db.cafes.update_one({"_id": ObjectId(world["cafe_b"])}, {"$set": {"loyalty.enabled": True}})
    other = (await client.get("/v1/loyalty/guests/9876500040", headers=bearer(world["owner_b"]))).json()
    assert other["balance"] == 0
