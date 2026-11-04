import json
from datetime import datetime, timedelta, timezone
import pytest
from app.modules.orders.sweeper import expire_unpaid_orders
from app.modules.platform import service as platform_service
from app.modules.realtime.event_bus import DomainEvent, EventBus
from app.modules.realtime.ws_hub import WebSocketHub
from app.timeutil import IST, parse_range
from tests.conftest import order_doc


def minutes_ago(n):
    return datetime.now(timezone.utc) - timedelta(minutes=n)


@pytest.mark.asyncio
async def test_sweeper_expires_only_stale_unpaid_orders(world):
    db = world["db"]
    a = world["cafe_a"]
    await db.cafes.update_one({"slug": "cafe-alpha"}, {"$set": {"auto_expire_unpaid_minutes": 15}})
    stale = order_doc(a, order_status="awaiting_payment", created_at=minutes_ago(40))
    fresh = order_doc(a, order_status="awaiting_payment", created_at=minutes_ago(5))
    submitted = order_doc(a, order_status="awaiting_payment", payment_status="submitted", created_at=minutes_ago(90))
    running = order_doc(a, order_status="preparing", created_at=minutes_ago(90))
    await db.orders.insert_many([stale, fresh, submitted, running])

    assert await expire_unpaid_orders(db) == 1
    status = {o["_id"]: o["order_status"] for o in await db.orders.find({}).to_list(length=10)}
    assert status[stale["_id"]] == "expired"
    assert status[fresh["_id"]] == "awaiting_payment"
    assert status[submitted["_id"]] == "awaiting_payment"  # waiting on staff verification, not on the diner
    assert status[running["_id"]] == "preparing"

    expired = await db.orders.find_one({"_id": stale["_id"]})
    assert expired["status_history"][-1]["actor_type"] == "sweeper"
    event = await db.events.find_one({"cafe_id": a, "event_type": "order.status_changed"})
    assert event["data"]["to_status"] == "expired"
    assert await expire_unpaid_orders(db) == 0  # idempotent


@pytest.mark.asyncio
async def test_sweeper_falls_back_to_platform_default_limit(world):
    db = world["db"]
    await db.cafes.update_one({"slug": "cafe-alpha"}, {"$unset": {"auto_expire_unpaid_minutes": ""}})
    await db.platform_settings.update_one({"_id": "global"}, {"$set": {"auto_expire_unpaid_mins": 60}})
    platform_service.invalidate_settings_cache()  # direct DB write bypasses the API's invalidation
    young = order_doc(world["cafe_a"], order_status="awaiting_payment", created_at=minutes_ago(45))
    old = order_doc(world["cafe_a"], order_status="awaiting_payment", created_at=minutes_ago(75))
    await db.orders.insert_many([young, old])
    assert await expire_unpaid_orders(db) == 1
    assert (await db.orders.find_one({"_id": old["_id"]}))["order_status"] == "expired"
    assert (await db.orders.find_one({"_id": young["_id"]}))["order_status"] == "awaiting_payment"


@pytest.mark.asyncio
async def test_event_published_on_any_bus_reaches_hub_subscriber(async_db):
    received = []

    async def listener(event):
        received.append(event)

    EventBus(async_db).subscribe(listener)
    try:
        # routers create a brand new bus per request; it must still reach the subscriber
        await EventBus(async_db).publish("cafe-x", "order.created", {"order_id": "1"})
        import asyncio
        await asyncio.sleep(0)
        assert [e.event_type for e in received] == ["order.created"]
    finally:
        EventBus(async_db).unsubscribe(listener)


class FakeSocket:
    def __init__(self):
        self.sent = []

    async def send_text(self, text):
        self.sent.append(json.loads(text))


@pytest.mark.asyncio
async def test_hub_delivers_once_and_only_to_matching_cafe(async_db):
    from app.modules.realtime.ws_hub import WSClientConnection

    hub = WebSocketHub(EventBus(async_db))
    try:
        mine, theirs, customer = FakeSocket(), FakeSocket(), FakeSocket()
        hub.connections += [
            WSClientConnection(mine, "cafe-a", "staff"),
            WSClientConnection(theirs, "cafe-b", "staff"),
            WSClientConnection(customer, "cafe-a", "customer", session_id="s-1"),
        ]
        event = DomainEvent("cafe-a", "order.created", {"order_id": "o1", "session_id": "s-other"}, seq=7)
        await hub.handle_domain_event(event)
        await hub.handle_domain_event(event)  # same (cafe, seq) from the change stream: no duplicate push
        assert len(mine.sent) == 1 and mine.sent[0]["type"] == "order.created"
        assert theirs.sent == [] and customer.sent == []

        await hub.handle_domain_event(DomainEvent("cafe-a", "order.status_changed", {"session_id": "s-1"}, seq=8))
        assert [m["seq"] for m in customer.sent] == [8]
    finally:
        EventBus(async_db).unsubscribe(hub.handle_domain_event)


def test_date_filters_use_ist_business_days():
    start = parse_range("2026-11-03", end=False)
    end = parse_range("2026-11-03", end=True)
    assert start.astimezone(IST).isoformat() == "2026-11-03T00:00:00+05:30"
    assert end - start == timedelta(days=1)
    assert parse_range("2026-11-03T10:00:00Z", end=False) == datetime(2026, 11, 3, 10, tzinfo=timezone.utc)
    assert parse_range(None, end=False) is None
    with pytest.raises(ValueError):
        parse_range("03/11/2026", end=False)
