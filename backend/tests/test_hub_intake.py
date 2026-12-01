"""
Aggregator Hub PR 1: webhook intake and the queue. 200 orders across 3 channels, every webhook sent 2-3 times and
shuffled, give exactly 200 orders and 200 kitchen events; a failing channel retries and dead-letters while the others
flow; signatures, unknown / disabled channels, cancellations, plan limits and permissions.
"""
import json
import random

import pytest

from app.core import jobs
from app.core.breaker import reset_all
from app.database import INDEX_SPECS, _ensure_index
from app.modules.hub import registry, service
from app.modules.hub.adapters import AdapterError, MockAdapter, SignatureError
from app.modules.platform.entitlements import invalidate_entitlements
from tests.conftest import bearer
from tests.test_staff_permissions import add_staff

CHANNELS = ("swiggy", "zomato", "ondc")


def test_mock_adapter_parses_and_checks():
    a = MockAdapter("swiggy")
    payload = {"event": "order.placed", "order_id": "S1", "items": [{"id": "x", "name": "Tea", "quantity": 2, "price": 20,
                                                                      "addons": [{"name": "Ginger", "price": 5}]}],
               "charges": {"tax": 2.5}, "payment": "cod", "delivery": {"by": "restaurant", "rider_otp": "1234", "address": "MG Road"}}
    co = a.parse_order(payload)
    assert co.subtotal_paise == 5_000 and co.total_paise == 5_250 and not co.prepaid and co.delivery_by == "restaurant"
    assert a.parse_order({"event": "order.cancelled", "order_id": "S1", "reason": "rain"}).kind == "cancel"
    for bad in ({"event": "order.placed", "order_id": "S2", "items": []}, {"event": "nope", "order_id": "S3"},
                {"event": "order.placed", "items": [{"quantity": 1, "price": 1}]}, {"event": "order.placed", "order_id": "S4", "items": [{"quantity": 0, "price": 1}]}):
        with pytest.raises(AdapterError):
            a.parse_order(bad)
    body = json.dumps(payload).encode()
    a.verify("s3cret", {"x-hub-signature": MockAdapter.sign("s3cret", body)}, body)
    with pytest.raises(SignatureError):
        a.verify("s3cret", {"x-hub-signature": MockAdapter.sign("other", body)}, body)


@pytest.fixture(autouse=True)
def fresh():
    jobs.reset_for_tests()
    service.register_jobs()
    reset_all()
    registry.reset()
    yield
    registry.reset()
    reset_all()


async def _setup(client, world, channels=CHANNELS):
    db = world["db"]
    for spec in INDEX_SPECS:
        if spec[0] in ("hub_channels", "hub_inbound", "jobs", "dead_jobs", "events"):
            await _ensure_index(db, spec)
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.aggregator_hub": True, "entitlements.max_channels": 0}})
    invalidate_entitlements()
    out = {}
    for ch in channels:
        res = await client.put(f"/v1/hub/channels/{ch}", json={"enabled": True}, headers=bearer(world["owner_a"]))
        assert res.status_code == 200, res.text
        out[ch] = res.json()
    return out


def _send(client, info, payload):
    body = json.dumps(payload).encode()
    path = info["webhook_url"].split("/v1/", 1)[1]
    return client.post(f"/v1/{path}", content=body, headers={"x-hub-signature": MockAdapter.sign(info["webhook_secret"], body),
                                                              "content-type": "application/json"})


async def _drain(db):
    while await jobs.drain(db, limit=1000):
        pass


@pytest.mark.asyncio
async def test_200_orders_with_duplicate_webhooks_arrive_exactly_once(client, world):
    db, cafe = world["db"], world["cafe_a"]
    info = await _setup(client, world)
    menu = await db.menu_items.find({"cafe_id": cafe}).to_list(3)
    sends = []
    for n in range(200):
        ch = CHANNELS[n % 3]
        payload = service.mock_payload(menu, f"{ch.upper()}-{n:04d}", cod=n % 7 == 0)
        sends += [(ch, payload)] * random.choice((2, 3))
    random.Random(7).shuffle(sends)
    dup = 0
    for ch, payload in sends:
        res = await _send(client, info[ch], payload)
        assert res.status_code == 200, res.text
        dup += res.json()["duplicate"]
    assert dup == len(sends) - 200
    await _drain(db)
    orders = await db.orders.find({"cafe_id": cafe, "channel.key": {"$in": list(CHANNELS)}}).to_list(1000)
    assert len(orders) == 200 and len({(o["channel"]["key"], o["channel"]["external_id"]) for o in orders}) == 200
    ids = {str(o["_id"]) for o in orders}
    created = [e for e in await db.events.find({"cafe_id": cafe, "event_type": "order.created"}).to_list(5000) if e["data"]["order_id"] in ids]
    assert len(created) == 200  # one kitchen event (one KOT) per order
    assert all(not o.get("outbox") for o in orders)  # every outbox entry dispatched
    o = next(o for o in orders if o["channel"]["external_id"] == "SWIGGY-0000")
    assert o["order_status"] == "new" and o["payment_status"] == "unpaid" and o["token_no"] and o["order_type"] == "takeaway"
    assert await db.hub_inbound.count_documents({"cafe_id": cafe, "status": "done"}) == 200
    # Running a finished job again changes nothing.
    await service._ingest(db, {"payload": {"inbound_id": str((await db.hub_inbound.find_one({"cafe_id": cafe}))["_id"])}})
    assert await db.orders.count_documents({"cafe_id": cafe, "channel.key": {"$in": list(CHANNELS)}}) == 200


@pytest.mark.asyncio
async def test_a_failing_channel_never_blocks_the_others(client, world, monkeypatch):
    db, cafe = world["db"], world["cafe_a"]
    info = await _setup(client, world)
    menu = await db.menu_items.find({"cafe_id": cafe}).to_list(3)
    real = service.create_order

    async def flaky(db_, cafe_, channel, co, cfg):
        if channel == "zomato":
            raise ConnectionError("zomato order store down")
        return await real(db_, cafe_, channel, co, cfg)

    monkeypatch.setattr(service, "create_order", flaky)
    for n in range(5):
        for ch in CHANNELS:
            await _send(client, info[ch], service.mock_payload(menu, f"{ch}-{n}"))
    await _drain(db)
    by = {ch: await db.orders.count_documents({"cafe_id": cafe, "channel.key": ch}) for ch in CHANNELS}
    assert by == {"swiggy": 5, "zomato": 0, "ondc": 5}
    waiting = await db.jobs.find({"type": "hub.ingest.zomato", "status": "queued"}).to_list(10)
    assert len(waiting) == 5 and all("down" in j["last_error"] for j in waiting)
    # Out of retries: dead-lettered (and replayable), never lost.
    await db.jobs.update_many({"type": "hub.ingest.zomato"}, {"$set": {"attempts": 8, "max_attempts": 8, "run_at": jobs.utcnow()}})
    await _drain(db)
    assert await db.dead_jobs.count_documents({"type": "hub.ingest.zomato"}) == 5
    monkeypatch.setattr(service, "create_order", real)
    dead = await db.dead_jobs.find_one({"type": "hub.ingest.zomato"})
    assert await jobs.replay(db, str(dead["_id"]), "admin")
    await _drain(db)
    assert await db.orders.count_documents({"cafe_id": cafe, "channel.key": "zomato"}) == 1
    # Status back to a platform: zomato's API failing doesn't stop swiggy's.
    await client.put("/v1/hub/channels/zomato", json={"mock_fail": True}, headers=bearer(world["owner_a"]))
    for o in await db.orders.find({"cafe_id": cafe, "channel.key": {"$in": ["swiggy", "zomato"]}}).to_list(20):
        await service.tell_platform(db, o, "accept", {"prep_minutes": 15})
    await _drain(db)
    assert await db.hub_outbound_log.count_documents({"channel": "swiggy", "action": "accept"}) == 5
    assert await db.hub_outbound_log.count_documents({"channel": "zomato"}) == 0
    assert await db.jobs.count_documents({"type": "hub.out.zomato", "status": "queued"}) == 1


@pytest.mark.asyncio
async def test_webhook_security_cancel_plan_and_rights(client, world):
    db, cafe, owner = world["db"], world["cafe_a"], bearer(world["owner_a"])
    info = await _setup(client, world, channels=("swiggy",))
    s = info["swiggy"]
    assert s["webhook_secret"] and "webhook_url" in s
    menu = await db.menu_items.find({"cafe_id": cafe}).to_list(3)
    payload = service.mock_payload(menu, "SEC-1")
    body = json.dumps(payload).encode()
    path = "/v1/" + s["webhook_url"].split("/v1/", 1)[1]
    assert (await client.post(path, content=body, headers={"x-hub-signature": MockAdapter.sign("wrong", body)})).status_code == 401
    assert (await client.post(path + "x", content=body, headers={"x-hub-signature": MockAdapter.sign(s["webhook_secret"], body)})).status_code == 404
    assert (await _send(client, s, {**payload, "event": "nonsense"})).status_code == 400
    # Cancel before the order: retried, then applied once the order is in.
    cancel = {"event": "order.cancelled", "order_id": "SEC-1", "reason": "customer cancelled"}
    await _send(client, s, cancel)
    await _drain(db)
    assert await db.jobs.count_documents({"type": "hub.ingest.swiggy", "status": "queued"}) == 1
    await _send(client, s, payload)
    await _drain(db)
    await db.jobs.update_many({"status": "queued"}, {"$set": {"run_at": jobs.utcnow()}})
    await _drain(db)
    order = await db.orders.find_one({"cafe_id": cafe, "channel.external_id": "SEC-1"})
    assert order["order_status"] == "cancelled" and order["status_history"][-1]["notes"] == "customer cancelled"
    # A rotated secret: the old one stops working.
    rotated = (await client.put("/v1/hub/channels/swiggy", json={"rotate_secret": True}, headers=owner)).json()
    assert rotated["webhook_secret"] != s["webhook_secret"]
    assert (await _send(client, s, service.mock_payload(menu, "SEC-2"))).status_code == 401
    # Switched off: unknown.
    await client.put("/v1/hub/channels/swiggy", json={"enabled": False}, headers=owner)
    assert (await _send(client, rotated, service.mock_payload(menu, "SEC-3"))).status_code == 404
    # Simulate (owner, mock channel on), plan limits and rights.
    await client.put("/v1/hub/channels/swiggy", json={"enabled": True}, headers=owner)
    sim = await client.post("/v1/hub/channels/swiggy/simulate", headers=owner)
    assert sim.status_code == 200 and sim.json()["external_id"].startswith("SIM-")
    await _drain(db)
    assert await db.orders.count_documents({"cafe_id": cafe, "channel.external_id": sim.json()["external_id"]}) == 1
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.max_channels": 1}})
    invalidate_entitlements()
    assert (await client.put("/v1/hub/channels/zomato", json={"enabled": True}, headers=owner)).status_code == 402
    staff = await add_staff(client, world, "orders@alpha.com", ["orders"])
    cook = await add_staff(client, world, "cook@alpha.com", ["printers"])
    assert (await client.get("/v1/hub/channels", headers=bearer(staff))).status_code == 200
    assert (await client.put("/v1/hub/channels/zomato", json={"enabled": True}, headers=bearer(staff))).status_code == 403
    assert (await client.get("/v1/hub/channels", headers=bearer(cook))).status_code == 403
    other = (await client.get("/v1/hub/channels", headers=bearer(world["owner_b"]))).json()
    assert not any(c["enabled"] for c in other)
