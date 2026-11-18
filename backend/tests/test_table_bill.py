"""One running bill per table visit: every round from every phone adds up, the guest sees it, and pays once."""
import pytest
from tests.conftest import bearer
from tests.test_public_flow import menu_item


async def guest(client, table="2"):
    res = await client.post("/v1/public/sessions", json={"cafe_slug": "cafe-alpha", "table_number": table})
    assert res.status_code == 200, res.text
    return {"X-Customer-Session": res.json()["session_token"]}


async def order_round(client, headers, item_id, quantity=1, table="2"):
    res = await client.post("/v1/cart/items", json={"item_id": item_id, "quantity": quantity}, headers=headers)
    assert res.status_code == 200, res.text
    res = await client.post("/v1/public/orders", headers=headers, json={
        "cafe_slug": "cafe-alpha", "table_number": table, "guest_name": "Ravi", "phone": "98765 43210", "payment_method": "counter",
    })
    assert res.status_code == 200, res.text
    return res.json()


async def bill_calls(db, cafe_id, table="2"):
    return await db.staff_calls.find({"cafe_id": cafe_id, "table_number": table, "reason": "bill"}).to_list(length=20)


async def table_state(client, world, table="2"):
    res = await client.get("/v1/admin/tables/live", headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    return next(t["state"] for t in res.json()["tables"] if t["table_number"] == table)


@pytest.mark.asyncio
async def test_every_round_at_the_table_adds_up_to_one_bill(client, world):
    db = world["db"]
    coffee = str((await menu_item(db, world["cafe_a"]))["_id"])
    ravi, priya, other_table = await guest(client), await guest(client), await guest(client, table="3")
    first = await order_round(client, ravi, coffee, quantity=2)
    second = await order_round(client, ravi, coffee)
    third = await order_round(client, priya, coffee)
    await order_round(client, other_table, coffee, table="3")

    res = await client.get("/v1/public/table-bill", headers=ravi)
    assert res.status_code == 200, res.text
    bill = res.json()
    totals = [first["totalAmount"], second["totalAmount"], third["totalAmount"]]
    assert bill["table_number"] == "2" and len(bill["rounds"]) == 3
    assert [r["mine"] for r in bill["rounds"]] == [True, True, False]
    assert bill["total_paise"] == round(sum(totals) * 100) == bill["to_pay_paise"] and bill["paid_paise"] == 0
    assert bill["rounds"][0]["items"][0]["quantity"] == 2 and bill["bill_requested"] is False
    # Another guest's name and phone never reach the table bill.
    assert "Ravi" not in res.text and "98765" not in res.text

    # Priya sees the same bill (her round is "mine"); the next table sees only its own.
    assert [r["mine"] for r in (await client.get("/v1/public/table-bill", headers=priya)).json()["rounds"]] == [False, False, True]
    assert len((await client.get("/v1/public/table-bill", headers=other_table)).json()["rounds"]) == 1

    # The guest's total is exactly what staff collect in the table drawer.
    staff = await client.get("/v1/floor/tables/2/bill", headers=bearer(world["owner_a"]))
    assert staff.json()["total_paise"] == bill["total_paise"]

    assert (await client.get("/v1/public/table-bill")).status_code == 401  # a table session is required


@pytest.mark.asyncio
async def test_asking_for_the_bill_rings_staff_once_and_is_paid_once(client, world):
    db = world["db"]
    coffee = str((await menu_item(db, world["cafe_a"]))["_id"])
    ravi, priya = await guest(client), await guest(client)
    await order_round(client, ravi, coffee)
    await order_round(client, priya, coffee, quantity=2)

    res = await client.post("/v1/public/table-bill/request", json={}, headers=ravi)
    assert res.status_code == 200, res.text
    due = res.json()["to_pay_paise"]
    assert res.json()["bill_requested"] is True
    calls = await bill_calls(db, world["cafe_a"])
    assert len(calls) == 1 and "for 2 orders" in calls[0]["notes"] and "will pay at the table" in calls[0]["notes"]
    assert await table_state(client, world) == "bill"
    rings = await db.events.count_documents({"cafe_id": world["cafe_a"], "event_type": "staff.called"})

    # Asking again, from either phone, never rings a second time.
    assert (await client.post("/v1/public/table-bill/request", json={}, headers=priya)).status_code == 200
    assert len(await bill_calls(db, world["cafe_a"])) == 1
    assert await db.events.count_documents({"cafe_id": world["cafe_a"], "event_type": "staff.called"}) == rings

    # Paid by UPI from the phone: the same call now carries the reference, and staff are rung to check it.
    bad = await client.post("/v1/public/table-bill/request", json={"method": "upi", "utr": "no!"}, headers=ravi)
    assert bad.status_code == 400
    res = await client.post("/v1/public/table-bill/request", json={"method": "upi", "utr": "abc123456789"}, headers=ravi)
    assert res.status_code == 200, res.text
    calls = await bill_calls(db, world["cafe_a"])
    assert len(calls) == 1 and "UTR ABC123456789" in calls[0]["notes"]
    assert await db.events.count_documents({"cafe_id": world["cafe_a"], "event_type": "staff.called"}) == rings + 1
    # Every phone at the table sees the payment is with staff, so nobody pays it again; asking again keeps it.
    assert (await client.get("/v1/public/table-bill", headers=priya)).json()["reported_payment"]["utr"] == "ABC123456789"
    again = await client.post("/v1/public/table-bill/request", json={}, headers=priya)
    assert again.json()["reported_payment"]["utr"] == "ABC123456789"
    assert "UTR ABC123456789" in (await bill_calls(db, world["cafe_a"]))[0]["notes"]

    # Staff settle the whole table once; every phone then sees it paid.
    settle = await client.post("/v1/floor/tables/2/settle", headers=bearer(world["staff_a"]),
                               json={"payments": [{"method": "manual_upi", "amount_paise": due, "utr": "ABC123456789"}]})
    assert settle.status_code == 200, settle.text
    bill = (await client.get("/v1/public/table-bill", headers=priya)).json()
    assert bill["to_pay_paise"] == 0 and bill["paid_paise"] == bill["total_paise"] == due
    assert all(r["paid"] for r in bill["rounds"])
    again = await client.post("/v1/public/table-bill/request", json={}, headers=ravi)
    assert again.status_code == 409 and "already paid" in again.json()["detail"]


@pytest.mark.asyncio
async def test_nothing_ordered_means_no_bill_to_ask_for(client, world):
    res = await client.post("/v1/public/table-bill/request", json={}, headers=await guest(client))
    assert res.status_code == 409 and "Nothing has been ordered" in res.json()["detail"]
    assert await bill_calls(world["db"], world["cafe_a"]) == []


@pytest.mark.asyncio
async def test_the_bill_follows_guests_that_staff_moved_to_another_table(client, world):
    db = world["db"]
    coffee = str((await menu_item(db, world["cafe_a"]))["_id"])
    ravi = await guest(client)
    await order_round(client, ravi, coffee)
    moved = await client.post("/v1/floor/move", json={"from_table": "2", "to_table": "4"}, headers=bearer(world["staff_a"]))
    assert moved.status_code == 200, moved.text

    bill = (await client.get("/v1/public/table-bill", headers=ravi)).json()
    assert bill["table_number"] == "4" and len(bill["rounds"]) == 1
    assert (await client.post("/v1/public/table-bill/request", json={}, headers=ravi)).status_code == 200
    assert len(await bill_calls(db, world["cafe_a"], table="4")) == 1


@pytest.mark.asyncio
async def test_the_ai_waiter_asks_for_the_same_running_bill(client, world):
    from app.modules.ai_waiter.tools import AIWaiterToolExecutor

    db = world["db"]
    coffee = str((await menu_item(db, world["cafe_a"]))["_id"])
    res = await client.post("/v1/public/sessions", json={"cafe_slug": "cafe-alpha", "table_number": "2"})
    session = res.json()
    await order_round(client, {"X-Customer-Session": session["session_token"]}, coffee, quantity=2)

    tools = AIWaiterToolExecutor(db, world["cafe_a"], session["session_id"], session["table_id"], "2", None, cart_service=None)
    outcome = (await tools.execute("request_bill", {})).result
    assert outcome["status"] == "sent" and outcome["to_pay"].startswith("₹") and outcome["orders"] == 1
    assert (await tools.execute("request_bill", {})).result["status"] == "sent"
    assert len(await bill_calls(db, world["cafe_a"])) == 1  # asked twice, rung once
