"""
Phone alerts sent through the job queue (app/core/jobs.py) instead of fire-and-forget tasks, so a restart or deploy
no longer drops them, and a push service that is down is retried later instead of silently lost.

  push.staff   the restaurant's phones (new order, payment to check, table call ...): retried when no phone could be
               reached because of network trouble; never re-sent to phones that already got it
  push.guest   the guest's phones when the order is being prepared / ready: once per stage (as before)

One job per published event (dedupe key from the event's sequence number), so an event seen twice alerts once.
"""
from typing import Any, Dict

from app.core import jobs
from app.modules.push import guest, service


async def _staff(db, job: Dict[str, Any]) -> None:
    p = job.get("payload") or {}
    found = service.message_for(p.get("event_type"), p.get("data") or {})
    if not found:
        return
    kind, note = found
    subs = await db.push_subscriptions.find({"cafe_id": p.get("cafe_id"), "kinds": kind}).to_list(length=200)
    if not subs:
        return
    result = await service.send_to(db, subs, note)
    if result.get("sent", 0) == 0 and result.get("failed", 0) > 0:
        raise RuntimeError(f"No phone reached ({result['failed']} failed)")  # retried with backoff


async def _guest(db, job: Dict[str, Any]) -> None:
    p = job.get("payload") or {}
    await guest.notify_guest(db, p.get("cafe_id"), p.get("data") or {})


jobs.register("push.staff", _staff, provider="webpush", max_attempts=5, timeout_seconds=30, base_delay_seconds=5, max_delay_seconds=300)
jobs.register("push.guest", _guest, provider="webpush", max_attempts=3, timeout_seconds=30)
