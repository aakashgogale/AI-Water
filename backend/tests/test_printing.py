import asyncio
import base64
from datetime import timedelta

import pytest

from app.modules.printing import apps, kot, service
from app.modules.realtime.ws_hub import WSClientConnection, WebSocketHub
from app.timeutil import as_utc, utcnow
from tests.conftest import bearer


async def _item(db, cafe_id, name):
    return await db.menu_items.find_one({"cafe_id": cafe_id, "name": name})


class _FakeR2:
    """Stands in for the R2 bucket, so these tests never reach the real one."""

    def __init__(self):
        self.objects = {}

    def put_object(self, Bucket, Key, Body, **meta):
        self.objects[(Bucket, Key)] = (Body, meta)

    def get_object(self, Bucket, Key):
        if (Bucket, Key) not in self.objects:
            raise Exception("An error occurred (NoSuchKey) when calling the GetObject operation")
        body = self.objects[(Bucket, Key)][0]
        return {"Body": type("B", (), {"read": lambda self: body})()}


@pytest.fixture(autouse=True)
def fake_r2(monkeypatch):
    r2 = _FakeR2()
    monkeypatch.setattr(apps, "r2_configured", lambda: True)
    monkeypatch.setattr(apps, "_r2_client", lambda: r2)
    apps._cache.update(at=0.0, value=None)
    return r2


async def _pair(client, owner, name="Counter PC"):
    code = (await client.post("/v1/printing/pairing-code", headers=bearer(owner))).json()["code"]
    res = await client.post("/v1/print-agent/pair", json={"code": code, "name": name, "platform": "windows", "version": "1.0.0"})
    assert res.status_code == 200, res.text
    paired = res.json()
    return paired["agent_id"], {"Authorization": f"Bearer {paired['token']}"}


async def _printer(client, owner, agent_id, name="Kitchen printer", **profile):
    res = await client.post("/v1/printing/printers", json={
        "name": name, "delivery": "agent", "agent_id": agent_id,
        "transport": {"type": "tcp", "address": "192.168.1.50"}, "profile": {"model": "generic_80", **profile},
    }, headers=bearer(owner))
    assert res.status_code == 200, res.text
    return res.json()


async def _pos_order(client, user, db, cafe_id, names):
    items = [{"id": str((await _item(db, cafe_id, n))["_id"])} for n in names]
    res = await client.post("/v1/pos/orders", json={"order_type": "takeaway", "items": items, "payment_method": "cash"}, headers=bearer(user))
    assert res.status_code == 200, res.text
    return res.json()


@pytest.mark.asyncio
async def test_pair_print_and_acknowledge(client, world):
    db, owner, cafe = world["db"], world["owner_a"], world["cafe_a"]
    agent_id, agent = await _pair(client, owner)
    printer = await _printer(client, owner, agent_id)
    assert printer["transport"]["port"] == 9100 and printer["agent_name"] == "Counter PC"

    hb = await client.post("/v1/print-agent/heartbeat", json={
        "version": "1.0.0", "discovered": [{"type": "windows", "name": "EPSON TM-T82", "queue": "EPSON TM-T82 Receipt"}],
    }, headers=agent)
    assert hb.status_code == 200 and hb.json()["printers"][0]["transport"]["address"] == "192.168.1.50"

    order = await _pos_order(client, world["staff_a"], db, cafe, ["Classic Cold Coffee"])
    assert order["order_status"] == "preparing"
    await service.handle_order(db, cafe, order["id"])
    await service.handle_order(db, cafe, order["id"])  # the same event twice never prints twice

    jobs = (await client.get("/v1/print-agent/jobs", headers=agent)).json()
    assert len(jobs) == 1 and jobs[0]["printer"]["transport"]["type"] == "tcp"
    payload = base64.b64decode(jobs[0]["payload_b64"])
    assert payload.startswith(b"\x1b@") and b"KOT #1" in payload and b"Classic Cold Coffee" in payload
    assert (await client.get("/v1/print-agent/jobs", headers=agent)).json() == []  # handed out once

    ack = await client.post(f"/v1/print-agent/jobs/{jobs[0]['id']}/ack", json={"ok": True}, headers=agent)
    assert ack.status_code == 200
    listed = (await client.get(f"/v1/printing/jobs?order_id={order['id']}", headers=bearer(world["staff_a"]))).json()
    assert listed[0]["status"] == "printed" and listed[0]["kot_no"] == 1 and listed[0]["station"] == "Kitchen"

    # Reprint keeps the KOT number and says REPRINT.
    rep = await client.post(f"/v1/printing/orders/{order['id']}/reprint", headers=bearer(world["staff_a"]))
    assert rep.status_code == 200 and rep.json()[0]["kot_no"] == 1 and rep.json()[0]["reprint"]
    assert b"REPRINT" in base64.b64decode((await client.get("/v1/print-agent/jobs", headers=agent)).json()[0]["payload_b64"])

    png = await client.get(f"/v1/printing/jobs/{jobs[0]['id']}/preview.png", headers=bearer(owner))
    assert png.status_code == 200 and png.content[:4] == b"\x89PNG"


@pytest.mark.asyncio
async def test_stations_split_an_order_and_cancel_prints_a_void(client, world):
    db, owner, cafe = world["db"], world["owner_a"], world["cafe_a"]
    agent_id, agent = await _pair(client, owner)
    kitchen = await _printer(client, owner, agent_id, "Kitchen")
    bar = await _printer(client, owner, agent_id, "Bar")
    fries = await _item(db, cafe, "Masala French Fries")
    coffee = await _item(db, cafe, "Classic Cold Coffee")
    await client.post("/v1/printing/stations", json={"name": "Kitchen", "printer_id": kitchen["id"]}, headers=bearer(owner))
    bar_station = await client.post("/v1/printing/stations", json={
        "name": "Bar", "printer_id": bar["id"], "categories": [coffee["category"]],
    }, headers=bearer(owner))
    assert bar_station.status_code == 200 and not bar_station.json()["is_default"]

    order = await _pos_order(client, world["staff_a"], db, cafe, ["Classic Cold Coffee", "Masala French Fries"])
    await service.handle_order(db, cafe, order["id"])
    jobs = (await client.get("/v1/print-agent/jobs", headers=agent)).json()
    by_printer = {j["printer_id"]: base64.b64decode(j["payload_b64"]) for j in jobs}
    assert set(by_printer) == {kitchen["id"], bar["id"]}
    assert b"Cold Coffee" in by_printer[bar["id"]] and b"Fries" not in by_printer[bar["id"]]
    assert fries["name"].encode() in by_printer[kitchen["id"]]

    await db.orders.update_one({"_id": service._oid(order["id"])}, {"$set": {"order_status": "cancelled"}})
    await service.handle_order(db, cafe, order["id"])
    voids = (await client.get("/v1/print-agent/jobs", headers=agent)).json()
    assert len(voids) == 2 and all(b"CANCELLED" in base64.b64decode(v["payload_b64"]) for v in voids)


@pytest.mark.asyncio
async def test_offline_device_moves_to_backup_then_alerts(client, world):
    db, owner, cafe = world["db"], world["owner_a"], world["cafe_a"]
    agent_id, _ = await _pair(client, owner)
    main = await _printer(client, owner, agent_id, "Main")
    backup = await _printer(client, owner, agent_id, "Backup")
    await client.post("/v1/printing/stations", json={"name": "Kitchen", "printer_id": main["id"], "backup_printer_id": backup["id"]}, headers=bearer(owner))

    order = await _pos_order(client, world["staff_a"], db, cafe, ["Classic Cold Coffee"])
    await service.handle_order(db, cafe, order["id"])
    old = utcnow() - timedelta(minutes=5)
    await db.print_jobs.update_many({}, {"$set": {"queued_at": old}})
    await service.sweep_once(db)
    job = await db.print_jobs.find_one({"order_id": order["id"]})
    assert job["printer_id"] == backup["id"] and job["status"] == "queued" and job["moved_to_backup"]

    await db.print_jobs.update_many({}, {"$set": {"queued_at": old}})
    await service.sweep_once(db)
    job = await db.print_jobs.find_one({"order_id": order["id"]})
    assert job["status"] == "failed"
    assert await db.events.find_one({"cafe_id": cafe, "event_type": "print.failed", "data.job_id": str(job["_id"])})

    retry = await client.post(f"/v1/printing/jobs/{job['_id']}/retry", headers=bearer(world["staff_a"]))
    assert retry.status_code == 200 and retry.json()["status"] == "queued"


@pytest.mark.asyncio
async def test_isolation_and_auth(client, world):
    db, owner = world["db"], world["owner_a"]
    agent_id, agent = await _pair(client, owner)
    await _printer(client, owner, agent_id)
    order = await _pos_order(client, world["staff_a"], db, world["cafe_a"], ["Classic Cold Coffee"])
    await service.handle_order(db, world["cafe_a"], order["id"])
    job_id = str((await db.print_jobs.find_one({}))["_id"])

    # Another restaurant's device can't see or confirm this restaurant's jobs.
    _, other = await _pair(client, world["owner_b"])
    assert (await client.get("/v1/print-agent/jobs", headers=other)).json() == []
    assert (await client.post(f"/v1/print-agent/jobs/{job_id}/ack", json={"ok": True}, headers=other)).status_code == 404
    assert (await client.get("/v1/printing/jobs", headers=bearer(world["owner_b"]))).json() == []
    # Another restaurant can't attach a printer to this restaurant's device.
    res = await client.post("/v1/printing/printers", json={
        "name": "x", "agent_id": agent_id, "transport": {"type": "tcp", "address": "10.0.0.2"},
    }, headers=bearer(world["owner_b"]))
    assert res.status_code == 400

    # Staff can reprint but not change printers; codes are single-use; revoked devices are locked out.
    assert (await client.post("/v1/printing/pairing-code", headers=bearer(world["staff_a"]))).status_code == 403
    code = (await client.post("/v1/printing/pairing-code", headers=bearer(owner))).json()["code"]
    assert (await client.post("/v1/print-agent/pair", json={"code": code})).status_code == 200
    assert (await client.post("/v1/print-agent/pair", json={"code": code})).status_code == 400
    assert (await client.delete(f"/v1/printing/agents/{agent_id}", headers=bearer(owner))).status_code == 200
    assert (await client.get("/v1/print-agent/jobs", headers=agent)).status_code == 401
    assert (await client.get("/v1/print-agent/jobs", headers={"Authorization": "Bearer pa_nope"})).status_code == 401


@pytest.mark.asyncio
async def test_auto_print_off_and_trigger_on_create(client, world):
    db, owner, cafe = world["db"], world["owner_a"], world["cafe_a"]
    agent_id, _ = await _pair(client, owner)
    await _printer(client, owner, agent_id)
    order = await _pos_order(client, world["staff_a"], db, cafe, ["Classic Cold Coffee"])
    await client.patch("/v1/printing/settings", json={"auto_print": False}, headers=bearer(owner))
    await service.handle_order(db, cafe, order["id"])
    assert await db.print_jobs.count_documents({}) == 0

    await client.patch("/v1/printing/settings", json={"auto_print": True, "trigger": "accept"}, headers=bearer(owner))
    await db.orders.update_one({"_id": service._oid(order["id"])}, {"$set": {"order_status": "new"}})
    await service.handle_order(db, cafe, order["id"])
    assert await db.print_jobs.count_documents({}) == 0  # not accepted yet
    await client.patch("/v1/printing/settings", json={"trigger": "create"}, headers=bearer(owner))
    await service.handle_order(db, cafe, order["id"])
    assert await db.print_jobs.count_documents({}) == 1


@pytest.mark.asyncio
async def test_a_failed_print_is_retried_after_a_pause(client, world):
    db, owner, cafe = world["db"], world["owner_a"], world["cafe_a"]
    agent_id, agent = await _pair(client, owner)
    await _printer(client, owner, agent_id)
    order = await _pos_order(client, world["staff_a"], db, cafe, ["Classic Cold Coffee"])
    await service.handle_order(db, cafe, order["id"])
    job = (await client.get("/v1/print-agent/jobs", headers=agent)).json()[0]
    await client.post(f"/v1/print-agent/jobs/{job['id']}/ack", json={"ok": False, "error": "paper out"}, headers=agent)
    assert (await client.get("/v1/print-agent/jobs", headers=agent)).json() == []  # not straight away
    stored = await db.print_jobs.find_one({})
    assert stored["status"] == "queued" and stored["last_error"] == "paper out"
    await db.print_jobs.update_one({}, {"$set": {"not_before": utcnow() - timedelta(seconds=1)}})
    assert len((await client.get("/v1/print-agent/jobs", headers=agent)).json()) == 1
    printer = await db.printers.find_one({})
    assert printer["status"] == "retrying"  # not "error" yet: the server tries again by itself


@pytest.mark.asyncio
async def test_a_retry_wakes_the_device_when_it_is_due(client, world, monkeypatch):
    db, owner, cafe = world["db"], world["owner_a"], world["cafe_a"]
    monkeypatch.setattr(service, "RETRY_DELAYS_SECONDS", (0, 0))
    agent_id, agent = await _pair(client, owner)
    await _printer(client, owner, agent_id)
    order = await _pos_order(client, world["staff_a"], db, cafe, ["Classic Cold Coffee"])
    await service.handle_order(db, cafe, order["id"])
    job = (await client.get("/v1/print-agent/jobs", headers=agent)).json()[0]
    await client.post(f"/v1/print-agent/jobs/{job['id']}/ack", json={"ok": False, "error": "Bluetooth didn't connect"}, headers=agent)
    wakes = lambda: db.events.count_documents({"event_type": "print.job", "data.job_id": job["id"]})
    assert await wakes() == 1  # only the first one so far
    await asyncio.sleep(0.8)
    assert await wakes() == 2  # the device hears about the retry without waiting for its poll


@pytest.mark.asyncio
async def test_a_failed_try_shows_retrying_until_the_last_one_fails(client, world):
    db, owner, cafe = world["db"], world["owner_a"], world["cafe_a"]
    agent_id, agent = await _pair(client, owner)
    printer = await _printer(client, owner, agent_id)
    order = await _pos_order(client, world["staff_a"], db, cafe, ["Classic Cold Coffee"])
    await service.handle_order(db, cafe, order["id"])
    printer_status = lambda: db.printers.find_one({}, {"status": 1})

    for attempt in range(1, service.MAX_ATTEMPTS + 1):
        before = utcnow()
        jobs = (await client.get("/v1/print-agent/jobs", headers=agent)).json()
        assert len(jobs) == 1, attempt
        await client.post(f"/v1/print-agent/jobs/{jobs[0]['id']}/ack", json={"ok": False, "error": "didn't answer"}, headers=agent)
        stored = await db.print_jobs.find_one({})
        if attempt < service.MAX_ATTEMPTS:
            assert stored["status"] == "queued" and (await printer_status())["status"] == "retrying"
            wait = (as_utc(stored["not_before"]) - before).total_seconds()
            assert abs(wait - service.RETRY_DELAYS_SECONDS[attempt - 1]) < 2  # 3 s, then 15 s
            # The device reports the failed try too: still "retrying", not "error".
            await client.post("/v1/print-agent/heartbeat", json={
                "version": "1.0.2", "platform": "android",
                "statuses": [{"printer_id": printer["id"], "status": "error", "error": "didn't answer"}],
            }, headers=agent)
            assert (await printer_status())["status"] == "retrying"
            await db.print_jobs.update_one({}, {"$set": {"not_before": utcnow() - timedelta(seconds=1)}})
    assert stored["status"] == "failed" and (await printer_status())["status"] == "error"


@pytest.mark.asyncio
async def test_a_printed_job_shows_where_the_time_went(client, world):
    db, owner, cafe = world["db"], world["owner_a"], world["cafe_a"]
    agent_id, agent = await _pair(client, owner)
    await _printer(client, owner, agent_id)
    order = await _pos_order(client, world["staff_a"], db, cafe, ["Classic Cold Coffee"])
    await service.handle_order(db, cafe, order["id"])
    job = (await client.get("/v1/print-agent/jobs", headers=agent)).json()[0]
    await client.post(f"/v1/print-agent/jobs/{job['id']}/ack", json={"ok": False, "error": "x"}, headers=agent)
    first = (await db.print_jobs.find_one({}))["first_sent_at"]
    await db.print_jobs.update_one({}, {"$set": {"not_before": utcnow() - timedelta(seconds=1)}})
    job = (await client.get("/v1/print-agent/jobs", headers=agent)).json()[0]
    await client.post(f"/v1/print-agent/jobs/{job['id']}/ack", json={"ok": True}, headers=agent)

    shown = service.public_job(await db.print_jobs.find_one({}))
    assert shown["first_sent_at"] == first  # the second try doesn't move it
    assert shown["created_at"] <= shown["first_sent_at"] <= shown["sent_at"] <= shown["printed_at"]
    assert shown["attempts"] == 2


@pytest.mark.asyncio
async def test_reprint_is_refused_while_the_kot_is_still_printing(client, world):
    db, owner, staff, cafe = world["db"], world["owner_a"], world["staff_a"], world["cafe_a"]
    agent_id, agent = await _pair(client, owner)
    await _printer(client, owner, agent_id)
    order = await _pos_order(client, staff, db, cafe, ["Classic Cold Coffee"])
    await service.handle_order(db, cafe, order["id"])

    busy = await client.post(f"/v1/printing/orders/{order['id']}/reprint", headers=bearer(staff))
    assert busy.status_code == 409 and "KOT #1 is still printing" in busy.json()["detail"]
    job = (await client.get("/v1/print-agent/jobs", headers=agent)).json()[0]
    assert (await client.post(f"/v1/printing/orders/{order['id']}/reprint", headers=bearer(staff))).status_code == 409  # picked up, not confirmed

    await client.post(f"/v1/print-agent/jobs/{job['id']}/ack", json={"ok": True}, headers=agent)
    again = await client.post(f"/v1/printing/orders/{order['id']}/reprint", headers=bearer(staff))
    assert again.status_code == 200 and again.json()[0]["reprint"]
    assert await db.print_jobs.count_documents({"order_id": order["id"]}) == 2


def test_print_device_socket_only_gets_its_own_jobs():
    class Bus:
        def subscribe(self, _):
            pass

    hub = WebSocketHub(Bus())
    conn = WSClientConnection(websocket=None, cafe_id="c1", role="print_agent", user_id="agent-1")
    assert hub._should_deliver_event(conn, "print.job", {"agent_id": "agent-1"})
    assert not hub._should_deliver_event(conn, "print.job", {"agent_id": "agent-2"})
    assert not hub._should_deliver_event(conn, "order.created", {"order_id": "o1"})


def test_hindi_dishes_print_as_an_image_and_english_as_text():
    order = {"_id": "abc123", "order_no": "ORD-1", "table_number": "4"}
    english = kot.kot_doc(order, [{"name": "Butter Naan", "quantity": 2}], kind="kot", kot_no=3, station="Tandoor")
    hindi = kot.kot_doc(order, [{"name": "पनीर टिक्का", "quantity": 1}], kind="kot", kot_no=3, station="Tandoor")
    profile = kot.resolve_profile({"model": "generic_58"})
    text = kot.render(english, profile)
    assert b"2 x Butter Naan" in text and text.endswith(b"\x1dVB0")
    image = kot.render(hindi, profile)
    assert b"\x1dv0" in image and "पनीर".encode() not in image
    assert kot.render(english, kot.resolve_profile({"text_mode": "image", "cutter": False}))[-3:] != b"VB0"


@pytest.mark.asyncio
async def test_print_bills_on_the_bill_printer(client, world):
    db, owner, staff, cafe = world["db"], world["owner_a"], world["staff_a"], world["cafe_a"]
    await db.cafes.update_one({"_id": service._oid(cafe)}, {"$set": {
        "tax_config": {"gst_enabled": True, "gst_rate_percent": 5.0, "gstin": "23ABCDE1234F1Z5", "service_charge_percent": 0.0},
        "address": "12 MG Road", "city": "Indore", "phone": "98260 00000",
    }})
    agent_id, agent = await _pair(client, owner)
    kitchen = await _printer(client, owner, agent_id, "Kitchen")
    order = await _pos_order(client, staff, db, cafe, ["Classic Cold Coffee", "Masala French Fries"])

    # A single printer is used for bills without choosing it.
    res = await client.post(f"/v1/printing/orders/{order['id']}/bill", headers=bearer(staff))
    assert res.status_code == 200, res.text
    assert res.json()["printer_id"] == kitchen["id"]

    # With two printers, the owner picks the bill printer.
    counter = await _printer(client, owner, agent_id, "Counter")
    assert (await client.post(f"/v1/printing/orders/{order['id']}/bill", headers=bearer(staff))).status_code == 400
    bad = await client.patch("/v1/printing/settings", json={"bill_printer_id": "nope"}, headers=bearer(owner))
    assert bad.status_code == 400
    ok = await client.patch("/v1/printing/settings", json={"bill_printer_id": counter["id"]}, headers=bearer(owner))
    assert ok.json()["settings"]["bill_printer_id"] == counter["id"]
    assert (await client.patch("/v1/printing/settings", json={"bill_printer_id": counter["id"]}, headers=bearer(staff))).status_code == 403

    res = await client.post(f"/v1/printing/orders/{order['id']}/bill", headers=bearer(staff))
    assert res.json()["printer_id"] == counter["id"] and res.json()["kind"] == "bill"
    jobs = (await client.get("/v1/print-agent/jobs", headers=agent)).json()
    bills = [base64.b64decode(j["payload_b64"]) for j in jobs if j["kind"] == "bill"]
    assert len(bills) == 2  # pressing Print bill twice prints twice
    text = bills[-1]
    stored = await db.bills.find_one({"order_id": order["id"]})
    assert stored["bill_number"].encode() in text and b"GSTIN: 23ABCDE1234F1Z5" in text and b"TAX INVOICE" in text
    assert b"CGST 2.5%" in text and b"SGST 2.5%" in text and b"Indore" in text
    assert f"Rs {stored['total_paise'] / 100:,.2f}".encode() in text
    assert b"PAID - Cash" in text
    assert b"\x1bB" not in text  # bills don't beep like KOTs

    # Removing the bill printer clears the choice.
    await client.delete(f"/v1/printing/printers/{counter['id']}", headers=bearer(owner))
    overview = (await client.get("/v1/printing/overview", headers=bearer(owner))).json()
    assert overview["settings"]["bill_printer_id"] is None


@pytest.mark.asyncio
async def test_print_a_whole_table_bill(client, world):
    db, owner, staff, cafe = world["db"], world["owner_a"], world["staff_a"], world["cafe_a"]
    agent_id, agent = await _pair(client, owner)
    await _printer(client, owner, agent_id, "Counter")
    coffee = str((await _item(db, cafe, "Classic Cold Coffee"))["_id"])
    fries = str((await _item(db, cafe, "Masala French Fries"))["_id"])
    for item, pay in ((coffee, "cash"), (fries, None)):
        body = {"order_type": "dine_in", "table_number": "2", "items": [{"id": item}]}
        if pay:
            body["payment_method"] = pay
        res = await client.post("/v1/pos/orders", json=body, headers=bearer(staff))
        assert res.status_code == 200, res.text

    res = await client.post("/v1/printing/tables/2/bill", headers=bearer(staff))
    assert res.status_code == 200, res.text
    job = (await client.get("/v1/print-agent/jobs", headers=agent)).json()[0]
    text = base64.b64decode(job["payload_b64"])
    assert b"Table bill" in text and b"Classic Cold Coffee" in text and b"Masala French Fries" in text
    assert b"Balance due" in text and b"Paid" in text
    assert (await client.post("/v1/printing/tables/3/bill", headers=bearer(staff))).status_code == 400  # nothing open
    png = await client.get(f"/v1/printing/jobs/{job['id']}/preview.png", headers=bearer(staff))
    assert png.status_code == 200 and png.content[:4] == b"\x89PNG"


@pytest.mark.asyncio
async def test_bill_gst_follows_the_restaurant_rate_and_matches_the_order(client, world):
    """Bills used to say CGST/SGST 2.5% whatever the rate, and re-priced tax themselves."""
    db, owner, staff, cafe = world["db"], world["owner_a"], world["staff_a"], world["cafe_a"]
    await db.cafes.update_one({"_id": service._oid(cafe)}, {"$set": {
        "tax_config": {"gst_enabled": True, "gst_rate_percent": 18.0, "gstin": "23ABCDE1234F1Z5", "service_charge_percent": 5.0},
    }})
    agent_id, agent = await _pair(client, owner)
    await _printer(client, owner, agent_id, "Counter")
    order = await _pos_order(client, staff, db, cafe, ["Classic Cold Coffee", "Masala French Fries"])
    stored_order = await db.orders.find_one({"_id": service._oid(order["id"])})

    assert (await client.post(f"/v1/printing/orders/{order['id']}/bill", headers=bearer(staff))).status_code == 200
    bill = await db.bills.find_one({"order_id": order["id"]})
    tax = bill["tax_breakdown"]
    assert tax["gst_rate_percent"] == 18.0 and tax["cgst_percent"] == 9.0 and tax["sgst_percent"] == 9.0
    assert tax["service_charge_percent"] == 5.0
    assert tax["cgst_paise"] + tax["sgst_paise"] == stored_order["tax_paise"]
    assert tax["service_charge_paise"] == stored_order["service_charge_paise"]
    assert bill["total_paise"] == stored_order["total_paise"]  # the bill never disagrees with what was charged

    text = base64.b64decode((await client.get("/v1/print-agent/jobs", headers=agent)).json()[-1]["payload_b64"])
    assert b"CGST 9%" in text and b"SGST 9%" in text and b"Service charge 5%" in text and b"2.5%" not in text

    # A restaurant without GST gets no GST lines and no tax invoice heading.
    await db.cafes.update_one({"_id": service._oid(cafe)}, {"$set": {"tax_config": {"gst_enabled": False, "service_charge_percent": 0.0}}})
    plain = await _pos_order(client, staff, db, cafe, ["Classic Cold Coffee"])
    await client.post(f"/v1/printing/orders/{plain['id']}/bill", headers=bearer(staff))
    plain_bill = await db.bills.find_one({"order_id": plain["id"]})
    assert plain_bill["tax_breakdown"]["cgst_percent"] == 0 and plain_bill["tax_breakdown"]["cgst_paise"] == 0
    text = base64.b64decode((await client.get("/v1/print-agent/jobs", headers=agent)).json()[-1]["payload_b64"])
    assert b"CGST" not in text and b"TAX INVOICE" not in text


@pytest.mark.asyncio
async def test_guest_note_is_boxed_above_the_dishes_and_first_manual_kot_is_not_a_reprint(client, world):
    db, owner, staff, cafe = world["db"], world["owner_a"], world["staff_a"], world["cafe_a"]
    agent_id, agent = await _pair(client, owner)
    await _printer(client, owner, agent_id)
    await client.patch("/v1/printing/settings", json={"auto_print": False}, headers=bearer(owner))
    order = await _pos_order(client, staff, db, cafe, ["Classic Cold Coffee"])
    await db.orders.update_one({"_id": service._oid(order["id"])}, {"$set": {"special_instructions": "No sugar, guest is diabetic"}})

    first = await client.post(f"/v1/printing/orders/{order['id']}/reprint", headers=bearer(staff))
    assert first.status_code == 200 and not first.json()[0]["reprint"]
    job = (await client.get("/v1/print-agent/jobs", headers=agent)).json()[0]
    text = base64.b64decode(job["payload_b64"])
    assert b"REPRINT" not in text
    assert text.index(b"NOTE FROM GUEST") < text.index(b"No sugar") < text.index(b"Classic Cold Coffee")
    await client.post(f"/v1/print-agent/jobs/{job['id']}/ack", json={"ok": True}, headers=agent)

    again = await client.post(f"/v1/printing/orders/{order['id']}/reprint", headers=bearer(staff))
    assert again.json()[0]["reprint"] and again.json()[0]["kot_no"] == first.json()[0]["kot_no"]


@pytest.mark.asyncio
async def test_printers_page_offers_the_published_android_app(client, world, fake_r2, tmp_path):
    owner = world["owner_a"]
    overview = (await client.get("/v1/printing/overview", headers=bearer(owner))).json()
    assert overview["apps"]["android"] is None  # nothing published yet

    apk = tmp_path / "app-release.apk"
    apk.write_bytes(b"PK fake apk")
    published = apps.publish_android_app(apk, "1.0.2", 3)
    body, meta = fake_r2.objects[(apps.settings.R2_PUBLIC_BUCKET, "apps/print-android/hellotable-print-1.0.2.apk")]
    assert body == apk.read_bytes() and meta["ContentType"] == apps.APK_TYPE

    offered = (await client.get("/v1/printing/overview", headers=bearer(owner))).json()["apps"]["android"]
    assert offered["version"] == "1.0.2" and offered["url"] == published["url"]
    assert offered["url"].endswith("/apps/print-android/hellotable-print-1.0.2.apk")

    with pytest.raises(RuntimeError):
        bad = tmp_path / "notes.txt"
        bad.write_text("hello")
        apps.publish_android_app(bad, "1.0.3", 4)


@pytest.mark.asyncio
async def test_a_bluetooth_printer_shared_with_another_pos_tells_the_device(client, world):
    """Shared with e.g. Petpooja: the device must let go of the Bluetooth link after each ticket (app 1.0.4+)."""
    owner = world["owner_a"]
    agent_id, agent = await _pair(client, owner, name="Kitchen tablet")
    body = {
        "name": "Kitchen BT", "delivery": "agent", "agent_id": agent_id,
        "transport": {"type": "bluetooth", "address": "66:22:33:44:55:66"}, "profile": {"model": "generic_58"},
    }
    res = await client.post("/v1/printing/printers", json=body, headers=bearer(owner))
    assert res.status_code == 200, res.text
    printer = res.json()
    assert printer["shared"] is False  # off unless the owner says so

    res = await client.put(f"/v1/printing/printers/{printer['id']}", json={**body, "shared": True}, headers=bearer(owner))
    assert res.status_code == 200, res.text
    assert res.json()["shared"] is True

    hb = await client.post("/v1/print-agent/heartbeat", json={"version": "1.0.4"}, headers=agent)
    assert hb.json()["printers"][0]["shared"] is True

    await client.post(f"/v1/printing/printers/{printer['id']}/test", headers=bearer(owner))
    jobs = (await client.get("/v1/print-agent/jobs", headers=agent)).json()
    assert jobs and jobs[0]["printer"]["shared"] is True
