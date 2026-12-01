"""
The job queue: work runs once, retries with backoff, ends up in dead jobs when it cannot succeed, survives a worker
dying, respects provider circuit breakers, and can be inspected and replayed by platform admins.
"""
import asyncio
from datetime import timedelta

import pytest

from app.core import breaker, jobs, tx
from app.timeutil import utcnow
from tests.conftest import bearer

calls = []


async def ok(db, job):
    calls.append(("ok", job["payload"]))


async def flaky(db, job):
    calls.append(("flaky", job["attempts"]))
    raise ConnectionError("provider timeout")


async def broken(db, job):
    raise jobs.PermanentError("order no longer exists")


async def slow(db, job):
    await asyncio.sleep(5)


async def wait_a_bit(db, job):
    raise jobs.RetryLater(120, "provider said slow down")


@pytest.fixture(autouse=True)
def handlers():
    calls.clear()
    breaker.reset_all()
    jobs.reset_for_tests()
    jobs.register("t.ok", ok)
    jobs.register("t.flaky", flaky, max_attempts=3, base_delay_seconds=10, max_delay_seconds=60)
    jobs.register("t.broken", broken)
    jobs.register("t.slow", slow, timeout_seconds=0.05, max_attempts=1)
    jobs.register("t.wait", wait_a_bit)
    jobs.register("t.provider", flaky, provider="partner", max_attempts=50, base_delay_seconds=0.001, max_delay_seconds=0.001)
    yield
    breaker.reset_all()
    jobs.reset_for_tests()


async def _due(db, job_id):
    """Makes a scheduled retry due now (instead of waiting for its backoff)."""
    from bson import ObjectId

    await db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": {"run_at": utcnow() - timedelta(seconds=1)}})


@pytest.mark.asyncio
async def test_a_job_runs_once_and_is_kept_as_succeeded(async_db):
    await jobs.enqueue(async_db, "t.ok", {"n": 1}, cafe_id="c1")
    assert await jobs.drain(async_db) == 1
    assert calls == [("ok", {"n": 1})]
    [job] = await async_db.jobs.find().to_list(5)
    assert job["status"] == "succeeded" and job["attempts"] == 1 and job["finished_at"]
    assert await jobs.drain(async_db) == 0  # nothing runs twice


@pytest.mark.asyncio
async def test_the_same_work_queued_twice_is_one_job(async_db):
    from app.database import INDEX_SPECS, _ensure_index

    for spec in INDEX_SPECS:
        if spec[0] == "jobs":
            await _ensure_index(async_db, spec)
    first = await jobs.enqueue(async_db, "t.ok", {"n": 1}, dedupe_key="push.staff:c1:41")
    again = await jobs.enqueue(async_db, "t.ok", {"n": 1}, dedupe_key="push.staff:c1:41")
    assert first == again and await async_db.jobs.count_documents({}) == 1


@pytest.mark.asyncio
async def test_failures_retry_with_backoff_then_go_to_dead_jobs(async_db):
    job_id = await jobs.enqueue(async_db, "t.flaky", {})
    await jobs.drain(async_db)
    job = await async_db.jobs.find_one()
    assert job["status"] == "queued" and job["attempts"] == 1 and "provider timeout" in job["last_error"]
    assert job["run_at"] > utcnow() + timedelta(seconds=4)  # waits (backoff) instead of retrying at once
    assert await jobs.drain(async_db) == 0  # not due yet
    for _ in range(2):
        await _due(async_db, job_id)
        await jobs.drain(async_db)
    assert await async_db.jobs.count_documents({}) == 0
    [dead] = await async_db.dead_jobs.find().to_list(5)
    assert dead["attempts"] == 3 and dead["type"] == "t.flaky" and "provider timeout" in dead["last_error"]
    assert [c for c in calls if c[0] == "flaky"] == [("flaky", 1), ("flaky", 2), ("flaky", 3)]


def test_backoff_grows_and_is_capped():
    for attempt, ceiling in ((1, 5), (2, 10), (3, 20), (10, 900)):
        for _ in range(50):
            delay = jobs.backoff_seconds(attempt, 5, 900)
            assert ceiling / 2 <= delay <= ceiling


@pytest.mark.asyncio
async def test_permanent_errors_timeouts_and_unknown_types_go_straight_to_dead_jobs(async_db):
    await jobs.enqueue(async_db, "t.broken", {})
    await jobs.enqueue(async_db, "t.slow", {})
    await jobs.enqueue(async_db, "t.nobody_handles_this", {})
    await jobs.drain(async_db)
    dead = {d["type"]: d for d in await async_db.dead_jobs.find().to_list(10)}
    assert "PermanentError" in dead["t.broken"]["last_error"] and dead["t.broken"]["attempts"] == 1
    assert "TimeoutError" in dead["t.slow"]["last_error"]
    assert "No handler" in dead["t.nobody_handles_this"]["last_error"]


@pytest.mark.asyncio
async def test_retry_later_does_not_use_up_an_attempt(async_db):
    await jobs.enqueue(async_db, "t.wait", {})
    await jobs.drain(async_db)
    job = await async_db.jobs.find_one()
    assert job["status"] == "queued" and job["attempts"] == 0 and job["run_at"] > utcnow() + timedelta(seconds=100)


@pytest.mark.asyncio
async def test_a_job_whose_worker_died_is_picked_up_again(async_db):
    await jobs.enqueue(async_db, "t.ok", {"n": 7})
    taken = await jobs.claim(async_db, "server-a#1")  # server-a takes it and then dies
    assert taken and await jobs.claim(async_db, "server-b#1") is None  # still leased
    await async_db.jobs.update_one({"_id": taken["_id"]}, {"$set": {"lease_until": utcnow() - timedelta(seconds=1)}})
    again = await jobs.claim(async_db, "server-b#1")
    assert again["_id"] == taken["_id"] and again["attempts"] == 2
    assert await jobs.run_one(async_db, again) == "succeeded"
    # server-a coming back late cannot overwrite the outcome: it no longer owns the job.
    assert await jobs.run_one(async_db, taken) in ("succeeded", "retry", "dead")
    assert (await async_db.jobs.find_one({"_id": taken["_id"]}))["status"] == "succeeded"


@pytest.mark.asyncio
async def test_an_open_circuit_breaker_puts_jobs_back_without_using_attempts(async_db):
    for _ in range(breaker.FAILURES_TO_OPEN):
        await jobs.enqueue(async_db, "t.provider", {})
    await jobs.drain(async_db)
    assert breaker.breaker("partner").state == "open"
    before = len(calls)
    await jobs.enqueue(async_db, "t.provider", {"late": True})
    await async_db.jobs.update_many({}, {"$set": {"run_at": utcnow() - timedelta(seconds=1)}})
    await jobs.drain(async_db)
    assert len(calls) == before  # the provider was left alone
    deferred = await async_db.jobs.find_one({"payload.late": True})
    assert deferred["attempts"] == 0 and deferred["run_at"] > utcnow()


@pytest.mark.asyncio
async def test_workers_pick_up_new_jobs_straight_away(async_db):
    task = asyncio.create_task(jobs.run_workers(async_db, concurrency=2))
    try:
        await asyncio.sleep(0.05)
        await jobs.enqueue(async_db, "t.ok", {"n": 9})
        for _ in range(40):
            if calls:
                break
            await asyncio.sleep(0.05)
        assert calls == [("ok", {"n": 9})]
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


@pytest.mark.asyncio
async def test_without_transactions_switched_on_writes_run_as_before(async_db, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "TRANSACTIONS_ENABLED", False)
    seen = []

    async def work(session):
        seen.append(session)
        await jobs.enqueue(async_db, "t.ok", {}, session=session)
        return "done"

    assert await tx.run_in_transaction(async_db, work) == "done"
    assert seen == [None] and await async_db.jobs.count_documents({}) == 1


@pytest.mark.asyncio
async def test_admins_inspect_replay_and_discard_dead_jobs(client, world):
    db, admin = world["db"], world["admin"]
    await jobs.enqueue(db, "t.broken", {"customer_phone": "9876543210", "order_id": "o1"})
    await jobs.enqueue(db, "t.broken", {"order_id": "o2"})
    await jobs.drain(db)

    stats = (await client.get("/v1/ops/jobs/stats", headers=bearer(admin))).json()
    assert stats["dead"] == 2 and stats["dead_last_15_min"] == 2
    listed = (await client.get("/v1/ops/dead-jobs", headers=bearer(admin))).json()["items"]
    assert len(listed) == 2
    masked = next(i for i in listed if i["payload"].get("order_id") == "o1")
    assert masked["payload"]["customer_phone"] == "•••"  # a guest's phone never shows on the jobs page

    replayed = await client.post(f"/v1/ops/dead-jobs/{masked['id']}/replay", headers=bearer(admin))
    assert replayed.status_code == 200
    assert await db.jobs.count_documents({"status": "queued", "payload.order_id": "o1"}) == 1
    assert (await client.post(f"/v1/ops/dead-jobs/{masked['id']}/replay", headers=bearer(admin))).status_code == 409

    other = next(i for i in listed if i["id"] != masked["id"])
    assert (await client.post(f"/v1/ops/dead-jobs/{other['id']}/discard", json={"reason": "order was refunded by hand"},
                              headers=bearer(admin))).status_code == 200
    assert await db.dead_jobs.count_documents({}) == 2  # kept for the record
    assert (await client.get("/v1/ops/dead-jobs", headers=bearer(admin))).json()["items"] == []
    actions = {a["action"] async for a in db.audit_logs.find({"action": {"$regex": "^ops\\."}})}
    assert actions == {"ops.job_replayed", "ops.job_discarded"}

    # Restaurant logins never see the platform's job queue.
    assert (await client.get("/v1/ops/jobs/stats", headers=bearer(world["owner_a"]))).status_code == 403


@pytest.mark.asyncio
async def test_failed_jobs_raise_a_platform_alert(world):
    from app.modules.health.monitor import evaluate

    db = world["db"]
    await jobs.enqueue(db, "t.broken", {})
    await jobs.drain(db)
    fired = await evaluate(db, {}, True, 5)
    assert any(a["key"] == "jobs.dead" for a in fired)
