import asyncio
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
import certifi
from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase
from pymongo.errors import OperationFailure
from app.config import settings
from app.logging import logger

client: Optional[AsyncIOMotorClient] = None
db: Optional[AsyncIOMotorDatabase] = None


async def connect_to_mongodb() -> AsyncIOMotorDatabase:
    global client, db
    masked_uri = settings.MONGODB_URI.split("@")[-1] if "@" in settings.MONGODB_URI else "local"
    logger.info(f"Connecting to MongoDB at {masked_uri} (db: {settings.MONGODB_DB_NAME})")
    options: Dict[str, Any] = {
        "tz_aware": True,  # datetimes round-trip as aware UTC so API timestamps carry an offset
        "maxPoolSize": 50,
        "serverSelectionTimeoutMS": 8000,
    }
    uri = settings.MONGODB_URI.lower()
    # A CA bundle implicitly enables TLS, so only pass it for TLS deployments (Atlas / explicit tls=true).
    if uri.startswith("mongodb+srv://") or "tls=true" in uri or "ssl=true" in uri:
        options["tlsCAFile"] = certifi.where()
    client = AsyncIOMotorClient(settings.MONGODB_URI, **options)
    db = client[settings.MONGODB_DB_NAME]
    # Fail fast with a clear error instead of spending minutes timing out on every index.
    try:
        await client.admin.command("ping")
    except Exception as exc:
        client.close()
        client = None
        db = None
        raise RuntimeError(f"Cannot reach MongoDB at {masked_uri}: {exc}") from exc
    return db


async def close_mongodb_connection() -> None:
    global client
    if client:
        logger.info("Closing MongoDB connection")
        client.close()
        client = None


def get_database() -> AsyncIOMotorDatabase:
    if db is None:
        raise RuntimeError("Database is not connected. Call connect_to_mongodb() first.")
    return db


IndexSpec = Tuple[str, List[Tuple[str, int]], Dict[str, Any]]

_STRING = {"$type": "string"}

# Unique indexes on optional fields must be PARTIAL, not sparse: sparse still indexes explicit nulls
# (and empty arrays), which makes the second order without a value collide with the first.
INDEX_SPECS: List[IndexSpec] = [
    # Cafes
    ("cafes", [("slug", 1)], {"unique": True, "sparse": True}),
    ("cafes", [("platform_status", 1)], {}),
    ("cafes", [("plan", 1)], {}),
    ("cafes", [("owner_email", 1)], {}),
    ("cafes", [("created_at", -1)], {}),
    # Tables
    ("tables", [("cafe_id", 1), ("number", 1)], {"unique": True}),
    ("tables", [("cafe_id", 1), ("qr_token", 1)], {"unique": True}),
    # Staff users
    ("staff_users", [("email", 1)], {"unique": True}),
    ("staff_users", [("cafe_id", 1), ("role", 1)], {}),
    # Menu
    ("menu_items", [("cafe_id", 1), ("status", 1), ("category", 1)], {}),
    ("menu_items", [("cafe_id", 1), ("is_available", 1)], {}),
    ("menu_items", [("cafe_id", 1), ("category_id", 1), ("sort_order", 1)], {}),
    ("menu_items", [("status", 1), ("created_at", -1)], {}),
    # Counter short codes: unique within a restaurant (two restaurants may both use "12").
    ("menu_items", [("cafe_id", 1), ("short_code", 1)], {"unique": True, "partialFilterExpression": {"short_code": _STRING}}),
    ("menu_categories", [("cafe_id", 1), ("sort_order", 1)], {}),
    ("menu_imports", [("cafe_id", 1), ("status", 1), ("created_at", -1)], {}),
    ("deals", [("cafe_id", 1), ("is_active", 1)], {}),
    ("deals", [("cafe_id", 1), ("code", 1)], {"unique": True}),
    # Carts
    ("carts", [("session_id", 1)], {"unique": True}),
    ("carts", [("cafe_id", 1), ("session_id", 1)], {}),
    ("carts", [("updated_at", 1)], {"expireAfterSeconds": 86400}),
    # Group orders (shared table carts)
    ("group_orders", [("group_id", 1)], {"unique": True}),
    ("group_orders", [("cafe_id", 1), ("table_id", 1), ("status", 1)], {}),
    ("group_orders", [("cafe_id", 1), ("code", 1)], {}),
    ("group_orders", [("cafe_id", 1), ("participants.session_id", 1), ("status", 1)], {}),
    ("group_orders", [("expires_at", 1)], {"expireAfterSeconds": 0}),
    # Orders
    ("orders", [("cafe_id", 1), ("order_status", 1), ("created_at", -1)], {}),
    ("orders", [("cafe_id", 1), ("table_id", 1), ("created_at", -1)], {}),
    ("orders", [("cafe_id", 1), ("session_id", 1), ("created_at", -1)], {}),
    ("orders", [("cafe_id", 1), ("created_at", -1)], {}),
    ("orders", [("created_at", -1)], {}),
    ("orders", [("order_status", 1), ("payment_status", 1), ("created_at", 1)], {}),
    ("orders", [("idempotency_key", 1)], {"unique": True, "partialFilterExpression": {"idempotency_key": _STRING}}),
    ("orders", [("cafe_id", 1), ("payments.utr", 1)], {"unique": True, "partialFilterExpression": {"payments.utr": _STRING}}),
    ("orders", [("public_token", 1)], {"sparse": True}),
    # Bills
    ("bills", [("cafe_id", 1), ("order_id", 1)], {"unique": True}),
    ("bills", [("cafe_id", 1), ("bill_number", 1)], {"unique": True}),
    # Realtime events & counters
    ("events", [("cafe_id", 1), ("seq", 1)], {"unique": True}),
    ("events", [("created_at", 1)], {"expireAfterSeconds": 172800}),
    # Order outbox: an entry published twice (request and relay racing) is stored, and sent, once.
    ("events", [("event_id", 1)], {"unique": True, "partialFilterExpression": {"event_id": _STRING}}),
    # Order outbox relay: orders still holding an unpublished kitchen event.
    ("orders", [("outbox.at", 1)], {"partialFilterExpression": {"outbox.at": {"$exists": True}}}),
    ("counters", [("cafe_id", 1), ("key", 1)], {"unique": True}),
    # KOT printing
    ("print_jobs", [("cafe_id", 1), ("idempotency_key", 1)], {"unique": True}),
    ("print_jobs", [("cafe_id", 1), ("order_id", 1)], {}),
    ("print_jobs", [("cafe_id", 1), ("created_at", -1)], {}),
    ("print_jobs", [("agent_id", 1), ("status", 1), ("created_at", 1)], {}),
    ("print_jobs", [("status", 1), ("queued_at", 1)], {}),
    ("print_jobs", [("created_at", 1)], {"expireAfterSeconds": 60 * 60 * 24 * 30}),
    ("printers", [("cafe_id", 1)], {}),
    ("print_stations", [("cafe_id", 1)], {}),
    ("print_settings", [("cafe_id", 1)], {"unique": True}),
    ("print_agents", [("token_hash", 1)], {"unique": True}),
    ("print_agents", [("cafe_id", 1)], {}),
    ("print_pairings", [("code", 1)], {}),
    ("print_pairings", [("expires_at", 1)], {"expireAfterSeconds": 0}),
    # Sessions
    ("sessions", [("session_id", 1)], {"unique": True}),
    ("sessions", [("expires_at", 1)], {"expireAfterSeconds": 0}),
    # Staff calls
    ("staff_calls", [("cafe_id", 1), ("status", 1), ("created_at", 1)], {}),
    ("staff_calls", [("cafe_id", 1), ("session_id", 1)], {}),
    ("staff_calls", [("created_at", 1)], {"expireAfterSeconds": 86400, "name": "staff_calls_ttl"}),
    # Customers & consent
    ("customers", [("cafe_id", 1), ("phone", 1)], {"unique": True}),
    ("customers", [("cafe_id", 1), ("created_at", -1)], {}),
    ("consents", [("cafe_id", 1), ("phone", 1), ("timestamp", -1)], {}),
    # Platform
    ("plans", [("key", 1)], {"unique": True}),
    ("settlements", [("cafe_id", 1), ("period", 1)], {"unique": True}),
    ("settlements", [("status", 1), ("created_at", -1)], {}),
    ("settlements", [("utr", 1)], {"unique": True, "partialFilterExpression": {"utr": _STRING}}),
    ("addons", [("name_lower", 1)], {"unique": True}),
    ("platform_categories", [("name_lower", 1)], {"unique": True}),
    ("ai_conversations", [("cafe_id", 1), ("created_at", -1)], {}),
    ("ai_conversations", [("created_at", -1)], {}),
    ("audit_logs", [("created_at", 1)], {"expireAfterSeconds": 60 * 60 * 24 * 400}),
    ("audit_logs", [("target_type", 1), ("target_id", 1)], {}),
    ("restaurant_followups", [("cafe_id", 1), ("created_at", -1)], {}),
    ("restaurant_notes", [("cafe_id", 1), ("pinned", -1), ("created_at", -1)], {}),
    ("pii_access_log", [("created_at", -1)], {}),
    ("pii_access_log", [("cafe_id", 1), ("created_at", -1)], {}),
    ("pii_access_log", [("created_at", 1)], {"expireAfterSeconds": 60 * 60 * 24 * 365 * 3, "name": "pii_access_log_ttl"}),
    ("privacy_requests", [("number", 1)], {"unique": True}),
    ("privacy_requests", [("status", 1), ("created_at", -1)], {}),
    ("privacy_requests", [("cafe_id", 1), ("created_at", -1)], {}),
    ("privacy_retention_runs", [("at", -1)], {}),
    ("announcements", [("status", 1), ("starts_at", 1)], {}),
    ("announcements", [("created_at", -1)], {}),
    ("announcement_deliveries", [("announcement_id", 1), ("cafe_id", 1)], {"unique": True}),
    ("announcement_deliveries", [("cafe_id", 1), ("created_at", -1)], {}),
    ("support_tickets", [("status", 1), ("last_message_at", -1)], {}),
    ("support_tickets", [("cafe_id", 1), ("last_message_at", -1)], {}),
    ("support_tickets", [("number", 1)], {"unique": True}),
    ("support_messages", [("ticket_id", 1), ("created_at", 1)], {}),
    ("support_view_sessions", [("cafe_id", 1), ("started_at", -1)], {}),
    ("support_view_sessions", [("started_at", 1)], {"expireAfterSeconds": 60 * 60 * 24 * 365}),
    ("ai_calls", [("created_at", 1)], {"expireAfterSeconds": 60 * 60 * 24 * 120}),
    ("ai_calls", [("cafe_id", 1), ("created_at", -1)], {}),
    ("ai_calls", [("model", 1), ("created_at", -1)], {}),
    ("ai_calls", [("quota", 1), ("created_at", -1)], {}),
    ("system_errors", [("resolved", 1), ("last_seen", -1)], {}),
    ("error_events", [("created_at", 1)], {"expireAfterSeconds": 60 * 60 * 24 * 14}),
    ("error_events", [("source", 1), ("created_at", -1)], {}),
    ("health_checks", [("at", 1)], {"expireAfterSeconds": 60 * 60 * 24 * 35}),
    ("platform_alerts", [("status", 1)], {}),
    ("alert_events", [("created_at", 1)], {"expireAfterSeconds": 60 * 60 * 24 * 90}),
    ("gateway_payments", [("order_id", 1)], {}),
    ("gateway_payments", [("payment_id", 1)], {"unique": True, "partialFilterExpression": {"payment_id": _STRING}}),
    ("gateway_payments", [("status", 1), ("period", 1), ("cafe_id", 1)], {}),
    ("gateway_payments", [("cafe_id", 1), ("created_at", -1)], {}),
    ("billing_invoices", [("payment_id", 1)], {"unique": True}),
    ("billing_invoices", [("number", 1)], {"unique": True}),
    ("billing_invoices", [("cafe_id", 1), ("issued_at", -1)], {}),
    ("billing_invoices", [("issued_at", -1)], {}),
    ("billing_activity", [("cafe_id", 1), ("created_at", -1)], {}),
    ("billing_webhook_events", [("received_at", 1)], {"expireAfterSeconds": 60 * 60 * 24 * 180}),
    ("cafes", [("billing.status", 1)], {}),
    ("cafes", [("billing.subscription_id", 1)], {"sparse": True}),
    ("admin_login_events", [("admin_id", 1), ("created_at", -1)], {}),
    ("admin_login_events", [("outcome", 1), ("created_at", -1)], {}),
    ("admin_login_events", [("created_at", 1)], {"expireAfterSeconds": 60 * 60 * 24 * 365}),
    ("qr_scans", [("created_at", 1)], {"expireAfterSeconds": 60 * 60 * 24 * 90}),
    ("qr_scans", [("cafe_id", 1), ("created_at", -1)], {}),
    # Growth funnel: one record per guest, step and IST day; kept a little over a year.
    ("diner_events", [("cafe_id", 1), ("type", 1), ("visitor_id", 1), ("day", 1)], {"unique": True}),
    ("diner_events", [("cafe_id", 1), ("created_at", -1)], {}),
    ("diner_events", [("created_at", 1)], {"expireAfterSeconds": 60 * 60 * 24 * 400}),
    ("orders", [("cafe_id", 1), ("customer_phone", 1), ("created_at", 1)], {}),
    # Staff phone alerts: one record per browser, looked up by restaurant and alert kind.
    ("push_subscriptions", [("endpoint", 1)], {"unique": True}),
    ("push_subscriptions", [("cafe_id", 1), ("kinds", 1)], {}),
    # Guest order alerts: tied to one order, deleted by MongoDB once they expire (a few hours).
    ("guest_push_subscriptions", [("order_id", 1), ("endpoint", 1)], {"unique": True}),
    ("guest_push_subscriptions", [("expires_at", 1)], {"expireAfterSeconds": 0}),
    # WhatsApp campaigns: one message per guest per campaign (a resumed send skips guests already handled),
    # receipts found by Meta's message id, the weekly cap and monthly quota by restaurant + guest + time.
    ("campaigns", [("status", 1), ("scheduled_at", 1)], {}),
    ("campaigns", [("cafe_id", 1), ("created_at", -1)], {}),
    ("campaign_messages", [("campaign_id", 1), ("phone", 1)], {"unique": True}),
    ("campaign_messages", [("wa_message_id", 1)], {"sparse": True}),
    ("campaign_messages", [("cafe_id", 1), ("phone", 1), ("sent_at", -1)], {}),
    # Menu health: AI findings and dismissed issues, one document per restaurant.
    ("menu_health", [("cafe_id", 1)], {"unique": True}),
    # Day close: one record per restaurant and IST day.
    ("day_closes", [("cafe_id", 1), ("day", -1)], {"unique": True}),
    # Guest feedback: one rating per order.
    ("feedback", [("order_id", 1)], {"unique": True}),
    ("feedback", [("cafe_id", 1), ("created_at", -1)], {}),
    ("feedback", [("cafe_id", 1), ("status", 1), ("created_at", -1)], {}),
    # Dish insights: one record per guest, dish, step and IST day; kept a little over a year.
    ("dish_events", [("cafe_id", 1), ("item_id", 1), ("type", 1), ("visitor_id", 1), ("day", 1)], {"unique": True}),
    ("dish_events", [("cafe_id", 1), ("created_at", -1)], {}),
    ("dish_events", [("created_at", 1)], {"expireAfterSeconds": 60 * 60 * 24 * 400}),
    # Advanced inventory (M5): one name per restaurant, one recipe per target, the stock ledger (one movement per key).
    ("ingredients", [("cafe_id", 1), ("name_lower", 1)], {"unique": True}),
    ("recipes", [("cafe_id", 1), ("target", 1)], {"unique": True}),
    ("recipe_versions", [("cafe_id", 1), ("target", 1), ("version", -1)], {}),
    ("stock_movements", [("cafe_id", 1), ("key", 1)], {"unique": True}),
    ("stock_movements", [("cafe_id", 1), ("ingredient_id", 1), ("at", -1)], {}),
    # Daily routine (M5c): one saved purchase forecast per restaurant per day (for accuracy).
    ("purchase_forecasts", [("cafe_id", 1), ("day", 1)], {"unique": True}),
    ("price_alerts", [("cafe_id", 1), ("at", -1)], {}),
    ("stock_movements", [("cafe_id", 1), ("ref.order_id", 1)], {}),
    ("stock_movements", [("cafe_id", 1), ("kind", 1), ("at", -1)], {}),
    ("orders", [("cafe_id", 1), ("updated_at", -1)], {}),
    # Loyalty (M8): one account and one referral code per guest per restaurant; the points ledger; OTPs expire.
    ("loyalty_accounts", [("cafe_id", 1), ("phone", 1)], {"unique": True}),
    ("loyalty_accounts", [("cafe_id", 1), ("referral_code", 1)], {"unique": True}),
    ("loyalty_accounts", [("cafe_id", 1), ("balance", -1)], {}),
    ("loyalty_ledger", [("cafe_id", 1), ("key", 1)], {"unique": True}),
    ("loyalty_ledger", [("cafe_id", 1), ("phone", 1), ("at", -1)], {}),
    ("loyalty_ledger", [("cafe_id", 1), ("order_id", 1)], {}),
    ("loyalty_otps", [("cafe_id", 1), ("phone", 1)], {"unique": True}),
    ("loyalty_otps", [("expires_at", 1)], {"expireAfterSeconds": 0}),
    # Reservations (M9): one booking per client reference; a table is held by one booking per 15-minute step.
    ("reservations", [("cafe_id", 1), ("client_ref", 1)], {"unique": True}),
    ("reservations", [("cafe_id", 1), ("code", 1)], {"unique": True}),
    ("reservations", [("cafe_id", 1), ("start_at", 1)], {}),
    ("reservations", [("cafe_id", 1), ("phone", 1), ("status", 1)], {}),
    ("reservations", [("cafe_id", 1), ("status", 1), ("start_at", 1)], {}),
    ("reservation_locks", [("cafe_id", 1), ("table", 1), ("at", 1)], {"unique": True}),
    ("reservation_locks", [("cafe_id", 1), ("owner", 1)], {}),
    ("reservation_locks", [("cafe_id", 1), ("at", 1)], {}),
    ("reservation_locks", [("expires_at", 1)], {"expireAfterSeconds": 0}),
    ("waitlist", [("cafe_id", 1), ("client_ref", 1)], {"unique": True}),
    ("waitlist", [("cafe_id", 1), ("status", 1), ("joined_at", 1)], {}),
    # Screens (M15): pairing codes expire; a device is found by its token's hash.
    ("screen_pairings", [("code", 1)], {"unique": True}),
    ("screen_pairings", [("poll_hash", 1)], {"unique": True}),
    ("screen_pairings", [("expires_at", 1)], {"expireAfterSeconds": 0}),
    ("screens", [("token_hash", 1)], {"unique": True}),
    ("screens", [("cafe_id", 1), ("revoked", 1)], {}),
    ("orders", [("cafe_id", 1), ("created_at", -1), ("token_no", 1)], {}),
    # Expenses (M17): one expense per client reference (recurring ones per template and period), by month.
    ("expense_categories", [("cafe_id", 1), ("name_lower", 1)], {"unique": True}),
    ("expenses", [("cafe_id", 1), ("client_ref", 1)], {"unique": True}),
    ("expenses", [("cafe_id", 1), ("month", 1), ("date", -1)], {}),
    ("expenses", [("cafe_id", 1), ("created_by.id", 1), ("month", 1)], {}),
    ("recurring_expenses", [("cafe_id", 1), ("active", 1)], {}),
    ("stock_movements", [("cafe_id", 1), ("at", 1), ("kind", 1)], {}),
    # Staff activity (8.3): a restaurant's audit trail by time.
    ("audit_logs", [("cafe_id", 1), ("created_at", -1)], {}),
    # Purchasing (M5b): vendor names, receipts and payments once per client reference, the vendor ledger.
    ("vendors", [("cafe_id", 1), ("name_lower", 1)], {"unique": True}),
    ("purchase_orders", [("cafe_id", 1), ("status", 1), ("_id", -1)], {}),
    ("purchase_orders", [("cafe_id", 1), ("client_ref", 1)], {"unique": True, "partialFilterExpression": {"client_ref": _STRING}}),
    ("goods_receipts", [("cafe_id", 1), ("client_ref", 1)], {"unique": True}),
    ("goods_receipts", [("cafe_id", 1), ("po_id", 1)], {}),
    ("goods_receipts", [("cafe_id", 1), ("received_at", -1)], {}),
    ("vendor_ledger", [("cafe_id", 1), ("key", 1)], {"unique": True}),
    ("vendor_ledger", [("cafe_id", 1), ("vendor_id", 1), ("at", -1)], {}),
    # Aggregator hub: one webhook address per restaurant and channel; each platform message saved once; and one order per
    # platform order id (the guard against a doubled order even when two workers race).
    ("hub_channels", [("cafe_id", 1), ("channel", 1)], {"unique": True}),
    ("hub_channels", [("channel", 1), ("webhook_key", 1)], {"unique": True, "partialFilterExpression": {"webhook_key": _STRING}}),
    ("hub_inbound", [("cafe_id", 1), ("channel", 1), ("external_id", 1), ("kind", 1)], {"unique": True}),
    ("hub_inbound", [("cafe_id", 1), ("received_at", -1)], {}),
    ("hub_outbound_log", [("cafe_id", 1), ("at", -1)], {}),
    ("hub_menu_published", [("cafe_id", 1), ("channel", 1)], {"unique": True}),
    ("hub_stock_state", [("cafe_id", 1), ("channel", 1)], {"unique": True}),
    ("customer_addresses", [("cafe_id", 1), ("phone", 1)], {}),
    ("hub_payouts", [("cafe_id", 1), ("imported_at", -1)], {}),
    ("riders", [("token_hash", 1)], {"unique": True}),
    ("riders", [("cafe_id", 1), ("active", 1)], {}),
    ("orders", [("cafe_id", 1), ("delivery.rider_id", 1), ("order_status", 1)], {}),
    ("orders", [("cafe_id", 1), ("channel.key", 1), ("channel.external_id", 1)],
     {"unique": True, "partialFilterExpression": {"channel.key": _STRING}, "name": "orders_one_per_channel_order"}),
    # Job queue (app/core/jobs.py): due jobs oldest first, expired leases, one job per dedupe key, succeeded jobs kept
    # 7 days; dead jobs kept until replayed or discarded.
    ("jobs", [("status", 1), ("run_at", 1)], {}),
    ("jobs", [("status", 1), ("lease_until", 1)], {}),
    ("jobs", [("dedupe_key", 1)], {"unique": True, "partialFilterExpression": {"dedupe_key": _STRING}}),
    ("jobs", [("type", 1), ("status", 1)], {}),
    ("jobs", [("finished_at", 1)], {"expireAfterSeconds": 7 * 24 * 3600, "partialFilterExpression": {"status": "succeeded"},
                                    "name": "jobs_succeeded_ttl"}),
    ("dead_jobs", [("died_at", -1)], {}),
    ("dead_jobs", [("type", 1), ("died_at", -1)], {}),
    # Background-loop leases (app/core/leases.py) are keyed by _id: no extra index.
    # Daily summary deliveries: one per restaurant and day, claimed before sending.
    ("brief_deliveries", [("cafe_id", 1), ("date", 1)], {"unique": True}),
]


def _default_index_name(keys: List[Tuple[str, int]]) -> str:
    return "_".join(f"{field}_{direction}" for field, direction in keys)


async def _ensure_index(database: AsyncIOMotorDatabase, spec: IndexSpec) -> None:
    collection, keys, options = spec
    try:
        await database[collection].create_index(keys, **options)
    except OperationFailure as exc:
        # 85 = IndexOptionsConflict, 86 = IndexKeySpecsConflict: an older definition exists with
        # different options (e.g. the previous sparse unique index). Rebuild it with the new options.
        if exc.code in (85, 86):
            name = options.get("name") or _default_index_name(keys)
            logger.warning(f"Rebuilding index {collection}.{name} with updated options")
            try:
                await database[collection].drop_index(name)
                await database[collection].create_index(keys, **options)
            except Exception as rebuild_exc:
                logger.error(f"Could not rebuild index {collection}.{name}: {rebuild_exc}")
        else:
            logger.error(f"Index creation failed for {collection} {keys}: {exc}")
    except Exception as exc:
        logger.warning(f"Index creation skipped for {collection} {keys}: {exc}")


async def init_db_indexes(database: AsyncIOMotorDatabase) -> None:
    """Creates indexes (each isolated, so one failure never blocks the rest) and seeds platform data."""
    for spec in INDEX_SPECS:
        await _ensure_index(database, spec)
    logger.info("MongoDB index verification finished.")
    # Seeding is idempotent; retry so a brief network blip at boot doesn't leave the platform without its
    # admin, plans and settings until the next restart.
    for attempt, delay in enumerate((0, 5, 15, 30), start=1):
        if delay:
            await asyncio.sleep(delay)
        try:
            await seed_initial_data(database)
            return
        except Exception as exc:
            logger.error(f"Initial data seeding failed (attempt {attempt}/4): {exc}")


async def seed_initial_data(database: AsyncIOMotorDatabase) -> None:
    """Seeds the platform admin, subscription plans and global settings if they are missing."""
    from app.modules.auth_tenancy.security import hash_password
    from app.modules.platform.service import (
        DEFAULT_PLANS,
        DEFAULT_SETTINGS,
        LEGACY_PLAN_COPY,
        PLATFORM_SETTINGS_ID,
    )

    now = datetime.now(timezone.utc)

    for plan in DEFAULT_PLANS:
        await database.plans.update_one({"_id": plan["_id"]}, {"$setOnInsert": plan}, upsert=True)
        # Plan cards still on the first wording get the current one, field by field (admin edits are kept).
        for field, old in LEGACY_PLAN_COPY.get(plan["_id"], {}).items():
            await database.plans.update_one({"_id": plan["_id"], field: old}, {"$set": {field: plan[field]}})
    await database.platform_settings.update_one(
        {"_id": PLATFORM_SETTINGS_ID}, {"$setOnInsert": dict(DEFAULT_SETTINGS)}, upsert=True
    )
    # The product is now HelloTable; carry over a platform name still on the old default.
    await database.platform_settings.update_one(
        {"_id": PLATFORM_SETTINGS_ID, "platform_name": "Cafe AI Platform Hub"},
        {"$set": {"platform_name": DEFAULT_SETTINGS["platform_name"]}},
    )

    await _secure_existing_admins(database)
    if await database.staff_users.find_one({"role": "platform_admin"}):
        return

    email = (settings.ADMIN_SEED_EMAIL or "").strip().lower()
    password = settings.ADMIN_SEED_PASSWORD or ""
    if not email or not password:
        if settings.is_production:
            logger.warning(
                "No platform admin exists. Set ADMIN_SEED_EMAIL and ADMIN_SEED_PASSWORD and restart to create one."
            )
            return
        email, password = "admin@cafeai.com", "adminpassword123"
        logger.warning("Development mode: seeding default platform admin admin@cafeai.com (set ADMIN_SEED_* to change).")

    await database.staff_users.insert_one({
        "email": email,
        "name": settings.ADMIN_SEED_NAME,
        "hashed_password": hash_password(password),
        "role": "platform_admin",
        "admin_role": "super_admin",
        "cafe_id": "platform_admin",
        "is_active": True,
        # A seeded password sits in a config file or in this code: it has to be replaced at first sign-in.
        "must_change_password": True,
        "mfa_enabled": False,
        "token_version": 0,
        "created_at": now,
    })
    logger.info(f"Platform admin created: {email} (must choose a new password at first sign-in)")


async def _secure_existing_admins(database: AsyncIOMotorDatabase) -> None:
    """
    Brings admins made before roles and 2FA existed up to date: they become super admins, logins issued
    before this change end (they sign in again, now with 2FA), and one still on a known default or seeded
    password must replace it before doing anything else.
    """
    from app.modules.admin_security.service import KNOWN_DEFAULT_PASSWORDS
    from app.modules.auth_tenancy.security import verify_password

    await database.staff_users.update_many(
        {"role": "platform_admin", "admin_role": {"$exists": False}}, {"$set": {"admin_role": "super_admin"}}
    )
    await database.staff_users.update_many(
        {"role": "platform_admin", "token_version": {"$exists": False}}, {"$set": {"token_version": 1}}
    )
    weak = set(KNOWN_DEFAULT_PASSWORDS) | ({settings.ADMIN_SEED_PASSWORD} if settings.ADMIN_SEED_PASSWORD else set())
    async for admin in database.staff_users.find(
        {"role": "platform_admin", "password_changed_at": {"$exists": False}, "must_change_password": {"$ne": True}},
        {"hashed_password": 1, "email": 1},
    ):
        if any(verify_password(p, admin.get("hashed_password") or "") for p in weak):
            await database.staff_users.update_one({"_id": admin["_id"]}, {"$set": {"must_change_password": True}})
            logger.warning(
                f"Platform admin {admin['email']} still uses a default password: it must be changed at the next sign-in."
            )
