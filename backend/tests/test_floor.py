from datetime import datetime, timezone

import pytest

from tests.conftest import bearer


async def _item(db, cafe_id, name="Classic Cold Coffee"):
    return str((await db.menu_items.find_one({"cafe_id": cafe_id, "name": name}))["_id"])


async def _order(client, item, table, qty=1, **over):
    body = {"cafe_slug": "cafe-alpha", "table_number": str(table), "guest_name": "Ravi",
            "items": [{"id": item, "quantity": qty}], "payment_method": "counter", **over}
    res = await client.post("/v1/public/orders", json=body)
    assert res.status_code == 200, res.text
    return res.json()


async def _floor(client, world):
    data = (await client.get("/v1/admin/tables/live", headers=bearer(world["staff_a"]))).json()
    return {t["table_number"]: t for t in data["tables"]}


async def _call(db, cafe, table, reason):
    await db.staff_calls.insert_one({"cafe_id": cafe, "table_number": str(table), "reason": reason, "status": "open",
                                     "created_at": datetime.now(timezone.utc)})


@pytest.mark.asyncio
async def test_table_states_move_and_merge(client, world):
    db, cafe = world["db"], world["cafe_a"]
    coffee = await _item(db, cafe)
    a = await _order(client, coffee, 1)
    floor = await _floor(client, world)
    assert floor["1"]["state"] == "occupied" and floor["2"]["state"] == "free"
    assert floor["1"]["due_paise"] == int(round(a["totalAmount"] * 100)) and floor["1"]["seated_since"]

    await _call(db, cafe, 1, "bill")
    assert (await _floor(client, world))["1"]["state"] == "bill"           # asked for the bill
    await _call(db, cafe, 1, "water")
    assert (await _floor(client, world))["1"]["state"] == "attention"      # something else needs a person

    # Move to a free table: orders and open requests follow.
    moved = await client.post("/v1/floor/move", json={"from_table": "1", "to_table": "2"}, headers=bearer(world["staff_a"]))
    assert moved.status_code == 200 and moved.json() == {**moved.json(), "merged": False, "orders_moved": 1, "calls_moved": 2}
    floor = await _floor(client, world)
    assert floor["1"]["state"] == "free" and floor["2"]["state"] == "attention" and floor["2"]["previous_tables"] == ["1"]
    order = await db.orders.find_one({"order_no": a["orderId"]})
    assert order["table_number"] == "2" and order["status_history"][-1]["status"] == "table:moved"

    # Into a table with guests: refused unless it is an explicit merge.
    await _order(client, coffee, 3)
    refused = await client.post("/v1/floor/move", json={"from_table": "2", "to_table": "3"}, headers=bearer(world["staff_a"]))
    assert refused.status_code == 409 and "Merge" in refused.json()["detail"]
    merged = await client.post("/v1/floor/move", json={"from_table": "2", "to_table": "3", "merge": True}, headers=bearer(world["staff_a"]))
    assert merged.status_code == 200 and merged.json()["merged"] is True
    bill = (await client.get("/v1/floor/tables/3/bill", headers=bearer(world["staff_a"]))).json()
    assert len(bill["orders"]) == 2 and bill["due_paise"] == bill["total_paise"]
    assert sum(line["share_paise"] for line in bill["lines"]) == bill["due_paise"]  # dish shares add up exactly

    assert (await client.post("/v1/floor/move", json={"from_table": "1", "to_table": "4"}, headers=bearer(world["staff_a"]))).status_code == 400  # empty
    assert (await client.post("/v1/floor/move", json={"from_table": "3", "to_table": "99"}, headers=bearer(world["staff_a"]))).status_code == 404
    # Another restaurant's "Table 3" is its own (empty) table: cafe A's guests are never touched.
    other = await client.post("/v1/floor/move", json={"from_table": "3", "to_table": "1"}, headers=bearer(world["owner_b"]))
    assert other.status_code == 400
    assert await db.orders.count_documents({"cafe_id": cafe, "table_number": "3"}) == 2


@pytest.mark.asyncio
async def test_split_bill_day_close_and_clear_table(client, world):
    db, cafe = world["db"], world["cafe_a"]
    coffee = await _item(db, cafe)
    fries = await _item(db, cafe, "Masala French Fries")
    first = await _order(client, coffee, 4, qty=2)
    second = await _order(client, fries, 4)
    bill = (await client.get("/v1/floor/tables/4/bill", headers=bearer(world["staff_a"]))).json()
    due = bill["due_paise"]
    assert due == int(round((first["totalAmount"] + second["totalAmount"]) * 100))

    wrong = await client.post("/v1/floor/tables/4/settle", json={"payments": [{"method": "cash", "amount_paise": due - 100}]}, headers=bearer(world["staff_a"]))
    assert wrong.status_code == 400 and "is due" in wrong.json()["detail"]

    # Split between two guests: one pays 30000 by UPI, the other the rest in cash.
    upi_part = 30000
    res = await client.post("/v1/floor/tables/4/settle", json={"payments": [
        {"method": "manual_upi", "amount_paise": upi_part, "utr": "UTR778899001122", "label": "Ravi"},
        {"method": "cash", "amount_paise": due - upi_part, "label": "Asha"},
    ]}, headers=bearer(world["staff_a"]))
    assert res.status_code == 200, res.text
    after = res.json()
    assert after["due_paise"] == 0 and all(o["paid"] for o in after["orders"])
    o1 = await db.orders.find_one({"order_no": first["orderId"]})
    assert sum(p["amount_paise"] for p in o1["payments"]) == o1["total_paise"]
    assert {p["payer"] for p in o1["payments"]} <= {"Ravi", "Asha"}

    day = (await client.get("/v1/day-close", headers=bearer(world["owner_a"]))).json()
    recorded = {r["method"]: r["recorded_paise"] for r in day["by_method"]}
    assert recorded["manual_upi"] == upi_part and recorded["cash"] == due - upi_part   # each part under its own method

    again = await client.post("/v1/floor/tables/4/settle", json={"payments": [{"method": "cash", "amount_paise": 100}]}, headers=bearer(world["staff_a"]))
    assert again.status_code == 400                                               # nothing left to pay

    # Clearing needs everything served.
    await _call(db, cafe, 4, "bill")
    early = await client.post("/v1/floor/tables/4/clear", headers=bearer(world["staff_a"]))
    assert early.status_code == 409 and "not served" in early.json()["detail"]
    for o in (first, second):
        for step in ("preparing", "ready", "served"):
            assert (await client.post(f"/v1/orders/{o['id']}/transition", json={"to_status": step}, headers=bearer(world["owner_a"]))).status_code == 200
    cleared = await client.post("/v1/floor/tables/4/clear", headers=bearer(world["staff_a"]))
    assert cleared.status_code == 200 and cleared.json() == {"orders_closed": 2, "calls_resolved": 1}
    assert (await _floor(client, world))["4"]["state"] == "free"


@pytest.mark.asyncio
async def test_unpaid_table_cannot_be_cleared_and_pending_upi_blocks_settling(client, world):
    db, cafe = world["db"], world["cafe_a"]
    coffee = await _item(db, cafe)
    o = await _order(client, coffee, 2)
    for step in ("preparing", "ready", "served"):
        await client.post(f"/v1/orders/{o['id']}/transition", json={"to_status": step}, headers=bearer(world["owner_a"]))
    blocked = await client.post("/v1/floor/tables/2/clear", headers=bearer(world["staff_a"]))
    assert blocked.status_code == 409 and "still due" in blocked.json()["detail"]

    await _order(client, coffee, 2, payment_method="upi", utr="UTR123123123123")   # guest sent a UPI reference
    pending = await client.post("/v1/floor/tables/2/settle", json={"payments": [{"method": "cash", "amount_paise": 100}]}, headers=bearer(world["staff_a"]))
    assert pending.status_code == 409 and "Approve or reject" in pending.json()["detail"]
    # The verified UPI order does not count as due on the floor view.
    upi = await db.orders.find_one({"payments.utr": "UTR123123123123"})
    await client.post(f"/v1/orders/{upi['_id']}/verify-payment", json={"action": "approve"}, headers=bearer(world["owner_a"]))
    assert (await _floor(client, world))["2"]["due_paise"] == int(round(o["totalAmount"] * 100))
