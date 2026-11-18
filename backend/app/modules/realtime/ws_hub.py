import asyncio
import json
from collections import OrderedDict
from typing import Any, Dict, List, Optional, Set, Tuple
from fastapi import WebSocket
from pymongo.errors import OperationFailure
from app.modules.auth_tenancy.security import decode_ws_ticket
from app.modules.realtime.event_bus import DomainEvent, EventBus
from app.logging import logger

_SEEN_LIMIT = 4096


class WSClientConnection:
    def __init__(
        self,
        websocket: WebSocket,
        cafe_id: str,
        role: str,
        session_id: Optional[str] = None,
        user_id: Optional[str] = None,
        table_id: Optional[str] = None,
    ):
        self.websocket = websocket
        self.cafe_id = cafe_id
        self.role = role
        self.session_id = session_id
        self.user_id = user_id
        self.table_id = table_id
        self.known_order_ids: Set[str] = set()

    async def send_json(self, data: Dict[str, Any]) -> bool:
        try:
            await self.websocket.send_text(json.dumps(data, default=str))
            return True
        except Exception as e:
            logger.debug(f"Failed to send WS message to client: {e}")
            return False


class WebSocketHub:
    def __init__(self, event_bus: EventBus):
        self.event_bus = event_bus
        self.connections: List[WSClientConnection] = []
        # (cafe_id, seq) pairs already delivered, so an event arriving both from the in-process
        # bus and from the cross-process change stream is only pushed once.
        self._seen: "OrderedDict[Tuple[str, int], None]" = OrderedDict()
        self.event_bus.subscribe(self.handle_domain_event)

    async def authenticate_and_connect(self, websocket: WebSocket, ticket: str) -> Optional[WSClientConnection]:
        try:
            payload = decode_ws_ticket(ticket)
        except Exception as e:
            logger.warning(f"WebSocket ticket rejection: {e}")
            await websocket.close(code=4001, reason="Invalid or expired ticket")
            return None

        cafe_id = payload.get("cafe_id")
        role = payload.get("role")
        session_id = payload.get("session_id")
        user_id = payload.get("user_id")
        table_id = payload.get("table_id")

        if not cafe_id or not role:
            await websocket.close(code=4002, reason="Missing ticket scope")
            return None

        await websocket.accept()
        conn = WSClientConnection(
            websocket=websocket,
            cafe_id=cafe_id,
            role=role,
            session_id=session_id,
            user_id=user_id,
            table_id=table_id,
        )
        self.connections.append(conn)
        logger.info(f"WS client connected: cafe={cafe_id}, role={role}, session={session_id}")
        return conn

    def disconnect(self, conn: WSClientConnection) -> None:
        if conn in self.connections:
            self.connections.remove(conn)
            logger.info(f"WS client disconnected: cafe={conn.cafe_id}, role={conn.role}")

    async def handle_client_message(self, conn: WSClientConnection, message: str) -> None:
        try:
            msg_data = json.loads(message)
            msg_type = msg_data.get("type")

            if msg_type == "resume":
                last_seq = int(msg_data.get("last_seq", 0))
                replays = await self.event_bus.get_events_after(conn.cafe_id, after_seq=last_seq, limit=100)
                for event in replays:
                    if self._should_deliver_event(conn, event["type"], event["data"]):
                        await conn.send_json(event)

            elif msg_type == "ping":
                await conn.send_json({"type": "pong"})

        except Exception as e:
            logger.warning(f"Error handling WS client message: {e}")

    def _already_delivered(self, cafe_id: str, seq: int) -> bool:
        key = (cafe_id, seq)
        if key in self._seen:
            return True
        self._seen[key] = None
        if len(self._seen) > _SEEN_LIMIT:
            self._seen.popitem(last=False)
        return False

    async def handle_domain_event(self, event: DomainEvent) -> None:
        if event.seq and self._already_delivered(event.cafe_id, event.seq):
            return

        event_dict = {
            "type": event.event_type,
            "seq": event.seq,
            "replay": False,
            "data": event.data,
        }
        targets = [
            conn for conn in list(self.connections)
            if conn.cafe_id == event.cafe_id and self._should_deliver_event(conn, event.event_type, event.data)
        ]
        if not targets:
            return
        results = await asyncio.gather(*(conn.send_json(event_dict) for conn in targets))
        for conn, delivered in zip(targets, results):
            if not delivered:
                self.disconnect(conn)

    async def tail_event_store(self, db) -> None:
        """
        Cross-process fan-out: with several API workers, an event published in one worker is only
        known to that worker's bus. Tailing the event store lets every worker push it to its own
        sockets. Requires a replica set (Atlas); on standalone servers it is skipped.
        """
        while True:
            try:
                async with db.events.watch([{"$match": {"operationType": "insert"}}]) as stream:
                    async for change in stream:
                        doc = change.get("fullDocument") or {}
                        if not doc:
                            continue
                        await self.handle_domain_event(
                            DomainEvent(
                                cafe_id=doc["cafe_id"],
                                event_type=doc["event_type"],
                                data=doc.get("data", {}),
                                seq=doc.get("seq", 0),
                            )
                        )
            except asyncio.CancelledError:
                raise
            except OperationFailure as exc:
                logger.info(f"Change streams unavailable ({exc.code}); realtime fan-out is limited to this process.")
                return
            except Exception as exc:
                logger.warning(f"Event store tail interrupted: {exc}; retrying in 5s")
                await asyncio.sleep(5)

    def _should_deliver_event(self, conn: WSClientConnection, event_type: str, data: Dict[str, Any]) -> bool:
        # A print device (Print Bridge / Android app) only hears about its own print jobs.
        if conn.role == "print_agent":
            return event_type == "print.job" and data.get("agent_id") == conn.user_id

        # Staff and owners receive all cafe events
        if conn.role in ("staff", "owner", "platform_admin", "support_view"):
            return True

        # Customer: receive events for their own session, their group, their table's group announcements, or their orders
        if conn.role == "customer":
            event_session = data.get("session_id")
            if event_session and event_session == conn.session_id:
                return True
            target_sessions = data.get("target_sessions")
            if target_sessions and conn.session_id and conn.session_id in target_sessions:
                return True
            if event_type in ("group.started", "group.closed") and conn.table_id and data.get("table_id") == conn.table_id:
                return True
            order_id = data.get("order_id")
            if order_id and order_id in conn.known_order_ids:
                return True
            return False

        return False
