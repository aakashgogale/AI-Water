"""
Leases: each background loop runs on exactly one server at a time, and another server takes over when it stops.
"""
import asyncio
from datetime import timedelta

import pytest

from app.core import leases
from app.timeutil import utcnow


async def _until(condition, timeout: float = 5.0) -> None:
    """Waits for `condition()` (polling), so a slow, busy test machine cannot fail these tests by timing alone."""
    deadline = asyncio.get_running_loop().time() + timeout
    while not condition():
        assert asyncio.get_running_loop().time() < deadline, "condition not reached in time"
        await asyncio.sleep(0.05)


@pytest.mark.asyncio
async def test_one_holder_at_a_time_and_takeover_after_expiry(async_db):
    assert await leases.acquire(async_db, "sweeper", 30, holder="server-a")
    assert not await leases.acquire(async_db, "sweeper", 30, holder="server-b")
    assert await leases.acquire(async_db, "sweeper", 30, holder="server-a")  # renewal
    # server-a stops renewing: once the lease has expired, server-b takes it.
    await async_db.leases.update_one({"_id": "sweeper"}, {"$set": {"expires_at": utcnow() - timedelta(seconds=1)}})
    assert await leases.acquire(async_db, "sweeper", 30, holder="server-b")
    assert not await leases.acquire(async_db, "sweeper", 30, holder="server-a")
    # Releasing hands it over at once.
    await leases.release(async_db, "sweeper", holder="server-b")
    assert await leases.acquire(async_db, "sweeper", 30, holder="server-a")
    [row] = await leases.holders(async_db)
    assert row["holder"] == "server-a" and row["expires_at"] > utcnow()


@pytest.mark.asyncio
async def test_two_servers_run_the_loop_on_only_one_of_them(async_db):
    ran = {"server-a": 0, "server-b": 0}

    def loop_for(holder):
        async def loop():
            while True:
                ran[holder] += 1
                await asyncio.sleep(0.05)
        return loop

    tasks = [asyncio.create_task(leases.run_singleton(async_db, "relay", loop_for(h), ttl_seconds=3, wait_seconds=0.1, holder=h))
             for h in ran]
    await _until(lambda: ran["server-a"] or ran["server-b"])
    await asyncio.sleep(0.5)  # give the other server several chances to (wrongly) start it too
    assert (ran["server-a"] > 0) != (ran["server-b"] > 0), ran  # exactly one of them ran it
    winner = "server-a" if ran["server-a"] else "server-b"
    loser = "server-b" if winner == "server-a" else "server-a"

    # The winner shuts down (deploy): it releases the lease and the other server picks the loop up.
    winner_task = tasks[list(ran).index(winner)]
    winner_task.cancel()
    await asyncio.gather(winner_task, return_exceptions=True)
    await _until(lambda: ran[loser] > 0)
    tasks[list(ran).index(loser)].cancel()
    await asyncio.gather(*tasks, return_exceptions=True)


@pytest.mark.asyncio
async def test_a_server_that_loses_its_lease_stops_its_loop(async_db):
    running = asyncio.Event()
    cancelled = asyncio.Event()

    async def loop():
        running.set()
        try:
            await asyncio.sleep(3600)
        except asyncio.CancelledError:
            cancelled.set()
            raise

    task = asyncio.create_task(leases.run_singleton(async_db, "monitor", loop, ttl_seconds=3, wait_seconds=0.1, holder="server-a"))
    await asyncio.wait_for(running.wait(), 2)
    # Another server took the lease (e.g. this one was paused past the expiry): this loop must stop at once.
    await async_db.leases.update_one({"_id": "monitor"}, {"$set": {"holder": "server-b", "expires_at": utcnow() + timedelta(seconds=60)}})
    await asyncio.wait_for(cancelled.wait(), 3)
    task.cancel()
    await asyncio.gather(task, return_exceptions=True)
    assert (await async_db.leases.find_one({"_id": "monitor"}))["holder"] == "server-b"  # never released another's lease


@pytest.mark.asyncio
async def test_a_crashing_loop_still_shows_as_stopped_and_frees_its_lease(async_db):
    async def loop():
        raise RuntimeError("boom")

    with pytest.raises(RuntimeError, match="boom"):
        await leases.run_singleton(async_db, "billing", loop, ttl_seconds=3, wait_seconds=0.1, holder="server-a")
    assert await leases.acquire(async_db, "billing", 30, holder="server-b")  # free for another server
