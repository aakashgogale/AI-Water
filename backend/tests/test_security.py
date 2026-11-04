import pytest
from app.config import settings
from app.modules.auth_tenancy.security import create_customer_session_token, create_qr_token
from tests.conftest import PASSWORD, bearer, order_doc


@pytest.mark.asyncio
async def test_hardcoded_admin_and_demo_tokens_are_rejected(client):
    for token in ("cafe_ai_platform_token_secure_99", "admin_anything", "demo.eyJyb2xlIjoib3duZXIifQ.sig"):
        res = await client.get("/v1/admin/overview", headers={"Authorization": f"Bearer {token}"})
        assert res.status_code == 401, token


@pytest.mark.asyncio
async def test_non_access_tokens_cannot_be_used_as_login(client, world):
    qr = create_qr_token(world["cafe_a"], "t1", "1")
    sess = create_customer_session_token("s1", world["cafe_a"], "t1", "1")
    for token in (qr, sess):
        res = await client.get("/v1/cafes/me", headers={"Authorization": f"Bearer {token}"})
        assert res.status_code == 401


@pytest.mark.asyncio
async def test_unauthenticated_and_wrong_role_access(client, world):
    assert (await client.get("/v1/admin/orders")).status_code == 401
    # staff cannot read reports or manage staff; owners cannot use platform-only endpoints
    assert (await client.get("/v1/admin/reports/summary", headers=bearer(world["staff_a"]))).status_code == 403
    assert (await client.get("/v1/admin/staff", headers=bearer(world["staff_a"]))).status_code == 403
    assert (await client.get("/v1/admin/cafes", headers=bearer(world["owner_a"]))).status_code == 403
    assert (await client.get("/v1/admin/settings", headers=bearer(world["owner_a"]))).status_code == 403
    assert (await client.get("/v1/admin/cafes", headers=bearer(world["admin"]))).status_code == 200


@pytest.mark.asyncio
async def test_owner_cannot_read_or_modify_another_cafes_order(client, world):
    db = world["db"]
    foreign = order_doc(world["cafe_b"], order_status="awaiting_payment")
    await db.orders.insert_one(foreign)
    oid_ = str(foreign["_id"])
    h = bearer(world["owner_a"])

    assert (await client.get(f"/v1/admin/orders/{oid_}", headers=h)).status_code == 404
    assert (await client.post(f"/v1/admin/orders/{oid_}/mark-paid", json={"method": "cash"}, headers=h)).status_code == 404
    assert (await client.post(f"/v1/admin/orders/{oid_}/status", json={"status": "preparing"}, headers=h)).status_code == 404
    assert (await client.get(f"/v1/admin/bills/{oid_}/print", headers=h)).status_code == 404
    stored = await db.orders.find_one({"_id": foreign["_id"]})
    assert stored["payment_status"] == "unpaid"

    # and the list never leaks it, even when asking for the other cafe explicitly
    res = await client.get("/v1/admin/orders", params={"cafe_id": world["cafe_b"]}, headers=h)
    assert res.json()["total"] == 0


@pytest.mark.asyncio
async def test_deactivated_staff_and_suspended_cafe_lose_access(client, world):
    h_staff, h_owner = bearer(world["staff_a"]), bearer(world["owner_a"])
    assert (await client.get("/v1/cafes/me", headers=h_staff)).status_code == 200

    res = await client.patch(f"/v1/admin/staff/{world['staff_a']['id']}", json={"is_active": False}, headers=h_owner)
    assert res.status_code == 200
    assert (await client.get("/v1/cafes/me", headers=h_staff)).status_code == 401

    assert (await client.get("/v1/cafes/me", headers=h_owner)).status_code == 200
    res = await client.post(f"/v1/admin/cafes/{world['cafe_a']}/suspend", headers=bearer(world["admin"]))
    assert res.status_code == 200 and res.json()["status"] == "suspended"
    assert (await client.get("/v1/cafes/me", headers=h_owner)).status_code == 401
    login = await client.post("/v1/auth/login", json={"email": "owner@alpha.com", "password": PASSWORD})
    assert login.status_code == 403


@pytest.mark.asyncio
async def test_owner_cannot_mint_owners_or_admins(client, world):
    for role in ("owner", "platform_admin"):
        res = await client.post(
            "/v1/auth/staff",
            json={"email": f"x-{role}@alpha.com", "password": "abcdef12", "name": "X", "role": role},
            headers=bearer(world["owner_a"]),
        )
        assert res.status_code == 403
    other_cafe = await client.post(
        "/v1/auth/staff",
        json={"email": "new@alpha.com", "password": "abcdef12", "name": "New", "role": "staff", "cafe_id": world["cafe_b"]},
        headers=bearer(world["owner_a"]),
    )
    assert other_cafe.status_code == 403  # cannot target another cafe
    ok = await client.post(
        "/v1/auth/staff",
        json={"email": "new@alpha.com", "password": "abcdef12", "name": "New", "role": "staff"},
        headers=bearer(world["owner_a"]),
    )
    assert ok.status_code == 200 and ok.json()["cafe_id"] == world["cafe_a"]


@pytest.mark.asyncio
async def test_login_is_rate_limited_and_does_not_enumerate_users(client, monkeypatch):
    monkeypatch.setattr(settings, "RATE_LIMIT_LOGIN_PER_MINUTE", 3)
    bad_user = await client.post("/v1/auth/login", json={"email": "nobody@x.com", "password": "whatever1"})
    bad_pass = await client.post("/v1/auth/login", json={"email": "owner@alpha.com", "password": "wrong-password"})
    assert bad_user.status_code == bad_pass.status_code == 401
    assert bad_user.json() == bad_pass.json()
    await client.post("/v1/auth/login", json={"email": "nobody@x.com", "password": "whatever1"})
    blocked = await client.post("/v1/auth/login", json={"email": "nobody@x.com", "password": "whatever1"})
    assert blocked.status_code == 429
    assert int(blocked.headers["Retry-After"]) >= 1


@pytest.mark.asyncio
async def test_regenerated_qr_invalidates_the_old_sticker(client, world):
    db = world["db"]
    table = await db.tables.find_one({"cafe_id": world["cafe_a"], "number": "1"})
    old_token = table["qr_token"]
    assert (await client.post("/v1/sessions", json={"qr_token": old_token})).status_code == 200

    res = await client.post(f"/v1/admin/tables/{table['_id']}/regenerate-qr", headers=bearer(world["owner_a"]))
    assert res.status_code == 200
    new_token = res.json()["qr_token"]
    assert new_token != old_token
    assert (await client.post("/v1/sessions", json={"qr_token": old_token})).status_code == 400
    assert (await client.post("/v1/sessions", json={"qr_token": new_token})).status_code == 200


@pytest.mark.asyncio
async def test_printable_bill_escapes_user_controlled_text(client, world):
    db = world["db"]
    evil = order_doc(
        world["cafe_a"], order_status="served",
        items=[{"item_id": "x", "name": "<script>alert(1)</script>", "quantity": 1, "unit_price_paise": 5000,
                "line_total_paise": 5000, "selected_add_ons": []}],
        subtotal_paise=5000, total_paise=5000,
    )
    await db.orders.insert_one(evil)
    res = await client.get(f"/v1/admin/bills/{evil['_id']}/print", headers=bearer(world["owner_a"]))
    assert res.status_code == 200
    assert "<script>alert(1)</script>" not in res.text
    assert "&lt;script&gt;" in res.text
