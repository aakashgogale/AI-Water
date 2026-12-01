"""
Reservations (M9): the pure rules (no database): settings, opening hours to bookable times, lock steps, choosing a
table and estimating a waitlist wait. All times are aware UTC datetimes; hours are the restaurant's local time (IST).
"""
import re
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Dict, List, Optional, Sequence, Set

from app.timeutil import IST

LOCK_MINUTES = 15  # tables are held in 15-minute steps whatever the slot size, so changing the slot size never breaks holds
DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
_HHMM = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")

DEFAULTS: Dict[str, Any] = {
    "enabled": False,
    "online": True,  # guests can book from the booking link
    "review_online": False,  # online bookings wait for staff to accept them
    "slot_minutes": 30,  # bookable times every N minutes
    "turn_minutes": 90,  # how long a table is held
    "lead_minutes": 60,  # online: at least this much notice
    "max_days_ahead": 30,
    "min_party": 1,
    "max_party_online": 8,
    "last_booking_minutes": 60,  # no booking starts later than this before closing
    "grace_minutes": 15,  # an unseated booking becomes a no-show after this
    "reminder_hours": 3,  # WhatsApp reminder this long before
    "max_upcoming_per_phone": 3,
    "waitlist_online": False,  # guests can join the waitlist from a link
    "hours": {d: [["12:00", "23:00"]] for d in DAYS},  # per weekday, local time; a close earlier than open ends after midnight
}
_INTS = {
    "slot_minutes": (15, 120), "turn_minutes": (15, 480), "lead_minutes": (0, 7 * 24 * 60), "max_days_ahead": (1, 365),
    "min_party": (1, 50), "max_party_online": (1, 50), "last_booking_minutes": (0, 240), "grace_minutes": (5, 120),
    "reminder_hours": (0, 48), "max_upcoming_per_phone": (1, 20),
}
_BOOLS = ("enabled", "online", "review_online", "waitlist_online")


class ReservationError(ValueError):
    pass


def settings_of(cafe: Dict[str, Any]) -> Dict[str, Any]:
    saved = (cafe or {}).get("reservations") or {}
    out = {**DEFAULTS, **{k: v for k, v in saved.items() if k in DEFAULTS}}
    out["hours"] = {d: (saved.get("hours") or {}).get(d, DEFAULTS["hours"][d]) for d in DAYS}
    return out


def clean_settings(changes: Dict[str, Any]) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    for key, value in (changes or {}).items():
        if key in _BOOLS:
            out[key] = bool(value)
        elif key in _INTS:
            lo, hi = _INTS[key]
            n = int(value)
            if not lo <= n <= hi:
                raise ReservationError(f"{key} must be between {lo} and {hi}")
            out[key] = n
        elif key == "hours":
            out["hours"] = clean_hours(value)
        else:
            raise ReservationError(f"Unknown setting: {key}")
    if out.get("slot_minutes", LOCK_MINUTES) % LOCK_MINUTES:
        raise ReservationError(f"slot_minutes must be a multiple of {LOCK_MINUTES}")
    return out


def clean_hours(hours: Dict[str, Any]) -> Dict[str, List[List[str]]]:
    out: Dict[str, List[List[str]]] = {}
    for day in DAYS:
        spans = (hours or {}).get(day, [])
        if not isinstance(spans, list) or len(spans) > 4:
            raise ReservationError(f"{day}: up to 4 opening spans")
        clean: List[List[str]] = []
        for span in spans:
            if not isinstance(span, (list, tuple)) or len(span) != 2 or not all(isinstance(t, str) and _HHMM.match(t) for t in span):
                raise ReservationError(f"{day}: times look like 12:00")
            if span[0] == span[1]:
                raise ReservationError(f"{day}: opening and closing are the same")
            clean.append([span[0], span[1]])
        out[day] = clean
    return out


def _hm(text: str) -> time:
    h, m = text.split(":")
    return time(int(h), int(m))


def floor_step(at: datetime) -> datetime:
    at = at.astimezone(timezone.utc).replace(second=0, microsecond=0)
    return at - timedelta(minutes=at.minute % LOCK_MINUTES)


def lock_steps(start: datetime, end: datetime) -> List[datetime]:
    """The 15-minute steps a hold from `start` to `end` covers (start rounded down, end rounded up)."""
    out, at = [], floor_step(start)
    while at < end:
        out.append(at)
        at += timedelta(minutes=LOCK_MINUTES)
    return out


def opening_spans(day: date, rules: Dict[str, Any]) -> List[tuple]:
    """(open, close) in UTC for the spans that START on `day` (local). A close at or before the open is the next day."""
    out = []
    for o, c in rules["hours"].get(DAYS[day.weekday()], []):
        start = datetime.combine(day, _hm(o), tzinfo=IST)
        end = datetime.combine(day, _hm(c), tzinfo=IST)
        if end <= start:
            end += timedelta(days=1)
        out.append((start.astimezone(timezone.utc), end.astimezone(timezone.utc)))
    return out


def slot_times(day: date, rules: Dict[str, Any]) -> List[datetime]:
    """Bookable start times on `day` (local), every slot_minutes from opening, up to last_booking_minutes before closing."""
    step = timedelta(minutes=int(rules["slot_minutes"]))
    last_gap = timedelta(minutes=int(rules["last_booking_minutes"]))
    out: List[datetime] = []
    for start, end in opening_spans(day, rules):
        at = start
        while at <= end - last_gap and at < end:
            out.append(at)
            at += step
    return sorted(set(out))


def is_open_at(at: datetime, rules: Dict[str, Any]) -> bool:
    """`at` is a start time the hours allow (any slot boundary is not required: staff may book 19:10)."""
    local = at.astimezone(IST).date()
    gap = timedelta(minutes=int(rules["last_booking_minutes"]))
    for day in (local - timedelta(days=1), local):  # a span that began yesterday may run past midnight
        for start, end in opening_spans(day, rules):
            if start <= at <= end - gap and at < end:
                return True
    return False


def check_online(rules: Dict[str, Any], start: datetime, party: int, now: datetime) -> None:
    """The limits a guest booking from the link must meet (staff may go outside them)."""
    if not rules["online"]:
        raise ReservationError("This restaurant takes bookings by phone only")
    if party < int(rules["min_party"]) or party > int(rules["max_party_online"]):
        raise ReservationError(f"Online bookings are for {rules['min_party']} to {rules['max_party_online']} guests; call us for bigger groups")
    if start < now + timedelta(minutes=int(rules["lead_minutes"])):
        raise ReservationError("That time is too soon to book online")
    if start > now + timedelta(days=int(rules["max_days_ahead"])):
        raise ReservationError(f"Bookings open {rules['max_days_ahead']} days ahead")
    if start not in slot_times(start.astimezone(IST).date(), rules) and not _in_yesterday_slots(start, rules):
        raise ReservationError("Pick one of the times shown")


def _in_yesterday_slots(start: datetime, rules: Dict[str, Any]) -> bool:
    return start in slot_times(start.astimezone(IST).date() - timedelta(days=1), rules)


def fitting_tables(tables: Sequence[Dict[str, Any]], party: int) -> List[Dict[str, Any]]:
    """Active tables that seat the party, smallest first (keeps big tables for big groups), then by number."""
    def key(t):
        n = str(t["number"])
        return (int(t.get("capacity") or 4), (0, int(n)) if n.isdigit() else (1, n))

    return sorted((t for t in tables if t.get("is_active", True) and int(t.get("capacity") or 4) >= party), key=key)


def free_candidates(tables: Sequence[Dict[str, Any]], party: int, busy: Set[str]) -> List[str]:
    return [str(t["number"]) for t in fitting_tables(tables, party) if str(t["number"]) not in busy]


def queue_waits(now: datetime, tables: Sequence[Dict[str, Any]], free_at: Dict[str, datetime], parties: Sequence[int],
                turn_minutes: int) -> List[Optional[int]]:
    """
    Minutes each waiting party (in queue order) should wait: each takes the table that seats it and frees up first
    (the smallest such table on a tie), which is then held for a turn. None when no table seats the party.
    """
    turn = timedelta(minutes=turn_minutes)
    free = {str(t["number"]): max(free_at.get(str(t["number"]), now), now) for t in tables if t.get("is_active", True)}
    out: List[Optional[int]] = []
    for party in parties:
        fit = [t for t in fitting_tables(tables, party) if str(t["number"]) in free]
        if not fit:
            out.append(None)
            continue
        best = min(fit, key=lambda t: (free[str(t["number"])], int(t.get("capacity") or 4)))
        when = free[str(best["number"])]
        out.append(max(0, int((when - now).total_seconds() // 60)))
        free[str(best["number"])] = when + turn
    return out


def day_bounds(day: date) -> tuple:
    start = datetime.combine(day, time.min, tzinfo=IST).astimezone(timezone.utc)
    return start, start + timedelta(days=1)
