"""WhatsApp campaigns: consent-only audiences, sending once per guest, caps, quota, quiet hours, receipts, STOP."""
import hashlib
import hmac
import json
from datetime import datetime, timedelta, timezone

import pytest

from app.config import settings
from app.database import init_db_indexes
from app.modules.campaigns import service
from app.modules.platform.entitlements import invalidate_entitlements
from app.modules.platform.service import update_platform_settings
from tests.conftest import bearer, order_doc

NOW = datetime.now(timezone.utc)
IST = timezone(timedelta(hours=5, minutes=30))


@pytest.fixture
def whatsapp(monkeypatch):
    """WhatsApp 'configured', with every send recorded instead of going to Meta."""
    sent = []

    async def fake_send(to, params, template=None):
        sent.append({"to": to, "params": params, "template": template})
        return True, f"wamid.{to}.{len(sent)}"

    monkeypatch.setattr(settings, "WHATSAPP_TOKEN", "token")
    monkeypatch.setattr(settings, "WHATSAPP_PHONE_NUMBER_ID", "123")
    monkeypatch.setattr(service, "send_template", fake_send)
    return sent


async def seed_guests(db, cafe_id):
    """Asha: regular, opted in. Ravi: one order 40 days ago, opted in. Neha: said no. Kabir: yes, then STOP."""
    await init_db_indexes(db)
    await update_platform_settings(db, {"campaign_send_from_hour": 0, "campaign_send_until_hour": 24}, "test")
    guests = [("9000000001", "Asha Rao"), ("9000000002", "Ravi"), ("9000000003", "Neha"), ("9000000004", "Kabir")]
    await db.customers.insert_many([{"cafe_id": cafe_id, "phone": p, "name": n, "status": "active", "created_at": NOW} for p, n in guests])
    await db.orders.insert_many(
        [order_doc(cafe_id, customer_phone="9000000001", customer_name="Asha Rao") for _ in range(3)]
        + [order_doc(cafe_id, customer_phone="9000000002", customer_name="Ravi", created_at=NOW - timedelta(days=40))]
        + [order_doc(cafe_id, customer_phone="9000000003", customer_name="Neha"), order_doc(cafe_id, customer_phone="9000000004", customer_name="Kabir")]
    )
    consent = lambda p, yes, at: {"cafe_id": cafe_id, "phone": p, "marketing_consent": yes, "timestamp": at}  # noqa: E731
    await db.consents.insert_many([
        consent("9000000001", True, NOW), consent("9000000002", True, NOW), consent("9000000003", False, NOW),
        consent("9000000004", True, NOW - timedelta(days=2)), consent("9000000004", False, NOW),
    ])


@pytest.mark.asyncio
async def test_only_opted_in_guests_are_reachable(client, world, whatsapp):
    db, a = world["db"], world["cafe_a"]
    await seed_guests(db, a)
    res = await client.get("/v1/campaigns/overview", headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    o = res.json()
    assert o["whatsapp_ready"] is True and o["opted_in"] == 2  # Neha said no; Kabir's latest choice is no
    counts = {s["key"]: s["count"] for s in o["segments"]}
    assert counts["all"] == 2 and counts["regulars"] == 1 and counts["lapsed"] == 1 and counts["new"] == 1

    aud = (await client.get("/v1/campaigns/audience", params={"segment": "regulars"}, headers=bearer(world["owner_a"]))).json()
    assert aud["count"] == 1 and aud["sample"][0]["phone"] == "••••••0001"  # numbers stay masked on screen
    assert (await client.get("/v1/campaigns/overview", headers=bearer(world["staff_a"]))).status_code == 403  # owners only


@pytest.mark.asyncio
async def test_send_once_per_guest_receipts_stop_and_results(client, world, whatsapp, monkeypatch):
    db, a = world["db"], world["cafe_a"]
    await seed_guests(db, a)
    owner = bearer(world["owner_a"])
    res = await client.post("/v1/campaigns", json={"segment": "all", "message": "20% off all pizzas this weekend!"}, headers=owner)
    assert res.status_code == 200, res.text
    camp_id = res.json()["id"]
    assert res.json()["status"] == "scheduled" and res.json()["audience_estimate"] == 2

    assert await service.dispatch_due(db) == 1
    assert len(whatsapp) == 2
    first = next(s for s in whatsapp if s["to"] == "919000000001")
    assert first["template"] == settings.WHATSAPP_MARKETING_TEMPLATE
    assert first["params"][0] == "Asha" and first["params"][2] == "20% off all pizzas this weekend!" and first["params"][3] == "No code needed."
    assert await service.dispatch_due(db) == 0 and len(whatsapp) == 2  # never sent twice

    # Delivery receipts from Meta (signed), then Asha replies STOP.
    monkeypatch.setattr(settings, "WHATSAPP_APP_SECRET", "app-secret")
    wamid = (await db.campaign_messages.find_one({"phone": "9000000001"}))["wa_message_id"]
    payload = {"entry": [{"changes": [{"value": {
        "statuses": [{"id": wamid, "status": "delivered"}, {"id": wamid, "status": "read"}],
        "messages": [{"from": "919000000001", "text": {"body": "STOP"}}],
    }}]}]}
    body = json.dumps(payload).encode()
    sig = "sha256=" + hmac.new(b"app-secret", body, hashlib.sha256).hexdigest()
    assert (await client.post("/v1/whatsapp/webhook", content=body, headers={"X-Hub-Signature-256": "sha256=bad"})).status_code == 401
    res = await client.post("/v1/whatsapp/webhook", content=body, headers={"X-Hub-Signature-256": sig, "Content-Type": "application/json"})
    assert res.status_code == 200 and res.json() == {"receipts": 2, "stops": 1}

    detail = (await client.get(f"/v1/campaigns/{camp_id}", headers=owner)).json()
    assert detail["stats"]["sent"] == 2 and detail["stats"]["read"] == 1
    assert (await client.get("/v1/campaigns/overview", headers=owner)).json()["opted_in"] == 1  # Asha opted out

    # Ravi orders within the week: credited to the campaign.
    await db.orders.insert_one(order_doc(a, customer_phone="9000000002", created_at=datetime.now(timezone.utc), total_paise=45000))
    results = (await client.get("/v1/campaigns", headers=owner)).json()[0]["results"]
    assert results["orders"] == 1 and results["revenue_paise"] == 45000 and results["guests_ordered"] == 1


@pytest.mark.asyncio
async def test_weekly_cap_quota_and_quiet_hours(client, world, whatsapp):
    db, a = world["db"], world["cafe_a"]
    await seed_guests(db, a)
    owner = bearer(world["owner_a"])
    await update_platform_settings(db, {"campaign_weekly_cap": 1}, "test")
    for _ in range(2):
        assert (await client.post("/v1/campaigns", json={"segment": "all", "message": "A weekday treat for you."}, headers=owner)).status_code == 200
        await service.dispatch_due(db)
    assert len(whatsapp) == 2  # the second campaign skipped both guests: one offer a week each
    skipped = await db.campaign_messages.count_documents({"status": "skipped"})
    assert skipped == 2

    # Plan quota: one message a month, an audience of two.
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.campaign_messages_per_month": 1}})
    invalidate_entitlements()
    res = await client.post("/v1/campaigns", json={"segment": "all", "message": "Another offer for you."}, headers=owner)
    assert res.status_code == 402

    # Quiet hours: 10:00-21:00 IST; an explicit 11 pm send is refused.
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.campaign_messages_per_month": 0}})
    invalidate_entitlements()
    await update_platform_settings(db, {"campaign_send_from_hour": 10, "campaign_send_until_hour": 21}, "test")
    late = (datetime.now(IST) + timedelta(days=1)).replace(hour=23, minute=0, second=0, microsecond=0)
    res = await client.post("/v1/campaigns", json={"segment": "all", "message": "Late night offer.", "send_at": late.isoformat()}, headers=owner)
    assert res.status_code == 400 and "10:00" in res.json()["detail"]
    noon = late.replace(hour=12)
    res = await client.post("/v1/campaigns", json={"segment": "all", "message": "Lunch offer.", "send_at": noon.isoformat()}, headers=owner)
    assert res.status_code == 200
    assert (await client.post(f"/v1/campaigns/{res.json()['id']}/cancel", headers=owner)).json()["status"] == "cancelled"


@pytest.mark.asyncio
async def test_compose_without_ai_and_plan_gate(client, world, whatsapp, monkeypatch):
    db, a = world["db"], world["cafe_a"]
    await seed_guests(db, a)
    import app.modules.menu_health.ai as ai
    monkeypatch.setattr(ai, "ai_available", lambda: False)
    res = await client.post("/v1/campaigns/compose", json={"goal": "20% off pizzas this weekend"}, headers=bearer(world["owner_a"]))
    assert res.status_code == 200 and res.json()["ai"] is False
    assert res.json()["variants"] == ["20% off pizzas this weekend."]
    assert "No code needed." in res.json()["previews"][0]
    bad = await client.post("/v1/campaigns/compose", json={"goal": "x", "deal_code": "NOPE"}, headers=bearer(world["owner_a"]))
    assert bad.status_code == 400

    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.whatsapp_campaigns": False}})
    invalidate_entitlements()
    assert (await client.get("/v1/campaigns/overview", headers=bearer(world["owner_a"]))).status_code == 402


@pytest.mark.asyncio
async def test_admin_controls_campaign_rules(client, world):
    admin = bearer(world["admin"])
    res = await client.put("/v1/admin/campaign-settings", json={"campaign_weekly_cap": 3, "campaign_message_cost_paise": 88}, headers=admin)
    assert res.status_code == 200 and res.json()["weekly_cap"] == 3 and res.json()["cost_paise"] == 88
    assert (await client.get("/v1/admin/campaign-settings", headers=bearer(world["owner_a"]))).status_code in (401, 403)


@pytest.mark.asyncio
async def test_free_campaign_from_the_owners_own_whatsapp(client, world, monkeypatch):
    """No WhatsApp API needed: each guest gets a ready link; marking sent/STOP works; the plan quota is untouched."""
    db, a = world["db"], world["cafe_a"]
    await seed_guests(db, a)
    monkeypatch.setattr(settings, "WHATSAPP_TOKEN", None)  # automatic sending not set up
    owner = bearer(world["owner_a"])

    auto = await client.post("/v1/campaigns", json={"segment": "all", "message": "20% off pizzas this weekend!"}, headers=owner)
    assert auto.status_code == 400 and "own WhatsApp" in auto.json()["detail"]

    res = await client.post("/v1/campaigns", json={"segment": "all", "message": "20% off pizzas this weekend!", "channel": "manual"}, headers=owner)
    assert res.status_code == 200, res.text
    camp = res.json()
    assert camp["status"] == "manual" and camp["channel"] == "manual" and camp["stats"]["pending"] == 2

    detail = (await client.get(f"/v1/campaigns/{camp['id']}", headers=owner)).json()
    asha = next(r for r in detail["recipients"] if r["phone"].endswith("0001"))
    assert asha["wa_link"].startswith("https://wa.me/919000000001?text=") and "20%25%20off%20pizzas" in asha["wa_link"]
    assert "Reply%20STOP" in asha["wa_link"]
    assert await service.dispatch_due(db) == 0  # the server never sends these itself

    sent = await client.post(f"/v1/campaigns/{camp['id']}/recipients/{asha['id']}/sent", headers=owner)
    assert sent.status_code == 200 and sent.json()["stats"]["sent"] == 1
    ravi = next(r for r in detail["recipients"] if r["phone"].endswith("0002"))
    stop = await client.post(f"/v1/campaigns/{camp['id']}/recipients/{ravi['id']}/stop", headers=owner)
    assert stop.json()["stats"]["opted_out"] == 1 and stop.json()["stats"]["pending"] == 0
    overview = (await client.get("/v1/campaigns/overview", headers=owner)).json()
    assert overview["opted_in"] == 1  # Ravi asked to stop: no more offers to him
    assert overview["quota"]["used"] == 0  # free sends don't use the plan's messages
    assert (await client.get(f"/v1/campaigns/{camp['id']}", headers=owner)).json()["status"] == "sent"

    # The weekly cap still protects guests: Asha already got an offer this week.
    await update_platform_settings(db, {"campaign_weekly_cap": 1}, "test")
    again = (await client.post("/v1/campaigns", json={"segment": "all", "message": "Another treat for you.", "channel": "manual"}, headers=owner)).json()
    assert again["stats"]["pending"] == 0 and again["stats"]["skipped"] == 1
    done = await client.post(f"/v1/campaigns/{again['id']}/finish", headers=owner)
    assert done.json()["status"] == "sent"
