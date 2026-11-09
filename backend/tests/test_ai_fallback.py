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
