"""
Add-on PR 1 (screens): "order ready" on WhatsApp for pickup orders (off by default, once per order, not for dine-in or
platform orders, skipped when cancelled), and menu-board time slots / offers / combos settings.
"""
import pytest
from bson import ObjectId

from app.core import jobs
from app.database import INDEX_SPECS, _ensure_index
from app.modules.screens import alerts, engine
from app.modules.platform.entitlements import invalidate_entitlements
from tests.conftest import bearer


def test_board_slots_are_checked():
    ok = engine.clean_config("menu_board", {"slots": [{"from": "07:00", "to": "11:00", "categories": ["Breakfast"]}], "offers": False})
    assert ok["slots"][0]["categories"] == ["Breakfast"] and ok["offers"] is False
    for bad in ([{"from": "7", "to": "11:00", "categories": ["A"]}], [{"from": "07:00", "to": "07:00", "categories": ["A"]}],
                [{"from": "07:00", "to": "11:00", "categories": []}], "nope"):
        with pytest.raises(engine.ScreenError):
            engine.clean_config("menu_board", {"slots": bad})


@pytest.mark.asyncio
async def test_order_ready_whatsapp(client, world, monkeypatch):
    db, cafe, owner = world["db"], world["cafe_a"], bearer(world["owner_a"])
    for spec in INDEX_SPECS:
        if spec[0] in ("jobs", "dead_jobs"):
            await _ensure_index(db, spec)
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.screens": True}})
    invalidate_entitlements()
    sent = []

    async def fake_send(to, params, template=None):
        sent.append((to, params, template))
        return True, "id"

    import app.modules.briefs.whatsapp as wa
    from app.config import settings

    monkeypatch.setattr(wa, "send_template", fake_send)
    monkeypatch.setattr(type(settings), "whatsapp_configured", property(lambda self: True))
    item = await db.menu_items.find_one({"cafe_id": cafe})

    async def order(kind="takeaway", phone="9876500123"):
        body = {"order_type": kind, "items": [{"id": str(item["_id"]), "quantity": 1}], "customer_phone": phone, "customer_name": "Asha"}
        if kind == "dine_in":
            body["table_number"] = "1"
        res = await client.post("/v1/pos/orders", json=body, headers=owner)
        assert res.status_code == 200, res.text
        return res.json()["id"]

    first = await order()
    assert await alerts.queue_if_due(db, cafe, first) is False  # off by default
    assert (await client.put("/v1/screens/alerts", json={"order_ready_whatsapp": True}, headers=owner)).json()["order_ready_whatsapp"]
    await db.orders.update_one({"_id": ObjectId(first)}, {"$set": {"order_status": "ready"}})
    assert await alerts.queue_if_due(db, cafe, first) is True
    assert await alerts.queue_if_due(db, cafe, first) is True  # queued again: the dedupe key keeps it to one job
    assert await db.jobs.count_documents({"type": "notify.order_ready_whatsapp"}) == 1
    dine = await order("dine_in")
    assert await alerts.queue_if_due(db, cafe, dine) is False
    no_phone = await order(phone="")
    assert await alerts.queue_if_due(db, cafe, no_phone) is False
    while await jobs.drain(db, limit=50):
        pass
    assert len(sent) == 1 and sent[0][0] == "919876500123" and sent[0][1][1].startswith("#") and sent[0][2] == settings.WHATSAPP_ORDER_READY_TEMPLATE
    # Cancelled before the job ran: nothing is sent.
    second = await order()
    await alerts.queue_if_due(db, cafe, second)
    await db.orders.update_one({"_id": ObjectId(second)}, {"$set": {"order_status": "cancelled"}})
    while await jobs.drain(db, limit=50):
        pass
    assert len(sent) == 1
    assert (await client.put("/v1/screens/alerts", json={"order_ready_whatsapp": True}, headers=bearer(world["staff_a"]))).status_code == 403
