"""The AI waiter's replies turn into orders: dishes it names come back as cards the guest can ADD in one tap."""
import json
import pytest
from bson import ObjectId
from app.modules.ai_waiter.menu_index import MenuIndex
from tests.test_ai_waiter_flow import ScriptedLLM, build_service, open_session, say, turn


def dish(name, price=10000):
    return {"_id": ObjectId(), "name": name, "price_paise": price, "category": "Menu"}


def test_mentions_reads_dish_names_as_whole_words_in_reply_order():
    menu = MenuIndex.build([dish("Coffee"), dish("Cold Coffee"), dish("Tea"), dish("Paneer Tikka Roll"), dish("Gulab Jamun")])
    names = lambda text: [i["name"] for i in menu.mentions(text)]
    assert names("Try our **Paneer Tikka Roll** with a cold coffee!") == ["Paneer Tikka Roll", "Cold Coffee"]
    assert names("A Cold Coffee, or a plain Coffee?") == ["Cold Coffee", "Coffee"]  # the longer name wins its words
    assert names("The steak is great") == []  # "Tea" is not inside "steak"
    assert names("Coffee, coffee and more coffee") == ["Coffee"]  # each dish once
    assert len(names("Coffee, Tea, Cold Coffee, Gulab Jamun, Paneer Tikka Roll")) == 4  # a few cards, not the menu
    assert names("") == []


@pytest.mark.asyncio
async def test_dishes_the_waiter_names_arrive_as_cards_and_stay_with_the_reply(client, world):
    db = world["db"]
    sess = await open_session(client)
    llm = ScriptedLLM([say("Our best seller is the **Classic Cold Coffee**. The Paneer Tikka Roll is lovely too.")])
    events = await turn(build_service(db, llm), sess, "what's popular?")

    cards = json.loads(next(e for e in events if e["event"] == "ui.dishes")["data"])["items"]
    assert [c["name"] for c in cards] == ["Classic Cold Coffee", "Paneer Tikka Roll"]
    coffee = await db.menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})
    assert cards[0]["id"] == str(coffee["_id"]) and cards[0]["price"] == coffee["price_paise"] / 100
    assert [e["event"] for e in events][-2:] == ["ui.dishes", "message.end"]

    # Reopening the chat shows the same cards under the same reply; the model never sees them.
    history = (await client.get("/v1/chat/history", headers={"X-Customer-Session": sess["session_token"]})).json()["messages"]
    assert history[-1]["role"] == "assistant" and [c["name"] for c in history[-1]["dishes"]] == ["Classic Cold Coffee", "Paneer Tikka Roll"]
    llm2 = ScriptedLLM([say("Sure.")])
    await turn(build_service(db, llm2), sess, "thanks")
    sent = llm2.calls[0][0]
    assert all("dishes" not in m for m in sent)


@pytest.mark.asyncio
async def test_order_lines_carry_size_and_note_so_order_again_is_exact(client, world):
    from tests.conftest import bearer

    db = world["db"]
    item = await db.menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})
    item_id = str(item["_id"])
    sizes = [{"id": "half", "name": "Half", "price_paise": 8000}, {"id": "full", "name": "Full", "price_paise": 15000}]
    assert (await client.patch(f"/v1/menu/items/{item_id}", json={"variants": sizes}, headers=bearer(world["owner_a"]))).status_code == 200
    res = await client.post("/v1/public/orders", json={
        "cafe_slug": "cafe-alpha", "table_number": "2", "guest_name": "Ria", "payment_method": "counter",
        "items": [{"id": item_id, "variant_id": "full", "quantity": 2, "specialInstructions": "Less sugar"}]})
    assert res.status_code == 200, res.text
    line = res.json()["items"][0]
    assert line["itemId"] == item_id and line["variantId"] == "full" and line["quantity"] == 2
    assert line["note"] == "Less sugar" and line["addOnIds"] == []


@pytest.mark.asyncio
async def test_a_reply_without_dishes_has_no_cards(client, world):
    sess = await open_session(client)
    events = await turn(build_service(world["db"], ScriptedLLM([say("Hello! How can I help you today?")])), sess, "hi")
    assert "ui.dishes" not in [e["event"] for e in events]
