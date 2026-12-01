"""
M9 reservations and waitlist: bookable times from opening hours, table choice and holds (never double-booked),
online limits, retries, status changes giving tables back, moving a booking, the sweeper (no-shows, reminders),
the waitlist estimate, guest links, the platform mock, and the rules (plan, permissions, tenants).
"""
import asyncio
from datetime import date, datetime, time, timedelta, timezone

import pytest

from app import ratelimit
from app.core import flags
from app.database import INDEX_SPECS, _ensure_index
from app.modules.reservations import engine, service
from app.modules.platform.entitlements import invalidate_entitlements
from app.timeutil import IST, utcnow
from tests.conftest import bearer
from tests.test_staff_permissions import add_staff

SLUG = "cafe-alpha"


def at(day: date, hh: int, mm: int = 0) -> datetime:
    return datetime.combine(day, time(hh, mm), tzinfo=IST).astimezone(timezone.utc)


def later(days: int = 2) -> date:
    return (utcnow().astimezone(IST) + timedelta(days=days)).date()


# --------------------------------------------------------------------------- engine

def test_bookable_times_follow_the_opening_hours():
    rules = {**engine.DEFAULTS, "slot_minutes": 30, "last_booking_minutes": 60}
    day = date(2027, 3, 1)  # a Monday
    times = engine.slot_times(day, rules)
    assert times[0] == at(day, 12) and times[-1] == at(day, 22)  # 23:00 close, last booking an hour before
    assert len(times) == 21
    late = {**rules, "hours": {**rules["hours"], "fri": [["18:00", "02:00"]]}}
    friday = date(2027, 3, 5)
    times = engine.slot_times(friday, late)
    assert times[-1] == at(friday + timedelta(days=1), 1)  # past midnight, still Friday's opening
    assert engine.is_open_at(at(friday + timedelta(days=1), 0, 30), late)
    assert not engine.is_open_at(at(friday, 17), late)
    closed = {**rules, "hours": {**rules["hours"], "mon": []}}
    assert engine.slot_times(day, closed) == []


def test_settings_holds_and_wait_estimate():
    with pytest.raises(engine.ReservationError):
        engine.clean_settings({"slot_minutes": 20})  # not a multiple of 15
    with pytest.raises(engine.ReservationError):
        engine.clean_settings({"hours": {"mon": [["25:00", "23:00"]]}})
    with pytest.raises(engine.ReservationError):
        engine.clean_settings({"nonsense": 1})
    day = date(2027, 3, 1)
    assert engine.lock_steps(at(day, 19, 10), at(day, 20, 40)) == [at(day, 19, m) for m in (0, 15, 30, 45)] + [at(day, 20, m) for m in (0, 15, 30)]
    tables = [{"number": "1", "capacity": 2}, {"number": "2", "capacity": 4}, {"number": "3", "capacity": 6}, {"number": "4", "capacity": 4, "is_active": False}]
    assert engine.free_candidates(tables, 3, set()) == ["2", "3"]  # smallest table that seats them first; inactive never
    assert engine.free_candidates(tables, 3, {"2"}) == ["3"]
    now = at(day, 19)
    soon = {"1": now, "2": now + timedelta(minutes=30), "3": now + timedelta(minutes=10)}
    # Queue: 2, 2, 6, 2. The first takes the free 2-seater; the next whichever seating table frees first (the
    # 6-seater, in 10); the six then waits for that table's turn (100); the last gets the 4-seater (30).
    assert engine.queue_waits(now, tables, soon, [2, 2, 6, 2], 90) == [0, 10, 100, 30]
    assert engine.queue_waits(now, tables, soon, [8], 90) == [None]


# --------------------------------------------------------------------------- API

@pytest.fixture(autouse=True)
def fresh():
    flags.invalidate()
    invalidate_entitlements()
    yield
    flags.invalidate()
    invalidate_entitlements()


async def _setup(client, world, **rules):
    db = world["db"]
    for spec in INDEX_SPECS:
        if spec[0] in ("reservations", "reservation_locks", "waitlist"):
            await _ensure_index(db, spec)
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.reservations": True}})
    invalidate_entitlements()
    for number, cap in (("1", 2), ("2", 4), ("3", 4), ("4", 6)):
        await db.tables.update_one({"cafe_id": world["cafe_a"], "number": number}, {"$set": {"capacity": cap, "is_active": True}})
    res = await client.put("/v1/reservations/settings", json={"enabled": True, **rules}, headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    return res.json()


def guest(ref, start, party=2, phone="9876500001", name="Asha"):
    return {"cafe_slug": SLUG, "client_ref": f"ref-{ref}-xxxx", "name": name, "phone": phone, "party_size": party, "start_at": start.isoformat()}


@pytest.mark.asyncio
async def test_online_booking_takes_the_smallest_table_and_never_double_books(client, world):
    await _setup(client, world)
    day = later()
    t = at(day, 19, 30)
    res = await client.post("/v1/public/reservations", json=guest("a", t, 2))
    assert res.status_code == 200, res.text
    first = res.json()
    assert first["created"] and first["status"] == "confirmed" and first["token"]
    again = await client.post("/v1/public/reservations", json=guest("a", t, 2))  # a retry
    assert again.json()["created"] is False and again.json()["code"] == first["code"]
    tables = []
    for i, phone in enumerate(("9876500002", "9876500003", "9876500004")):
        r = await client.post("/v1/public/reservations", json=guest(f"b{i}", t, 4, phone=phone))
        assert r.status_code == 200, r.text
    listing = (await client.get("/v1/reservations", params={"date": day.isoformat()}, headers=bearer(world["owner_a"]))).json()
    tables = [b["table_numbers"] for b in listing["items"]]
    assert tables == [["1"], ["2"], ["3"], ["4"]]  # party of 2 on the 2-seater, 4s on the 4-seaters, then the 6-seater
    assert listing["summary"] == {"bookings": 4, "covers": 14, "seated": 0, "no_shows": 0}
    full = await client.post("/v1/public/reservations", json=guest("c", t, 2, phone="9876500005"))
    assert full.status_code == 409
    slots = (await client.get("/v1/public/reservations/availability", params={"cafe_slug": SLUG, "date": day.isoformat(), "party": 2})).json()["slots"]
    by_time = {s["at"][:16]: s["available"] for s in slots}
    assert by_time[t.isoformat()[:16]] is False and by_time[at(day, 21, 30).isoformat()[:16]] is True
    assert by_time[at(day, 18, 30).isoformat()[:16]] is False  # 18:30 + 90 min runs into the 19:30 bookings
    # Two holds racing for the same table: exactly one wins and the loser keeps nothing.
    db, cafe = world["db"], world["cafe_a"]
    t2 = at(day, 13)
    wins = await asyncio.gather(service.hold(db, cafe, "res:x", ["1"], t2, t2 + timedelta(minutes=90)),
                                service.hold(db, cafe, "res:y", ["1"], t2, t2 + timedelta(minutes=90)))
    assert sorted(wins) == [False, True]
    loser = "res:y" if wins[0] else "res:x"
    assert await db.reservation_locks.count_documents({"owner": loser}) == 0


@pytest.mark.asyncio
async def test_online_limits(client, world):
    await _setup(client, world, max_upcoming_per_phone=2, max_party_online=6)
    now = utcnow()
    day = later()
    soon = engine.floor_step(now + timedelta(minutes=30))
    cases = [(soon, 2, "too soon"), (at(later(40), 19), 2, "days ahead"), (at(day, 19), 8, "guests"), (at(day, 19, 10), 2, "times shown")]
    for i, (start, party, why) in enumerate(cases):
        r = await client.post("/v1/public/reservations", json=guest(f"l{i}", start, party))
        assert r.status_code == 400 and why in r.json()["detail"], (why, r.text)
    ratelimit.reset_rate_limits()  # the tries above count towards the per-phone limit (5 an hour)
    for i in range(2):
        assert (await client.post("/v1/public/reservations", json=guest(f"ok{i}", at(day, 13 + i)))).status_code == 200
    capped = await client.post("/v1/public/reservations", json=guest("ok3", at(day, 16)))
    assert capped.status_code == 400 and "already have bookings" in capped.json()["detail"]
    # Staff can book outside the online limits (a big group, any time).
    r = await client.post("/v1/reservations", json={"client_ref": "staff-big", "name": "Office party", "phone": "9876500009",
                                                     "party_size": 6, "start_at": at(day, 19, 10).isoformat()}, headers=bearer(world["owner_a"]))
    assert r.status_code == 200 and r.json()["table_numbers"] == ["4"], r.text


@pytest.mark.asyncio
async def test_status_changes_give_tables_back_and_moves_hold_first(client, world):
    await _setup(client, world)
    db, owner = world["db"], bearer(world["owner_a"])
    day = later()
    r = (await client.post("/v1/reservations", json={"client_ref": "phone-1", "name": "Ravi", "phone": "9876500011", "party_size": 4,
                                                      "start_at": at(day, 20).isoformat(), "source": "phone"}, headers=owner)).json()
    rid = r["id"]
    assert r["table_numbers"] == ["2"] and r["status"] == "confirmed"
    assert await db.reservation_locks.count_documents({"owner": f"res:{rid}"}) == 6  # 90 minutes in 15-minute steps
    # Move it to 21:00 on table 3: the new tables are held before the old are given back.
    moved = await client.patch(f"/v1/reservations/{rid}", json={"start_at": at(day, 21).isoformat(), "table_numbers": ["3"]}, headers=owner)
    assert moved.status_code == 200, moved.text
    steps = [x["at"] async for x in db.reservation_locks.find({"owner": f"res:{rid}"})]
    assert len(steps) == 6 and {x["table"] async for x in db.reservation_locks.find({"owner": f"res:{rid}"})} == {"3"}
    # A booking on table 3 at 21:30 can't be taken now; on table 2 at 20:00 it can.
    clash = await client.post("/v1/reservations", json={"client_ref": "phone-2", "name": "X", "party_size": 2, "start_at": at(day, 21, 30).isoformat(),
                                                         "table_numbers": ["3"]}, headers=owner)
    assert clash.status_code == 409
    ok = await client.post("/v1/reservations", json={"client_ref": "phone-3", "name": "Y", "party_size": 2, "start_at": at(day, 20).isoformat(),
                                                      "table_numbers": ["2"]}, headers=owner)
    assert ok.status_code == 200, ok.text
    # Overbooking only when asked; it is flagged.
    for n in range(4):
        await client.post("/v1/reservations", json={"client_ref": f"fill-{n}", "name": "F", "party_size": 2, "start_at": at(day, 15).isoformat()}, headers=owner)
    full = await client.post("/v1/reservations", json={"client_ref": "over", "name": "Z", "party_size": 2, "start_at": at(day, 15).isoformat()}, headers=owner)
    assert full.status_code == 409
    over = await client.post("/v1/reservations", json={"client_ref": "over", "name": "Z", "party_size": 2, "start_at": at(day, 15).isoformat(),
                                                        "allow_overbook": True}, headers=owner)
    assert over.status_code == 200 and over.json()["overbooked"] is True and over.json()["table_numbers"] == []
    # Seat, then done: the table comes back. A finished booking can't be cancelled.
    seated = await client.post(f"/v1/reservations/{rid}/seat", json={"tables": ["3"]}, headers=owner)
    assert seated.status_code == 200 and seated.json()["status"] == "seated", seated.text
    done = await client.post(f"/v1/reservations/{rid}/complete", headers=owner)
    assert done.status_code == 200 and done.json()["status"] == "completed"
    assert await db.reservation_locks.count_documents({"owner": f"res:{rid}"}) == 0
    again = await client.post(f"/v1/reservations/{rid}/cancel", json={"reason": "x"}, headers=owner)
    assert again.status_code == 409
    cancelled = await client.post(f"/v1/reservations/{ok.json()['id']}/cancel", json={"reason": "guest called"}, headers=owner)
    assert cancelled.json()["status"] == "cancelled"
    assert await db.reservation_locks.count_documents({"owner": f"res:{ok.json()['id']}"}) == 0
    assert await db.audit_logs.count_documents({"action": {"$regex": "^reservation\\."}}) >= 4


@pytest.mark.asyncio
async def test_sweeper_marks_no_shows_and_sends_each_message_once(client, world, monkeypatch):
    await _setup(client, world, reminder_hours=3, grace_minutes=15)
    db, cafe, owner = world["db"], world["cafe_a"], bearer(world["owner_a"])
    sent = []

    async def fake_send(phone, params, kind):
        sent.append((kind, phone))
        return True

    monkeypatch.setattr(service, "send_whatsapp", fake_send)
    import app.modules.campaigns.service as campaigns

    monkeypatch.setattr(campaigns, "in_send_window", lambda when, cfg: True)
    now = utcnow()
    late = (await client.post("/v1/reservations", json={"client_ref": "late-1", "name": "Late", "phone": "9876500021", "party_size": 2,
                                                         "start_at": (now - timedelta(minutes=30)).isoformat()}, headers=owner)).json()
    later_one = (await client.post("/v1/reservations", json={"client_ref": "soon-1", "name": "Soon", "phone": "9876500022", "party_size": 2,
                                                              "start_at": (now + timedelta(hours=5)).isoformat()}, headers=owner)).json()
    out = await service.sweep_cafe(db, cafe, "Cafe Alpha")
    assert out["no_show"] == 1 and out["confirm"] == 1  # the late one is past: no confirmation for it
    assert (await db.reservations.find_one({"code": late["code"]}))["status"] == "no_show"
    assert await db.reservation_locks.count_documents({"owner": f"res:{late['id']}"}) == 0
    assert sent == [("confirm", "9876500022")]
    await service.sweep_cafe(db, cafe, "Cafe Alpha", now=now + timedelta(minutes=10))
    assert len(sent) == 1  # nothing twice
    await service.sweep_cafe(db, cafe, "Cafe Alpha", now=now + timedelta(hours=2, minutes=30))
    assert sent[-1] == ("reminder", "9876500022")
    await service.sweep_cafe(db, cafe, "Cafe Alpha", now=now + timedelta(hours=2, minutes=40))
    assert [k for k, _ in sent] == ["confirm", "reminder"]
    # The guest's no-show shows on their next booking.
    day = (now + timedelta(days=1)).astimezone(IST).date()
    await client.post("/v1/reservations", json={"client_ref": "late-2", "name": "Late", "phone": "9876500021", "party_size": 2,
                                                 "start_at": at(day, 13).isoformat()}, headers=owner)
    rows = (await client.get("/v1/reservations", params={"date": day.isoformat()}, headers=owner)).json()["items"]
    assert rows[0]["guest"]["no_shows"] == 1
    assert later_one["status"] == "confirmed"


@pytest.mark.asyncio
async def test_waitlist_estimate_call_and_seat(client, world):
    await _setup(client, world, turn_minutes=90)
    owner = bearer(world["owner_a"])
    first = await client.post("/v1/reservations/waitlist", json={"client_ref": "wait-0", "name": "Early", "party_size": 2}, headers=owner)
    assert first.status_code == 200, first.text
    empty = first.json()
    board = (await client.get("/v1/reservations/waitlist", headers=owner)).json()["items"]
    assert board[0]["estimated_wait_minutes"] == 0 and board[0]["position"] == 1
    await client.post(f"/v1/reservations/waitlist/{empty['id']}/remove", headers=owner)
    for n in range(4):  # every table taken by walk-ins now
        r = await client.post("/v1/reservations", json={"client_ref": f"walk-{n}", "name": "W", "party_size": 2, "source": "walk_in"}, headers=owner)
        assert r.status_code == 200 and r.json()["status"] == "seated", r.text
    a = (await client.post("/v1/reservations/waitlist", json={"client_ref": "wait-a", "name": "Asha", "phone": "9876500031", "party_size": 2}, headers=owner)).json()
    retry = (await client.post("/v1/reservations/waitlist", json={"client_ref": "wait-a", "name": "Asha", "phone": "9876500031", "party_size": 2}, headers=owner)).json()
    assert retry["id"] == a["id"] and retry["created"] is False
    b = (await client.post("/v1/reservations/waitlist", json={"client_ref": "wait-b", "name": "Big", "party_size": 6}, headers=owner)).json()
    board = {r["id"]: r for r in (await client.get("/v1/reservations/waitlist", headers=owner)).json()["items"]}
    assert 75 <= board[a["id"]]["estimated_wait_minutes"] <= 105
    assert 75 <= board[b["id"]]["estimated_wait_minutes"] <= 105  # holds end on a 15-minute step, so up to 15 minutes more
    called = await client.post(f"/v1/reservations/waitlist/{a['id']}/call", headers=owner)
    assert called.json()["status"] == "called" and called.json()["warnings"]  # WhatsApp is not set up in tests
    seated = await client.post(f"/v1/reservations/waitlist/{a['id']}/seat", json={"table": "2"}, headers=owner)
    assert seated.status_code == 200 and seated.json()["status"] == "seated" and seated.json()["table_number"] == "2"
    assert seated.json()["warnings"]  # the walk-in at table 2 still holds it
    gone = await client.post(f"/v1/reservations/waitlist/{a['id']}/remove", headers=owner)
    assert gone.status_code == 409
    no_table = await client.post(f"/v1/reservations/waitlist/{b['id']}/seat", json={"table": "99"}, headers=owner)
    assert no_table.status_code == 400


@pytest.mark.asyncio
async def test_guest_links_and_the_public_waitlist(client, world):
    await _setup(client, world)
    day = later()
    booked = (await client.post("/v1/public/reservations", json=guest("g", at(day, 13)))).json()
    token = booked["token"]
    view = await client.get(f"/v1/public/reservations/manage/{token}")
    assert view.status_code == 200 and view.json()["restaurant"]["slug"] == SLUG and "phone" not in view.json()
    assert (await client.get(f"/v1/public/reservations/manage/{token[:-1]}x")).status_code == 404
    assert (await client.get(f"/v1/public/waitlist/{token}")).status_code == 404  # a booking link is not a waitlist link
    cancelled = await client.post(f"/v1/public/reservations/manage/{token}/cancel")
    assert cancelled.json()["status"] == "cancelled"
    assert (await client.post(f"/v1/public/reservations/manage/{token}/cancel")).status_code == 409
    join = {"cafe_slug": SLUG, "client_ref": "join-12345", "name": "Neha", "phone": "9876500041", "party_size": 3}
    assert (await client.post("/v1/public/waitlist", json=join)).status_code == 404  # not offered yet
    await client.put("/v1/reservations/settings", json={"waitlist_online": True}, headers=bearer(world["owner_a"]))
    joined = await client.post("/v1/public/waitlist", json=join)
    assert joined.status_code == 200, joined.text
    status = (await client.get(f"/v1/public/waitlist/{joined.json()['token']}")).json()
    assert status["position"] == 1 and status["estimated_wait_minutes"] == 0 and status["status"] == "waiting"
    twice = await client.post("/v1/public/waitlist", json={**join, "client_ref": "join-67890"})
    assert twice.status_code == 400  # already in the queue
    left = await client.post(f"/v1/public/waitlist/{joined.json()['token']}/cancel")
    assert left.json()["status"] == "left"
    info = (await client.get("/v1/public/reservations/info", params={"cafe_slug": SLUG})).json()
    assert info["enabled"] and info["waitlist_online"]


@pytest.mark.asyncio
async def test_platform_mock_is_retry_safe_and_cancels(client, world):
    await _setup(client, world)
    owner = bearer(world["owner_a"])
    day = later()
    msg = {"id": "EXT-1", "guest": {"name": "Kabir", "phone": "+91 98765 00051"}, "covers": 4, "time": at(day, 20).isoformat(), "note": "window"}
    first = await client.post("/v1/reservations/channels/mock/ingest", json=msg, headers=owner)
    assert first.status_code == 200 and first.json()["created"] and first.json()["booking"]["source"] == "mock", first.text
    again = await client.post("/v1/reservations/channels/mock/ingest", json=msg, headers=owner)
    assert again.json()["created"] is False
    gone = await client.post("/v1/reservations/channels/mock/ingest", json={**msg, "status": "cancelled"}, headers=owner)
    assert gone.json()["booking"]["status"] == "cancelled"
    assert (await client.post("/v1/reservations/channels/nope/ingest", json=msg, headers=owner)).status_code == 400
    assert (await client.post("/v1/reservations/channels/mock/ingest", json={"id": "x"}, headers=owner)).status_code == 400


@pytest.mark.asyncio
async def test_permissions_plan_and_tenants(client, world):
    await _setup(client, world)
    db, owner = world["db"], bearer(world["owner_a"])
    day = later()
    r = (await client.post("/v1/reservations", json={"client_ref": "ten-1", "name": "A", "party_size": 2, "start_at": at(day, 13).isoformat()}, headers=owner)).json()
    cook = await add_staff(client, world, "cook@alpha.com", ["orders"])
    host = await add_staff(client, world, "host@alpha.com", ["tables"])
    assert (await client.get("/v1/reservations", headers=bearer(cook))).status_code == 403
    assert (await client.get("/v1/reservations", params={"date": day.isoformat()}, headers=bearer(host))).status_code == 200
    assert (await client.post(f"/v1/reservations/{r['id']}/seat", headers=bearer(host))).status_code == 200
    assert (await client.put("/v1/reservations/settings", json={"online": False}, headers=bearer(host))).status_code == 403
    # Another restaurant sees none of it.
    other = bearer(world["owner_b"])
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.reservations": True}})
    listing = (await client.get("/v1/reservations", params={"date": day.isoformat()}, headers=other)).json()
    assert listing["items"] == []
    assert (await client.post(f"/v1/reservations/{r['id']}/complete", headers=other)).status_code == 404
    # Off the plan: 402 for staff screens, and the booking link says no.
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.reservations": False}})
    invalidate_entitlements()
    assert (await client.get("/v1/reservations", headers=owner)).status_code == 402
    assert (await client.get("/v1/public/reservations/info", params={"cafe_slug": SLUG})).json()["enabled"] is False
    assert (await client.post("/v1/public/reservations", json=guest("p", at(day, 14)))).status_code == 404
