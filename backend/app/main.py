import asyncio
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from app.config import settings
from app.database import close_mongodb_connection, connect_to_mongodb, get_database, init_db_indexes
from app.logging import logger, request_id_ctx, setup_logging
from app.modules.admin.panel_router import router as admin_panel_router
from app.modules.admin.router import router as admin_router
from app.modules.admin_security.router import router as admin_security_router
from app.modules.billing.router import router as billing_router
from app.modules.money.router import router as money_router
from app.modules.health.errors import init_sentry, record_exception
from app.modules.health.monitor import register_task, run_monitor
from app.modules.health.router import router as health_router
from app.modules.restaurant_health.router import router as restaurant_health_router
from app.modules.support.router import router as support_router
from app.modules.announcements.router import router as announcements_router
from app.modules.announcements.service import run_scheduler as run_announcement_scheduler
from app.modules.privacy.router import router as privacy_router
from app.modules.privacy.service import run_retention_daily
from app.modules.billing.service import run_billing_sweeper
from app.modules.ai_waiter.router import router as ai_waiter_router
from app.modules.auth_tenancy.router import router as auth_router
from app.modules.briefs.router import router as briefs_router
from app.modules.briefs.scheduler import run_brief_scheduler
from app.modules.campaigns.router import router as campaigns_router
from app.modules.campaigns.service import run_campaign_dispatcher
from app.modules.feedback.router import router as feedback_router
from app.modules.dayclose.router import router as dayclose_router
from app.modules.menu_health.router import router as menu_health_router
from app.modules.pos.router import router as pos_router
from app.modules.printing import service as printing_service
from app.modules.printing.router import agent_router as print_agent_router, router as printing_router
from app.modules.menu.stock_router import router as stock_router
from app.modules.floor.router import public_router as guest_table_bill_router, router as floor_router
from app.modules.push.router import router as push_router
from app.modules.push.guest import router as guest_push_router
from app.modules.growth.router import router as growth_router
from app.modules.bills.router import router as bills_router
from app.modules.cafes.router import router as cafes_router
from app.modules.cart.router import router as cart_router
from app.modules.group_orders.router import router as group_orders_router
from app.modules.customers.router import router as customers_router
from app.modules.menu.router import router as menu_router
from app.modules.menu_import.router import router as menu_import_router
from app.modules.orders.router import router as orders_router
from app.modules.flags.router import router as flags_router
from app.modules.kds.router import router as kds_router
from app.modules.inventory.router import router as inventory_router
from app.modules.inventory.purchasing_router import router as purchasing_router
from app.modules.inventory import service as inventory_service
from app.modules.loyalty.router import public_router as loyalty_public_router, router as loyalty_router
from app.modules.loyalty import service as loyalty_service
from app.modules.reservations.router import public_router as reservations_public_router, router as reservations_router
from app.modules.reservations import service as reservations_service
from app.modules.expenses.router import router as expenses_router
from app.modules.staff_activity.router import router as staff_activity_router
from app.modules.bills.format_router import router as bill_format_router
from app.modules.expenses import service as expenses_service
from app.modules.screens.router import device_router as screens_device_router, public_router as screens_public_router, router as screens_router
from app.modules.orders.sweeper import run_sweeper
from app.modules.platform.router import router as platform_router
from app.modules.realtime.event_bus import EventBus
from app.modules.realtime import outbox as order_outbox
from app.modules.realtime.router import get_ws_hub, router as realtime_router
from app.modules.staff_calls.router import public_router as public_staff_calls_router
from app.modules.staff_calls.router import router as staff_calls_router
from app.modules.uploads.router import check_storage, router as uploads_router

UPLOADS_DIR = Path("uploads").resolve()
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)


@asynccontextmanager
async def lifespan(app: FastAPI):
    setup_logging(debug=settings.DEBUG)
    logger.info(f"Starting HelloTable backend ({settings.ENVIRONMENT})")
    init_sentry(settings.SENTRY_DSN, settings.ENVIRONMENT)
    db = await connect_to_mongodb()
    await init_db_indexes(db)
    # Says in the log where uploads go, and names a wrong R2 bucket before the first upload fails.
    await asyncio.to_thread(check_storage)

    background = [
        asyncio.create_task(run_sweeper(db), name="unpaid-order-sweeper"),
        asyncio.create_task(run_billing_sweeper(db), name="billing-sweeper"),
        asyncio.create_task(get_ws_hub().tail_event_store(db), name="realtime-event-tail"),
        asyncio.create_task(run_brief_scheduler(db), name="daily-summary-scheduler"),
        asyncio.create_task(run_monitor(db), name="health-monitor"),
        asyncio.create_task(run_announcement_scheduler(db), name="announcement-scheduler"),
        asyncio.create_task(run_retention_daily(db), name="privacy-retention"),
        asyncio.create_task(run_campaign_dispatcher(db), name="campaign-dispatcher"),
        asyncio.create_task(printing_service.run_print_sweeper(db), name="kot-print-sweeper"),
        # Advanced inventory: brings orders' stock deductions up to date if an event was missed.
        asyncio.create_task(inventory_service.run_sweeper(db), name="inventory-sweeper"),
        # Loyalty: points for orders whose event was missed, and points lapsing after the restaurant's limit.
        asyncio.create_task(loyalty_service.run_sweeper(db), name="loyalty-sweeper"),
        # Reservations: confirmations and reminders on WhatsApp, no-shows, finished tables, stale waitlist entries.
        asyncio.create_task(reservations_service.run_sweeper(db), name="reservations-sweeper"),
        # Expenses: each recurring expense (rent, salaries ...) is created once when its month or week arrives.
        asyncio.create_task(expenses_service.run_sweeper(db), name="recurring-expenses"),
        # Publishes kitchen events left on orders by a request that stopped before publishing them.
        asyncio.create_task(order_outbox.run_relay(db), name="order-outbox-relay"),
    ]
    # KOTs print when an order reaches the kitchen (in-process: exactly once per published event).
    EventBus(db).subscribe(printing_service.on_domain_event)
    # Advanced inventory: an order change updates its stock deduction (idempotent; the sweeper is the safety net).
    EventBus(db).subscribe(inventory_service.on_domain_event)
    EventBus(db).subscribe(loyalty_service.on_domain_event)
    for task in background:
        register_task(task.get_name(), task)  # the health page alerts if one of these stops
    try:
        yield
    finally:
        for task in background:
            task.cancel()
        await asyncio.gather(*background, return_exceptions=True)
        logger.info("Shutting down HelloTable backend")
        await close_mongodb_connection()


app = FastAPI(
    title="HelloTable Ordering Service API",
    description="Multi-tenant B2B QR and AI Waiter ordering service for local cafes in India",
    version="1.1.0",
    lifespan=lifespan,
    docs_url=None if settings.is_production else "/docs",
    redoc_url=None if settings.is_production else "/redoc",
    openapi_url=None if settings.is_production else "/openapi.json",
)

# Auth is bearer-token based (no cookies), so credentials are not needed and a wildcard origin is safe in development.
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list or ["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Total-Count", "X-Request-ID", "Retry-After", "X-Plan-Limit", "X-Upgrade-Plan"],
)


@app.middleware("http")
async def request_context(request: Request, call_next):
    request_id = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
    request_id_ctx.set(request_id)
    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    if request.url.path.startswith("/v1"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.error(f"Unhandled server error on {request.method} {request.url.path}: {exc}", exc_info=True)
    try:
        route = request.scope.get("route")
        await record_exception(get_database(), exc, path=getattr(route, "path", None) or request.url.path, method=request.method)
    except Exception:  # never let error tracking hide the original error
        pass
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "An internal server error occurred. Please try again later."},
    )


@app.get("/health", tags=["Health"])
async def health_check():
    return {"status": "healthy", "service": "hellotable"}


@app.get("/ready", tags=["Health"])
async def readiness_check():
    """Readiness reflects real dependencies: the database must answer a ping."""
    try:
        await get_database().command("ping")
    except Exception as exc:
        logger.warning(f"Readiness check failed: {exc}")
        return JSONResponse(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, content={"status": "unavailable"})
    return {"status": "ready"}


app.include_router(auth_router)
app.include_router(cafes_router)
app.include_router(menu_router)
app.include_router(menu_import_router)
app.include_router(cart_router)
app.include_router(group_orders_router)
app.include_router(customers_router)
app.include_router(orders_router)
app.include_router(bills_router)
app.include_router(ai_waiter_router)
app.include_router(realtime_router)
app.include_router(admin_router)
app.include_router(admin_security_router)
app.include_router(billing_router)
app.include_router(money_router)
app.include_router(health_router)
app.include_router(flags_router)
app.include_router(kds_router)
app.include_router(inventory_router)
app.include_router(purchasing_router)
app.include_router(loyalty_router)
app.include_router(loyalty_public_router)
app.include_router(reservations_router)
app.include_router(reservations_public_router)
app.include_router(screens_router)
app.include_router(screens_public_router)
app.include_router(screens_device_router)
app.include_router(expenses_router)
app.include_router(staff_activity_router)
app.include_router(bill_format_router)
app.include_router(restaurant_health_router)
app.include_router(support_router)
app.include_router(announcements_router)
app.include_router(privacy_router)
app.include_router(admin_panel_router)
app.include_router(platform_router)
app.include_router(staff_calls_router)
app.include_router(public_staff_calls_router)
app.include_router(uploads_router)
app.include_router(growth_router)
app.include_router(feedback_router)
app.include_router(briefs_router)
app.include_router(dayclose_router)
app.include_router(menu_health_router)
app.include_router(pos_router)
app.include_router(stock_router)
app.include_router(floor_router)
app.include_router(guest_table_bill_router)
app.include_router(push_router)
app.include_router(guest_push_router)
app.include_router(campaigns_router)
app.include_router(printing_router)
app.include_router(print_agent_router)

app.mount("/uploads", StaticFiles(directory=str(UPLOADS_DIR)), name="uploads")
