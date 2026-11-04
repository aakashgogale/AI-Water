from datetime import datetime, timezone
import pytest
from app.modules.menu import suggestions


@pytest.fixture(autouse=True)
def fresh_stats():
    suggestions._stats_cache.clear()  # the cache is per restaurant id, which every test world reuses
    yield
    suggestions._stats_cache.clear()


async def ids_by_name(db, cafe_id):
    return {i["name"]: str(i["_id"]) for i in await db.menu_items.find({"cafe_id": cafe_id}).to_list(length=50)}


async def add_orders(db, cafe_id, baskets, status="completed"):
    await db.orders.insert_many([
        {"cafe_id": cafe_id, "order_status": status, "created_at": datetime.now(timezone.utc),
         "items": [{"item_id": i, "name": "x", "quantity": 1} for i in basket]}
        for basket in baskets
    ])


async def suggest(client, **params):
    res = await client.get("/v1/public/suggestions", params={"cafe_slug": "cafe-alpha", **params})
    assert res.status_code == 200, res.text
    return [(i["name"], i["reason"]) for i in res.json()["items"]]


@pytest.mark.asyncio
async def test_dishes_ordered_together_come_first_and_a_drink_fills_the_gap(client, world):
    db, cafe = world["db"], world["cafe_a"]
    ids = await ids_by_name(db, cafe)
    burger, fries, coffee = ids["Signature Crispy Burger"], ids["Masala French Fries"], ids["Classic Cold Coffee"]
    await add_orders(db, cafe, [[burger, fries]] * 3 + [[burger, coffee]])
    await add_orders(db, cafe, [[burger, coffee]] * 5, status="cancelled")  # cancelled orders teach nothing

    got = await suggest(client, cart=burger)
    assert got[0] == ("Masala French Fries", "Often ordered together")
    # coffee was ordered with the burger only once, but the cart has no drink yet: suggested, with no label
    assert ("Classic Cold Coffee", None) in got
    assert all(name != "Signature Crispy Burger" for name, _ in got)  # never what is already in the cart


@pytest.mark.asyncio
async def test_this_guests_past_orders_veg_mode_and_hidden_sections(client, world):
    db, cafe = world["db"], world["cafe_a"]
    ids = await ids_by_name(db, cafe)
    await db.menu_items.insert_one({
        "cafe_id": cafe, "name": "Chicken Wings", "category": "Quick Bites & Snacks", "price_paise": 20000,
        "status": "published", "is_available": True, "dietary_tags": ["non-veg"], "description": "",
    })
    wings = (await ids_by_name(db, cafe))["Chicken Wings"]
    await add_orders(db, cafe, [[ids["Masala French Fries"], wings]] * 4)

    got = await suggest(client, cart=ids["Masala French Fries"], history=ids["Paneer Tikka Roll"])
    assert ("Chicken Wings", "Often ordered together") in got
    assert ("Paneer Tikka Roll", "You ordered this before") in got

    assert "Chicken Wings" not in [n for n, _ in await suggest(client, cart=ids["Masala French Fries"], veg_only="true")]

    await db.menu_categories.update_many({"cafe_id": cafe, "name": "Burgers & Wraps"}, {"$set": {"is_active": False}})
    suggestions._stats_cache.clear()
    names = [n for n, _ in await suggest(client, cart=ids["Masala French Fries"], history=ids["Paneer Tikka Roll"])]
    assert "Paneer Tikka Roll" not in names and "Signature Crispy Burger" not in names


@pytest.mark.asyncio
async def test_suggestions_only_for_live_restaurants_and_bounded_input(client, world):
    assert (await client.get("/v1/public/suggestions", params={"cafe_slug": "cafe-pending"})).status_code == 404
    assert (await client.get("/v1/public/suggestions", params={"cafe_slug": "cafe-alpha", "limit": 50})).status_code == 422
    # junk ids are ignored rather than failing
    assert (await client.get("/v1/public/suggestions", params={"cafe_slug": "cafe-alpha", "cart": "nope,,x"})).status_code == 200


@pytest.mark.parametrize("name, section, kind", [
    ("Soft Drinks", "Beverages", "drink"), ("Masala Chai", "Hot", "drink"), ("Lassi Sweet", "Others", "drink"),
    ("Water Bottle", "Others", "drink"), ("Gulab Jamun", "Mains", "sweet"), ("Anything", "Sweets", "sweet"),
    ("Chocolate Cakes", "Bakery", "sweet"), ("Steak", "Mains", "food"), ("Sweet Corn", "Starters", "food"),
    # real section names seen on menus
    ("Americano", "ESPRESSO", "drink"), ("Cookies and Cream", "ICE BLENDED", "drink"), ("TEA", "BRECKFAST", "drink"),
    ("CHEESE SANDWICH", "BRECKFAST", "food"), ("MILK", "BRECKFAST", "drink"), ("Badam Milk", "Others", "drink"),
    ("Milk Cake", "Others", "sweet"), ("Cappuccino", "Hot", "drink"),
])
def test_what_counts_as_a_drink_or_a_dessert(name, section, kind):
    assert suggestions._kind({"name": name, "category": section}) == kind


@pytest.mark.asyncio
async def test_on_equal_terms_a_dish_with_a_photo_comes_first(client, world):
    db, cafe = world["db"], world["cafe_a"]
    ids = await ids_by_name(db, cafe)
    base = {"cafe_id": cafe, "category": "Cold Drinks", "status": "published", "is_available": True, "dietary_tags": ["veg"], "description": ""}
    await db.menu_items.insert_many([
        {**base, "name": "Plain Soda", "price_paise": 3000},
        {**base, "name": "Pictured Soda", "price_paise": 5000, "image_url": "/uploads/soda.jpg"},
    ])
    await db.menu_items.update_many({"cafe_id": cafe, "category": "Beverages & Brews"}, {"$set": {"is_available": False}})
    names = [n for n, _ in await suggest(client, cart=ids["Signature Crispy Burger"])]
    assert names.index("Pictured Soda") < names.index("Plain Soda")  # despite costing more
