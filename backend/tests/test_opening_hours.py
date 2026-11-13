from datetime import datetime, timedelta, timezone

import pytest

from app.modules.cafes import hours as hours_mod
from app.modules.cafes.hours import ordering_state, slot_open
from app.timeutil import IST
from tests.conftest import bearer


def ist(y, mo, d, h, mi=0):
    return datetime(y, mo, d, h, mi, tzinfo=IST)


# 2026-11-09 is a Monday.
MON = (2026, 11, 9)


def cafe(**hours):
    return {"is_accepting_orders": True, "ordering_hours": {"enabled": True, "open": "10:00", "close": "23:00", **hours}}


def test_day_hours_open_closed_and_messages():
    s = ordering_state(cafe(), ist(*MON, 9, 30))
    assert s["open"] is False and s["reason"] == "closed"
    assert s["message"] == "We're closed right now. Ordering opens at 10:00 am."
    s = ordering_state(cafe(), ist(*MON, 12))
    assert s["open"] is True and s["closes_at"] == ist(*MON, 23)
    s = ordering_state(cafe(), ist(*MON, 23, 5))
    assert s["open"] is False and "tomorrow at 10:00 am" in s["message"]


def test_overnight_hours_and_days_off():
    late = cafe(open="18:00", close="02:00")
    assert ordering_state(late, ist(2026, 11, 10, 1, 30))["open"] is True       # Monday's shift, after midnight
    s = ordering_state(late, ist(2026, 11, 10, 3))
    assert s["open"] is False and s["message"].endswith("opens at 6:00 pm.")
    off_monday = cafe(closed_days=[0])
    s = ordering_state(off_monday, ist(*MON, 12))
    assert s["open"] is False and "tomorrow at 10:00 am" in s["message"]
    weekend_off = cafe(closed_days=[5, 6])
    s = ordering_state(weekend_off, ist(2026, 11, 13, 23, 30))                    # Friday night
    assert "on Monday at 10:00 am" in s["message"]


def test_manual_pause_and_hours_off():
    paused = {**cafe(), "is_accepting_orders": False}
    s = ordering_state(paused, ist(*MON, 12))
    assert s["open"] is False and s["reason"] == "paused"
    assert ordering_state({"is_accepting_orders": True}, ist(*MON, 3))["open"] is True  # hours not used: always open


def test_time_slots():
    breakfast = {"start": "07:00", "end": "11:30"}
    assert slot_open(breakfast, ist(*MON, 8)) and not slot_open(breakfast, ist(*MON, 11, 30)) and not slot_open(breakfast, ist(*MON, 21))
    late = {"start": "22:00", "end": "02:00"}
    assert slot_open(late, ist(*MON, 23)) and slot_open(late, ist(*MON, 1)) and not slot_open(late, ist(*MON, 12))
    assert slot_open(None, ist(*MON, 3))


def freeze(monkeypatch, when):
    monkeypatch.setattr(hours_mod, "utcnow", lambda: when.astimezone(timezone.utc))


async def _item(db, cafe_id, name="Classic Cold Coffee"):
    return str((await db.menu_items.find_one({"cafe_id": cafe_id, "name": name}))["_id"])


def order_body(item):
    return {"cafe_slug": "cafe-alpha", "table_number": "2", "guest_name": "Ravi", "items": [{"id": item}], "payment_method": "counter"}


@pytest.mark.asyncio
async def test_opening_hours_close_ordering_but_not_the_counter(client, world, monkeypatch):
    db = world["db"]
    item = await _item(db, world["cafe_a"])
    res = await client.patch("/v1/cafes/settings", json={"ordering_hours": {"enabled": True, "open": "10:00", "close": "23:00", "closed_days": []}},
                             headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    assert res.json()["opening_time"] == "10:00 AM" and res.json()["closing_time"] == "11:00 PM"   # display text kept in step
    staff = await client.patch("/v1/cafes/settings", json={"ordering_hours": {"enabled": False}}, headers=bearer(world["staff_a"]))
    assert staff.status_code == 403
    bad = await client.patch("/v1/cafes/settings", json={"ordering_hours": {"enabled": True, "open": "25:00", "close": "23:00"}},
                             headers=bearer(world["owner_a"]))
    assert bad.status_code == 422

    freeze(monkeypatch, ist(*MON, 8))   # before opening
    me = (await client.get("/v1/cafes/me", headers=bearer(world["staff_a"]))).json()
    assert me["ordering_state"]["open"] is False and me["is_accepting_orders"] is True   # the manual switch is untouched
    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert menu["is_accepting_orders"] is False and "opens at 10:00 am" in menu["ordering"]["message"]
    closed = await client.post("/v1/public/orders", json=order_body(item))
    assert closed.status_code == 403 and "opens at 10:00 am" in closed.json()["detail"]
    # Staff can still take a counter order while the diner menu is closed.
    pos = await client.post("/v1/pos/orders", json={"order_type": "takeaway", "items": [{"id": item}]}, headers=bearer(world["staff_a"]))
    assert pos.status_code == 200, pos.text

    freeze(monkeypatch, ist(*MON, 13))  # open
    assert (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()["ordering"]["open"] is True
    assert (await client.post("/v1/public/orders", json=order_body(item))).status_code == 200


@pytest.mark.asyncio
async def test_breakfast_section_only_in_its_time_slot(client, world, monkeypatch):
    db = world["db"]
    section = await db.menu_categories.find_one({"cafe_id": world["cafe_a"], "name": "Quick Bites & Snacks"})
    fries = await _item(db, world["cafe_a"], "Masala French Fries")
    res = await client.patch(f"/v1/admin/menu/categories/{section['_id']}", json={"time_slot": {"start": "07:00", "end": "11:30"}},
                             headers=bearer(world["owner_a"]))
    assert res.status_code == 200 and res.json()["time_slot"] == {"start": "07:00", "end": "11:30"}

    freeze(monkeypatch, ist(*MON, 20))  # evening: outside the slot
    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert "Masala French Fries" not in {i["name"] for i in menu["items"]}
    assert "Quick Bites & Snacks" not in {c["name"] for c in menu["categories"]}
    assert "Classic Cold Coffee" in {i["name"] for i in menu["items"]}       # other sections unaffected
    blocked = await client.post("/v1/public/orders", json=order_body(fries))
    assert blocked.status_code == 400 and "served only 7:00 am – 11:30 am" in blocked.json()["detail"]
    pos = await client.post("/v1/pos/quote", json={"items": [{"id": fries}]}, headers=bearer(world["staff_a"]))
    assert pos.status_code == 400

    freeze(monkeypatch, ist(*MON, 9))   # morning: inside the slot
    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert "Masala French Fries" in {i["name"] for i in menu["items"]}
    assert (await client.post("/v1/public/orders", json=order_body(fries))).status_code == 200

    cleared = await client.patch(f"/v1/admin/menu/categories/{section['_id']}", json={"time_slot": None}, headers=bearer(world["owner_a"]))
    assert cleared.status_code == 200 and cleared.json()["time_slot"] is None
    freeze(monkeypatch, ist(*MON, 20))
    assert (await client.post("/v1/public/orders", json=order_body(fries))).status_code == 200   # all day again
