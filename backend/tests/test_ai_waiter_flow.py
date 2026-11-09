import json
from datetime import datetime, timedelta, timezone
import pytest
from app.modules.ai_waiter.menu_index import MenuIndex
from app.modules.ai_waiter.service import MAX_MODEL_CALLS, AIWaiterService
from app.modules.auth_tenancy.sessions import invalidate_session_cache
from app.modules.cafes.repository import CafeRepository
from app.modules.cart.repository import CartRepository
from app.modules.cart.service import CartService
from app.modules.menu.repository import DealRepository, MenuRepository


class ScriptedLLM:
    """Replays a fixed sequence of model turns and records what each call was given."""

    def __init__(self, turns):
        self.turns = list(turns)
        self.calls = []  # (messages, tools) per model call

    async def chat_stream(self, messages, tools=None):
        self.calls.append((messages, tools))
        for chunk in self.turns.pop(0):
            yield chunk
        yield {"type": "finish"}

    @property
    def prompts(self):
        return [messages[0]["content"] for messages, _ in self.calls]


def build_service(db, llm):
    carts = CartService(CartRepository(db), MenuRepository(db), DealRepository(db), CafeRepository(db))
    return AIWaiterService(db=db, cart_service=carts, llm_client=llm)


def tool(name, call_id=None, **args):
    return {"type": "tool_call", "id": call_id or f"call_{name}", "name": name, "arguments": args, "extra_content": None}


def say(text):
    return [{"type": "text_delta", "content": text}]


async def open_session(client, table="2"):
    res = await client.post("/v1/public/sessions", json={"cafe_slug": "cafe-alpha", "table_number": table})
    assert res.status_code == 200, res.text
    return res.json()


async def turn(service, sess, message, preferences=None):
    return [ev async for ev in service.stream_chat_turn(
        sess["cafe_id"], sess["session_id"], sess["table_id"], sess["table_number"], message, preferences
    )]


async def code_of(db, cafe_id, name):
    item = await db.menu_items.find_one({"cafe_id": cafe_id, "name": name})
    return MenuIndex.build([item]).code(item["_id"])


@pytest.mark.asyncio
async def test_the_waiter_fills_the_shared_cart_and_remembers_it_across_turns(client, world):
    db = world["db"]
    sess = await open_session(client)
    coffee = await code_of(db, world["cafe_a"], "Classic Cold Coffee")
    llm = ScriptedLLM([[tool("add_item", item=coffee, quantity=2)], say("Added two coffees."), say("You have two coffees.")])
    service = build_service(db, llm)

    events = await turn(service, sess, "two coffees please")
    names = [e["event"] for e in events]
    assert names[0] == "message.start" and names[-1] == "message.end"
    cart = json.loads(next(e for e in events if e["event"] == "ui.cart")["data"])
    assert cart["items"][0]["name"] == "Classic Cold Coffee" and cart["items"][0]["quantity"] == 2 and cart["subtotal_paise"] == 24000

    # the menu screens read the same cart
    headers = {"X-Customer-Session": sess["session_token"]}
    menu_cart = (await client.get("/v1/cart", headers=headers)).json()
    assert menu_cart["items"][0]["line_id"] == cart["items"][0]["line_id"] and menu_cart["ai_assisted"] is True

    # next turn: only the new message is sent, yet the model sees the earlier turn, its tool call and the cart
    await turn(service, sess, "what's in my cart?")
    messages, _ = llm.calls[-1]
    roles = [m["role"] for m in messages]
    assert roles == ["system", "user", "assistant", "tool", "assistant", "user"]
    assert messages[2]["tool_calls"][0]["function"]["name"] == "add_item"
    assert f"line {cart['items'][0]['line_id']}: 2 × Classic Cold Coffee" in messages[0]["content"]

    logs = await db.ai_conversations.find({"session_id": sess["session_id"]}).sort("created_at", 1).to_list(length=10)
    assert [l["customer_query"] for l in logs] == ["two coffees please", "what's in my cart?"]
    assert logs[0]["items_recommended"] == ["Classic Cold Coffee"] and logs[0]["tools_used"] == ["add_item"]


@pytest.mark.asyncio
async def test_checkout_hands_the_cart_to_the_guest_who_confirms_on_the_cart_screen(client, world):
    db = world["db"]
    sess = await open_session(client)
    fries = await code_of(db, world["cafe_a"], "Masala French Fries")
    llm = ScriptedLLM([
        [tool("add_item", item=fries)], say("Added."),
        [tool("checkout")], say("Tap Review & pay to confirm."),
    ])
    service = build_service(db, llm)
    await turn(service, sess, "fries")
    events = await turn(service, sess, "that's all")

    card = json.loads(next(e for e in events if e["event"] == "ui.checkout")["data"])
    assert card == {"total_paise": 9900, "item_count": 1}
    assert await db.orders.count_documents({}) == 0  # the waiter never places the order itself

    headers = {"X-Customer-Session": sess["session_token"]}
    res = await client.post("/v1/public/orders", json={"cafe_slug": "cafe-alpha", "payment_method": "counter"}, headers=headers)
    assert res.status_code == 200, res.text
    order = await db.orders.find_one({"order_no": res.json()["orderId"]})
    assert order["session_id"] == sess["session_id"] and order["source"] == "ai_waiter" and order["total_paise"] == 9900
    assert (await client.get("/v1/cart", headers=headers)).json()["items"] == []

    latest = await db.ai_conversations.find({"session_id": sess["session_id"]}).sort("created_at", -1).to_list(length=1)
    assert latest[0]["converted_to_order"] is True and latest[0]["order_value_paise"] == 9900

    # the placed order is in the next prompt, so "where is my food?" needs no tool
    llm.turns = [say("It's being prepared.")]
    await turn(service, sess, "where is my food?")
    assert f"{order['order_no']}: 1 × Masala French Fries" in llm.prompts[-1]


@pytest.mark.asyncio
async def test_call_staff_tool_creates_a_visible_staff_call(client, world):
    sess = await open_session(client)
    llm = ScriptedLLM([[tool("call_staff", reason="needs water")], say("On the way.")])
    await turn(build_service(world["db"], llm), sess, "water please")
    call = await world["db"].staff_calls.find_one({"cafe_id": world["cafe_a"]})
    assert call and call["table_number"] == "2" and call["reason"] == "needs water" and call["status"] == "open"


@pytest.mark.asyncio
async def test_llm_failure_is_reported_and_still_logged(client, world):
    sess = await open_session(client)
    llm = ScriptedLLM([[{"type": "error", "error": "provider down"}]])
    events = await turn(build_service(world["db"], llm), sess, "hi")
    assert [e["event"] for e in events] == ["message.start", "error"]
    assert await world["db"].ai_conversations.count_documents({"cafe_id": world["cafe_a"]}) == 1


@pytest.mark.asyncio
async def test_a_turn_always_ends_in_words_even_if_the_model_keeps_calling_tools(client, world):
    db = world["db"]
    sess = await open_session(client)
    coffee = await code_of(db, world["cafe_a"], "Classic Cold Coffee")
    looping = [[tool("get_item_details", call_id=f"c{i}", item=coffee)] for i in range(MAX_MODEL_CALLS - 1)]
    llm = ScriptedLLM(looping + [say("Here is what I found.")])
    events = await turn(build_service(db, llm), sess, "tell me everything")
    assert llm.calls[-1][1] is None  # the last call is made without tools
    assert "".join(json.loads(e["data"])["text"] for e in events if e["event"] == "message.delta") == "Here is what I found."


@pytest.mark.asyncio
async def test_guest_food_choices_and_offers_reach_the_prompt(client, world):
    db = world["db"]
    sess = await open_session(client)
    llm = ScriptedLLM([say("Sure.")])
    await turn(build_service(db, llm), sess, "hello", preferences=["veg_only", "jain", "no_nuts", "made_up"])
    prompt = llm.prompts[0]
    assert "Veg Mode is on" in prompt and "Jain" in prompt and "Nut allergy" in prompt and "made_up" not in prompt
    assert "Classic Cold Coffee · ₹120 · veg" in prompt and "The cart is empty." in prompt


@pytest.mark.asyncio
async def test_history_is_served_from_the_session_and_can_be_cleared(client, world):
    db = world["db"]
    sess = await open_session(client)
    coffee = await code_of(db, world["cafe_a"], "Classic Cold Coffee")
    await turn(build_service(db, ScriptedLLM([[tool("add_item", item=coffee)], say("Added a coffee.")])), sess, "a coffee")

    headers = {"X-Customer-Session": sess["session_token"]}
    body = (await client.get("/v1/chat/history", headers=headers)).json()
    assert body["messages"] == [{"role": "user", "content": "a coffee"}, {"role": "assistant", "content": "Added a coffee."}]
    assert body["expires_at"]
    assert (await client.delete("/v1/chat/history", headers=headers)).json()["messages"] == []
    assert (await client.get("/v1/chat/history", headers=headers)).json()["messages"] == []


@pytest.mark.asyncio
async def test_a_session_ends_four_hours_after_the_scan(client, world):
    db = world["db"]
    sess = await open_session(client)
    headers = {"X-Customer-Session": sess["session_token"]}
    stored = await db.sessions.find_one({"session_id": sess["session_id"]})
    assert stored["expires_at"] - stored["created_at"] == timedelta(hours=4)
    assert (await client.get("/v1/cart", headers=headers)).status_code == 200

    await db.sessions.update_one({"session_id": sess["session_id"]}, {"$set": {"expires_at": datetime.now(timezone.utc) - timedelta(seconds=1)}})
    invalidate_session_cache()
    res = await client.get("/v1/cart", headers=headers)
    assert res.status_code == 401 and "scan the QR code" in res.json()["detail"]
    assert (await client.post("/v1/chat", json={"message": "hi"}, headers=headers)).status_code == 401
