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
    assert res.status_code == 502 and "cloud storage" in res.json()["detail"]
    assert not any(tmp_path.rglob("*.png"))
