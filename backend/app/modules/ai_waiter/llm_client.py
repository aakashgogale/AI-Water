import json
import time
from typing import Any, AsyncGenerator, Dict, List, Optional, Tuple
import httpx
from openai import AsyncOpenAI
from app.config import settings
from app.logging import logger

# How long one model may take to start its reply (or pause mid-reply) before the next model is tried.
# Overloaded models sometimes hang for a minute; diners should not watch "Thinking..." that long.
ATTEMPT_TIMEOUT = httpx.Timeout(15.0, connect=8.0)
# A model that just failed is tried last for this long, so each turn doesn't wait on it again. Used-up quota
# (429, e.g. the free tier's daily limit) lasts much longer than a moment of high demand.
COOLDOWN_S = 60
QUOTA_COOLDOWN_S = 15 * 60
BUSY_MESSAGE = "The AI waiter is busy right now. Please try again in a moment, or order from the menu."

class EmptyReplyError(RuntimeError):
    """The model finished without text or a tool call."""


_clients: Dict[Tuple[str, str], AsyncOpenAI] = {}
_down_until: Dict[str, float] = {}


def _client(base_url: str, api_key: str) -> AsyncOpenAI:
    # No SDK retries: a failed model is answered by the next one at once instead of after a back-off.
    key = (base_url, api_key)
    if key not in _clients:
        _clients[key] = AsyncOpenAI(base_url=base_url, api_key=api_key, timeout=ATTEMPT_TIMEOUT, max_retries=0)
    return _clients[key]


class LLMClient:
    def __init__(
        self,
        base_url: Optional[str] = None,
        api_key: Optional[str] = None,
        model: Optional[str] = None,
    ):
        if base_url or api_key or model:
            self.providers = [(base_url or settings.AI_BASE_URL, api_key or settings.AI_API_KEY or "not-needed-for-mock", model or settings.AI_MODEL)]
        else:
            self.providers = settings.ai_providers() or [(settings.AI_BASE_URL, "not-needed-for-mock", settings.AI_MODEL)]

    def _in_order(self) -> List[Tuple[str, str, str]]:
        now = time.monotonic()
        healthy = [p for p in self.providers if _down_until.get(p[2], 0) <= now]
        return healthy + [p for p in self.providers if p not in healthy]

    async def chat_stream(
        self,
        messages: List[Dict[str, Any]],
        tools: Optional[List[Dict[str, Any]]] = None,
    ) -> AsyncGenerator[Dict[str, Any], None]:
        """
        Streams completion and normalizes token deltas and tool-call chunks. If a model fails before it has said
        anything (overloaded, rate-limited, timed out), the next configured model answers instead.
        """
        last_error: Optional[Exception] = None
        for base_url, api_key, model in self._in_order():
            replied = False
            try:
                async for event in self._stream_once(base_url, api_key, model, messages, tools):
                    if event["type"] == "tool_call" or (event["type"] == "text_delta" and event["content"].strip()):
                        replied = True
                    yield event
                return
            except Exception as e:
                last_error = e
                logger.warning(f"AI model {model} failed{' mid-reply' if replied else ''}: {type(e).__name__}: {e}")
                quota = getattr(e, "status_code", None) == 429
                _down_until[model] = time.monotonic() + (QUOTA_COOLDOWN_S if quota else COOLDOWN_S)
                if replied:
                    break  # part of the reply is already on the diner's screen; it cannot be restarted
        logger.error(f"LLM streaming error: {last_error}")
        yield {"type": "error", "error": BUSY_MESSAGE}

    async def _stream_once(
        self,
        base_url: str,
        api_key: str,
        model: str,
        messages: List[Dict[str, Any]],
        tools: Optional[List[Dict[str, Any]]],
    ) -> AsyncGenerator[Dict[str, Any], None]:
        kwargs: Dict[str, Any] = {
            "model": model,
            "messages": messages,
            "stream": True,
        }
        if tools:
            kwargs["tools"] = tools
            kwargs["tool_choice"] = "auto"

        stream = await _client(base_url, api_key).chat.completions.create(**kwargs)

        current_tool_calls: Dict[int, Dict[str, Any]] = {}
        said_something = False

        async for chunk in stream:
            delta = chunk.choices[0].delta if chunk.choices else None
            if not delta:
                continue

            # Stream text chunks
            if delta.content:
                said_something = said_something or bool(delta.content.strip())
                yield {"type": "text_delta", "content": delta.content}

            # Accumulate tool calls
            if delta.tool_calls:
                for tc in delta.tool_calls:
                    idx = tc.index if tc.index is not None else 0
                    if idx not in current_tool_calls:
                        current_tool_calls[idx] = {
                            "id": tc.id or f"call_{idx}",
                            "name": tc.function.name if tc.function and tc.function.name else "",
                            "arguments": "",
                            "extra_content": None,
                        }
                    if tc.id and not current_tool_calls[idx]["id"]:
                        current_tool_calls[idx]["id"] = tc.id
                    if tc.function and tc.function.name:
                        current_tool_calls[idx]["name"] = tc.function.name
                    if tc.function and tc.function.arguments:
                        current_tool_calls[idx]["arguments"] += tc.function.arguments
                    if hasattr(tc, "extra_content") and tc.extra_content:
                        current_tool_calls[idx]["extra_content"] = tc.extra_content

        # Some models (e.g. gemini-2.5-flash-lite after a tool result) end with nothing at all; let the next one answer.
        if not said_something and not current_tool_calls:
            raise EmptyReplyError(f"{model} returned an empty reply")

        # Yield accumulated complete tool calls if any
        for idx, tc_data in current_tool_calls.items():
            parsed_args = {}
            try:
                if tc_data["arguments"]:
                    parsed_args = json.loads(tc_data["arguments"])
            except Exception as e:
                logger.warning(f"Could not parse tool call arguments '{tc_data['arguments']}': {e}")

            yield {
                "type": "tool_call",
                "id": tc_data["id"],
                "name": tc_data["name"],
                "arguments": parsed_args,
                "extra_content": tc_data.get("extra_content"),
            }

        yield {"type": "finish"}
