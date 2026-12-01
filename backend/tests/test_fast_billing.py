"""
M2 fast counter billing: item short codes (unique per restaurant, never shown to diners), auto-assigning them,
POS favourites, and the feature flag that switches it on or off per restaurant.
"""
import pytest

from app.core import flags
from app.database import INDEX_SPECS, _ensure_index
from tests.conftest import bearer
from tests.test_staff_permissions import add_staff


@pytest.fixture(autouse=True)
def fresh_flags():
    flags.invalidate()
    yield
    flags.invalidate()


async def _indexes(db):
    """The menu indexes mongomock can build (it mishandles the partial compound short-code index; that one is
    proven on a real replica set in tests/integration)."""
    for spec in INDEX_SPECS:
        if spec[0] == "menu_items" and ("short_code", 1) not in spec[1]:
            await _ensure_index(db, spec)


async def _dish(db, cafe_id, name="Classic Cold Coffee"):
    return str((await db.menu_items.find_one({"cafe_id": cafe_id, "name": name}))["_id"])


@pytest.mark.asyncio
async def test_owner_sets_a_short_code_and_diners_never_see_it(client, world):
    db, owner = world["db"], world["owner_a"]
    await _indexes(db)
    dish = await _dish(db, world["cafe_a"])
    res = await client.patch(f"/v1/menu/items/{dish}", json={"short_code": " pt ", "pos_favourite": True}, headers=bearer(owner))
    assert res.status_code == 200, res.text
    assert res.json()["short_code"] == "PT" and res.json()["pos_favourite"] is True

    panel = (await client.get("/v1/admin/menu", headers=bearer(owner))).json()
    assert next(i for i in panel["items"] if i["id"] == dish)["short_code"] == "PT"
    public = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    item = next(i for i in public["items"] if i["id"] == dish)
    assert "short_code" not in item and "pos_favourite" not in item

    cleared = await client.patch(f"/v1/menu/items/{dish}", json={"short_code": ""}, headers=bearer(owner))
    assert cleared.status_code == 200 and cleared.json()["short_code"] is None


@pytest.mark.asyncio
async def test_a_short_code_is_unique_within_a_restaurant_only(client, world):
    db = world["db"]
    await _indexes(db)
    a1 = await _dish(db, world["cafe_a"])
    a2 = await _dish(db, world["cafe_a"], "Masala French Fries")
    b1 = await _dish(db, world["cafe_b"])
    assert (await client.patch(f"/v1/menu/items/{a1}", json={"short_code": "12"}, headers=bearer(world["owner_a"]))).status_code == 200
    taken = await client.patch(f"/v1/menu/items/{a2}", json={"short_code": "12"}, headers=bearer(world["owner_a"]))
    assert taken.status_code == 409 and "already used" in taken.json()["detail"]
    # Another restaurant can use the same code.
    assert (await client.patch(f"/v1/menu/items/{b1}", json={"short_code": "12"}, headers=bearer(world["owner_b"]))).status_code == 200
    bad = await client.patch(f"/v1/menu/items/{a2}", json={"short_code": "12-A!"}, headers=bearer(world["owner_a"]))
    assert bad.status_code == 422


@pytest.mark.asyncio
async def test_auto_assign_only_fills_dishes_without_a_code(client, world):
    db, owner, cafe = world["db"], world["owner_a"], world["cafe_a"]
    await _indexes(db)
    kept = await _dish(db, cafe)
    await client.patch(f"/v1/menu/items/{kept}", json={"short_code": "1"}, headers=bearer(owner))
    total = await db.menu_items.count_documents({"cafe_id": cafe})

    res = await client.post("/v1/menu/short-codes/auto", headers=bearer(owner))
    assert res.status_code == 200, res.text
    assert res.json() == {"assigned": total - 1, "dishes_with_codes": total}
    codes = [i["short_code"] async for i in db.menu_items.find({"cafe_id": cafe})]
    assert len(set(codes)) == total and "1" in codes
    assert (await db.menu_items.find_one({"_id": (await db.menu_items.find_one({"short_code": "1", "cafe_id": cafe}))["_id"]}))["_id"].__str__() == kept
    # Running it again changes nothing; other restaurants are untouched.
    assert (await client.post("/v1/menu/short-codes/auto", headers=bearer(owner))).json()["assigned"] == 0
    assert await db.menu_items.count_documents({"cafe_id": world["cafe_b"], "short_code": {"$type": "string"}}) == 0


@pytest.mark.asyncio
async def test_staff_who_may_only_mark_dishes_sold_out_cannot_change_codes(client, world):
    db = world["db"]
    cashier = await add_staff(client, world, "cashier@alpha.com", ["new_order", "menu_availability"])
    dish = await _dish(db, world["cafe_a"])
    assert (await client.patch(f"/v1/menu/items/{dish}", json={"short_code": "9"}, headers=bearer(cashier))).status_code == 403
    assert (await client.post("/v1/menu/short-codes/auto", headers=bearer(cashier))).status_code == 403
    # ...but can still mark the dish sold out, as before.
    assert (await client.patch(f"/v1/menu/items/{dish}", json={"is_available": False}, headers=bearer(cashier))).status_code == 200


@pytest.mark.asyncio
async def test_plan_without_fast_billing_cannot_auto_assign(client, world):
    db = world["db"]
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.pos_fast_billing": False}})
    from app.modules.platform.entitlements import invalidate_entitlements

    invalidate_entitlements()
    res = await client.post("/v1/menu/short-codes/auto", headers=bearer(world["owner_a"]))
    assert res.status_code == 402 and res.headers.get("X-Plan-Limit") == "pos_fast_billing"


@pytest.mark.asyncio
async def test_platform_admin_switches_fast_billing_off_for_one_restaurant(client, world):
    owner_a, owner_b, admin = world["owner_a"], world["owner_b"], world["admin"]
    assert (await client.get("/v1/flags", headers=bearer(owner_a))).json()["pos.fast_billing"] is True  # on by default

    res = await client.put("/v1/admin/flags/pos.fast_billing", json={"cafes_off": [world["cafe_a"]]}, headers=bearer(admin))
    assert res.status_code == 200, res.text
    assert (await client.get("/v1/flags", headers=bearer(owner_a))).json()["pos.fast_billing"] is False
    assert (await client.get("/v1/flags", headers=bearer(owner_b))).json()["pos.fast_billing"] is True
    listed = (await client.get("/v1/admin/flags", headers=bearer(admin))).json()
    assert next(f for f in listed if f["key"] == "pos.fast_billing")["cafes_off"] == [world["cafe_a"]]
    assert await world["db"].audit_logs.count_documents({"action": "flag.updated"}) == 1

    # Restaurants cannot change flags; unknown flags are refused.
    assert (await client.put("/v1/admin/flags/pos.fast_billing", json={"enabled": True}, headers=bearer(owner_a))).status_code == 403
    assert (await client.put("/v1/admin/flags/nope", json={"enabled": True}, headers=bearer(admin))).status_code == 404


def test_percentage_rollout_is_stable_per_restaurant():
    override = {"percent": 30}
    picks = [flags.decide("pos.fast_billing", f"cafe{i}", override) for i in range(1000)]
    assert 230 < sum(picks) < 370  # about 30%
    assert picks == [flags.decide("pos.fast_billing", f"cafe{i}", override) for i in range(1000)]  # never flickers
