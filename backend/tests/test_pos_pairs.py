"""Add-on PR 4: the counter / captain upsell hint: dishes most often ordered with the ticket's dishes."""
import pytest

from app.timeutil import utcnow
from tests.conftest import bearer


@pytest.mark.asyncio
async def test_often_ordered_with(client, world):
    db, cafe = world["db"], world["cafe_a"]
    menu = await db.menu_items.find({"cafe_id": cafe}).to_list(4)
    a, b, c = (str(m["_id"]) for m in menu[:3])
    now = utcnow()
    orders = [[a, b], [a, b], [a, c], [b, c]]
    await db.orders.insert_many([{"cafe_id": cafe, "created_at": now, "order_status": "completed", "items": [{"item_id": i} for i in o]} for o in orders]
                                + [{"cafe_id": cafe, "created_at": now, "order_status": "cancelled", "items": [{"item_id": a}, {"item_id": c}]}])
    res = (await client.get("/v1/pos/pairs", params={"ids": a}, headers=bearer(world["staff_a"]))).json()
    assert [r["id"] for r in res] == [b, c] and res[0]["orders_together"] == 2
    assert (await client.get("/v1/pos/pairs", params={"ids": a}, headers=bearer(world["owner_b"]))).json() == []
