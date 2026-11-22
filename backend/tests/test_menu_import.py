import pytest

from app.config import settings
from app.modules.menu_import import router as import_router
from app.modules.menu_import.extractor import _parse_json, normalize_extraction
from tests.conftest import bearer

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64  # enough for the type sniffer; the AI call is mocked


def photo(name="menu.jpg", data=JPEG):
    return ("files", (name, data, "image/jpeg"))


def fake_reader(items, notes=""):
    async def read(images):
        return [dict(i) for i in items], notes
    return read


READ_ITEMS = [
    {"key": "i1", "name": "Masala Chai", "description": "Ginger and cardamom", "category": "Hot Drinks",
     "price_paise": 3000, "diet": "veg", "variants": [], "include": True},
    {"key": "i2", "name": "Chicken Biryani", "description": "", "category": "Mains", "price_paise": 22000, "diet": None,
     "variants": [{"name": "Half", "price_paise": 22000}, {"name": "Full", "price_paise": 38000}], "include": True},
    {"key": "i3", "name": "classic cold coffee", "description": "", "category": "Hot Drinks", "price_paise": 12000,
     "diet": "veg", "variants": [], "include": True},
]


def test_ai_output_is_cleaned_and_never_trusted():
    data = _parse_json("""```json
    {"categories": [
      {"name": "  Starters ", "items": [
        {"name": "Paneer Tikka", "price": "Rs 249/-", "diet": "Vegetarian", "description": "  smoky  "},
        {"name": "", "price": 100},
        {"name": "Seekh Kebab", "price": null, "diet": "non veg",
         "sizes": [{"name": "Half", "price": 180}, {"name": "Full", "price": "320"}, {"name": "half", "price": 1}]},
        {"name": "Gold Platter", "price": 99999999}
      ]},
      {"items": [{"name": "Lassi", "price": 60, "diet": "maybe"}]}
    ], "notes": "page 2 blurry"}
    ```""")
    items, notes = normalize_extraction(data)
    by_name = {i["name"]: i for i in items}

    assert notes == "page 2 blurry"
    assert "" not in by_name and len(items) == 4  # nameless dish dropped
    assert by_name["Paneer Tikka"]["price_paise"] == 24900 and by_name["Paneer Tikka"]["diet"] == "veg"
    assert by_name["Paneer Tikka"]["category"] == "Starters" and by_name["Paneer Tikka"]["description"] == "smoky"
    kebab = by_name["Seekh Kebab"]
    assert kebab["diet"] == "non-veg" and kebab["price_paise"] == 18000  # smallest size when no base price
    assert [v["name"] for v in kebab["variants"]] == ["Half", "Full"]  # repeated size name ignored
    assert by_name["Gold Platter"]["price_paise"] is None  # absurd price left for the owner, not guessed
    assert by_name["Lassi"]["category"] == "Menu" and by_name["Lassi"]["diet"] is None


@pytest.mark.asyncio
async def test_import_stays_a_draft_until_the_owner_publishes(client, world, monkeypatch):
    monkeypatch.setattr(import_router, "extract_menu_from_images", fake_reader(READ_ITEMS, "price list partly cut off"))
    owner, staff = bearer(world["owner_a"]), bearer(world["staff_a"])

    res = await client.post("/v1/menu/imports", files=[photo()], headers=staff)
    assert res.status_code == 201, res.text
    draft = res.json()
    imp = draft["id"]
    items = {i["key"]: i for i in draft["items"]}
    assert draft["status"] == "review" and draft["notes"] == "price list partly cut off"
    assert items["i3"]["duplicate_of"] and items["i3"]["include"] is False  # already on the menu: unticked
    assert items["i2"]["problems"] == ["Mark veg, non-veg or egg"]

    # Nothing is live yet.
    public = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert "Masala Chai" not in {i["name"] for i in public["items"]}
    pending = (await client.get("/v1/menu/imports", headers=owner)).json()
    assert [p["id"] for p in pending] == [imp]

    # Problems block publishing.
    blocked = await client.post(f"/v1/menu/imports/{imp}/publish", headers=owner)
    assert blocked.status_code == 422 and "Chicken Biryani" in blocked.json()["detail"]

    # The restaurant fixes the draft; staff can edit but only the owner approves.
    fixed = [dict(i, diet="non-veg") if i["key"] == "i2" else i for i in draft["items"]]
    saved = await client.put(f"/v1/menu/imports/{imp}", json={"items": fixed}, headers=staff)
    assert saved.status_code == 200 and all(not i["problems"] for i in saved.json()["items"] if i["include"])
    assert (await client.post(f"/v1/menu/imports/{imp}/publish", headers=staff)).status_code == 403

    done = await client.post(f"/v1/menu/imports/{imp}/publish", headers=owner)
    assert done.status_code == 200, done.text
    assert done.json()["status"] == "published" and done.json()["published_item_count"] == 2
    assert done.json()["created_category_count"] == 2

    public = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    live = {i["name"]: i for i in public["items"]}
    assert live["Masala Chai"]["price_paise"] == 3000 and live["Masala Chai"]["isVeg"] is True
    assert [v["name"] for v in live["Chicken Biryani"]["variants"]] == ["Half", "Full"]
    assert [n for n in live if n.lower() == "classic cold coffee"] == ["Classic Cold Coffee"]  # duplicate not added
    assert {"Hot Drinks", "Mains"} <= {c["name"] for c in public["categories"]}

    # A published import cannot be published, edited or discarded again.
    assert (await client.post(f"/v1/menu/imports/{imp}/publish", headers=owner)).status_code == 409
    assert (await client.put(f"/v1/menu/imports/{imp}", json={"items": fixed}, headers=owner)).status_code == 409
    assert (await client.delete(f"/v1/menu/imports/{imp}", headers=owner)).status_code == 409
    assert (await client.get("/v1/menu/imports", headers=owner)).json() == []


@pytest.mark.asyncio
async def test_import_checks_files_tenants_and_discard(client, world, monkeypatch):
    monkeypatch.setattr(import_router, "extract_menu_from_images", fake_reader(READ_ITEMS[:1]))
    owner = bearer(world["owner_a"])

    assert (await client.post("/v1/menu/imports", files=[photo("menu.pdf", b"%PDF-1.4 hello")], headers=owner)).status_code == 400
    assert (await client.post("/v1/menu/imports", files=[photo() for _ in range(6)], headers=owner)).status_code == 400

    imp = (await client.post("/v1/menu/imports", files=[photo()], headers=owner)).json()["id"]
    other = bearer(world["owner_b"])
    assert (await client.get(f"/v1/menu/imports/{imp}", headers=other)).status_code == 404
    assert (await client.post(f"/v1/menu/imports/{imp}/publish", headers=other)).status_code == 404

    discarded = await client.delete(f"/v1/menu/imports/{imp}", headers=owner)
    assert discarded.status_code == 200 and discarded.json()["status"] == "discarded"
    assert (await client.post(f"/v1/menu/imports/{imp}/publish", headers=owner)).status_code == 409
    public = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert "Masala Chai" not in {i["name"] for i in public["items"]}


@pytest.mark.asyncio
async def test_import_explains_when_ai_is_not_configured(client, world, monkeypatch):
    monkeypatch.setattr(settings, "AI_API_KEY", None)
    monkeypatch.setattr(settings, "AI_FALLBACK_API_KEY", None)
    config = await client.get("/v1/menu/imports/config", headers=bearer(world["owner_a"]))
    assert config.status_code == 200 and config.json()["available"] is False and config.json()["max_photos"] == 5
    res = await client.post("/v1/menu/imports", files=[photo()], headers=bearer(world["owner_a"]))
    assert res.status_code == 422 and "not configured" in res.json()["detail"]


class _Stored:
    def __init__(self, url):
        self.url = url


def fake_photos(monkeypatch, outcome="ok"):
    """Photos without calling Google or writing files; `outcome="quota"` behaves like a free-tier key."""
    from app.modules.menu_import import images

    monkeypatch.setattr(settings, "AI_API_KEY", "test-key")
    monkeypatch.setattr(settings, "AI_BASE_URL", "https://generativelanguage.googleapis.com/v1beta/openai/")
    calls = []

    async def generate(client, prompt):
        calls.append(prompt)
        if outcome == "quota":
            raise images.QuotaError(images.BILLING_MESSAGE)
        return b"\x89PNG\r\n\x1a\nfake"

    monkeypatch.setattr(images, "generate_image", generate)
    monkeypatch.setattr(images, "_compress", lambda data: (data, "png", "image/png"))
    monkeypatch.setattr(images, "store_bytes", lambda cafe_id, content, ext, ctype, sub: _Stored(f"/uploads/{cafe_id}/{sub}/{len(calls)}.png"))
    return calls


@pytest.mark.asyncio
async def test_ai_photos_stay_in_the_draft_until_published(client, world, monkeypatch):
    monkeypatch.setattr(import_router, "extract_menu_from_images", fake_reader([dict(i, diet=i["diet"] or "non-veg") for i in READ_ITEMS]))
    calls = fake_photos(monkeypatch)
    owner = bearer(world["owner_a"])

    res = await client.post("/v1/menu/imports", files=[photo()], data={"generate_images": "true"}, headers=owner)
    assert res.status_code == 201, res.text
    imp = res.json()["id"]

    draft = (await client.get(f"/v1/menu/imports/{imp}", headers=owner)).json()
    items = {i["key"]: i for i in draft["items"]}
    assert draft["images_status"] == "done" and draft["images_done"] == draft["images_total"] == 4  # 2 categories + 2 ticked dishes
    assert items["i1"]["image_url"] and items["i2"]["image_url"] and items["i3"]["image_url"] is None  # duplicate is unticked
    assert set(draft["category_images"]) == {"Hot Drinks", "Mains"}
    assert "Masala Chai" in "".join(calls) and "Ginger and cardamom" in "".join(calls)

    # Photos are not live before approval.
    public = (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()
    assert "Masala Chai" not in {i["name"] for i in public["items"]}

    # The owner drops one photo, keeps the other, then approves.
    edited = [dict(i, use_image=False) if i["key"] == "i2" else i for i in draft["items"]]
    assert (await client.put(f"/v1/menu/imports/{imp}", json={"items": edited}, headers=owner)).status_code == 200
    assert (await client.post(f"/v1/menu/imports/{imp}/publish", headers=owner)).status_code == 200

    live = {i["name"]: i for i in (await client.get("/v1/public/menu", params={"cafe_slug": "cafe-alpha"})).json()["items"]}
    assert live["Masala Chai"]["image_url"] == items["i1"]["image_url"]
    assert live["Chicken Biryani"]["image_url"] is None
    cats = {c["name"]: c for c in await world["db"].menu_categories.find({"cafe_id": world["cafe_a"]}).to_list(100)}
    assert cats["Hot Drinks"]["image_url"] == draft["category_images"]["Hot Drinks"]


@pytest.mark.asyncio
async def test_missing_billing_is_explained_and_import_still_works(client, world, monkeypatch):
    monkeypatch.setattr(import_router, "extract_menu_from_images", fake_reader(READ_ITEMS[:1]))
    calls = fake_photos(monkeypatch, outcome="quota")
    owner = bearer(world["owner_a"])

    imp = (await client.post("/v1/menu/imports", files=[photo()], data={"generate_images": "true"}, headers=owner)).json()["id"]
    draft = (await client.get(f"/v1/menu/imports/{imp}", headers=owner)).json()
    assert draft["images_status"] == "failed" and "billing" in draft["images_error"]
    assert len(calls) == 1  # stops at the first quota error instead of failing every photo

    # Retrying is allowed, and publishing works without photos.
    assert (await client.post(f"/v1/menu/imports/{imp}/images", headers=owner)).status_code == 200
    done = await client.post(f"/v1/menu/imports/{imp}/publish", headers=owner)
    assert done.status_code == 200 and done.json()["published_item_count"] == 1
    config = (await client.get("/v1/menu/imports/config", headers=owner)).json()
    assert config["images_available"] is True


@pytest.mark.asyncio
async def test_image_reply_parsing_and_quota_detection(monkeypatch):
    import base64
    import httpx
    from app.modules.menu_import import images

    monkeypatch.setattr(settings, "AI_API_KEY", "test-key")
    png = b"\x89PNG\r\n\x1a\nimage-bytes"

    def handler(request):
        prompt = request.read().decode()
        if "quota" in prompt:
            return httpx.Response(429, json={"error": {"code": 429, "message": "You exceeded your current quota", "status": "RESOURCE_EXHAUSTED",
                                                        "details": [{"violations": [{"quotaMetric": "generate_content_free_tier_requests"}]}]}})
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": "here"}, {"inlineData": {"mimeType": "image/png", "data": base64.b64encode(png).decode()}}]}}]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        assert await images.generate_image(http, "paneer tikka") == png
        with pytest.raises(images.QuotaError):
            await images.generate_image(http, "quota please")


def test_multi_size_and_inline_variants_extraction():
    data = _parse_json("""```json
    {"categories": [
      {"name": "Beverages", "items": [
        {"name": "Cold Coffee (Reg 120 / Lrg 180)", "diet": "veg"},
        {"name": "Hot Chocolate", "variants": [{"name": "regular", "price": 140}, {"name": "large", "price": 200}], "diet": "veg"}
      ]},
      {"name": "Mains", "items": [
        {"name": "Butter Chicken (Half)", "price": 220, "diet": "non-veg"},
        {"name": "Butter Chicken (Full)", "price": 400, "diet": "non-veg"}
      ]}
    ]}
    ```""")
    items, _ = normalize_extraction(data)
    by_name = {i["name"]: i for i in items}

    # Inline sizes parsed & name cleaned
    assert "Cold Coffee" in by_name
    coffee = by_name["Cold Coffee"]
    assert coffee["price_paise"] == 12000
    assert len(coffee["variants"]) == 2
    assert coffee["variants"][0]["name"] == "Regular" and coffee["variants"][0]["price_paise"] == 12000
    assert coffee["variants"][1]["name"] == "Large" and coffee["variants"][1]["price_paise"] == 18000

    # "variants" key supported with standardized size names
    hot_choc = by_name["Hot Chocolate"]
    assert hot_choc["price_paise"] == 14000
    assert [v["name"] for v in hot_choc["variants"]] == ["Regular", "Large"]

    # Suffix items in same category consolidated into 1 dish
    assert "Butter Chicken" in by_name
    chicken = by_name["Butter Chicken"]
    assert chicken["price_paise"] == 22000
    assert len(chicken["variants"]) == 2
    assert chicken["variants"][0]["name"] == "Half" and chicken["variants"][0]["price_paise"] == 22000
    assert chicken["variants"][1]["name"] == "Full" and chicken["variants"][1]["price_paise"] == 40000

