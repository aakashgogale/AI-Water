from datetime import datetime, timedelta, timezone
import pytest
from app.modules.privacy import service
from tests.conftest import bearer, make_user, order_doc

PHONE = "9876543210"
NOW = lambda: datetime.now(timezone.utc)  # noqa: E731


async def _admin(db, email, role):
    u = await make_user(db, email, "platform_admin", "platform_admin")
    await db.staff_users.update_one({"email": email}, {"$set": {"admin_role": role}})
    return u


async def _diner(db, world):
    a, b = world["cafe_a"], world["cafe_b"]
    await db.orders.insert_many([
        order_doc(a, customer_phone=PHONE, customer_name="Asha", order_status="completed", payment_status="paid"),
        order_doc(b, customer_phone=PHONE, customer_name="Asha K", order_status="completed", payment_status="paid"),
        order_doc(a, customer_phone="9000000000", customer_name="Someone else"),
    ])
    await db.customers.insert_many([
        {"cafe_id": a, "phone": PHONE, "name": "Asha", "email": "asha@example.com", "status": "active", "created_at": NOW()},
        {"cafe_id": b, "phone": PHONE, "name": "Asha K", "status": "active", "created_at": NOW()},
    ])
    await db.consents.insert_one({"cafe_id": a, "phone": PHONE, "marketing_consent": True, "timestamp": NOW()})


def test_masking():
    assert service.mask_phone("9876543210") == "98••••••10"
    assert service.mask_email("asha@example.com") == "a•••@example.com"
    assert service.clean_phone("+91 98765-43210") == PHONE


@pytest.mark.asyncio
async def test_admins_see_diners_masked_and_every_look_is_logged(client, world):
    db = world["db"]
    await _diner(db, world)
    admin, owner = bearer(world["admin"]), bearer(world["owner_a"])

    rows = (await client.get("/v1/admin/customers", headers=admin)).json()
    asha = next(r for r in rows if r["name"] == "Asha")
    assert asha["phone"] == "98••••••10" and asha["masked"] and asha["email"] == "a•••@example.com"
    mine = (await client.get("/v1/admin/customers", headers=owner)).json()
    assert next(r for r in mine if r["name"] == "Asha")["phone"] == PHONE  # the restaurant sees its own guests in full
    orders = (await client.get("/v1/admin/orders", headers=admin)).json()["orders"]
    assert all("•" in (o["customer_phone"] or "•") for o in orders)

    finance = await _admin(db, "fin12@hellotable.app", "finance")
    support = await _admin(db, "sup12@hellotable.app", "support")
    assert (await client.post(f"/v1/admin/privacy/customers/{asha['id']}/reveal", json={"reason": "Owner asked to call back"}, headers=bearer(finance))).status_code == 403
    assert (await client.post(f"/v1/admin/privacy/customers/{asha['id']}/reveal", json={"reason": "x"}, headers=bearer(support))).status_code == 422
    shown = (await client.post(f"/v1/admin/privacy/customers/{asha['id']}/reveal", json={"reason": "Diner complaint, ticket T-00004"}, headers=bearer(support))).json()
    assert shown["phone"] == PHONE

    log = (await client.get("/v1/admin/privacy/access-log", headers=admin)).json()["entries"]
    actions = [(e["actor_email"], e["action"]) for e in log]
    assert ("sup12@hellotable.app", "reveal") in actions and (world["admin"]["email"], "list") in actions and ("owner@alpha.com", "list") in actions
    reveal = next(e for e in log if e["action"] == "reveal")
    assert reveal["reason"] == "Diner complaint, ticket T-00004" and reveal["subject"] == "98••••••10"
    owner_view = (await client.get("/v1/privacy/access-log", headers=owner)).json()
    assert any(e["action"] == "reveal" for e in owner_view)  # the restaurant sees the platform looked


@pytest.mark.asyncio
async def test_a_diner_erasure_request_end_to_end(client, world):
    db = world["db"]
    await _diner(db, world)
    h = bearer(world["admin"])
    created = await client.post("/v1/public/privacy-requests", json={"type": "erasure", "phone": "+91 98765 43210", "name": "Asha", "message": "Please delete"})
    assert created.status_code == 201
    req = created.json()
    assert req["number"].startswith("P-") and req["status"] == "received"
    assert (await client.get(f"/v1/public/privacy-requests/{req['number']}", params={"phone": "9111111111"})).status_code == 404
    assert (await client.get(f"/v1/public/privacy-requests/{req['number']}", params={"phone": PHONE})).json()["status"] == "received"

    listed = (await client.get("/v1/admin/privacy/requests", params={"status": "open"}, headers=h)).json()
    rid = listed["requests"][0]["id"]
    detail = (await client.get(f"/v1/admin/privacy/requests/{rid}", headers=h)).json()
    assert {r["name"] for r in detail["data_held"]["restaurants"]} == {"Cafe Alpha", "Cafe Beta"} and detail["data_held"]["guest_records"] == 2

    assert (await client.post(f"/v1/admin/privacy/requests/{rid}/erase", json={}, headers=h)).status_code == 400  # verify first
    await client.patch(f"/v1/admin/privacy/requests/{rid}", json={"verified": True, "verification_method": "Called the number"}, headers=h)
    result = (await client.post(f"/v1/admin/privacy/requests/{rid}/erase", json={}, headers=h)).json()["result"]
    assert result["orders"] == 2 and result["guest_records"] == 2 and result["consent_records"] == 1

    assert await db.orders.count_documents({"customer_phone": PHONE}) == 0
    assert await db.orders.count_documents({"customer_name": service.ERASED_NAME}) == 2
    assert await db.orders.count_documents({"customer_phone": "9000000000"}) == 1  # others untouched
    assert await db.customers.count_documents({"phone": PHONE}) == 0
    assert (await db.consents.find_one({"cafe_id": world["cafe_a"]}))["phone"].startswith("erased:")
    done = (await client.get(f"/v1/admin/privacy/requests/{rid}", headers=h)).json()
    assert done["status"] == "completed" and any("erased" in h_["event"] for h_ in done["history"])
    assert (await client.post(f"/v1/admin/privacy/requests/{rid}/erase", json={}, headers=h)).status_code == 409


@pytest.mark.asyncio
async def test_access_withdrawal_correction_and_restaurant_requests(client, world):
    db = world["db"]
    await _diner(db, world)
    h = bearer(world["admin"])

    withdraw = (await client.post("/v1/public/privacy-requests", json={"type": "withdraw_consent", "phone": PHONE, "name": "Asha"})).json()
    assert withdraw["status"] == "completed"  # applied at once, no verification needed
    latest = await db.consents.find_one({"cafe_id": world["cafe_a"], "phone": PHONE}, sort=[("timestamp", -1)])
    assert latest["marketing_consent"] is False

    owner = bearer(world["owner_a"])
    raised = await client.post("/v1/privacy/requests", json={"type": "access", "phone": PHONE, "name": "Asha", "message": "Asked at the counter"}, headers=owner)
    assert raised.status_code == 201 and raised.json()["cafe_id"] == world["cafe_a"]
    assert (await client.post("/v1/privacy/requests", json={"type": "access", "phone": PHONE}, headers=bearer(world["staff_a"]))).status_code == 403
    rid = raised.json()["id"]
    await client.patch(f"/v1/admin/privacy/requests/{rid}", json={"verified": True}, headers=h)
    data = (await client.post(f"/v1/admin/privacy/requests/{rid}/export", headers=h)).json()
    assert data["phone"] == PHONE and [o["restaurant"] for o in data["orders"]] == ["Cafe Alpha"]  # only this restaurant's data
    assert (await client.get("/v1/privacy/requests", headers=owner)).json()[0]["status"] == "completed"

    fix = (await client.post("/v1/public/privacy-requests", json={"type": "correction", "phone": PHONE, "name": "Asha", "message": "My name is Asha Kulkarni"})).json()
    fid = (await client.get("/v1/admin/privacy/requests", headers=h)).json()["requests"][0]["id"]
    await client.patch(f"/v1/admin/privacy/requests/{fid}", json={"verified": True}, headers=h)
    assert (await client.post(f"/v1/admin/privacy/requests/{fid}/correct", json={"corrected_name": "Asha Kulkarni"}, headers=h)).json()["result"]["guest_records"] == 2
    assert fix["number"]


@pytest.mark.asyncio
async def test_retention_rules_are_settings_and_off_until_switched_on(client, world):
    db = world["db"]
    h = bearer(world["admin"])
    old = NOW() - timedelta(days=200)
    await db.orders.insert_one(order_doc(world["cafe_a"], customer_phone=PHONE, customer_name="Old guest", created_at=old))
    await db.customers.insert_one({"cafe_id": world["cafe_a"], "phone": "9222222222", "name": "Gone", "created_at": old, "updated_at": old})
    await db.ai_conversations.insert_one({"cafe_id": world["cafe_a"], "created_at": NOW() - timedelta(days=40)})

    assert await service.run_retention(db) is None  # off by default: nothing happens
    saved = (await client.put("/v1/admin/privacy/settings", json={"retention_personal_months": 6, "retention_inactive_customer_months": 6, "retention_ai_chat_days": 30}, headers=h)).json()
    assert saved["preview"]["orders_to_anonymize"] == 1 and saved["preview"]["guests_to_delete"] == 1 and saved["preview"]["ai_chats_to_delete"] == 1
    assert (await client.put("/v1/admin/privacy/settings", json={"retention_personal_months": 1}, headers=h)).status_code == 422  # at least 3 months

    result = (await client.post("/v1/admin/privacy/retention/run", headers=h)).json()
    assert result == {"orders_anonymized": 1, "feedback_anonymized": 0, "guests_deleted": 1, "ai_chats_deleted": 1}
    assert (await db.orders.find_one({"created_at": old}))["customer_name"] == service.ERASED_NAME
    info = (await client.get("/v1/public/privacy")).json()
    assert info["sla_days"] == 30 and any(t["key"] == "erasure" for t in info["request_types"])
