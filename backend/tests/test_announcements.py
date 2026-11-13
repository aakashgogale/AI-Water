import asyncio
from datetime import datetime, timedelta, timezone
import pytest
from bson import ObjectId
from app.modules.announcements import service
from tests.conftest import bearer, make_user

NOW = lambda: datetime.now(timezone.utc)  # noqa: E731


class Outbox:
    def __init__(self, monkeypatch, fail_email_to=()):
        self.emails, self.whatsapps = [], []
        self.fail = set(fail_email_to)

        async def email(to, subject, text, html_body=None):
            if to in self.fail:
                return False, "Mailbox full"
            self.emails.append((to, subject))
            return True, "<id>"

        async def whatsapp(to, params, template=None):
            self.whatsapps.append((to, params, template))
            return True, "wamid"

        monkeypatch.setattr(service, "send_email", email)
        monkeypatch.setattr(service, "send_template", whatsapp)


async def _settle(db, ann_id):
    for _ in range(50):
        a = await db.announcements.find_one({"_id": ObjectId(ann_id)})
        stats = a.get("stats") or {}
        if "email_pending" in stats and stats["email_pending"] == 0 and stats.get("whatsapp_pending", 0) == 0:
            return stats
        await asyncio.sleep(0.02)
    raise AssertionError("external sending did not finish")


DRAFT = {
    "title": "New: AI photos for dishes", "body": "Open Menu health and tap 'AI photo' on any dish.\n\nIt is free this month.",
    "kind": "feature", "severity": "info", "banner": True,
    "audience": {"plans": ["free"]}, "channels": {"panel": True, "email": True, "whatsapp": True},
}


@pytest.mark.asyncio
async def test_an_announcement_reaches_panels_email_and_whatsapp(client, world, monkeypatch):
    db, h = world["db"], bearer(world["admin"])
    a, b = world["cafe_a"], world["cafe_b"]
    await db.cafes.update_one({"_id": ObjectId(a)}, {"$set": {"phone": "98765 43210", "owner_email": "owner@alpha.com"}})
    await db.cafes.update_one({"_id": ObjectId(b)}, {"$set": {"owner_email": "owner@beta.com", "phone": None}})
    out = Outbox(monkeypatch, fail_email_to={"owner@beta.com"})

    preview = (await client.post("/v1/admin/announcements/audience-preview", json={"plans": ["free"]}, headers=h)).json()
    assert preview["count"] == 2 and preview["with_email"] == 2 and preview["with_whatsapp"] == 1  # the pending cafe is not live
    created = (await client.post("/v1/admin/announcements", json=DRAFT, headers=h)).json()
    assert created["status"] == "draft"
    assert (await client.get("/v1/announcements", headers=bearer(world["owner_a"]))).json()["items"] == []  # drafts stay private

    sent = (await client.post(f"/v1/admin/announcements/{created['id']}/send", headers=h)).json()
    assert sent["status"] == "sent" and sent["stats"]["recipients"] == 2
    assert (await client.post(f"/v1/admin/announcements/{created['id']}/send", headers=h)).status_code == 409  # only once
    stats = await _settle(db, created["id"])
    assert stats["email_sent"] == 1 and stats["email_failed"] == 1 and stats["whatsapp_sent"] == 1 and stats["whatsapp_missing"] == 1
    assert out.whatsapps[0][0] == "919876543210" and out.whatsapps[0][1][0] == DRAFT["title"]

    staff = bearer(world["staff_a"])
    mine = (await client.get("/v1/announcements", headers=staff)).json()
    assert mine["unread"] == 1 and mine["banners"][0]["title"] == DRAFT["title"] and mine["items"][0]["kind_label"] == "New feature"
    assert (await client.post(f"/v1/announcements/{created['id']}/dismiss", headers=staff)).status_code == 200
    mine = (await client.get("/v1/announcements", headers=staff)).json()
    assert mine["unread"] == 0 and mine["banners"] == []
    assert (await client.post(f"/v1/announcements/{created['id']}/read", headers=bearer(world["owner_p"]))).status_code in (401, 404)

    detail = (await client.get(f"/v1/admin/announcements/{created['id']}", headers=h)).json()
    alpha = next(d for d in detail["deliveries"] if d["cafe_id"] == a)
    assert alpha["read_at"] and alpha["email"]["status"] == "sent" and alpha["whatsapp"]["status"] == "sent"
    assert detail["stats"]["read"] == 1

    out.fail.clear()
    retried = (await client.post(f"/v1/admin/announcements/{created['id']}/retry", headers=h)).json()
    assert retried["stats"]["email_failed"] == 0 and retried["stats"]["email_sent"] == 2

    # After sending only the end date can change; withdrawing hides it from every panel.
    assert (await client.patch(f"/v1/admin/announcements/{created['id']}", json={"title": "Changed"}, headers=h)).status_code == 400
    assert (await client.delete(f"/v1/admin/announcements/{created['id']}", headers=h)).status_code == 400
    assert (await client.post(f"/v1/admin/announcements/{created['id']}/withdraw", headers=h)).json()["status"] == "withdrawn"
    assert (await client.get("/v1/announcements", headers=staff)).json()["items"] == []


@pytest.mark.asyncio
async def test_audiences_schedules_and_expiry(client, world, monkeypatch):
    db, h = world["db"], bearer(world["admin"])
    a, b = world["cafe_a"], world["cafe_b"]
    Outbox(monkeypatch)
    await db.cafes.update_one({"_id": ObjectId(b)}, {"$set": {"city": "Pune", "plan": "pro"}})

    for audience, expected in (({"cafe_ids": [a]}, 1), ({"plans": ["pro"]}, 1), ({"cities": ["Pune"]}, 1), ({}, 2),
                               ({"money_model": "commission"}, 0), ({"billing_statuses": ["free"]}, 2)):
        res = (await client.post("/v1/admin/announcements/audience-preview", json=audience, headers=h)).json()
        assert res["count"] == expected, (audience, res)

    downtime = {**DRAFT, "title": "Maintenance on Sunday 2-3 am", "kind": "downtime", "severity": "warning",
                "audience": {"cities": ["Pune"]}, "channels": {"panel": True}, "ends_at": (NOW() + timedelta(days=2)).isoformat()}
    ann = (await client.post("/v1/admin/announcements", json=downtime, headers=h)).json()
    assert (await client.post(f"/v1/admin/announcements/{ann['id']}/schedule", json={"starts_at": (NOW() - timedelta(minutes=5)).isoformat()}, headers=h)).status_code == 400
    sched = (await client.post(f"/v1/admin/announcements/{ann['id']}/schedule", json={"starts_at": (NOW() + timedelta(hours=1)).isoformat()}, headers=h)).json()
    assert sched["status"] == "scheduled"
    assert await service.publish_due(db) == 0
    await db.announcements.update_one({"_id": ObjectId(ann["id"])}, {"$set": {"starts_at": NOW() - timedelta(seconds=1)}})
    assert await service.publish_due(db) == 1

    beta_items = (await client.get("/v1/announcements", headers=bearer(world["owner_b"]))).json()["items"]
    assert [i["title"] for i in beta_items] == ["Maintenance on Sunday 2-3 am"]
    assert (await client.get("/v1/announcements", headers=bearer(world["owner_a"]))).json()["items"] == []  # not in Pune

    await db.announcements.update_one({"_id": ObjectId(ann["id"])}, {"$set": {"ends_at": NOW() - timedelta(minutes=1)}})
    assert (await client.get("/v1/announcements", headers=bearer(world["owner_b"]))).json()["items"] == []  # expired

    assert (await client.post("/v1/admin/announcements", json={**DRAFT, "channels": {"panel": False, "email": False, "whatsapp": False}}, headers=h)).status_code == 422
    finance = await make_user(db, "fin11@hellotable.app", "platform_admin", "platform_admin")
    await db.staff_users.update_one({"email": "fin11@hellotable.app"}, {"$set": {"admin_role": "finance"}})
    assert (await client.get("/v1/admin/announcements", headers=bearer(finance))).status_code == 200
    assert (await client.post("/v1/admin/announcements", json=DRAFT, headers=bearer(finance))).status_code == 403


def test_whatsapp_numbers():
    assert service.whatsapp_number("98765 43210") == "919876543210"
    assert service.whatsapp_number("+91 98765-43210") == "919876543210"
    assert service.whatsapp_number("09876543210") == "919876543210"
    assert service.whatsapp_number("123") is None
