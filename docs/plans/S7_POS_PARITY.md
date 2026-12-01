# Sections 7 and 8: core POS parity and staff rights

> Branch `feature/s7-pos-parity` (stacked on M17).

| # | Sub-section | Status |
|---|---|---|
| 7.3 | Edit an order before the bill | ✅ existed: add = a new round on the table bill; remove / reduce with a reason = "Item not available" (recomputes, refunds, audited) |
| 7.4 | Manual discount on an unpaid bill (% or ₹, reason, right, audit) | ✅ |
| 7.5 | Bill format: header / footer lines, logo, guest name, UPI QR for the amount due | ✅ (thermal: native ESC/POS QR; logo on shared / PDF bills) |
| 8.2 | **Reports** right for staff (sales report, daily report) | ✅ |
| 8.3 | Staff action tracking with a per-person report and CSV | ✅ |

## 7.4 Manual discount
- **Who:** the new right **Discounts on bills**. Staff can give up to 20% of the food; owners any amount.
- **When:** only before payment starts (a paid, verified or submitted order is locked → 409).
- **How it sits:**
  - On top of any deal or points discount. Changing it replaces the earlier one; 0 removes it.
  - GST and the service charge follow at the order's own rates.
  - A printed bill keeps its number and shows the new total, as when a dish is taken off (question for the CA:
    see below).
- **Record:**
  - an `order:discount` line in the order timeline, with who and why;
  - an audit entry;
  - a realtime `order.updated` event so every screen refreshes.

## 7.5 Bill format (Printers → Bill format, owner)
- **Header lines:** up to 4 × 48 characters (FSSAI number, hours…).
- **Footer lines:** replace "Thank you! Please visit again.".
- **Guest name** on or off.
- **Logo** on shared and PDF bills.
- **UPI QR:**
  - On the thermal bill it prints at the end, with the printer's own QR command, for the amount still due.
  - It only appears when the restaurant has a UPI ID and something is due.
  - On the diner's bill link it is a **Pay by UPI** button.
- A receipt preview is drawn by the same renderer the printers use.

## 8.2 Reports right
- The sales report and the daily report open to staff who have **Reports**.
- Staff never see the owner's WhatsApp number or delivery settings.
- **Money rights are opt-in:**
  - **Discounts**, **Expenses** and **Reports** are never part of the "everything" default.
  - So staff saved without a list (old and new) don't get them until the owner ticks them.
  - **Merge note:** M17 alone gives Expenses by default. Merge this branch with it.

## 8.3 Staff activity (Reports → Staff activity)
- **Per person:**
  - orders entered, status changes, payments, cancels, discounts, dishes taken off, refunds;
  - other actions from the audit log.
- **The list:** every cancel, discount, take-off and refund, with time, person, order, total and note.
- **Export:** CSV, up to 3 months at a time.
- **Audit records** now carry the restaurant id, so a restaurant reads only its own trail.

## Question for the CA
- Changing a bill after printing, keeping the same number (already done for dishes taken off): is it acceptable, or
  must a revised bill or credit note be issued?

## Tests
`tests/test_pos_parity.py`:
- opt-in rights;
- discount rules (rights, the 20% staff limit, tax follows, replace, remove, locked after payment, tenants);
- bill format (thermal lines, QR bytes, no QR when paid, preview, diner link, HTML);
- Reports right;
- staff activity (counts, events, CSV, tenants, range limit).

`tests/test_staff_permissions.py`: updated for the opt-in default.
