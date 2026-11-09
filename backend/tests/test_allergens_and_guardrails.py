import pytest
from app.modules.ai_waiter.menu_index import MenuIndex
from app.modules.ai_waiter.tools import AIWaiterToolExecutor
from app.modules.cafes.repository import CafeRepository
from app.modules.cart.repository import CartRepository
from app.modules.cart.service import CartService
from app.modules.menu.models import AllergenInfo
from app.modules.menu.repository import DealRepository, MenuRepository


def cart_service(db):
    return CartService(CartRepository(db), MenuRepository(db), DealRepository(db), CafeRepository(db))


async def executor_for(db, cafe_id, item_ids, preferences=()):
    menu_repo = MenuRepository(db)
    menu = MenuIndex.build([await menu_repo.get_item(cafe_id, i) for i in item_ids])
    return menu, AIWaiterToolExecutor(db, cafe_id, "sess_guard", "t1", "2", menu, cart_service(db), list(preferences))


@pytest.mark.asyncio
async def test_allergen_unverified_returns_unknown_and_disclaimer(async_db, cafe_a_id):
    # Item with UNVERIFIED allergen data (e.g. AI draft during onboarding)
    item_id = await MenuRepository(async_db).create_item(cafe_a_id, {
        "name": "Walnut Brownie (Draft)",
        "price_paise": 12000,
        "allergens": AllergenInfo(contains=["tree_nuts", "dairy"], is_verified=False).model_dump(),
    })
    menu, executor = await executor_for(async_db, cafe_a_id, [item_id])

    allergens = (await executor.execute("get_item_details", {"item": menu.code(item_id)})).result["allergens"]

    # Guardrail: unverified data is never passed on as fact
    assert allergens["verified"] is False
    assert allergens["contains"] == "unknown"
    assert "NOT been verified" in allergens["disclaimer"] and "confirm with staff" in allergens["disclaimer"]


@pytest.mark.asyncio
async def test_allergen_verified_returns_accurate_data(async_db, cafe_a_id):
    item_id = await MenuRepository(async_db).create_item(cafe_a_id, {
        "name": "Peanut Butter Toast",
        "price_paise": 15000,
        "allergens": AllergenInfo(contains=["peanuts", "gluten"], is_verified=True, verified_by="owner_1").model_dump(),
    })
    menu, executor = await executor_for(async_db, cafe_a_id, [item_id])

    allergens = (await executor.execute("get_item_details", {"item": menu.code(item_id)})).result["allergens"]

    assert allergens["verified"] is True
    assert allergens["contains"] == ["peanuts", "gluten"]


@pytest.mark.asyncio
async def test_sold_out_item_cannot_be_ordered(async_db, cafe_a_id):
    item_id = await MenuRepository(async_db).create_item(cafe_a_id, {
        "name": "Matcha Cheesecake",
        "price_paise": 22000,
        "is_available": False,  # Sold out!
    })
    with pytest.raises(ValueError, match="currently sold out"):
        await cart_service(async_db).add_item(cafe_a_id, "sess_sold", "t1", item_id, quantity=1)


@pytest.mark.asyncio
async def test_veg_mode_is_enforced_by_the_server_not_only_the_prompt(async_db, cafe_a_id):
    chicken = await MenuRepository(async_db).create_item(cafe_a_id, {
        "name": "Chicken Tikka", "price_paise": 25000, "dietary_tags": ["non-veg"],
    })
    menu, executor = await executor_for(async_db, cafe_a_id, [chicken], preferences=["veg_only"])

    outcome = await executor.execute("add_item", {"item": menu.code(chicken)})

    assert "Veg Mode is on" in outcome.result["error"] and outcome.cart is None
    assert not (await CartRepository(async_db).get_cart(cafe_a_id, "sess_guard") or {}).get("items")


@pytest.mark.asyncio
async def test_a_dish_with_sizes_needs_a_size_and_is_priced_by_it(async_db, cafe_a_id):
    biryani = await MenuRepository(async_db).create_item(cafe_a_id, {
        "name": "Veg Biryani", "price_paise": 20000,
        "variants": [{"id": "half", "name": "Half", "price_paise": 14000}, {"id": "full", "name": "Full", "price_paise": 22000}],
    })
    menu, executor = await executor_for(async_db, cafe_a_id, [biryani])

    assert "Half / Full" in (await executor.execute("add_item", {"item": menu.code(biryani)})).result["error"]
    outcome = await executor.execute("add_item", {"item": menu.code(biryani), "size": "half", "quantity": 2})

    line = outcome.cart.items[0]
    assert line.name == "Veg Biryani (Half)" and line.variant_id == "half" and line.line_total_paise == 28000
    assert outcome.cart.ai_assisted is True
