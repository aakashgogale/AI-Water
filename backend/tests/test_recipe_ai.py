"""
M5c PR 2: AI recipe drafts are matched and checked but never saved; the reviewed ones save in bulk (adding new
ingredients); Smart Simple keeps untracked ingredients apart; owner-only, plan-gated, retry-safe saving.
"""
import pytest

from app.database import INDEX_SPECS, _ensure_index
from app.modules.inventory import recipe_ai
from app.modules.platform.entitlements import invalidate_entitlements
from tests.conftest import bearer
from tests.test_staff_permissions import add_staff


def test_normalize_matches_checks_and_drops_nonsense():
    dishes = [{"_id": "d1", "name": "Paneer Tikka"}, {"_id": "d2", "name": "Masala Chai"}]
    ingredients = [{"_id": "i1", "name": "Paneer", "base": "g", "key": True}, {"_id": "i2", "name": "Milk", "base": "ml", "key": True},
                   {"_id": "i3", "name": "Eggs", "base": "pcs", "key": False}]
    answer = {"dishes": [
        {"id": "d1", "lines": [{"ingredient": "Paneer cubes", "quantity": 0.15, "unit": "kg"}, {"ingredient": "Curd", "quantity": 40, "unit": "g"},
                               {"ingredient": "Paneer", "quantity": 10, "unit": "g"},  # repeated: dropped
                               {"ingredient": "Butter", "quantity": 5, "unit": "kg"},  # 5 kg in one portion: dropped
                               {"ingredient": "Eggs", "quantity": 1, "unit": "pcs"}, {"ingredient": "Oil", "quantity": "x", "unit": "ml"}]},
        {"id": "nope", "lines": [{"ingredient": "Milk", "quantity": 1, "unit": "l"}]},  # not asked for: ignored
    ]}
    full = recipe_ai.normalize(answer, dishes, ingredients, smart=False)
    assert [d["dish_id"] for d in full] == ["d1", "d2"] and full[1]["lines"] == []
    lines = {line["name"]: line for line in full[0]["lines"]}
    assert lines["Paneer"]["ingredient_id"] == "i1" and lines["Paneer"]["quantity"] == "0.15" and lines["Paneer"]["unit"] == "kg"
    assert lines["Curd"]["new"] and lines["Curd"]["base"] == "g" and "Butter" not in lines and len(full[0]["lines"]) == 3
    smart = recipe_ai.normalize(answer, dishes, ingredients, smart=True)
    assert [x["name"] for x in smart[0]["lines"]] == ["Paneer"]
    assert {x["name"] for x in smart[0]["not_tracked"]} == {"Curd", "Eggs"}


@pytest.mark.asyncio
async def test_draft_then_bulk_save(client, world, monkeypatch):
    db, owner = world["db"], bearer(world["owner_a"])
    for spec in INDEX_SPECS:
        if spec[0] in ("ingredients", "recipes", "stock_movements"):
            await _ensure_index(db, spec)
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.inventory_advanced": True, "entitlements.ai_menu_tools": True}})
    invalidate_entitlements()
    await client.put("/v1/inventory/settings", json={"mode": "smart"}, headers=owner)
    await client.post("/v1/inventory/setup/key-ingredients", json={"items": [{"name": "Milk", "base": "ml"}]}, headers=owner)
    dish = await db.menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})
    seen = {}

    async def fake(messages):
        seen["prompt"] = messages[-1]["content"]
        return {"dishes": [{"id": str(dish["_id"]), "lines": [{"ingredient": "Milk", "quantity": 250, "unit": "ml"},
                                                              {"ingredient": "Coffee powder", "quantity": 8, "unit": "g"}]}]}

    monkeypatch.setattr(recipe_ai, "ask_model", fake)
    res = await client.post("/v1/inventory/recipes/ai-draft", json={"dish_ids": [str(dish["_id"])]}, headers=owner)
    assert res.status_code == 200, res.text
    d = res.json()["drafts"][0]
    assert "Classic Cold Coffee" in seen["prompt"] and "Milk (ml)" in seen["prompt"]
    assert [x["name"] for x in d["lines"]] == ["Milk"] and d["not_tracked"][0]["name"] == "Coffee powder" and not d["has_recipe"]
    assert await db.recipes.count_documents({"cafe_id": world["cafe_a"]}) == 0  # a draft is never saved
    # The owner keeps milk and adds coffee as a new key ingredient, then saves.
    body = {"recipes": [{"dish_id": str(dish["_id"]), "lines": [
        {"ingredient_id": d["lines"][0]["ingredient_id"], "quantity": "250", "unit": "ml"},
        {"name": "Coffee powder", "base": "g", "quantity": "8", "unit": "g"}]}]}
    saved = await client.post("/v1/inventory/recipes/bulk", json=body, headers=owner)
    assert saved.json() == {"saved": 1, "failed": []}
    again = await client.post("/v1/inventory/recipes/bulk", json=body, headers=owner)  # a retry: no second ingredient
    assert again.json()["saved"] == 1 and await db.ingredients.count_documents({"cafe_id": world["cafe_a"], "name_lower": "coffee powder", "key": True}) == 1
    recipe = await db.recipes.find_one({"cafe_id": world["cafe_a"], "target": f"item:{dish['_id']}"})
    assert len(recipe["lines"]) == 2 and recipe["version"] == 2
    redraft = (await client.post("/v1/inventory/recipes/ai-draft", json={"dish_ids": [str(dish["_id"])]}, headers=owner)).json()
    assert redraft["drafts"][0]["has_recipe"] is True
    bad = await client.post("/v1/inventory/recipes/bulk", json={"recipes": [{"dish_id": "000000000000000000000000",
                                                                            "lines": [{"name": "X", "quantity": "1", "unit": "g"}]}]}, headers=owner)
    assert bad.json()["saved"] == 0 and bad.json()["failed"][0]["error"] == "Recipe target not found"
    # Owner only; the plan's AI menu tools are needed for drafts.
    store = await add_staff(client, world, "store@alpha.com", ["inventory"])
    assert (await client.post("/v1/inventory/recipes/ai-draft", json={"dish_ids": [str(dish["_id"])]}, headers=bearer(store))).status_code == 403
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.ai_menu_tools": False}})
    invalidate_entitlements()
    assert (await client.post("/v1/inventory/recipes/ai-draft", json={"dish_ids": [str(dish["_id"])]}, headers=owner)).status_code == 402
