"""
Aggregator Hub PR 6: the parcel-bag QR (only when switched on, only on platform orders' KOTs, printed as a real QR),
the offer code must be a real deal, and the dashboard: commission from payouts where imported and estimated from
the terms otherwise, against what direct orders with the offer code saved.
"""
import pytest

from app.core import jobs
from app.core.breaker import reset_all
from app.modules.hub import inbox, registry, service
from app.modules.printing import kot
from tests.conftest import bearer
from tests.test_hub_intake import _drain, _send, _setup


@pytest.fixture(autouse=True)
def fresh():
    jobs.reset_for_tests()
    service.register_jobs()
    inbox.register_jobs()
    reset_all()
    registry.reset()
    yield


@pytest.mark.asyncio
async def test_bag_qr_and_dashboard(client, world):
    db, cafe, owner = world["db"], world["cafe_a"], bearer(world["owner_a"])
    info = await _setup(client, world, channels=("swiggy",))
    menu = await db.menu_items.find({"cafe_id": cafe}).to_list(3)
    await _send(client, info["swiggy"], service.mock_payload(menu, "G-0"))
    await _drain(db)
    plain = await db.orders.find_one({"channel.external_id": "G-0"})
    assert "bag_qr" not in plain["channel"]  # off by default
    bad = await client.put("/v1/hub/growth", json={"offer_code": "NOPE10"}, headers=owner)
    assert bad.status_code == 400 and "Create the deal" in bad.json()["detail"]
    await db.deals.insert_one({"cafe_id": cafe, "code": "DIRECT10", "is_active": True})
    ok = await client.put("/v1/hub/growth", json={"bag_qr": True, "offer_code": "direct10", "whatsapp": "98765 00099"}, headers=owner)
    assert ok.status_code == 200 and ok.json()["offer_code"] == "DIRECT10" and ok.json()["whatsapp"] == "919876500099"
    await _send(client, info["swiggy"], service.mock_payload(menu, "G-1"))
    await _drain(db)
    order = await db.orders.find_one({"channel.external_id": "G-1"})
    bag = order["channel"]["bag_qr"]
    assert bag["url"].startswith("https://wa.me/919876500099") and "DIRECT10" in bag["url"] and "DIRECT10" in bag["caption"]
    doc = kot.kot_doc(order, order["items"], kind="kot", kot_no=1, station="Kitchen")
    rows = kot.doc_lines(doc)
    assert rows[-1] == ("qr", bag["url"])
    assert b"\x1d(k" in kot.render_escpos_text(doc, kot.resolve_profile(None))
    assert "bag_qr" not in kot.kot_doc(order, order["items"], kind="kot_void", kot_no=1, station="Kitchen")
    # Dashboard: 2 platform orders (estimated at 20% + 18% GST); 1 imported payout line; 2 direct orders with the code.
    await client.put("/v1/hub/reconcile/swiggy/terms", json={"commission_percent": 20, "commission_gst_percent": 18, "fees_paise": 0}, headers=owner)
    await db.hub_payouts.insert_one({"cafe_id": cafe, "channel": "swiggy", "imported_at": order["created_at"], "results": [
        {"external_id": "G-0", "gross_paise": plain["total_paise"], "commission_paise": 1_000, "commission_gst_paise": 180, "fees_paise": 0}]})
    for phone in ("9876500101", "9876500101"):
        await db.orders.insert_one({"cafe_id": cafe, "applied_deal_code": "DIRECT10", "total_paise": 50_000, "customer_phone": phone,
                                    "order_status": "completed", "created_at": order["created_at"]})
    dash = (await client.get("/v1/hub/growth", headers=owner)).json()
    sw = dash["channels"][0]
    assert sw["orders"] == 2 and sw["from_payouts"] == 1 and sw["estimated_orders"] == 1
    expected = 1_180 + order["total_paise"] * 2360 // 10_000
    assert sw["commission_paise"] == expected and dash["commission_paise"] == expected
    assert dash["direct"]["orders"] == 2 and dash["direct"]["sales_paise"] == 100_000 and dash["direct"]["repeat_guests"] == 1
    assert dash["direct"]["saved_paise"] == 100_000 * dash["commission_rate_bp"] // 10_000 > 0
    assert (await client.get("/v1/hub/growth", headers=bearer(world["staff_a"]))).status_code == 403
