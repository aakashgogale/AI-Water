"""
M15 screens: pairing (code, claimed once, token collected once, expiry), revoking, the token board, kiosk orders
(token, source, retry-safe, closed restaurant, wrong screen), table buttons, and the rules (plan, flag, owner, tenants).
"""
from datetime import timedelta

import pytest

from app.core import flags
from app.database import INDEX_SPECS, _ensure_index
from app.modules.platform.entitlements import invalidate_entitlements
from app.modules.screens import engine
from app.timeutil import utcnow
from tests.conftest import bearer
from tests.test_staff_permissions import add_staff


def test_token_board_columns_and_config():
    now = utcnow()
    hist = lambda m: [{"status": "order:ready", "timestamp": now - timedelta(minutes=m)}]  # noqa: E731
    orders = [
        {"token_no": 3, "order_type": "takeaway", "order_status": "preparing", "created_at": now - timedelta(minutes=5)},
        {"token_no": 1, "order_type": "takeaway", "order_status": "new", "created_at": now - timedelta(minutes=9)},
        {"token_no": 2, "order_type": "phone", "order_status": "ready", "status_history": hist(2)},
        {"token_no": 4, "order_type": "takeaway", "order_status": "ready", "status_history": hist(1)},
        {"token_no": 5, "order_type": "takeaway", "order_status": "ready", "status_history": hist(45)},  # long gone
        {"token_no": None, "order_type": "dine_in", "order_status": "preparing"},
    ]
    board = engine.token_board(orders, engine.config_of("token_board", {}), now)
    assert board["preparing"] == [1, 3] and board["ready"] == [4, 2]
    parcels = engine.token_board(orders, engine.config_of("token_board", {"order_types": ["takeaway"]}), now)
    assert parcels["ready"] == [4]
    for kind, bad in (("kiosk", {"pay_counter": False, "pay_upi": False}), ("menu_board", {"rotate_seconds": 1}),
                      ("token_board", {"order_types": []}), ("button_hub", {"adapter": "acme"}), ("kiosk", {"nope": 1})):
        with pytest.raises(engine.ScreenError):
            engine.clean_config(kind, bad)


@pytest.fixture(autouse=True)
def fresh():
    flags.invalidate()
    invalidate_entitlements()
    yield
    flags.invalidate()
    invalidate_entitlements()


async def _setup(world):
    db = world["db"]
    for spec in INDEX_SPECS:
        if spec[0] in ("screen_pairings", "screens"):
            await _ensure_index(db, spec)
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.screens": True}})
    invalidate_entitlements()


async def _pair(client, world, kind, config=None, owner="owner_a"):
    code = (await client.post("/v1/public/screens/pairing")).json()
    waiting = await client.get(f"/v1/public/screens/pairing/{code['poll_token']}")
    assert waiting.json() == {"paired": False}
    res = await client.post("/v1/screens", json={"code": code["code"], "kind": kind, "name": f"My {kind}", "config": config or {}},
                            headers=bearer(world[owner]))
    assert res.status_code == 200, res.text
    got = (await client.get(f"/v1/public/screens/pairing/{code['poll_token']}")).json()
    assert got["paired"] and got["device_token"]
    return res.json(), {"X-Screen-Token": got["device_token"]}, code


async def _parcel(client, world):
    item = await world["db"].menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})
    res = await client.post("/v1/pos/orders", json={"order_type": "takeaway", "items": [{"id": str(item["_id"]), "quantity": 1}]},
                            headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    return res.json()


@pytest.mark.asyncio
async def test_pairing_is_one_shot_and_removal_revokes(client, world):
    await _setup(world)
    screen, device, code = await _pair(client, world, "token_board")
    # The code can't be claimed again, and the token can't be collected twice.
    again = await client.post("/v1/screens", json={"code": code["code"], "kind": "kiosk"}, headers=bearer(world["owner_a"]))
    assert again.status_code == 404
    assert (await client.get(f"/v1/public/screens/pairing/{code['poll_token']}")).status_code == 404
    who = await client.get("/v1/device/screen", headers=device)
    assert who.status_code == 200 and who.json()["kind"] == "token_board" and who.json()["restaurant"]["slug"] == "cafe-alpha"
    assert (await client.get("/v1/device/screen", headers={"X-Screen-Token": "forged"})).status_code == 401
    listed = (await client.get("/v1/screens", headers=bearer(world["owner_a"]))).json()["items"]
    assert [s["id"] for s in listed] == [screen["id"]] and listed[0]["online"]
    assert (await client.delete(f"/v1/screens/{screen['id']}", headers=bearer(world["owner_a"]))).status_code == 200
    assert (await client.get("/v1/device/screen", headers=device)).status_code == 401
    # An expired code can't be claimed.
    stale = (await client.post("/v1/public/screens/pairing")).json()
    await world["db"].screen_pairings.update_one({"code": stale["code"]}, {"$set": {"expires_at": utcnow() - timedelta(seconds=1)}})
    late = await client.post("/v1/screens", json={"code": stale["code"], "kind": "kiosk"}, headers=bearer(world["owner_a"]))
    assert late.status_code == 404


@pytest.mark.asyncio
async def test_token_board_follows_the_kitchen(client, world):
    await _setup(world)
    _, device, _ = await _pair(client, world, "token_board")
    order = await _parcel(client, world)
    board = (await client.get("/v1/device/tokens", headers=device)).json()
    assert order["token_no"] in board["preparing"] and board["ready"] == []
    await world["db"].orders.update_one({"_id": __import__("bson").ObjectId(order["id"])}, {"$set": {"order_status": "ready"},
                                        "$push": {"status_history": {"status": "order:ready", "timestamp": utcnow()}}})
    board = (await client.get("/v1/device/tokens", headers=device)).json()
    assert board["ready"] == [order["token_no"]] and order["token_no"] not in board["preparing"]
    assert (await client.post("/v1/device/kiosk/quote", json={"items": [{"id": "x"}]}, headers=device)).status_code == 403  # not a kiosk


@pytest.mark.asyncio
async def test_kiosk_orders_get_a_token_and_are_retry_safe(client, world):
    await _setup(world)
    db = world["db"]
    await db.cafes.update_one({"slug": "cafe-alpha"}, {"$set": {"upi_id": "alpha@okicici"}})
    _, kiosk, _ = await _pair(client, world, "kiosk", {"idle_seconds": 60})
    item = await db.menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})
    line = [{"id": str(item["_id"]), "quantity": 2}]
    quote = (await client.post("/v1/device/kiosk/quote", json={"items": line}, headers=kiosk)).json()
    assert quote["subtotal_paise"] == 24000
    body = {"items": line, "idempotency_key": "kiosk-key-0001", "customer_name": "Meera", "pay": "upi"}
    first = await client.post("/v1/device/kiosk/orders", json=body, headers=kiosk)
    assert first.status_code == 200, first.text
    out = first.json()
    assert out["token_no"] and out["upi"]["upi_id"] == "alpha@okicici" and out["upi"]["amount"] == f"{out['total_paise'] / 100:.2f}"
    again = (await client.post("/v1/device/kiosk/orders", json=body, headers=kiosk)).json()
    assert again["order_id"] == out["order_id"]
    doc = await db.orders.find_one({"cafe_id": world["cafe_a"], "source": "kiosk"})
    assert doc["order_type"] == "takeaway" and doc["payment_status"] == "unpaid" and doc["order_status"] == "preparing"
    assert await db.orders.count_documents({"source": "kiosk"}) == 1
    # Not offered ways to pay, and a closed restaurant, are refused.
    _, counter_only, _ = await _pair(client, world, "kiosk", {"pay_upi": False})
    refused = await client.post("/v1/device/kiosk/orders", json={**body, "idempotency_key": "kiosk-key-0002"}, headers=counter_only)
    assert refused.status_code == 400
    await db.cafes.update_one({"slug": "cafe-alpha"}, {"$set": {"is_accepting_orders": False}})
    closed = await client.post("/v1/device/kiosk/orders", json={**body, "idempotency_key": "kiosk-key-0003"}, headers=kiosk)
    assert closed.status_code == 409


@pytest.mark.asyncio
async def test_table_buttons_raise_requests_once(client, world):
    await _setup(world)
    db = world["db"]
    screen, hub, _ = await _pair(client, world, "button_hub")
    unknown = (await client.post("/v1/device/buttons/mock/events", json={"events": [{"button": "B7", "action": "call"}]}, headers=hub)).json()
    assert unknown["results"][0]["result"] == "unknown"
    listed = (await client.get("/v1/screens", headers=bearer(world["owner_a"]))).json()["items"][0]
    assert listed["unknown_buttons"][0]["button"] == "B7"
    res = await client.patch(f"/v1/screens/{screen['id']}", json={"config": {"buttons": {"B7": {"table": "4"}}}}, headers=bearer(world["owner_a"]))
    assert res.status_code == 200 and res.json()["unknown_buttons"] == []
    press = {"events": [{"button": "B7", "action": "bill"}, {"button": "B7", "action": "bill"}, {"button": "B7", "action": "water"}]}
    out = (await client.post("/v1/device/buttons/mock/events", json=press, headers=hub)).json()["results"]
    assert [r["result"] for r in out] == ["called", "duplicate", "called"] and out[0]["table"] == "4"
    calls = await db.staff_calls.find({"cafe_id": world["cafe_a"], "table_number": "4"}).to_list(10)
    assert sorted(c["reason"] for c in calls) == ["bill", "water"]
    assert (await client.post("/v1/device/buttons/acme/events", json=press, headers=hub)).status_code == 400


@pytest.mark.asyncio
async def test_plan_flag_owner_and_tenants(client, world):
    await _setup(world)
    db = world["db"]
    screen, device, _ = await _pair(client, world, "menu_board")
    staff = await add_staff(client, world, "tv@alpha.com", ["orders", "tables"])
    assert (await client.get("/v1/screens", headers=bearer(staff))).status_code == 403
    # Another restaurant can't see, change or remove it.
    assert (await client.get("/v1/screens", headers=bearer(world["owner_b"]))).json()["items"] == []
    assert (await client.patch(f"/v1/screens/{screen['id']}", json={"name": "x"}, headers=bearer(world["owner_b"]))).status_code == 404
    assert (await client.delete(f"/v1/screens/{screen['id']}", headers=bearer(world["owner_b"]))).status_code == 404
    # A downgrade stops the screen at once.
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.screens": False}})
    invalidate_entitlements()
    assert (await client.get("/v1/device/screen", headers=device)).status_code == 402
    assert (await client.get("/v1/screens", headers=bearer(world["owner_a"]))).status_code == 402
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements.screens": True}})
    invalidate_entitlements()
    assert (await client.get("/v1/device/screen", headers=device)).status_code == 200
    # The platform flag switched off for this restaurant stops it too.
    await flags.set_flag(db, "screens.foh", cafes_off=[world["cafe_a"]])
    flags.invalidate()
    assert (await client.get("/v1/device/screen", headers=device)).status_code == 402
    assert (await client.get("/v1/screens", headers=bearer(world["owner_a"]))).status_code == 404
    await flags.set_flag(db, "screens.foh", cafes_off=[])
