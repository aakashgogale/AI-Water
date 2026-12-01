# M9: Reservations and waitlist

> Branch `feature/m9-reservations` (stacked on M8). Nothing changes for restaurants that don't switch it on. The
> owner turns bookings on in **Reservations → Settings**, the plan must include `reservations`, and the
> `reservations.booking` flag must be on.

## Section 4 sub-sections
| # | Sub-section | Status |
|---|---|---|
| 4.1 | Bookings from a booking link (`/book/<restaurant>`), staff entry (phone or walk-in), retry-safe | ✅ |
| 4.2 | Opening hours per weekday, slot size, turn time, notice and days ahead, party limits; tables never double-booked; no-show tracking | ✅ |
| 4.3 | WhatsApp confirmation and reminder (sent by the sweeper, retried, inside sending hours for reminders) | ✅ |
| 4.4 | Waitlist: estimated wait, "your table is ready" on WhatsApp, seat to a table; guests can join from a link | ✅ |
| 4.5 | Booking-platform adapter with a mock (retry-safe by the platform's booking id) | ✅ |
| 4.6 | Deposits for bookings | ⏸ takes money from guests: needs your OK on the flow and refund rules |

## How it works
- **Table locks.**
  - A booking holds its table(s) for its whole turn time.
  - The hold is one row per table per 15-minute step, `(restaurant, table, time)` unique. Two bookings racing for the
    same table cannot both win, and no transaction is needed (D8).
  - Moving, seating, finishing, cancelling or a no-show gives the steps back.
- **Choosing a table.** Online bookings get the smallest free table that seats the party. Staff can pick tables
  (joined tables too) or book without a table when full ("overbook", shown as a warning).
- **Statuses.**
  - `requested` (when the owner reviews online bookings) → `confirmed` → `seated` → `completed`.
  - Or `cancelled` / `no_show`.
  - Every change is a compare-and-set with a history line; staff changes are audit-logged.
- **Sweeper** (every 60 s):
  - sends confirmations and reminders (claimed once, up to 3 tries);
  - marks no-shows after the grace time;
  - finishes seated bookings after their turn;
  - drops waitlist parties who were called and never came.
- **Waitlist estimate:**
  - when each table that fits the party will be free (now, or seated time + turn time, or after a booking that is
    about to arrive);
  - the parties ahead are spread over those tables.
- **Guest links:** the booking link and the waitlist link carry a random token (stored hashed); with it the guest can
  see the booking and cancel it.

## Screens
- **Reservations** (new, Service menu; staff need "Reservations & waitlist" or "Tables"):
  - **Bookings** for a day: time, guest, party, tables, status, and one-tap Confirm / Seat / Done / No-show / Cancel.
    A guest's past no-shows are shown.
  - **New booking:** day, party, a free time from the slots, name, mobile, tables (optional), note.
  - **Waitlist:** add a walk-in, the estimated wait, **Call** (WhatsApp "table ready"), **Seat** at a table, Remove.
  - **Settings** (owner): on/off, online bookings, review online bookings, hours per weekday, slot / turn / notice /
    grace, party limits, guest waitlist link, the share links.
- **Guest pages:**
  - `/book/<restaurant>`: pick a day, party and time, then name and mobile;
  - `/booking/<token>`: see or cancel the booking;
  - `/waitlist/<restaurant>`: join the queue;
  - `/waiting/<token>`: your place and wait, leave the queue.

## Rules followed
- **Tenants:** every query is scoped to the restaurant (tested across two restaurants).
- **Permissions:**
  - new staff right **Reservations & waitlist**; the **Tables** right also opens it (hosts already have it);
  - settings are owner-only.
- **Plan:** entitlement `reservations`, **Growth Pro and Enterprise** (proposed).
- **Flag:** `reservations.booking`.
- **Idempotency:** bookings and waitlist entries by `client_ref`; platform bookings by their id.
- **Abuse:**
  - rate limits per IP and per phone;
  - at most N upcoming bookings per phone;
  - party and notice limits.

## Configure
WhatsApp templates (Meta-approved):
- `WHATSAPP_BOOKING_TEMPLATE` (default `table_booking_confirmed`):
  - {{1}} restaurant, {{2}} date and time, {{3}} guests, {{4}} link.
- `WHATSAPP_BOOKING_REMINDER_TEMPLATE` (default `table_booking_reminder`): same parameters.
- `WHATSAPP_WAITLIST_TEMPLATE` (default `waitlist_table_ready`):
  - {{1}} name, {{2}} restaurant.

## How to test
1. **Reservations → Settings:** switch it on, hours 12:00–23:00, slot 30, turn 90. Copy the booking link.
2. Open `/book/<slug>`, book 4 people tomorrow at 19:30. The booking shows in **Bookings** with a table.
3. Book the same time again until the tables run out: that time disappears for online guests.
4. **Waitlist:** add a walk-in for 2; it shows an estimated wait. **Call**, then **Seat** at a table.
5. Tomorrow at 19:46 an unseated booking becomes **No-show**, and the guest's no-show count appears on their next
   booking.

## Tests
`tests/test_reservations.py`:
- slots from opening hours, including hours that pass midnight;
- table choice and the lock race (no double booking);
- online limits: notice, days ahead, party size, per-phone cap;
- `client_ref` retry;
- status changes and locks given back;
- reschedule;
- no-show sweeper and reminders;
- waitlist estimate, call and seat;
- guest manage / cancel by token;
- the platform adapter;
- permissions, plan and tenant isolation.
