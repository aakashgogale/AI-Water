import pytest
from tests.conftest import bearer


async def _item(db, cafe_id):
    return str((await db.menu_items.find_one({"cafe_id": cafe_id, "name": "Classic Cold Coffee"}))["_id"])


async def _order(client, item, **over):
    body = {"cafe_slug": "cafe-alpha", "table_number": "2", "guest_name": "Ravi",
            "items": [{"id": item, "quantity": 1}], "payment_method": "counter"}
    body.update(over)
    res = await client.post("/v1/public/orders", json=body)
    assert res.status_code == 200, res.text
    data = res.json()
    return data["id"], int(round(data["totalAmount"] * 100))


async def _move(client, world, order_id, *steps):
    for step in steps:
        res = await client.post(f"/v1/orders/{order_id}/transition", json={"to_status": step}, headers=bearer(world["owner_a"]))
        assert res.status_code == 200, res.text


async def _pay(client, world, order_id, method):
    res = await client.post(f"/v1/admin/orders/{order_id}/mark-paid", json={"method": method}, headers=bearer(world["staff_a"]))
    assert res.status_code == 200, res.text


@pytest.mark.asyncio
async def test_day_close_reconciles_methods_and_flags_unpaid_orders(client, world):
    db = world["db"]
    item = await _item(db, world["cafe_a"])

    cash_id, price = await _order(client, item)
    await _pay(client, world, cash_id, "cash")
    card_id, _ = await _order(client, item)
    await _pay(client, world, card_id, "card")
    upi_id, _ = await _order(client, item, payment_method="upi", utr="UTR123456789")
    ok = await client.post(f"/v1/orders/{upi_id}/verify-payment", json={"action": "approve"}, headers=bearer(world["owner_a"]))
    assert ok.status_code == 200
    pending_upi, _ = await _order(client, item, payment_method="upi", utr="UTR999988887777")  # not yet approved
    served_id, _ = await _order(client, item)
    await _move(client, world, served_id, "preparing", "ready", "served")  # eaten, never paid
    cancelled_id, _ = await _order(client, item)
    await _move(client, world, cancelled_id, "cancelled")

    res = await client.get("/v1/day-close", headers=bearer(world["staff_a"]))
    assert res.status_code == 200, res.text
    day = res.json()
    recorded = {row["method"]: row["recorded_paise"] for row in day["by_method"]}
    assert recorded == {"cash": price, "manual_upi": price, "card": price}
    assert day["orders"] == 5 and day["billed_paise"] == 5 * price
    assert day["collected_paise"] == 3 * price and day["unpaid_paise"] == 2 * price
    assert day["cancelled_orders"] == 1
    # The served-but-unpaid order is listed first: it is the one that would otherwise slip away.
    assert [u["reason"] for u in day["unpaid"]] == ["served_unpaid", "to_verify"]
    assert day["unpaid"][0]["id"] == served_id and day["served_unpaid_orders"] == 1
    assert day["close"] is None

    # Close with ₹500 float in the drawer and ₹20 missing from the cash.
    closed = await client.post(
        "/v1/day-close",
        json={"counted_cash_paise": 50000 + price - 2000, "counted_upi_paise": price, "counted_card_paise": price,
              "opening_cash_paise": 50000, "notes": "Short ₹20"},
        headers=bearer(world["staff_a"]),
    )
    assert closed.status_code == 200, closed.text
    close = closed.json()["close"]
    lines = {line["method"]: line for line in close["lines"]}
    assert lines["cash"]["expected_paise"] == 50000 + price and lines["cash"]["difference_paise"] == -2000
    assert lines["manual_upi"]["difference_paise"] == 0 and lines["card"]["difference_paise"] == 0
    assert close["total_difference_paise"] == -2000 and close["unpaid_orders"] == 2
    assert close["closed_by"] and close["revision"] == 1

    # Collect the late payment and close again: same record, next revision.
    await _pay(client, world, served_id, "cash")
    again = await client.post(
        "/v1/day-close",
        json={"counted_cash_paise": 50000 + 2 * price, "counted_upi_paise": price, "counted_card_paise": price, "opening_cash_paise": 50000},
        headers=bearer(world["owner_a"]),
    )
    close = again.json()["close"]
    assert close["revision"] == 2 and close["total_difference_paise"] == 0 and close["unpaid_orders"] == 1
    assert await db.day_closes.count_documents({"cafe_id": world["cafe_a"]}) == 1

    history = await client.get("/v1/day-close/history", headers=bearer(world["owner_a"]))
    assert history.status_code == 200 and len(history.json()) == 1


@pytest.mark.asyncio
async def test_day_close_is_private_to_each_restaurant_and_validates_input(client, world):
    db = world["db"]
    item = await _item(db, world["cafe_a"])
    await _order(client, item)

    other = await client.get("/v1/day-close", headers=bearer(world["owner_b"]))
    assert other.status_code == 200 and other.json()["orders"] == 0  # cafe B sees only its own day

    assert (await client.get("/v1/day-close")).status_code == 401
    assert (await client.get("/v1/day-close", params={"day": "2999-01-01"}, headers=bearer(world["owner_a"]))).status_code == 400
    assert (await client.get("/v1/day-close", params={"day": "nope"}, headers=bearer(world["owner_a"]))).status_code == 400
    bad = await client.post("/v1/day-close", json={"counted_cash_paise": -1, "counted_upi_paise": 0, "counted_card_paise": 0},
                            headers=bearer(world["owner_a"]))
    assert bad.status_code == 422
