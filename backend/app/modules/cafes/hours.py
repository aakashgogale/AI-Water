"""
Opening hours and section time slots, always in Indian time.

Ordering is open when the manual "Accepting orders" switch is on AND, if the restaurant uses opening hours,
the current time falls inside them. Hours may run past midnight (18:00-02:00), and whole weekdays can be off.
A menu section can have its own time slot (Breakfast 07:00-11:30); outside it, its dishes cannot be ordered.
"""

from datetime import date, datetime, time, timedelta
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

from app.timeutil import IST, utcnow

HHMM = r"^([01]\d|2[0-3]):[0-5]\d$"
DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


class OrderingHours(BaseModel):
    """When diners can order. Off by default so existing restaurants keep working exactly as before."""
    enabled: bool = False
    open: str = Field(default="10:00", pattern=HHMM)
    close: str = Field(default="23:00", pattern=HHMM)
    closed_days: List[int] = Field(default_factory=list, max_length=7)  # 0 = Monday ... 6 = Sunday

    @field_validator("closed_days")
    @classmethod
    def _days(cls, value: List[int]) -> List[int]:
        if any(d < 0 or d > 6 for d in value):
            raise ValueError("Days are 0 (Monday) to 6 (Sunday)")
        return sorted(set(value))

    @model_validator(mode="after")
    def _span(self) -> "OrderingHours":
        if self.open == self.close:
            raise ValueError("Opening and closing time cannot be the same")
        if len(self.closed_days) == 7:
            raise ValueError("Keep at least one day open")
        return self


class TimeSlot(BaseModel):
    """A section that is served only part of the day, e.g. breakfast 07:00-11:30 (may cross midnight)."""
    start: str = Field(pattern=HHMM)
    end: str = Field(pattern=HHMM)

    @model_validator(mode="after")
    def _span(self) -> "TimeSlot":
        if self.start == self.end:
            raise ValueError("Start and end time cannot be the same")
        return self


def _minutes(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def clock12(hhmm: str) -> str:
    """"07:00" -> "7:00 am", "23:30" -> "11:30 pm"."""
    m = _minutes(hhmm)
    h, mm = divmod(m, 60)
    return f"{(h % 12) or 12}:{mm:02d} {'am' if h < 12 else 'pm'}"


def legacy_label(hhmm: str) -> str:
    """The old free-text display format ("10:00 AM") kept in sync for screens that still show it."""
    return clock12(hhmm).upper()


def _at(day: date, hhmm: str) -> datetime:
    m = _minutes(hhmm)
    return datetime.combine(day, time(m // 60, m % 60), tzinfo=IST)


def _local(now: Optional[datetime]) -> datetime:
    return (now or utcnow()).astimezone(IST)


def _when(target: datetime, local: datetime) -> str:
    days = (target.date() - local.date()).days
    clock = clock12(target.strftime("%H:%M"))
    if days == 0:
        return f"at {clock}"
    if days == 1:
        return f"tomorrow at {clock}"
    return f"on {DAY_NAMES[target.weekday()]} at {clock}"


def _hours(cafe: Dict[str, Any]) -> Optional[OrderingHours]:
    raw = cafe.get("ordering_hours")
    if not raw or not raw.get("enabled"):
        return None
    try:
        return OrderingHours(**raw)
    except Exception:
        return None


def ordering_state(cafe: Dict[str, Any], now: Optional[datetime] = None) -> Dict[str, Any]:
    """
    Whether diners can order right now and what to tell them:
    {open, accepting, hours_enabled, within_hours, reason, message, closes_at, next_open}.
    """
    accepting = cafe.get("is_accepting_orders", True) is not False
    state: Dict[str, Any] = {
        "open": accepting,
        "accepting": accepting,
        "hours_enabled": False,
        "within_hours": True,
        "reason": None if accepting else "paused",
        "message": None if accepting else "The restaurant has paused new orders for now.",
        "closes_at": None,
        "next_open": None,
    }
    if (cafe.get("billing") or {}).get("ordering_paused"):
        state.update({
            "open": False, "accepting": False, "reason": "billing",
            "message": "Online ordering is unavailable at this restaurant right now. Please order with the staff.",
        })
        return state
    hours = _hours(cafe)
    if not hours:
        return state

    local = _local(now)
    state["hours_enabled"] = True
    overnight = _minutes(hours.close) <= _minutes(hours.open)
    off = set(hours.closed_days)

    for delta in (-1, 0):  # yesterday's late shift can still be running after midnight
        day = local.date() + timedelta(days=delta)
        if day.weekday() in off:
            continue
        start = _at(day, hours.open)
        end = _at(day + timedelta(days=1 if overnight else 0), hours.close)
        if start <= local < end:
            state["closes_at"] = end
            return state

    next_open = None
    for delta in range(0, 8):
        day = local.date() + timedelta(days=delta)
        if day.weekday() in off:
            continue
        start = _at(day, hours.open)
        if start > local:
            next_open = start
            break
    state.update({
        "open": False,
        "within_hours": False,
        "reason": "closed",
        "next_open": next_open,
        "message": f"We're closed right now. Ordering opens {_when(next_open, local)}." if next_open else "We're closed right now.",
    })
    return state


def slot_open(slot: Optional[Dict[str, Any]], now: Optional[datetime] = None) -> bool:
    if not slot or not slot.get("start") or not slot.get("end"):
        return True
    t = _local(now)
    m = t.hour * 60 + t.minute
    start, end = _minutes(slot["start"]), _minutes(slot["end"])
    return start <= m < end if end > start else (m >= start or m < end)


def slot_label(slot: Optional[Dict[str, Any]]) -> Optional[str]:
    if not slot or not slot.get("start") or not slot.get("end"):
        return None
    return f"{clock12(slot['start'])} – {clock12(slot['end'])}"


async def unorderable_categories(db, cafe_id: str, now: Optional[datetime] = None) -> Dict[str, str]:
    """
    Lower-cased section name -> why its dishes cannot be ordered right now: switched off, or outside its
    time slot. Reports and insights use hidden_category_names instead, so breakfast still counts at night.
    """
    docs = await db.menu_categories.find(
        {"cafe_id": cafe_id, "$or": [{"is_active": False}, {"time_slot.start": {"$exists": True}}]},
        {"name": 1, "is_active": 1, "time_slot": 1},
    ).to_list(length=200)
    out: Dict[str, str] = {}
    for doc in docs:
        name = str(doc.get("name") or "").strip()
        if not name:
            continue
        if doc.get("is_active") is False:
            out[name.lower()] = "is not being served right now."
        elif not slot_open(doc.get("time_slot"), now):
            out[name.lower()] = f"is served only {slot_label(doc['time_slot'])}."
    return out


class UnorderableSections(set):
    """A set of section names (works wherever the old hidden set did) that also knows why each is closed."""

    def __init__(self, reasons: Dict[str, str]):
        super().__init__(reasons.keys())
        self.reasons = reasons


async def unorderable_sections(db, cafe_id: str, now: Optional[datetime] = None) -> UnorderableSections:
    return UnorderableSections(await unorderable_categories(db, cafe_id, now))

