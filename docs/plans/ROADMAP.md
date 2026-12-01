# HelloTable feature roadmap: sections and sub-sections

> One place to see what is built, what is in review and what is next.
> **Status:** ✅ built (PR ready) · 🟡 in progress · ⬜ not started · ⏸ waiting for a decision.
> Every item follows the master prompt rules: tenant isolation, server-side permissions, plan gating, feature flag,
> paise only, idempotent writes, tests, a plan doc and a demo summary.
> PRs stack in order; merge them in this order.

## Section 0: Foundations and fixes (step 1)
| # | Sub-section | Status | Branch |
|---|---|---|---|
| 0.1 | KOT never lost (order outbox) | ✅ | `hotfix/kot-outbox` |
| 0.2 | No 1-January bill number reset (**merge before 31 Dec**) | ✅ | `hotfix/bill-number-fy-freeze` |
| 0.3 | Composition scheme: no GST, Bill of Supply | ✅ (run the report on production first) | `fix/composition-scheme-bill-of-supply` |
| 0.4 | Minimal CI with the code-injection guard | ✅ | `ci/minimal` |
| 0.5 | Safe `SECRET_KEY` rotation after the malware incident | ✅ | `security/secret-key-rotation` |

## Section 1: Fast billing and kitchen
| # | Sub-section | Status | Branch |
|---|---|---|---|
| 1.1 | Short codes, quick search (initials, shorthand), 3× quantities, F1–F4 quick settle, favourites (M2) | ✅ | `feature/m2-fast-billing` |
| 1.2 | Station kitchen screens, pass screen, bump times (M10) | ✅ | `feature/m10-stations-captain` |
| 1.3 | Captain mode: assigned tables, courses, hold and fire (M10) | ✅ | same |
| 1.4 | Move single dishes between tables | ⏸ changes existing order totals: needs your OK | — |
| 1.5 | AI voice ordering for staff | ⬜ later | — |

## Section 2: Inventory (M5)
| # | Sub-section | Status | Branch |
|---|---|---|---|
| 2.1 | Raw materials, units, preps; multi-stage recipes with yield and wastage | ✅ | `feature/m5-inventory` |
| 2.2 | Stock ledger; automatic idempotent deduction; reversal; sweeper; rebuild | ✅ | same |
| 2.3 | Stock in (moving-average cost), wastage, counts, low stock, dish cost and food cost % | ✅ | same |
| 2.4 | Vendors | ✅ | `feature/m5b-purchasing` |
| 2.5 | Purchase orders (draft → sent → partly received → received / cancelled) | ✅ | same |
| 2.6 | Goods received (full or partial) into the stock ledger, purchase invoice details | ✅ | same |
| 2.7 | Vendor ledger: invoices, payments, amount owed | ✅ | same |
| 2.8 | AI purchase-bill scan into a draft you review | ✅ | same |
| 2.9 | Reports: count variance, dead stock, purchases by vendor | ✅ | same |

## Section 3: Loyalty and referrals (M8): branch `feature/m8-loyalty`
| # | Sub-section | Status |
|---|---|---|
| 3.1 | Points ledger with earn rules (per ₹, per visit, dish multipliers), expiry, minimum and maximum redemption | ✅ |
| 3.2 | Redemption at QR, POS and captain, through pricing, idempotent | ✅ |
| 3.3 | Referral codes, rewards for both sides, fraud guards (same phone or device) | ✅ (own code, first visit only, monthly cap; device check later) |
| 3.4 | Guest balance and history in the diner app (phone OTP) | ✅ |
| 3.5 | WhatsApp triggers: points earned, expiring, birthday, win-back (existing consent, quiet hours, caps) | 🟡 expiring reminder ✅; birthday / win-back need birthdays and segments |
| 3.6 | Prepaid wallet top-ups through the restaurant's own gateway | ⏸ RBI prepaid-instrument question for the CA |

## Section 4: Reservations and waitlist (M9): branch `feature/m9-reservations`
| # | Sub-section | Status |
|---|---|---|
| 4.1 | Bookings from a booking link / widget, staff phone entry, walk-ins | ✅ |
| 4.2 | Table / slot capacity rules, turn times, no-show tracking | ✅ (tables held per 15-minute step: never double-booked) |
| 4.3 | Confirmations and reminders on WhatsApp | ✅ |
| 4.4 | Waitlist with estimated wait and "your table is ready", seat → table | ✅ (guests can also join from a link) |
| 4.5 | Optional deposits; adapter interface for outside platforms (mocks) | 🟡 platform adapter + mock ✅; deposits ⏸ take money from guests: need your OK |

## Section 5: Front-of-house screens (M15): branch `feature/m15-screens`
| # | Sub-section | Status |
|---|---|---|
| 5.1 | Token display screen (preparing / ready) for any TV | ✅ |
| 5.2 | Digital menu board (live prices, time-slot schedules) | ✅ (sections follow their time slots) |
| 5.3 | Kiosk mode of the diner app (auto-reset, pay at kiosk or counter) | ✅ counter or UPI QR; card / gateway at the kiosk later |
| 5.4 | Screen pairing and device tokens; wireless table-button adapter (mock) | ✅ |

## Section 6: Expenses and P&L (M17): branch `feature/m17-expenses-pnl`
| # | Sub-section | Status |
|---|---|---|
| 6.1 | Expense categories, expenses with receipts, recurring expenses | ✅ |
| 6.2 | P&L: sales − food cost (from inventory) − expenses, by month | ✅ (+ 12-month trend) |
| 6.3 | Export CSV / XLSX | ✅ CSV (opens in Excel); native .xlsx later if wanted |

## Section 7: Core POS parity (from the PetPooja list)
| # | Sub-section | Status |
|---|---|---|
| 7.1 | 3-click billing: pick dish → KOT → settle | ✅ M2 (F1–F4 settle, P print) |
| 7.2 | Table split, merge and move | ✅ existed |
| 7.3 | Edit an order before the bill (add, remove, change quantity) with reason, permission and audit | ✅ existed (new round on the table; take off with reason) |
| 7.4 | Manual discount on an existing bill (% or ₹, reason, permission, audit) | ✅ `feature/s7-pos-parity` |
| 7.5 | Bill format settings: logo, header / footer text, customer details, payment UPI QR printed on the bill | ✅ same |
| 7.6 | Multi-terminal: KOT from one terminal, bill from another, all in sync | ✅ existed (live sync, station printers, bill printer) |
| 7.7 | Station-wise KOT printers | ✅ existed + M10 screens |
| 7.8 | Combos, sizes and add-ons | ✅ existed |
| 7.9 | GST invoice formats, e-invoice | ⬜ Section 9 (M6) |
| 7.10 | Offline billing | ⬜ Section 10 (M1) |
| 7.11 | Unlimited users and terminals | ✅ plan limits are editable per plan |

## Section 8: Table, staff and employee management
| # | Sub-section | Status |
|---|---|---|
| 8.1 | Real-time table view (occupied, order status) | ✅ existed |
| 8.2 | User rights: billing, KOT, stock, and a new **Reports** right for staff | ✅ (money rights opt-in) |
| 8.3 | Staff action tracking: every cancel, discount, refund, edit and settle recorded, with a per-staff activity report | ✅ |
| 8.4 | Attendance, shifts and leave (M13) | ⬜ |

## Later sections (in your order)
| Section | What |
|---|---|
| 9 | GST exports and Tally (M6) |
| 10 | Offline-first POS (M1) |
| 11 | Swiggy / Zomato hub with mocks (M3) |
| 12 | PetPooja connector with mocks (M4) |
