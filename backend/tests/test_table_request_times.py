"""
Add-on PR 3: table-request response times: first response (acknowledged, else resolved), by table / staff / hour /
source (button, QR link, guest app) / reason; slow and unanswered requests; Reports right; tenants.
"""
from datetime import timedelta

import pytest

from app.timeutil import utcnow
from tests.conftest import bearer
from tests.test_staff_permissions import add_staff


@pytest.mark.asyncio
async def test_response_times(client, world):
    db, cafe = world["db"], world["cafe_a"]
    now = utcnow() - timedelta(minutes=30)

    def call(table, sid, ack=None, res=None, by="Ravi", reason="water"):
        return {"cafe_id": cafe, "table_number": table, "session_id": sid, "reason": reason, "status": "resolved" if res else "acknowledged" if ack else "open",
                "created_at": now, **({"acknowledged_at": now + timedelta(seconds=ack), "acknowledged_by": by} if ack is not None else {}),
                **({"resolved_at": now + timedelta(seconds=res), "resolved_by": by} if res is not None else {})}

    await db.staff_calls.insert_many([
        call("4", "button:B7", ack=30, res=120), call("4", "button:B7", ack=90, reason="bill"), call("5", "pub_5", res=400, by="Asha"),
        call("5", "sess-1", ack=60), call("6", "sess-2"),  # unanswered
        {**call("9", "button:B9", ack=10), "cafe_id": world["cafe_b"]},  # another restaurant
    ])
    r = (await client.get("/v1/staff-activity/table-requests", params={"slow_after": 120}, headers=bearer(world["owner_a"]))).json()
    assert r["requests"] == 5 and r["answered"] == 4 and r["unanswered"] == 1 and r["slow"] == 1
    assert r["median_seconds"] == 75 and r["slowest"][0]["table"] == "5" and r["slowest"][0]["seconds"] == 400
    by_source = {x["key"]: x for x in r["by_source"]}
    assert by_source["button"]["requests"] == 2 and by_source["button"]["median_seconds"] == 60
    assert by_source["qr_link"]["requests"] == 1 and by_source["guest_app"]["requests"] == 2
    by_staff = {x["key"]: x for x in r["by_staff"]}
    assert by_staff["Asha"]["median_seconds"] == 400 and by_staff["Not answered"]["answered"] == 0
    assert {x["key"] for x in r["by_table"]} == {"4", "5", "6"}
    plain = await add_staff(client, world, "waiter@alpha.com", ["tables"])
    manager = await add_staff(client, world, "mgr@alpha.com", ["reports"])
    assert (await client.get("/v1/staff-activity/table-requests", headers=bearer(plain))).status_code == 403
    assert (await client.get("/v1/staff-activity/table-requests", headers=bearer(manager))).status_code == 200
