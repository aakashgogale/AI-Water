"""
M5c PR 4: auto sold-out from guarded ingredients (D2) and the last-portion race (D3): off by default; holds at order
time, all or nothing; released once the sale is posted or the order is cancelled; dishes off with a reason and back on
when stock returns; a dish switched off by hand stays off; switching the feature off puts dishes back.
"""
import asyncio

import pytest
from bson import ObjectId

from app.modules.inventory import guard, service
from app.modules.menu.stock import StockError
from tests.conftest import bearer
from tests.test_inventory import _order, _setup


async def _milk_to(client, world, ids, ml, ref):
    r = await client.post(f"/v1/inventory/ingredients/{ids['milk']}/count", json={"quantity": str(ml), "unit": "ml", "client_ref": ref},
                          headers=bearer(world["owner_a"]))
    assert r.status_code == 200, r.text


async def _dish(db, ids):
    return await db.menu_items.find_one({"_id": ObjectId(ids["dish"])})


@pytest.mark.asyncio
async def test_off_by_default_then_guarded_dishes_follow_stock(client, world):
    ids = await _setup(client, world)  # Classic Cold Coffee takes 200 ml milk a portion
    db, owner, cafe = world["db"], bearer(world["owner_a"]), world["cafe_a"]
    await client.patch(f"/v1/inventory/ingredients/{ids['milk']}", json={"guard": True}, headers=owner)
    await _milk_to(client, world, ids, 0, "count-0001")
    assert (await _dish(db, ids)).get("is_available", True) is True  # feature off: nothing changes
    await _order(client, world, ids["dish"], 1)  # and ordering is never blocked
    assert (await client.get("/v1/inventory/settings", headers=owner)).json()["auto_sold_out"] is False
    on = await client.put("/v1/inventory/auto-sold-out", json={"enabled": True}, headers=owner)
    assert on.status_code == 200 and on.json()["dishes_changed"] == 1
    dish = await _dish(db, ids)
    assert dish["is_available"] is False and dish["auto_off"]["reason"] == "Milk"
    # Stock comes back: the dish comes back.
    await _milk_to(client, world, ids, 300, "count-0002")
    dish = await _dish(db, ids)
    assert dish["is_available"] is True and "auto_off" not in dish
    # One portion's worth is held by the first order; the dish goes off for the next guest at once.
    first = await _order(client, world, ids["dish"], 1)
    ing = await db.ingredients.find_one({"_id": ObjectId(ids["milk"])})
    assert ing["held_milli"] == 200_000 and (await _dish(db, ids))["is_available"] is False
    second = await client.post("/v1/pos/orders", json={"order_type": "takeaway", "items": [{"id": ids["dish"], "quantity": 1}]},
                               headers=bearer(world["staff_a"]))
    assert second.status_code in (400, 409)
    # The sale posts and the hold is given back once: stock 100 ml, nothing held.
    await service.reconcile_order(db, first)
    await service.reconcile_order(db, first)
    ing = await db.ingredients.find_one({"_id": ObjectId(ids["milk"])})
    assert ing["on_hand_milli"] == 100_000 and ing["held_milli"] == 0
    # A dish switched off by hand is never switched back on by stock.
    await db.menu_items.update_one({"_id": ObjectId(ids["dish"])}, {"$unset": {"auto_off": ""}})
    await _milk_to(client, world, ids, 5000, "count-0003")
    assert (await _dish(db, ids))["is_available"] is False
    # Switching the feature off puts auto-switched dishes back.
    await db.menu_items.update_one({"_id": ObjectId(ids["dish"])}, {"$set": {"is_available": True}})
    await _milk_to(client, world, ids, 0, "count-0004")
    assert (await _dish(db, ids))["auto_off"]["reason"] == "Milk"
    await client.put("/v1/inventory/auto-sold-out", json={"enabled": False}, headers=owner)
    assert (await _dish(db, ids))["is_available"] is True
    assert cafe


@pytest.mark.asyncio
async def test_last_portion_race_and_cancel_gives_the_hold_back(client, world):
    ids = await _setup(client, world)
    db, owner, cafe = world["db"], bearer(world["owner_a"]), world["cafe_a"]
    await client.patch(f"/v1/inventory/ingredients/{ids['milk']}", json={"guard": True}, headers=owner)
    await client.put("/v1/inventory/auto-sold-out", json={"enabled": True}, headers=owner)
    await _milk_to(client, world, ids, 200, "count-0005")  # exactly one portion
    line = [{"item_id": ids["dish"], "quantity": 1}]
    results = await asyncio.gather(guard.hold_ingredients(db, cafe, line), guard.hold_ingredients(db, cafe, line), return_exceptions=True)
    wins = [r for r in results if not isinstance(r, Exception)]
    losses = [r for r in results if isinstance(r, StockError)]
    assert len(wins) == 1 and len(losses) == 1 and "Just sold out" in str(losses[0])
    assert (await db.ingredients.find_one({"_id": ObjectId(ids["milk"])}))["held_milli"] == 200_000
    await guard.release(db, cafe, wins[0])
    # Through the counter: order, then cancel before its stock posts. The hold comes back once.
    order = await _order(client, world, ids["dish"], 1)
    assert (await db.ingredients.find_one({"_id": ObjectId(ids["milk"])}))["held_milli"] == 200_000
    cancel = await client.post(f"/v1/orders/{order}/transition", json={"to_status": "cancelled", "notes": "guest left"}, headers=owner)
    assert cancel.status_code == 200, cancel.text
    await service.reconcile_order(db, order)
    ing = await db.ingredients.find_one({"_id": ObjectId(ids["milk"])})
    assert ing["held_milli"] == 0 and ing["on_hand_milli"] == 200_000
    assert (await _dish(db, ids))["is_available"] is True
