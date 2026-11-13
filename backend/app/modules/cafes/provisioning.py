import re
from datetime import datetime, timezone
from typing import Any, Dict, List
from bson import ObjectId
from app.modules.cafes.repository import CafeRepository, TableRepository
from app.modules.menu.models import AllergenInfo
from app.modules.platform.service import (
    get_platform_settings,
    resolve_commission_rate,
    table_limit_for_plan,
)

STARTER_CATEGORIES = [
    {"name": "Beverages & Brews", "sort_order": 1},
    {"name": "Burgers & Wraps", "sort_order": 2},
    {"name": "Quick Bites & Snacks", "sort_order": 3},
]

STARTER_ITEMS = [
    ("Classic Cold Coffee", "Beverages & Brews", "Chilled slow-drip espresso blended with whole milk and vanilla ice cream.", 12000, None),
    ("Signature Crispy Burger", "Burgers & Wraps", "Herb seasoned patty with crisp lettuce, pickled gherkins and secret sauce.", 15900, None),
    ("Paneer Tikka Roll", "Burgers & Wraps", "Char-grilled tandoori paneer wrapped in flaky lachha paratha with mint spread.", 18900, None),
    ("Masala French Fries", "Quick Bites & Snacks", "Crispy golden cut fries tossed in peri-peri and zesty chat seasoning.", 9900, None),
]


async def unique_slug(db, raw: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", (raw or "").lower()).strip("-") or "cafe"
    repo = CafeRepository(db)
    slug, counter = base, 1
    while await repo.get_by_slug(slug):
        slug = f"{base}-{counter}"
        counter += 1
    return slug


async def provision_cafe(db, cafe_doc: Dict[str, Any], tables_count: int = 0, sample_menu: bool = False) -> str:
    """
    Creates the cafe with plan-derived commission and platform-default expiry. No tables are made unless
    `tables_count` asks for them: the restaurant says how many tables (and so QR codes) it has from its panel. Real restaurants start with an empty menu and no deals: diners must never see dishes or a
    discount the owner did not create. `sample_menu` adds demo dishes and a deal, for tests only.
    """
    now = datetime.now(timezone.utc)
    platform = await get_platform_settings(db)
    plan_key = (cafe_doc.get("plan") or "free").lower()

    doc = dict(cafe_doc)
    doc["plan"] = plan_key
    doc.setdefault("commission_rate", await resolve_commission_rate(db, plan_key))
    doc.setdefault("auto_expire_unpaid_minutes", platform["auto_expire_unpaid_mins"])
    doc.setdefault("is_accepting_orders", True)
    doc.setdefault("currency", "INR")

    limit = await table_limit_for_plan(db, plan_key)
    count = max(0, min(int(tables_count or 0), limit or 200))
    doc["tables_count"] = count

    cafe_id = await CafeRepository(db).create(doc)
    table_repo = TableRepository(db)
    for i in range(1, count + 1):
        await table_repo.create_table(cafe_id, {
            "number": str(i), "name": f"Table {i}", "capacity": 4 if i <= 4 else 6, "is_active": True,
        })

    if not sample_menu:
        return cafe_id

    category_ids: Dict[str, str] = {}
    for c in STARTER_CATEGORIES:
        res = await db.menu_categories.insert_one({"cafe_id": cafe_id, **c, "is_active": True, "created_at": now})
        category_ids[c["name"]] = str(res.inserted_id)

    items: List[Dict[str, Any]] = []
    for order, (name, category, description, price, image) in enumerate(STARTER_ITEMS, start=1):
        items.append({
            "cafe_id": cafe_id,
            "category_id": category_ids[category],
            "name": name,
            "category": category,
            "description": description,
            "price_paise": price,
            "is_available": True,
            "is_promoted": False,
            "dietary_tags": ["veg"],
            "allergens": AllergenInfo().model_dump(),
            "add_ons": [],
            "image_url": image,
            "status": "published",
            "sort_order": order,
            "created_at": now,
            "updated_at": now,
        })
    await db.menu_items.insert_many(items)

    await db.deals.insert_one({
        "cafe_id": cafe_id,
        "code": "WELCOME50",
        "title": "Welcome Special - 50% Off",
        "description": "Enjoy 50% off up to Rs 100 on your first order",
        "discount_type": "percentage",
        "discount_value": 50,
        "max_discount_paise": 10000,
        "condition": {"min_cart_total_paise": 20000, "required_item_ids": []},
        "is_active": True,
        "valid_from": None,
        "valid_until": None,
        "created_at": now,
        "updated_at": now,
    })
    return cafe_id


async def rollback_cafe(db, cafe_id: str) -> None:
    """Best-effort cleanup if a later provisioning step fails (no multi-document transactions on standalone Mongo)."""
    for collection in ("tables", "menu_categories", "menu_items", "deals"):
        await db[collection].delete_many({"cafe_id": cafe_id})
    await db.cafes.delete_one({"_id": ObjectId(cafe_id) if ObjectId.is_valid(cafe_id) else cafe_id})
