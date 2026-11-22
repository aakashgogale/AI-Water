"""
One AI waiter turn: load the session's conversation, build a fresh prompt (menu, cart and orders included),
let the model answer and use tools, stream everything to the diner, then save the conversation back.
"""
import json
import time
import uuid
from typing import Any, AsyncGenerator, Dict, List, Optional
from app.logging import logger
from app.modules.ai_waiter import history
from app.modules.ai_waiter.context import PREFERENCES, build_context
from app.modules.ai_waiter.llm_client import LLMClient
from app.modules.ai_waiter.tools import TOOL_LABELS, AIWaiterToolExecutor, tool_definitions, tool_result_json
from app.modules.cart.service import CartService
from app.modules.platform.service import record_ai_conversation

# Model calls per turn. The last one is made without tools, so a turn always ends with words for the guest.
MAX_MODEL_CALLS = 6


def dish_cards(menu, text: str) -> List[Dict[str, Any]]:
    """The orderable dishes a reply names, as {id, name, price} cards (the app fills in photos and sizes)."""
    return [
        {"id": str(item["_id"]), "name": item.get("name"), "price": round(int(item.get("price_paise") or 0) / 100, 2)}
        for item in menu.mentions(text)
    ]


def _event(name: str, data: Any) -> Dict[str, str]:
    return {"event": name, "data": json.dumps(data, default=str, ensure_ascii=False)}


class AIWaiterService:
    def __init__(self, db, cart_service: CartService, llm_client: LLMClient):
        self.db = db
        self.cart_service = cart_service
        self.llm_client = llm_client

    async def stream_chat_turn(
        self,
        cafe_id: str,
        session_id: str,
        table_id: str,
        table_number: str,
        message: str,
        preferences: Optional[List[str]] = None,
    ) -> AsyncGenerator[Dict[str, Any], None]:
        preferences = [p for p in (preferences or []) if p in PREFERENCES]
        started = time.monotonic()
        log: Dict[str, Any] = {
            "cafe_id": cafe_id,
            "session_id": session_id,
            "table_number": str(table_number),
            "customer_query": message[:500],
            "ai_response": "",
            "items_recommended": [],
            "tools_used": [],
            # Set later, when the guest confirms a cart the waiter helped build (orders/router.py).
            "converted_to_order": False,
            "order_id": None,
            "order_value_paise": 0,
        }
        if hasattr(self.llm_client, "usage_meta"):
            self.llm_client.usage_meta = {"db": self.db, "feature": "ai_waiter", "cafe_id": cafe_id}
        try:
            async for event in self._run(cafe_id, session_id, table_id, table_number, message, preferences, log):
                yield event
        finally:
            log["ai_response"] = log["ai_response"][:2000]
            log["latency_ms"] = int((time.monotonic() - started) * 1000)
            await record_ai_conversation(self.db, log)

    async def _run(
        self,
        cafe_id: str,
        session_id: str,
        table_id: str,
        table_number: str,
        message: str,
        preferences: List[str],
        log: Dict[str, Any],
    ) -> AsyncGenerator[Dict[str, Any], None]:
        message_id = str(uuid.uuid4())
        yield _event("message.start", {"message_id": message_id})

        chat = await history.load_chat(self.db, session_id)
        chat.append({"role": "user", "content": message})
        try:
            context = await build_context(self.db, cafe_id, session_id, table_id, table_number, preferences, self.cart_service)
            executor = AIWaiterToolExecutor(
                db=self.db, cafe_id=cafe_id, session_id=session_id, table_id=table_id, table_number=table_number,
                menu=context.menu, cart_service=self.cart_service, preferences=context.preferences,
            )
            tools = tool_definitions(context.menu)

            for call_no in range(1, MAX_MODEL_CALLS + 1):
                conversation = [{"role": "system", "content": context.prompt}] + history.for_model(chat)
                text = ""
                tool_calls: List[Dict[str, Any]] = []
                async for chunk in self.llm_client.chat_stream(conversation, tools=tools if call_no < MAX_MODEL_CALLS else None):
                    kind = chunk.get("type")
                    if kind == "text_delta":
                        text += chunk["content"]
                        log["ai_response"] += chunk["content"]
                        yield _event("message.delta", {"text": chunk["content"]})
                    elif kind == "tool_call":
                        tool_calls.append(chunk)
                        yield _event("tool.status", {
                            "tool": chunk["name"], "status": "executing", "label": TOOL_LABELS.get(chunk["name"], "Working on it..."),
                        })
                    elif kind == "error":
                        yield _event("error", {"error": chunk["error"]})
                        return

                if not tool_calls:
                    if text.strip():
                        reply = {"role": "assistant", "content": text}
                        # Dishes the reply names become cards with an ADD button (kept with the message for reloads).
                        dishes = dish_cards(context.menu, log["ai_response"])
                        if dishes:
                            reply["dishes"] = dishes
                            yield _event("ui.dishes", {"items": dishes})
                        chat.append(reply)
                    break

                # One assistant message carrying every call (OpenAI / Gemini shape), then one result per call.
                chat.append({
                    "role": "assistant",
                    "content": text or None,
                    "tool_calls": [
                        {
                            "id": tc["id"],
                            "type": "function",
                            "function": {"name": tc["name"], "arguments": json.dumps(tc["arguments"])},
                            **({"extra_content": tc["extra_content"]} if tc.get("extra_content") else {}),
                        }
                        for tc in tool_calls
                    ],
                })
                for tc in tool_calls:
                    outcome = await executor.execute(tc["name"], tc["arguments"])
                    if tc["name"] not in log["tools_used"]:
                        log["tools_used"].append(tc["name"])
                    if tc["name"] == "add_item" and "error" not in outcome.result:
                        dish = context.menu.find(tc["arguments"].get("item"))
                        if dish and dish["name"] not in log["items_recommended"]:
                            log["items_recommended"].append(dish["name"])
                    if outcome.cart is not None:
                        yield _event("ui.cart", outcome.cart.model_dump(mode="json", exclude={"removed"}))
                    if outcome.checkout:
                        yield _event("ui.checkout", {"total_paise": outcome.cart.total_paise, "item_count": sum(l.quantity for l in outcome.cart.items)})
                    chat.append({"role": "tool", "tool_call_id": tc["id"], "content": tool_result_json(outcome)})
        finally:
            try:
                await history.save_chat(self.db, session_id, chat)
            except Exception as exc:  # the diner already has the reply; a lost save must not cut it off
                logger.error(f"Could not save AI waiter chat for session {session_id}: {exc}")

        yield _event("message.end", {"message_id": message_id, "status": "completed"})
