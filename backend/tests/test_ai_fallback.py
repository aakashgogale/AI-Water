import pytest
from app.config import Settings
from app.modules.ai_waiter import llm_client as llm_module
from app.modules.ai_waiter.llm_client import BUSY_MESSAGE, LLMClient


def chain(primary="main-model", fallbacks="backup-a,backup-b", **extra):
    return Settings(AI_API_KEY="k", AI_BASE_URL="https://ai.example/", AI_MODEL=primary, AI_FALLBACK_MODEL=fallbacks, **extra)


def test_fallback_models_reuse_the_main_key_and_skip_duplicates():
    assert [p[2] for p in chain().ai_providers()] == ["main-model", "backup-a", "backup-b"]
    assert [p[2] for p in chain(primary="backup-a").ai_providers()] == ["backup-a", "backup-b"]
    other = chain(AI_FALLBACK_API_KEY="k2", AI_FALLBACK_BASE_URL="https://other.example/").ai_providers()
    assert other[1] == ("https://other.example/", "k2", "backup-a")
    assert Settings(AI_API_KEY="", AI_FALLBACK_API_KEY="").ai_providers() == []


def fake_models(monkeypatch, behaviour):
    """behaviour: model -> list of events to yield, or an exception to raise before any output."""
    calls = []

    async def stream_once(self, base_url, api_key, model, messages, tools):
        calls.append(model)
        result = behaviour[model]
        if isinstance(result, Exception):
            raise result
        for event in result:
            yield event

    monkeypatch.setattr(LLMClient, "_stream_once", stream_once)
    monkeypatch.setattr(llm_module, "_down_until", {})
    return calls


async def collect(client):
    return [e async for e in client.chat_stream([{"role": "user", "content": "helo"}])]


@pytest.mark.asyncio
async def test_an_overloaded_model_is_answered_by_the_backup_and_skipped_for_a_while(monkeypatch):
    client = LLMClient()
    client.providers = [("u", "k", "main"), ("u", "k", "backup")]
    hello = [{"type": "text_delta", "content": "Hello!"}, {"type": "finish"}]
    calls = fake_models(monkeypatch, {"main": RuntimeError("503 high demand"), "backup": hello})

    assert await collect(client) == hello
    assert calls == ["main", "backup"]

    # the next turn goes straight to the backup instead of waiting on the main model again
    calls.clear()
    assert await collect(client) == hello
    assert calls == ["backup"]


@pytest.mark.asyncio
async def test_when_every_model_fails_the_diner_gets_a_plain_message(monkeypatch):
    client = LLMClient()
    client.providers = [("u", "k", "main"), ("u", "k", "backup")]
    fake_models(monkeypatch, {"main": RuntimeError("Error code: 503 - [{'error': ...}]"), "backup": TimeoutError()})
    assert await collect(client) == [{"type": "error", "error": BUSY_MESSAGE}]


@pytest.mark.asyncio
async def test_an_empty_reply_is_answered_by_the_next_model(monkeypatch):
    client = LLMClient()
    client.providers = [("u", "k", "main"), ("u", "k", "backup")]
    answer = [{"type": "text_delta", "content": "Yes, WELCOME50 gives 50% off."}, {"type": "finish"}]
    calls = fake_models(monkeypatch, {"main": llm_module.EmptyReplyError("main returned an empty reply"), "backup": answer})
    assert await collect(client) == answer and calls == ["main", "backup"]


# ----------------------------------------------------------------------------- usage tracking never breaks a reply

class StrictDatabase:
    """Behaves like a real PyMongo/Motor database: it refuses bool(), which mongomock does not."""

    def __init__(self, fail_insert=False):
        self.docs = []
        self.fail_insert = fail_insert
        outer = self

        class Calls:
            async def insert_one(self, doc):
                if outer.fail_insert:
                    raise ConnectionError("database unreachable")
                outer.docs.append(doc)

        self.ai_calls = Calls()

    def __bool__(self):
        raise NotImplementedError("Database objects do not implement truth value testing or bool()")


@pytest.mark.asyncio
async def test_a_reply_finishes_and_is_recorded_with_a_real_database_object(monkeypatch):
    db = StrictDatabase()
    client = LLMClient()
    client.providers = [("u", "k", "main"), ("u", "k", "backup")]
    client.usage_meta = {"db": db, "feature": "ai_waiter", "cafe_id": "c1"}
    hello = [{"type": "text_delta", "content": "Hello!"}, {"type": "finish"}]
    fake_models(monkeypatch, {"main": RuntimeError("503 high demand"), "backup": hello})

    assert await collect(client) == hello  # the backup still answers after the failed attempt is recorded
    assert [(d["model"], d["ok"], d["feature"], d["cafe_id"]) for d in db.docs] == [
        ("main", False, "ai_waiter", "c1"), ("backup", True, "ai_waiter", "c1")]


@pytest.mark.asyncio
async def test_usage_tracking_that_cannot_write_does_not_break_the_reply(monkeypatch):
    client = LLMClient()
    client.providers = [("u", "k", "main")]
    client.usage_meta = {"db": StrictDatabase(fail_insert=True), "feature": "ai_waiter", "cafe_id": "c1"}
    hello = [{"type": "text_delta", "content": "Hello!"}, {"type": "finish"}]
    fake_models(monkeypatch, {"main": hello})
    assert await collect(client) == hello


# ----------------------------------------------------------------------------- Gemini thought signatures

def tool_turn(call):
    return [{"role": "user", "content": "Add 1 Extra Shot"},
            {"role": "assistant", "content": None, "tool_calls": [call]},
            {"role": "tool", "tool_call_id": call["id"], "content": "{}"}]


def test_gemini_gets_a_thought_signature_on_every_earlier_tool_call():
    unsigned = {"id": "a", "type": "function", "function": {"name": "add_item", "arguments": "{}"}}
    signed = {**unsigned, "id": "b", "extra_content": {"google": {"thought_signature": "real-sig"}}}
    history = tool_turn(unsigned) + tool_turn(signed)
    gemini = "https://generativelanguage.googleapis.com/v1beta/openai/"

    sent = llm_module.messages_for_provider(gemini, history)
    signatures = [m["tool_calls"][0]["extra_content"]["google"]["thought_signature"] for m in sent if m.get("tool_calls")]
    # a call made by a backup model gets the placeholder; a model's own signature is kept
    assert signatures == [llm_module.PLACEHOLDER_THOUGHT_SIGNATURE, "real-sig"]
    assert "extra_content" not in unsigned  # the stored conversation is not changed

    other = llm_module.messages_for_provider("https://ai.example/", history)
    assert all("extra_content" not in m["tool_calls"][0] for m in other if m.get("tool_calls"))


# ----------------------------------------------------------------------------- reply speed

GEMINI = "https://generativelanguage.googleapis.com/v1beta/openai/"


def test_thinking_is_turned_down_on_gemini_and_can_be_overridden(monkeypatch):
    effort = llm_module.reasoning_effort_for
    monkeypatch.setattr(llm_module.settings, "AI_REASONING_EFFORT", "auto")
    assert effort(GEMINI, "gemini-3.1-flash-lite") == "minimal"
    assert effort(GEMINI, "gemini-2.5-flash") == "none" and effort(GEMINI, "gemini-2.5-flash-lite") == "none"
    assert effort("https://ai.example/", "gemini-3.1-flash-lite") is None  # other providers keep their defaults
    monkeypatch.setattr(llm_module.settings, "AI_REASONING_EFFORT", "off")
    assert effort(GEMINI, "gemini-3.1-flash-lite") is None
    monkeypatch.setattr(llm_module.settings, "AI_REASONING_EFFORT", "low")
    assert effort(GEMINI, "gemini-2.5-flash") == "low"


@pytest.mark.asyncio
async def test_a_model_that_rejects_the_thinking_setting_is_called_without_it(monkeypatch):
    from types import SimpleNamespace

    sent = []

    class Rejected(Exception):
        status_code = 400

    async def chunks():
        yield SimpleNamespace(usage=None, choices=[SimpleNamespace(delta=SimpleNamespace(content="Hello!", tool_calls=None))])

    class Completions:
        async def create(self, **kwargs):
            sent.append("reasoning_effort" in kwargs)
            if "reasoning_effort" in kwargs:
                raise Rejected("Error code: 400 - reasoning_effort is not supported for this model")
            return chunks()

    monkeypatch.setattr(llm_module, "_client", lambda base_url, api_key: SimpleNamespace(chat=SimpleNamespace(completions=Completions())))
    monkeypatch.setattr(llm_module, "_no_reasoning_effort", set())
    monkeypatch.setattr(llm_module.settings, "AI_REASONING_EFFORT", "auto")

    events = [e async for e in LLMClient()._stream_once(GEMINI, "k", "gemini-9-test", [{"role": "user", "content": "hi"}], None)]
    assert events[0] == {"type": "text_delta", "content": "Hello!"} and sent == [False]  # unknown model: nothing sent

    events = [e async for e in LLMClient()._stream_once(GEMINI, "k", "gemini-3-test", [{"role": "user", "content": "hi"}], None)]
    assert events[0]["content"] == "Hello!" and sent == [False, True, False]  # rejected once, then retried without it
    assert "gemini-3-test" in llm_module._no_reasoning_effort


@pytest.mark.asyncio
async def test_the_prompt_starts_the_same_for_every_table_so_it_can_be_cached(world):
    from app.modules.ai_waiter.context import build_context
    from app.modules.cart.router import get_cart_service

    db = world["db"]
    tables = (await db.tables.find({"cafe_id": world["cafe_a"]}).to_list(length=None))[:2]
    prompts = [
        (await build_context(db, world["cafe_a"], f"s-{t['number']}", str(t["_id"]), str(t["number"]), [], get_cart_service(db))).prompt
        for t in tables
    ]
    assert len(prompts) == 2 and prompts[0] != prompts[1]
    shared = prompts[0].split("\nTABLE\n")[0]
    assert prompts[1].startswith(shared) and "MENU" in shared and "TODAY'S OFFERS" in shared
    assert f"Table {tables[1]['number']}" in prompts[1].split("\nTABLE\n")[1]


# ----------------------------------------------------------------------------- the menu the waiter sees

@pytest.mark.asyncio
async def test_menu_index_lists_every_orderable_dish_with_a_short_code(world):
    from app.modules.ai_waiter.menu_index import load_menu_index
    from app.modules.menu.repository import MenuRepository

    menu = await load_menu_index(MenuRepository(world["db"]), world["cafe_a"])
    text = menu.as_prompt_text()
    coffee = next(i for i in menu.items if i["name"] == "Classic Cold Coffee")
    code = menu.code(coffee["_id"])
    assert len(code) == 6 and f"- {code} Classic Cold Coffee · ₹120 · veg" in text
    # the short code and the full id both find the dish; anything else finds nothing
    assert menu.find(code) is coffee and menu.find(str(coffee["_id"])) is coffee and menu.find("zzzzzz") is None
    assert menu.fits_in_prompt


@pytest.mark.asyncio
async def test_menu_index_skips_switched_off_sections_and_sold_out_dishes(world):
    from app.modules.ai_waiter.menu_index import load_menu_index
    from app.modules.menu.repository import MenuRepository

    db = world["db"]
    await db.menu_categories.update_many({"cafe_id": world["cafe_a"], "name": "Burgers & Wraps"}, {"$set": {"is_active": False}})
    await db.menu_items.update_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"}, {"$set": {"is_available": False}})
    names = [i["name"] for i in (await load_menu_index(MenuRepository(db), world["cafe_a"])).items]
    assert "Classic Cold Coffee" not in names and all("Burger" not in n for n in names) and names


@pytest.mark.asyncio
async def test_a_large_menu_is_searched_instead_of_listed(world, monkeypatch):
    from app.modules.ai_waiter import menu_index
    from app.modules.ai_waiter.tools import AIWaiterToolExecutor, tool_definitions
    from app.modules.menu.repository import MenuRepository

    menu = await menu_index.load_menu_index(MenuRepository(world["db"]), world["cafe_a"])
    assert "search_menu" not in [t["function"]["name"] for t in tool_definitions(menu)]
    monkeypatch.setattr(menu_index, "PROMPT_MENU_LIMIT", 2)
    assert not menu.fits_in_prompt and "search_menu" in [t["function"]["name"] for t in tool_definitions(menu)]

    search = AIWaiterToolExecutor(world["db"], world["cafe_a"], "s", "t", "2", menu, cart_service=None).execute
    # words in any order, plural or singular
    assert (await search("search_menu", {"query": "burgers"})).result["dishes"][0].split(" · ")[0].endswith("Signature Crispy Burger")
    assert any("Paneer Tikka Roll" in d for d in (await search("search_menu", {"query": "roll paneer"})).result["dishes"])


def test_a_blank_fallback_setting_keeps_the_default_backups():
    assert [p[2] for p in chain(fallbacks="").ai_providers()] == ["main-model", "gemini-2.5-flash", "gemini-2.5-flash-lite"]
