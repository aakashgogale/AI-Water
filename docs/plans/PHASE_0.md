# Phase 0: Foundations

> Status: **APPROVED 30 Nov 2026, with changes** (see §12 Decisions and §13 Order of work).
> Baseline: `docs/architecture/CURRENT_STATE.md` (weak points W1–W18 referenced below).
> Goal: make today's product unbreakable under load, and lay the primitives every later module needs:
> transactions + outbox, job queue + DLQ, idempotency, a unified pricing engine, ledgers, feature flags,
> entitlements, observability, CI and a load-test harness.
> **Principle: Phase 0 changes no visible behaviour for any restaurant** unless a decision in §12 says so.

---

## 1. Scope

| # | Workstream | Fixes | Size |
|---|---|---|---|
| A | Transactions helper + **transactional outbox** + relay | W1, W2 | L |
| B | **Job queue** with retries, backoff, DLQ, circuit breakers, admin replay screen | W4 | L |
| C | **Leases** for singleton background loops + optional separate worker process | W3, W14 | M |
| D | **Idempotency** middleware for retryable writes | §4.3 | M |
| E | **Pricing engine** (pure, versioned tax rules, rounding policies), shadow-run then cutover | W9, W10 | L |
| F | **Ledgers** (expand only): `order_events`, `payment_ledger`, `stock_movements`, `bill_revisions` + drift checks | W8, W11 | L |
| G | Concurrency: `version` fields, **per-table serialisation** for settle/move/merge/clear | W13 | M |
| H | Realtime: events emitted from the outbox, **`resync_required`** on resume gaps (web + mobile) | W12 | S |
| I | **Feature flags** (global / per-cafe / percentage, kill switch) | — | S |
| J | **Entitlements** for every future module (off by default) + `ENTITLEMENTS.md` proposal | — | S |
| K | Observability: JSON logs, `/metrics`, new health checks | W16 | M |
| L | Shared rate limiting (per IP / per cafe / per diner session) | W5 | S |
| M | Order hot-path performance (batch reads, restock memo) | W6 | S |
| N | **Load-test harness** + first results | §4.8 | M |
| O | **CI** (GitHub Actions) incl. real-MongoDB replica-set integration tests | W18 | S |
| P | Runbooks + ADRs | §8 | S |

**Handled outside the sequence:** the KOT-loss gap (W1 for kitchen events) and the 1-January bill reset (W7) ship first as hotfixes (§13). The composition fix (W9) follows its report (D5). The per-outlet bill number format must ship before 1 Apr 2027.
**Out of scope for Phase 0:** credit notes, report pre-aggregation (W15) and every M-module. Those go in Phase 1/2 plans.

---

## 2. Where the code goes (follows existing conventions)

```
backend/app/core/                 # new: cross-cutting infra, like app/ratelimit.py and app/logging.py today
  tx.py            with_transaction() + capability detection
  outbox.py        enqueue_in_tx(), relay loop
  jobs.py          enqueue(), worker loop, retry/backoff, DLQ, handler registry
  breaker.py       per-provider circuit breaker
  leases.py        acquire/renew/release named leases
  idempotency.py   FastAPI dependency + response store
  flags.py         feature flags with cache
  metrics.py       Prometheus registry + helpers
backend/app/modules/pricing/      # new pure module: engine.py, rules.py, rounding.py, tests
backend/app/modules/ledgers/      # new: order_events, payment_ledger, stock_movements, drift checks
backend/app/modules/ops/          # new admin router: jobs/DLQ, outbox, leases, flags, drift reports
backend/app/worker.py             # new entry point: `python -m app.worker` (background loops only)
backend/loadtests/                # Locust scripts + seed + README
backend/tests/integration/        # real-MongoDB tests (replica set), skipped when MONGO_TEST_URI unset
.github/workflows/ci.yml
docs/adr/, docs/runbooks/, docs/plans/ENTITLEMENTS.md, docs/plans/PHASE_0_RESULTS.md
```

All new collections are added to `INDEX_SPECS` in `database.py`, the existing mechanism.

---

## 3. Workstream details

### A. Transactions + outbox (W1, W2)
- **`core/tx.with_transaction(db, fn)`** runs `fn(session)` in a MongoDB multi-document transaction with the driver's retry on `TransientTransactionError` / `UnknownTransactionCommitResult`. At boot it detects support (replica set: yes on Atlas; mongomock and standalone: no). Without support it runs `fn(None)` sequentially and logs once at startup: `"transactions unavailable: degraded mode"`. **Production must report "transactions: on"**; the health monitor alerts otherwise.
- **`outbox` collection:** `{_id, cafe_id, event_type, data, created_at, dispatched_at: null, attempts, lease_until, aggregate: {type, id}}`, with an index on `(dispatched_at, created_at)`.
- **Writers:** the order or payment write and `outbox.insert` happen **in the same transaction**. Call sites converted in Phase 0 are the ones that drive the kitchen and money:
  `order.created` (QR, POS, group), `order.status_changed`, `payment.submitted`, `payment.approved`, `payment.after_close`, table settle.
  The other ~30 `publish()` call sites (menu, calls, feedback and so on) keep calling `EventBus.publish` directly for now. They are low-risk and converted when touched.
- **Relay** (lease-held, see C): claims undispatched rows oldest-first, calls the existing `EventBus.publish` (seq, `events` insert, push, WS, printing: **unchanged downstream**) and marks the row dispatched. Delivery is at-least-once. Downstream is already idempotent (print jobs keyed per order/kind/station, WS dedupe by seq), and the relay records the `events.seq` it produced on the outbox row so a retried relay does not double-publish.
- **Latency:** the request path also tries an immediate in-process dispatch after commit, so the realtime p95 does not wait for the relay poll. The relay is the safety net for crashes (poll every 500 ms).
- **KOT safety net** (ships first, small and independent): the print sweeper also finds orders that reached a print-trigger status more than 30 s ago with no `print_jobs` row and creates the job. This closes W1 for printing even before the outbox cutover.

### B. Job queue + DLQ + breakers (W4)
- **`jobs` collection** (MongoDB, no new infrastructure; see ADR-001):
  `{_id, type, cafe_id, payload, status: queued|running|succeeded|dead, attempts, max_attempts, run_at, lease_until, worker_id, last_error, dedupe_key (unique partial), created_at, finished_at}`.
- **Workers:** claim with `find_one_and_update({status: queued, run_at <= now} | {status: running, lease_until < now})`, which handles crash recovery. Each handler has its own timeout. Retries use exponential backoff with full jitter (`base × 2^n`, capped). After `max_attempts` the job is `dead` (that is the DLQ). There is never an external call inside a DB transaction: transactions only *enqueue*.
- **Circuit breaker per provider** (`whatsapp`, `webpush`, `printnode`, `razorpay`, `ai`, later `petpooja` and aggregators): closed/open/half-open in-process, with state exported to metrics. An open breaker reschedules jobs instead of burning attempts.
- **Migrated in Phase 0:** staff web push and guest push (today fire-and-forget), PrintNode sends, and WhatsApp daily-brief sends. Campaign dispatch already has a claimed loop and moves later. **AI waiter chat stays synchronous** (a guest is waiting); it keeps its timeout and fallback chain and gains a breaker plus metrics.
- **Admin "Jobs" screen** (new admin permission `ops.view` / `ops.manage`): queue depth per type, oldest age, DLQ list with error and payload (PII masked), **replay** and **discard**, all audit-logged.

### C. Leases + worker process (W3, W14)
- **`leases` collection:** `{_id: name, holder, expires_at}` with acquire / renew / release by CAS. Every singleton loop (sweepers, schedulers, monitor, retention, outbox relay) runs only while it holds its lease. Job workers do not need a lease; they scale out.
- **`RUN_BACKGROUND=all|none|workers-only`**, default `all` (same as today). `python -m app.worker` runs the loops without HTTP. This lets Railway run "api ×N + worker ×1–2" later (decision D3).

### D. Idempotency
- A **`Idempotency-Key` header** (fallback: the existing body `idempotency_key`) handled by a dependency `idempotent(scope)` with collection `idempotency_records {scope, cafe_id, key, request_hash, status: in_progress|done, response_status, response_body, expires_at (TTL 48 h)}`. A replay returns the stored response. The same key with a different body returns **422**. A concurrent duplicate returns **409** while the first is in progress.
- **Applied to:** `POST /v1/pos/orders`, `POST /v1/floor/tables/{n}/settle`, payment submission (QR and public), `verify-payment`, `mark-paid`, refunds, day close. QR order create keeps its current body-key behaviour and gains the header.
- **Clients:** web panel, mobile panel and diner app send a UUID per user action (generated once and reused on retry).

### E. Pricing engine (W9, W10)
- **`modules/pricing/engine.py`** is pure (no I/O): `price(lines, adjustments, tax_rules, rounding) → Quote` with per-line taxable, per-component tax (CGST, SGST, IGST, cess placeholders), service charge, discounts allocated to lines, a round-off line and totals, all in **int paise**.
- **Tax rules are data, not code:** `tax_rules` collection, versioned, `{cafe_id | "platform", version, effective_from, mode: exclusive|inclusive, default_rate_bp, item_classes: {class: {rate_bp, hsn_sac}}, service_charge_bp, service_charge_taxable, composition: bool, rounding: {tax: floor|half_up|half_even, level: line|invoice, invoice_round_to_paise: 1|100}}`. Rates are stored as **basis points (int)**, so there are no floats.
- **Compatibility profile `legacy_v1`** reproduces `compute_totals` bit-for-bit: exclusive pricing, tax and service charge on the post-discount subtotal, `floor`, invoice level, no round-off. Every existing cafe resolves to `legacy_v1` derived from its `tax_config`, so **totals do not change.**
- **Rollout:**
  1. Ship the engine plus `compute_totals` as a wrapper behind flag `pricing.engine`. When the flag is off, it is shadow mode: both run, the old result is returned, and any mismatch is logged plus counted (`pricing_shadow_mismatch_total`).
  2. After 7 days with zero mismatches, flip it on.
  3. Line-level taxes are stored on new orders (additive fields).
- **Tests:** golden tables, **property-based tests (hypothesis)** for: totals ≥ 0; sum of line taxes = invoice tax (line level); CGST + SGST = GST; inclusive price round-trips; `legacy_v1` ≡ old `compute_totals` over 100k random inputs.

### F. Ledgers: expand phase only (W8, W11)
All are append-only. Existing embedded fields stay the read path. A transaction (A) makes each dual-write atomic with the state change.

| Ledger | Written by | Idempotency | Check |
|---|---|---|---|
| `order_events {cafe_id, order_id, seq_in_order, type, from, to, actor{type,id,name}, reason, at}` | every CAS in `orders/repository`, POS create, unavailable, settle, sweeper | unique `(order_id, seq_in_order)` | backfill from `status_history[]` (script, dry-run first) |
| `payment_ledger {cafe_id, order_id, entry: attempt|captured|verified|rejected|refund_requested|refunded|reversal, method, amount_paise (signed), external {provider, id, utr}, actor, at}` | UPI submit/verify, Razorpay verify + webhook, POS pay, settle, refunds, late-payment auto-refund | unique partial `(provider, external.id, entry)` | nightly: ledger net per order vs `payment_status`; drift becomes an alert |
| `stock_movements {cafe_id, item_id, kind: sale|release|restock|set|daily_refill|adjust, qty (signed), order_id?, actor, at, balance_after}` | `reserve_stock`, `give_back`, `release_order_stock`, `set_stock`, `apply_daily_restock` | unique partial `(cafe_id, order_id, item_id, kind)` | **projection rebuild**: replay vs `menu_items.stock`, with a dry-run report in the admin ops page |
| `bill_revisions {bill_id, revision, snapshot, reason, at}` | `refresh_bill` (before it overwrites) | unique `(bill_id, revision)` | preserves what was first issued until credit notes (M6) replace in-place edits |

Large tables get time-bucketed indexes and a documented archival plan, but no partitioning yet (MongoDB). TTLs are **not** applied to ledgers.

### G. Concurrency (W13)
- **`version: int`** on `orders`, `tables`, `menu_items`, incremented by the repository helpers on every write (expand only). New endpoints may require `If-Match: <version>`; old endpoints are unchanged.
- **Per-table serialisation:** settle, move, merge and clear take a short lease `table:{cafe}:{number}` (5 s TTL, auto-released). A second concurrent action gets **409 "Another action on this table is in progress. Try again."**
- `settle_table` runs in one transaction: either every order is marked paid or none is, so the response always matches what was applied.

### H. Realtime
- Kitchen and money events come from the outbox (A).
- Resume: when `last_seq` is older than the oldest retained event, or the gap is larger than the replay limit, the server sends `{"type":"resync_required"}`. Web (`shared/realtime`) and mobile (`src/realtime`) then refetch the board instead of trusting partial replays.
- A reconnect-storm load scenario is added in N.

### I. Feature flags
`feature_flags {key, enabled_default, cafe_overrides{cafe_id: bool}, rollout_percent, kill: bool, updated_by, updated_at}` with a 15 s cache (same pattern as entitlements). `flag_on(db, key, cafe_id)` uses a stable hash of `cafe_id` for percentages. Admin page with audit log. The rule everywhere is **`flag_on(key) AND entitled(feature)`**.

### J. Entitlements
Add to `FEATURES` (all `False` / `0` in every plan's `DEFAULTS`, so there is no behaviour change):
`pos_offline, channels_aggregators, channels_max, petpooja_connector, inventory_advanced, gst_einvoice, gst_exports, multi_outlet, outlets_max, devices_max, loyalty, reservations, captain_mode, ai_owner_assistant, ai_forecasting, whatsapp_ordering, migration_petpooja, white_label`.
A new `launched: bool` attribute per feature keeps unlaunched features out of `plan_snapshot.upgrades`, so the panel does not show locks for things that do not exist yet. `docs/plans/ENTITLEMENTS.md` will propose the plan mapping for human approval. **Live prices are not touched.**

### K. Observability (W16)
- JSON log lines (`ts, level, logger, msg, request_id, cafe_id, session_id, order_id, job_id`), without mutating `record.msg`. `LOG_FORMAT=text` stays available for local development.
- `/metrics` (Prometheus format, bearer token `METRICS_TOKEN`): HTTP latency histogram per route template, outbox lag, jobs depth / oldest age / DLQ size per type, external-call latency and errors per provider, breaker state, pricing shadow mismatches, lease holders.
- New checks in the existing health monitor (with Slack/Discord alerts): outbox lag > 10 s, DLQ > 0 new in 15 min, transactions off in production, stock drift, payment-ledger drift, singleton lease not renewed.
- Sentry performance tracing via `SENTRY_TRACES_SAMPLE_RATE` (default 0). OpenTelemetry is deferred (ADR).

### L. Rate limiting (W5)
The `check_rate_limit` interface stays and gains a pluggable store: in-process (today) or shared (decision D2). New key dimensions: per cafe (public writes), per diner session (cart, order, AI) and per IP (as today).

### M. Hot path (W6)
- `price_cart_lines`: one `$in` read for all items.
- `check_stock` / `reserve_stock`: one `$in` read.
- `apply_daily_restock`: memoised per `(cafe, IST day)` in process, plus a `cafes.stock_restocked_day` CAS marker, so it runs once a day instead of on every order.
- Tests prove identical results.

### N. Load-test harness
`backend/loadtests/` (Locust, Python; ADR-003): seeding script (N outlets × menu × tables) that **refuses to run against production**, and scenarios:

| Scenario | Shape |
|---|---|
| Saturday peak | 1,000 outlets; diners load menu → cart → order; staff boards on WS |
| Busy outlet | 50 orders/min on one outlet: QR + POS + transitions + settle |
| Webhook storm | 2,000 duplicate and out-of-order Razorpay webhooks |
| Reconnect storm | 5,000 WS clients drop and resume at once |

The p95 targets from the master prompt (§4.8) are asserted. **Honest limit:** the full 1,000-outlet run needs a staging stack sized like production (decision D6). Locally only a scaled-down smoke can run. Results go in `PHASE_0_RESULTS.md` with the hardware used.

### O. CI
`.github/workflows/ci.yml` on every PR:
1. backend unit tests (mongomock);
2. **backend integration tests against a MongoDB 7 single-node replica set service**, covering transactions, change streams, outbox and leases;
3. frontend `npm test` + `npm run build`;
4. mobile `expo lint`.

A nightly scheduled load smoke runs against staging once it exists.

### P. Docs
- ADR-001 (queue and outbox on MongoDB), ADR-002 (worker topology and leases), ADR-003 (Locust), ADR-004 (pricing engine compatibility profile).
- Runbooks: DLQ replay, outbox stuck, lease stuck, stock projection rebuild, pricing shadow mismatch.

---

## 4. API additions (all new; nothing existing changes shape)

| Method & path | Who | Purpose |
|---|---|---|
| `GET /v1/ops/jobs?status=&type=&cursor=` | admin `ops.view` | list jobs / DLQ (cursor pagination) |
| `POST /v1/ops/jobs/{id}/replay` · `/discard` | admin `ops.manage` | DLQ actions (audited) |
| `GET /v1/ops/outbox/stats` · `GET /v1/ops/leases` | admin `ops.view` | lag, holders |
| `GET/PUT /v1/ops/flags[/{key}]` | admin `ops.manage` | feature flags |
| `GET /v1/ops/drift/stock?cafe_id=` · `POST .../rebuild?dry_run=true` | admin `ops.manage` | stock ledger vs projection |
| `GET /v1/ops/drift/payments?cafe_id=&day=` | admin `ops.view` | payment ledger reconciliation |
| `GET /metrics` | `METRICS_TOKEN` | Prometheus |
| Header `Idempotency-Key` on endpoints in D | clients | safe retries |
| WS message `{"type":"resync_required"}` | server → client | resume gap |

Every new admin action writes `audit_logs`. Every list uses cursor pagination.

---

## 5. Events
No new public event types. The existing types are emitted through the outbox for the converted call sites. Internal job types: `push.staff`, `push.guest`, `print.printnode`, `whatsapp.brief`, `ledger.backfill`, `drift.check`.

---

## 6. Data migrations (expand → migrate → contract)
1. **Expand:** new collections and indexes, additive fields (`version`, line taxes). Old code ignores them.
2. **Migrate:** backfill scripts (`order_events` from `status_history`, initial `stock_movements` "opening balance" per tracked dish). They are idempotent, resumable, run as jobs and dry-run first.
3. **Contract:** **none in Phase 0.** Embedded fields stay authoritative for reads until a later phase switches readers.

**Rollback:** turn the flags off (`outbox.kitchen`, `pricing.engine`, `jobs.push`, `ratelimit.shared`, `table.locks`). Each one restores the exact current path. New collections can stay.

---

## 7. Feature flags introduced
`outbox.kitchen`, `jobs.push`, `jobs.whatsapp_brief`, `jobs.printnode`, `pricing.engine` (shadow until on), `ledgers.dual_write`, `table.locks`, `ratelimit.shared`, `realtime.resync`.

---

## 8. Test plan
- **Unit:** pricing (golden + hypothesis), backoff and jitter, breaker state machine, idempotency hashing, lease CAS, flag hashing.
- **Integration (real replica set):** order + outbox atomic; crash after commit before dispatch → relay delivers exactly one `events` row and one KOT; transaction rollback leaves no outbox row; settle under two concurrent cashiers → one wins with a consistent result; lease takeover after holder death; idempotent replay and body mismatch.
- **Chaos:** kill a worker mid-job (the lease expires and another finishes it once); duplicate webhooks ×50; provider timeouts (breaker opens, jobs reschedule, then recover); drop Mongo primary during orders (driver retry, no duplicates).
- **Regression:** all 349 existing tests stay green on every commit; pricing shadow mode in production for 7 days.
- **Load:** §3 N.

---

## 9. Rollout
1. Internal / staging with all flags on.
2. Production with flags **off** (code dark) and pricing in **shadow**.
3. Enable `outbox.kitchen` + `jobs.push` for 5 pilot restaurants for 3 days, watching outbox lag, DLQ and KOT latency.
4. 10%, then 100% via `rollout_percent`.
5. `pricing.engine` on after 7 mismatch-free days.
6. `table.locks`, `ratelimit.shared` last.

---

## 10. Commit sequence (each one green)
1. `ci: add GitHub Actions with unit + replica-set integration jobs`
2. `fix(printing): sweeper creates missing KOT jobs for orders past the trigger` (the KOT safety net)
3. `feat(core): transaction helper with capability detection`
4. `feat(core): leases; singleton background loops hold a lease`
5. `feat(core): job queue, backoff, DLQ, circuit breaker`
6. `feat(ops): admin jobs/DLQ screen and API`
7. `feat(core): outbox + relay; kitchen/payment events via outbox (flag)`
8. `feat(push): staff and guest push via job queue (flag)`
9. `feat(core): idempotency dependency; apply to POS, settle, payments`
10. `feat(pricing): pure engine + legacy_v1 profile + shadow mode`
11. `feat(ledgers): order_events, payment_ledger, stock_movements dual-write + backfill`
12. `feat(floor): per-table serialisation and transactional settle (flag)`
13. `feat(realtime): resync_required on resume gaps (web + mobile)`
14. `feat(core): feature flags + admin page`
15. `feat(platform): future-module entitlements (unlaunched, off)` + `docs: ENTITLEMENTS.md`
16. `feat(obs): JSON logs, /metrics, new health checks`
17. `perf(orders): batch menu/stock reads, restock once per day`
18. `feat(ratelimit): shared store + cafe/session keys (flag)`
19. `test(load): Locust harness + seed + results`
20. `docs: ADRs, runbooks, PHASE_0_RESULTS`

---

## 11. Risks

| Risk | Mitigation |
|---|---|
| Transactions add latency and write conflicts at peak | Keep transactions small (order + outbox + ledger rows); driver retries; measured in load tests before flags go on |
| Write amplification (about 3–5 extra writes per order) | Atlas tier check in load results; indexes kept minimal; ledgers have no secondary indexes beyond their idempotency and lookup keys |
| mongomock hides transaction bugs | The integration suite on a real replica set is mandatory in CI |
| Pricing cutover changes a total | Shadow mode + mismatch metric + 7-day gate; `legacy_v1` is the default for every existing cafe |
| Background split changes deploy topology | Default `RUN_BACKGROUND=all` keeps today's single-process deploy working unchanged |
| Mixing with the unfinished work that was in the tree | Parked on `wip/account-deletion-legal-push`; Phase 0 branches from `main` |

---

## 12. Decisions (approved 30 Nov 2026)

| # | Decision | What was decided |
|---|---|---|
| D1 | Job queue / outbox store | **MongoDB.** Jobs are enqueued in the same transaction as the business write (outbox). Jobs are leased and retried with exponential backoff + jitter. Failed jobs go to a **dead-letter collection**. An admin view inspects and replays them |
| D2 | Shared rate limiting | **Redis on Railway.** If Redis is unavailable, **fail open** to the in-process limits and raise a platform alert. **Orders are never blocked because Redis is down** |
| D3 | Worker topology | **Chosen: (a)**. Everything stays in the API process; singleton loops hold leases (§3 C). `python -m app.worker` ships too, but a separate Railway worker service is added only when load tests show API p95 impact |
| D4 | Bill numbering | **Hotfix before 31 Dec 2026**: no 1-January reset, so FY 2026-27 numbering stays continuous and unique. **Indian-FY series from 1 Apr 2027**, configurable per outlet. Historical invoices are not changed. A read-only report counts, per restaurant, any duplicates or restarts the 1 Jan 2026 reset caused. Shipped as PR `hotfix/bill-number-fy-freeze`; the per-outlet format follows before 1 Apr 2027 |
| D5 | Composition scheme | **First a report** of composition restaurants and their affected bills (`scripts/report_composition_gst.py`). **Then the fix:** composition restaurants never charge GST, and the bill format becomes "Bill of Supply" with the composition declaration. Anything legal goes to the CA as a question (`docs/compliance/CA_QUESTIONS.md`), not assumed |
| D6 | Staging | **Create a staging environment.** Small by default; scaled to production size only for load tests |
| D7 | New dependencies | **Chosen:** `hypothesis` (tests), `prometheus-client` (metrics), `locust` (load tests, dev only), `redis` (already in requirements; now used for rate limiting) |
| D8 | Production MongoDB topology | **Owner to confirm.** The cluster in the local `.env` is Atlas (`mongodb+srv`), replica set `atlas-13y728-shard-0`, 3 members, MongoDB 8.0.39, so transactions are supported. Railway's `MONGODB_URI` must be checked to be the same kind. **No transaction code goes live until confirmed.** If production were standalone, the path is to move it to Atlas (or a Railway 3-node replica set) first |

## 13. Order of work (approved)
1. **Hotfix: KOT loss.** Kitchen events saved in the same write as the order and published from there (order-document
   outbox + relay). This needs no transactions, so it can ship before D8 is confirmed. PR `hotfix/kot-outbox`.
2. **Hotfix: no 1-January bill number reset** (before 31 Dec 2026). PR `hotfix/bill-number-fy-freeze`.
3. **CI** (GitHub Actions): lint + tests on every PR.
4. **Tests against a real MongoDB replica set** (in-memory / containerised replica set, not the mock) for
   everything that uses transactions.
5. Then the §10 commit sequence, on branch `phase-0/foundations` from `main`.

The unfinished work that was in the tree (account deletion, legal pages, push, mobile and desktop apps) is parked on the
local branch `wip/account-deletion-legal-push`.
