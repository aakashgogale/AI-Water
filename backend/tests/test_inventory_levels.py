"""
M5c PR 1: inventory levels (portions / Smart Simple / Full), key-ingredient suggestions, the setup wizard status,
and Smart Simple deducting key ingredients through the same ledger.
"""
import pytest

from app.database import INDEX_SPECS, _ensure_index
from app.modules.inventory import service, setup
from app.modules.platform.entitlements import invalidate_entitlements
from tests.conftest import bearer
from tests.test_staff_permissions import add_staff


def test_menu_points_to_costly_ingredients_first():
    menu = [{"name": "Paneer Butter Masala"}, {"name": "Paneer Tikka"}, {"name": "Chicken Biryani"}, {"name": "Masala Chai"},
            {"name": "Mutton Rogan Josh"}]
    ranked = setup.match_menu(menu)
    names = [r["name"] for r in ranked]
    assert names.index("Paneer") < names.index("Mutton") < names.index("Milk")  # dishes × price: 2 × ₹400 beats 1 × ₹750
    paneer = next(r for r in ranked if r["name"] == "Paneer")
    assert paneer["dish_count"] == 2 and "Paneer Tikka" in paneer["dishes"] and "₹400/kg" in paneer["reason"]
    assert "Prawns" not in names


async def _setup(client, world):
    db = world["db"]
    for spec in INDEX_SPECS:
        if spec[0] in ("ingredients", "recipes", "stock_movements"):
            await _ensure_index(db, spec)
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.inventory_advanced": True}})
    invalidate_entitlements()


@pytest.mark.asyncio
async def test_smart_simple_setup_and_deduction(client, world):
    await _setup(client, world)
    db, owner = world["db"], bearer(world["owner_a"])
    status = (await client.get("/v1/inventory/setup", headers=owner)).json()
    assert status["level"] == "simple" and not status["steps"][0]["done"]
    assert (await client.get("/v1/inventory/ingredients", headers=owner)).status_code == 409  # pick a level first
    assert (await client.put("/v1/inventory/settings", json={"mode": "smart"}, headers=owner)).json()["mode"] == "smart"
    names = [s["name"] for s in (await client.get("/v1/inventory/setup/suggestions", headers=owner)).json()]
    assert "Milk" in names and "Coffee" in names  # the sample menu is a café
    body = {"items": [{"name": "Milk", "base": "ml", "category": "Dairy"}, {"name": "Coffee", "base": "g"}]}
    first = (await client.post("/v1/inventory/setup/key-ingredients", json=body, headers=owner)).json()
    again = (await client.post("/v1/inventory/setup/key-ingredients", json=body, headers=owner)).json()
    assert [i["name"] for i in first] == ["Coffee", "Milk"] and [i["id"] for i in again] == [i["id"] for i in first]
    sugar = (await client.post("/v1/inventory/ingredients", json={"name": "Sugar", "base": "g"}, headers=owner)).json()
    assert sugar["key"] is True  # added on Smart Simple: tracked
    await client.patch(f"/v1/inventory/ingredients/{sugar['id']}", json={"key": False}, headers=owner)
    keyed = (await client.get("/v1/inventory/ingredients", params={"key_only": True}, headers=owner)).json()
    assert [i["name"] for i in keyed] == ["Coffee", "Milk"]
    milk = next(i for i in first if i["name"] == "Milk")
    dish = str((await db.menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"}))["_id"])
    assert (await client.put(f"/v1/inventory/recipes/item:{dish}", json={"lines": [{"ingredient_id": milk["id"], "quantity": "200", "unit": "ml"}]},
                             headers=owner)).status_code == 200
    await client.post(f"/v1/inventory/ingredients/{milk['id']}/purchase", json={"quantity": "5", "unit": "l", "total_paise": 30_000, "client_ref": "buy-milk-1"},
                      headers=owner)
    res = await client.post("/v1/pos/orders", json={"order_type": "takeaway", "items": [{"id": dish, "quantity": 2}]}, headers=bearer(world["staff_a"]))
    await service.reconcile_order(db, res.json()["id"])
    await service.reconcile_order(db, res.json()["id"])
    rows = {r["name"]: r for r in (await client.get("/v1/inventory/ingredients", headers=owner)).json()}
    assert rows["Milk"]["on_hand_milli"] == 5_000_000 - 400_000  # 2 × 200 ml, once
    assert world["cafe_a"] in await service.advanced_cafes(db)  # the sweeper covers Smart Simple too
    steps = {s["key"]: s for s in (await client.get("/v1/inventory/setup", headers=owner)).json()["steps"]}
    assert all(s["done"] for s in steps.values()) and steps["ingredients"]["count"] == 2
    # Moving up to Full keeps everything; back to portions stops deducting but keeps the data.
    await client.put("/v1/inventory/settings", json={"mode": "advanced"}, headers=owner)
    assert len((await client.get("/v1/inventory/ingredients", headers=owner)).json()) == 3
    await client.put("/v1/inventory/settings", json={"mode": "simple"}, headers=owner)
    assert await db.ingredients.count_documents({"cafe_id": world["cafe_a"]}) == 3


@pytest.mark.asyncio
async def test_setup_rules(client, world):
    await _setup(client, world)
    owner = bearer(world["owner_a"])
    await client.put("/v1/inventory/settings", json={"mode": "smart"}, headers=owner)
    store = await add_staff(client, world, "store@alpha.com", ["inventory"])
    assert (await client.get("/v1/inventory/setup", headers=bearer(store))).status_code == 200
    assert (await client.get("/v1/inventory/setup/suggestions", headers=bearer(store))).status_code == 403
    assert (await client.post("/v1/inventory/setup/key-ingredients", json={"items": [{"name": "Milk"}]}, headers=bearer(store))).status_code == 403
    assert (await client.put("/v1/inventory/settings", json={"mode": "everything"}, headers=owner)).status_code == 422
    await client.post("/v1/inventory/setup/key-ingredients", json={"items": [{"name": "Paneer"}]}, headers=owner)
    other = bearer(world["owner_b"])
    await client.put("/v1/inventory/settings", json={"mode": "smart"}, headers=other)
    assert (await client.get("/v1/inventory/ingredients", headers=other)).json() == []
