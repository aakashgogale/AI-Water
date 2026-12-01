"""
M10: station kitchen screens (each station sees and bumps only its dishes; the order follows its stations), bump
times, and captain mode (assigned tables, held courses that print and show only when fired).
"""
import pytest

from app.core import flags
from app.modules.platform.entitlements import invalidate_entitlements
from tests.conftest import bearer
from tests.test_printing import _pair, _printer
from tests.test_staff_permissions import add_staff


@pytest.fixture(autouse=True)
def fresh():
    flags.invalidate()
    invalidate_entitlements()
    yield
    flags.invalidate()
    invalidate_entitlements()


async def _plan(db, **ent):
    await db.plans.update_one({"key": "free"}, {"$set": {f"entitlements.{k}": v for k, v in ent.items()}})
    invalidate_entitlements()


async def _stations(client, world, with_printers=False):
    owner = world["owner_a"]
    printer = None
    if with_printers:
        agent_id, agent = await _pair(client, owner)
        printer = (await _printer(client, owner, agent_id))["id"]
    bar = (await client.post("/v1/printing/stations", json={"name": "Bar", "categories": ["Beverages & Brews"], "printer_id": printer},
                             headers=bearer(owner))).json()
    kitchen = (await client.post("/v1/printing/stations", json={"name": "Kitchen", "is_default": True, "printer_id": printer},
                                 headers=bearer(owner))).json()
    return bar["id"], kitchen["id"], (agent if with_printers else None)


async def _dish(db, cafe, name):
    return str((await db.menu_items.find_one({"cafe_id": cafe, "name": name}))["_id"])


async def _pos(client, world, user, lines, **extra):
    body = {"order_type": "takeaway", "items": lines, **extra}
    res = await client.post("/v1/pos/orders", json=body, headers=bearer(user))
    assert res.status_code == 200, res.text
    return res.json()


@pytest.mark.asyncio
async def test_each_station_sees_only_its_dishes_and_the_order_follows_its_stations(client, world):
    db, staff, cafe = world["db"], world["staff_a"], world["cafe_a"]
    await _plan(db, kds_stations=True)
    bar, kitchen, _ = await _stations(client, world)
    order = await _pos(client, world, staff, [{"id": await _dish(db, cafe, "Classic Cold Coffee")},
                                              {"id": await _dish(db, cafe, "Masala French Fries"), "quantity": 2}])

    listed = (await client.get("/v1/kds/stations", headers=bearer(staff))).json()
    assert {s["name"] for s in listed} == {"Bar", "Kitchen"}
    bar_board = (await client.get("/v1/kds/board", params={"station_id": bar}, headers=bearer(staff))).json()
    kitchen_board = (await client.get("/v1/kds/board", params={"station_id": kitchen}, headers=bearer(staff))).json()
    assert [l["name"] for t in bar_board["tickets"] for l in t["lines"]] == ["Classic Cold Coffee"]
    assert [(l["name"], l["quantity"]) for t in kitchen_board["tickets"] for l in t["lines"]] == [("Masala French Fries", 2)]

    bump = lambda sid, to: client.post(f"/v1/kds/orders/{order['id']}/bump", json={"station_id": sid, "status": to}, headers=bearer(staff))
    assert (await bump(bar, "ready")).json()["order_status"] == "preparing"  # the kitchen is still cooking
    again = await bump(bar, "ready")
    assert again.status_code == 200 and again.json()["station_status"][bar] == "ready"  # a double tap is harmless
    assert (await bump(kitchen, "preparing")).json()["station_status"][kitchen] == "preparing"
    done = (await bump(kitchen, "ready")).json()
    assert done["order_status"] == "ready"  # every station finished: the order is ready for the pass
    assert await db.events.count_documents({"event_type": "kds.bumped"}) >= 3
    assert await db.events.count_documents({"event_type": "order.status_changed", "data.to_status": "ready"}) == 1

    stats = (await client.get("/v1/kds/stats", headers=bearer(staff))).json()
    assert {s["name"] for s in stats} == {"Bar", "Kitchen"} and all(s["tickets"] == 1 for s in stats)


@pytest.mark.asyncio
async def test_without_stations_the_whole_kitchen_is_one_screen_and_a_new_qr_order_starts_preparing(client, world):
    db, staff = world["db"], world["staff_a"]
    await _plan(db, kds_stations=True)
    from tests.test_staff_permissions import an_order

    qr = await an_order(client, world)
    from bson import ObjectId

    assert (await db.orders.find_one({"_id": ObjectId(qr["id"])}))["order_status"] == "new"  # waiting to be accepted
    [only] = (await client.get("/v1/kds/stations", headers=bearer(staff))).json()
    res = await client.post(f"/v1/kds/orders/{qr['id']}/bump", json={"station_id": only["id"], "status": "preparing"}, headers=bearer(staff))
    assert res.status_code == 200 and res.json()["order_status"] == "preparing"  # starting it accepts the order


@pytest.mark.asyncio
async def test_held_courses_stay_off_the_kot_and_screens_until_fired(client, world):
    db, staff, cafe = world["db"], world["staff_a"], world["cafe_a"]
    await _plan(db, kds_stations=True, captain_mode=True)
    bar, kitchen, agent = await _stations(client, world, with_printers=True)
    from app.modules.printing import service as printing

    order = await _pos(client, world, staff, [
        {"id": await _dish(db, cafe, "Masala French Fries"), "course": 1},
        {"id": await _dish(db, cafe, "Signature Crispy Burger"), "course": 2, "hold": True},
    ], order_type="dine_in", table_number="1")
    saved = await db.orders.find_one({"order_no": order["order_no"]})
    assert [i.get("held", False) for i in saved["items"]] == [False, True]
    assert saved["total_paise"] == order["total_paise"]  # held dishes are on the bill all the same

    await printing.handle_order(db, cafe, order["id"])  # the KOT for what is fired now
    kots = await db.print_jobs.find({"order_id": order["id"], "kind": "kot"}).to_list(10)
    assert [k["doc"]["items"][0]["name"] for k in kots] == ["Masala French Fries"]
    kitchen_board = (await client.get("/v1/kds/board", params={"station_id": kitchen}, headers=bearer(staff))).json()
    [ticket] = kitchen_board["tickets"]
    assert [l["name"] for l in ticket["lines"]] == ["Masala French Fries"] and ticket["held_lines"] == 1

    # Fries done: the order is NOT ready while the mains are still held.
    await client.post(f"/v1/kds/orders/{order['id']}/bump", json={"station_id": kitchen, "status": "ready"}, headers=bearer(staff))
    assert (await db.orders.find_one({"order_no": order["order_no"]}))["order_status"] == "preparing"

    fired = await client.post(f"/v1/kds/orders/{order['id']}/fire", json={"course": 2}, headers=bearer(staff))
    assert fired.status_code == 200 and fired.json() == {"fired": 1, "round": 1, "still_held": 0}
    kots = await db.print_jobs.find({"order_id": order["id"], "kind": "kot"}).sort("created_at", 1).to_list(10)
    assert [k["doc"]["items"][0]["name"] for k in kots] == ["Masala French Fries", "Signature Crispy Burger"]
    assert "fire 2" in kots[1]["doc"]["station"]
    assert (await client.post(f"/v1/kds/orders/{order['id']}/fire", json={}, headers=bearer(staff))).status_code == 409


@pytest.mark.asyncio
async def test_a_captain_orders_only_for_their_tables(client, world):
    db, cafe = world["db"], world["cafe_a"]
    await _plan(db, captain_mode=True)
    captain = await add_staff(client, world, "captain@alpha.com", ["captain"])
    res = await client.patch(f"/v1/admin/staff/{captain['id']}", json={"assigned_tables": [" 1", "3", "1"]}, headers=bearer(world["owner_a"]))
    assert res.status_code == 200 and res.json()["assigned_tables"] == ["1", "3"]
    coffee = {"id": await _dish(db, cafe, "Classic Cold Coffee")}

    mine = await client.post("/v1/pos/orders", json={"order_type": "dine_in", "table_number": "1", "items": [coffee]}, headers=bearer(captain))
    assert mine.status_code == 200, mine.text
    other = await client.post("/v1/pos/orders", json={"order_type": "dine_in", "table_number": "2", "items": [coffee]}, headers=bearer(captain))
    assert other.status_code == 403 and "not one of your tables" in other.json()["detail"]
    parcel = await client.post("/v1/pos/orders", json={"order_type": "takeaway", "items": [coffee]}, headers=bearer(captain))
    assert parcel.status_code == 403
    # Captains see the floor, but the kitchen screens are for the kitchen.
    assert (await client.get("/v1/admin/tables/live", headers=bearer(captain))).status_code == 200
    assert (await client.get("/v1/kds/stations", headers=bearer(captain))).status_code == 403
    assert (await client.post("/v1/floor/tables/2/settle", json={"payments": [{"method": "cash", "amount_paise": 100}]},
                              headers=bearer(captain))).status_code == 403


@pytest.mark.asyncio
async def test_plans_flags_and_tenants(client, world):
    db, staff, cafe = world["db"], world["staff_a"], world["cafe_a"]
    # Plan without the features: locked with an upgrade hint.
    res = await client.get("/v1/kds/stations", headers=bearer(staff))
    assert res.status_code == 402 and res.headers["X-Plan-Limit"] == "kds_stations"
    held = await client.post("/v1/pos/orders", json={"order_type": "takeaway",
                             "items": [{"id": await _dish(db, cafe, "Classic Cold Coffee"), "hold": True}]}, headers=bearer(staff))
    assert held.status_code == 402
    # Switched off by the platform: hidden.
    await _plan(db, kds_stations=True)
    await flags.set_flag(db, "kds.stations", cafes_off=[cafe])
    assert (await client.get("/v1/kds/stations", headers=bearer(staff))).status_code == 404
    await flags.set_flag(db, "kds.stations", cafes_off=[])
    # Another restaurant cannot bump this restaurant's order.
    order = await _pos(client, world, staff, [{"id": await _dish(db, cafe, "Classic Cold Coffee")}])
    [station] = (await client.get("/v1/kds/stations", headers=bearer(world["owner_b"]))).json()
    res = await client.post(f"/v1/kds/orders/{order['id']}/bump", json={"station_id": station["id"], "status": "ready"},
                            headers=bearer(world["owner_b"]))
    assert res.status_code == 404
