"""The owner ticks what each staff login may use; the server refuses the rest, whatever the panel shows."""
import pytest
from bson import ObjectId
from app.modules.auth_tenancy import permissions as perms
from app.modules.auth_tenancy.dependencies import invalidate_account_cache
from tests.conftest import bearer, token_for


async def add_staff(client, world, email, permissions=None):
    body = {"email": email, "password": "secret123", "name": "Rahul Sharma", "role": "staff"}
    if permissions is not None:
        body["permissions"] = permissions
    res = await client.post("/v1/auth/staff", json=body, headers=bearer(world["owner_a"]))
    assert res.status_code == 200, res.text
    user = res.json()
    return {**user, "token": token_for(user["id"], email, "Rahul Sharma", "staff", world["cafe_a"])}


async def an_order(client, world, table="2"):
    item = await world["db"].menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})
    res = await client.post("/v1/public/orders", json={
        "cafe_slug": "cafe-alpha", "table_number": table, "guest_name": "Ria", "payment_method": "counter",
        "items": [{"id": str(item["_id"]), "quantity": 1}]})
    assert res.status_code == 200, res.text
    return res.json()


def test_the_rules_name_the_right_area():
    assert perms.needed_for("POST", "/v1/orders/abc/verify-payment") == {"payments"}
    assert perms.needed_for("POST", "/v1/orders/abc/transition") == {"orders"}
    # Before the general /floor rule; captains settle their own tables' bills (checked again on the server).
    assert perms.needed_for("POST", "/v1/floor/tables/2/settle") == {"payments", "captain"}
    assert perms.needed_for("POST", "/v1/floor/move") == {"tables"}
    assert perms.needed_for("POST", "/v1/menu/deals") == {"deals"}  # before the general /menu rule
    assert perms.needed_for("GET", "/v1/admin/orders") == {"orders", "payments", "tables", "captain"}
    assert perms.needed_for("POST", "/v1/kds/orders/x/fire") == {"orders", "captain", "new_order"}  # before the general /kds rule
    assert perms.needed_for("POST", "/v1/kds/orders/x/bump") == {"orders"}
    assert perms.needed_for("POST", "/v1/floor/move") == {"tables"}  # captains see the floor but don't move tables
    assert perms.needed_for("GET", "/v1/board") is None and perms.needed_for("GET", "/v1/admin/menu") is None
    assert perms.refusal("POST", "/v1/day-close", ["orders"]).startswith("You don't have access to Payments & refunds")
    assert perms.effective(None) == perms.DEFAULT_GRANT  # accounts saved before permissions keep everything they had
    assert not perms.OPT_IN & set(perms.effective(None))  # but never the money rights added later (discounts, expenses, reports)
    assert perms.clean(["printers", "orders", "made-up", "orders"]) == ["orders", "printers"]


@pytest.mark.asyncio
async def test_a_kitchen_only_login_runs_orders_and_nothing_else(client, world):
    cook = await add_staff(client, world, "cook@cafea.com", ["orders"])
    assert cook["permissions"] == ["orders"]
    h = bearer(cook)

    me = (await client.get("/v1/auth/me", headers=h)).json()
    assert me["role"] == "staff" and me["permissions"] == ["orders"] and len(me["catalog"]) == len(perms.ALL_PERMISSIONS)

    order = await an_order(client, world)
    assert (await client.get("/v1/board", headers=h)).status_code == 200
    assert (await client.post(f"/v1/orders/{order['id']}/transition", json={"to_status": "preparing"}, headers=h)).status_code == 200

    refused = [
        await client.post(f"/v1/admin/orders/{order['id']}/mark-paid", json={"method": "cash"}, headers=h),
        await client.get("/v1/day-close", headers=h),
        await client.get("/v1/feedback", headers=h),
        await client.post("/v1/floor/move", json={"from_table": "2", "to_table": "3"}, headers=h),
        await client.post("/v1/pos/quote", json={"items": []}, headers=h),
        await client.get("/v1/printing/overview", headers=h),
        await client.patch("/v1/cafes/settings", json={"is_accepting_orders": False}, headers=h),
    ]
    assert [r.status_code for r in refused] == [403] * len(refused), [r.text for r in refused]
    assert "Payments & refunds" in refused[0].json()["detail"]

    dish = await world["db"].menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})
    assert (await client.patch(f"/v1/menu/items/{dish['_id']}", json={"is_available": False}, headers=h)).status_code == 403


@pytest.mark.asyncio
async def test_the_owner_widens_access_and_it_applies_at_once(client, world):
    cashier = await add_staff(client, world, "cashier@cafea.com", ["orders"])
    order = await an_order(client, world)
    url = f"/v1/admin/orders/{order['id']}/mark-paid"
    assert (await client.post(url, json={"method": "cash"}, headers=bearer(cashier))).status_code == 403

    res = await client.patch(f"/v1/admin/staff/{cashier['id']}", json={"permissions": ["orders", "payments"]}, headers=bearer(world["owner_a"]))
    assert res.status_code == 200 and res.json()["permissions"] == ["orders", "payments"]
    assert (await client.post(url, json={"method": "cash"}, headers=bearer(cashier))).status_code == 200

    listed = (await client.get("/v1/admin/staff", headers=bearer(world["owner_a"]))).json()
    assert next(m for m in listed if m["id"] == cashier["id"])["permissions"] == ["orders", "payments"]
    assert next(m for m in listed if m["role"] == "owner")["permissions"] is None  # owners: everything


@pytest.mark.asyncio
async def test_mark_sold_out_is_not_edit_the_menu(client, world):
    waiter = await add_staff(client, world, "waiter@cafea.com", ["menu_availability"])
    dish = await world["db"].menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})
    url = f"/v1/menu/items/{dish['_id']}"
    assert (await client.patch(url, json={"is_available": False}, headers=bearer(waiter))).status_code == 200
    assert (await client.patch(url, json={"sold_out_today": True}, headers=bearer(waiter))).status_code == 200
    price = await client.patch(url, json={"price_paise": 100}, headers=bearer(waiter))
    assert price.status_code == 403 and "Edit the menu" in price.json()["detail"]
    assert (await client.post("/v1/menu/items", json={"name": "New", "category": "Coffee", "price_paise": 100}, headers=bearer(waiter))).status_code == 403


@pytest.mark.asyncio
async def test_existing_staff_keep_everything_and_owners_are_never_restricted(client, world):
    # world["staff_a"] was saved before permissions existed.
    me = (await client.get("/v1/auth/me", headers=bearer(world["staff_a"]))).json()
    assert me["permissions"] == perms.DEFAULT_GRANT
    assert (await client.get("/v1/day-close", headers=bearer(world["staff_a"]))).status_code == 200
    assert (await client.get("/v1/auth/me", headers=bearer(world["owner_a"]))).json()["permissions"] is None

    # Leaving permissions out gives a new staff login everything, as before.
    assert (await add_staff(client, world, "all@cafea.com"))["permissions"] == perms.DEFAULT_GRANT


@pytest.mark.asyncio
async def test_guards_on_changing_permissions(client, world):
    db = world["db"]
    bad = await client.post("/v1/auth/staff", json={"email": "x@cafea.com", "password": "secret123", "name": "X",
                                                    "role": "staff", "permissions": ["orders", "launch_rockets"]}, headers=bearer(world["owner_a"]))
    assert bad.status_code == 400 and "launch_rockets" in bad.json()["detail"]

    owner = await db.staff_users.find_one({"_id": ObjectId(world["owner_a"]["id"])})
    res = await client.patch(f"/v1/admin/staff/{owner['_id']}", json={"permissions": ["orders"]}, headers=bearer(world["owner_a"]))
    assert res.status_code == 400  # an owner always has everything

    # Staff can't widen their own access: managing staff is owner-only.
    cook = await add_staff(client, world, "cook2@cafea.com", ["orders"])
    res = await client.patch(f"/v1/admin/staff/{cook['id']}", json={"permissions": perms.ALL_PERMISSIONS}, headers=bearer(cook))
    assert res.status_code == 403

    # Another restaurant's owner can't touch them either.
    res = await client.patch(f"/v1/admin/staff/{cook['id']}", json={"permissions": []}, headers=bearer(world["owner_b"]))
    assert res.status_code in (403, 404)
    invalidate_account_cache()
