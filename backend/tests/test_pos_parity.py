"""
Section 7/8: manual discounts on unpaid bills (rights, staff limit, tax follows, remove, locked once paid), the bill
format (thermal header / footer / UPI QR, diner bill link, preview), the opt-in money rights, the Reports right, and
the staff activity report.
"""
import pytest
from bson import ObjectId

from app.modules.auth_tenancy import permissions as perms
from app.modules.printing import kot
from tests.conftest import bearer
from tests.test_staff_permissions import add_staff


async def _order(client, world, who=None, qty=4):
    item = await world["db"].menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})  # ₹120
    res = await client.post("/v1/pos/orders", json={"order_type": "takeaway", "items": [{"id": str(item["_id"]), "quantity": qty}]},
                            headers=bearer(who or world["owner_a"]))
    assert res.status_code == 200, res.text
    return res.json()


def test_money_rights_are_opt_in():
    assert {"discounts", "expenses", "reports"} <= set(perms.ALL_PERMISSIONS)
    assert not {"discounts", "expenses", "reports"} & set(perms.effective(None))
    assert not {"discounts", "expenses", "reports"} & set(perms.to_save(None))
    assert perms.needed_for("POST", "/v1/pos/orders/abc/discount") == {"discounts"}
    assert perms.needed_for("GET", "/v1/admin/reports/summary") == {"reports"}


@pytest.mark.asyncio
async def test_manual_discount_rules(client, world):
    db = world["db"]
    await db.cafes.update_one({"slug": "cafe-alpha"}, {"$set": {"tax_config.gst_enabled": True, "tax_config.gst_rate_percent": 5}})
    order = await _order(client, world)
    base = await db.orders.find_one({"_id": ObjectId(order["id"])})
    counter = await add_staff(client, world, "counter@alpha.com", ["new_order"])
    cashier = await add_staff(client, world, "cashier@alpha.com", ["new_order", "discounts"])
    url = f"/v1/pos/orders/{order['id']}/discount"
    assert (await client.post(url, json={"kind": "percent", "value": 1000, "reason": "regular"}, headers=bearer(counter))).status_code == 403
    too_much = await client.post(url, json={"kind": "percent", "value": 3000, "reason": "friend"}, headers=bearer(cashier))
    assert too_much.status_code == 403 and "20%" in too_much.json()["detail"]
    ten = await client.post(url, json={"kind": "percent", "value": 1000, "reason": "regular guest"}, headers=bearer(cashier))
    assert ten.status_code == 200, ten.text
    o = ten.json()
    assert o["discount_paise"] == base["discount_paise"] + (base["subtotal_paise"] - base["discount_paise"]) // 10
    taxable = o["subtotal_paise"] - o["discount_paise"]
    assert o["tax_paise"] == round(base["tax_paise"] * taxable / (base["subtotal_paise"] - base["discount_paise"]))
    assert o["total_paise"] == taxable + o["tax_paise"] + o["service_charge_paise"]
    assert o["manual_discount"]["reason"] == "regular guest" and o["status_history"][-1]["status"] == "order:discount"
    # Owners may give more; an amount replaces the earlier discount rather than stacking.
    owner = await client.post(url, json={"kind": "amount", "value": 15000, "reason": "complaint"}, headers=bearer(world["owner_a"]))
    assert owner.json()["discount_paise"] == base["discount_paise"] + 15000
    removed = await client.post(url, json={"kind": "amount", "value": 0, "reason": "by mistake"}, headers=bearer(world["owner_a"]))
    assert removed.json()["total_paise"] == base["total_paise"] and removed.json()["manual_discount"] is None
    assert await db.audit_logs.count_documents({"action": "order.manual_discount", "cafe_id": world["cafe_a"]}) == 3
    # Once paid, no discount.
    await db.orders.update_one({"_id": ObjectId(order["id"])}, {"$set": {"payment_status": "paid"}})
    assert (await client.post(url, json={"kind": "percent", "value": 500, "reason": "late"}, headers=bearer(world["owner_a"]))).status_code == 409
    other = await client.post(url, json={"kind": "percent", "value": 500, "reason": "xyz"}, headers=bearer(world["owner_b"]))
    assert other.status_code == 404


@pytest.mark.asyncio
async def test_bill_format_on_paper_and_the_bill_link(client, world):
    db = world["db"]
    owner = bearer(world["owner_a"])
    bad = await client.put("/v1/bill-format", json={"header_text": "x" * 60}, headers=owner)
    assert bad.status_code == 400
    ok = await client.put("/v1/bill-format", json={"header_text": "FSSAI 12345678901234\nOpen 8am-11pm", "footer_text": "Shukriya!",
                                                   "show_customer": False}, headers=owner)
    assert ok.status_code == 200 and ok.json()["footer_text"] == "Shukriya!"
    staff = await add_staff(client, world, "s@alpha.com", ["orders"])
    assert (await client.get("/v1/bill-format", headers=bearer(staff))).status_code == 403
    await db.cafes.update_one({"slug": "cafe-alpha"}, {"$set": {"upi_id": "alpha@okicici"}})
    cafe = await db.cafes.find_one({"slug": "cafe-alpha"})
    doc = kot.bill_doc(cafe, place="Table 4", items=[{"name": "Tea", "quantity": 1, "line_total_paise": 2000}], subtotal_paise=2000,
                       total_paise=2000, bill_no="B-1", customer="Asha")
    lines = kot.bill_lines(doc)
    assert ("normal_c", "FSSAI 12345678901234") in lines and ("normal_c", "Shukriya!") in lines
    assert doc["customer"] is None  # switched off
    assert lines[-1][0] == "qr" and "am=20.00" in lines[-1][1] and "pa=alpha%40okicici" in lines[-1][1]
    printed = kot.render_escpos_text(doc, kot.resolve_profile(None))
    assert b"\x1d(k" in printed and b"upi://pay" in printed
    paid = kot.bill_doc(cafe, place="Table 4", items=[], subtotal_paise=2000, total_paise=2000, paid_paise=2000)
    assert not any(style == "qr" for style, _ in kot.bill_lines(paid))  # nothing due, no QR
    png = await client.get("/v1/bill-format/preview.png", headers=owner)
    assert png.status_code == 200 and png.content[:4] == b"\x89PNG"
    # The diner's bill link carries the format and a UPI link while unpaid.
    order = await _order(client, world)
    order["public_token"] = (await db.orders.find_one({"_id": ObjectId(order["id"])}))["public_token"]
    public = await client.get(f"/v1/public/orders/{order['id']}/bill", params={"token": order["public_token"]})
    assert public.status_code == 200, public.text
    data = public.json()
    assert data["footer_text"] == "Shukriya!" and data["customer_name"] is None and data["upi_link"].startswith("upi://pay")
    html = await client.get(f"/v1/public/orders/{order['id']}/bill", params={"token": order["public_token"], "format": "html"})
    assert "Shukriya!" in html.text and "FSSAI" in html.text


@pytest.mark.asyncio
async def test_reports_right_and_staff_activity(client, world):
    db = world["db"]
    plain = await add_staff(client, world, "plain@alpha.com")  # saved without a list: everything except the money rights
    manager = await add_staff(client, world, "manager@alpha.com", ["new_order", "discounts", "reports", "orders"])
    assert (await client.get("/v1/admin/reports/summary", headers=bearer(plain))).status_code == 403
    assert (await client.get("/v1/staff-activity", headers=bearer(plain))).status_code == 403
    assert (await client.get("/v1/admin/reports/summary", headers=bearer(manager))).status_code == 200
    daily = await client.get("/v1/briefs/daily", headers=bearer(manager))
    assert daily.status_code == 200 and "whatsapp" not in daily.json() and "brief" in daily.json()
    # Some activity: the manager enters two orders, discounts one and cancels the other.
    a = await _order(client, world, manager)
    b = await _order(client, world, manager, qty=1)
    await client.post(f"/v1/pos/orders/{a['id']}/discount", json={"kind": "percent", "value": 500, "reason": "regular"}, headers=bearer(manager))
    cancel = await client.post(f"/v1/orders/{b['id']}/transition", json={"to_status": "cancelled", "notes": "guest left"}, headers=bearer(manager))
    assert cancel.status_code == 200, cancel.text
    report = (await client.get("/v1/staff-activity", headers=bearer(manager))).json()
    me = next(r for r in report["staff"] if r["name"] == "Rahul Sharma")
    assert me["orders_entered"] == 2 and me["discounts"] == 1 and me["cancels"] == 1
    whats = [e["what"] for e in report["events"]]
    assert "Discount" in whats and "Cancelled the order" in whats
    assert any(x["action"] == "order.manual_discount" for x in me["actions"])
    csv = await client.get("/v1/staff-activity/export.csv", headers=bearer(world["owner_a"]))
    assert csv.status_code == 200 and "Cancelled the order" in csv.text
    other = (await client.get("/v1/staff-activity", headers=bearer(world["owner_b"]))).json()
    assert other["staff"] == [] and other["events"] == []
    assert (await client.get("/v1/staff-activity", params={"date_from": "2026-01-01", "date_to": "2026-12-31"}, headers=bearer(world["owner_a"]))).status_code == 400


def test_every_right_sits_in_a_staff_screen_section():
    cat = perms.catalog()
    assert [c["key"] for c in cat] == perms.ALL_PERMISSIONS and all(c["group"] != "other" for c in cat)
    assert {c["key"] for c in cat if c["sensitive"]} == perms.OPT_IN
