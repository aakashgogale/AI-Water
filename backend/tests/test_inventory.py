"""
M5 advanced inventory: units, multi-stage recipes, the stock ledger with idempotent automatic deduction (duplicates,
cancellations, dishes taken off), purchases with moving-average cost, counts, wastage, rebuild, costs, and the rules
(permissions, plan, mode, tenants).
"""
import random
from fractions import Fraction

import pytest
from bson import ObjectId

from app.core import flags
from app.database import INDEX_SPECS, _ensure_index
from app.modules.inventory import recipes as rcp
from app.modules.inventory import service
from app.modules.inventory.units import UnitError, show, to_milli
from app.modules.platform.entitlements import invalidate_entitlements
from tests.conftest import bearer
from tests.test_staff_permissions import add_staff


# --------------------------------------------------------------------------- pure maths

def test_units_convert_to_integer_thousandths():
    assert to_milli("2.5", "kg", "g") == 2_500_000
    assert to_milli("750", "ml", "ml") == 750_000
    assert to_milli("1", "dozen", "pcs") == 12_000
    assert to_milli("0.5", "pcs", "pcs") == 500
    assert to_milli("2", "pack", "g", pack_milli=500_000) == 1_000_000
    for bad in (("2", "kg", "ml"), ("x", "g", "g"), ("1", "pack", "g"), ("1", "furlong", "g")):
        with pytest.raises(UnitError):
            to_milli(*bad[:3])
    assert show(2_500_000, "g") == "2.5 kg" and show(750_000, "g") == "750 g" and show(1_500, "pcs") == "1.5 pcs"


RECIPES = {
    # A prep: one batch of coffee base (500 ml) takes 50 g of coffee, plus 10% wastage.
    "prep:base": {"lines": [{"ingredient_id": "coffee", "qty_milli": 50_000}], "yield_milli": 500_000, "wastage_bp": 1000},
    "item:cc": {"lines": [{"ingredient_id": "base", "qty_milli": 100_000}, {"ingredient_id": "milk", "qty_milli": 200_000},
                          {"ingredient_id": "sugar", "qty_milli": 10_000}]},
    "variant:cc:large": {"lines": [{"ingredient_id": "base", "qty_milli": 150_000}, {"ingredient_id": "milk", "qty_milli": 300_000}]},
    "addon:cc:cream": {"lines": [{"ingredient_id": "cream", "qty_milli": 30_000}]},
    "item:fries": {"lines": [{"ingredient_id": "potato", "qty_milli": 150_000}]},
}


def test_multi_stage_recipe_with_yield_and_wastage():
    # One cold coffee: 100 ml of base = 1/5 batch -> 50 g x 1/5 x 1.10 = 11 g of coffee.
    assert rcp.dish_needs(RECIPES, "cc") == {"coffee": 11_000, "milk": 200_000, "sugar": 10_000}
    # A size replaces the dish's recipe; an add-on comes on top; quantity multiplies.
    use = rcp.order_consumption([{"item_id": "cc", "variant_id": "large", "quantity": 2, "selected_add_ons": [{"id": "cream"}]}], RECIPES)
    assert use == {"coffee": 33_000, "milk": 600_000, "cream": 60_000}
    # A combo without its own recipe uses its dishes' recipes.
    combo = {"item_id": "combo1", "quantity": 1, "combo_parts": [{"item_id": "cc", "quantity": 1}, {"item_id": "fries", "quantity": 2}]}
    assert rcp.order_consumption([combo], RECIPES)["potato"] == 300_000


def test_a_recipe_that_uses_itself_is_refused():
    loop = {"prep:a": {"lines": [{"ingredient_id": "b", "qty_milli": 1}], "yield_milli": 1},
            "prep:b": {"lines": [{"ingredient_id": "a", "qty_milli": 1}], "yield_milli": 1}}
    with pytest.raises(rcp.RecipeError):
        rcp.check_cycles(loop, "prep:a")


def test_ten_thousand_orders_consume_exactly_what_their_recipes_say():
    rng = random.Random(7)
    lines, expected = [], {"coffee": Fraction(0), "milk": Fraction(0), "sugar": Fraction(0), "potato": Fraction(0)}
    for _ in range(10_000):
        cc, fries = rng.randint(0, 3), rng.randint(0, 2)
        order = [l for l in ({"item_id": "cc", "quantity": cc}, {"item_id": "fries", "quantity": fries}) if l["quantity"]]
        lines.append(order)
        expected["coffee"] += Fraction(11_000) * cc
        expected["milk"] += 200_000 * cc
        expected["sugar"] += 10_000 * cc
        expected["potato"] += 150_000 * fries
    total = {}
    for order in lines:
        for k, v in rcp.order_consumption(order, RECIPES).items():
            total[k] = total.get(k, 0) + v
    assert total == {k: int(v) for k, v in expected.items() if v}


# --------------------------------------------------------------------------- through the API

@pytest.fixture(autouse=True)
def fresh():
    flags.invalidate()
    invalidate_entitlements()
    yield
    flags.invalidate()
    invalidate_entitlements()


async def _setup(client, world, batch=False):
    """batch=None: leave the prep's batch setting to the default (new preps are made in batches)."""
    db, owner = world["db"], world["owner_a"]
    for spec in INDEX_SPECS:
        if spec[0] in ("ingredients", "recipes", "stock_movements"):
            await _ensure_index(db, spec)
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.inventory_advanced": True}})
    invalidate_entitlements()
    assert (await client.put("/v1/inventory/settings", json={"mode": "advanced"}, headers=bearer(owner))).status_code == 200
    make = lambda **b: client.post("/v1/inventory/ingredients", json=b, headers=bearer(owner))
    milk = (await make(name="Milk", base="ml", min_level="2", level_unit="l", par_level="12", )).json()
    coffee = (await make(name="Coffee beans", base="g")).json()
    sugar = (await make(name="Sugar", base="g")).json()
    base = (await make(name="Coffee base", base="ml", kind="prep")).json()
    put = lambda target, body: client.put(f"/v1/inventory/recipes/{target}", json=body, headers=bearer(owner))
    assert (await put(f"prep:{base['id']}", {"lines": [{"ingredient_id": coffee["id"], "quantity": "50", "unit": "g"}],
                                             "yield_quantity": "500", "yield_unit": "ml", "wastage_percent": "10",
                                             **({} if batch is None else {"batch": batch})})).status_code == 200
    dish = str((await db.menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"}))["_id"])
    res = await put(f"item:{dish}", {"lines": [{"ingredient_id": base["id"], "quantity": "100", "unit": "ml"},
                                               {"ingredient_id": milk["id"], "quantity": "200", "unit": "ml"},
                                               {"ingredient_id": sugar["id"], "quantity": "10", "unit": "g"}]})
    assert res.status_code == 200, res.text
    for ing, qty, unit, paid in ((milk, "10", "l", 60_000), (coffee, "1", "kg", 80_000), (sugar, "1", "kg", 5_000)):
        r = await client.post(f"/v1/inventory/ingredients/{ing['id']}/purchase",
                              json={"quantity": qty, "unit": unit, "total_paise": paid, "client_ref": f"buy-{ing['id']}"}, headers=bearer(owner))
        assert r.status_code == 200, r.text
    return {"milk": milk["id"], "coffee": coffee["id"], "sugar": sugar["id"], "dish": dish}


async def _on_hand(client, world):
    rows = (await client.get("/v1/inventory/ingredients", headers=bearer(world["owner_a"]))).json()
    return {r["name"]: r["on_hand_milli"] for r in rows}


async def _order(client, world, dish, qty):
    res = await client.post("/v1/pos/orders", json={"order_type": "takeaway", "items": [{"id": dish, "quantity": qty}]},
                            headers=bearer(world["staff_a"]))
    assert res.status_code == 200, res.text
    return res.json()["id"]


@pytest.mark.asyncio
async def test_orders_deduct_once_and_cancelling_gives_it_back(client, world):
    db = world["db"]
    ids = await _setup(client, world)
    start = await _on_hand(client, world)
    assert start == {"Milk": 10_000_000, "Coffee beans": 1_000_000, "Sugar": 1_000_000, "Coffee base": 0}

    order = await _order(client, world, ids["dish"], 2)
    for _ in range(5):  # the same change seen five times (duplicate events, the sweeper)
        await service.reconcile_order(db, order)
    now = await _on_hand(client, world)
    assert now["Milk"] == 10_000_000 - 400_000 and now["Coffee beans"] == 1_000_000 - 22_000 and now["Sugar"] == 1_000_000 - 20_000
    assert await db.stock_movements.count_documents({"ref.order_id": order}) == 3  # one per ingredient, not 15

    res = await client.post(f"/v1/orders/{order}/transition", json={"to_status": "cancelled"}, headers=bearer(world["staff_a"]))
    assert res.status_code == 200, res.text
    await service.reconcile_order(db, order)
    await service.reconcile_order(db, order)
    assert await _on_hand(client, world) == start  # everything given back, once
    assert (await client.post("/v1/inventory/rebuild", headers=bearer(world["owner_a"]))).json()["differences"] == []


@pytest.mark.asyncio
async def test_taking_a_dish_off_an_order_returns_its_share(client, world):
    db, staff = world["db"], world["staff_a"]
    ids = await _setup(client, world)
    order = await _order(client, world, ids["dish"], 3)
    await service.reconcile_order(db, order)
    res = await client.post(f"/v1/orders/{order}/unavailable", json={"lines": [{"index": 0, "quantity": 1}], "reason": "Out of milk"},
                            headers=bearer(staff))
    assert res.status_code == 200, res.text
    await service.reconcile_order(db, order)
    assert (await _on_hand(client, world))["Milk"] == 10_000_000 - 2 * 200_000


@pytest.mark.asyncio
async def test_a_missed_event_is_caught_by_the_sweeper(client, world):
    db = world["db"]
    ids = await _setup(client, world)
    order = await _order(client, world, ids["dish"], 1)  # no subscriber runs in tests: nothing deducted yet
    assert (await _on_hand(client, world))["Sugar"] == 1_000_000
    assert await service.sweep_once(db) >= 1
    assert (await _on_hand(client, world))["Sugar"] == 990_000
    assert (await db.orders.find_one({"_id": ObjectId(order)}))["inventory_synced_at"]
    await service.sweep_once(db)
    assert (await _on_hand(client, world))["Sugar"] == 990_000  # not twice


@pytest.mark.asyncio
async def test_many_orders_with_duplicate_and_out_of_order_events_match_the_ledger(client, world):
    db = world["db"]
    ids = await _setup(client, world)
    orders, cups = [], 0
    for n in range(60):
        qty = 1 + n % 3
        orders.append(await _order(client, world, ids["dish"], qty))
        cups += qty
    for order in random.Random(3).sample(orders * 3, len(orders) * 3):  # every order three times, shuffled
        await service.reconcile_order(db, order)
    assert (await _on_hand(client, world))["Milk"] == 10_000_000 - cups * 200_000
    assert await service.rebuild(db, world["cafe_a"], apply=False) == []


@pytest.mark.asyncio
async def test_purchases_counts_wastage_low_stock_and_costs(client, world):
    db, owner = world["db"], world["owner_a"]
    ids = await _setup(client, world)
    milk = await service.get_ingredient(db, world["cafe_a"], ids["milk"])
    assert milk["avg_cost_mp"] == 6_000  # Rs 600 for 10 L = 6 paise per ml
    # Same purchase sent again (retry): posted once.
    again = await client.post(f"/v1/inventory/ingredients/{ids['milk']}/purchase",
                              json={"quantity": "10", "unit": "l", "total_paise": 60_000, "client_ref": f"buy-{ids['milk']}"}, headers=bearer(owner))
    assert again.json()["on_hand_milli"] == 10_000_000
    # A dearer purchase moves the average: 10 L at 6 p + 10 L at 8 p = 7 p per ml.
    await client.post(f"/v1/inventory/ingredients/{ids['milk']}/purchase", json={"quantity": "10", "unit": "l", "total_paise": 80_000}, headers=bearer(owner))
    assert (await service.get_ingredient(db, world["cafe_a"], ids["milk"]))["avg_cost_mp"] == 7_000

    costs = (await client.get("/v1/inventory/reports/dish-costs", headers=bearer(owner))).json()
    [cc] = [c for c in costs if c["item_id"] == ids["dish"]]
    # 200 ml milk x 7 p + 11 g coffee x 80 p + 10 g sugar x 5 p = 1400 + 880 + 50
    assert cc["cost_paise"] == 2330 and cc["margin_paise"] == cc["price_paise"] - 2330

    nope = await client.post(f"/v1/inventory/ingredients/{ids['milk']}/wastage", json={"quantity": "1", "unit": "l"}, headers=bearer(owner))
    assert nope.status_code == 400  # a reason is required
    await client.post(f"/v1/inventory/ingredients/{ids['milk']}/wastage", json={"quantity": "1", "unit": "l", "reason": "Spoiled"}, headers=bearer(owner))
    counted = (await client.post(f"/v1/inventory/ingredients/{ids['milk']}/count", json={"quantity": "1.5", "unit": "l"}, headers=bearer(owner))).json()
    assert counted["ingredient"]["on_hand_milli"] == 1_500_000 and counted["variance_milli"] == 1_500_000 - 19_000_000
    assert counted["ingredient"]["low"] is True  # below the 2 L minimum
    assert await db.events.count_documents({"event_type": "inventory.low"}) == 1
    low = (await client.get("/v1/inventory/reports/low-stock", headers=bearer(owner))).json()
    assert low[0]["name"] == "Milk" and low[0]["suggest_milli"] == 12_000_000 - 1_500_000  # back to the 12 L par

    # A broken projection is found and repaired from the ledger.
    await db.ingredients.update_one({"_id": ObjectId(ids["milk"])}, {"$set": {"on_hand_milli": 42}})
    dry = (await client.post("/v1/inventory/rebuild", headers=bearer(owner))).json()
    assert dry["differences"][0]["ledger_milli"] == 1_500_000 and (await _on_hand(client, world))["Milk"] == 42
    await client.post("/v1/inventory/rebuild", params={"apply": "true"}, headers=bearer(owner))
    assert (await _on_hand(client, world))["Milk"] == 1_500_000


@pytest.mark.asyncio
async def test_rules_permissions_plan_mode_and_tenants(client, world):
    db, owner = world["db"], world["owner_a"]
    res = await client.get("/v1/inventory/settings", headers=bearer(owner))
    assert res.status_code == 402 and res.headers["X-Plan-Limit"] == "inventory_advanced"
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.inventory_advanced": True}})
    invalidate_entitlements()
    assert (await client.get("/v1/inventory/ingredients", headers=bearer(owner))).status_code == 409  # still in Simple mode
    ids = await _setup(client, world)
    cook = await add_staff(client, world, "cook@alpha.com", ["orders"])
    assert (await client.get("/v1/inventory/ingredients", headers=bearer(cook))).status_code == 403
    storekeeper = await add_staff(client, world, "store@alpha.com", ["inventory"])
    assert (await client.get("/v1/inventory/ingredients", headers=bearer(storekeeper))).status_code == 200
    assert (await client.put("/v1/inventory/settings", json={"mode": "simple"}, headers=bearer(storekeeper))).status_code == 403  # owner only
    # Another restaurant sees none of it and cannot touch it.
    await db.cafes.update_one({"_id": ObjectId(world["cafe_b"])}, {"$set": {"inventory_mode": "advanced"}})
    assert (await client.get("/v1/inventory/ingredients", headers=bearer(world["owner_b"]))).json() == []
    stolen = await client.post(f"/v1/inventory/ingredients/{ids['milk']}/wastage", json={"quantity": "1", "unit": "l", "reason": "x"},
                               headers=bearer(world["owner_b"]))
    assert stolen.status_code == 404
    # Simple-mode restaurants are untouched by orders.
    await client.put("/v1/inventory/settings", json={"mode": "simple"}, headers=bearer(owner))
    order = await _order(client, world, ids["dish"], 1)
    assert await service.reconcile_order(db, order) == 0
