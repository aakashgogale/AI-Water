"""
A process that runs only the backend's background loops (sweepers, schedulers, the health monitor, the outbox
relay), for when API servers run with RUN_BACKGROUND=none:

    python -m app.worker

Every loop holds a lease (app/core/leases.py), so running a worker next to API servers that still run them
(RUN_BACKGROUND=all), or two workers, is safe: each loop still runs on one process at a time.
"""
import asyncio
import signal

from app.background import start, stop
from app.config import settings
from app.database import close_mongodb_connection, connect_to_mongodb, init_db_indexes
from app.logging import logger, setup_logging
from app.modules.health.errors import init_sentry


async def main() -> None:
    setup_logging(debug=settings.DEBUG)
    init_sentry(settings.SENTRY_DSN, settings.ENVIRONMENT)
    db = await connect_to_mongodb()
    await init_db_indexes(db)
    tasks = start(db, singletons=True, realtime_tail=False)
    logger.info(f"HelloTable worker running {len(tasks)} background loop(s) ({settings.ENVIRONMENT})")
    stopping = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stopping.set)
        except NotImplementedError:  # Windows: Ctrl+C raises KeyboardInterrupt instead
            pass
    try:
        await stopping.wait()
    finally:
        await stop(tasks)
        await close_mongodb_connection()
        logger.info("HelloTable worker stopped")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
