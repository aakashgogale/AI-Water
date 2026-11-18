"""
The AI waiter conversation, stored on the table session (sessions.chat) instead of in the browser. It keeps
the tool calls and their results too, so the model remembers which dishes and cart lines it looked at, and the
browser can no longer send its own `system` or `tool` messages.
"""
from datetime import datetime, timezone
from typing import Any, Dict, List

# Entries kept per session (user, assistant and tool messages together). Older turns drop off.
MAX_ENTRIES = 40
# A stored tool result is cut to this many characters; the full result was already used in its own turn.
MAX_TOOL_RESULT_CHARS = 3000


async def load_chat(db, session_id: str) -> List[Dict[str, Any]]:
    doc = await db.sessions.find_one({"session_id": session_id}, {"chat": 1})
    return list((doc or {}).get("chat") or [])


def trim(entries: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Keeps the newest entries, starting at a user message so no tool result loses the call it answers."""
    if len(entries) <= MAX_ENTRIES:
        return entries
    kept = entries[-MAX_ENTRIES:]
    for i, entry in enumerate(kept):
        if entry.get("role") == "user":
            return kept[i:]
    return []


async def save_chat(db, session_id: str, entries: List[Dict[str, Any]]) -> None:
    for entry in entries:
        if entry.get("role") == "tool" and len(entry.get("content") or "") > MAX_TOOL_RESULT_CHARS:
            entry["content"] = entry["content"][:MAX_TOOL_RESULT_CHARS] + "...(cut)"
    await db.sessions.update_one(
        {"session_id": session_id},
        {"$set": {"chat": trim(entries), "chat_updated_at": datetime.now(timezone.utc)}},
    )


async def clear_chat(db, session_id: str) -> None:
    await db.sessions.update_one({"session_id": session_id}, {"$set": {"chat": []}})


def for_model(entries: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Stored entries in the chat-completions shape (drops our own bookkeeping fields)."""
    out = []
    for entry in entries:
        message = {k: v for k, v in entry.items() if k in ("role", "content", "tool_calls", "tool_call_id")}
        out.append(message)
    return out


def for_display(entries: List[Dict[str, Any]]) -> List[Dict[str, str]]:
    """What the diner sees: their messages and the waiter's words, without tool traffic."""
    return [
        {"role": e["role"], "content": e["content"]}
        for e in entries
        if e.get("role") in ("user", "assistant") and (e.get("content") or "").strip()
    ]
