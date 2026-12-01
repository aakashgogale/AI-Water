"""
What the mock database cannot prove: these run against a real MongoDB replica set (see conftest.py).
"""
import asyncio
import json
from datetime import timedelta

import pytest
from bson import ObjectId
from motor.motor_asyncio import AsyncIOMotorClient

from app.database import INDEX_SPECS
from app.modules.realtime import outbox
from app.modules.realtime.event_bus import EventBus
from app.modules.realtime.ws_hub import WebSocketHub, WSClientConnection
from app.timeutil import utcnow
from tests.integration.conftest import URI


@pytest.mark.asyncio
async def test_every_index_definition_is_accepted_by_mongodb(real_db):
    # The app swallows index errors at boot (one bad index must not stop the server); here each one must succeed.
    for collection, keys, options in INDEX_SPECS:
        await real_db[collection].create_index(keys, **options)


@pytest.mark.asyncio
async def test_a_transaction_commits_both_writes_or_neither(real_client, real_db):
    async with await real_client.start_session() as session:
        async with session.start_transaction():
            await real_db.orders.insert_one({"_id": "o1", "cafe_id": "c1"}, session=session)
            await real_db.jobs.insert_one({"_id": "j1", "order_id": "o1"}, session=session)
    assert await real_db.orders.count_documents({}) == 1 and await real_db.jobs.count_documents({}) == 1

    with pytest.raises(RuntimeError):
        async with await real_client.start_session() as session:
            async with session.start_transaction():
                await real_db.orders.insert_one({"_id": "o2", "cafe_id": "c1"}, session=session)
                await real_db.jobs.insert_one({"_id": "j2", "order_id": "o2"}, session=session)
                raise RuntimeError("crash before commit")
    assert await real_db.orders.find_one({"_id": "o2"}) is None and await real_db.jobs.find_one({"_id": "j2"}) is None


async def _outbox_indexes(db):
    for collection, keys, options in INDEX_SPECS:
        if collection == "events" or (collection == "orders" and keys == [("outbox.at", 1)]):
            await db[collection].create_index(keys, **options)


@pytest.mark.asyncio
async def test_an_outbox_entry_is_stored_once_even_when_published_twice(real_db):
    await _outbox_indexes(real_db)
    entry = outbox.new_entry("order.created", {"order_id": "x"})
    order_id = ObjectId()
    await real_db.orders.insert_one({"_id": order_id, "cafe_id": "c1", "order_status": "new", "outbox": [entry]})
    await outbox.dispatch(real_db, "c1", order_id, entry)
    await real_db.orders.update_one({"_id": order_id}, {"$push": {"outbox": entry}})  # crash before it was removed
    await outbox.dispatch(real_db, "c1", order_id, entry)
    assert await real_db.events.count_documents({"event_id": entry["id"]}) == 1
    assert (await real_db.orders.find_one({"_id": order_id}))["outbox"] == []


@pytest.mark.asyncio
async def test_the_outbox_relay_query_uses_its_index(real_db):
    await _outbox_indexes(real_db)
    await real_db.orders.insert_many([{"cafe_id": "c1", "outbox": []} for _ in range(50)])
    plan = await real_db.orders.find({"outbox.at": {"$lt": utcnow() - timedelta(seconds=10)}}).explain()
    assert "IXSCAN" in json.dumps(plan, default=str), "the relay would scan every order"


class _Socket:
    def __init__(self):
        self.sent = []

    async def send_text(self, text):
        self.sent.append(json.loads(text))


@pytest.mark.asyncio
async def test_an_event_saved_by_another_server_reaches_this_servers_sockets(real_db):
    """Two API servers: an event published by one reaches sockets connected to the other (change stream)."""
    hub = WebSocketHub(EventBus(real_db))
    socket = _Socket()
    hub.connections.append(WSClientConnection(socket, cafe_id="c1", role="staff"))
    tail = asyncio.create_task(hub.tail_event_store(real_db))
    try:
        other_server = AsyncIOMotorClient(URI, tz_aware=True)[real_db.name]
        delivered = False
        for _ in range(40):  # the change stream needs a moment to open
            await other_server.events.insert_one(
                {"cafe_id": "c1", "seq": len(socket.sent) + 1000 + _, "event_type": "order.created", "data": {"order_id": "o9"}})
            await asyncio.sleep(0.25)
            if any(m.get("type") == "order.created" for m in socket.sent):
                delivered = True
                break
        other_server.client.close()
        assert delivered, "an event inserted by another process never reached this process's sockets"
    finally:
        tail.cancel()
        await asyncio.gather(tail, return_exceptions=True)
        EventBus._subscribers.remove(hub.handle_domain_event)


@pytest.mark.asyncio
async def test_twenty_servers_racing_for_a_lease_produce_exactly_one_holder(real_db):
    from app.core import leases

    results = await asyncio.gather(*(leases.acquire(real_db, "race", 30, holder=f"server-{i}") for i in range(20)))
    assert sum(results) == 1
    [row] = await leases.holders(real_db)
    assert row["holder"] == f"server-{results.index(True)}"


@pytest.mark.asyncio
async def test_ten_workers_racing_never_take_the_same_job(real_db):
    from app.core import jobs

    for n in range(30):
        await jobs.enqueue(real_db, "it.noop", {"n": n})
    claimed = []

    async def worker(i):
        while True:
            job = await jobs.claim(real_db, f"w{i}")
            if job is None:
                return
            claimed.append(job["_id"])

    await asyncio.gather(*(worker(i) for i in range(10)))
    assert len(claimed) == 30 and len(set(claimed)) == 30


@pytest.mark.asyncio
async def test_a_job_queued_in_a_rolled_back_transaction_disappears_with_it(real_db, monkeypatch):
    from app.config import settings
    from app.core import jobs, tx

    monkeypatch.setattr(settings, "TRANSACTIONS_ENABLED", True)
    tx.reset_cache()
    await real_db.create_collection("orders")
    await real_db.create_collection("jobs")  # collections must exist before a transaction writes to them

    async def place_order_then_fail(session):
        await real_db.orders.insert_one({"_id": "o1"}, session=session)
        await jobs.enqueue(real_db, "push.staff", {"order_id": "o1"}, session=session)
        raise RuntimeError("payment check failed")

    with pytest.raises(RuntimeError):
        await tx.run_in_transaction(real_db, place_order_then_fail)
    assert await real_db.orders.count_documents({}) == 0 and await real_db.jobs.count_documents({}) == 0

    async def place_order(session):
        await real_db.orders.insert_one({"_id": "o2"}, session=session)
        return await jobs.enqueue(real_db, "push.staff", {"order_id": "o2"}, session=session)

    assert await tx.run_in_transaction(real_db, place_order)
    assert await real_db.orders.count_documents({}) == 1 and await real_db.jobs.count_documents({}) == 1
    tx.reset_cache()
