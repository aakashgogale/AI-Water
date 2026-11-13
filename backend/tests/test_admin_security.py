import pytest
import pytest_asyncio
from app import ratelimit
from app.config import settings
from app.modules.admin_security import totp
from app.modules.admin_security.devices import describe_device
from app.modules.admin_security.permissions import has_permission
from tests.conftest import bearer, make_user, order_doc

DEFAULT_PASSWORD = settings.ADMIN_SEED_PASSWORD or "adminpassword123"
NEW_PASSWORD = "Str0ng-Table-Pass9"
CHROME_WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
SAFARI_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"


@pytest_asyncio.fixture
async def require_2fa(world):
    """2FA is off by default for now; these tests cover the flow with the platform setting on."""
    from app.modules.platform import service as platform_service

    await world["db"].platform_settings.update_one({"_id": "global"}, {"$set": {"require_admin_2fa": True}}, upsert=True)
    platform_service.invalidate_settings_cache()


async def _seeded_admin(db):
    return await db.staff_users.find_one({"role": "platform_admin"})


async def _login(client, email, password, ua=CHROME_WINDOWS, ip="203.0.113.7"):
    return await client.post(
        "/v1/auth/login", json={"email": email, "password": password},
        headers={"User-Agent": ua, "X-Forwarded-For": ip},
    )


async def _full_first_sign_in(client, db):
    """Default admin: change password, set up 2FA. Returns (access token, secret, recovery codes)."""
    admin = await _seeded_admin(db)
    first = (await _login(client, admin["email"], DEFAULT_PASSWORD)).json()
    assert first["access_token"] == "" and first["next_step"] == "change_password"
    changed = (await client.post("/v1/auth/admin/password", json={"challenge_token": first["challenge_token"], "new_password": NEW_PASSWORD})).json()
    assert changed["next_step"] == "setup_2fa"
    setup = (await client.post("/v1/auth/admin/2fa/setup", json={"challenge_token": changed["challenge_token"]})).json()
    assert setup["otpauth_uri"].startswith("otpauth://totp/")
    done = await client.post("/v1/auth/admin/2fa/activate", json={"challenge_token": changed["challenge_token"], "code": totp.code_for(setup["secret"])})
    assert done.status_code == 200, done.text
    body = done.json()
    return body["access_token"], setup["secret"], body["recovery_codes"]


def test_totp_matches_the_rfc_6238_reference_values():
    secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"  # "12345678901234567890" in base32, the RFC test key
    assert totp.code_for(secret, now=59) == "287082"
    assert totp.code_for(secret, now=1111111109) == "081804"
    step = totp.verify_code(secret, "081804", now=1111111109)
    assert step is not None and totp.verify_code(secret, "081804", last_used_step=step, now=1111111109) is None


def test_devices_and_role_permissions():
    assert describe_device(CHROME_WINDOWS)["label"] == "Chrome 131 on Windows"
    assert describe_device(SAFARI_IPHONE) == {"browser": "Safari 17", "os": "iOS", "type": "mobile", "label": "Safari 17 on iOS"}
    assert has_permission("finance", "payments.manage") and not has_permission("finance", "restaurants.manage")
    assert has_permission("support", "restaurants.manage") and not has_permission("support", "settings.manage")
    assert has_permission(None, "admins.manage")  # admins from before roles keep full access


@pytest.mark.asyncio
async def test_the_default_admin_must_change_password_and_set_up_2fa(client, world, require_2fa):
    db = world["db"]
    admin = await _seeded_admin(db)
    assert admin["must_change_password"] is True

    first = (await _login(client, admin["email"], DEFAULT_PASSWORD)).json()
    weak = await client.post("/v1/auth/admin/password", json={"challenge_token": first["challenge_token"], "new_password": "adminpassword123"})
    assert weak.status_code == 400
    # The challenge only works for its own step.
    early = await client.post("/v1/auth/admin/2fa/setup", json={"challenge_token": first["challenge_token"]})
    assert early.status_code == 409

    token, secret, codes = await _full_first_sign_in(client, db)
    assert len(codes) == 10
    me = (await client.get("/v1/admin/me", headers={"Authorization": f"Bearer {token}"})).json()
    assert me["admin_role"] == "super_admin" and me["mfa_enabled"] and not me["must_change_password"]
    assert "admins.manage" in me["permissions"]

    # The old default password no longer works; the new one asks for the authenticator code.
    ratelimit.reset_rate_limits()
    assert (await _login(client, admin["email"], DEFAULT_PASSWORD)).status_code == 401
    client.headers.update({"User-Agent": SAFARI_IPHONE, "X-Forwarded-For": "198.51.100.4"})  # now from a phone
    again = (await _login(client, admin["email"], NEW_PASSWORD, ua=SAFARI_IPHONE, ip="198.51.100.4")).json()
    assert again["next_step"] == "verify_2fa"
    wrong = await client.post("/v1/auth/admin/2fa/verify", json={"challenge_token": again["challenge_token"], "code": "000000"})
    assert wrong.status_code == 401
    # The code used to switch 2FA on cannot be replayed.
    # (the exact code that was used: recomputing it could land in the next 30-second window, a new valid code)
    used_step = (await _seeded_admin(world["db"]))["mfa_last_step"]
    replay = await client.post("/v1/auth/admin/2fa/verify", json={"challenge_token": again["challenge_token"], "code": totp._code_at(secret, used_step)})
    assert replay.status_code == 401
    by_recovery = await client.post("/v1/auth/admin/2fa/verify", json={"challenge_token": again["challenge_token"], "recovery_code": codes[0].upper()})
    assert by_recovery.status_code == 200 and by_recovery.json()["access_token"]
    reused = await client.post("/v1/auth/admin/2fa/verify", json={"challenge_token": again["challenge_token"], "recovery_code": codes[0]})
    assert reused.status_code == 401  # each recovery code works once

    history = (await client.get("/v1/admin/me/logins", headers={"Authorization": f"Bearer {token}"})).json()["events"]
    outcomes = [e["outcome"] for e in history]
    assert outcomes[:3] == ["wrong_2fa", "success", "wrong_2fa"]
    phone = next(e for e in history if e["outcome"] == "success" and e["ip"] == "198.51.100.4")
    assert phone["device"]["label"] == "Safari 17 on iOS" and phone["new_device"] is True
    assert "wrong_password" in outcomes and "password_changed" in outcomes and "2fa_enabled" in outcomes


@pytest.mark.asyncio
async def test_repeated_wrong_passwords_lock_the_admin_account(client, world):
    admin = await _seeded_admin(world["db"])
    for _ in range(5):
        assert (await _login(client, admin["email"], "wrong-password-1")).status_code == 401
    ratelimit.reset_rate_limits()
    locked = await _login(client, admin["email"], DEFAULT_PASSWORD)
    assert locked.status_code == 429 and "Try again in" in locked.json()["detail"]


@pytest.mark.asyncio
async def test_admin_roles_limit_what_each_admin_can_do(client, world):
    db, h = world["db"], bearer(world["admin"])
    created = {}
    for role in ("support", "finance"):
        res = await client.post("/v1/admin/admins", json={"name": f"{role.title()} Person", "email": f"{role}@hellotable.app", "admin_role": role}, headers=h)
        assert res.status_code == 201, res.text
        created[role] = res.json()
        assert created[role]["temporary_password"] and created[role]["must_change_password"]
    assert (await client.post("/v1/admin/admins", json={"name": "Dup", "email": "support@hellotable.app", "admin_role": "support"}, headers=h)).status_code == 400

    support = await make_user(db, "s2@hellotable.app", "platform_admin", "platform_admin")
    finance = await make_user(db, "f2@hellotable.app", "platform_admin", "platform_admin")
    await db.staff_users.update_one({"email": "s2@hellotable.app"}, {"$set": {"admin_role": "support"}})
    await db.staff_users.update_one({"email": "f2@hellotable.app"}, {"$set": {"admin_role": "finance"}})
    hs, hf = bearer(support), bearer(finance)

    pending = world["pending"]
    assert (await client.post(f"/v1/admin/cafes/{pending}/approve", headers=hf)).status_code == 403
    assert (await client.post(f"/v1/admin/cafes/{pending}/approve", headers=hs)).status_code == 200
    assert (await client.get("/v1/admin/cafes", headers=hf)).status_code == 200  # finance may look
    assert (await client.put("/v1/admin/settings", json={"gst_percentage": 12}, headers=hs)).status_code == 403
    assert (await client.get("/v1/admin/settings", headers=hf)).status_code == 200
    assert (await client.get("/v1/admin/audit-logs", headers=hs)).status_code == 403
    assert (await client.get("/v1/admin/admins", headers=hs)).status_code == 403
    assert (await client.get("/v1/admin/ai-logs", headers=hf)).status_code == 403

    order = order_doc(world["cafe_a"], payment_method="manual_upi", payment_status="submitted")
    await db.orders.insert_one(order)
    assert (await client.post(f"/v1/admin/orders/{order['_id']}/mark-paid", json={}, headers=hs)).status_code == 403
    paid = await client.post(f"/v1/admin/orders/{order['_id']}/mark-paid", json={}, headers=hf)
    assert paid.status_code != 403, paid.text

    # Restaurant panels: support can act on a restaurant's data, finance can only read it.
    assert (await client.get(f"/v1/admin/staff-calls", headers=hf)).status_code == 200
    # A role change applies at once and ends the old login.
    target = await db.staff_users.find_one({"email": "f2@hellotable.app"})
    res = await client.patch(f"/v1/admin/admins/{target['_id']}", json={"admin_role": "support"}, headers=h)
    assert res.status_code == 200 and res.json()["admin_role"] == "support"
    assert (await client.get("/v1/admin/cafes", headers=hf)).status_code == 401


@pytest.mark.asyncio
async def test_the_last_super_admin_cannot_be_removed_and_admins_are_not_made_elsewhere(client, world):
    db, h = world["db"], bearer(world["admin"])
    me = world["admin"]["id"]
    assert (await client.patch(f"/v1/admin/admins/{me}", json={"admin_role": "finance"}, headers=h)).status_code == 400
    other = (await client.post("/v1/admin/admins", json={"name": "Second Boss", "email": "boss2@hellotable.app", "admin_role": "super_admin"}, headers=h)).json()
    # With a second super admin, the first one can be narrowed by the second (not by themselves).
    assert (await client.patch(f"/v1/admin/admins/{other['id']}", json={"is_active": False}, headers=h)).status_code == 200
    second = await make_user(db, "boss3@hellotable.app", "platform_admin", "platform_admin")
    await db.staff_users.update_one({"email": "boss3@hellotable.app"}, {"$set": {"admin_role": "finance"}})
    assert (await client.patch(f"/v1/admin/admins/{me}", json={"is_active": False}, headers=bearer(second))).status_code == 403

    for path, body in (
        ("/v1/auth/staff", {"email": "sneaky@x.com", "password": "abcdef12", "name": "X", "role": "platform_admin"}),
    ):
        assert (await client.post(path, json=body, headers=h)).status_code == 403

    reset = await client.post(f"/v1/admin/admins/{other['id']}/reset-password", headers=h)
    assert reset.status_code == 200 and reset.json()["temporary_password"] and reset.json()["must_change_password"]


@pytest.mark.asyncio
async def test_password_change_and_sign_out_end_other_logins(client, world, require_2fa):
    db = world["db"]
    token, secret, _ = await _full_first_sign_in(client, db)
    old = {"Authorization": f"Bearer {token}"}
    res = await client.post("/v1/admin/me/sign-out-others", headers=old)
    assert res.status_code == 200
    fresh = {"Authorization": f"Bearer {res.json()['access_token']}"}
    assert (await client.get("/v1/admin/me", headers=old)).status_code == 401
    assert (await client.get("/v1/admin/me", headers=fresh)).status_code == 200

    wrong = await client.post("/v1/admin/me/password", json={"current_password": "nope", "new_password": "An0ther-Strong-1"}, headers=fresh)
    assert wrong.status_code == 400
    ok = await client.post("/v1/admin/me/password", json={"current_password": NEW_PASSWORD, "new_password": "An0ther-Strong-1"}, headers=fresh)
    assert ok.status_code == 200
    assert (await client.get("/v1/admin/me", headers=fresh)).status_code == 401
    assert (await client.get("/v1/admin/me", headers={"Authorization": f"Bearer {ok.json()['access_token']}"})).status_code == 200

    # 2FA cannot be switched off while the platform requires it.
    blocked = await client.post("/v1/admin/me/2fa/disable", json={"password": "An0ther-Strong-1", "code": totp.code_for(secret)},
                                headers={"Authorization": f"Bearer {ok.json()['access_token']}"})
    assert blocked.status_code == 400


@pytest.mark.asyncio
async def test_older_admins_are_brought_up_to_date_at_startup(world):
    from app.database import seed_initial_data
    from app.modules.auth_tenancy.security import hash_password

    db = world["db"]
    await db.staff_users.insert_one({
        "email": "legacy@hellotable.app", "name": "Legacy", "role": "platform_admin", "cafe_id": "platform_admin",
        "hashed_password": hash_password("adminpassword123"), "is_active": True,
    })
    await seed_initial_data(db)
    legacy = await db.staff_users.find_one({"email": "legacy@hellotable.app"})
    assert legacy["admin_role"] == "super_admin" and legacy["token_version"] == 1 and legacy["must_change_password"] is True


@pytest.mark.asyncio
async def test_a_live_server_refuses_a_known_default_password(client, world, monkeypatch):
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    admin = await _seeded_admin(world["db"])
    res = await _login(client, admin["email"], "adminpassword123")
    assert res.status_code == 403 and "python -m app.reset_admin" in res.json()["detail"]
    assert await world["db"].admin_login_events.count_documents({"outcome": "default_password_blocked"}) == 1


@pytest.mark.asyncio
async def test_two_setup_requests_at_once_show_the_secret_that_is_stored(client, world, require_2fa):
    """React StrictMode (and double clicks) send the setup request twice at once; both must agree."""
    import asyncio

    db = world["db"]
    admin = await _seeded_admin(db)
    first = (await _login(client, admin["email"], DEFAULT_PASSWORD)).json()
    changed = (await client.post("/v1/auth/admin/password", json={"challenge_token": first["challenge_token"], "new_password": NEW_PASSWORD})).json()
    for _ in range(5):
        ratelimit.reset_rate_limits()
        a, b = await asyncio.gather(
            client.post("/v1/auth/admin/2fa/setup", json={"challenge_token": changed["challenge_token"]}),
            client.post("/v1/auth/admin/2fa/setup", json={"challenge_token": changed["challenge_token"]}),
        )
        assert a.json()["secret"] == b.json()["secret"]
    done = await client.post("/v1/auth/admin/2fa/activate", json={"challenge_token": changed["challenge_token"], "code": totp.code_for(b.json()["secret"])})
    assert done.status_code == 200, done.text


@pytest.mark.asyncio
async def test_setup_racing_on_a_stale_read_still_returns_the_stored_secret(world):
    """Real MongoDB lets two setup requests both read the admin before either writes (the reported bug)."""
    from app.modules.admin_security.router import _setup_payload

    db = world["db"]
    stale_a = await _seeded_admin(db)
    stale_b = await _seeded_admin(db)  # read before either request stored a secret
    shown_a = (await _setup_payload(db, stale_a))["secret"]
    shown_b = (await _setup_payload(db, stale_b))["secret"]
    stored = totp.decrypt_secret((await _seeded_admin(db))["mfa_pending_secret"])
    assert shown_a == shown_b == stored


@pytest.mark.asyncio
async def test_an_unlock_lifts_the_too_many_attempts_block(client, world):
    from datetime import datetime, timezone

    db = world["db"]
    admin = await _seeded_admin(db)
    for _ in range(5):
        await _login(client, admin["email"], "wrong-password-1")
    ratelimit.reset_rate_limits()
    assert (await _login(client, admin["email"], DEFAULT_PASSWORD)).status_code == 429
    await db.admin_login_events.insert_one({"admin_id": str(admin["_id"]), "outcome": "unlocked", "created_at": datetime.now(timezone.utc)})
    assert (await _login(client, admin["email"], DEFAULT_PASSWORD)).status_code == 200


@pytest.mark.asyncio
async def test_with_2fa_off_a_new_password_is_enough(client, world):
    from app.modules.platform import service as platform_service

    db = world["db"]
    await db.platform_settings.update_one({"_id": "global"}, {"$set": {"require_admin_2fa": False}})
    platform_service.invalidate_settings_cache()
    admin = await _seeded_admin(db)
    first = (await _login(client, admin["email"], DEFAULT_PASSWORD)).json()
    assert first["next_step"] == "change_password"
    done = (await client.post("/v1/auth/admin/password", json={"challenge_token": first["challenge_token"], "new_password": NEW_PASSWORD})).json()
    assert done["access_token"] and not done.get("next_step")
    again = (await _login(client, admin["email"], NEW_PASSWORD)).json()
    assert again["access_token"] and not again.get("next_step")
