"""
The order outbox: a kitchen event (order placed, status changed, payment approved) is saved in the same write as
the order, so a crash between saving and publishing no longer loses the KOT or the new-order alert.
"""
import asyncio
from datetime import timedelta

import pytest
from bson import ObjectId

from app.config import settings
from app.database import INDEX_SPECS, _ensure_index
from app.modules.printing import service as printing
from app.modules.realtime import event_bus, outbox
from app.modules.realtime.event_bus import EventBus
from app.timeutil import utcnow
from tests.conftest import bearer


@pytest.fixture
def heard():
    """Every event the in-process subscribers (WebSocket hub, KOT printing) receive."""
    events = []

    def record(event):
        events.append(event)

    EventBus._subscribers.append(record)
    yield events
    EventBus._subscribers.remove(record)


async def _indexes(db):
    for spec in INDEX_SPECS:
        if spec[0] in ("events", "orders"):
            await _ensure_index(db, spec)


async def _coffee(db, cafe_id):
    return str((await db.menu_items.find_one({"cafe_id": cafe_id, "name": "Classic Cold Coffee"}))["_id"])


async def _pos_order(client, world, **extra):
    item = await _coffee(world["db"], world["cafe_a"])
    body = {"order_type": "takeaway", "items": [{"id": item}], "payment_method": "cash", **extra}
    res = await client.post("/v1/pos/orders", json=body, headers=bearer(world["staff_a"]))
    assert res.status_code == 200, res.text
    return res.json()


def _of(heard, kind):
    return [e for e in heard if e.event_type == kind]


@pytest.mark.asyncio
async def test_an_order_is_announced_once_and_nothing_is_left_on_it(client, world, heard):
    db = world["db"]
    await _indexes(db)
    order = await _pos_order(client, world)
    saved = await db.orders.find_one({"_id": ObjectId(order["id"])})
    assert saved.get("outbox") == []  # published, then removed
    [stored] = await db.events.find({"event_type": "order.created"}).to_list(5)
    assert stored["event_id"] and stored["data"]["order_id"] == order["id"]
    assert "recovered" not in stored["data"]  # the request's own payload, exactly as before
    assert len(_of(heard, "order.created")) == 1


@pytest.mark.asyncio
async def test_a_crash_before_publishing_is_recovered_by_the_relay_and_the_kot_prints(client, world, heard, monkeypatch):
    db, owner, cafe = world["db"], world["owner_a"], world["cafe_a"]
    await _indexes(db)
    code = (await client.post("/v1/printing/pairing-code", headers=bearer(owner))).json()["code"]
    agent = (await client.post("/v1/print-agent/pair", json={"code": code, "name": "PC", "platform": "windows", "version": "1"})).json()
    await client.post("/v1/printing/printers", json={
        "name": "Kitchen", "delivery": "agent", "agent_id": agent["agent_id"],
        "transport": {"type": "tcp", "address": "192.168.1.50"}, "profile": {"model": "generic_80"},
    }, headers=bearer(owner))

    # The server "dies" right after saving the order: publishing fails.
    real_publish = EventBus.publish

    async def broken(self, *args, **kwargs):
        raise ConnectionError("process stopped")

    monkeypatch.setattr(EventBus, "publish", broken)
    order = await _pos_order(client, world)  # the guest's order is still accepted
    saved = await db.orders.find_one({"_id": ObjectId(order["id"])})
    [entry] = saved["outbox"]
    assert entry["type"] == "order.created"
    assert await db.events.count_documents({}) == 0 and await db.print_jobs.count_documents({}) == 0

    # Back up. A fresh entry is left alone (its request may still be publishing it)...
    monkeypatch.setattr(EventBus, "publish", real_publish)
    assert await outbox.relay_once(db) == 0
    # ...one left behind is published by the relay, with the order as it is now, and the KOT prints.
    import app.database

    monkeypatch.setattr(app.database, "db", db)  # the KOT subscriber reads the app's database, as in production
    EventBus._subscribers.append(printing.on_domain_event)
    try:
        assert await outbox.relay_once(db, now=utcnow() + timedelta(seconds=outbox.RELAY_AFTER_SECONDS + 1)) == 1
        await asyncio.gather(*list(event_bus._PENDING_TASKS), return_exceptions=True)
    finally:
        EventBus._subscribers.remove(printing.on_domain_event)
    [event] = _of(heard, "order.created")
    assert event.data["recovered"] is True and event.data["order_status"] == "preparing"
    assert (await db.orders.find_one({"_id": ObjectId(order["id"])}))["outbox"] == []
    assert await db.print_jobs.count_documents({"order_id": order["id"], "kind": "kot"}) == 1
    assert await outbox.stuck_count(db) == 0


@pytest.mark.asyncio
async def test_an_entry_published_twice_reaches_listeners_once(world, heard):
    db, cafe = world["db"], world["cafe_a"]
    await _indexes(db)
    entry = outbox.new_entry("order.status_changed", {"order_id": "o1", "to_status": "preparing"})
    order_id = ObjectId()
    await db.orders.insert_one({"_id": order_id, "cafe_id": cafe, "order_status": "preparing", "outbox": [entry]})
    # The request and the relay race (or a crash came after publishing but before the entry was removed).
    await outbox.dispatch(db, cafe, order_id, entry)
    await db.orders.update_one({"_id": order_id}, {"$push": {"outbox": entry}})
    await outbox.dispatch(db, cafe, order_id, entry)
    assert await db.events.count_documents({"event_id": entry["id"]}) == 1
    assert len(_of(heard, "order.status_changed")) == 1
    assert (await db.orders.find_one({"_id": order_id}))["outbox"] == []


@pytest.mark.asyncio
async def test_a_retried_order_request_is_not_announced_again(client, world, heard):
    await _indexes(world["db"])
    first = await _pos_order(client, world, idempotency_key="tap-1")
    again = await _pos_order(client, world, idempotency_key="tap-1")
    assert first["id"] == again["id"]
    assert len(_of(heard, "order.created")) == 1


@pytest.mark.asyncio
async def test_status_changes_and_payments_go_through_the_outbox(client, world, heard):
    db, staff = world["db"], world["staff_a"]
    await _indexes(db)
    order = await _pos_order(client, world)  # POS orders go straight to "preparing"
    res = await client.post(f"/v1/orders/{order['id']}/transition", json={"to_status": "ready"}, headers=bearer(staff))
    assert res.status_code == 200, res.text
    [changed] = _of(heard, "order.status_changed")
    assert changed.data["to_status"] == "ready" and changed.data["order_status"] == "ready"
    stored = await db.events.find_one({"event_type": "order.status_changed"})
    assert stored["event_id"]
    assert (await db.orders.find_one({"_id": ObjectId(order["id"])}))["outbox"] == []

    # A refused transition saves nothing, so there is nothing for the relay to send later.
    bad = await client.post(f"/v1/orders/{order['id']}/transition", json={"to_status": "new"}, headers=bearer(staff))
    assert bad.status_code == 400
    assert (await db.orders.find_one({"_id": ObjectId(order["id"])}))["outbox"] == []


@pytest.mark.asyncio
async def test_switching_the_outbox_off_publishes_the_old_way(client, world, heard, monkeypatch):
    db = world["db"]
    monkeypatch.setattr(settings, "ORDER_OUTBOX_ENABLED", False)
    order = await _pos_order(client, world)
    saved = await db.orders.find_one({"_id": ObjectId(order["id"])})
    assert "outbox" not in saved
    [stored] = await db.events.find({"event_type": "order.created"}).to_list(5)
    assert "event_id" not in stored
    assert len(_of(heard, "order.created")) == 1


@pytest.mark.asyncio
async def test_entries_the_relay_cannot_send_raise_a_platform_alert(world):
    db, cafe = world["db"], world["cafe_a"]
    entry = outbox.new_entry("order.created", {"order_id": "x"})
    entry["at"] = utcnow() - timedelta(minutes=5)
    await db.orders.insert_one({"_id": ObjectId(), "cafe_id": cafe, "order_status": "new", "outbox": [entry]})
    assert await outbox.stuck_count(db) == 1
    from app.modules.health.monitor import evaluate

    fired = await evaluate(db, {}, True, 5)
    assert any(a["key"] == "outbox.stuck" for a in fired)
