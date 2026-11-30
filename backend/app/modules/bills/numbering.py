"""
Restaurant bill numbers.

Until now a bill was numbered FY<yy>-<seq> with <yy> the UTC calendar year, so every restaurant's counter restarted
on 1 January (FY26-00001 on 1 Jan 2026) instead of at the start of the Indian financial year (1 April).

Now:
  * Before the financial-year series starts (BILL_FY_SERIES_START, 1 April 2027 unless configured otherwise), the
    series in use keeps running: from 1 January 2027 the "FY26" counter simply continues (FY26-00413, FY26-00414...)
    instead of starting FY27-00001, so FY 2026-27 stays one continuous, unique series. Years before are untouched.
  * From that date each financial year has its own series per restaurant, restarting every 1 April (IST):
    FY27-28/00001, FY27-28/00002, ... then FY28-29/00001.

Numbers already issued are never changed. The number format per outlet becomes configurable in a later release;
this module is the single place that decides it.
"""
from datetime import date, datetime, timezone
from typing import Tuple

from app.config import settings
from app.modules.billing.gst import financial_year
from app.timeutil import IST


def fy_series_start() -> date:
    """The first IST day billed in the financial-year series (always a 1 April; checked when settings load)."""
    return date.fromisoformat(settings.BILL_FY_SERIES_START)


def bill_series(when: datetime) -> Tuple[str, str]:
    """(counter key, number prefix) for a bill issued at `when` (an aware datetime)."""
    start = fy_series_start()
    if when.astimezone(IST).date() >= start:
        fy = financial_year(when)  # "2027-28"
        return f"bill_fy:{fy}", f"FY{fy[2:]}/"
    # Before the financial-year series: the old calendar-year label, held at the last year before the series starts,
    # so the counter is never reset on 1 January again.
    year = min(when.astimezone(timezone.utc).year, start.year - 1)
    label = f"FY{year % 100:02d}"
    return f"bill_{label}", f"{label}-"


def format_bill_number(prefix: str, seq: int) -> str:
    """FY26-00042 or FY27-28/00001: at most 16 characters until the sequence passes 99,999,999."""
    return f"{prefix}{int(seq):05d}"
