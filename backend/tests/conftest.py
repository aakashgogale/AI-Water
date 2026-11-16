import asyncio
import os
import sys
import pytest

# Ensure app is importable
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.modules.auth_tenancy.security import (
    create_access_token,
    create_customer_session_token,
)
from app.modules.auth_tenancy.models import UserRole


@pytest.fixture(scope="session")
def event_loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest.fixture
def cafe_a_id():
    return "cafe_aaa_1111111111111111"


@pytest.fixture
def cafe_b_id():
    return "cafe_bbb_2222222222222222"


@pytest.fixture
def cafe_a_staff_token(cafe_a_id):
    return create_access_token({
        "sub": "user_staff_a_1",
        "email": "staff@cafea.com",
        "name": "Staff A",
        "role": UserRole.STAFF.value,
        "cafe_id": cafe_a_id,
    })


@pytest.fixture
def cafe_b_staff_token(cafe_b_id):
    return create_access_token({
        "sub": "user_staff_b_1",
        "email": "staff@cafeb.com",
        "name": "Staff B",
        "role": UserRole.STAFF.value,
        "cafe_id": cafe_b_id,
    })


@pytest.fixture
def cafe_a_customer_session(cafe_a_id):
    session_id = "sess_cust_a_123"
    token = create_customer_session_token(
        session_id=session_id,
        cafe_id=cafe_a_id,
        table_id="table_1",
        table_number="4",
    )
    return {"token": token, "session_id": session_id, "cafe_id": cafe_a_id, "table_number": "4"}


@pytest.fixture
def async_db():
    from mongomock_motor import AsyncMongoMockClient
    client = AsyncMongoMockClient(tz_aware=True)  # same as production: aware UTC datetimes
    return client["test_cafe_ai_waiter"]



# --------------------------------------------------------------------------- shared world fixtures

import pytest_asyncio  # noqa: E402
from datetime import datetime, timezone  # noqa: E402
from bson import ObjectId  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402

from app.main import app  # noqa: E402
from app.database import get_database, seed_initial_data  # noqa: E402
from app.modules.auth_tenancy.dependencies import invalidate_account_cache  # noqa: E402
from app.modules.auth_tenancy.sessions import invalidate_session_cache  # noqa: E402
from app.modules.auth_tenancy.security import hash_password  # noqa: E402
from app.modules.cafes.provisioning import provision_cafe  # noqa: E402
from app.modules.platform import service as platform_service  # noqa: E402
from app.modules.admin import analytics  # noqa: E402
from app import ratelimit  # noqa: E402
from app.modules.platform.entitlements import invalidate_entitlements  # noqa: E402

ALL_FEATURES_ON = {
    "max_staff": 0, "ai_waiter": True, "ai_messages_per_month": 0, "ai_menu_tools": True, "storefront_design": True,
    "deals": True, "guest_crm": True, "advanced_analytics": True, "whatsapp_daily_report": True,
    "whatsapp_campaigns": True, "campaign_messages_per_month": 0,
}

PASSWORD = "secret-pass-123"
PASSWORD_HASH = hash_password(PASSWORD)  # hash once: bcrypt is deliberately slow


@pytest.fixture(autouse=True)
def reset_process_caches():
    """Per-process caches (accounts, settings, overview, rate limits) must not leak between tests."""
    invalidate_account_cache()
    invalidate_session_cache()
    platform_service.invalidate_settings_cache()
    platform_service._last_settlement_refresh.clear()
    analytics.reset_overview_cache()
    ratelimit.reset_rate_limits()
    invalidate_entitlements()
    yield


def token_for(user_id, email, name, role, cafe_id):
    return create_access_token({"sub": str(user_id), "email": email, "name": name, "role": role, "cafe_id": cafe_id})


async def make_user(db, email, role, cafe_id, name=None, active=True):
    res = await db.staff_users.insert_one({
        "email": email, "name": name or email.split("@")[0], "hashed_password": PASSWORD_HASH,
        "role": role, "cafe_id": cafe_id, "is_active": active, "status": "approved" if active else "pending_approval",
        "created_at": datetime.now(timezone.utc),
    })
    return {
        "id": str(res.inserted_id), "email": email, "cafe_id": cafe_id,
        "token": token_for(res.inserted_id, email, name or email.split("@")[0], role, cafe_id),
    }


async def make_cafe(db, name, slug, status="approved", plan="free", tables=4):
    live = status == "approved"
    cafe_id = await provision_cafe(db, {
        "name": name, "slug": slug, "plan": plan, "upi_id": "cafe@okaxis", "payment_mode": "pay_after",
        "tax_config": {"gst_enabled": False, "gst_rate_percent": 5.0, "service_charge_percent": 0.0},
        "platform_status": status, "status": status, "platform_is_active": live,
    }, tables, sample_menu=True)
    return cafe_id


def order_doc(cafe_id, **over):
    now = datetime.now(timezone.utc)
    oid_ = ObjectId()
    base = {
        "_id": oid_, "order_no": f"ORD-{str(oid_)[-6:].upper()}", "cafe_id": cafe_id, "table_id": "t1", "table_number": "1",
        "session_id": "s-" + str(oid_)[-6:], "order_status": "new", "payment_status": "unpaid", "payment_method": "cash",
        "items": [{"item_id": "i1", "name": "Latte", "quantity": 2, "unit_price_paise": 10000, "line_total_paise": 20000,
                   "selected_add_ons": [], "special_instructions": None}],
        "subtotal_paise": 20000, "discount_paise": 0, "tax_paise": 0, "service_charge_paise": 0, "total_paise": 20000,
        "customer_name": "Asha", "customer_phone": "9876543210", "payments": [],
        "status_history": [{"status": "order:new", "actor_type": "customer", "timestamp": now}],
        "created_at": now, "updated_at": now,
    }
    base.update(over)
    return base


@pytest_asyncio.fixture
async def world(async_db):
    """Two live cafes (A with owner+staff, B with owner), one pending cafe, and the platform admin."""
    await seed_initial_data(async_db)
    # Feature tests run with everything included; tests of plan limits switch features off themselves.
    await async_db.plans.update_one({"key": "free"}, {"$set": {"entitlements": ALL_FEATURES_ON}})
    admin_doc = await async_db.staff_users.find_one({"role": "platform_admin"})
    admin = {
        "id": str(admin_doc["_id"]), "email": admin_doc["email"], "cafe_id": "platform_admin",
        "token": token_for(admin_doc["_id"], admin_doc["email"], admin_doc["name"], "platform_admin", "platform_admin"),
    }
    cafe_a = await make_cafe(async_db, "Cafe Alpha", "cafe-alpha")
    cafe_b = await make_cafe(async_db, "Cafe Beta", "cafe-beta")
    pending = await make_cafe(async_db, "Cafe Pending", "cafe-pending", status="pending_approval")
    owner_a = await make_user(async_db, "owner@alpha.com", "owner", cafe_a)
    staff_a = await make_user(async_db, "staff@alpha.com", "staff", cafe_a)
    owner_b = await make_user(async_db, "owner@beta.com", "owner", cafe_b)
    owner_p = await make_user(async_db, "owner@pending.com", "owner", pending, active=False)
    app.dependency_overrides[get_database] = lambda: async_db
    yield {
        "db": async_db, "admin": admin, "cafe_a": cafe_a, "cafe_b": cafe_b, "pending": pending,
        "owner_a": owner_a, "staff_a": staff_a, "owner_b": owner_b, "owner_p": owner_p,
    }
    app.dependency_overrides.clear()


@pytest_asyncio.fixture
async def client(world):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c


def bearer(user):
    return {"Authorization": f"Bearer {user['token']}"}
