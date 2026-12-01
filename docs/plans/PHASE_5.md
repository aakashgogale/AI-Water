# Phase 5: Remaining PetPooja parity modules (M13–M19)

> Status: **PROPOSED, waiting for approval. No code is written for this phase until approved.**
> Rules: master prompt §3 (work rules), §4 (engineering), §6 (plan gating), §10 (definition of done).
> Baseline: `docs/architecture/CURRENT_STATE.md`. Builds on the Phase 0 primitives in `docs/plans/PHASE_0.md`.

---

## 1. Where this phase fits, and what it depends on

Phase 5 is planned now but **built after Phase 0**. Every module below relies on Phase 0 primitives:

| Phase 0 primitive | Used by |
|---|---|
| Job queue + DLQ + retries | scheduled reports (M17), SMS (M18), outbound webhooks (M19), overdue-task alerts (M14), payslip exports (M13), delivery-partner calls (M16) |
| Outbox | every event a partner webhook (M19) or token screen (M15) listens to |
| Idempotency keys | call-centre orders (M16), gift-card redemptions (M18), rider cash settlement (M16), public API writes (M19) |
| Ledgers (append-only) | gift cards (M18), tips (M13), salary advances (M13), rider cash (M16) |
| Pricing engine | kiosk orders (M15), call-centre orders (M16), gift-card payments (M18) |
| Entitlements + feature flags | every module (§9) |

Some modules also depend on Phases 2–4:

| Module | Needs | Without it |
|---|---|---|
| M17 P&L | food cost from **M5** (inventory, recipes) | P&L shows sales and expenses only, with food cost marked "not set up" |
| M16 outlet routing by area | outlets from **M7** (multi-outlet) | single-outlet restaurants work; routing waits for M7 |
| M19 reservation adapters | the **M9** reservation interface | built together with or after M9 |
| M16/M15 aggregator token states | **M3** aggregator hub | token screen shows own orders (QR, POS, phone) first |
| M13 / M16 mobile features | the mobile panel app, **today only on the unmerged branch `wip/account-deletion-legal-push`** | that branch must be reviewed and merged first (decision P5-D1) |

**Modules that need nothing from Phases 1–4.** M14 (checklists), M15 token display and menu board, M13 attendance and leave, and M17 expenses could be pulled earlier if the business wants them sooner (decision P5-D13).

---

## 2. Discovery: what exists and is reused

| Need | Existing piece | Where |
|---|---|---|
| Private photos (selfies, photo proof, receipts) | Private R2 bucket + short-lived signed links, content sniffing | `modules/uploads/router.py` (`store_bytes`, `private_file_url`) |
| AI photo checks, receipt scan | Vision extraction with model fallback and quota logging | `modules/menu_import/extractor.py`, `ai_waiter/llm_client.py`, `ai_calls` |
| SMS consent, caps, quiet hours, STOP | WhatsApp campaign consent, weekly cap, monthly quota, STOP handling | `modules/campaigns/*`, `consents`, `customers` |
| Phone orders | POS with `order_type: "phone"`, daily tokens, idempotency | `modules/pos/service.py` |
| Table buttons | Table requests (waiter, water, bill …) with realtime + push | `modules/staff_calls/*` |
| Staff logins & permissions | `staff_users` (email + password), server-enforced permission rules | `auth_tenancy/models.py`, `auth_tenancy/permissions.py` |
| Diner app | React SPA routes `/user/home`, `/menu`, `/cart`, `/orders`, `/bill`, `/ai-waiter` | `frontend/src/modules/user/routes/userRoutes.jsx` |
| Realtime screens | Ticketed WebSockets with resume | `modules/realtime/*` |
| Reports | Live aggregations over `orders` (no pre-aggregation yet) | `admin/analytics.py`, `growth/*`, `dayclose/*` |
| Mobile panel app | Expo SDK 58, camera permission only (**no location**), **not on `main`** | branch `wip/account-deletion-legal-push`, `mobile-restaurant/` |

**Gaps found:**
- `staff_users` only covers people with an email login. Cooks, cleaners and helpers usually have none. M13 needs **HR staff records** that can exist without a login (P5-D2).
- There is no customer lookup by phone with order history. The `customers` router only registers contacts. M16 adds a lookup.
- There is no pre-aggregated reporting store. Reports scan live `orders` (weak point W15). M17 builds the rollups.

---

## 3. M13: Staff operations

**Data model** (all carry `cafe_id`, plus `outlet_id` once M7 lands):
- `staff_members`: `{name, phone, role_title, employment_type, joined_on, left_on, staff_user_id?, salary_structure_id?, status}`. It can link to an existing login (`staff_users`) and stays valid without one.
- `shifts` and `rosters`: `{date, shift_template, staff_member_id, start, end, break_minutes}`. Templates are reusable ("Morning 9–5").
- `attendance_events` (append-only): `{staff_member_id, kind: check_in|check_out, at, source: app|kiosk|device|manual, geo?: {lat, lng, accuracy_m, inside_fence}, selfie_key?, device_id?, actor}`. Manual edits are new events with a reason and are audit-logged.
- `attendance_days`: a derived projection per staff member and day (hours, late, overtime, absent). It can be rebuilt from the events.
- `leave_types`, `leave_requests` (`pending|approved|rejected|cancelled`), `leave_balances` (ledger-style accruals and deductions).
- **Payroll:**
  - `salary_structures`: components, monthly or daily rate, overtime rate;
  - `payroll_runs`: month, status `draft|locked`;
  - `payslips`: issued, never edited; corrections go in the next run;
  - `salary_advances`: a ledger, recovered through deductions.
- `statutory_rules`: PF, ESI and PT as **versioned, admin-editable config** (thresholds, rates, state slabs). Every value is marked **"verify with CA"**. No rate is hard-coded.
- `tip_pools` and `tip_distributions` (ledger): the pool comes from orders' tip amounts (a new optional field on payments). Distribution rules are equal, by hours worked, or by points. Shares are computed in paise, with the round-off going to a named member.

**Check-in.**
- **Phone:** selfie plus location. The server checks the geofence (outlet location plus radius, configured per outlet). The selfie is stored privately and kept for a configurable retention period, default 90 days. **No face recognition and no biometric templates by default** (P5-D3).
- **Shared outlet device:** "staff kiosk" mode, with a PIN per staff member plus a selfie.
- **Biometric device adapter:** a device-push adapter interface `ingest_punch(device_id, staff_code, at)` with a mock implementation. Only punch records are stored, never fingerprints or face data. Vendor protocol `TODO(verify-with-partner-docs)` (P5-D4).

**APIs.**
- `/v1/staff-ops/members`, `/shifts`, `/rosters`, `/attendance` (check-in and check-out, idempotent per device and timestamp), `/leave`, `/payroll/runs`, `/payslips/{id}/export` (PDF/XLSX via the job queue), `/tips`.
- Device ingest: `/v1/devices/attendance/{device_id}` (device token, rate-limited).

**Permissions.** New staff permission keys `staff_ops.attendance_self` (check in and see own attendance), `staff_ops.manage` (rosters, approvals, corrections) and `payroll.manage` (owner only by default).

**Events.** `attendance.checked_in`, `attendance.missed`, `leave.requested`, `leave.decided`, `payroll.locked`.

**Tests.**
- Geofence edge cases at the boundary and with poor GPS accuracy.
- Overtime and late rules across midnight shifts.
- Rebuilding `attendance_days` from events.
- Payroll with property tests: net = gross − deductions; paise only.
- Statutory rules change by version and effective date.
- Tips: shares always sum to the pool.

## 4. M14: Tasks and checklists

**Data model:**
- `checklist_templates`: `{name, category: opening|closing|hygiene|fssai|custom, items: [{text, requires_photo, requires_value?: {unit, min, max}, ai_check?: {prompt}}]}`. A starter library covers opening, closing, hygiene and FSSAI-style checks. Its wording is marked as a sample, not legal guidance.
- `checklist_schedules`: `{template_id, recurrence (daily / weekly / cron-like), due_time, assign_to: {role|staff_member_id}, outlet_id?}`.
- `checklist_runs`: one per occurrence, with `{status: open|done|overdue|missed, items: [{done_by, at, photo_key?, value?, ai_verdict?: {ok, reason, model}}]}`.

**Behaviour.**
- A scheduler job (leased loop) creates each day's runs.
- An overdue job alerts the assignee and then the manager, through push and WhatsApp per settings.
- AI photo verification (opt-in per item) reuses the vision client: "Is the counter clean and dry?" The verdict is **advisory**. A person can always override it, with a reason.

**Compliance report.** Completion rate by outlet, template and period; missed and overdue lists; an export with photo links (short-lived).

**Permissions.** `tasks.do` (complete own tasks) and `tasks.manage` (templates, schedules, reports).

**Tests.** Recurrence across DST-free IST, month ends and leap days; overdue transitions; a duplicate completion is idempotent; the AI verdict never blocks completion.

## 5. M15: Front-of-house devices

All of these are **web screens**, so any TV, tablet or old phone works. Each one pairs with the outlet through a short code, reusing the pattern of the print-agent pairing: a device token scoped to `screen:*`, revocable from the panel.

- **Kiosk mode of the diner app** (`/kiosk/:pairing`):
  - locked full-screen;
  - no table QR needed (order type takeaway or dine-in with a token);
  - pay through the restaurant's own gateway (UPI QR on screen) or "pay at counter";
  - auto-reset after inactivity (configurable, default 60 s, warning at 45 s);
  - no personal data kept between guests;
  - orders go through the **same pricing engine and order path** as QR orders.
  
  Device locking on Android: screen pinning or a kiosk browser, documented. A dedicated kiosk mode in the Expo app comes later if needed.
- **Token display screen** (`/screens/tokens/:pairing`): order numbers in "Preparing" and "Ready" columns, driven by realtime events with resume. Optional sound on "ready". When M3 lands: aggregator orders with rider name and **rider OTP shown only when the outlet enables it** (OTP display is a privacy choice).
- **Digital menu board** (`/screens/menu-board/:pairing`):
  - rotating slides of dishes, combos and offers;
  - **prices read live from the menu**, never typed into the board;
  - schedules by time slot (breakfast, lunch …);
  - honours sold-out dishes and time slots;
  - can be cached for offline playback, with a "prices as of" indicator.
- **Wireless table-button adapter:** `table_button_gateways` plus an adapter interface `ingest_press(gateway_id, button_id, press_type)` that maps to existing `staff_calls` reasons. Mock implementation; vendor protocol `TODO(verify-with-partner-docs)` (P5-D10).

**Tests.**
- The kiosk session resets fully, so no cart or personal data leaks to the next guest.
- Kiosk orders total exactly like QR orders.
- The token screen recovers after a disconnect with no missed tickets.
- The menu board never shows a price that differs from the menu.

## 6. M17: Custom reports and expenses (delivered before M16, as requested)

**Reporting store (fixes W15).**
- Rollup collections are updated **from outbox and ledger events by job-queue consumers**, never by scanning orders on request:
  - `rollup_sales_daily` (outlet × day × channel × payment method);
  - `rollup_items_daily`;
  - `rollup_hours`;
  - `rollup_staff_daily`;
  - `rollup_expenses_monthly`.
- They are idempotent per event id, and can be rebuilt from ledgers for any date range.
- Reports read rollups only, optionally from a read replica.

**Report builder.**
- A registry of **metrics** (net sales, orders, AOV, discounts, tax, covers, food cost %, expenses …) and **dimensions** (date / week / month, outlet, channel, category, item, staff, payment method, hour).
- The user picks metrics, dimensions, filters and a range. The server validates them against the registry, so **no free-form queries** are possible.
- Every query is **tenant-scoped** at the query layer and has a row and time budget.
- Saved reports (`saved_reports`) can be **scheduled** (`report_schedules`: email, or WhatsApp as a PDF/XLSX link) through the job queue.
- Export to CSV or XLSX, generated by a job, as a short-lived private link.

**Expenses.**
- `expense_categories` (seeded: rent, salaries, utilities, maintenance, marketing, misc; editable).
- `expenses`: amount in paise, GST input fields, vendor, paid-by mode, receipt key.
- `recurring_expenses`, created monthly by a leased scheduler.
- Receipt upload with an optional **AI receipt scan into a draft** (vision client), which a person reviews.

**P&L view.** Sales (rollups) − food cost (M5 theoretical or actual, when available) − expenses (+ payroll from M13 when available) = operating profit, by month and outlet. Each line links to its source. A missing source shows "not set up", never zero.

**Permissions.** `reports.view`, `reports.build`, `expenses.manage`. The P&L is owner-only by default.

**Tests.**
- Rollup sums equal ledger sums for random ranges (property test).
- One restaurant can never see another's metrics.
- An unknown metric or dimension is rejected.
- An export matches the on-screen report.

## 7. M16: Phone orders and delivery

**Call-centre panel.**
- Caller lookup by phone: guest, past orders, saved addresses and notes, with **consent and masking rules from the privacy module**.
- An `addresses` collection per guest.
- Outlet routing by area (pincode or polygon → outlet, configurable; needs M7 for more than one outlet).
- The order goes through the POS path (`order_type: "phone"`, pricing engine, idempotency key), then to KDS and printing as usual.
- Optional telephony click-to-call or caller-ID adapter (mock) (P5-D11).

**Own delivery fleet.**
- `riders`: optionally linked to `staff_members`.
- `deliveries`: `{order_id, rider_id, status: assigned|picked_up|delivered|failed|returned, otp?, cash_to_collect_paise, events[]}`.
- **Rider cash ledger** (collected, settled, short / excess), and settlement at day close.
- Live status uses **foreground location only while a delivery is active** (P5-D5), shown to staff and optionally to the guest as a tracking link.
- The rider experience is a **"Rider" mode in the existing mobile app**: one app, a role-based home screen.

**Third-party delivery partners.** A `DeliveryPartner` adapter interface (`quote`, `create_task`, `cancel`, `track`, `webhook`) with mocks. Real partners `TODO(verify-with-partner-docs)` once access exists.

**Tests.**
- Cash ledger: collected − settled = outstanding, never a float.
- Assignment races (two dispatchers) are resolved per delivery.
- A duplicate partner webhook is applied once.
- A routing table without a match falls back to the default outlet.

## 8. M18: Marketing and payments extras

**SMS channel.**
- Sits next to WhatsApp with the same consent, quiet hours, weekly cap, monthly quota and STOP rules (new keyword handling per provider).
- **DLT** registration data stored as config: principal entity id, sender ids (headers) and approved template ids with variables. A message only sends if it matches an approved template.
- Provider adapter with a mock. Which provider, and who is the registered principal entity, is open (P5-D6).

**Gift cards and vouchers.**
- **Ledger-based:** `gift_cards` holds the code (hashed for lookup, plus the last 4 shown), issuer, expiry and status. `gift_card_ledger` records issue, load, redeem, reverse and expire entries. The balance is derived from the ledger.
- Sold through the restaurant's own gateway, or issued free as a promotion.
- Redemption is a payment method in the pricing engine, with idempotency, and partial redemption is allowed.
- Expiry runs as a scheduled job.
- **Scope: closed-loop, single restaurant (or brand).** A card usable across different restaurants may count as a regulated prepaid payment instrument (P5-D7, legal and CA).

**Tests.** Balance always equals the ledger sum; double redemption under concurrency is refused cleanly; expiry is never applied twice; a GST treatment flag is per configuration (pending the CA).

## 9. M19: Open platform

**Public REST API** (`/public-api/v1`):
- resources: orders (read, status updates), menu (read and write), stock toggles, customers (read, with consent filters);
- **API keys per restaurant**, stored hashed and shown once, with **scopes** (`orders:read`, `menu:write`, …), per-key rate limits (Redis, D2), audit log, rotation and revocation;
- OpenAPI docs published separately from the internal API (internal docs stay off in production).

**Webhooks out.**
- Subscriptions per restaurant and event type.
- Deliveries go through the **outbox, then the job queue**, signed with HMAC-SHA256 and a timestamp, retried with backoff, and dead-lettered.
- A delivery log with replay, and per-endpoint circuit breakers.

**ERP export framework.** An `ErpExporter` adapter interface (sales, tax, expenses, payroll journals). Generic CSV, Tally (from M6) and **SAP and others as mocks** `TODO(verify-with-partner-docs)`.

**Reservation platforms.** Adapters for **Zomato Dining, District, EazyDiner** behind the **M9** reservation interface, mocked until partner access. Every field is marked `TODO(verify-with-partner-docs)`, and the questions go in `docs/integrations/OPEN_QUESTIONS.md`.

**Tests.**
- A key from restaurant A can never read restaurant B.
- Scopes are enforced on every route.
- Webhook signatures verify, and replays are safe.
- Contract tests against every adapter mock.

---

## 10. Plan gating (proposed: no live prices change)

New entitlements, all **off and unlaunched** (hidden from upsell) until each module ships:

`staff_ops`, `payroll`, `staff_max` (existing), `tasks_checklists`, `ai_photo_checks` (+ `ai_photo_checks_per_month`), `kiosk_mode`, `token_display`, `menu_board`, `screens_max`, `table_buttons`, `call_centre`, `own_delivery`, `riders_max`, `delivery_partners`, `report_builder`, `scheduled_reports`, `expenses`, `pnl`, `sms_channel` (+ `sms_messages_per_month`), `gift_cards`, `public_api` (+ `api_requests_per_day`), `webhooks`, `erp_connectors`, `reservation_platforms`.

A proposed mapping to Starter / Growth Pro / Enterprise goes into `docs/plans/ENTITLEMENTS.md` for approval. Proposed: checklists, token display and expenses on Growth Pro; payroll, public API, ERP and own delivery on Enterprise.

## 11. Feature flags
`m13.attendance`, `m13.payroll`, `m13.tips`, `m14.checklists`, `m14.ai_verify`, `m15.kiosk`, `m15.token_screen`, `m15.menu_board`, `m15.table_buttons`, `m17.rollups` (shadow first: rollups computed and compared with live queries before reports switch), `m17.report_builder`, `m17.expenses`, `m16.call_centre`, `m16.delivery`, `m18.sms`, `m18.gift_cards`, `m19.public_api`, `m19.webhooks`, `m19.erp`, `m19.reservations`.

## 12. Delivery order and rollout

**Order:** M13 → M14 → M15 → M17 → M16 → M18 → M19 (as requested).

**For each module:**
1. Plan addendum.
2. Migrations (additive only).
3. Flagged code.
4. Tests (unit, real-replica-set integration, E2E for the main flow).
5. Runbook.
6. Owner help article.
7. Rollout: internal → 5 pilots → 10% → 100%.

Results go in `docs/plans/PHASE_5_RESULTS.md`.

**Rough size:**

| Module | Size | Main cost |
|---|---|---|
| M13 | XL | payroll rules, mobile check-in, rosters |
| M14 | M | — |
| M15 | L | kiosk payment flow, offline menu board |
| M17 | XL | rollup pipeline, report builder |
| M16 | XL | rider mode, live location, cash ledger |
| M18 | M | DLT config, gift-card ledger |
| M19 | L | key management, webhook delivery |

## 13. Risks

| Risk | Mitigation |
|---|---|
| Selfies and location are personal data (India's DPDP Act) | Explicit consent screen at first check-in, purpose limitation, 90-day default retention, private storage, access logged, export and delete through the existing privacy module. **Legal review before launch** |
| Biometric data | Never stored; adapters ingest punch records only |
| Statutory payroll errors | Rules as versioned config, every value marked "verify with CA", payslips show the rule version, the CA signs off before payroll is enabled |
| Gift cards as a regulated instrument | Closed-loop per restaurant only, until legal confirms otherwise |
| SMS without valid DLT registration is blocked by operators | Send only exact registered templates; a test-send flow per template |
| Reports competing with orders at peak | Rollups only, built from events off the request path; query budgets |
| Partner APIs unknown (biometric, table buttons, delivery, SMS, ERP, reservations) | Adapter + mock + contract tests; every assumption marked `TODO(verify-with-partner-docs)` |
| The mobile app is on an unreviewed branch | Review and merge it (with the injection guard in CI) before M13 / M16 mobile work |

## 14. Decisions needed

| # | Decision | Options | Recommendation |
|---|---|---|---|
| P5-D1 | Mobile app | review and merge `wip/account-deletion-legal-push` (the Expo app) first · keep mobile out of Phase 5 | **Review and merge first**: check-in and rider mode need it |
| P5-D2 | Staff without logins | separate HR records linked optionally to logins · make every staff member a login | **Separate records** + PIN check-in on a shared outlet device + optional phone login (limited "crew" role) |
| P5-D3 | Selfie use | stored as proof only · plus AI "same person as last time" check | **Proof only** at launch; a same-person check only after legal review |
| P5-D4 | Biometric devices | which vendors to support first | Tell us the devices your restaurants use; mock until then |
| P5-D5 | Rider location | foreground only while a delivery is active · background tracking | **Foreground only**: background location needs Play Store policy declarations and more consent |
| P5-D6 | SMS | provider, and who registers on DLT (platform or each restaurant) | Needs a legal and TRAI DLT check; we suggest one provider adapter and the platform registering, if allowed |
| P5-D7 | Gift cards | closed-loop per restaurant / brand · usable across restaurants | **Closed-loop** only until legal and the CA confirm RBI and GST treatment |
| P5-D8 | Kiosk payments | UPI QR via the restaurant's gateway + pay at counter · card terminals | **UPI + counter** first; card terminal adapters later |
| P5-D9 | Public API access | self-serve keys for every Enterprise restaurant · partner approval by admins | **Admin-approved partners** at launch |
| P5-D10 | Table-button hardware | which vendor | Mock until a vendor is chosen |
| P5-D11 | Telephony | caller-ID / click-to-call provider | Optional; mock until chosen |
| P5-D12 | ERP targets | SAP Business One, Zoho Books, others | Generic CSV + Tally first; others as mocks |
| P5-D13 | Timing | strictly after Phase 4 · pull M14, M15 screens, M13 attendance and M17 expenses earlier (they need nothing from Phases 1–4) | Your call; pulling them earlier gives restaurants value sooner without blocking parity work |

## 15. Questions for the CA and legal (to add to `docs/compliance/CA_QUESTIONS.md` on approval)
- PF, ESI and Professional Tax: thresholds, rates and state slabs to configure. Which wage components count.
- Payslip contents required. Records retention.
- Tips: tax treatment, and whether pooled tips pass through payroll.
- Gift cards and vouchers: GST treatment (issue versus redemption), expiry and unredeemed balances, closed-loop status.
- Selfie and location attendance under the DPDP Act: notice and consent wording, retention.
- SMS: DLT principal-entity registration (platform versus restaurant), consent records.
- Delivery riders: employee versus contractor treatment, cash-handling records.
