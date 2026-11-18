import pytest
from app.modules.ai_waiter.menu_index import MenuIndex
from app.modules.ai_waiter.tools import AIWaiterToolExecutor
from app.modules.menu.ai_meta import heuristic_suggest
from tests.conftest import bearer


@pytest.mark.asyncio
async def test_menu_item_spice_tags_and_calories_roundtrip(client, world):
    owner_h = bearer(world["owner_a"])

    # Create a dish with spice level, Chef's Special, New, and calories
    create_res = await client.post(
        "/v1/menu/items",
        json={
            "name": "Peri Peri Paneer Wrap",
            "category": "Wraps",
            "description": "Chargrilled paneer tossed in fiery peri peri sauce",
            "price_paise": 22000,
            "dietary_tags": ["veg"],
            "spice_level": "hot",
            "is_chefs_special": True,
            "is_new": True,
            "calories": 410,
        },
        headers=owner_h,
    )
    assert create_res.status_code == 200, create_res.text
    created = create_res.json()
    assert created["spice_level"] == "hot"
    assert created["is_chefs_special"] is True
    assert created["is_new"] is True
    assert created["calories"] == 410

    # Public diner menu exposes clean camelCase fields
    pub = await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})
    assert pub.status_code == 200
    dish = next(i for i in pub.json()["items"] if i["id"] == created["id"])
    assert dish["spiceLevel"] == "hot"
    assert dish["isChefsSpecial"] is True
    assert dish["isNew"] is True
    assert dish["calories"] == 410

    # Update spice to mild and clear calories
    patch_res = await client.patch(
        f"/v1/menu/items/{created['id']}",
        json={"spice_level": "mild", "is_new": False, "calories": None},
        headers=owner_h,
    )
    assert patch_res.status_code == 200, patch_res.text
    updated = patch_res.json()
    assert updated["spice_level"] == "mild"
    assert updated["is_chefs_special"] is True
    assert updated["is_new"] is False
    assert updated["calories"] is None


@pytest.mark.asyncio
async def test_ai_suggest_dish_meta_endpoint_and_heuristics(client, world):
    owner_h = bearer(world["owner_a"])

    # Heuristic checks directly
    hot = heuristic_suggest("Peri Peri Fries", "Snacks", "Fiery crispy fries", "Veg")
    assert hot["spice_level"] == "hot"
    assert hot["calories"] is not None and hot["calories"] > 0

    coffee = heuristic_suggest("Cold Coffee", "Beverages", "Iced creamy coffee", "Veg")
    assert coffee["spice_level"] is None
    assert coffee["calories"] == 240

    # Endpoint check (authenticated restaurant owner)
    res = await client.post(
        "/v1/menu/items/suggest-meta",
        json={"name": "Schezwan Chilli Paneer", "category": "Starters", "description": "Spicy wok tossed", "food_type": "Veg"},
        headers=owner_h,
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["spice_level"] in ("hot", "medium")
    assert isinstance(body["calories"], int) and body["calories"] > 0
    assert body["source"] in ("ai", "estimate")


@pytest.mark.asyncio
async def test_ai_waiter_reads_spice_tags_and_calories(world):
    items = [
        {
            "_id": "aaaaaaaaaaaaaaaaaaaaaaaa",
            "name": "Peri Peri Paneer",
            "category": "Starters",
            "price_paise": 24000,
            "dietary_tags": ["veg"],
            "spice_level": "hot",
            "is_chefs_special": True,
            "is_new": True,
            "calories": 380,
            "description": "Fiery grilled paneer",
        },
        {
            "_id": "bbbbbbbbbbbbbbbbbbbbbbbb",
            "name": "Dal Khichdi",
            "category": "Mains",
            "price_paise": 18000,
            "dietary_tags": ["veg"],
            "spice_level": "mild",
            "is_chefs_special": False,
            "is_new": False,
            "calories": 260,
            "description": "Comforting mild lentil rice bowl",
        },
        {
            "_id": "cccccccccccccccccccccccc",
            "name": "Cold Coffee",
            "category": "Beverages",
            "price_paise": 14000,
            "dietary_tags": ["veg"],
            "spice_level": None,
            "is_chefs_special": False,
            "is_new": False,
            "calories": None,
            "description": "Chilled blended coffee",
        },
    ]
    menu = MenuIndex.build(items)

    # Prompt line includes spice, calories, Chef's Special & New cleanly; omits unset fields
    line_a = menu.line(items[0])
    assert "hot & spicy" in line_a
    assert "380 kcal" in line_a
    assert "CHEF'S SPECIAL" in line_a
    assert "NEW" in line_a

    line_c = menu.line(items[2])
    assert "kcal" not in line_c
    assert "spice" not in line_c

    # AI Waiter tools: get_item_details & search_menu filters
    executor = AIWaiterToolExecutor(
        db=world["db"],
        cafe_id=world["cafe_a"],
        session_id="s1",
        table_id="t1",
        table_number="1",
        menu=menu,
        cart_service=None,
    )
    details_a = await executor._tool_get_item_details({"item": menu.code(items[0]["_id"])})
    assert details_a.result["spice_level"] == "hot"
    assert details_a.result["is_chefs_special"] is True
    assert details_a.result["is_new"] is True
    assert details_a.result["calories"] == "380 kcal"

    details_c = await executor._tool_get_item_details({"item": menu.code(items[2]["_id"])})
    assert details_c.result["spice_level"] == "not listed"
    assert details_c.result["calories"] == "not listed"

    mild_only = await executor._tool_search_menu({"spice_level": "mild"})
    assert len(mild_only.result["dishes"]) == 1
    assert "Dal Khichdi" in mild_only.result["dishes"][0]

    low_cal = await executor._tool_search_menu({"max_calories": 300})
    assert len(low_cal.result["dishes"]) == 1
    assert "Dal Khichdi" in low_cal.result["dishes"][0]

