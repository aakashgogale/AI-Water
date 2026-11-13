import pytest
from tests.conftest import bearer


async def _item(db, cafe_id, name="Classic Cold Coffee"):
    return str((await db.menu_items.find_one({"cafe_id": cafe_id, "name": name}))["_id"])


@pytest.mark.asyncio
async def test_quote_prices_from_the_menu_and_reports_deal_problems(client, world):
    item = await _item(world["db"], world["cafe_a"])
    res = await client.post("/v1/pos/quote", json={"items": [{"id": item, "quantity": 2}]}, headers=bearer(world["staff_a"]))
    assert res.status_code == 200, res.text
    quote = res.json()
    assert quote["subtotal_paise"] == 24000 and quote["lines"][0]["quantity"] == 2
    assert quote["total_paise"] >= quote["subtotal_paise"]

    bad_deal = await client.post("/v1/pos/quote", json={"items": [{"id": item}], "deal_code": "NOPE"}, headers=bearer(world["staff_a"]))
    assert bad_deal.status_code == 200 and bad_deal.json()["deal_error"]  # shown on the ticket, not an error page

    empty = await client.post("/v1/pos/quote", json={"items": []}, headers=bearer(world["staff_a"]))
    assert empty.json()["total_paise"] == 0

    # Another restaurant's dish cannot be priced here.
    other = await _item(world["db"], world["cafe_b"])
    assert (await client.post("/v1/pos/quote", json={"items": [{"id": other}]}, headers=bearer(world["staff_a"]))).status_code == 400
    assert (await client.post("/v1/pos/quote", json={"items": [{"id": item}]})).status_code == 401


@pytest.mark.asyncio
async def test_parcel_phone_and_dine_in_orders(client, world):
    db = world["db"]
    coffee = await _item(db, world["cafe_a"])
    fries = await _item(db, world["cafe_a"], "Masala French Fries")

    parcel = await client.post("/v1/pos/orders", json={
        "order_type": "takeaway", "items": [{"id": coffee, "quantity": 1, "note": "less ice"}, {"id": fries}],
        "payment_method": "cash", "idempotency_key": "tap-1",
    }, headers=bearer(world["staff_a"]))
    assert parcel.status_code == 200, parcel.text
    p = parcel.json()
    assert p["order_type"] == "takeaway" and p["token_no"] == 1 and p["table_number"] == ""
    assert p["order_status"] == "preparing"            # straight to the kitchen, no "accept" ring
    assert p["payment_status"] == "paid" and p["payments"][0]["method"] == "cash"
    assert p["items"][0]["special_instructions"] == "less ice" and p["customer_name"] == "Walk-in"

    # A double tap returns the same order.
    again = await client.post("/v1/pos/orders", json={
        "order_type": "takeaway", "items": [{"id": coffee}], "payment_method": "cash", "idempotency_key": "tap-1",
    }, headers=bearer(world["staff_a"]))
    assert again.json()["id"] == p["id"] and await db.orders.count_documents({"source": "staff"}) == 1

    no_phone = await client.post("/v1/pos/orders", json={"order_type": "phone", "items": [{"id": coffee}], "customer_name": "Meera"},
                                 headers=bearer(world["staff_a"]))
    assert no_phone.status_code == 400
    phone = await client.post("/v1/pos/orders", json={
        "order_type": "phone", "items": [{"id": coffee}], "customer_name": "Meera", "customer_phone": "98765 11111", "pickup_time": "7:30 pm",
    }, headers=bearer(world["owner_a"]))
    ph = phone.json()
    assert ph["token_no"] == 2 and ph["payment_status"] == "unpaid" and ph["pickup_time"] == "7:30 pm"
    assert await db.customers.find_one({"cafe_id": world["cafe_a"], "phone": "9876511111"})

    no_table = await client.post("/v1/pos/orders", json={"order_type": "dine_in", "items": [{"id": coffee}]}, headers=bearer(world["staff_a"]))
    assert no_table.status_code == 400
    dine = await client.post("/v1/pos/orders", json={"order_type": "dine_in", "table_number": "3", "items": [{"id": fries}]},
                             headers=bearer(world["staff_a"]))
    assert dine.status_code == 200 and dine.json()["table_number"] == "3" and dine.json()["token_no"] is None

    # They live with every other order: on the board, in day close, and on the printed bill.
    board = (await client.get("/v1/board", headers=bearer(world["staff_a"]))).json()
    on_board = {o["id"]: o for o in board["orders"]}
    assert on_board[p["id"]]["order_type"] == "takeaway" and on_board[ph["id"]]["token_no"] == 2

    day = (await client.get("/v1/day-close", headers=bearer(world["owner_a"]))).json()
    cash = next(r for r in day["by_method"] if r["method"] == "cash")
    assert cash["recorded_paise"] == p["total_paise"]
    assert {u["place"] for u in day["unpaid"]} == {"Phone #2", "Table 3"}

    bill = await client.get(f"/v1/admin/bills/{p['id']}/print", headers=bearer(world["staff_a"]))
    assert bill.status_code == 200 and "Parcel #1" in bill.text
