"""
Multi-document transactions, for writes that must happen together (a business change and the job or event it
causes: the outbox).

They stay OFF until production's database is confirmed to be a replica set (decision D8): with
TRANSACTIONS_ENABLED=false (the default) `run_in_transaction` simply runs the function without one, each write on its
own, exactly as the code behaves today. With it on, and the database able to, the function's writes commit together
or not at all, retried automatically on transient errors (the driver's with_transaction).
"""
from typing import Any, Awaitable, Callable, Optional

from app.config import settings
from app.logging import logger

_available: Optional[bool] = None


async def transactions_available(db) -> bool:
    """Whether this database can run transactions (a replica set or sharded cluster). Checked once per process."""
    global _available
    if _available is None:
        try:
            hello = await db.client.admin.command("hello")
            _available = bool(hello.get("setName") or hello.get("msg") == "isdbgrid")
        except Exception as exc:
            logger.warning(f"Could not check transaction support: {exc}")
            _available = False
    return _available


async def transactions_on(db) -> bool:
    return bool(settings.TRANSACTIONS_ENABLED) and await transactions_available(db)


async def run_in_transaction(db, fn: Callable[[Any], Awaitable[Any]]) -> Any:
    """
    Runs `fn(session)`: inside a transaction when they are switched on and supported, otherwise `fn(None)`.
    Every write in `fn` must pass `session=session` (None is accepted by the driver and means "no transaction").
    """
    if not await transactions_on(db):
        return await fn(None)
    async with await db.client.start_session() as session:
        return await session.with_transaction(fn)


def reset_cache() -> None:
    global _available
    _available = None
