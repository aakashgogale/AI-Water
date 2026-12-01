"""
Aggregator Hub PR 2: the inbox. Accept with a prep time, ready, rider OTP pick-up and reject, each told to the
platform through its lane; auto-accept rules; the overload watcher raising prep time and pausing / resuming.
"""
from datetime import timedelta

import pytest

from app.core import jobs
from app.core.breaker import reset_all
from app.modules.hub import inbox, registry, service
from app.timeutil import utcnow
from tests.conftest import bearer
from tests.test_hub_intake import _drain, _send, _setup


@pytest.fixture(autouse=True)
def fresh():
    jobs.reset_for_tests()
    service.register_jobs()
    inbox.register_jobs()
    reset_all()
    registry.reset()
    yield
    registry.reset()


async def _one(client, world, info, ext, ch="swiggy"):
    db = world["db"]
    menu = await db.menu_items.find({"cafe_id": world["cafe_a"]}).to_list(3)
    payload = service.mock_payload(menu, ext)
    await _send(client, info[ch], payload)
    await _drain(db)
    order = await db.orders.find_one({"cafe_id": world["cafe_a"], "channel.external_id": ext})
    return str(order["_id"]), payload["delivery"]["rider_otp"]


@pytest.mark.asyncio
async def test_accept_ready_pickup_and_reject(client, world):
    db, staff = world["db"], bearer(world["owner_a"])
    info = await _setup(client, world, channels=("swiggy",))
    oid, otp = await _one(client, world, info, "IN-1")
    box = (await client.get("/v1/hub/inbox", headers=staff)).json()
    assert [o["external_id"] for o in box["stages"]["new"]] == ["IN-1"] and box["stages"]["new"][0]["needs_otp"]
    acc = await client.post(f"/v1/hub/orders/{oid}/accept", json={"prep_minutes": 20}, headers=staff)
    assert acc.status_code == 200 and acc.json()["status"] == "preparing" and acc.json()["prep_minutes"] == 20, acc.text
    assert (await client.post(f"/v1/hub/orders/{oid}/accept", json={}, headers=staff)).status_code == 409
    assert (await client.post(f"/v1/hub/orders/{oid}/picked-up", json={"otp": otp}, headers=staff)).status_code == 409  # not ready yet
    assert (await client.post(f"/v1/hub/orders/{oid}/ready", headers=staff)).json()["status"] == "ready"
    assert (await client.post(f"/v1/hub/orders/{oid}/picked-up", json={"otp": "0000" if otp != "0000" else "1111"}, headers=staff)).status_code == 400
    done = await client.post(f"/v1/hub/orders/{oid}/picked-up", json={"otp": otp}, headers=staff)
    assert done.status_code == 200 and done.json()["status"] == "completed"
    await _drain(db)
    actions = [r["action"] async for r in db.hub_outbound_log.find({"order_id": oid}).sort("at", 1)]
    assert actions == ["accept", "ready", "picked_up"]
    # Reject: cancelled, stock given back, platform told.
    oid2, _ = await _one(client, world, info, "IN-2")
    rej = await client.post(f"/v1/hub/orders/{oid2}/reject", json={"reason": "Out of paneer"}, headers=staff)
    assert rej.status_code == 200 and rej.json()["status"] == "cancelled"
    await _drain(db)
    assert await db.hub_outbound_log.count_documents({"order_id": oid2, "action": "reject"}) == 1
    # QR / counter parcels show in the same inbox.
    item = await db.menu_items.find_one({"cafe_id": world["cafe_a"]})
    await client.post("/v1/pos/orders", json={"order_type": "takeaway", "items": [{"id": str(item["_id"]), "quantity": 1}]}, headers=staff)
    box = (await client.get("/v1/hub/inbox", headers=staff)).json()
    assert any(o["channel"] == "staff" or o["channel_label"] for o in box["stages"]["preparing"])


@pytest.mark.asyncio
async def test_auto_accept_and_overload(client, world):
    db, cafe, owner = world["db"], world["cafe_a"], bearer(world["owner_a"])
    info = await _setup(client, world, channels=("zomato",))
    rule = await client.put("/v1/hub/channels/zomato/auto-accept", json={"enabled": True, "from": "00:00", "to": "00:00", "max_open": 1}, headers=owner)
    assert rule.status_code == 200, rule.text
    first, _ = await _one(client, world, info, "AA-1", "zomato")
    assert (await db.orders.find_one({"channel.external_id": "AA-1"}))["order_status"] == "preparing"  # accepted by itself
    await _one(client, world, info, "AA-2", "zomato")
    await _one(client, world, info, "AA-3", "zomato")  # more open than max_open: waits for a person
    assert (await db.orders.find_one({"channel.external_id": "AA-3"}))["order_status"] == "new"
    # Overload: 3 open tickets ≥ 2 → +10 min on accepts; pause allowed → platforms paused, then resumed.
    await client.put("/v1/hub/overload", json={"raise_at_open": 2, "extra_minutes": 10, "pause_enabled": True, "pause_at_open": 3, "pause_minutes": 15},
                     headers=owner)
    out = await inbox.watch_cafe(db, cafe)
    assert out["extra_minutes"] == 10 and out["paused_until"]
    acc = await client.post(f"/v1/hub/orders/{(await db.orders.find_one({'channel.external_id': 'AA-3'}))['_id']}/accept",
                            json={"prep_minutes": 15}, headers=owner)
    assert acc.json()["prep_minutes"] == 25
    await _drain(db)
    assert await db.hub_outbound_log.count_documents({"channel": "zomato", "action": "pause"}) == 1
    await inbox.watch_cafe(db, cafe)  # still overloaded and already paused: nothing more
    await _drain(db)
    assert await db.hub_outbound_log.count_documents({"channel": "zomato", "action": "pause"}) == 1
    await db.orders.update_many({"cafe_id": cafe}, {"$set": {"order_status": "completed"}})
    later = await inbox.watch_cafe(db, cafe, now=utcnow() + timedelta(minutes=16))
    assert later["extra_minutes"] == 0 and later["paused_until"] is None
    await _drain(db)
    assert await db.hub_outbound_log.count_documents({"channel": "zomato", "action": "resume"}) == 1
    assert first
