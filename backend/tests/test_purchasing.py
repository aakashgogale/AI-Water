"""
M5b purchasing: vendors, purchase orders, goods received (full and partial), retries and crash recovery, vendor
balances and payments, the AI bill scan (as a draft only), and the purchasing reports.
"""
import io

import pytest
from bson import ObjectId

from app.database import INDEX_SPECS, _ensure_index
from app.modules.inventory import bill_scan
from tests.conftest import bearer
from tests.test_inventory import _on_hand, _setup  # noqa: F401  (fixtures: fresh flags/entitlements)
from tests.test_inventory import fresh  # noqa: F401
from tests.test_staff_permissions import add_staff


async def _ready(client, world):
    ids = await _setup(client, world)
    for spec in INDEX_SPECS:
        if spec[0] in ("vendors", "purchase_orders", "goods_receipts", "vendor_ledger"):
            await _ensure_index(world["db"], spec)
    vendor = await client.post("/v1/inventory/vendors", json={"name": "Amul Distributor", "gstin": "27ABCDE1234F1Z5", "phone": "9876543210"},
                               headers=bearer(world["owner_a"]))
    assert vendor.status_code == 200, vendor.text
    return ids, vendor.json()["id"]


@pytest.mark.asyncio
async def test_a_purchase_order_received_in_two_deliveries(client, world):
    owner = world["owner_a"]
    ids, vendor = await _ready(client, world)
    po = (await client.post("/v1/inventory/purchase-orders", json={"vendor_id": vendor, "client_ref": "po-1", "lines": [
        {"ingredient_id": ids["milk"], "quantity": "10", "unit": "l", "amount_paise": 60_000},
        {"ingredient_id": ids["milk"], "quantity": "10", "unit": "l", "amount_paise": 60_000},  # same ingredient: merged
        {"ingredient_id": ids["sugar"], "quantity": "5", "unit": "kg", "amount_paise": 25_000}]}, headers=bearer(owner))).json()
    assert po["status"] == "draft" and len(po["lines"]) == 2 and po["total_paise"] == 145_000
    again = (await client.post("/v1/inventory/purchase-orders", json={"vendor_id": vendor, "client_ref": "po-1", "lines": [
        {"ingredient_id": ids["milk"], "quantity": "1", "amount_paise": 1}]}, headers=bearer(owner))).json()
    assert again["id"] == po["id"]  # a retried create returns the first one

    early = await client.post("/v1/inventory/receipts", json={"vendor_id": vendor, "po_id": po["id"], "client_ref": "grn-0",
                                                              "lines": [{"ingredient_id": ids["milk"], "quantity": "1", "unit": "l", "amount_paise": 6_000}]},
                              headers=bearer(owner))
    assert early.status_code == 409  # a draft is sent first
    sent = (await client.post(f"/v1/inventory/purchase-orders/{po['id']}/send", headers=bearer(owner))).json()
    assert sent["status"] == "sent" and "Milk: 20 L" in sent["share_text"]

    before = await _on_hand(client, world)
    first = await client.post("/v1/inventory/receipts", json={
        "vendor_id": vendor, "po_id": po["id"], "invoice_no": "INV-77", "client_ref": "grn-1", "tax_paise": 3_000,
        "lines": [{"ingredient_id": ids["milk"], "quantity": "12", "unit": "l", "amount_paise": 72_000}]}, headers=bearer(owner))
    assert first.status_code == 200, first.text
    assert (await _on_hand(client, world))["Milk"] == before["Milk"] + 12_000_000
    po_now = (await client.get("/v1/inventory/purchase-orders", headers=bearer(owner))).json()[0]
    assert po_now["status"] == "partly_received" and po_now["lines"][0]["received_milli"] == 12_000_000

    await client.post("/v1/inventory/receipts", json={"vendor_id": vendor, "po_id": po["id"], "client_ref": "grn-2", "lines": [
        {"ingredient_id": ids["milk"], "quantity": "8", "unit": "l", "amount_paise": 48_000},
        {"ingredient_id": ids["sugar"], "quantity": "5", "unit": "kg", "amount_paise": 25_000}]}, headers=bearer(owner))
    assert (await client.get("/v1/inventory/purchase-orders", headers=bearer(owner))).json()[0]["status"] == "received"

    vendors = (await client.get("/v1/inventory/vendors", headers=bearer(owner))).json()
    assert vendors[0]["outstanding_paise"] == 72_000 + 3_000 + 48_000 + 25_000
    assert (await client.post(f"/v1/inventory/purchase-orders/{po['id']}/cancel", headers=bearer(owner))).status_code == 409


@pytest.mark.asyncio
async def test_receiving_is_safe_to_retry_and_finishes_after_a_crash(client, world):
    db, owner = world["db"], world["owner_a"]
    ids, vendor = await _ready(client, world)
    body = {"vendor_id": vendor, "client_ref": "grn-x", "lines": [{"ingredient_id": ids["sugar"], "quantity": "2", "unit": "kg", "amount_paise": 10_000}]}
    before = (await _on_hand(client, world))["Sugar"]
    one = (await client.post("/v1/inventory/receipts", json=body, headers=bearer(owner))).json()
    two = (await client.post("/v1/inventory/receipts", json=body, headers=bearer(owner))).json()
    assert one["id"] == two["id"] and two["already_recorded"] is True
    assert (await _on_hand(client, world))["Sugar"] == before + 2_000_000  # once
    assert await db.vendor_ledger.count_documents({"vendor_id": vendor}) == 1

    # A receipt saved but not finished (the server stopped right after saving it): resending finishes it, once.
    await db.goods_receipts.insert_one({"cafe_id": world["cafe_a"], "client_ref": "grn-crash", "grn_no": "GRN-09999", "vendor_id": vendor,
                                        "lines": [{"ingredient_id": ids["sugar"], "qty_milli": 1_000_000, "amount_paise": 5_000}],
                                        "tax_paise": 0, "total_paise": 5_000, "done": False})
    body["client_ref"] = "grn-crash"
    done = (await client.post("/v1/inventory/receipts", json=body, headers=bearer(owner))).json()
    assert done["already_recorded"] is True and done["grn_no"] == "GRN-09999"
    assert (await _on_hand(client, world))["Sugar"] == before + 3_000_000  # the saved 1 kg, not the resent 2 kg
    assert (await db.goods_receipts.find_one({"client_ref": "grn-crash"}))["done"] is True


@pytest.mark.asyncio
async def test_vendor_payments_are_for_the_owner_and_recorded_once(client, world):
    owner = world["owner_a"]
    ids, vendor = await _ready(client, world)
    await client.post("/v1/inventory/receipts", json={"vendor_id": vendor, "client_ref": "grn-p", "lines": [
        {"ingredient_id": ids["milk"], "quantity": "5", "unit": "l", "amount_paise": 30_000}]}, headers=bearer(owner))
    store = await add_staff(client, world, "store@alpha.com", ["inventory"])
    pay = {"amount_paise": 20_000, "method": "upi", "reference": "UPI-123", "client_ref": "pay-1"}
    assert (await client.post(f"/v1/inventory/vendors/{vendor}/payments", json=pay, headers=bearer(store))).status_code == 403
    first = (await client.post(f"/v1/inventory/vendors/{vendor}/payments", json=pay, headers=bearer(owner))).json()
    again = (await client.post(f"/v1/inventory/vendors/{vendor}/payments", json=pay, headers=bearer(owner))).json()
    assert first == {"recorded": True, "outstanding_paise": 10_000} and again == {"recorded": False, "outstanding_paise": 10_000}
    ledger = (await client.get(f"/v1/inventory/vendors/{vendor}/ledger", headers=bearer(store))).json()
    assert [e["kind"] for e in ledger["entries"]] == ["payment", "invoice"] and ledger["outstanding_paise"] == 10_000
    bad = await client.post("/v1/inventory/vendors", json={"name": "Bad GST", "gstin": "NOT-A-GSTIN"}, headers=bearer(owner))
    assert bad.status_code == 400
    dup = await client.post("/v1/inventory/vendors", json={"name": "amul distributor"}, headers=bearer(owner))
    assert dup.status_code == 409


@pytest.mark.asyncio
async def test_a_bill_photo_becomes_a_draft_only(client, world, monkeypatch):
    db, owner = world["db"], world["owner_a"]
    ids, vendor = await _ready(client, world)

    async def fake_read(image, content_type):
        return {"vendor_name": "Amul Distributor", "invoice_no": "A-991", "invoice_date": "2026-12-01",
                "lines": [{"name": "MILK (toned)", "quantity": 20, "unit": "l", "amount": 1200},
                          {"name": "Paneer block", "quantity": 2, "unit": "kg", "amount": 800},
                          {"name": "Sugar", "quantity": 5, "unit": "l", "amount": 250}],
                "tax_amount": 60, "total_amount": 2310}

    monkeypatch.setattr(bill_scan, "read_bill", fake_read)
    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
    res = await client.post("/v1/inventory/receipts/scan", files={"file": ("bill.png", io.BytesIO(png), "image/png")}, headers=bearer(owner))
    assert res.status_code == 200, res.text
    draft = res.json()
    assert draft["vendor_id"] == vendor and draft["invoice_no"] == "A-991"
    milk, paneer, sugar = draft["lines"]
    assert milk["ingredient_id"] == ids["milk"] and milk["amount_paise"] == 120_000 and not milk["problems"]
    assert paneer["ingredient_id"] is None and "Choose the ingredient" in paneer["problems"]  # not one of ours: asked, not guessed
    assert sugar["unit"] is None and any("does not fit" in p for p in sugar["problems"])  # litres of sugar: flagged
    assert draft["notes"] == []  # 1200 + 800 + 250 + 60 = 2310
    assert await db.goods_receipts.count_documents({}) == 0  # nothing saved from the photo
    not_image = await client.post("/v1/inventory/receipts/scan", files={"file": ("x.txt", io.BytesIO(b"hello"), "text/plain")}, headers=bearer(owner))
    assert not_image.status_code == 400


@pytest.mark.asyncio
async def test_purchasing_reports_and_tenants(client, world):
    owner = world["owner_a"]
    ids, vendor = await _ready(client, world)
    await client.post("/v1/inventory/receipts", json={"vendor_id": vendor, "client_ref": "grn-r", "lines": [
        {"ingredient_id": ids["milk"], "quantity": "5", "unit": "l", "amount_paise": 30_000}]}, headers=bearer(owner))
    await client.post(f"/v1/inventory/ingredients/{ids['milk']}/count", json={"quantity": "14", "unit": "l"}, headers=bearer(owner))
    variance = (await client.get("/v1/inventory/reports/variance", headers=bearer(owner))).json()
    assert variance[0]["name"] == "Milk" and variance[0]["variance_milli"] == 14_000_000 - 15_000_000
    dead = (await client.get("/v1/inventory/reports/dead-stock", headers=bearer(owner))).json()
    assert {d["name"] for d in dead} >= {"Milk", "Coffee beans", "Sugar"}  # nothing sold yet: all sitting on the shelf
    bought = (await client.get("/v1/inventory/reports/purchases", headers=bearer(owner))).json()
    assert bought == [{"vendor_id": vendor, "name": "Amul Distributor", "receipts": 1, "total_paise": 30_000, "outstanding_paise": 30_000}]
    # Another restaurant can neither see nor use this vendor.
    await world["db"].cafes.update_one({"_id": ObjectId(world["cafe_b"])}, {"$set": {"inventory_mode": "advanced"}})
    assert (await client.get("/v1/inventory/vendors", headers=bearer(world["owner_b"]))).json() == []
    assert (await client.get(f"/v1/inventory/vendors/{vendor}/ledger", headers=bearer(world["owner_b"]))).status_code == 404


def test_bill_lines_are_matched_by_words_not_guessed():
    ingredients = [{"_id": ObjectId(), "name": "Milk", "base": "ml"}, {"_id": ObjectId(), "name": "Paneer", "base": "g"}]
    match, score = bill_scan.match_ingredient("Fresh MILK 1L pouch", ingredients)
    assert match["name"] == "Milk" and score == 1.0
    assert bill_scan.match_ingredient("Basmati rice", ingredients)[1] == 0
    draft = bill_scan.normalize({"lines": [{"name": "Milk", "quantity": 1, "unit": "l", "amount": 60}], "total_amount": 99}, ingredients)
    assert draft["notes"] and draft["lines"][0]["amount_paise"] == 6_000
