"""
Composition-scheme restaurants may not collect GST: no GST on their orders, and their bills are a "Bill of Supply"
with the composition declaration (wording from settings, pending the CA's confirmation).
"""
import base64

import pytest

from app.config import settings
from app.modules.bills.document import document_for
from app.modules.bills.service import render_bill_html
from app.modules.orders.totals import compute_totals
from app.modules.printing import service
from tests.conftest import bearer
from tests.test_printing import _pair, _pos_order, _printer

COMPOSITION = {"gst_enabled": True, "gst_rate_percent": 5.0, "gstin": "23ABCDE1234F1Z5",
               "is_composition_scheme": True, "service_charge_percent": 0.0}


def test_no_gst_is_added_for_a_composition_restaurant_even_with_gst_switched_on():
    assert compute_totals({"tax_config": COMPOSITION}, 100000)["tax_paise"] == 0
    assert compute_totals({"tax_config": COMPOSITION}, 100000)["total_paise"] == 100000
    regular = {**COMPOSITION, "is_composition_scheme": False}
    assert compute_totals({"tax_config": regular}, 100000)["tax_paise"] == 5000  # everyone else: unchanged


def test_the_document_type_follows_the_restaurant():
    assert document_for({"tax_config": COMPOSITION}, 0) == {
        "type": "bill_of_supply", "title": "BILL OF SUPPLY", "declaration": settings.BILL_COMPOSITION_DECLARATION}
    gst = {"tax_config": {**COMPOSITION, "is_composition_scheme": False}}
    assert document_for(gst, 500)["title"] == "TAX INVOICE"
    assert document_for(gst, 0)["title"] == "BILL"
    assert document_for({"tax_config": {"gst_enabled": True}}, 500)["title"] == "BILL"  # GST without a GSTIN
    assert document_for(gst, 500)["declaration"] is None


@pytest.mark.asyncio
async def test_a_composition_restaurant_prints_a_bill_of_supply_without_gst(client, world, monkeypatch):
    db, owner, staff, cafe = world["db"], world["owner_a"], world["staff_a"], world["cafe_a"]
    await db.cafes.update_one({"_id": service._oid(cafe)}, {"$set": {"tax_config": COMPOSITION}})
    agent_id, agent = await _pair(client, owner)
    await _printer(client, owner, agent_id, "Counter")
    order = await _pos_order(client, staff, db, cafe, ["Classic Cold Coffee"])
    stored = await db.orders.find_one({"_id": service._oid(order["id"])})
    assert stored["tax_paise"] == 0 and stored["total_paise"] == stored["subtotal_paise"]

    assert (await client.post(f"/v1/printing/orders/{order['id']}/bill", headers=bearer(staff))).status_code == 200
    bill = await db.bills.find_one({"order_id": order["id"]})
    assert bill["document_type"] == "bill_of_supply" and bill["title"] == "BILL OF SUPPLY"
    assert bill["declaration"] == settings.BILL_COMPOSITION_DECLARATION
    assert bill["tax_breakdown"]["cgst_paise"] == 0 and bill["tax_breakdown"]["gst_rate_percent"] == 0

    text = base64.b64decode((await client.get("/v1/print-agent/jobs", headers=agent)).json()[-1]["payload_b64"])
    assert b"BILL OF SUPPLY" in text and b"Composition taxable person" in text
    assert b"TAX INVOICE" not in text and b"CGST" not in text
    assert b"GSTIN: 23ABCDE1234F1Z5" in text  # composition dealers are registered: their GSTIN still shows

    html = render_bill_html(bill)
    assert "BILL OF SUPPLY" in html and "Composition taxable person" in html


@pytest.mark.asyncio
async def test_the_declaration_wording_comes_from_settings(monkeypatch):
    monkeypatch.setattr(settings, "BILL_COMPOSITION_DECLARATION", "Wording confirmed by our CA")
    assert document_for({"tax_config": COMPOSITION}, 0)["declaration"] == "Wording confirmed by our CA"


def test_bills_issued_before_this_change_keep_their_heading():
    old_gst_bill = {"gstin": "23ABCDE1234F1Z5", "tax_breakdown": {"cgst_paise": 250}, "items": [], "bill_number": "FY26-00001"}
    assert "TAX INVOICE" in render_bill_html(old_gst_bill)
    assert "BILL OF SUPPLY" not in render_bill_html(old_gst_bill)
