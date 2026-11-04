import json
import pytest
from app.modules.ai_waiter.service import AIWaiterService
from app.modules.cafes.repository import CafeRepository
from app.modules.cart.repository import CartRepository
from app.modules.cart.service import CartService
from app.modules.menu.repository import DealRepository, MenuRepository
from app.modules.orders.repository import OrderRepository
from app.modules.orders.service import OrderService
from app.modules.realtime.event_bus import EventBus


class ScriptedLLM:
    """Replays a fixed sequence of model turns: each turn is a list of chunks the real client would yield."""

    def __init__(self, turns):
        self.turns = list(turns)

    async def chat_stream(self, messages, tools=None):
        for chunk in self.turns.pop(0):
            yield chunk
        yield {"type": "finish"}


def build_service(db, llm):
    cafes, menu, deals, carts, orders = CafeRepository(db), MenuRepository(db), DealRepository(db), CartRepository(db), OrderRepository(db)
    cart_service = CartService(cart_repo=carts, menu_repo=menu, deal_repo=deals, cafe_repo=cafes)
    order_service = OrderService(order_repo=orders, cart_repo=carts, menu_repo=menu, cafe_repo=cafes)
    return AIWaiterService(
        cafe_repo=cafes, menu_repo=menu, deal_repo=deals, cart_service=cart_service,
        order_service=order_service, event_bus=EventBus(db), llm_client=llm,
    )


def tool(name, **args):
    return {"type": "tool_call", "id": f"call_{name}", "name": name, "arguments": args, "extra_content": None}


async def collect(service, world, messages):
    table = await world["db"].tables.find_one({"cafe_id": world["cafe_a"], "number": "2"})
    events = []
    async for ev in service.stream_chat_turn(world["cafe_a"], "sess-ai-1", str(table["_id"]), "2", messages):
        events.append(ev)
    return events


@pytest.mark.asyncio
async def test_add_to_cart_and_place_order_stream_valid_json_and_log_the_conversation(world):
    db = world["db"]
    item = await db.menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})
    llm = ScriptedLLM([
        [tool("add_to_cart", item_id=str(item["_id"]), quantity=2)],
        [{"type": "text_delta", "content": "Added two coffees."}],
    ])
    service = build_service(db, llm)
    events = await collect(service, world, [{"role": "user", "content": "two coffees please"}])

    names = [e["event"] for e in events]
    assert names[0] == "message.start" and names[-1] == "message.end"
    cart_event = next(e for e in events if e["event"] == "ui.cart")
    cart = json.loads(cart_event["data"])  # used to crash: datetimes are not JSON serialisable
    assert cart["items"][0]["name"] == "Classic Cold Coffee" and cart["items"][0]["quantity"] == 2
    assert cart["subtotal_paise"] == 24000

    llm.turns = [[tool("place_order")], [{"type": "text_delta", "content": "Order sent."}]]
    events = await collect(service, world, [{"role": "user", "content": "place my order"}])
    order_event = json.loads(next(e for e in events if e["event"] == "ui.order")["data"])
    assert order_event["status"] == "success" and order_event["order_no"].startswith("ORD-") and order_event["tracking_token"]
    assert order_event["order_status"] == "new"
    assert not any(e["event"] == "ui.payment_card" for e in events)  # pay-after cafe: kitchen starts immediately

    stored = await db.orders.find_one({"order_no": order_event["order_no"]})
    assert stored["source"] == "ai_waiter" and stored["total_paise"] == 24000 and stored["public_token"] == order_event["tracking_token"]

    logs = await db.ai_conversations.find({"cafe_id": world["cafe_a"]}).sort("created_at", 1).to_list(length=10)
    assert [l["customer_query"] for l in logs] == ["two coffees please", "place my order"]
    assert logs[0]["items_recommended"] == ["Classic Cold Coffee"] and logs[0]["tools_used"] == ["add_to_cart"]
    assert logs[1]["converted_to_order"] is True and logs[1]["order_value_paise"] == 24000 and logs[1]["ai_response"] == "Order sent."


@pytest.mark.asyncio
async def test_call_staff_tool_creates_a_visible_staff_call(world):
    llm = ScriptedLLM([[tool("call_staff", reason="needs the bill")], [{"type": "text_delta", "content": "On the way."}]])
    await collect(build_service(world["db"], llm), world, [{"role": "user", "content": "bill please"}])
    call = await world["db"].staff_calls.find_one({"cafe_id": world["cafe_a"]})
    assert call and call["table_number"] == "2" and call["reason"] == "needs the bill" and call["status"] == "open"


@pytest.mark.asyncio
async def test_llm_failure_is_reported_and_still_logged(world):
    llm = ScriptedLLM([[{"type": "error", "error": "provider down"}]])
    events = await collect(build_service(world["db"], llm), world, [{"role": "user", "content": "hi"}])
    assert [e["event"] for e in events] == ["message.start", "error"]
    assert await world["db"].ai_conversations.count_documents({"cafe_id": world["cafe_a"]}) == 1


@pytest.mark.asyncio
async def test_pay_first_cafe_asks_for_upi_payment(world):
    db = world["db"]
    await db.cafes.update_one({"slug": "cafe-alpha"}, {"$set": {"payment_mode": "pay_now", "upi_id": "alpha@okhdfc"}})
    item = await db.menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Masala French Fries"})
    llm = ScriptedLLM([
        [tool("add_to_cart", item_id=str(item["_id"]), quantity=1)], [{"type": "text_delta", "content": "ok"}],
        [tool("place_order")], [{"type": "text_delta", "content": "done"}],
    ])
    service = build_service(db, llm)
    await collect(service, world, [{"role": "user", "content": "fries"}])
    events = await collect(service, world, [{"role": "user", "content": "place order"}])
    order = json.loads(next(e for e in events if e["event"] == "ui.order")["data"])
    card = json.loads(next(e for e in events if e["event"] == "ui.payment_card")["data"])
    assert order["order_status"] == "awaiting_payment"
    assert card["upi_id"] == "alpha@okhdfc" and card["total_rupees"] == "99.00" and card["order_id"] == order["order_id"]


class RecordingLLM(ScriptedLLM):
    """ScriptedLLM that keeps the system prompt of each turn."""

    def __init__(self, turns):
        super().__init__(turns)
        self.prompts = []

    async def chat_stream(self, messages, tools=None):
        self.prompts.append(messages[0]["content"])
        async for chunk in super().chat_stream(messages, tools):
            yield chunk


@pytest.mark.asyncio
async def test_guest_food_choices_reach_the_waiter_and_its_orders(world):
    db = world["db"]
    item = await db.menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})
    llm = RecordingLLM([
        [tool("add_to_cart", item_id=str(item["_id"]), quantity=1)],
        [tool("place_order", special_instructions="less ice")],
        [{"type": "text_delta", "content": "Done."}],
    ])
    service = build_service(db, llm)
    table = await db.tables.find_one({"cafe_id": world["cafe_a"], "number": "2"})
    events = [e async for e in service.stream_chat_turn(
        world["cafe_a"], "sess-ai-1", str(table["_id"]), "2",
        [{"role": "user", "content": "one coffee and order"}],
        preferences=["veg_only", "jain", "no_nuts", "made_up"],
    )]

    assert "Veg Mode is on" in llm.prompts[0] and "Jain" in llm.prompts[0] and "Nut allergy" in llm.prompts[0]
    order_no = json.loads(next(e for e in events if e["event"] == "ui.order")["data"])["order_no"]
    stored = await db.orders.find_one({"order_no": order_no})
    # the same "Diet: ..." note the cart sends; Veg only filters the menu, so it is not in the note
    assert stored["special_instructions"] == "less ice; Diet: Jain, No nuts"
