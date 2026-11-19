import base64
import pytest
from app.config import settings
from app.modules.uploads import router as uploads
from tests.conftest import bearer

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")


class FakeR2:
    def __init__(self, fail=False):
        self.fail, self.saved = fail, []

    def put_object(self, Bucket, Key, Body, ContentType):
        if self.fail:
            raise RuntimeError("NoSuchBucket: The specified bucket does not exist.")
        self.saved.append((Bucket, Key, ContentType))


@pytest.fixture
def r2(monkeypatch):
    """R2 configured with a fake client, so no real bucket is touched."""
    for name, value in {
        "R2_ENDPOINT_URL": "https://account.r2.cloudflarestorage.com", "R2_ACCESS_KEY_ID": "id", "R2_SECRET_ACCESS_KEY": "secret",
        "R2_PUBLIC_BUCKET": "ai-waiter", "R2_PRIVATE_BUCKET": "ai-waiter-private", "R2_PUBLIC_URL_BASE": "https://pub-abc.r2.dev",
    }.items():
        monkeypatch.setattr(settings, name, value)

    def use(client):
        monkeypatch.setattr(uploads, "_r2", client)
        return client
    return use


async def upload(client, world):
    return await client.post(
        "/v1/uploads/image", files={"file": ("dish.png", PNG, "image/png")}, headers=bearer(world["owner_a"])
    )


@pytest.mark.asyncio
async def test_images_go_to_the_public_r2_bucket_and_get_its_public_link(client, world, r2):
    fake = r2(FakeR2())
    res = await upload(client, world)
    assert res.status_code == 200, res.text
    bucket, key, content_type = fake.saved[0]
    assert bucket == "ai-waiter" and content_type == "image/png" and key.startswith(world["cafe_a"])
    assert res.json()["url"] == f"https://pub-abc.r2.dev/{key}"


@pytest.mark.asyncio
async def test_a_failed_r2_upload_is_reported_not_quietly_saved_to_disk(client, world, r2, tmp_path, monkeypatch):
    r2(FakeR2(fail=True))
    monkeypatch.setattr(uploads, "LOCAL_UPLOADS_DIR", tmp_path)  # Render wipes this disk on every deploy
    res = await upload(client, world)
    assert res.status_code == 502 and "HelloTable team has been alerted" in res.json()["detail"]
    assert not any(tmp_path.rglob("*.png"))


def client_error(code, http):
    from botocore.exceptions import ClientError

    return ClientError({"Error": {"Code": code, "Message": code}, "ResponseMetadata": {"HTTPStatusCode": http}}, "PutObject")


def test_cloudflare_refusals_are_explained_with_the_setting_to_change():
    reason = uploads.r2_reason
    assert "does not exist" in reason(client_error("NoSuchBucket", 404), "cafe-public-assets", "R2_PUBLIC_BUCKET")
    assert "R2_PUBLIC_BUCKET" in reason(client_error("NoSuchBucket", 404), "cafe-public-assets", "R2_PUBLIC_BUCKET")
    assert "Object Read & Write" in reason(client_error("AccessDenied", 403), "ai-waiter", "R2_PUBLIC_BUCKET")
    assert "R2_SECRET_ACCESS_KEY" in reason(client_error("SignatureDoesNotMatch", 403), "ai-waiter", "R2_PUBLIC_BUCKET")


class RefusingR2(FakeR2):
    def put_object(self, Bucket, Key, Body, ContentType):
        raise client_error("NoSuchBucket", 404)


@pytest.mark.asyncio
async def test_admins_see_why_uploads_fail_on_health_and_errors(client, world, r2, monkeypatch):
    r2(RefusingR2())
    monkeypatch.setattr(settings, "R2_PUBLIC_BUCKET", "cafe-public-assets")  # the default, not a real bucket
    res = await upload(client, world)
    assert res.status_code == 502

    # Health shows the bucket and the cause; the error is also logged on the Errors page.
    health = (await client.get("/v1/admin/health", headers=bearer(world["admin"]))).json()
    public = health["components"]["storage"]["buckets"]["public"]
    assert public["name"] == "cafe-public-assets" and public["ok"] is False and "does not exist" in public["error"]
    logged = await world["db"].system_errors.find_one({"kind": "ImageStorage"})
    assert logged and "R2_PUBLIC_BUCKET" in (logged.get("message") or "")

    # Once uploads work again, Health says so by itself.
    r2(FakeR2())
    monkeypatch.setattr(settings, "R2_PUBLIC_BUCKET", "ai-waiter")
    assert (await upload(client, world)).status_code == 200
    health = (await client.get("/v1/admin/health", headers=bearer(world["admin"]))).json()
    assert health["components"]["storage"]["buckets"]["public"] == {"name": "ai-waiter", "ok": True, "error": None}
