"""
Bill numbers: no reset on 1 January any more. FY 2026-27 keeps one continuous series, and from 1 April 2027 each
financial year (April to March, IST) has its own series per restaurant.
"""
from datetime import datetime, timedelta, timezone

import pytest
from pydantic import ValidationError

from app.config import Settings
from app.modules.bills import service as bill_service
from app.modules.bills.numbering import bill_series, format_bill_number
from app.modules.bills.service import BillService
from app.modules.cafes.repository import CafeRepository
from app.modules.orders.repository import OrderRepository
from app.timeutil import IST


def ist(*args):
    return datetime(*args, tzinfo=IST)


def test_bills_before_2027_are_numbered_exactly_as_before():
    # The old rule: FY + the UTC calendar year. Nothing issued so far changes.
    assert bill_series(ist(2025, 6, 1, 12)) == ("bill_FY25", "FY25-")
    assert bill_series(ist(2026, 1, 1, 12)) == ("bill_FY26", "FY26-")
    assert bill_series(ist(2026, 11, 30, 20)) == ("bill_FY26", "FY26-")


def test_the_fy26_series_keeps_counting_through_january_to_march_2027():
    for when in (ist(2027, 1, 1, 0, 1), ist(2027, 1, 1, 6), ist(2027, 2, 14, 13), ist(2027, 3, 31, 23, 59)):
        assert bill_series(when) == ("bill_FY26", "FY26-"), when


def test_each_financial_year_gets_its_own_series_from_1_april_2027():
    assert bill_series(ist(2027, 4, 1, 0, 0)) == ("bill_fy:2027-28", "FY27-28/")
    assert bill_series(ist(2028, 3, 31, 23, 59)) == ("bill_fy:2027-28", "FY27-28/")
    assert bill_series(ist(2028, 4, 1, 0, 0)) == ("bill_fy:2028-29", "FY28-29/")
    # The financial year follows India's clock: 31 March 18:30 UTC is already 1 April in IST.
    assert bill_series(datetime(2027, 3, 31, 18, 30, tzinfo=timezone.utc))[0] == "bill_fy:2027-28"
    assert bill_series(datetime(2027, 3, 31, 18, 29, tzinfo=timezone.utc))[0] == "bill_FY26"


def test_numbers_fit_the_gst_invoice_number_limit():
    assert format_bill_number("FY26-", 42) == "FY26-00042"
    assert format_bill_number("FY27-28/", 1) == "FY27-28/00001"
    assert len(format_bill_number("FY27-28/", 99_999_999)) == 16  # 16 characters at most (GST rule 46)


def test_the_series_start_must_be_a_1_april():
    assert Settings(BILL_FY_SERIES_START="2028-04-01").BILL_FY_SERIES_START == "2028-04-01"
    for bad in ("2027-01-01", "1 April 2027", "2027-04-02"):
        with pytest.raises(ValidationError):
            Settings(BILL_FY_SERIES_START=bad)


@pytest.mark.asyncio
async def test_numbers_continue_across_1_january_and_restart_on_1_april(async_db, monkeypatch):
    cafe_id = "cafe_numbering_1"
    clock = {"now": ist(2026, 12, 31, 22, 0)}
    monkeypatch.setattr(bill_service, "utcnow", lambda: clock["now"].astimezone(timezone.utc))
    # The restaurant has already issued 41 bills in the FY26 series.
    await async_db.counters.insert_one({"cafe_id": cafe_id, "key": "bill_FY26", "seq": 41})
    service = BillService(async_db, OrderRepository(async_db), CafeRepository(async_db))

    numbers = []
    for when in (ist(2026, 12, 31, 22, 0), ist(2027, 1, 1, 9, 0), ist(2027, 3, 31, 23, 0),
                 ist(2027, 4, 1, 9, 0), ist(2027, 4, 1, 9, 5)):
        clock["now"] = when
        numbers.append(await service._get_next_bill_number(cafe_id))
    assert numbers == ["FY26-00042", "FY26-00043", "FY26-00044", "FY27-28/00001", "FY27-28/00002"]
    # No FY27 calendar-year counter was ever started.
    assert await async_db.counters.count_documents({"cafe_id": cafe_id, "key": "bill_FY27"}) == 0


@pytest.mark.asyncio
async def test_each_restaurant_has_its_own_series(async_db, monkeypatch):
    monkeypatch.setattr(bill_service, "utcnow", lambda: (ist(2027, 1, 5, 12) + timedelta()).astimezone(timezone.utc))
    service = BillService(async_db, OrderRepository(async_db), CafeRepository(async_db))
    assert await service._get_next_bill_number("cafe_one") == "FY26-00001"
    assert await service._get_next_bill_number("cafe_two") == "FY26-00001"
    assert await service._get_next_bill_number("cafe_one") == "FY26-00002"
