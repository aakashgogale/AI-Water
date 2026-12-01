"""
Add-on PR 5: the restaurant's own website. The public site shows only listed fields (never the Wi-Fi password);
direct ordering opens a pickup session whose orders are parcels with a token, source "website", listed in the
online-orders inbox. Plan-gated (website_ordering); flag website.ordering switches it off.
"""
import pytest

from tests.conftest import bearer


async def _plan(db, on=True):
    plan = await db.plans.find_one({"key": "free"})
    await db.plans.update_one({"key": "free"}, {"$set": {"entitlements": {**plan["entitlements"], "website_ordering": on, "aggregator_hub": True}}})


@pytest.mark.asyncio
async def test_site_shows_public_fields_and_reviews(client, world):
    db = world["db"]
    await _plan(db)
    await db.cafes.update_one({"slug": "cafe-alpha"}, {"$set": {
        "address": "12 MG Road", "city": "Pune", "phone": "9800000000",
        "storefront": {"theme_color": "emerald", "wifi": {"name": "Alpha", "password": "secret123"}, "welcome_message": "Hi"}}})
    from app.timeutil import utcnow
    await db.feedback.insert_many([
        {"cafe_id": world["cafe_a"], "rating": 5, "comment": "Great coffee", "customer_name": "Ravi Kumar", "phone": "9811111111", "created_at": utcnow()},
        {"cafe_id": world["cafe_a"], "rating": 2, "comment": "Slow", "customer_name": "Asha", "created_at": utcnow()},
        {"cafe_id": world["cafe_b"], "rating": 5, "comment": "Other cafe", "created_at": utcnow()},
    ])
    res = await client.get("/v1/public/site/cafe-alpha")
    assert res.status_code == 200, res.text
    site = res.json()
    assert site["name"] == "Cafe Alpha" and site["theme_color"] == "emerald" and site["order_online"] is True
    assert "Pune" in site["address"] and site["map_url"].startswith("https://www.google.com/maps")
    assert site["rating"] == {"average": 3.5, "count": 2}
    assert site["reviews"] == [{"rating": 5, "comment": "Great coffee", "name": "Ravi", "at": site["reviews"][0]["at"]}]
    text = res.text
    assert "secret123" not in text and "9811111111" not in text and "Other cafe" not in text
    assert (await client.get("/v1/public/site/cafe-pending")).status_code == 404


@pytest.mark.asyncio
async def test_website_order_is_a_parcel_in_the_inbox(client, world):
    db = world["db"]
    await _plan(db)
    sess = await client.post("/v1/public/site/cafe-alpha/order-session")
    assert sess.status_code == 200, sess.text
    headers = {"X-Customer-Session": sess.json()["session_token"]}
    item = await db.menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})
    assert (await client.post("/v1/cart/items", json={"item_id": str(item["_id"]), "quantity": 1}, headers=headers)).status_code == 200
    order = await client.post("/v1/public/orders", json={"cafe_slug": "cafe-alpha", "payment_method": "counter", "guest_name": "Neha"}, headers=headers)
    assert order.status_code == 200, order.text
    doc = await db.orders.find_one({"cafe_id": world["cafe_a"], "source": "website"})
    assert doc["order_type"] == "takeaway" and doc["token_no"] and doc["table_id"] == ""
    inbox = (await client.get("/v1/hub/inbox?channel=website", headers=bearer(world["owner_a"]))).json()
    assert [o["id"] for o in inbox["stages"]["new"] + inbox["stages"]["preparing"]] == [str(doc["_id"])]


@pytest.mark.asyncio
async def test_website_ordering_is_plan_gated(client, world):
    db = world["db"]
    await _plan(db, False)
    assert (await client.get("/v1/public/site/cafe-alpha")).json()["order_online"] is False
    assert (await client.post("/v1/public/site/cafe-alpha/order-session")).status_code == 404
    # The site itself still shows (menu, hours, reviews): only ordering is gated.
    assert (await client.get("/v1/public/site/cafe-alpha")).status_code == 200


@pytest.mark.asyncio
async def test_website_delivery_radius_fee_and_bill(client, world):
    db = world["db"]
    await _plan(db)
    owner = bearer(world["owner_a"])
    # Staff can't change website settings; the owner sets a ₹30 fee within 3 km of the restaurant.
    assert (await client.put("/v1/website/settings", json={"delivery": {"enabled": True}}, headers=bearer(world["staff_a"]))).status_code == 403
    assert (await client.put("/v1/website/settings", json={"delivery": {"enabled": True}}, headers=owner)).status_code == 400  # no location
    cfg = {"delivery": {"enabled": True, "fee_paise": 3000, "radius_km": 3, "min_order_paise": 15000, "lat": 18.5204, "lng": 73.8567}}
    assert (await client.put("/v1/website/settings", json=cfg, headers=owner)).status_code == 200
    site = (await client.get("/v1/public/site/cafe-alpha")).json()
    assert site["delivery"] == {"fee_paise": 3000, "radius_km": 3.0, "min_order_paise": 15000}
    # 10 km away: refused, pickup still offered.
    far = await client.post("/v1/public/site/cafe-alpha/order-session", json={"mode": "delivery", "address": "Far", "lat": 18.61, "lng": 73.8567})
    assert far.status_code == 400 and "within 3 km" in far.json()["detail"]
    near = await client.post("/v1/public/site/cafe-alpha/order-session",
                             json={"mode": "delivery", "address": "Flat 4, Lane 2", "landmark": "Temple", "lat": 18.53, "lng": 73.8567})
    assert near.status_code == 200, near.text
    assert near.json()["delivery"]["fee_paise"] == 3000
    headers = {"X-Customer-Session": near.json()["session_token"]}
    item = await db.menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})
    await client.post("/v1/cart/items", json={"item_id": str(item["_id"]), "quantity": 1}, headers=headers)
    body = {"cafe_slug": "cafe-alpha", "payment_method": "counter", "guest_name": "Neha"}
    small = await client.post("/v1/public/orders", json=body, headers=headers)
    assert small.status_code == 400 and "at least ₹150" in small.json()["detail"]  # ₹120 in the cart
    await client.post("/v1/cart/items", json={"item_id": str(item["_id"]), "quantity": 1}, headers=headers)
    placed = await client.post("/v1/public/orders", json=body, headers=headers)
    assert placed.status_code == 200, placed.text
    doc = await db.orders.find_one({"cafe_id": world["cafe_a"], "source": "website"})
    assert doc["delivery"]["address"] == "Flat 4, Lane 2" and doc["delivery_fee_paise"] == 3000
    assert doc["total_paise"] == doc["subtotal_paise"] - doc["discount_paise"] + doc["tax_paise"] + doc["service_charge_paise"] + 3000
    # The online-orders inbox shows it as the restaurant's own delivery, with the address (riders can be assigned).
    row = next(o for st in (await client.get("/v1/hub/inbox?channel=website", headers=owner)).json()["stages"].values() for o in st)
    assert row["address"] == "Flat 4, Lane 2" and row["delivery_by"] == "restaurant"
    # The bill and the printed receipt carry the fee.
    from app.modules.printing import kot
    bill = await client.get(f"/v1/bills/{doc['_id']}", headers=headers)
    assert bill.status_code == 200, bill.text
    assert bill.json()["delivery_fee_paise"] == 3000 and bill.json()["total_paise"] == doc["total_paise"]
    lines = kot.doc_lines(kot.bill_doc({"name": "A"}, place="Token 1", items=[], subtotal_paise=24000, total_paise=27000, delivery_fee_paise=3000))
    assert any("Delivery charge" in str(r[1]) for r in lines)
