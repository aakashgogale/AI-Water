"""
Leases: a background loop that must run on exactly one server at a time (sweepers, schedulers, the outbox relay)
holds a named lease in MongoDB. With one server nothing changes; with several, one runs each loop and, if that server
stops, another takes over once the lease expires (within LEASE_TTL_SECONDS).

    leases: {_id: "unpaid-order-sweeper", holder: "<host>:<pid>:<random>", expires_at, acquired_at, renewed_at}

Taking a lease is one compare-and-set (free, expired, or already ours), so two servers never both hold it. The holder
renews it every TTL/3; a holder that cannot renew stops its loop well before the lease expires, so the next holder
never overlaps with it. On shutdown the lease is released at once.
"""
import asyncio
import os
import socket
import uuid
from datetime import timedelta
from typing import Awaitable, Callable, Dict, List

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.logging import logger
from app.timeutil import utcnow

LEASE_TTL_SECONDS = 30
WAIT_SECONDS = 10  # how often a server without the lease checks whether it became free
HOLDER = f"{socket.gethostname()}:{os.getpid()}:{uuid.uuid4().hex[:8]}"


async def acquire(db, name: str, ttl_seconds: int = LEASE_TTL_SECONDS, holder: str = HOLDER) -> bool:
    """Takes or renews the lease. True when `holder` holds it until now + ttl; False when another holder does."""
    now = utcnow()
    try:
        before = await db.leases.find_one_and_update(
            {"_id": name, "$or": [{"holder": holder}, {"expires_at": {"$lt": now}}]},
            {"$set": {"holder": holder, "expires_at": now + timedelta(seconds=ttl_seconds), "renewed_at": now},
             "$setOnInsert": {"acquired_at": now}},
            upsert=True,
            return_document=ReturnDocument.BEFORE,
        )
    except DuplicateKeyError:
        return False  # the lease exists, belongs to someone else and has not expired
    if before is None or before.get("holder") != holder:
        await db.leases.update_one({"_id": name, "holder": holder}, {"$set": {"acquired_at": now}})
        logger.info(f"Lease '{name}' taken by {holder}")
    return True


async def release(db, name: str, holder: str = HOLDER) -> None:
    """Gives the lease up, so another server can take it at once instead of waiting for it to expire."""
    await db.leases.update_one({"_id": name, "holder": holder}, {"$set": {"expires_at": utcnow() - timedelta(seconds=1)}})


async def holders(db) -> List[Dict]:
    """Every lease with its holder and expiry (for the platform health page)."""
    return await db.leases.find({}).sort("_id", 1).to_list(length=200)


async def _try_acquire(db, name: str, ttl_seconds: int, holder: str) -> bool:
    try:
        return await acquire(db, name, ttl_seconds, holder)
    except asyncio.CancelledError:
        raise
    except Exception as exc:  # database unreachable: treat as not held (never run a loop we cannot vouch for)
        logger.warning(f"Lease '{name}' could not be checked: {exc}")
        return False


async def run_singleton(
    db,
    name: str,
    loop: Callable[[], Awaitable[None]],
    ttl_seconds: int = LEASE_TTL_SECONDS,
    wait_seconds: float = WAIT_SECONDS,
    holder: str = HOLDER,
) -> None:
    """
    Runs `loop()` (a coroutine that normally never returns) only while this server holds the lease `name`.
    Losing the lease cancels the loop here; this server then waits to take the lease again. A loop that crashes
    raises out of here exactly as it did before (the health page shows the task stopped).
    """
    renew_every = max(1.0, ttl_seconds / 3)
    try:
        while True:
            if not await _try_acquire(db, name, ttl_seconds, holder):
                await asyncio.sleep(wait_seconds)
                continue
            task = asyncio.create_task(loop(), name=f"{name}:work")
            try:
                while True:
                    done, _ = await asyncio.wait({task}, timeout=renew_every)
                    if done:
                        break
                    if not await _try_acquire(db, name, ttl_seconds, holder):
                        logger.warning(f"Lease '{name}' lost by {holder}; stopping its loop on this server")
                        break
            finally:
                if not task.done():
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
            if not task.cancelled():
                await release(db, name, holder)
                task.result()  # a crash propagates; a loop that simply ended (feature switched off) ends here too
                return
            await asyncio.sleep(wait_seconds)
    except asyncio.CancelledError:
        try:
            await asyncio.shield(release(db, name, holder))
        except Exception:
            pass
        raise
