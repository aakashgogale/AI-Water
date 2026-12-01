"""
M5c PR 5: the daily routine: today's count sheet (key items, retry-safe, variance in ₹), wastage reasons, and the
suggested purchase list (same-weekday average, minus free stock, plus the minimum, whole packs) with its accuracy.
"""
from datetime import date, datetime, time, timedelta, timezone

import pytest
from bson import ObjectId

from app.modules.inventory import daily
from app.timeutil import IST
from tests.conftest import bearer
from tests.test_inventory import _setup


def test_forecast_and_packs():
    today = date(2026, 12, 8)  # a Tuesday
    tuesdays = {today - timedelta(weeks=w): 2_000_000 for w in range(1, 5)}
    use = {**tuesdays, today - timedelta(days=1): 9_000_000}  # Monday's rush doesn't count for Tuesday
    assert daily.forecast_for(use, today, today) == 2_000_000
    assert daily.forecast_for({}, today, today) is None
    assert daily.round_to_pack(2_100_000, 1_000_000) == 3_000_000 and daily.round_to_pack(700, None) == 700


@pytest.mark.asyncio
async def test_count_sheet_and_suggestions(client, world):
    ids = await _setup(client, world)  # milk 10 L (min 2 L), coffee beans 1 kg, sugar 1 kg
    db, owner, cafe = world["db"], bearer(world["owner_a"]), world["cafe_a"]
    await client.post("/v1/inventory/setup/key-ingredients", json={"items": [{"name": "Milk", "base": "ml"}]}, headers=owner)
    today = (await client.get("/v1/inventory/today", headers=owner)).json()
    assert [i["name"] for i in today["items"]] == ["Milk"] and not today["items"][0]["counted_today"]
    assert {r["key"] for r in today["wastage_reasons"]} >= {"burnt", "expired", "spilled", "staff_meal"}
    sheet = {"client_ref": "count-day-1", "lines": [{"ingredient_id": ids["milk"], "quantity": "9.5", "unit": "l"}]}
    first = (await client.post("/v1/inventory/counts", json=sheet, headers=owner)).json()
    assert first["lines"][0]["variance_milli"] == -500_000 and first["variance_paise"] == -3_000  # 0.5 L at ₹60/L
    await client.post("/v1/inventory/counts", json=sheet, headers=owner)  # a retry posts nothing more
    assert await db.stock_movements.count_documents({"cafe_id": cafe, "kind": "count"}) == 1
    assert (await client.get("/v1/inventory/today", headers=owner)).json()["items"][0]["counted_today"] is True
    # History: 3 L of milk used on each of the last four same weekdays.
    now_ist = datetime.now(timezone.utc).astimezone(IST).date()
    for w in range(1, 5):
        at = datetime.combine(now_ist - timedelta(weeks=w), time(13), tzinfo=IST).astimezone(timezone.utc)
        await db.stock_movements.insert_one({"cafe_id": cafe, "ingredient_id": ids["milk"], "kind": "sale", "qty_milli": -3_000_000,
                                             "cost_mp": 6_000_000, "key": f"hist-{w}", "at": at})
    await db.ingredients.update_one({"_id": ObjectId(ids["milk"])}, {"$set": {"on_hand_milli": 1_000_000, "pack_milli": 1_000_000}})
    s = (await client.get("/v1/inventory/suggested-purchases", headers=owner)).json()
    milk = next(x for x in s["lines"] if x["name"] == "Milk")
    assert milk["suggest_milli"] == 4_000_000  # 3 L use + 2 L minimum − 1 L in stock = 4 L (whole packs)
    assert "last 4 weeks" in milk["why"] and milk["cost_paise"] == 24_000
    assert await db.purchase_forecasts.count_documents({"cafe_id": cafe}) == 1
    # Accuracy: yesterday's saved forecast against what was really used.
    yesterday = now_ist - timedelta(days=1)
    await db.purchase_forecasts.insert_one({"cafe_id": cafe, "day": yesterday.isoformat(),
                                            "lines": [{"ingredient_id": ids["milk"], "forecast_milli": 2_000_000}]})
    at = datetime.combine(yesterday, time(13), tzinfo=IST).astimezone(timezone.utc)
    await db.stock_movements.insert_one({"cafe_id": cafe, "ingredient_id": ids["milk"], "kind": "sale", "qty_milli": -2_500_000,
                                         "cost_mp": 6_000_000, "key": "yday", "at": at})
    acc = (await client.get("/v1/inventory/suggested-purchases", headers=owner)).json()["accuracy"]
    assert acc["days"] == 1 and acc["percent"] == 80  # off by 0.5 L of 2.5 L
    other = bearer(world["owner_b"])
    await client.put("/v1/inventory/settings", json={"mode": "smart"}, headers=other)
    assert (await client.get("/v1/inventory/suggested-purchases", headers=other)).json()["lines"] == []
    assert date


@pytest.mark.asyncio
async def test_wastage_log_filter_and_value(client, world):
    ids = await _setup(client, world)  # milk bought at ₹60/L
    owner = bearer(world["owner_a"])
    r = await client.post(f"/v1/inventory/ingredients/{ids['milk']}/wastage", json={"quantity": "500", "unit": "ml", "reason": "Spilled", "client_ref": "waste-0001"},
                          headers=owner)
    assert r.status_code == 200, r.text
    log = (await client.get("/v1/inventory/movements", params={"kind": "wastage"}, headers=owner)).json()["items"]
    assert len(log) == 1 and log[0]["ref"]["reason"] == "Spilled" and log[0]["value_paise"] == 3_000
