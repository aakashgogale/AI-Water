import asyncio
import base64
import json
import os

import http_ece
import pytest
import pywebpush
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

from app.config import settings
from app.modules.push import service as push_service
from app.modules.realtime import event_bus
from tests.conftest import bearer

FCM = "https://fcm.googleapis.com/fcm/send/"


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def unb64url(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


class Phone:
    """What a browser does when it subscribes: its own P-256 key pair and auth secret."""

    def __init__(self, name):
        self.private = ec.generate_private_key(ec.SECP256R1())
        raw = self.private.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
        self.auth = os.urandom(16)
        self.endpoint = FCM + name + "-" + b64url(os.urandom(8))
        self.subscription = {"endpoint": self.endpoint, "keys": {"p256dh": b64url(raw), "auth": b64url(self.auth)}}

    def decrypt(self, body: bytes) -> dict:
        return json.loads(http_ece.decrypt(body, private_key=self.private, auth_secret=self.auth, version="aes128gcm"))


class FakeResponse:
    def __init__(self, status):
        self.status_code = status
        self.reason = "Gone" if status == 410 else "OK"
        self.text = ""
        self.headers = {}


@pytest.fixture
def push_service_wire(monkeypatch):
    """Captures what would go to Google/Apple; each endpoint can be told to answer with a status."""
    sent, answers = [], {}

    def fake_post(url, data=None, headers=None, timeout=None, **_):
        sent.append({"url": url, "body": data, "headers": {k.lower(): v for k, v in dict(headers or {}).items()}})
        return FakeResponse(answers.get(url, 201))

    monkeypatch.setattr(pywebpush.requests, "post", fake_post)
    push_service.reset_key_cache()
    yield sent, answers
    push_service.reset_key_cache()


async def drain(db=None):
    while event_bus._PENDING_TASKS:
        await asyncio.gather(*list(event_bus._PENDING_TASKS), return_exceptions=True)
    # Alerts are queued as jobs: run them, as the job workers would.
    if db is not None:
        from app.core import jobs

        await jobs.drain(db)


async def _item(db, cafe_id):
    return str((await db.menu_items.find_one({"cafe_id": cafe_id, "name": "Classic Cold Coffee"}))["_id"])


def order(item, cafe="cafe-alpha"):
    return {"cafe_slug": cafe, "table_number": "2", "guest_name": "Ravi", "items": [{"id": item}], "payment_method": "counter"}


@pytest.mark.asyncio
async def test_new_order_reaches_the_phone_encrypted_and_signed(client, world, push_service_wire):
    sent, _ = push_service_wire
    db = world["db"]
    phone = Phone("staff")
    config = (await client.get("/v1/push/config", headers=bearer(world["staff_a"]))).json()
    assert config["public_key"] and {k["key"] for k in config["kinds"]} >= {"orders", "calls", "payments"}

    res = await client.post("/v1/push/subscribe", json={**phone.subscription, "device_label": "Counter phone"}, headers=bearer(world["staff_a"]))
    assert res.status_code == 200, res.text
    assert res.json()["kinds"] == ["orders", "payments", "calls", "complaints"] and res.json()["mine"] is True

    placed = (await client.post("/v1/public/orders", json=order(await _item(db, world["cafe_a"])))).json()
    await drain(db)
    assert len(sent) == 1
    msg = sent[0]
    assert msg["url"] == phone.endpoint
    assert msg["headers"]["content-encoding"] == "aes128gcm" and int(msg["headers"]["ttl"]) > 0 and msg["headers"]["urgency"] == "high"

    # The phone (and only the phone) can read it.
    note = phone.decrypt(msg["body"])
    assert note["title"] == "New order · Table 2" and note["url"] == "/restaurant/orders"
    assert note["tag"] == f"order-{placed['id']}" and note["body"].startswith("₹")

    # The VAPID header is signed by the key the panel was given.
    auth = msg["headers"]["authorization"]
    assert auth.startswith("vapid t=")
    token = auth.split("t=")[1].split(",")[0]
    key = auth.split("k=")[1]
    assert key == config["public_key"]
    header, claims, sig = token.split(".")
    payload = json.loads(unb64url(claims))
    assert payload["aud"] == "https://fcm.googleapis.com" and payload["sub"] == settings.VAPID_SUBJECT
    public = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), unb64url(key))
    raw = unb64url(sig)
    der = encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big"))
    public.verify(der, f"{header}.{claims}".encode(), ec.ECDSA(hashes.SHA256()))  # raises if forged

    # The same key pair is reused after a restart (it lives in the database).
    push_service.reset_key_cache()
    again = (await client.get("/v1/push/config", headers=bearer(world["owner_a"]))).json()
    assert again["public_key"] == config["public_key"]

    test = await client.post("/v1/push/test", json={"endpoint": phone.endpoint}, headers=bearer(world["staff_a"]))
    assert test.json() == {"sent": 1, "failed": 0, "removed": 0}
    assert phone.decrypt(sent[-1]["body"])["title"] == "Alerts are working"


@pytest.mark.asyncio
async def test_alert_kinds_restaurants_and_dead_phones(client, world, push_service_wire):
    sent, answers = push_service_wire
    db = world["db"]
    item = await _item(db, world["cafe_a"])
    calls_only, everything, other_cafe = Phone("calls"), Phone("all"), Phone("cafe-b")
    await client.post("/v1/push/subscribe", json={**calls_only.subscription, "kinds": ["calls", "bogus"]}, headers=bearer(world["staff_a"]))
    await client.post("/v1/push/subscribe", json={**everything.subscription, "kinds": list(push_service.KINDS)}, headers=bearer(world["owner_a"]))
    await client.post("/v1/push/subscribe", json=other_cafe.subscription, headers=bearer(world["owner_b"]))
    assert (await db.push_subscriptions.find_one({"endpoint": calls_only.endpoint}))["kinds"] == ["calls"]

    await client.post("/v1/public/orders", json=order(item))
    await drain(db)
    assert [m["url"] for m in sent] == [everything.endpoint]     # calls-only phone and cafe B stay quiet

    # A counter (POS) order was typed by staff: nobody's phone buzzes for it.
    sent.clear()
    await client.post("/v1/pos/orders", json={"order_type": "takeaway", "items": [{"id": item}]}, headers=bearer(world["staff_a"]))
    await drain(db)
    assert sent == []

    # A table call reaches both cafe A phones that want calls.
    await event_bus.EventBus(db).publish(world["cafe_a"], "staff.called", {"id": "c1", "table_number": "3", "reason": "water"})
    await drain(db)
    assert sorted(m["url"] for m in sent) == sorted([calls_only.endpoint, everything.endpoint])
    assert calls_only.decrypt(next(m for m in sent if m["url"] == calls_only.endpoint)["body"])["title"] == "Table 3 wants water"

    # A phone that uninstalled the panel answers 410: it is forgotten.
    sent.clear()
    answers[everything.endpoint] = 410
    await client.post("/v1/public/orders", json=order(item))
    await drain(db)
    assert await db.push_subscriptions.find_one({"endpoint": everything.endpoint}) is None

    # Only real push services; and staff only see their own phones.
    bad = await client.post("/v1/push/subscribe", json={**Phone("x").subscription, "endpoint": "https://127.0.0.1/steal"}, headers=bearer(world["staff_a"]))
    assert bad.status_code == 400
    bad = await client.post("/v1/push/subscribe", json={**Phone("x").subscription, "endpoint": "http://fcm.googleapis.com/fcm/send/x" + "y" * 20}, headers=bearer(world["staff_a"]))
    assert bad.status_code == 400
    mine = (await client.get("/v1/push/devices", headers=bearer(world["staff_a"]))).json()
    assert [d["endpoint"] for d in mine] == [calls_only.endpoint]
    off = await client.post("/v1/push/unsubscribe", json={"endpoint": calls_only.endpoint}, headers=bearer(world["staff_a"]))
    assert off.json() == {"removed": 1}
    assert (await client.post("/v1/push/test", json={}, headers=bearer(world["staff_a"]))).status_code == 404
