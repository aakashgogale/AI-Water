import asyncio
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional
from motor.motor_asyncio import AsyncIOMotorDatabase
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError
from app.logging import logger

_PENDING_TASKS: set = set()
PUSH_EVENTS = {"order.created", "payment.submitted", "payment.after_close", "staff.called", "feedback.created", "menu.stock"}


class DomainEvent:
    def __init__(self, cafe_id: str, event_type: str, data: Dict[str, Any], seq: int = 0):
        self.cafe_id = cafe_id
        self.event_type = event_type
        self.data = data
        self.seq = seq
        self.created_at = datetime.now(timezone.utc)
        self.persisted = False  # stored in the event store (replayable on resume)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "type": self.event_type,
            "seq": self.seq,
            "cafe_id": self.cafe_id,
            "data": self.data,
            "created_at": self.created_at.isoformat(),
        }


class EventBus:
    # Shared by every EventBus instance in this process. Routers build a fresh bus per request, so
    # subscribers (the WebSocket hub) must live on the class or they would never see published events.
    _subscribers: List[Callable[[DomainEvent], Any]] = []

    def __init__(self, db: AsyncIOMotorDatabase):
        self.db = db

    def subscribe(self, callback: Callable[[DomainEvent], Any]) -> None:
        if callback not in EventBus._subscribers:
            EventBus._subscribers.append(callback)

    def unsubscribe(self, callback: Callable[[DomainEvent], Any]) -> None:
        if callback in EventBus._subscribers:
            EventBus._subscribers.remove(callback)

    async def _get_next_seq(self, cafe_id: str) -> int:
        counter = await self.db.counters.find_one_and_update(
            {"cafe_id": cafe_id, "key": "event_seq"},
            {"$inc": {"seq": 1}},
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        return counter.get("seq", 1)

    async def publish(
        self, cafe_id: str, event_type: str, data: Dict[str, Any], event_id: Optional[str] = None
    ) -> Optional[DomainEvent]:
        """
        Stores and fans out one event. `event_id` (an order outbox entry's id) makes publishing it again a no-op:
        the event store keeps ids unique, so a retried publish returns None and nothing is sent twice.
        """
        seq = await self._get_next_seq(cafe_id)
        event = DomainEvent(cafe_id=cafe_id, event_type=event_type, data=data, seq=seq)

        # 1. Authoritative persistence in event store for resume & replay
        event_doc = {
            "cafe_id": cafe_id,
            "seq": seq,
            "event_type": event_type,
            "data": data,
            "created_at": event.created_at,
        }
        if event_id:
            event_doc["event_id"] = event_id
        try:
            await self.db.events.insert_one(event_doc)
            event.persisted = True
        except DuplicateKeyError as e:
            if event_id and await self.db.events.find_one({"event_id": event_id}, {"_id": 1}):
                return None  # already published (its seq number is simply skipped; clients resume by "greater than")
            logger.error(f"Failed to persist event to store: {e}")
        except Exception as e:
            logger.error(f"Failed to persist event to store: {e}")

        # 2. Phone alerts: staff for events that need a person; guests who asked, when their order is being prepared
        #    or ready. Queued as jobs (never delays the request, survives restarts, retried if the push service is down).
        if event_type in PUSH_EVENTS:
            await self._alert("push.staff", cafe_id, event_type, data, seq)
        if event_type == "order.status_changed" and (data or {}).get("order_status") in ("preparing", "ready"):
            await self._alert("push.guest", cafe_id, event_type, data, seq)

        # 3. Local in-process fanout to active WebSocket connections
        for callback in list(EventBus._subscribers):
            try:
                res = callback(event)
                if asyncio.iscoroutine(res):
                    task = asyncio.create_task(res)
                    _PENDING_TASKS.add(task)  # hold a reference so the task cannot be garbage collected mid-flight
                    task.add_done_callback(_PENDING_TASKS.discard)
            except Exception as e:
                logger.warning(f"Error in event subscriber: {e}")

        return event

    async def _alert(self, job_type: str, cafe_id: str, event_type: str, data: Dict[str, Any], seq: int) -> None:
        """Queues a phone alert (one per event); without the queue, or if queuing fails, sends it in the background."""
        from app.config import settings

        if settings.JOBS_PUSH_ENABLED:
            try:
                from app.core import jobs

                await jobs.enqueue(self.db, job_type, {"cafe_id": cafe_id, "event_type": event_type, "data": data},
                                   cafe_id=cafe_id, dedupe_key=f"{job_type}:{cafe_id}:{seq}")
                return
            except Exception as exc:  # an alert must never break the request that caused it
                logger.warning(f"Could not queue {job_type} for {event_type}; sending it directly: {exc}")
        if job_type == "push.staff":
            from app.modules.push.service import notify  # local import: push -> config only, no cycle

            coro = notify(self.db, cafe_id, event_type, data)
        else:
            from app.modules.push.guest import notify_guest

            coro = notify_guest(self.db, cafe_id, data)
        task = asyncio.create_task(coro)
        _PENDING_TASKS.add(task)
        task.add_done_callback(_PENDING_TASKS.discard)

    async def get_events_after(self, cafe_id: str, after_seq: int, limit: int = 50) -> List[Dict[str, Any]]:
        cursor = self.db.events.find(
            {"cafe_id": cafe_id, "seq": {"$gt": after_seq}}
        ).sort("seq", 1).limit(limit)
        events = await cursor.to_list(length=limit)
        return [
            {
                "type": e["event_type"],
                "seq": e["seq"],
                "replay": True,
                "data": e["data"],
            }
            for e in events
        ]
