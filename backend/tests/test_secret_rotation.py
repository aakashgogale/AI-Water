"""
Rotating SECRET_KEY (e.g. after a leak): logins signed with the old key stop working, printed table QR codes keep
working, and stored secrets stay readable until scripts/rotate_secret_key.py re-encrypts them.
"""
import pytest

from app.config import Settings, settings
from app.modules.admin_security import totp
from app.modules.auth_tenancy import security
from app.modules.money import cafe_gateway
from scripts.rotate_secret_key import rotate

OLD = "old-secret-key-that-leaked-0123456789-abcdefghijkl"
NEW = "new-secret-key-after-rotation-9876543210-zyxwvutsr"


@pytest.fixture
def keys(monkeypatch):
    def use(current, previous=None):
        monkeypatch.setattr(settings, "SECRET_KEY", current)
        monkeypatch.setattr(settings, "SECRET_KEY_PREVIOUS", previous)

    return use


def test_a_login_signed_with_the_old_key_is_refused_after_rotation(keys):
    keys(OLD)
    token = security.create_access_token({"sub": "u1", "role": "owner", "cafe_id": "c1"})
    keys(NEW, previous=OLD)
    with pytest.raises(Exception):
        security.decode_access_token(token)  # a forged/old login never works, even with the old key still set


def test_a_printed_table_qr_keeps_working_after_rotation(keys):
    keys(OLD)
    printed = security.create_qr_token("c1", "t1", "4")
    keys(NEW, previous=OLD)
    assert security.verify_qr_token(printed)["table_number"] == "4"
    keys(NEW)  # without the previous key it would stop working
    with pytest.raises(ValueError):
        security.verify_qr_token(printed)
    keys(NEW, previous=OLD)
    assert security.verify_qr_token(security.create_qr_token("c1", "t2", "5"))["table_id"] == "t2"  # new codes: new key


def test_a_diner_session_from_before_the_rotation_ends(keys):
    keys(OLD)
    session = security.create_customer_session_token(session_id="s1", cafe_id="c1", table_id="t1", table_number="4")
    keys(NEW, previous=OLD)
    with pytest.raises(Exception):
        security.decode_customer_session_token(session)


def test_stored_secrets_stay_readable_with_the_previous_key(keys):
    keys(OLD)
    gateway, two_fa = cafe_gateway.encrypt("rzp_secret"), totp.encrypt_secret("JBSWY3DP")
    keys(NEW, previous=OLD)
    assert cafe_gateway.decrypt(gateway) == "rzp_secret" and totp.decrypt_secret(two_fa) == "JBSWY3DP"
    keys(NEW)
    assert cafe_gateway.decrypt(gateway) is None


@pytest.mark.asyncio
async def test_the_rotation_script_re_encrypts_everything_under_the_new_key(async_db, keys):
    keys(OLD)
    await async_db.cafes.insert_one({"_id": "c1", "payment_gateway": {
        "key_secret_enc": cafe_gateway.encrypt("rzp_secret"), "webhook_secret_enc": cafe_gateway.encrypt("whsec")}})
    await async_db.staff_users.insert_one({"_id": "a1", "mfa_secret": totp.encrypt_secret("JBSWY3DP")})
    keys(NEW, previous=OLD)

    dry = await rotate(async_db, apply=False)
    assert dry["cafes.payment_gateway.key_secret_enc"]["would_re_encrypt"] == 1
    assert cafe_gateway._fernet(OLD).decrypt(
        (await async_db.cafes.find_one({"_id": "c1"}))["payment_gateway"]["key_secret_enc"].encode())  # unchanged

    done = await rotate(async_db, apply=True)
    assert done["cafes.payment_gateway.key_secret_enc"]["re_encrypted"] == 1
    assert done["staff_users.mfa_secret"]["re_encrypted"] == 1
    keys(NEW)  # the old key can now be dropped for stored secrets
    cafe = await async_db.cafes.find_one({"_id": "c1"})
    assert cafe_gateway.decrypt(cafe["payment_gateway"]["key_secret_enc"]) == "rzp_secret"
    assert cafe_gateway.decrypt(cafe["payment_gateway"]["webhook_secret_enc"]) == "whsec"
    assert totp.decrypt_secret((await async_db.staff_users.find_one({"_id": "a1"}))["mfa_secret"]) == "JBSWY3DP"
    keys(NEW, previous=OLD)
    again = await rotate(async_db, apply=True)  # safe to run twice
    assert again["cafes.payment_gateway.key_secret_enc"] == {"already_new": 1, "re_encrypted": 0, "would_re_encrypt": 0, "unreadable": 0}


def test_production_refuses_the_same_key_twice():
    with pytest.raises(Exception):
        Settings(ENVIRONMENT="production", SECRET_KEY=NEW, SECRET_KEY_PREVIOUS=NEW, CORS_ORIGINS="https://app.example.com")
