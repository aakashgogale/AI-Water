from datetime import datetime, timedelta, timezone
import pytest
from tests.conftest import bearer, make_user


async def _admin(db, email, role):
    user = await make_user(db, email, "platform_admin", "platform_admin")
    await db.staff_users.update_one({"email": email}, {"$set": {"admin_role": role}})
    return user


@pytest.mark.asyncio
async def test_a_ticket_goes_back_and_forth_and_internal_notes_stay_internal(client, world):
    db = world["db"]
    staff, owner_b = bearer(world["staff_a"]), bearer(world["owner_b"])
    h = bearer(world["admin"])
    created = await client.post("/v1/support/tickets", json={
        "subject": "UPI payments not showing", "category": "payments", "priority": "urgent",
        "message": "Guests paid but the panel does not show it.", "page": "/restaurant/payments",
    }, headers=staff)
    assert created.status_code == 201, created.text
    t = created.json()
    assert t["number"].startswith("T-") and t["status"] == "open"
    assert (await client.post("/v1/support/tickets", json={"subject": "As admin", "message": "should not work"}, headers=h)).status_code == 403
    assert (await client.get(f"/v1/support/tickets/{t['id']}", headers=owner_b)).status_code == 404  # another restaurant

    summary = (await client.get("/v1/admin/support/summary", headers=h)).json()
    assert summary["unread"] == 1 and summary["urgent"] == 1 and summary["unassigned"] == 1
    listed = (await client.get("/v1/admin/support/tickets", params={"status": "active"}, headers=h)).json()
    assert [x["id"] for x in listed["tickets"]] == [t["id"]] and listed["tickets"][0]["unread"] is True
    detail = (await client.get(f"/v1/admin/support/tickets/{t['id']}", headers=h)).json()
    assert detail["restaurant"]["name"] == "Cafe Alpha" and detail["messages"][0]["author_type"] == "restaurant"

    await client.post(f"/v1/admin/support/tickets/{t['id']}/messages", json={"body": "Their UPI ID looks wrong", "internal": True}, headers=h)
    reply = await client.post(f"/v1/admin/support/tickets/{t['id']}/messages", json={"body": "Please check Settings → UPI ID."}, headers=h)
    assert reply.status_code == 201
    after = (await client.get(f"/v1/admin/support/tickets/{t['id']}", headers=h)).json()
    assert after["status"] == "waiting_on_restaurant" and after["assigned_to"]["email"] == world["admin"]["email"] and after["first_response_at"]
    assert (await db.events.find_one({"type": "support.replied"}) or await db.events.find_one({"event_type": "support.replied"})) is not None

    assert (await client.get("/v1/support/unread", headers=staff)).json()["unread"] == 1
    mine = (await client.get(f"/v1/support/tickets/{t['id']}", headers=staff)).json()
    bodies = [m["body"] for m in mine["messages"]]
    assert "Please check Settings → UPI ID." in bodies and "Their UPI ID looks wrong" not in bodies
    assert (await client.get("/v1/support/unread", headers=staff)).json()["unread"] == 0

    assert (await client.post(f"/v1/support/tickets/{t['id']}/messages", json={"body": "Fixed it, thanks!"}, headers=staff)).status_code == 201
    assert (await client.get(f"/v1/admin/support/tickets/{t['id']}", headers=h)).json()["status"] == "open"

    other = await _admin(db, "sup7@hellotable.app", "support")
    assigned = (await client.patch(f"/v1/admin/support/tickets/{t['id']}", json={"assigned_to": other["id"], "status": "closed"}, headers=h)).json()
    assert assigned["assigned_to"]["email"] == "sup7@hellotable.app" and assigned["status"] == "closed"
    assert (await client.post(f"/v1/support/tickets/{t['id']}/messages", json={"body": "One more thing"}, headers=staff)).status_code == 400
    finance = await _admin(db, "fin7@hellotable.app", "finance")
    assert (await client.get("/v1/admin/support/tickets", headers=bearer(finance))).status_code == 200
    assert (await client.post(f"/v1/admin/support/tickets/{t['id']}/messages", json={"body": "x"}, headers=bearer(finance))).status_code == 403


@pytest.mark.asyncio
async def test_internal_notes_per_restaurant(client, world):
    db, a = world["db"], world["cafe_a"]
    support = await _admin(db, "sup8@hellotable.app", "support")
    finance = await _admin(db, "fin8@hellotable.app", "finance")
    hs, hf, h = bearer(support), bearer(finance), bearer(world["admin"])
    note = (await client.post(f"/v1/admin/support/notes/{a}", json={"body": "Owner prefers WhatsApp after 4 pm", "pinned": True}, headers=hs)).json()
    await client.post(f"/v1/admin/support/notes/{a}", json={"body": "Asked about AI photos"}, headers=h)
    assert (await client.post(f"/v1/admin/support/notes/{a}", json={"body": "x"}, headers=hf)).status_code == 403
    notes = (await client.get(f"/v1/admin/support/notes/{a}", headers=hf)).json()
    assert notes[0]["id"] == note["id"] and notes[0]["pinned"] and len(notes) == 2
    assert (await client.patch(f"/v1/admin/support/notes/note/{note['id']}", json={"body": "changed"}, headers=h)).status_code == 403
    assert (await client.patch(f"/v1/admin/support/notes/note/{note['id']}", json={"pinned": False}, headers=h)).json()["pinned"] is False
    assert (await client.delete(f"/v1/admin/support/notes/note/{note['id']}", headers=h)).status_code == 200  # super admin may
    assert (await client.get("/v1/support/tickets", headers=bearer(world["owner_a"]))).status_code == 200


@pytest.mark.asyncio
async def test_view_as_restaurant_is_read_only_recorded_and_ends(client, world):
    db, a = world["db"], world["cafe_a"]
    support = await _admin(db, "sup9@hellotable.app", "support")
    finance = await _admin(db, "fin9@hellotable.app", "finance")
    assert (await client.post("/v1/admin/support/view-as", json={"cafe_id": a, "reason": "Owner says payments vanish"}, headers=bearer(finance))).status_code == 403
    assert (await client.post("/v1/admin/support/view-as", json={"cafe_id": a, "reason": "x"}, headers=bearer(support))).status_code == 422

    started = (await client.post("/v1/admin/support/view-as", json={"cafe_id": a, "reason": "Owner says payments vanish"}, headers=bearer(support))).json()
    session = started["panel_session"]
    assert session["role"] == "owner" and session["cafe_name"] == "Cafe Alpha" and session["view_as"]["reason"] == "Owner says payments vanish"
    v = {"Authorization": f"Bearer {session['access_token']}"}

    me = await client.get("/v1/cafes/me", headers=v)
    assert me.status_code == 200 and me.json()["name"] == "Cafe Alpha"
    assert (await client.get("/v1/tables", headers=v)).status_code == 200
    assert (await client.post("/v1/ws-ticket", headers=v)).status_code == 200  # live board still works
    for method, path, body in (("post", "/v1/tables/bulk", {"count": 1}), ("patch", "/v1/cafes/settings", {"name": "Hacked"}),
                               ("post", "/v1/support/tickets", {"subject": "pretend", "message": "from support view"})):
        res = await getattr(client, method)(path, json=body, headers=v)
        assert res.status_code == 403 and "Read-only" in res.json()["detail"], path
    assert (await client.get("/v1/admin/cafes", headers=v)).status_code == 403  # never an admin login
    assert (await client.get("/v1/admin/overview", headers=v)).json().get("total_restaurants") is None  # the restaurant's own numbers only

    log = (await client.get("/v1/admin/support/view-as-sessions", params={"cafe_id": a}, headers=bearer(world["admin"]))).json()
    assert log[0]["admin_email"] == "sup9@hellotable.app" and log[0]["requests"] >= 5 and log[0]["active"]
    owner_log = (await client.get("/v1/support/view-as-log", headers=bearer(world["owner_a"]))).json()
    assert owner_log[0]["reason"] == "Owner says payments vanish"
    assert await db.audit_logs.find_one({"action": "support.view_as", "target_id": a})

    assert (await client.post("/v1/support/view-as/end", headers=v)).json()["ended"] is True
    assert (await client.get("/v1/cafes/me", headers=v)).status_code == 401

    # A new session dies when the admin is signed out everywhere.
    again = (await client.post("/v1/admin/support/view-as", json={"cafe_id": a, "reason": "Second look at payments"}, headers=bearer(support))).json()
    v2 = {"Authorization": f"Bearer {again['panel_session']['access_token']}"}
    assert (await client.get("/v1/cafes/me", headers=v2)).status_code == 200
    await client.post(f"/v1/admin/admins/{support['id']}/sign-out", headers=bearer(world["admin"]))
    from app.modules.auth_tenancy.dependencies import invalidate_account_cache

    invalidate_account_cache()
    assert (await client.get("/v1/cafes/me", headers=v2)).status_code == 401


@pytest.mark.asyncio
async def test_unanswered_urgent_tickets_raise_a_health_alert(client, world, monkeypatch):
    from app.modules.health import monitor
    from mongomock_motor import AsyncMongoMockDatabase

    async def ping(self, *args, **kwargs):
        return {"ok": 1}

    monkeypatch.setattr(AsyncMongoMockDatabase, "command", ping, raising=False)
    db = world["db"]
    await client.post("/v1/support/tickets", json={"subject": "Kitchen screen blank", "priority": "urgent", "message": "Nothing shows."},
                      headers=bearer(world["owner_a"]))
    await db.support_tickets.update_many({}, {"$set": {"last_message_at": datetime.now(timezone.utc) - timedelta(minutes=45)}})
    await monitor.run_checks(db)
    alert = await db.platform_alerts.find_one({"_id": "support.waiting"})
    assert alert and alert["status"] == "open"
