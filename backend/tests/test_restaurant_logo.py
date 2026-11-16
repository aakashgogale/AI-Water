"""The restaurant's logo (profile picture): set on any plan, one picture everywhere, shown to guests and on bills."""
import pytest

from app.modules.platform.entitlements import invalidate_entitlements
from tests.conftest import bearer

LOGO = "https://cdn.example.com/cafes/alpha/logo.png"


async def strict_free(db):
    await db.plans.update_one({"key": "free"}, {"$unset": {"entitlements": ""}})  # storefront design locked
    invalidate_entitlements()


@pytest.mark.asyncio
async def test_logo_on_any_plan_reaches_guests(client, world):
    db, owner = world["db"], bearer(world["owner_a"])
    await strict_free(db)

    res = await client.patch("/v1/cafes/settings", json={"logo_url": LOGO}, headers=owner)
    assert res.status_code == 200, res.text  # a logo is identity, not the paid design
    assert res.json()["logo_url"] == LOGO and res.json()["storefront"]["logo_url"] == LOGO  # one picture

    menu = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert menu["storefront"]["logo_url"] == LOGO  # shown even without the storefront feature

    # The storefront's own design stays locked on this plan.
    assert (await client.patch("/v1/cafes/settings", json={"storefront": {"theme_color": "rose"}}, headers=owner)).status_code == 402

    cleared = await client.patch("/v1/cafes/settings", json={"logo_url": None}, headers=owner)
    assert cleared.json()["logo_url"] is None


@pytest.mark.asyncio
async def test_logo_rules(client, world):
    owner = bearer(world["owner_a"])
    assert (await client.patch("/v1/cafes/settings", json={"logo_url": "http://evil.example/x.png"}, headers=owner)).status_code == 422
    assert (await client.patch("/v1/cafes/settings", json={"logo_url": "javascript:alert(1)"}, headers=owner)).status_code == 422
    ok = await client.patch("/v1/cafes/settings", json={"logo_url": "/uploads/images/logo.png"}, headers=owner)
    assert ok.status_code == 200
    assert (await client.patch("/v1/cafes/settings", json={"logo_url": LOGO}, headers=bearer(world["staff_a"]))).status_code == 403

    # Saving the storefront with a logo updates the profile logo too.
    res = await client.patch("/v1/cafes/settings", json={"storefront": {"logo_url": LOGO}}, headers=owner)
    assert res.status_code == 200 and res.json()["logo_url"] == LOGO


@pytest.mark.asyncio
async def test_admin_list_and_bill_carry_the_logo(client, world):
    db = world["db"]
    await client.patch("/v1/cafes/settings", json={"logo_url": LOGO}, headers=bearer(world["owner_a"]))
    cafes = (await client.get("/v1/admin/cafes", headers=bearer(world["admin"]))).json()
    rows = cafes if isinstance(cafes, list) else cafes.get("cafes") or cafes.get("items") or []
    assert any(c.get("logo_url") == LOGO for c in rows)

    item = await db.menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})
    placed = (await client.post("/v1/public/orders", json={
        "cafe_slug": "cafe-alpha", "table_number": "1", "guest_name": "Ria", "items": [{"id": str(item["_id"]), "quantity": 1}],
        "payment_method": "counter",
    })).json()
    bill = (await client.get(f"/v1/public/orders/{placed['id']}/bill", params={"token": placed["trackingToken"]})).json()
    assert bill["logo_url"] == LOGO
