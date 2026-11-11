from datetime import timedelta

import pytest
from bson import ObjectId

from app.config import settings
from app.modules.briefs import scheduler as brief_scheduler
from app.modules.briefs.service import rupees, template_params
from app.timeutil import utcnow
from tests.conftest import bearer, order_doc

VISITOR = "visitor-abc12345"


async def served_order(db, cafe_id, **over):
    doc = order_doc(cafe_id, order_status="served", public_token="tok-123456789", **over)
    await db.orders.insert_one(doc)
    return doc


async def rate(client, order, **body):
    return await client.post(f"/v1/public/orders/{order['_id']}/feedback", json={"token": "tok-123456789", **body})


# ----------------------------------------------------------------------------- 1. feedback


@pytest.mark.asyncio
async def test_low_rating_becomes_a_private_complaint_that_rings_the_panel(client, world):
    db, cafe = world["db"], world["cafe_a"]
    order = await served_order(db, cafe)
    res = await rate(client, order, rating=2, tags=["cold", "tasty", "bogus"], comment="Soup was cold",
                     disliked_item_ids=["i1"], wants_manager=True)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["sentiment"] == "negative" and body["google_review_url"] is None and body["manager_called"] is True

    fb = await db.feedback.find_one({"order_id": str(order["_id"])})
    assert fb["status"] == "open" and fb["tags"] == ["cold"]  # praise tags and unknown tags are dropped
    assert fb["dishes"] == [{"item_id": "i1", "name": "Latte", "vote": -1}]
    event = await db.events.find_one({"cafe_id": cafe, "event_type": "feedback.created"})
    assert event["data"]["sentiment"] == "negative" and event["data"]["wants_manager"] is True

    # once per order
    assert (await rate(client, order, rating=5)).status_code == 409

    # staff take it, then resolve it
    listed = (await client.get("/v1/feedback?status=open", headers=bearer(world["staff_a"]))).json()
    assert len(listed) == 1 and listed[0]["table_number"] == "1"
    fid = listed[0]["id"]
    ack = await client.post(f"/v1/feedback/{fid}/action", json={"action": "acknowledge"}, headers=bearer(world["staff_a"]))
    assert ack.status_code == 200 and ack.json()["status"] == "acknowledged"
    again = await client.post(f"/v1/feedback/{fid}/action", json={"action": "acknowledge"}, headers=bearer(world["owner_a"]))
    assert again.status_code == 409
    done = await client.post(f"/v1/feedback/{fid}/action", json={"action": "resolve", "note": "Replaced the soup"}, headers=bearer(world["owner_a"]))
    assert done.json()["status"] == "resolved" and done.json()["resolution_note"] == "Replaced the soup"
    assert (await client.get("/v1/feedback?status=open", headers=bearer(world["staff_a"]))).json() == []

    # another restaurant cannot see or touch it
    assert (await client.post(f"/v1/feedback/{fid}/action", json={"action": "reopen"}, headers=bearer(world["owner_b"]))).status_code == 404
    assert (await client.get("/v1/feedback", headers=bearer(world["owner_b"]))).json() == []


@pytest.mark.asyncio
async def test_happy_guest_is_offered_the_google_review_link(client, world):
    db, cafe = world["db"], world["cafe_a"]
    res = await client.patch("/v1/cafes/settings", headers=bearer(world["owner_a"]), json={
        "feedback_settings": {"enabled": True, "google_threshold": 4, "google_review_url": "https://g.page/r/cafe-alpha/review"},
    })
    assert res.status_code == 200, res.text
    bad = await client.patch("/v1/cafes/settings", headers=bearer(world["owner_a"]), json={
        "feedback_settings": {"google_review_url": "javascript:alert(1)"},
    })
    assert bad.status_code == 422

    order = await served_order(db, cafe)
    tracked = (await client.get(f"/v1/public/orders/{order['_id']}", params={"token": "tok-123456789"})).json()
    assert tracked["feedback"] == {"enabled": True, "canRate": True, "rating": None, "threshold": 4, "googleReview": True}

    res = await rate(client, order, rating=5, tags=["tasty"], liked_item_ids=["i1"])
    assert res.json()["google_review_url"] == "https://g.page/r/cafe-alpha/review"
    click = await client.post(f"/v1/public/orders/{order['_id']}/feedback/google-click", json={"token": "tok-123456789"})
    assert click.status_code == 204
    tracked = (await client.get(f"/v1/public/orders/{order['_id']}", params={"token": "tok-123456789"})).json()
    assert tracked["feedback"]["canRate"] is False and tracked["feedback"]["rating"] == 5

    summary = (await client.get("/v1/feedback/summary?days=7", headers=bearer(world["owner_a"]))).json()
    assert summary["count"] == 1 and summary["avg_rating"] == 5 and summary["google_clicks"] == 1
    assert summary["complaints"] == 0 and summary["dishes"][0]["likes"] == 1 and summary["response_rate_pct"] == 100.0


@pytest.mark.asyncio
async def test_food_not_yet_served_cannot_be_rated_and_wrong_token_is_hidden(client, world):
    db, cafe = world["db"], world["cafe_a"]
    doc = order_doc(cafe, order_status="preparing", public_token="tok-123456789")
    await db.orders.insert_one(doc)
    assert (await rate(client, doc, rating=4)).status_code == 409
    res = await client.post(f"/v1/public/orders/{doc['_id']}/feedback", json={"token": "wrong-token-xx", "rating": 4})
    assert res.status_code == 404


# ----------------------------------------------------------------------------- 2. dish insights


@pytest.mark.asyncio
async def test_dish_insights_follow_each_dish_from_seen_to_ordered_again(client, world):
    db, cafe = world["db"], world["cafe_a"]
    menu = await db.menu_items.find({"cafe_id": cafe, "status": "published"}).to_list(length=50)
    assert len(menu) >= 2
    star, skipped = str(menu[0]["_id"]), str(menu[1]["_id"])

    # 12 guests see both dishes; 10 order the first, 1 orders the second.
    for n in range(12):
        visitor = f"guest-{n:04d}-abcd"
        res = await client.post("/v1/public/dish-events", json={
            "cafe_slug": "cafe-alpha", "visitor_id": visitor, "views": [star, skipped, "not-an-id"], "adds": [skipped] if n < 6 else [],
        })
        assert res.status_code == 204
        items = []
        if n < 10:
            items.append({"item_id": star, "name": menu[0]["name"], "quantity": 1, "line_total_paise": 10000})
        if n == 0:
            items.append({"item_id": skipped, "name": menu[1]["name"], "quantity": 1, "line_total_paise": 20000})
        if items:
            await db.orders.insert_one(order_doc(cafe, visitor_id=visitor, items=items, order_status="completed",
                                                 customer_phone=f"98765{n:05d}"))
    # one guest came back for the star dish on another day
    await db.orders.insert_one(order_doc(cafe, items=[{"item_id": star, "name": menu[0]["name"], "quantity": 2, "line_total_paise": 20000}],
                                         customer_phone="9876500000", order_status="completed", created_at=utcnow() - timedelta(days=3)))
    # a repeat report the same day counts once
    await client.post("/v1/public/dish-events", json={"cafe_slug": "cafe-alpha", "visitor_id": "guest-0000-abcd", "views": [star]})
    # another restaurant's dish id is ignored
    other = await db.menu_items.find_one({"cafe_id": world["cafe_b"]})
    await client.post("/v1/public/dish-events", json={"cafe_slug": "cafe-alpha", "visitor_id": "guest-x-abcdef", "views": [str(other["_id"])]})

    res = await client.get("/v1/growth/dishes?days=30", headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    data = res.json()
    rows = {r["item_id"]: r for r in data["dishes"]}
    assert str(other["_id"]) not in rows
    a, b = rows[star], rows[skipped]
    assert a["seen"] == 12 and a["ordered_guests"] == 10 and a["conversion_pct"] == pytest.approx(83.3)
    assert a["repeat_guests"] == 1 and a["quantity"] == 12
    assert b["added"] == 6 and b["ordered_guests"] == 1 and b["cart_drop_pct"] == pytest.approx(83.3)
    assert a["verdict"] in ("star", "hidden_gem") and b["verdict"] in ("skipped", "low_interest")
    assert b["missed_revenue_paise"] > 0 and any("leave without ordering" in t for t in b["advice"])
    assert data["actions"][0]["item_id"] == skipped
    assert data["summary"]["browsing_guests"] == 12

    assert (await client.get("/v1/growth/dishes", headers=bearer(world["staff_a"]))).status_code == 403


# ----------------------------------------------------------------------------- 4. daily report


@pytest.mark.asyncio
async def test_daily_report_sums_up_the_day_and_flags_what_needs_attention(client, world):
    db, cafe = world["db"], world["cafe_a"]
    now = utcnow()
    hist = lambda minutes: [  # noqa: E731
        {"status": "order:new", "actor_type": "customer", "timestamp": now - timedelta(minutes=minutes)},
        {"status": "order:ready", "actor_type": "staff", "timestamp": now},
    ]
    await db.orders.insert_one(order_doc(cafe, order_status="completed", total_paise=50000, table_number="4", status_history=hist(35),
                                         created_at=now - timedelta(minutes=35)))
    await db.orders.insert_one(order_doc(cafe, order_status="completed", total_paise=30000, status_history=hist(10),
                                         created_at=now - timedelta(minutes=10)))
    await db.orders.insert_one(order_doc(cafe, order_status="cancelled", total_paise=9900))
    await db.orders.insert_one(order_doc(cafe, order_status="completed", total_paise=40000, created_at=now - timedelta(days=7)))
    order = await served_order(db, cafe)
    await rate(client, order, rating=1, tags=["slow"])

    res = await client.get("/v1/briefs/daily", headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    data = res.json()
    b = data["brief"]
    # served_order adds one more 200-rupee order today
    assert b["sales"]["orders"] == 3 and b["sales"]["revenue_paise"] == 100000
    assert b["sales"]["last_week"]["revenue_paise"] == 40000 and b["sales"]["vs_last_week_pct"] == 150.0
    assert b["cancelled"]["orders"] == 1 and b["feedback"]["complaints"] == 1 and b["feedback"]["open_complaints"] == 1
    assert b["kitchen"]["slowest"][0]["table_number"] == "4" and b["kitchen"]["slowest"][0]["minutes"] == 35
    texts = " ".join(h["text"] for h in b["highlights"])
    assert "up 150%" in texts and "still open" in texts and "Table 4 waited 35 min" in texts
    assert "₹1,000" in data["whatsapp_text"] and data["share_url"].startswith("https://wa.me/?text=")
    assert data["whatsapp"]["server_ready"] is False

    params = template_params(b)
    assert len(params) == 5 and all("\n" not in p for p in params)
    assert rupees(12345678) == "₹1,23,457"

    history = (await client.get("/v1/briefs/history?days=7", headers=bearer(world["owner_a"]))).json()
    assert len(history) == 7 and history[0]["orders"] == 3 and history[0]["complaints"] == 1
    assert (await client.get("/v1/briefs/daily", headers=bearer(world["staff_a"]))).status_code == 403
    assert (await client.get("/v1/briefs/daily?date=2999-01-01", headers=bearer(world["owner_a"]))).status_code == 400


@pytest.mark.asyncio
async def test_scheduled_whatsapp_summary_is_sent_once_per_day(client, world, monkeypatch):
    db, cafe = world["db"], world["cafe_a"]
    res = await client.patch("/v1/cafes/settings", headers=bearer(world["owner_a"]), json={
        "daily_brief": {"enabled": True, "whatsapp_number": "+91 98765 43210", "send_hour": 0},
    })
    assert res.status_code == 200 and res.json()["daily_brief"]["whatsapp_number"] == "919876543210"

    sent = []

    async def fake_send(to, params):
        sent.append((to, params))
        return True, "wamid.1"

    monkeypatch.setattr(brief_scheduler, "send_template", fake_send)
    monkeypatch.setattr(settings, "WHATSAPP_TOKEN", "t")
    monkeypatch.setattr(settings, "WHATSAPP_PHONE_NUMBER_ID", "123")

    assert await brief_scheduler.send_due_briefs(db) == 1
    assert await brief_scheduler.send_due_briefs(db) == 0  # already sent for that day
    assert sent[0][0] == "919876543210" and sent[0][1][0] == "Cafe Alpha"
    record = await db.brief_deliveries.find_one({"cafe_id": cafe})
    assert record["status"] == "sent" and record["trigger"] == "scheduled"

    manual = await client.post("/v1/briefs/daily/send", headers=bearer(world["owner_a"]))
    assert manual.status_code == 200 and manual.json()["status"] == "sent" and len(sent) == 2
