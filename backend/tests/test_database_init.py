import pytest
from app.config import Settings
from app.database import INDEX_SPECS, init_db_indexes


def spec(collection, first_key):
    return next(opts for c, keys, opts in INDEX_SPECS if c == collection and keys[0][0] == first_key and len(keys) <= 2)


def test_optional_unique_indexes_are_partial_not_sparse():
    # Sparse still indexes explicit nulls / empty arrays, so a 2nd order without a UTR or idempotency key would collide.
    for collection, key in (("orders", "idempotency_key"), ("settlements", "utr")):
        opts = spec(collection, key)
        assert opts["unique"] and "sparse" not in opts
        assert opts["partialFilterExpression"] == {key: {"$type": "string"}}
    utr = next(o for c, k, o in INDEX_SPECS if c == "orders" and ("payments.utr", 1) in k)
    assert utr["unique"] and utr["partialFilterExpression"] == {"payments.utr": {"$type": "string"}}


@pytest.mark.asyncio
async def test_init_is_idempotent_and_seeds_platform_data(async_db):
    await init_db_indexes(async_db)
    await init_db_indexes(async_db)
    assert await async_db.plans.count_documents({}) == 3
    assert await async_db.platform_settings.count_documents({}) == 1
    assert await async_db.staff_users.count_documents({"role": "platform_admin"}) == 1


def test_production_refuses_unsafe_configuration():
    with pytest.raises(ValueError, match="SECRET_KEY"):
        Settings(ENVIRONMENT="production", CORS_ORIGINS="https://app.example.com")
    with pytest.raises(ValueError, match="CORS_ORIGINS"):
        Settings(ENVIRONMENT="production", SECRET_KEY="x" * 40, CORS_ORIGINS="*")
    ok = Settings(ENVIRONMENT="production", SECRET_KEY="x" * 40, CORS_ORIGINS="https://a.com, https://b.com")
    assert ok.cors_origin_list == ["https://a.com", "https://b.com"] and ok.is_production


@pytest.mark.asyncio
async def test_app_lifespan_starts_and_stops_cleanly(async_db, monkeypatch):
    import app.main as main_module
    import app.database as database

    async def fake_connect():
        database.db = async_db
        return async_db

    async def fake_close():
        return None

    monkeypatch.setattr(main_module, "connect_to_mongodb", fake_connect)
    monkeypatch.setattr(main_module, "close_mongodb_connection", fake_close)

    async with main_module.lifespan(main_module.app):
        assert await async_db.plans.count_documents({}) == 3  # indexes + seed ran on startup
        assert await async_db.staff_users.count_documents({"role": "platform_admin"}) == 1


@pytest.mark.asyncio
async def test_old_plan_wording_is_replaced_but_admin_edits_are_kept(async_db):
    from app.database import seed_initial_data
    from app.modules.platform.service import DEFAULT_PLANS, LEGACY_PLAN_COPY

    old = LEGACY_PLAN_COPY["plan_enterprise"]
    await async_db.plans.insert_one({"_id": "plan_enterprise", "key": "enterprise", "name": "Enterprise Cloud", **old})
    await async_db.plans.insert_one({"_id": "plan_pro", "key": "pro", "name": "Growth Pro", "features": ["Our own words"]})
    await seed_initial_data(async_db)

    ent = await async_db.plans.find_one({"_id": "plan_enterprise"})
    new = next(p for p in DEFAULT_PLANS if p["_id"] == "plan_enterprise")
    assert ent["features"] == new["features"] and ent["badge"] == new["badge"] and "commission" not in ent["tagline"]
    assert (await async_db.plans.find_one({"_id": "plan_pro"}))["features"] == ["Our own words"]
