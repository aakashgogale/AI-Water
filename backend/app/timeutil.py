from datetime import date, datetime, time, timedelta, timezone
from typing import Optional, Tuple

# India has no DST, so a fixed offset is exact and avoids a tzdata dependency on Windows.
IST = timezone(timedelta(hours=5, minutes=30))


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    """Normalises driver values (naive UTC when tz_aware is off) to aware UTC."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def ist_day_start(now: Optional[datetime] = None) -> datetime:
    """Start of the current business day in IST, expressed in UTC."""
    local = (as_utc(now) or utcnow()).astimezone(IST)
    return datetime.combine(local.date(), time.min, tzinfo=IST).astimezone(timezone.utc)


def month_bounds(year: int, month: int) -> Tuple[datetime, datetime]:
    """[start, end) of an IST calendar month, in UTC."""
    start = datetime(year, month, 1, tzinfo=IST)
    end = datetime(year + (month == 12), (month % 12) + 1, 1, tzinfo=IST)
    return start.astimezone(timezone.utc), end.astimezone(timezone.utc)


def parse_range(value: Optional[str], *, end: bool) -> Optional[datetime]:
    """
    Parses a UI date filter. A bare date ("2026-11-03") means the whole IST day, so the lower
    bound is that day's start and the upper bound is the start of the following day (exclusive).
    A full ISO timestamp is used as given.
    """
    if not value:
        return None
    text = value.strip()
    try:
        if len(text) == 10:
            day = date.fromisoformat(text)
            start = datetime.combine(day, time.min, tzinfo=IST)
            return (start + timedelta(days=1) if end else start).astimezone(timezone.utc)
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        raise ValueError(f"Invalid date '{value}'. Use YYYY-MM-DD or an ISO-8601 timestamp.")
    return as_utc(parsed)
