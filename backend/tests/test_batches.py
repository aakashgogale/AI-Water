"""
M5c PR 3: preps made in batches. "Made 5 L" takes the inputs and adds the prep at their cost (once per reference);
orders take a batch prep from its own stock; a prep not in batches still explodes into raw materials (as before);
dish costs explode everything; the ledger rebuilds to the same stock.
"""
import pytest

from app.modules.inventory import recipes as rcp, service
from tests.conftest import bearer
from tests.test_inventory import _on_hand, _order, _setup


def test_batch_maths():
    recipes = {
        "prep:gravy": {"lines": [{"ingredient_id": "tomato", "qty_milli": 1_000_000}, {"ingredient_id": "base", "qty_milli": 200_000}],
                       "yield_milli": 2_000_000, "batch": True},
        "prep:base": {"lines": [{"ingredient_id": "onion", "qty_milli": 500_000}], "yield_milli": 500_000, "batch": True},
        "item:dish": {"lines": [{"ingredient_id": "gravy", "qty_milli": 200_000}]},
    }
    assert rcp.batch_inputs(recipes, "gravy", 4_000_000) == {"tomato": 2_000_000, "base": 400_000}  # the sub-batch from its stock
    assert rcp.order_consumption([{"item_id": "dish", "quantity": 3}], recipes) == {"gravy": 600_000}
    assert rcp.dish_needs(recipes, "dish") == {"tomato": 100_000, "onion": 20_000}  # cost: everything exploded
    off = {**recipes, "prep:gravy": {**recipes["prep:gravy"], "batch": False}}
    assert rcp.order_consumption([{"item_id": "dish", "quantity": 1}], off) == {"tomato": 100_000, "base": 20_000}
    with pytest.raises(rcp.RecipeError):
        rcp.batch_inputs(recipes, "tomato", 1000)


@pytest.mark.asyncio
async def test_made_a_batch_then_orders_use_it(client, world):
    ids = await _setup(client, world, batch=None)  # Coffee base (prep from coffee beans, 500 ml per 50 g, 10% wastage) in the cold coffee
    db, owner = world["db"], bearer(world["owner_a"])
    recipes = (await client.get("/v1/inventory/recipes", headers=owner)).json()
    prep_target = next(r["target"] for r in recipes if r["target"].startswith("prep:"))
    base_id = prep_target.split(":")[1]
    assert next(r for r in recipes if r["target"] == prep_target)["batch"] is True  # new prep recipes: batches (D1)
    made = await client.post(f"/v1/inventory/ingredients/{base_id}/batch", json={"quantity": "1", "unit": "l", "client_ref": "batch-0001"}, headers=owner)
    assert made.status_code == 200, made.text
    out = made.json()
    assert out["used"][0]["qty_milli"] == 110_000  # 100 g of beans + 10% wastage for 1 L
    assert out["cost_paise"] == 8_800 and out["prep"]["on_hand_milli"] == 1_000_000  # ₹80/100 g × 110 g
    assert out["prep"]["avg_cost_mp"] == 8_800 * 1_000_000 // 1_000_000
    again = await client.post(f"/v1/inventory/ingredients/{base_id}/batch", json={"quantity": "1", "unit": "l", "client_ref": "batch-0001"}, headers=owner)
    stock = await _on_hand(client, world)
    assert stock["Coffee base"] == 1_000_000 and stock["Coffee beans"] == 1_000_000 - 110_000 and again.status_code == 200
    order = await _order(client, world, ids["dish"], 2)
    await service.reconcile_order(db, order)
    stock = await _on_hand(client, world)
    assert stock["Coffee base"] == 1_000_000 - 200_000  # taken from the batch
    assert stock["Coffee beans"] == 1_000_000 - 110_000  # not again from the beans
    kinds = {m["kind"] async for m in db.stock_movements.find({"cafe_id": world["cafe_a"]})}
    assert {"batch_in", "batch_out", "sale"} <= kinds
    assert await service.rebuild(db, world["cafe_a"], apply=False) == []  # the ledger and live stock agree
    # Switched off: orders explode the prep into beans again, and batches are refused.
    prep = next(r for r in recipes if r["target"] == prep_target)
    body = {"lines": [{"ingredient_id": ids["coffee"], "quantity": "50", "unit": "g"}], "yield_quantity": "500", "yield_unit": "ml",
            "wastage_percent": "10", "batch": False}
    assert (await client.put(f"/v1/inventory/recipes/{prep_target}", json=body, headers=owner)).json()["batch"] is False and prep
    refused = await client.post(f"/v1/inventory/ingredients/{base_id}/batch", json={"quantity": "1", "unit": "l", "client_ref": "batch-0002"}, headers=owner)
    assert refused.status_code == 409
    second = await _order(client, world, ids["dish"], 1)
    await service.reconcile_order(db, second)
    stock2 = await _on_hand(client, world)
    assert stock2["Coffee base"] == stock["Coffee base"] and stock2["Coffee beans"] == stock["Coffee beans"] - 11_000
    not_prep = await client.post(f"/v1/inventory/ingredients/{ids['milk']}/batch", json={"quantity": "1", "unit": "l", "client_ref": "batch-0003"}, headers=owner)
    assert not_prep.status_code == 400
