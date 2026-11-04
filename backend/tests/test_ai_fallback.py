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


# ----------------------------------------------------------------------------- menu search the waiter uses

def executor(world):
    from app.modules.ai_waiter.tools import AIWaiterToolExecutor
    from app.modules.cafes.repository import CafeRepository
    from app.modules.menu.repository import DealRepository, MenuRepository

    db = world["db"]
    return AIWaiterToolExecutor(
        cafe_id=world["cafe_a"], session_id="s", table_id="t", table_number="2",
        menu_repo=MenuRepository(db), deal_repo=DealRepository(db), cart_service=None,
        order_service=None, cafe_repo=CafeRepository(db), event_bus=None,
    )


@pytest.mark.asyncio
async def test_menu_search_understands_how_guests_ask(world):
    search = executor(world).execute
    names = lambda res: [i["name"] for i in res["items"]]

    # words in any order, plural or singular
    assert names(await search("search_menu", {"query": "burgers"}))[0] == "Signature Crispy Burger"
    assert "Paneer Tikka Roll" in names(await search("search_menu", {"query": "roll paneer"}))
    # part of a section name finds the section
    assert names(await search("search_menu", {"category": "beverages"})) == ["Classic Cold Coffee"]
    # a word the menu never uses: the whole menu comes back instead of "we don't have that"
    drinks = await search("search_menu", {"query": "drinks"})
    assert drinks["items"] == [] and drinks["no_exact_match"] is True
    assert "Classic Cold Coffee" in [i["name"] for i in drinks["full_menu"]]
    # veg uses the same rule as the menu page
    assert len((await search("search_menu", {"dietary_tag": "veg"}))["items"]) == 4
    assert (await search("search_menu", {"dietary_tag": "non-veg"}))["no_exact_match"] is True


@pytest.mark.asyncio
async def test_menu_search_skips_switched_off_sections(world):
    await world["db"].menu_categories.update_many({"cafe_id": world["cafe_a"], "name": "Burgers & Wraps"}, {"$set": {"is_active": False}})
    res = await executor(world).execute("search_menu", {"query": "burger"})
    assert res["items"] == [] and all(i["category"] != "Burgers & Wraps" for i in res["full_menu"])


def test_a_blank_fallback_setting_keeps_the_default_backups():
    assert [p[2] for p in chain(fallbacks="").ai_providers()] == ["main-model", "gemini-2.5-flash", "gemini-2.5-flash-lite"]
