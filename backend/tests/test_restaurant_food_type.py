"""
The restaurant's kitchen type (Settings): pure veg, non-veg, or both. Guests' pages get it to drop the Veg Mode
filter and veg marks; a pure veg restaurant cannot list non-veg or egg dishes; the AI waiter is told.
"""
import pytest

from tests.conftest import bearer
from tests.test_ai_waiter_flow import ScriptedLLM, build_service, open_session, say, turn


async def set_type(client, world, value):
    return await client.patch("/v1/cafes/settings", headers=bearer(world["owner_a"]), json={"food_type": value})


@pytest.mark.asyncio
async def test_both_is_the_default_and_reaches_the_diner_pages(client, world):
    me = (await client.get("/v1/cafes/me", headers=bearer(world["owner_a"]))).json()
    assert me["food_type"] == "both"
    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert menu["storefront"]["food_type"] == "both"

    res = await set_type(client, world, "non_veg")
    assert res.status_code == 200 and res.json()["food_type"] == "non_veg"
    info = (await client.get("/v1/public/cafe-info", params={"cafe_slug": "cafe-alpha"})).json()
    assert info["storefront"]["food_type"] == "non_veg"
    assert (await set_type(client, world, "fish_only")).status_code == 422


@pytest.mark.asyncio
async def test_pure_veg_needs_a_veg_menu_and_then_refuses_non_veg_dishes(client, world):
    db, owner = world["db"], bearer(world["owner_a"])
    burger = await db.menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Signature Crispy Burger"})
    await db.menu_items.update_one({"_id": burger["_id"]}, {"$set": {"dietary_tags": ["non-veg"]}})

    res = await set_type(client, world, "veg")
    assert res.status_code == 400 and "Signature Crispy Burger" in res.json()["detail"]

    await client.patch(f"/v1/menu/items/{burger['_id']}", headers=owner, json={"dietary_tags": ["veg"]})
    assert (await set_type(client, world, "veg")).status_code == 200

    res = await client.post("/v1/menu/items", headers=owner, json={
        "name": "Chicken Roll", "category": "Burgers & Wraps", "price_paise": 15000, "dietary_tags": ["non-veg"],
    })
    assert res.status_code == 400 and "Pure veg" in res.json()["detail"]
    res = await client.patch(f"/v1/menu/items/{burger['_id']}", headers=owner, json={"dietary_tags": ["egg"]})
    assert res.status_code == 400
    # Veg dishes and every other edit still save.
    assert (await client.post("/v1/menu/items", headers=owner, json={
        "name": "Paneer Roll", "category": "Burgers & Wraps", "price_paise": 15000, "dietary_tags": ["veg", "jain"],
    })).status_code == 200
    assert (await client.patch(f"/v1/menu/items/{burger['_id']}", headers=owner, json={"price_paise": 16900})).status_code == 200


@pytest.mark.asyncio
async def test_the_ai_waiter_knows_the_kitchen_type_and_ignores_a_stale_veg_mode(client, world):
    db = world["db"]
    await set_type(client, world, "veg")
    sess = await open_session(client)
    llm = ScriptedLLM([say("Everything here is vegetarian.")])
    await turn(build_service(db, llm), sess, "kuch non veg hai?", preferences=["veg_only", "no_nuts"])
    prompt = llm.prompts[0]
    assert "pure vegetarian restaurant" in prompt
    assert "Veg Mode is on" not in prompt and "Nut allergy" in prompt

    await set_type(client, world, "both")
    llm = ScriptedLLM([say("Sure.")])
    await turn(build_service(db, llm), sess, "veg please", preferences=["veg_only"])
    assert "Veg Mode is on" in llm.prompts[0] and "serves veg and non-veg" in llm.prompts[0]
