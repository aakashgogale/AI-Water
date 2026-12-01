"""
The job queue: work that calls the outside world (push alerts, WhatsApp, PrintNode, later aggregators, PetPooja, GST)
runs here instead of inside a request, so a slow or failing provider never holds up a guest, and nothing is lost when
a server restarts.

    jobs:      {_id, type, cafe_id, payload, status: queued|running|succeeded, attempts, max_attempts, run_at,
                lease_until, worker, last_error, dedupe_key, created_at, updated_at, finished_at}
    dead_jobs: a job that used up its retries (or failed permanently), kept for inspection and replay

* enqueue() can take a transaction session, so a job is saved together with the business change that caused it
  (the outbox); transactions themselves stay off until switched on (app/core/tx.py).
* A dedupe_key makes enqueuing the same work twice a no-op (e.g. one push per published event).
* Workers claim a job with one compare-and-set and hold it under a lease; a worker that dies mid-job leaves an
  expired lease and another worker picks the job up again (handlers must therefore be safe to run twice).
* Failures retry with exponential backoff plus jitter; after max_attempts the job moves to dead_jobs.
* A job whose provider's circuit breaker is open is put back without using up an attempt.
* Succeeded jobs are deleted by MongoDB after 7 days; dead jobs are kept until an admin replays or discards them.
"""
import asyncio
import random
import socket
import os
import uuid
from dataclasses import dataclass
from datetime import timedelta
from typing import Any, Awaitable, Callable, Dict, List, Optional

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.core.breaker import breaker
from app.logging import logger
from app.timeutil import utcnow

WORKER_ID = f"{socket.gethostname()}:{os.getpid()}:{uuid.uuid4().hex[:6]}"
POLL_SECONDS = 1.0
LEASE_GRACE_SECONDS = 30
SUCCEEDED_KEEP_SECONDS = 7 * 24 * 3600


class PermanentError(Exception):
    """The job can never succeed (bad payload, deleted order): goes to dead_jobs without further retries."""


class RetryLater(Exception):
    """Try again after `seconds` without counting this as a failed attempt (e.g. a provider asked us to wait)."""

    def __init__(self, seconds: float, reason: str = ""):
        super().__init__(reason or f"retry in {seconds:.0f}s")
        self.seconds = seconds


@dataclass
class Handler:
    fn: Callable[[Any, Dict[str, Any]], Awaitable[Any]]
    max_attempts: int = 6
    timeout_seconds: float = 30.0
    provider: Optional[str] = None  # circuit breaker name
    base_delay_seconds: float = 5.0
    max_delay_seconds: float = 900.0


_handlers: Dict[str, Handler] = {}
_wakeup: Optional[asyncio.Event] = None


def register(job_type: str, fn, **options) -> None:
    """Registers the function that runs jobs of this type: `await fn(db, job)`."""
    _handlers[job_type] = Handler(fn=fn, **options)


def handler_for(job_type: str) -> Optional[Handler]:
    return _handlers.get(job_type)


def backoff_seconds(attempt: int, base: float, cap: float) -> float:
    """Exponential backoff with jitter: about base, 2x, 4x ... (capped), randomised by half so retries spread out."""
    ceiling = min(cap, base * (2 ** max(0, attempt - 1)))
    return ceiling / 2 + random.uniform(0, ceiling / 2)


async def enqueue(
    db,
    job_type: str,
    payload: Dict[str, Any],
    *,
    cafe_id: Optional[str] = None,
    run_at=None,
    dedupe_key: Optional[str] = None,
    max_attempts: Optional[int] = None,
    session=None,
) -> str:
    """Saves a job (in `session`'s transaction when given). Returns its id; with a dedupe_key seen before, the old id."""
    handler = _handlers.get(job_type)
    now = utcnow()
    doc = {
        "_id": ObjectId(),
        "type": job_type,
        "cafe_id": cafe_id,
        "payload": payload,
        "status": "queued",
        "attempts": 0,
        "max_attempts": max_attempts or (handler.max_attempts if handler else 6),
        "run_at": run_at or now,
        "created_at": now,
        "updated_at": now,
    }
    if dedupe_key:
        doc["dedupe_key"] = dedupe_key
    try:
        await db.jobs.insert_one(doc, session=session)
    except DuplicateKeyError:
        if not dedupe_key:
            raise
        existing = await db.jobs.find_one({"dedupe_key": dedupe_key}, {"_id": 1}, session=session)
        return str(existing["_id"]) if existing else ""
    if _wakeup is not None:
        _wakeup.set()  # a worker in this process starts it right away
    return str(doc["_id"])


async def claim(db, worker: str = WORKER_ID) -> Optional[Dict[str, Any]]:
    """Takes the next due job (or one whose worker died), under a lease. One compare-and-set: never two workers."""
    now = utcnow()
    return await db.jobs.find_one_and_update(
        {"$or": [
            {"status": "queued", "run_at": {"$lte": now}},
            {"status": "running", "lease_until": {"$lt": now}},
        ]},
        {"$set": {"status": "running", "worker": worker, "updated_at": now,
                  "lease_until": now + timedelta(seconds=LEASE_GRACE_SECONDS)},
         "$inc": {"attempts": 1}},
        sort=[("run_at", 1)],
        return_document=ReturnDocument.AFTER,
    )


async def _bury(db, job: Dict[str, Any], error: str) -> None:
    """Moves a job to dead_jobs (same _id, so doing it twice after a crash is harmless)."""
    dead = {**job, "status": "dead", "last_error": error[:2000], "died_at": utcnow()}
    try:
        await db.dead_jobs.insert_one(dead)
    except DuplicateKeyError:
        pass
    await db.jobs.delete_one({"_id": job["_id"], "worker": job.get("worker")})
    logger.error(f"Job {job['type']} {job['_id']} moved to dead jobs after {job.get('attempts')} attempt(s): {error[:300]}")


async def run_one(db, job: Dict[str, Any]) -> str:
    """Runs a claimed job and records the outcome: succeeded, retry, deferred or dead."""
    handler = _handlers.get(job["type"])
    if handler is None:
        await _bury(db, job, f"No handler registered for job type '{job['type']}'")
        return "dead"
    owned = {"_id": job["_id"], "worker": job.get("worker"), "status": "running"}
    gate = breaker(handler.provider) if handler.provider else None
    if gate is not None and not gate.allow():
        # The provider is down: put the job back without using up an attempt.
        await db.jobs.update_one(owned, {"$set": {"status": "queued", "updated_at": utcnow(),
                                                  "run_at": utcnow() + timedelta(seconds=gate.retry_in())},
                                         "$inc": {"attempts": -1}})
        return "deferred"
    # The lease covers the handler's own timeout.
    await db.jobs.update_one(owned, {"$set": {"lease_until": utcnow() + timedelta(seconds=handler.timeout_seconds + LEASE_GRACE_SECONDS)}})
    try:
        await asyncio.wait_for(handler.fn(db, job), timeout=handler.timeout_seconds)
    except RetryLater as exc:
        if gate is not None:
            gate.failure()
        await db.jobs.update_one(owned, {"$set": {"status": "queued", "updated_at": utcnow(), "last_error": str(exc)[:2000],
                                                  "run_at": utcnow() + timedelta(seconds=max(1.0, exc.seconds))},
                                         "$inc": {"attempts": -1}})
        return "deferred"
    except PermanentError as exc:
        await _bury(db, job, f"PermanentError: {exc}")
        return "dead"
    except Exception as exc:  # includes timeouts
        if gate is not None:
            gate.failure()
        error = f"{type(exc).__name__}: {exc}" if str(exc) else type(exc).__name__
        if int(job.get("attempts") or 0) >= int(job.get("max_attempts") or handler.max_attempts):
            await _bury(db, job, error)
            return "dead"
        delay = backoff_seconds(int(job.get("attempts") or 1), handler.base_delay_seconds, handler.max_delay_seconds)
        await db.jobs.update_one(owned, {"$set": {"status": "queued", "last_error": error[:2000], "updated_at": utcnow(),
                                                  "run_at": utcnow() + timedelta(seconds=delay)}})
        logger.warning(f"Job {job['type']} {job['_id']} attempt {job.get('attempts')} failed, retrying in {delay:.0f}s: {error[:200]}")
        return "retry"
    if gate is not None:
        gate.success()
    now = utcnow()
    await db.jobs.update_one(owned, {"$set": {"status": "succeeded", "finished_at": now, "updated_at": now},
                                     "$unset": {"lease_until": ""}})
    return "succeeded"


async def _worker(db, number: int) -> None:
    worker = f"{WORKER_ID}#{number}"
    while True:
        try:
            job = await claim(db, worker)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning(f"Job worker could not claim a job: {exc}")
            job = None
        if job is None:
            try:
                await asyncio.wait_for(_wakeup.wait(), timeout=POLL_SECONDS)
            except asyncio.TimeoutError:
                pass
            _wakeup.clear()
            continue
        try:
            await run_one(db, job)
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # recording the outcome failed: the lease expires and the job is retried
            logger.error(f"Job {job.get('type')} {job.get('_id')} outcome not recorded: {exc}")


async def run_workers(db, concurrency: int = 4) -> None:
    """Runs `concurrency` workers in this process until cancelled. Safe to run in every server."""
    global _wakeup
    _wakeup = asyncio.Event()
    workers = [asyncio.create_task(_worker(db, n), name=f"job-worker-{n}") for n in range(max(1, concurrency))]
    try:
        await asyncio.gather(*workers)
    finally:
        for task in workers:
            task.cancel()
        await asyncio.gather(*workers, return_exceptions=True)


async def drain(db, limit: int = 200) -> int:
    """Runs due jobs in this process until none are left (tests, and one-off scripts). Returns how many ran."""
    ran = 0
    while ran < limit:
        job = await claim(db, f"{WORKER_ID}#drain")
        if job is None:
            break
        await run_one(db, job)
        ran += 1
    return ran


# --------------------------------------------------------------------------- inspecting and replaying (admin)

async def stats(db) -> Dict[str, Any]:
    now = utcnow()
    by_type: Dict[str, Dict[str, int]] = {}
    async for row in db.jobs.aggregate([{"$group": {"_id": {"type": "$type", "status": "$status"}, "n": {"$sum": 1}}}]):
        by_type.setdefault(row["_id"]["type"], {})[row["_id"]["status"]] = row["n"]
    oldest = await db.jobs.find({"status": "queued", "run_at": {"$lte": now}}).sort("run_at", 1).limit(1).to_list(1)
    return {
        "by_type": by_type,
        "oldest_waiting_seconds": int((now - oldest[0]["run_at"]).total_seconds()) if oldest else 0,
        "dead": await db.dead_jobs.count_documents({"discarded_at": {"$exists": False}, "replayed_at": {"$exists": False}}),
        "dead_last_15_min": await db.dead_jobs.count_documents({"died_at": {"$gte": now - timedelta(minutes=15)}}),
    }


async def replay(db, dead_id: str, actor: str) -> Optional[str]:
    """Puts a dead job back in the queue with fresh retries. Returns the new job id (None if not found or done)."""
    dead = await db.dead_jobs.find_one_and_update(
        {"_id": ObjectId(dead_id) if ObjectId.is_valid(dead_id) else dead_id,
         "replayed_at": {"$exists": False}, "discarded_at": {"$exists": False}},
        {"$set": {"replayed_at": utcnow(), "replayed_by": actor}},
    )
    if not dead:
        return None
    # A fresh id and no dedupe key: the original key may belong to a job that already ran.
    new_id = await enqueue(db, dead["type"], dead.get("payload") or {}, cafe_id=dead.get("cafe_id"))
    await db.dead_jobs.update_one({"_id": dead["_id"]}, {"$set": {"replayed_as": new_id}})
    return new_id


async def discard(db, dead_id: str, actor: str, reason: str) -> bool:
    """Marks a dead job as dealt with (kept for the record, never deleted)."""
    res = await db.dead_jobs.update_one(
        {"_id": ObjectId(dead_id) if ObjectId.is_valid(dead_id) else dead_id,
         "replayed_at": {"$exists": False}, "discarded_at": {"$exists": False}},
        {"$set": {"discarded_at": utcnow(), "discarded_by": actor, "discard_reason": reason[:300]}},
    )
    return bool(res.modified_count)


def reset_for_tests() -> None:
    global _wakeup
    _wakeup = None
