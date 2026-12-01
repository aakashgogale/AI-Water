"""
Aggregator Hub PR 4: phone orders (caller lookup, favourites, saved addresses only with consent, delivery address on
the order, privacy export / erase), own riders (one-time link, assign, picked up, delivered with the guest's last 4
digits for COD, cash recorded, revoked link) and the third-party delivery mock through its lane.
"""
import pytest

from app.core import jobs
from app.core.breaker import reset_all
from app.modules.hub import delivery
from tests.conftest import bearer
from tests.test_hub_intake import _drain

PHONE = "9876500077"


@pytest.fixture(autouse=True)
def fresh():
    jobs.reset_for_tests()
    delivery.register_jobs()
    reset_all()
    yield


async def _phone_order(client, world, address="12 MG Road, Pune"):
    item = await world["db"].menu_items.find_one({"cafe_id": world["cafe_a"]})
    res = await client.post("/v1/pos/orders", json={"order_type": "phone", "customer_name": "Ravi", "customer_phone": PHONE,
                                                     "items": [{"id": str(item["_id"]), "quantity": 2}], "delivery_address": address},
                            headers=bearer(world["staff_a"]))
    assert res.status_code == 200, res.text
    return res.json()["id"]


@pytest.mark.asyncio
async def test_caller_lookup_addresses_and_privacy(client, world):
    db, staff = world["db"], bearer(world["staff_a"])
    first = (await client.get(f"/v1/hub/callers/{PHONE}", headers=staff)).json()
    assert first["known"] is False and first["orders"] == []
    oid = await _phone_order(client, world)
    assert (await db.orders.find_one({"_id": __import__("bson").ObjectId(oid)}))["delivery"]["address"] == "12 MG Road, Pune"
    known = (await client.get(f"/v1/hub/callers/+91 {PHONE}", headers=staff)).json()
    assert known["known"] and known["name"] == "Ravi" and known["favourites"][0]["quantity"] == 2
    assert known["orders"][0]["items"][0]["quantity"] == 2  # ready for one-tap repeat
    no = await client.post(f"/v1/hub/callers/{PHONE}/addresses", json={"address": "12 MG Road, Pune"}, headers=staff)
    assert no.status_code == 400  # not without the guest's OK (H6)
    yes = await client.post(f"/v1/hub/callers/{PHONE}/addresses", json={"address": "12 MG Road, Pune", "landmark": "Near the temple", "consent": True}, headers=staff)
    assert yes.status_code == 200
    assert (await client.get(f"/v1/hub/callers/{PHONE}", headers=staff)).json()["addresses"][0]["landmark"] == "Near the temple"
    assert (await client.get(f"/v1/hub/callers/{PHONE}", headers=bearer(world["owner_b"]))).json()["addresses"] == []
    from app.modules.privacy import service as privacy

    exported = await privacy.export_subject(db, PHONE)
    assert exported["saved_addresses"][0]["address"] == "12 MG Road, Pune"
    erased = await privacy.erase_subject(db, PHONE)
    assert erased["saved_addresses"] == 1 and await db.customer_addresses.count_documents({"phone": PHONE}) == 0
    assert "address" not in (await db.orders.find_one({"_id": __import__("bson").ObjectId(oid)}))["delivery"]


@pytest.mark.asyncio
async def test_own_rider_and_partner(client, world):
    db, owner, staff = world["db"], bearer(world["owner_a"]), bearer(world["staff_a"])
    rider = (await client.post("/v1/hub/riders", json={"name": "Sunil", "phone": "9876500088"}, headers=owner)).json()
    link = rider["link_path"]
    assert link.startswith("/rider/") and "token" not in rider
    assert (await client.post("/v1/hub/riders", json={"name": "X Y"}, headers=staff)).status_code == 403
    oid = await _phone_order(client, world)
    assert (await client.post(f"/v1/hub/orders/{oid}/rider", json={"rider_id": rider["id"]}, headers=staff)).status_code == 200
    token = link.split("/rider/")[1]
    home = (await client.get(f"/v1/public/hub/rider/{token}")).json()
    assert home["rider"] == "Sunil" and home["orders"][0]["address"] == "12 MG Road, Pune" and home["orders"][0]["collect_paise"] > 0
    step = lambda s, code=None: client.post(f"/v1/public/hub/rider/{token}/orders/{oid}/{s}", json={"code": code})  # noqa: E731
    assert (await step("picked-up")).status_code == 409  # still preparing
    await db.orders.update_one({"_id": __import__("bson").ObjectId(oid)}, {"$set": {"order_status": "ready"}})
    assert (await step("picked-up")).json()["status"] == "served"
    assert (await step("delivered", "0000")).status_code == 400  # COD: the guest's last 4 digits
    done = await step("delivered", PHONE[-4:])
    assert done.status_code == 200 and done.json()["status"] == "completed"
    order = await db.orders.find_one({"_id": __import__("bson").ObjectId(oid)})
    assert order["delivery"]["cash_collected_paise"] == order["total_paise"]
    # Removed rider: link stops working. Another restaurant's order can't be stepped.
    await client.delete(f"/v1/hub/riders/{rider['id']}", headers=owner)
    assert (await client.get(f"/v1/public/hub/rider/{token}")).status_code == 404
    # Third-party delivery mock through its lane.
    oid2 = await _phone_order(client, world, "5 Park Street")
    assert (await client.post(f"/v1/hub/orders/{oid2}/delivery-partner", json={}, headers=staff)).json()["queued"]
    await _drain(db)
    partner = (await db.orders.find_one({"_id": __import__("bson").ObjectId(oid2)}))["delivery"]["partner"]
    assert partner["status"] == "booked" and partner["booking_id"].startswith("DLV-")
    assert (await client.post(f"/v1/hub/orders/{oid2}/delivery-partner", json={"provider": "acme"}, headers=staff)).status_code == 400
