import pytest
from tests.conftest import bearer


@pytest.mark.asyncio
async def test_the_restaurant_says_how_many_tables_it_has(client, world):
    db, cafe_id = world["db"], world["cafe_a"]  # starts with tables 1-4, on the free plan (8 tables)
    h = bearer(world["owner_a"])

    res = await client.post("/v1/tables/bulk", json={"count": 3, "capacity": 2}, headers=h)
    assert res.status_code == 200, res.text
    added = res.json()
    assert [t["number"] for t in added] == ["5", "6", "7"]
    assert all(t["qr_token"] and t["capacity"] == 2 and t["is_active"] for t in added)
    assert await db.tables.count_documents({"cafe_id": cafe_id}) == 7

    too_many = await client.post("/v1/tables/bulk", json={"count": 2}, headers=h)
    assert too_many.status_code == 402 and "add 1 more" in too_many.json()["detail"]
    assert await db.tables.count_documents({"cafe_id": cafe_id}) == 7  # nothing half-made

    assert (await client.post("/v1/tables/bulk", json={"count": 0}, headers=h)).status_code == 422


@pytest.mark.asyncio
async def test_bulk_numbering_skips_numbers_already_in_use(client, world):
    db, cafe_id = world["db"], world["cafe_a"]
    await db.tables.delete_many({"cafe_id": cafe_id})
    await db.tables.insert_one({"cafe_id": cafe_id, "number": "P1", "name": "Patio", "is_active": True})

    res = await client.post("/v1/tables/bulk", json={"count": 2}, headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    assert [t["number"] for t in res.json()] == ["1", "2"]
