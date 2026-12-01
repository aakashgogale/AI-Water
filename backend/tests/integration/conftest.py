"""
Integration tests against a real MongoDB replica set: transactions, change streams and the server's own index
validation (mongomock, used by the unit tests, has none of these).

They run when MONGO_TEST_URI points at a replica set and are skipped otherwise:
  * CI starts a single-node MongoDB 8 replica set in Docker (.github/workflows/ci.yml)
  * locally, without Docker:  node tools/test-replset/start.mjs   (prints the URI to export)
Each test gets its own throwaway database, dropped afterwards. Never point MONGO_TEST_URI at a real database.
"""
import os
import uuid

import pytest
import pytest_asyncio
from motor.motor_asyncio import AsyncIOMotorClient

URI = os.environ.get("MONGO_TEST_URI", "").strip()


def pytest_collection_modifyitems(config, items):
    if URI:
        return
    skip = pytest.mark.skip(reason="MONGO_TEST_URI is not set (needs a real MongoDB replica set)")
    for item in items:
        if "tests/integration" in str(item.fspath).replace("\\", "/"):
            item.add_marker(skip)


@pytest_asyncio.fixture
async def real_client():
    client = AsyncIOMotorClient(URI, tz_aware=True, serverSelectionTimeoutMS=8000)
    hello = await client.admin.command("hello")
    assert hello.get("setName"), "MONGO_TEST_URI must point at a replica set (transactions and change streams need one)"
    yield client
    client.close()


@pytest_asyncio.fixture
async def real_db(real_client):
    name = f"it_{uuid.uuid4().hex[:12]}"
    yield real_client[name]
    await real_client.drop_database(name)
