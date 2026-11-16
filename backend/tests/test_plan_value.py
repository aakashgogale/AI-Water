"""The plans page shows each restaurant its own numbers: sales, average bill, reachable guests, limits used."""
from datetime import datetime, timedelta, timezone

import pytest

from tests.conftest import bearer, order_doc

NOW = datetime.now(timezone.utc)


@pytest.mark.asyncio
async def test_billing_page_carries_the_restaurants_own_numbers(client, world):
    db, a = world["db"], world["cafe_a"]
    await db.orders.insert_many([
        order_doc(a, customer_phone="9000000001", total_paise=40000),
        order_doc(a, customer_phone="9000000002", total_paise=60000),
        order_doc(a, customer_phone=None, total_paise=20000),
        order_doc(a, order_status="cancelled", customer_phone="9000000003", total_paise=99999),  # not a sale
        order_doc(a, customer_phone="9000000004", total_paise=50000, created_at=NOW - timedelta(days=45)),  # too old
    ])
    await db.consents.insert_many([
        {"cafe_id": a, "phone": "9000000001", "marketing_consent": True, "timestamp": NOW},
        {"cafe_id": a, "phone": "9000000002", "marketing_consent": True, "timestamp": NOW - timedelta(days=1)},
        {"cafe_id": a, "phone": "9000000002", "marketing_consent": False, "timestamp": NOW},  # changed their mind
    ])
    res = await client.get("/v1/billing/me", headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    v = res.json()["value"]
    assert v["orders"] == 3 and v["revenue_paise"] == 120000 and v["avg_order_paise"] == 40000
    assert v["guests_with_phone"] == 2 and v["guests_opted_in"] == 1
    assert v["tables_used"] == 4 and v["tables_limit"] > 0
