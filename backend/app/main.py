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
from app.modules.ai_waiter.router import router as ai_waiter_router
from app.modules.auth_tenancy.router import router as auth_router
from app.modules.briefs.router import router as briefs_router
from app.modules.briefs.scheduler import run_brief_scheduler
from app.modules.feedback.router import router as feedback_router
from app.modules.growth.router import router as growth_router
from app.modules.bills.router import router as bills_router
from app.modules.cafes.router import router as cafes_router
from app.modules.cart.router import router as cart_router
from app.modules.customers.router import router as customers_router
from app.modules.menu.router import router as menu_router
from app.modules.menu_import.router import router as menu_import_router
from app.modules.orders.router import router as orders_router
from app.modules.orders.sweeper import run_sweeper
from app.modules.platform.router import router as platform_router
from app.modules.realtime.router import get_ws_hub, router as realtime_router
from app.modules.staff_calls.router import public_router as public_staff_calls_router
from app.modules.staff_calls.router import router as staff_calls_router
from app.modules.uploads.router import check_storage, router as uploads_router

UPLOADS_DIR = Path("uploads")
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)


@asynccontextmanager
async def lifespan(app: FastAPI):
    setup_logging(debug=settings.DEBUG)
    logger.info(f"Starting Cafe AI Waiter backend ({settings.ENVIRONMENT})")
    db = await connect_to_mongodb()
    await init_db_indexes(db)
    # Says in the log where uploads go, and names a wrong R2 bucket before the first upload fails.
    await asyncio.to_thread(check_storage)

    background = [
        asyncio.create_task(run_sweeper(db), name="unpaid-order-sweeper"),
        asyncio.create_task(get_ws_hub().tail_event_store(db), name="realtime-event-tail"),
        asyncio.create_task(run_brief_scheduler(db), name="daily-summary-scheduler"),
    ]
    try:
        yield
    finally:
        for task in background:
            task.cancel()
        await asyncio.gather(*background, return_exceptions=True)
        logger.info("Shutting down Cafe AI Waiter backend")
        await close_mongodb_connection()


app = FastAPI(
    title="Cafe AI Waiter Ordering Service API",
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
    expose_headers=["X-Total-Count", "X-Request-ID", "Retry-After"],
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
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "An internal server error occurred. Please try again later."},
    )


@app.get("/health", tags=["Health"])
async def health_check():
    return {"status": "healthy", "service": "cafe-ai-waiter"}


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
app.include_router(customers_router)
app.include_router(orders_router)
app.include_router(bills_router)
app.include_router(ai_waiter_router)
app.include_router(realtime_router)
app.include_router(admin_router)
app.include_router(admin_panel_router)
app.include_router(platform_router)
app.include_router(staff_calls_router)
app.include_router(public_staff_calls_router)
app.include_router(uploads_router)
app.include_router(growth_router)
app.include_router(feedback_router)
app.include_router(briefs_router)

app.mount("/uploads", StaticFiles(directory=str(UPLOADS_DIR)), name="uploads")
