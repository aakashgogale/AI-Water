"""
Booking platforms (4.5): one adapter per platform turns its booking message into ours. Real adapters (and their
signed webhooks) come with partner access; until then a mock lets owners and tests feed bookings through the same
path. A platform booking is keyed by its own id, so a re-sent message never books twice, and a cancellation cancels.
"""
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Dict, Optional, Protocol

from app.modules.reservations.engine import ReservationError
from app.timeutil import as_utc


@dataclass
class ExternalBooking:
    external_id: str
    name: str
    phone: str
    party_size: int
    start_at: datetime
    notes: str = ""
    cancelled: bool = False


class BookingChannel(Protocol):
    name: str

    def parse(self, payload: Dict[str, Any]) -> ExternalBooking: ...


class MockChannel:
    """{"id", "guest": {"name", "phone"}, "covers", "time" (ISO), "note", "status": "booked" | "cancelled"}"""

    name = "mock"

    def parse(self, payload: Dict[str, Any]) -> ExternalBooking:
        try:
            guest = payload.get("guest") or {}
            return ExternalBooking(
                external_id=str(payload["id"]).strip()[:64], name=str(guest.get("name") or "Guest")[:60], phone=str(guest.get("phone") or ""),
                party_size=int(payload["covers"]), start_at=as_utc(datetime.fromisoformat(str(payload["time"]).replace("Z", "+00:00"))),
                notes=str(payload.get("note") or "")[:300], cancelled=payload.get("status") == "cancelled")
        except (KeyError, TypeError, ValueError) as exc:
            raise ReservationError(f"Not a booking this platform sends: {exc}")


CHANNELS: Dict[str, BookingChannel] = {"mock": MockChannel()}


def channel(name: str) -> Optional[BookingChannel]:
    return CHANNELS.get(name)


async def ingest(db, cafe_id: str, name: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    """Applies one platform message: a new booking (the platform already promised the guest a table, so it is
    accepted even when full and flagged as overbooked) or a cancellation."""
    from app.modules.reservations import service

    ch = channel(name)
    if not ch:
        raise ReservationError(f"Unknown booking platform: {name}")
    b = ch.parse(payload)
    if not b.external_id:
        raise ReservationError("The booking has no id")
    ref = f"{name}:{b.external_id}"
    if b.cancelled:
        doc = await db.reservations.find_one({"cafe_id": cafe_id, "client_ref": ref})
        if doc and doc["status"] in service.UPCOMING:
            doc, _ = await service.act(db, cafe_id, str(doc["_id"]), "cancel", {"type": name}, reason=f"cancelled on {name}")
        return {"booking": doc, "created": False}
    doc, created = await service.create(
        db, cafe_id, {"client_ref": ref, "external_ref": b.external_id, "name": b.name, "phone": b.phone, "party_size": b.party_size,
                      "start_at": b.start_at, "notes": b.notes}, source=name, actor={"type": name}, allow_overbook=True)
    return {"booking": doc, "created": created}
