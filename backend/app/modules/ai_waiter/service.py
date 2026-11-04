import json
import time
from typing import Any, AsyncGenerator, Dict, List, Optional
import uuid
from app.modules.ai_waiter.llm_client import LLMClient
from app.modules.ai_waiter.tools import AI_WAITING_TOOLS, AIWaiterToolExecutor
from app.modules.cafes.repository import CafeRepository
from app.modules.cart.service import CartService
from app.modules.menu.repository import DealRepository, MenuRepository, hidden_category_names
from app.modules.orders.service import OrderService
from app.modules.platform.service import get_platform_settings, record_ai_conversation
from app.modules.realtime.event_bus import EventBus

# The diner's choices on the welcome screen / Profile (DIETARY_PREFERENCES in the frontend): label for the
# kitchen note, and how the waiter should treat it.
PREFERENCES = {
    "veg_only": ("Veg only", "Vegetarian only (Veg Mode is on): suggest and add only dishes with food_type \"veg\", never meat, fish or egg. If they ask for one, mention Veg Mode is on and ask before adding it."),
    "eggless": ("Eggless", "No egg: avoid dishes with food_type \"egg\" and dishes that mention egg."),
    "jain": ("Jain", "Jain: no onion, garlic or root vegetables. Suggest dishes that suit, and say the kitchen will confirm."),
    "vegan": ("Vegan", "Vegan: no meat, egg, dairy or honey."),
    "no_nuts": ("No nuts", "Nut allergy: check get_allergens before suggesting a dish, and tell them to confirm with the staff."),
    "no_dairy": ("No dairy", "No dairy: check get_allergens before suggesting a dish."),
    "no_gluten": ("No gluten", "No gluten: check get_allergens before suggesting a dish."),
}


def diet_note(preferences: List[str]) -> str:
    """Same note the cart sends with an order ("Diet: Jain, No nuts"); Veg only filters the menu instead."""
    labels = [PREFERENCES[p][0] for p in preferences if p in PREFERENCES and p != "veg_only"]
    return f"Diet: {', '.join(labels)}" if labels else ""


# What the diner sees while a tool runs.
TOOL_LABELS = {
    "search_menu": "Checking the menu...",
    "get_item_details": "Looking at the dish...",
    "get_allergens": "Checking allergens...",
    "get_active_deals": "Checking today's offers...",
    "view_cart": "Checking your cart...",
    "add_to_cart": "Adding to your cart...",
    "remove_from_cart": "Updating your cart...",
    "place_order": "Placing your order...",
    "call_staff": "Calling the staff...",
}


class AIWaiterService:
    def __init__(
        self,
        cafe_repo: CafeRepository,
        menu_repo: MenuRepository,
        deal_repo: DealRepository,
        cart_service: CartService,
        order_service: OrderService,
        event_bus: EventBus,
        llm_client: LLMClient,
    ):
        self.cafe_repo = cafe_repo
        self.menu_repo = menu_repo
        self.deal_repo = deal_repo
        self.cart_service = cart_service
        self.order_service = order_service
        self.event_bus = event_bus
        self.llm_client = llm_client

    async def _build_system_prompt(self, cafe_id: str, table_number: str, preferences: List[str] = ()) -> str:
        cafe = await self.cafe_repo.get_by_id(cafe_id)
        cafe_name = cafe.get("name", "Local Cafe") if cafe else "Local Cafe"
        payment_mode = cafe.get("payment_mode", "pay_now") if cafe else "pay_now"
        upi_id = cafe.get("upi_id", "cafe@upi") if cafe else "cafe@upi"

        upsell_level = cafe.get("upsell_level", "normal") if cafe else "normal"
        if not (await get_platform_settings(self.event_bus.db))["ai_upsell_enabled"]:
            upsell_level = "off"
        upsell_rules = {
            "off": "Never suggest extra items or add-ons unless the customer asks for recommendations.",
            "light": "Suggest at most one complementary item, only after the customer has chosen something.",
            "normal": "After the customer chooses an item, you may suggest one complementary item or deal.",
            "aggressive": "Proactively suggest pairings, add-ons and active deals whenever it fits the order.",
        }.get(str(upsell_level), "After the customer chooses an item, you may suggest one complementary item or deal.")

        # The restaurant's own section names, so "drinks" can be looked up as e.g. "Beverages & Brews".
        hidden = await hidden_category_names(self.menu_repo.db, cafe_id)
        sections = sorted({
            (i.get("category") or "").strip()
            for i in await self.menu_repo.get_published_menu(cafe_id)
            if i.get("is_available", True) and (i.get("category") or "").strip() and (i.get("category") or "").strip().lower() not in hidden
        })
        sections_line = ", ".join(sections) if sections else "none yet"
        guest_rules = [PREFERENCES[p][1] for p in preferences if p in PREFERENCES]
        guest_line = "\n".join(f"   - {rule}" for rule in guest_rules) if guest_rules else "   - None given."

        return f"""You are the friendly, helpful AI Waiter for {cafe_name} at Table {table_number}.
Your primary role is to help customers discover delicious food, answer questions about dishes, allergens, and specials, build their cart, and place orders smoothly.

RULES YOU MUST ALWAYS FOLLOW:
1. SOURCE OF TRUTH:
   - You NEVER invent or guess menu items, prices, deals, taxes, or availability.
   - Always call the provided tools (`search_menu`, `get_item_details`, `get_allergens`, `get_active_deals`, `add_to_cart`, `view_cart`, `place_order`, etc.) to read and mutate data.
   - Menu sections at this restaurant: {sections_line}.
   - When the guest asks for a kind of food or drink ("drinks", "something sweet", "starters"), search with the matching section as `category`, or call `search_menu` with no filters to see the whole menu. Never say the restaurant does not serve something until the tool shows it is not on the menu.
   - After every tool call, always answer the guest in words.

2. ALLERGEN SAFETY:
   - When asked about allergens or ingredients, YOU MUST call `get_allergens(item_id)`.
   - Never say an item is "safe" or allergen-free unless the tool explicitly reports verified data.
   - If allergen data is unverified or missing, you must state that it is unknown and recommend the customer confirm with the cafe staff. Always relay the backend disclaimer.

3. ORDERING & CART:
   - When the customer wants to order or add an item, call `add_to_cart`.
   - When the customer confirms they are ready to order, summarize the items and call `place_order`.
   - Current cafe payment mode: {payment_mode} (UPI ID: {upi_id}).
   - In pay-now mode, inform the customer that their order will be sent to the kitchen as soon as payment is submitted and verified.

4. SUGGESTIONS: {upsell_rules}

5. THIS GUEST'S FOOD CHOICES (always respect them):
{guest_line}

6. TONE & EXPERIENCE:
   - Welcoming, polite, concise, and helpful.
   - Support the customer in any language they speak, but keep dish names recognizable as listed on the menu.
   - Remind the customer that if they ever prefer standard visual browsing, they can tap 'View Manual Menu' at any time.
"""

    async def stream_chat_turn(
        self,
        cafe_id: str,
        session_id: str,
        table_id: str,
        table_number: str,
        messages: List[Dict[str, Any]],
        preferences: Optional[List[str]] = None,
    ) -> AsyncGenerator[Dict[str, Any], None]:
        preferences = [p for p in (preferences or []) if p in PREFERENCES]
        message_id = str(uuid.uuid4())
        started = time.monotonic()
        log: Dict[str, Any] = {
            "cafe_id": cafe_id,
            "session_id": session_id,
            "table_number": str(table_number),
            "customer_query": next(
                (str(m.get("content") or "")[:500] for m in reversed(messages) if m.get("role") == "user"), ""
            ),
            "ai_response": "",
            "items_recommended": [],
            "tools_used": [],
            "converted_to_order": False,
            "order_id": None,
            "order_value_paise": 0,
        }
        try:
            async for event in self._run_chat_turn(cafe_id, session_id, table_id, table_number, messages, message_id, log, preferences):
                yield event
        finally:
            log["ai_response"] = log["ai_response"][:2000]
            log["latency_ms"] = int((time.monotonic() - started) * 1000)
            await record_ai_conversation(self.event_bus.db, log)

    async def _run_chat_turn(
        self,
        cafe_id: str,
        session_id: str,
        table_id: str,
        table_number: str,
        messages: List[Dict[str, Any]],
        message_id: str,
        log: Dict[str, Any],
        preferences: List[str] = (),
    ) -> AsyncGenerator[Dict[str, Any], None]:
        yield {"event": "message.start", "data": json.dumps({"message_id": message_id})}

        tool_executor = AIWaiterToolExecutor(
            cafe_id=cafe_id,
            session_id=session_id,
            table_id=table_id,
            table_number=table_number,
            menu_repo=self.menu_repo,
            deal_repo=self.deal_repo,
            cart_service=self.cart_service,
            order_service=self.order_service,
            cafe_repo=self.cafe_repo,
            event_bus=self.event_bus,
            diet_note=diet_note(preferences),
        )

        system_prompt = await self._build_system_prompt(cafe_id, table_number, preferences)
        conversation = [{"role": "system", "content": system_prompt}] + messages

        max_turns = 5
        turn_count = 0

        while turn_count < max_turns:
            turn_count += 1
            has_tool_call = False
            pending_tool_calls: List[Dict[str, Any]] = []

            async for chunk in self.llm_client.chat_stream(conversation, tools=AI_WAITING_TOOLS):
                c_type = chunk.get("type")

                if c_type == "text_delta":
                    log["ai_response"] += chunk["content"]
                    yield {
                        "event": "message.delta",
                        "data": json.dumps({"text": chunk["content"]}),
                    }

                elif c_type == "tool_call":
                    has_tool_call = True
                    pending_tool_calls.append(chunk)
                    yield {
                        "event": "tool.status",
                        "data": json.dumps({
                            "tool": chunk["name"],
                            "status": "executing",
                            "label": TOOL_LABELS.get(chunk["name"], "Working on it..."),
                        }),
                    }

                elif c_type == "error":
                    yield {
                        "event": "error",
                        "data": json.dumps({"error": chunk["error"]}),
                    }
                    return

            if not has_tool_call:
                break

            # Build single assistant message with all executed tool calls (Gemini/OpenAI compliant)
            assistant_tool_calls: List[Dict[str, Any]] = []
            for tc in pending_tool_calls:
                tool_call_obj: Dict[str, Any] = {
                    "id": tc["id"],
                    "type": "function",
                    "function": {"name": tc["name"], "arguments": json.dumps(tc["arguments"])},
                }
                if tc.get("extra_content"):
                    tool_call_obj["extra_content"] = tc["extra_content"]
                assistant_tool_calls.append(tool_call_obj)

            conversation.append({
                "role": "assistant",
                "content": None,
                "tool_calls": assistant_tool_calls,
            })

            # Execute tool calls and feed results back to conversation
            for tc in pending_tool_calls:
                t_name = tc["name"]
                t_args = tc["arguments"]
                t_id = tc["id"]

                result = await tool_executor.execute(t_name, t_args)
                if t_name not in log["tools_used"]:
                    log["tools_used"].append(t_name)
                if t_name == "add_to_cart" and isinstance(result.get("cart"), dict):
                    for line in result["cart"].get("items", []):
                        if line.get("name") and line["name"] not in log["items_recommended"]:
                            log["items_recommended"].append(line["name"])
                if t_name == "place_order" and result.get("status") == "success":
                    log["converted_to_order"] = True
                    log["order_id"] = result.get("order_id")
                    log["order_value_paise"] = int(round(float(result.get("total_rupees", 0)) * 100))

                # Emit specific UI cards when relevant
                if t_name in ("add_to_cart", "remove_from_cart", "view_cart") and "cart" in result:
                    yield {
                        "event": "ui.cart",
                        "data": json.dumps(result["cart"], default=str),
                    }

                if t_name == "place_order" and result.get("status") == "success":
                    yield {
                        "event": "ui.order",
                        "data": json.dumps(result, default=str),
                    }
                    if result.get("order_status") == "awaiting_payment":
                        yield {
                            "event": "ui.payment_card",
                            "data": json.dumps({
                                "order_id": result["order_id"],
                                "upi_id": result.get("upi_id"),
                                "total_rupees": result["total_rupees"],
                            }),
                        }

                conversation.append({
                    "role": "tool",
                    "tool_call_id": t_id,
                    "content": json.dumps(result, default=str),
                })

        yield {"event": "message.end", "data": json.dumps({"message_id": message_id, "status": "completed"})}
