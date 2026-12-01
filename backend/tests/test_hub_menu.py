"""
Aggregator Hub PR 3: menu sync. Per-platform price rules (master prices untouched), sections and overrides, the
diff against what the platform last accepted, publish through the platform's lane (snapshot only on success), and
sold-out on every platform (one tap, or a dish going off anywhere).
"""
import pytest
from bson import ObjectId

from app.core import jobs
from app.core.breaker import reset_all
from app.modules.hub import inbox, menusync, registry, service
from tests.conftest import bearer
from tests.test_hub_intake import _drain, _setup


def test_price_rule_and_diff():
    rule = {**menusync.DEFAULT_RULE, "percent_bp": 1200, "round_to": 500}
    assert menusync.channel_price(10_000, rule) == 11_500  # ₹112 → next ₹5
    assert menusync.channel_price(10_000, {**rule, "percent_bp": 0, "round_to": 100}) == 10_000
    items = [{"_id": "a", "name": "Tea", "price_paise": 2_000, "category": "Drinks"}, {"_id": "b", "name": "Cake", "price_paise": 9_000, "category": "Bakes"},
             {"_id": "c", "name": "Old", "price_paise": 1_000, "status": "archived"}]
    built = menusync.build(items, {**rule, "sections": ["Drinks"]})
    assert list(built) == ["a"] and built["a"]["price_paise"] == 2_500
    hidden = menusync.build(items, {**rule, "overrides": {"a": {"hidden": True}, "b": {"price_paise": 9_900}}})
    assert list(hidden) == ["b"] and hidden["b"]["price_paise"] == 9_900
    d = menusync.diff({"a": {**built["a"], "price_paise": 2_000}, "z": {"name": "Gone", "price_paise": 1}}, {**built, "b": hidden["b"]})
    assert [x["id"] for x in d["added"]] == ["b"] and [x["id"] for x in d["removed"]] == ["z"] and d["price"][0]["to"] == 2_500


@pytest.fixture(autouse=True)
def fresh():
    jobs.reset_for_tests()
    service.register_jobs()
    inbox.register_jobs()
    reset_all()
    registry.reset()
    yield


@pytest.mark.asyncio
async def test_publish_and_sold_out_everywhere(client, world):
    db, cafe, owner = world["db"], world["cafe_a"], bearer(world["owner_a"])
    await _setup(client, world, channels=("swiggy", "zomato"))
    rules = await client.put("/v1/hub/menu/swiggy/rules", json={"percent": 12, "round_to_paise": 500}, headers=owner)
    assert rules.status_code == 200, rules.text
    p = rules.json()
    item = await db.menu_items.find_one({"cafe_id": cafe, "name": "Classic Cold Coffee"})  # ₹120
    iid = str(item["_id"])
    assert p["items"][iid]["price_paise"] == 13_500 and p["changes"] == len(p["items"])  # nothing published yet: all added
    assert (await db.menu_items.find_one({"_id": item["_id"]}))["price_paise"] == 12_000  # master untouched (H3)
    assert (await client.post("/v1/hub/menu/swiggy/publish", headers=owner)).json()["queued"]
    await _drain(db)
    after = (await client.get("/v1/hub/menu/swiggy", headers=owner)).json()
    assert after["changes"] == 0 and after["published_at"]
    # A price change on the master menu shows in the diff.
    await db.menu_items.update_one({"_id": item["_id"]}, {"$set": {"price_paise": 15_000}})
    d = (await client.get("/v1/hub/menu/swiggy", headers=owner)).json()["diff"]
    assert d["price"] == [{"id": iid, "name": "Classic Cold Coffee", "from": 13_500, "to": 17_000}]
    # A failing platform: publish retries, snapshot unchanged.
    await client.put("/v1/hub/channels/zomato", json={"mock_fail": True}, headers=owner)
    await client.post("/v1/hub/menu/zomato/publish", headers=owner)
    await _drain(db)
    assert (await client.get("/v1/hub/menu/zomato", headers=owner)).json()["published_at"] is None
    await client.put("/v1/hub/channels/zomato", json={"mock_fail": False}, headers=owner)
    # One tap: sold out here and on both platforms; back on, both told again.
    off = await client.post(f"/v1/hub/menu/items/{iid}/availability", json={"available": False}, headers=bearer(world["staff_a"]))
    assert off.status_code == 200 and off.json()["platforms_told"] == 2
    assert (await db.menu_items.find_one({"_id": item["_id"]}))["is_available"] is False
    await db.jobs.update_many({"status": "queued"}, {"$set": {"run_at": jobs.utcnow()}})
    await _drain(db)
    calls = await db.hub_outbound_log.find({"action": "set_item_stock"}).to_list(10)
    assert {c["channel"] for c in calls} == {"swiggy", "zomato"} and all(iid in c["result"]["echo"]["off"] for c in calls)
    assert await menusync.sync_stock(db, cafe) == 0  # nothing new to tell
    # A dish switched off elsewhere (e.g. inventory auto sold-out) is picked up by the sync too.
    other = await db.menu_items.find_one({"cafe_id": cafe, "_id": {"$ne": item["_id"]}})
    await db.menu_items.update_one({"_id": other["_id"]}, {"$set": {"is_available": False}})
    assert await menusync.sync_stock(db, cafe) == 2
    assert (await client.post(f"/v1/hub/menu/items/{ObjectId()}/availability", json={"available": True}, headers=owner)).status_code == 404
    assert (await client.put("/v1/hub/menu/swiggy/rules", json={"percent": 12}, headers=bearer(world["staff_a"]))).status_code == 403
