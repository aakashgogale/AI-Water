"""Reports: AI waiter, "Complete your meal", repeat guests, cancellation reasons and discount cost, per date range."""
from datetime import datetime, timedelta, timezone

import pytest

from app.modules.platform.entitlements import invalidate_entitlements
from tests.conftest import bearer, order_doc

NOW = datetime.now(timezone.utc)


def item(name, qty, line, source=None):
    return {"item_id": name.lower(), "name": name, "quantity": qty, "unit_price_paise": line // qty, "line_total_paise": line,
            "selected_add_ons": [], "special_instructions": None, "source": source}


def history(status, actor="staff", notes=None):
    return [{"status": "order:new", "actor_type": "customer", "timestamp": NOW},
            {"status": f"order:{status}", "actor_type": actor, "timestamp": NOW, "notes": notes}]


async def seed(db, a):
    await db.ai_conversations.insert_many([
        {"cafe_id": a, "session_id": "chat-1", "created_at": NOW},
        {"cafe_id": a, "session_id": "chat-1", "created_at": NOW},
        {"cafe_id": a, "session_id": "chat-2", "created_at": NOW},
        {"cafe_id": "other-cafe", "session_id": "chat-9", "created_at": NOW},  # another restaurant: never counted
    ])
    await db.orders.insert_many([
        # Built with the AI waiter, by a guest who also ordered here last month.
        order_doc(a, source="ai_waiter", session_id="chat-1", customer_phone="9000000001", total_paise=50000,
                  items=[item("Paneer Tikka", 2, 50000)]),
        order_doc(a, created_at=NOW - timedelta(days=40), customer_phone="9000000001", total_paise=10000),
        # A plain order with a "Complete your meal" add-on and a promo code.
        order_doc(a, customer_phone="9000000002", total_paise=30000, discount_paise=3000, applied_deal_code="save10",
                  items=[item("Burger", 1, 20000), item("Cold Coffee", 2, 13000, source="suggestion")]),
        # Lost orders.
        order_doc(a, order_status="cancelled", total_paise=20000, status_history=history("cancelled", notes="item out of stock.")),
        order_doc(a, order_status="cancelled", total_paise=5000, status_history=history("cancelled", notes="Item out of stock")),
        order_doc(a, order_status="cancelled", total_paise=7000, status_history=history("cancelled", actor="customer")),
        order_doc(a, order_status="expired", total_paise=9000, status_history=history("expired", actor="sweeper", notes="Auto-expired")),
    ])


@pytest.mark.asyncio
async def test_insights_for_the_chosen_range(client, world):
    db, a = world["db"], world["cafe_a"]
    await seed(db, a)
    day = NOW.astimezone(timezone(timedelta(hours=5, minutes=30))).date().isoformat()
    res = await client.get("/v1/admin/reports/summary", params={"date_from": day, "date_to": day}, headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    ins = res.json()["insights"]

    ai = ins["ai_waiter"]
    assert ai["chats"] == 2 and ai["messages"] == 3  # the other restaurant's chat is not counted
    assert ai["orders"] == 1 and ai["revenue_paise"] == 50000
    assert ai["conversion_pct"] == 50.0 and ai["share_of_sales_pct"] == 62.5  # 50000 of 80000
    assert ai["top_dishes"][0] == {"name": "Paneer Tikka", "quantity": 2, "revenue_paise": 50000}

    sug = ins["suggestions"]
    assert sug["items"] == 2 and sug["revenue_paise"] == 13000 and sug["orders"] == 1
    assert sug["top_dishes"][0]["name"] == "Cold Coffee"

    guests = ins["guests"]
    assert guests["guests"] == 2 and guests["returning"] == 1 and guests["new"] == 1  # ...0001 ordered last month
    assert guests["returning_revenue_paise"] == 50000 and guests["repeat_rate_pct"] == 50.0

    cancel = ins["cancellations"]
    assert cancel["orders"] == 4 and cancel["cancelled"] == 3 and cancel["expired"] == 1
    assert cancel["lost_paise"] == 41000
    assert cancel["reasons"][0] == {"reason": "Item out of stock", "orders": 2, "value_paise": 25000}  # grouped despite case/period
    assert {r["reason"] for r in cancel["reasons"]} == {"Item out of stock", "No reason given", "Not paid in time"}
    assert cancel["by_whom"] == {"staff": 2, "guest": 1, "automatic": 1}

    disc = ins["discounts"]
    assert disc["discount_paise"] == 3000 and disc["orders"] == 1
    assert disc["by_code"] == [{"code": "SAVE10", "orders": 1, "discount_paise": 3000, "revenue_paise": 30000}]


@pytest.mark.asyncio
async def test_growth_insights_follow_the_plan(client, world):
    db, a = world["db"], world["cafe_a"]
    await seed(db, a)
    await db.plans.update_one({"key": "free"}, {"$unset": {"entitlements": ""}})  # the free plan as shipped
    invalidate_entitlements()

    ins = (await client.get("/v1/admin/reports/summary", headers=bearer(world["owner_a"]))).json()["insights"]
    assert ins["ai_waiter"] == {"locked": True} and ins["suggestions"] == {"locked": True} and ins["guests"] == {"locked": True}
    assert ins["cancellations"]["orders"] == 4 and ins["discounts"]["discount_paise"] == 3000  # always available

    admin = (await client.get("/v1/admin/reports/summary", params={"cafe_id": a}, headers=bearer(world["admin"]))).json()["insights"]
    assert admin["ai_waiter"]["orders"] == 1  # platform admins always see everything
