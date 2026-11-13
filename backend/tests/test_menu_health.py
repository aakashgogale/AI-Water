from datetime import datetime, timezone

import pytest

from app.modules.menu_health import ai as health_ai
from app.modules.menu_health.checks import format_fix, spelling_fix, suggested_diet
from tests.conftest import bearer


def diet(name, tags=(), description=""):
    found = suggested_diet({"name": name, "description": description, "dietary_tags": list(tags)})
    return found["value"] if found else None


def test_diet_rules_read_the_dish_name():
    assert diet("Chicken Club Sandwich") == "non-veg"          # untagged meat shows as veg today
    assert diet("Egg Puff") == "egg"
    assert diet("Eggless Chocolate Brownie") is None            # eggless is veg
    assert diet("Paneer Tikka Roll") is None
    assert diet("Cappuccino", ["non-veg"]) == "veg"             # tagged non-veg by mistake
    assert diet("Non-Veg Platter", ["non-veg"]) is None         # says so itself
    assert diet("Fish Fingers", ["non-veg"]) is None
    assert diet("Masala Omelette", ["veg"]) == "egg"


def test_spelling_and_formatting_rules():
    assert spelling_fix("Expresso") == "Espresso"
    assert spelling_fix("CAPPUCINO") == "CAPPUCCINO"
    assert spelling_fix("Panner Butter Masla") == "Paneer Butter Masala"
    assert spelling_fix("Cold Coffee") is None
    assert format_fix("cold coffee")["value"] == "Cold Coffee"
    assert format_fix("COLD COFFEE WITH ICE CREAM")["value"] == "Cold Coffee with Ice Cream"
    assert format_fix("Cold  Coffee")["value"] == "Cold Coffee"
    assert format_fix("Latte") is None


async def _add(db, cafe_id, **fields):
    doc = {"cafe_id": cafe_id, "description": "", "category": "Beverages & Brews", "price_paise": 10000,
           "dietary_tags": [], "status": "published", "is_available": True,
           "created_at": datetime.now(timezone.utc), "updated_at": datetime.now(timezone.utc)}
    doc.update(fields)
    return str((await db.menu_items.insert_one(doc)).inserted_id)


def _issues(report, item_id):
    return {i["type"]: i for i in report["issues"] if i["item_id"] == item_id}


@pytest.mark.asyncio
async def test_report_fix_and_dismiss(client, world):
    db, cafe = world["db"], world["cafe_a"]
    chicken = await _add(db, cafe, name="Chicken Sandwitch", category="Quick Bites & Snacks", image_url="/x.jpg",
                         description="Grilled chicken with cheese and mayo in toasted bread.")
    lost = await _add(db, cafe, name="Mango Lassi", category="Old Drinks", image_url="/y.jpg",
                      description="Thick chilled mango yoghurt drink with cardamom.")
    free = await _add(db, cafe, name="Water Bottle", price_paise=0, image_url="/z.jpg", description="Sealed 1 litre packaged drinking water.")

    res = await client.get("/v1/menu-health", headers=bearer(world["staff_a"]))
    assert res.status_code == 200, res.text
    report = res.json()
    found = _issues(report, chicken)
    assert found["diet"]["suggestion"]["value"] == "non-veg" and found["diet"]["severity"] == "high"
    assert found["spelling"]["suggestion"]["value"] == "Chicken Sandwich"
    assert "photo" not in found and "description" not in found
    assert _issues(report, lost)["section"]["fix"] == "section"
    assert _issues(report, free)["price"]["severity"] == "high"
    assert report["issues"][0]["severity"] == "high"            # worst first
    assert 0 <= report["score"] < 100 and "Quick Bites & Snacks" in report["sections"]

    # One-click fixes write to the menu and the issues disappear.
    fixed = (await client.post("/v1/menu-health/fix", json={"item_id": chicken, "action": "diet", "value": "non-veg"},
                               headers=bearer(world["staff_a"]))).json()
    assert "diet" not in _issues(fixed, chicken)
    assert (await db.menu_items.find_one({"name": "Chicken Sandwitch"}))["dietary_tags"] == ["non-veg"]
    fixed = (await client.post("/v1/menu-health/fix", json={"item_id": chicken, "action": "rename", "value": "Chicken Sandwich"},
                               headers=bearer(world["owner_a"]))).json()
    assert not _issues(fixed, chicken)
    fixed = (await client.post("/v1/menu-health/fix", json={"item_id": lost, "action": "section", "value": "beverages & brews"},
                               headers=bearer(world["owner_a"]))).json()
    assert "section" not in _issues(fixed, lost)
    assert (await db.menu_items.find_one({"name": "Mango Lassi"}))["category"] == "Beverages & Brews"
    bad = await client.post("/v1/menu-health/fix", json={"item_id": lost, "action": "section", "value": "Nowhere"}, headers=bearer(world["owner_a"]))
    assert bad.status_code == 400

    # A finding the restaurant knows is fine can be hidden, and shown again.
    hidden = (await client.post("/v1/menu-health/dismiss", json={"item_id": free, "type": "price"}, headers=bearer(world["owner_a"]))).json()
    assert "price" not in _issues(hidden, free) and hidden["dismissed"] == 1
    back = (await client.post("/v1/menu-health/dismissed/clear", headers=bearer(world["owner_a"]))).json()
    assert "price" in _issues(back, free)

    # Another restaurant cannot touch these dishes.
    other = await client.post("/v1/menu-health/fix", json={"item_id": free, "action": "rename", "value": "Hacked"}, headers=bearer(world["owner_b"]))
    assert other.status_code == 404


@pytest.mark.asyncio
async def test_ai_review_is_validated_and_expires_when_the_dish_changes(client, world, monkeypatch):
    db, cafe = world["db"], world["cafe_a"]
    shake = await _add(db, cafe, name="Oreo Shake", category="Burgers & Wraps", image_url="/s.jpg",
                       description="Thick shake blended with Oreo cookies and vanilla ice cream.")

    async def fake_ask(system, payload):
        ids = {d["name"]: d["id"] for d in payload["dishes"]}
        return {"issues": [
            {"id": shake, "type": "section", "suggestion": "beverages & brews", "reason": "A shake is a drink."},
            {"id": shake, "type": "section", "suggestion": "Made Up Section"},                     # not a real section
            {"id": ids["Masala French Fries"], "type": "spelling", "suggestion": "Totally Different Dish"},  # a rename, not a typo
            {"id": ids["Paneer Tikka Roll"], "type": "diet", "suggestion": "veg"},                  # already veg
            {"id": "not-a-dish", "type": "diet", "suggestion": "egg"},
        ]}

    monkeypatch.setattr(health_ai, "_ask_json", fake_ask)
    res = await client.post("/v1/menu-health/ai-review", headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    ai_issues = [i for i in res.json()["issues"] if i["source"] == "ai"]
    assert len(ai_issues) == 1
    assert ai_issues[0]["item_id"] == shake and ai_issues[0]["suggestion"]["value"] == "Beverages & Brews"
    assert res.json()["ai"]["checked_at"] and res.json()["ai"]["stale"] is False

    # Moving the dish (any way) retires the AI finding.
    await db.menu_items.update_one({"name": "Oreo Shake"}, {"$set": {"category": "Beverages & Brews"}})
    after = (await client.get("/v1/menu-health", headers=bearer(world["owner_a"]))).json()
    assert not [i for i in after["issues"] if i["source"] == "ai"]

    async def fake_descriptions(system, payload):
        return {"descriptions": [{"id": d["id"], "text": f"Freshly made {d['name'].lower()} with simple ingredients."} for d in payload["dishes"]]}

    monkeypatch.setattr(health_ai, "_ask_json", fake_descriptions)
    drafts = await client.post("/v1/menu-health/descriptions", json={"item_ids": [shake]}, headers=bearer(world["owner_a"]))
    assert drafts.status_code == 200 and drafts.json()["drafts"][shake].startswith("Freshly made oreo shake")

    async def fake_photo(cafe_id, item):
        return "https://cdn.example/menu/oreo.webp"

    monkeypatch.setattr(health_ai, "make_photo", fake_photo)
    photo = await client.post(f"/v1/menu-health/photo/{shake}", headers=bearer(world["owner_a"]))
    assert photo.status_code == 200 and (await db.menu_items.find_one({"name": "Oreo Shake"}))["image_url"].endswith("oreo.webp")
