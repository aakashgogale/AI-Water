"""
M5c PR 6: target food cost, dishes above it with a suggested price (rounded up to ₹5), and price-rise alerts on
purchases above the threshold, with the dishes they hit. No menu price is ever changed.
"""
import pytest
from bson import ObjectId

from app.modules.inventory import margins
from tests.conftest import bearer
from tests.test_inventory import _setup


def test_suggested_price_and_over_target():
    assert margins.suggested_price(4_200, 3_000) == 14_000  # ₹42 cost at 30% → ₹140
    assert margins.suggested_price(4_210, 3_000) == 14_500  # ₹140.33 → next ₹5
    assert margins.suggested_price(0, 3_000) is None
    dishes = [{"name": "A", "cost_paise": 6_000, "food_cost_bp": 5_000}, {"name": "B", "cost_paise": 1_000, "food_cost_bp": 1_000},
              {"name": "C", "cost_paise": 500, "food_cost_bp": None}]
    over = margins.over_target(dishes, 3_500)
    assert [d["name"] for d in over] == ["A"] and over[0]["suggested_price_paise"] == 17_500


@pytest.mark.asyncio
async def test_price_rise_alert_and_report(client, world):
    ids = await _setup(client, world)  # milk ₹60/L in the cold coffee (₹120)
    db, owner = world["db"], bearer(world["owner_a"])
    report = (await client.get("/v1/inventory/margins", headers=owner)).json()
    assert report["target_food_cost_bp"] == 3_500 and report["price_alerts"] == [] and report["dishes_costed"] >= 1
    # Milk now ₹63/L: 5%, under the 10% threshold. Then ₹90/L: an alert.
    for ref, paid in (("buy-small", 63_000), ("buy-big", 90_000)):
        r = await client.post(f"/v1/inventory/ingredients/{ids['milk']}/purchase", json={"quantity": "10", "unit": "l", "total_paise": paid, "client_ref": ref},
                              headers=owner)
        assert r.status_code == 200, r.text
    alerts = await db.price_alerts.find({"cafe_id": world["cafe_a"]}).to_list(10)
    assert len(alerts) == 1 and alerts[0]["name"] == "Milk"
    report = (await client.get("/v1/inventory/margins", headers=owner)).json()
    a = report["price_alerts"][0]
    assert a["per"] == "L" and a["new_paise"] == 9_000 and a["old_paise"] == 6_150 and a["rise_percent"] == 46.3
    assert any(d["name"] == "Classic Cold Coffee" for d in a["dishes"])
    # A tighter target puts the coffee above it, with a suggested price; the menu price is untouched.
    tight = (await client.put("/v1/inventory/margins", json={"target_food_cost_bp": 500}, headers=owner)).json()
    coffee = next(d for d in tight["over_target"] if d["name"] == "Classic Cold Coffee")
    assert coffee["suggested_price_paise"] > coffee["price_paise"] and coffee["suggested_price_paise"] % 500 == 0
    assert (await db.menu_items.find_one({"_id": ObjectId(ids["dish"])}))["price_paise"] == coffee["price_paise"]
    assert (await client.put("/v1/inventory/margins", json={"target_food_cost_bp": 50}, headers=owner)).status_code == 422
    assert (await client.get("/v1/inventory/margins", headers=bearer(world["staff_a"]))).status_code == 403
