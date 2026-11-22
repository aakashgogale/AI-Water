"""
Combo meals: an owner bundles dishes at one price (with a choice like "Choose your drink"); guests see what is
inside and what they save, add it with their choice, and the order takes stock from every dish inside. The KOT
lists the dishes (each at its own station), the AI waiter can sell combos, and a restaurant (or its plan) can
switch combos off completely.
"""
import json

import pytest
from bson import ObjectId

from app.modules.menu.combo_ideas import suggested_price
from app.modules.printing import kot
from app.modules.printing.service import route_items
from tests.conftest import bearer
from tests.test_ai_waiter_flow import ScriptedLLM, build_service, code_of, open_session, say, tool, turn


async def dish(db, cafe_id, name):
    return await db.menu_items.find_one({"cafe_id": cafe_id, "name": name})


async def make_tea(client, world):
    res = await client.post("/v1/menu/items", headers=bearer(world["owner_a"]), json={
        "name": "Lemon Iced Tea", "category": "Beverages & Brews", "price_paise": 9000,
    })
    assert res.status_code == 200, res.text
    return res.json()


async def make_combo(client, world, **over):
    db = world["db"]
    burger = await dish(db, world["cafe_a"], "Signature Crispy Burger")
    fries = await dish(db, world["cafe_a"], "Masala French Fries")
    coffee = await dish(db, world["cafe_a"], "Classic Cold Coffee")
    tea = await make_tea(client, world)
    body = {
        "name": "Burger Meal", "category": "Burgers & Wraps", "price_paise": 29900, "is_combo": True,
        "combo_items": [{"item_id": str(burger["_id"])}, {"item_id": str(fries["_id"])}],
        "combo_choices": [{
            "id": "drink", "name": "Choose your drink",
            "options": [{"item_id": tea["id"]}, {"item_id": str(coffee["_id"]), "extra_price_paise": 2000}],
        }],
        **over,
    }
    res = await client.post("/v1/menu/items", headers=bearer(world["owner_a"]), json=body)
    assert res.status_code == 200, res.text
    return res.json(), {"burger": burger, "fries": fries, "coffee": coffee, "tea": tea}


def session_headers(sess):
    return {"X-Customer-Session": sess["session_token"]}


@pytest.mark.asyncio
async def test_owner_builds_a_combo_and_bad_combos_are_refused(client, world):
    combo, parts = await make_combo(client, world)
    assert combo["is_combo"] and len(combo["combo_items"]) == 2 and combo["combo_choices"][0]["name"] == "Choose your drink"
    assert combo["dietary_tags"][0] == "veg"

    owner = bearer(world["owner_a"])
    one_dish = {"name": "Lonely", "category": "Burgers & Wraps", "price_paise": 10000, "is_combo": True,
                "combo_items": [{"item_id": str(parts["burger"]["_id"])}]}
    res = await client.post("/v1/menu/items", headers=owner, json=one_dish)
    assert res.status_code == 400 and "at least two dishes" in res.json()["detail"]

    nested = {**one_dish, "name": "Nested", "combo_items": [{"item_id": combo["id"]}, {"item_id": str(parts["burger"]["_id"])}]}
    res = await client.post("/v1/menu/items", headers=owner, json=nested)
    assert res.status_code == 400 and "itself a combo" in res.json()["detail"]

    # A non-veg dish inside makes the whole combo non-veg, whatever the form said.
    await world["db"].menu_items.update_one({"_id": parts["burger"]["_id"]}, {"$set": {"dietary_tags": ["non-veg"]}})
    res = await client.patch(f"/v1/menu/items/{combo['id']}", headers=owner, json={"dietary_tags": ["veg"]})
    assert res.status_code == 200 and res.json()["dietary_tags"] == ["non-veg"]

    # The panel menu tells the owner what the dishes cost separately.
    panel = (await client.get("/v1/admin/menu", headers=owner)).json()
    info = next(i for i in panel["items"] if i["id"] == combo["id"])["combo_info"]
    assert info["separate_price_paise"] == 15900 + 9900 + 9000 and info["problems"] == []
    assert panel["combos_active"] is True


@pytest.mark.asyncio
async def test_guests_see_what_is_inside_and_what_they_save(client, world):
    combo, parts = await make_combo(client, world)
    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    item = next(i for i in menu["items"] if i["id"] == combo["id"])
    assert [p["name"] for p in item["combo"]["items"]] == ["Signature Crispy Burger", "Masala French Fries"]
    options = item["combo"]["choices"][0]["options"]
    assert [(o["name"], o["extra_price_paise"]) for o in options] == [("Lemon Iced Tea", 0), ("Classic Cold Coffee", 2000)]
    assert item["combo"]["separate_price_paise"] == 34800 and item["combo"]["savings_paise"] == 4900
    assert "combo_items" not in item and item["is_available"] is True

    # Fries run out: the combo is sold out with them; one drink running out only removes that choice.
    db = world["db"]
    await db.menu_items.update_one({"_id": parts["coffee"]["_id"]}, {"$set": {"is_available": False}})
    item = next(i for i in (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()["items"] if i["id"] == combo["id"])
    assert [o["name"] for o in item["combo"]["choices"][0]["options"]] == ["Lemon Iced Tea"] and item["is_available"]
    await db.menu_items.update_one({"_id": parts["fries"]["_id"]}, {"$set": {"is_available": False}})
    item = next(i for i in (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()["items"] if i["id"] == combo["id"])
    assert item["is_available"] is False


@pytest.mark.asyncio
async def test_a_combo_goes_into_the_cart_with_its_choice_and_takes_stock_from_every_dish(client, world):
    db = world["db"]
    combo, parts = await make_combo(client, world)
    sess = await open_session(client)
    headers = session_headers(sess)

    res = await client.post("/v1/cart/items", headers=headers, json={"item_id": combo["id"]})
    assert res.status_code == 400 and "Choose your drink" in res.json()["detail"]

    pick = [{"group_id": "drink", "item_id": str(parts["coffee"]["_id"])}]
    res = await client.post("/v1/cart/items", headers=headers, json={"item_id": combo["id"], "quantity": 1, "combo_picks": pick})
    assert res.status_code == 200, res.text
    line = res.json()["items"][0]
    assert line["unit_price_paise"] == 29900 + 2000
    assert [p["name"] for p in line["combo_parts"]] == ["Signature Crispy Burger", "Masala French Fries", "Classic Cold Coffee"]

    # The same combo with the same drink adds up on one line; another drink is its own line.
    await client.post("/v1/cart/items", headers=headers, json={"item_id": combo["id"], "combo_picks": pick})
    tea_pick = [{"group_id": "drink", "item_id": parts["tea"]["id"]}]
    cart = (await client.post("/v1/cart/items", headers=headers, json={"item_id": combo["id"], "combo_picks": tea_pick})).json()
    assert [(l["quantity"], l["unit_price_paise"]) for l in cart["items"]] == [(2, 31900), (1, 29900)]

    # Only 3 portions of fries: a 4th combo (fries inside) is refused before it reaches the cart.
    await db.menu_items.update_one({"_id": parts["fries"]["_id"]}, {"$set": {"track_stock": True, "stock": 3}})
    res = await client.post("/v1/cart/items", headers=headers, json={"item_id": combo["id"], "combo_picks": tea_pick})
    assert res.status_code == 400 and "Masala French Fries" in res.json()["detail"]

    order = await client.post("/v1/orders", json={}, headers=headers)
    assert order.status_code == 200, order.text
    stored = await db.orders.find_one({"cafe_id": world["cafe_a"]})
    assert stored["subtotal_paise"] == 2 * 31900 + 29900
    assert stored["items"][0]["combo_parts"][2]["group_name"] == "Choose your drink"
    assert (await db.menu_items.find_one({"_id": parts["fries"]["_id"]}))["stock"] == 0
    assert {"item_id": str(parts["fries"]["_id"]), "quantity": 3} in stored["stock_lines"]

    # The guest's order page has what "Order again" needs.
    payload = (await client.get(f"/v1/public/orders/{stored['_id']}", params={"token": stored["public_token"]})).json()
    again = payload["items"][0]
    assert again["comboPicks"] == pick and again["comboParts"] == ["Signature Crispy Burger", "Masala French Fries", "Classic Cold Coffee"]


@pytest.mark.asyncio
async def test_the_kot_lists_the_dishes_inside_and_each_station_gets_its_own(client, world):
    db = world["db"]
    combo, parts = await make_combo(client, world)
    line = {
        "item_id": combo["id"], "name": "Burger Meal", "quantity": 2,
        "combo_parts": [
            {"item_id": str(parts["burger"]["_id"]), "name": "Signature Crispy Burger", "quantity": 1},
            {"item_id": str(parts["coffee"]["_id"]), "name": "Classic Cold Coffee", "quantity": 1, "group_name": "Choose your drink"},
        ],
    }
    order = {"_id": ObjectId(), "items": [line], "table_number": "2"}
    rows = kot.doc_lines(kot.kot_doc(order, [line], kind="kot", kot_no=7, station="Kitchen"))
    texts = [t for _, t in rows]
    assert "2 x Burger Meal" in texts and "   - 2 x Signature Crispy Burger" in texts and "   - 2 x Classic Cold Coffee" in texts

    await db.print_stations.insert_many([
        {"cafe_id": world["cafe_a"], "name": "Kitchen", "is_default": True, "categories": [], "created_at": 1},
        {"cafe_id": world["cafe_a"], "name": "Bar", "categories": ["Beverages & Brews"], "created_at": 2},
    ])
    routed = {station["name"]: items for station, items in await route_items(db, world["cafe_a"], order)}
    assert [p["name"] for p in routed["Kitchen"][0]["combo_parts"]] == ["Signature Crispy Burger"]
    assert [p["name"] for p in routed["Bar"][0]["combo_parts"]] == ["Classic Cold Coffee"]


@pytest.mark.asyncio
async def test_a_restaurant_can_switch_combos_off_and_a_plan_without_them_hides_them(client, world):
    db = world["db"]
    combo, parts = await make_combo(client, world)
    sess = await open_session(client)
    headers = session_headers(sess)
    pick = [{"group_id": "drink", "item_id": parts["tea"]["id"]}]
    assert (await client.post("/v1/cart/items", headers=headers, json={"item_id": combo["id"], "combo_picks": pick})).status_code == 200

    owner = bearer(world["owner_a"])
    res = await client.patch("/v1/cafes/settings", headers=owner, json={"combos_enabled": False})
    assert res.status_code == 200 and res.json()["combos_enabled"] is False

    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert menu["combos_enabled"] is False and all(i["id"] != combo["id"] for i in menu["items"])
    cart = (await client.get("/v1/cart", headers=headers)).json()
    assert cart["items"] == [] and cart["removed"] == ["Burger Meal"]
    res = await client.post("/v1/cart/items", headers=headers, json={"item_id": combo["id"], "combo_picks": pick})
    assert res.status_code == 400
    res = await client.patch(f"/v1/menu/items/{combo['id']}", headers=owner, json={"combo_items": []})
    assert res.status_code == 400 and "Settings" in res.json()["detail"]
    # Ordinary edits of a switched-off combo (sold out, price) still work.
    assert (await client.patch(f"/v1/menu/items/{combo['id']}", headers=owner, json={"is_available": False})).status_code == 200

    # On again, then the platform takes combos out of the plan: hidden for guests, locked for the owner.
    await client.patch("/v1/cafes/settings", headers=owner, json={"combos_enabled": True})
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.combos": False}})
    from app.modules.platform.entitlements import invalidate_entitlements

    invalidate_entitlements()
    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert all(i["id"] != combo["id"] for i in menu["items"])
    res = await client.post("/v1/menu/items", headers=owner, json={
        "name": "New Meal", "category": "Burgers & Wraps", "price_paise": 20000, "is_combo": True,
        "combo_items": [{"item_id": str(parts["burger"]["_id"])}, {"item_id": str(parts["fries"]["_id"])}],
    })
    assert res.status_code == 402
    assert (await client.get("/v1/menu/combos/ideas", headers=owner)).status_code == 402


@pytest.mark.asyncio
async def test_the_ai_waiter_knows_combos_asks_for_the_choice_and_adds_them(client, world):
    db = world["db"]
    combo, parts = await make_combo(client, world)
    sess = await open_session(client)
    code = await code_of(db, world["cafe_a"], "Burger Meal")
    llm = ScriptedLLM([
        [tool("add_item", "c1", item=code)],
        [tool("add_item", "c2", item=code, choices=["cold coffee"])],
        say("Added the Burger Meal with a Cold Coffee."),
    ])
    events = await turn(build_service(db, llm), sess, "burger meal please")

    prompt = llm.prompts[0]
    assert "COMBO: Signature Crispy Burger + Masala French Fries + Choose your drink (Lemon Iced Tea / Classic Cold Coffee +₹20)" in prompt
    assert "saves ₹49" in prompt
    first_result = json.loads(llm.calls[1][0][-1]["content"])
    assert "needs a choice" in first_result["error"] and "Lemon Iced Tea" in first_result["error"]
    cart = json.loads(next(e for e in events if e["event"] == "ui.cart")["data"])
    assert cart["items"][0]["unit_price_paise"] == 31900
    assert cart["items"][0]["combo_parts"][2]["name"] == "Classic Cold Coffee"


@pytest.mark.asyncio
async def test_combo_ideas_come_from_dishes_guests_order_together(client, world):
    db = world["db"]
    burger = await dish(db, world["cafe_a"], "Signature Crispy Burger")
    fries = await dish(db, world["cafe_a"], "Masala French Fries")
    for _ in range(4):
        await db.orders.insert_one({
            "cafe_id": world["cafe_a"], "order_status": "completed", "created_at": 1,
            "items": [{"item_id": str(burger["_id"])}, {"item_id": str(fries["_id"])}],
        })
    res = await client.get("/v1/menu/combos/ideas", headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    body = res.json()
    first = body["ideas"][0]
    assert body["learnt_from_orders"] and first["reason"] == "Ordered together 4 times recently"
    assert {i["name"] for i in first["items"]} == {"Signature Crispy Burger", "Masala French Fries"}
    assert first["separate_price_paise"] == 25800 and first["suggested_price_paise"] == suggested_price(25800, 2)
    assert first["suggested_price_paise"] < first["separate_price_paise"]


def test_suggested_prices_end_in_nine_and_stay_below_the_separate_price():
    assert suggested_price(25800, 2) == 22900  # Rs 258 -> about 10% off -> Rs 229
    assert suggested_price(34800, 3) == 28900  # Rs 348 -> about 15% off -> Rs 289
    assert suggested_price(1500, 2) < 1500
