from datetime import datetime, timedelta, timezone
import pytest
from tests.conftest import PASSWORD, bearer, order_doc


@pytest.mark.asyncio
async def test_orders_list_contract_filters_and_limits(client, world):
    db = world["db"]
    a = world["cafe_a"]
    docs = [
        order_doc(a, customer_name="Asha Rao", order_status="served", payment_status="paid"),
        order_doc(a, customer_name="Vikram", order_status="new", payment_status="submitted",
                  payments=[{"method": "manual_upi", "utr": "UTR111111", "amount_paise": 20000}]),
        order_doc(a, customer_name="Meera", order_status="cancelled", table_number="3"),
        order_doc(world["cafe_b"], customer_name="Other Cafe Guest"),
    ]
    await db.orders.insert_many(docs)
    h = bearer(world["owner_a"])

    res = await client.get("/v1/admin/orders", params={"limit": 200}, headers=h)  # UI asks for 200
    assert res.status_code == 200
    body = res.json()
    assert body["total"] == 3 and len(body["orders"]) == 3  # never the other cafe
    row = next(o for o in body["orders"] if o["customer_name"] == "Vikram")
    assert row["utr_number"] == "UTR111111" and row["payment_method"] == "manual_upi"
    assert row["items_summary"] == "2x Latte" and row["items"][0]["price"] == 100.0
    assert {"order_no", "subtotal_paise", "payments", "cafe_name"} <= set(row)

    by_status = await client.get("/v1/admin/orders", params={"order_status": "served,new"}, headers=h)
    assert by_status.json()["total"] == 2
    by_pay = await client.get("/v1/admin/orders", params={"payment_status": "verified,paid"}, headers=h)
    assert by_pay.json()["total"] == 1
    by_q = await client.get("/v1/admin/orders", params={"q": "vikr"}, headers=h)
    assert [o["customer_name"] for o in by_q.json()["orders"]] == ["Vikram"]
    by_table = await client.get("/v1/admin/orders", params={"table_number": "3"}, headers=h)
    assert by_table.json()["total"] == 1
    paged = await client.get("/v1/admin/orders", params={"limit": 1, "skip": 1}, headers=h)
    assert len(paged.json()["orders"]) == 1 and paged.json()["total"] == 3

    today = datetime.now(timezone.utc).astimezone().date().isoformat()
    assert (await client.get("/v1/admin/orders", params={"date_from": today, "date_to": today}, headers=h)).status_code == 200
    assert (await client.get("/v1/admin/orders", params={"date_from": "garbage"}, headers=h)).status_code == 400

    # platform admin sees every cafe, and can narrow to one
    everyone = await client.get("/v1/admin/orders", headers=bearer(world["admin"]))
    assert everyone.json()["total"] == 4
    narrowed = await client.get("/v1/admin/orders", params={"cafe_id": world["cafe_b"]}, headers=bearer(world["admin"]))
    assert narrowed.json()["total"] == 1


@pytest.mark.asyncio
async def test_reports_summary_matches_the_panel_contract(client, world):
    db = world["db"]
    a = world["cafe_a"]
    await db.orders.insert_many([
        order_doc(a, order_status="completed", payment_status="paid", payment_method="cash", discount_paise=1000),
        order_doc(a, order_status="served", payment_status="verified", table_number="2",
                  payments=[{"method": "manual_upi", "utr": "U1"}], total_paise=30000),
        order_doc(a, order_status="new", payment_status="unpaid", table_number="2", total_paise=10000),
        order_doc(a, order_status="cancelled", total_paise=99999),
    ])
    res = await client.get("/v1/admin/reports/summary", headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    r = res.json()
    assert r["orders"] == 3 and r["gross_sales_paise"] == 60000
    assert r["collected_paise"] == 50000 and r["outstanding_paise"] == 10000
    assert r["avg_order_value_paise"] == 20000 and r["discounts_paise"] == 1000
    assert r["payment_methods"] == {"cash": 20000, "manual_upi": 30000}
    assert r["status_counts"]["cancelled"] == 1 and r["truncated"] is False
    assert len(r["hourly"]) == 24 and sum(h["orders"] for h in r["hourly"]) == 3
    assert r["daily"][0]["orders"] == 3
    assert r["top_items"][0] == {"name": "Latte", "quantity": 6, "revenue_paise": 60000}
    assert {t["table_number"] for t in r["tables"]} == {"1", "2"}
    for key in ("avg_prep_minutes", "avg_order_to_ready_minutes"):
        assert key in r


@pytest.mark.asyncio
async def test_customers_directory_stats_and_limits(client, world):
    db = world["db"]
    a = world["cafe_a"]
    now = datetime.now(timezone.utc)
    await db.customers.insert_many([
        {"cafe_id": a, "phone": "9000000001", "name": "Regular Rita", "created_at": now},
        {"cafe_id": a, "phone": "9000000002", "name": "New Nina", "created_at": now - timedelta(days=1)},
    ])
    await db.orders.insert_many([
        order_doc(a, customer_phone="9000000001", order_status="completed", payment_status="paid", total_paise=700000),
        order_doc(a, customer_phone="9000000001", order_status="served", total_paise=1000),
    ])
    await db.consents.insert_one({"cafe_id": a, "phone": "9000000001", "marketing_consent": True, "timestamp": now})

    res = await client.get("/v1/admin/customers", params={"limit": 500}, headers=bearer(world["owner_a"]))  # UI asks 500
    assert res.status_code == 200
    rows = {r["name"]: r for r in res.json()}
    rita = rows["Regular Rita"]
    assert rita["orders"] == 2 and rita["total_spend_paise"] == 701000 and rita["tier"] == "VIP"
    assert rita["marketing_consent"] is True and rita["last_order_at"]
    assert rows["New Nina"]["orders"] == 0 and rows["New Nina"]["tier"] == "New"

    consenting = await client.get("/v1/admin/customers", params={"consent_only": True}, headers=bearer(world["owner_a"]))
    assert [r["name"] for r in consenting.json()] == ["Regular Rita"]
    searched = await client.get("/v1/admin/customers", params={"q": "nina"}, headers=bearer(world["owner_a"]))
    assert [r["name"] for r in searched.json()] == ["New Nina"]
    # platform admin sees all cafes, not an empty list
    assert len((await client.get("/v1/admin/customers", headers=bearer(world["admin"]))).json()) == 2
    assert (await client.get("/v1/admin/customers", headers=bearer(world["owner_b"]))).json() == []


@pytest.mark.asyncio
async def test_mark_paid_handles_repeats_methods_and_races(client, world):
    db = world["db"]
    a = world["cafe_a"]
    first, second = order_doc(a, order_status="awaiting_payment"), order_doc(a, order_status="new")
    await db.orders.insert_many([first, second])
    h = bearer(world["staff_a"])

    # two cash payments by the same user in the same cafe must both succeed
    r1 = await client.post(f"/v1/admin/orders/{first['_id']}/mark-paid", json={"method": "cash"}, headers=h)
    r2 = await client.post(f"/v1/admin/orders/{second['_id']}/mark-paid", json={"method": "cash"}, headers=h)
    assert r1.status_code == r2.status_code == 200
    assert r1.json()["payment_status"] == "paid" and r1.json()["order_status"] == "new"  # released to the kitchen
    assert r1.json()["payments"][0]["utr"] is None

    again = await client.post(f"/v1/admin/orders/{first['_id']}/mark-paid", json={"method": "cash"}, headers=h)
    assert again.status_code == 409
    assert (await client.post(f"/v1/admin/orders/{first['_id']}/mark-paid", json={"method": "cheque"}, headers=h)).status_code == 422

    cancelled = order_doc(a, order_status="cancelled")
    await db.orders.insert_one(cancelled)
    assert (await client.post(f"/v1/admin/orders/{cancelled['_id']}/mark-paid", json={"method": "cash"}, headers=h)).status_code == 409

    upi = order_doc(a)
    await db.orders.insert_one(upi)
    ok = await client.post(f"/v1/admin/orders/{upi['_id']}/mark-paid", json={"method": "manual_upi", "utr": "abc123456"}, headers=h)
    assert ok.status_code == 200 and ok.json()["payments"][0]["utr"] == "ABC123456"
    bad = order_doc(a)
    await db.orders.insert_one(bad)
    assert (await client.post(f"/v1/admin/orders/{bad['_id']}/mark-paid", json={"method": "manual_upi", "utr": "!!"}, headers=h)).status_code == 400


@pytest.mark.asyncio
async def test_platform_admin_can_drive_any_cafes_kitchen_flow(client, world):
    db = world["db"]
    o = order_doc(world["cafe_b"])
    await db.orders.insert_one(o)
    h = bearer(world["admin"])
    ok = await client.post(f"/v1/admin/orders/{o['_id']}/status", json={"status": "preparing"}, headers=h)
    assert ok.status_code == 200 and ok.json()["order_status"] == "preparing"
    assert ok.json()["status_history"][-1]["actor_type"] == "platform_admin"
    assert (await client.post(f"/v1/admin/orders/{o['_id']}/status", json={"status": "new"}, headers=h)).status_code == 400
    assert (await client.post(f"/v1/admin/orders/{o['_id']}/status", json={"status": "teleported"}, headers=h)).status_code == 400


@pytest.mark.asyncio
async def test_deal_partial_update_delete_and_duplicates(client, world):
    h = bearer(world["owner_a"])
    await world["db"].deals.create_index([("cafe_id", 1), ("code", 1)], unique=True)  # as init_db_indexes does
    deals = (await client.get("/v1/admin/menu", headers=h)).json()["deals"]
    welcome = next(d for d in deals if d["code"] == "WELCOME50")

    toggled = await client.patch(f"/v1/admin/menu/deals/{welcome['id']}", json={"is_active": False}, headers=h)
    assert toggled.status_code == 200 and toggled.json()["is_active"] is False
    assert toggled.json()["title"] == welcome["title"]  # untouched fields survive a partial update

    created = await client.post("/v1/menu/deals", json={"title": "Combo", "code": "combo10", "discount_type": "percentage", "discount_value": 10}, headers=h)
    assert created.status_code == 200 and created.json()["code"] == "COMBO10"
    dup = await client.patch(f"/v1/admin/menu/deals/{created.json()['id']}", json={"code": "WELCOME50"}, headers=h)
    assert dup.status_code == 400 and "already exists" in dup.json()["detail"]
    assert (await client.post("/v1/menu/deals", json={"title": "Bad", "code": "x", "discount_type": "percentage", "discount_value": 150}, headers=h)).status_code == 422

    assert (await client.delete(f"/v1/admin/menu/deals/{created.json()['id']}", headers=h)).status_code == 200
    assert (await client.delete(f"/v1/admin/menu/deals/{created.json()['id']}", headers=h)).status_code == 404
    # another cafe's owner cannot touch it
    assert (await client.patch(f"/v1/admin/menu/deals/{welcome['id']}", json={"is_active": True}, headers=bearer(world["owner_b"]))).status_code == 404


@pytest.mark.asyncio
async def test_menu_is_normalised_and_category_rename_cascades(client, world):
    db = world["db"]
    # an item stored by an older version: no tags, allergens or add-ons
    await db.menu_items.insert_one({
        "cafe_id": world["cafe_a"], "name": "Legacy Dish", "category": "Beverages & Brews", "price_paise": 5000,
        "dietary": "veg", "status": "published", "created_at": datetime.now(timezone.utc),
    })
    h = bearer(world["owner_a"])
    menu = (await client.get("/v1/admin/menu", headers=h)).json()
    legacy = next(i for i in menu["items"] if i["name"] == "Legacy Dish")
    assert legacy["dietary_tags"] == ["veg"] and legacy["allergens"]["is_verified"] is False and legacy["add_ons"] == []

    cat = next(c for c in menu["categories"] if c["name"] == "Beverages & Brews")
    renamed = await client.patch(f"/v1/admin/menu/categories/{cat['id']}", json={"name": "Hot & Cold Drinks"}, headers=h)
    assert renamed.status_code == 200
    items = (await client.get("/v1/admin/menu", headers=h)).json()["items"]
    assert {i["category"] for i in items if i["name"] in ("Classic Cold Coffee", "Legacy Dish")} == {"Hot & Cold Drinks"}


@pytest.mark.asyncio
async def test_staff_management_and_password_reset(client, world):
    h = bearer(world["owner_a"])
    listing = await client.get("/v1/admin/staff", headers=h)
    assert {s["email"] for s in listing.json()} == {"owner@alpha.com", "staff@alpha.com"}

    staff_id = world["staff_a"]["id"]
    renamed = await client.patch(f"/v1/admin/staff/{staff_id}", json={"name": "Sam Waiter"}, headers=h)
    assert renamed.status_code == 200 and renamed.json()["name"] == "Sam Waiter"

    reset = await client.post(f"/v1/admin/staff/{staff_id}/reset-password", json={"password": "brand-new-pass"}, headers=h)
    assert reset.status_code == 200
    assert (await client.post("/v1/auth/login", json={"email": "staff@alpha.com", "password": PASSWORD})).status_code == 401
    assert (await client.post("/v1/auth/login", json={"email": "staff@alpha.com", "password": "brand-new-pass"})).status_code == 200
    assert (await client.post(f"/v1/admin/staff/{staff_id}/reset-password", json={"password": "123"}, headers=h)).status_code == 422

    own = world["owner_a"]["id"]
    assert (await client.patch(f"/v1/admin/staff/{own}", json={"is_active": False}, headers=h)).status_code == 400
    assert (await client.patch(f"/v1/admin/staff/{own}", json={"role": "staff"}, headers=h)).status_code == 400
    # staff cannot manage staff, and one cafe's owner cannot reach another cafe's users
    assert (await client.patch(f"/v1/admin/staff/{staff_id}", json={"name": "x"}, headers=bearer(world["staff_a"]))).status_code == 403
    assert (await client.patch(f"/v1/admin/staff/{staff_id}", json={"name": "x"}, headers=bearer(world["owner_b"]))).status_code == 404
    # an owner cannot touch the platform admin or promote anyone
    admin_id = world["admin"]["id"]
    assert (await client.patch(f"/v1/admin/staff/{admin_id}", json={"is_active": False}, headers=h)).status_code == 404
    promote = await client.patch(f"/v1/admin/staff/{staff_id}", json={"role": "platform_admin"}, headers=h)
    assert promote.status_code == 403


@pytest.mark.asyncio
async def test_tables_live_floor_and_plan_table_limit(client, world):
    db = world["db"]
    h = bearer(world["owner_a"])
    await db.orders.insert_one(order_doc(world["cafe_a"], table_number="2"))
    await db.staff_calls.insert_one({"cafe_id": world["cafe_a"], "table_number": "2", "reason": "bill", "status": "open",
                                      "session_id": "s", "created_at": datetime.now(timezone.utc)})
    live = (await client.get("/v1/admin/tables/live", headers=h)).json()
    assert live["total_tables"] == 4 and live["occupied_tables"] == 1
    t2 = next(t for t in live["tables"] if t["table_number"] == "2")
    assert t2["qr_token"] and "/user/welcome?cafe=cafe-alpha&table=2" in t2["qr_url"]
    assert t2["has_staff_call"] and t2["staff_calls"][0]["id"] and t2["is_occupied"]
    assert [t["table_number"] for t in live["tables"]] == ["1", "2", "3", "4"]

    # lower the Starter plan to 5 tables: only one more can be added
    res = await client.patch("/v1/admin/plans/plan_free", json={"max_tables": 5}, headers=bearer(world["admin"]))
    assert res.status_code == 200 and res.json()["max_tables"] == 5
    assert (await client.post("/v1/tables", json={"number": "5"}, headers=h)).status_code == 200
    capped = await client.post("/v1/tables", json={"number": "6"}, headers=h)
    assert capped.status_code == 402 and "allows 5 active tables" in capped.json()["detail"]  # 402: upgrade prompt
    assert capped.headers["X-Plan-Limit"] == "max_tables" and capped.headers["X-Upgrade-Plan"] == "pro"
    assert (await client.post("/v1/tables", json={"number": "5"}, headers=h)).status_code == 400  # duplicate

    listing = (await client.get("/v1/tables", headers=h)).json()
    assert [t["number"] for t in listing] == ["1", "2", "3", "4", "5"] and listing[0]["qr_url"]


@pytest.mark.asyncio
async def test_owner_overview_uses_business_day_and_real_status_values(client, world):
    db = world["db"]
    a = world["cafe_a"]
    old = datetime.now(timezone.utc) - timedelta(days=3)
    await db.orders.insert_many([
        order_doc(a, order_status="new", payment_status="submitted", total_paise=10000),
        order_doc(a, order_status="served", payment_status="verified", total_paise=30000),
        order_doc(a, order_status="cancelled", total_paise=5000),
        order_doc(a, order_status="preparing", created_at=old, updated_at=old, total_paise=99900),  # yesterday's still active
    ])
    o = (await client.get("/v1/admin/overview", headers=bearer(world["owner_a"]))).json()
    assert o["gross_sales_paise"] == 40000 and o["collected_paise"] == 30000 and o["outstanding_paise"] == 10000
    assert o["orders"] == 2 and o["cancelled"] == 1 and o["payments_to_verify"] == 1
    assert o["active"]["new"] == 1 and o["active"]["served"] == 1 and o["active"]["preparing"] == 1


@pytest.mark.asyncio
async def test_board_includes_served_and_hides_internal_fields(client, world):
    db = world["db"]
    await db.orders.insert_many([
        order_doc(world["cafe_a"], order_status="served", public_token="secret"),
        order_doc(world["cafe_a"], order_status="completed"),
    ])
    board = (await client.get("/v1/board", headers=bearer(world["staff_a"]))).json()
    assert [o["order_status"] for o in board["orders"]] == ["served"]
    assert "public_token" not in board["orders"][0] and board["orders"][0]["id"]


@pytest.mark.asyncio
async def test_cafe_lifecycle_and_admin_created_cafe(client, world):
    h = bearer(world["admin"])
    pending = (await client.get("/v1/admin/cafes", params={"status": "pending"}, headers=h)).json()
    assert [c["id"] for c in pending] == [world["pending"]] and pending[0]["status"] == "pending_approval"

    detail = (await client.get(f"/v1/admin/cafes/{world['cafe_a']}", headers=h)).json()
    assert len(detail["tables"]) == 4 and detail["tables"][0]["qr_url"] and {s["email"] for s in detail["staff"]} >= {"owner@alpha.com"}

    # illegal moves are refused, legal ones audited
    assert (await client.post(f"/v1/admin/cafes/{world['cafe_a']}/reject", headers=h)).status_code == 409
    assert (await client.post(f"/v1/admin/cafes/{world['pending']}/suspend", headers=h)).status_code == 409
    rejected = await client.post(f"/v1/admin/cafes/{world['pending']}/reject", headers=h)
    assert rejected.status_code == 200 and rejected.json()["status"] == "rejected"
    assert await world["db"].audit_logs.count_documents({"action": "cafe.reject"}) == 1
    assert (await client.post("/v1/admin/cafes/not-a-real-id/approve", headers=h)).status_code == 404

    created = await client.post("/v1/admin/cafes", json={
        "name": "Brew House", "owner_name": "Dev", "owner_email": "dev@brew.com", "plan": "pro", "tables_count": 3,
    }, headers=h)
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["status"] == "approved" and body["plan"] == "pro" and body["commission_rate"] == 3.5 and len(body["tables"]) == 3
    assert body["temporary_password"]
    login = await client.post("/v1/auth/login", json={"email": "dev@brew.com", "password": body["temporary_password"]})
    assert login.status_code == 200
    assert (await client.post("/v1/admin/cafes", json={"name": "X Y", "owner_name": "D", "owner_email": "dev@brew.com"}, headers=h)).status_code == 400
    assert (await client.post("/v1/admin/cafes", json={"name": "Z Z", "owner_name": "D", "owner_email": "z@z.com", "plan": "platinum"}, headers=h)).status_code == 400
    assert (await client.get("/v1/admin/cafes", headers=h)).headers["X-Total-Count"] == "4"

    changed = await client.patch(f"/v1/admin/cafes/{body['id']}", json={"plan": "enterprise", "commission_rate": 1.5}, headers=h)
    assert changed.json()["plan"] == "enterprise" and changed.json()["commission_rate"] == 1.5


@pytest.mark.asyncio
async def test_platform_overview_exposes_every_dashboard_field(client, world):
    db = world["db"]
    a = world["cafe_a"]
    now = datetime.now(timezone.utc)
    done = now - timedelta(minutes=30)
    await db.orders.insert_many([
        order_doc(a, order_status="completed", payment_status="paid", payment_method="cash", total_paise=100000,
                  updated_at=now, created_at=done,
                  status_history=[{"status": "order:preparing", "timestamp": done + timedelta(minutes=2)},
                                  {"status": "order:ready", "timestamp": done + timedelta(minutes=12)}]),
        order_doc(a, order_status="new", payment_status="submitted", payment_method="manual_upi"),
        order_doc(a, order_status="cancelled"),
    ])
    await db.ai_conversations.insert_one({"cafe_id": a, "converted_to_order": True, "order_value_paise": 25000, "created_at": now})
    await db.qr_scans.insert_one({"cafe_id": a, "created_at": now})
    o = (await client.get("/v1/admin/overview", headers=bearer(world["admin"]))).json()

    for key in ("gross_revenue", "commission_earned", "orders_processed", "active_tables", "kds_tickets_active", "table_calls_handled",
                "ai_waiter_conversations", "ai_upsell_revenue", "total_restaurants", "restaurant_request_pending", "total_foods",
                "total_categories", "total_customers", "total_orders", "pending_orders", "completed_orders", "total_cash_orders",
                "total_online_orders", "total_cancelled_orders", "utr_verification_pending", "restaurants_earning",
                "saas_subscription_revenue", "platform_total", "avg_prep_time_mins", "avg_table_turn_mins", "qr_scans_today",
                "platform_uptime_pct", "revenue_trajectory", "order_mix"):
        assert key in o, key
    # Diners paid the restaurant directly, so the platform kept no commission (only online split payments carry it).
    assert o["gross_revenue"] == 1000.0 and o["commission_earned"] == 0.0 and o["restaurants_earning"] == 1000.0
    assert o["total_orders"] == 3 and o["orders_processed"] == 2 and o["total_cancelled_orders"] == 1
    assert o["completed_orders"] == 1 and o["utr_verification_pending"] == 1 and o["pending_orders"] == 1
    assert o["total_cash_orders"] == 1 and o["total_online_orders"] == 1
    assert o["restaurant_request_pending"] == 1 and o["total_restaurants"] == 3
    assert o["ai_waiter_conversations"] == 1 and o["ai_upsell_revenue"] == 250.0 and o["qr_scans_today"] == 1
    assert o["avg_prep_time_mins"] == 10 and o["avg_table_turn_mins"] == 30
    assert len(o["revenue_trajectory"]) == 6 and o["revenue_trajectory"][-1]["revenue"] == 1000.0
    assert [m["label"] for m in o["order_mix"]] == ["Online / UPI", "Cash / Counter", "Cancelled"]


@pytest.mark.asyncio
async def test_cafe_profile_exposes_the_plan_table_limit(client, world):
    me = (await client.get("/v1/cafes/me", headers=bearer(world["owner_a"]))).json()
    assert me["plan"] == "free" and me["table_limit"] == 8
    await client.patch("/v1/admin/plans/plan_free", json={"max_tables": 12}, headers=bearer(world["admin"]))
    assert (await client.get("/v1/cafes/me", headers=bearer(world["owner_a"]))).json()["table_limit"] == 12
    patched = await client.patch("/v1/cafes/settings", json={"tagline": "Fresh daily"}, headers=bearer(world["owner_a"]))
    assert patched.status_code == 200 and patched.json()["table_limit"] == 12
