# HelloTable: Current State of the Architecture

> Written 30 Nov 2026 from a read of `main` at `0760769` plus the uncommitted working tree.
> Purpose: the baseline for the PetPooja-replacement programme (see `docs/plans/PHASE_0.md`).
> Anything here marked **(unverified)** was inferred from file names or listings, not read line by line.

---

## 1. System at a glance

```mermaid
flowchart LR
  subgraph Clients
    D[Diner browser<br/>React + Vite]
    P[Restaurant panel web<br/>same React app]
    M[Panel app Android/iOS<br/>Expo RN]
    W[Windows desktop app<br/>Electron wrapper]
    A[Platform admin<br/>same React app]
  end
  subgraph Print[At the restaurant]
    PA[Android print app<br/>Kotlin]
    PB[Print Bridge<br/>Go, Windows / Raspberry Pi]
    PR[(KOT / bill printers)]
  end
  subgraph Cloud
    API[FastAPI monolith<br/>uvicorn, Railway<br/>+ 9 in-process background loops]
    DB[(MongoDB Atlas<br/>db 'Waiter')]
    R2[(Cloudflare R2<br/>uploads)]
  end
  subgraph External
    RZ[Razorpay<br/>platform subs + each restaurant's own account]
    AI[Gemini via OpenAI-compatible API]
    WA[Meta WhatsApp Cloud API]
    PN[PrintNode optional]
    WP[Web Push VAPID]
    SE[Sentry optional]
  end
  D & P & M & W & A -->|HTTPS REST /v1| API
  D & P & M & W -->|WebSocket /v1/ws + resume| API
  PA & PB -->|WS + REST agent API| API
  PA & PB --> PR
  API --> DB
  API -->|change stream on events| DB
  API --> R2 & RZ & AI & WA & PN & WP & SE
```

| Layer | Technology | Where |
|---|---|---|
| Backend | Python 3.12, FastAPI, Pydantic v2, Motor (async MongoDB) | `backend/app` (~30k lines, 35 modules) |
| Database | MongoDB Atlas (replica set: change streams work in prod) | `backend/app/database.py` |
| Cache / queue | **None in use.** `REDIS_URL`/`REDIS_ENABLED` exist in config, but no code imports redis | `backend/app/config.py` |
| Storage | Cloudflare R2 (boto3); local `uploads/` folder as fallback, served by `StaticFiles` | `modules/uploads` |
| AI | Gemini 2.5 Flash through an OpenAI-compatible client, with an ordered model-fallback chain | `modules/ai_waiter/llm_client.py`, `config.ai_providers()` |
| Web | React 18, Vite 6, Tailwind 3, TanStack Query, Zustand, axios + `openapi-fetch` (generated types) | `frontend/` (deployed on Vercel) |
| Mobile panel | Expo SDK 58, React Native 0.88, expo-router, TanStack Query, Zustand | `mobile-restaurant/` |
| Desktop | Electron 39, loads the live hosted panel; `offline.html` is only a "you are offline" screen | `desktop-app/` |
| Print agents | Android app (Kotlin, Gradle) and Print Bridge (Go, Windows service / Pi) | `print-app/`, `print-bridge/` |
| Hosting | Backend on Railway (Railpack, **a single uvicorn process**, `/health` check); frontend on Vercel | `backend/railway.json`, `vercel.json` |

---

## 2. Backend structure and conventions

- **One module per domain** under `backend/app/modules/<name>/`, usually `router.py`, `service.py`, `models.py` and `repository.py`. All routers are mounted in `app/main.py` under `/v1/...`.
- **Cross-cutting code sits at `app/` root:** `config.py` (pydantic-settings), `database.py` (connection, **all index specs in one list `INDEX_SPECS`**, idempotent seeding), `logging.py` (context vars for request, cafe and session), `ratelimit.py`, `timeutil.py` (IST helpers).
- **Schema migrations are code-first.** There is no migration tool. Indexes are reconciled at boot by `init_db_indexes`, which drops and rebuilds an index whose options changed. Data upgrades run as idempotent `update_many` calls inside `seed_initial_data`, for example `_secure_existing_admins` and the `LEGACY_PLAN_COPY` rewrite.
- **Code style:** long docstrings written in owner language, small pure helpers, explicit atomic Mongo operations (`find_one_and_update` with a guard filter) instead of read-modify-write.

### 2.1 Modules

| Area | Modules |
|---|---|
| Diner ordering | `cafes` (public menu, hours), `menu` (items, combos, deals, stock), `cart`, `group_orders`, `orders`, `bills`, `feedback`, `staff_calls`, `push` (guest), `ai_waiter` |
| Restaurant ops | `pos` (counter orders, tokens), `floor` (tables, move/merge/split/settle, guest table bill), `printing`, `dayclose`, `money` (restaurant's own Razorpay, UPI, refunds), `menu_import`, `menu_health`, `growth`, `briefs` (daily WhatsApp report), `campaigns`, `customers`, `privacy` |
| Platform | `auth_tenancy`, `platform` (plans, entitlements, settings), `billing` (subscriptions, GST invoices), `admin`, `admin_security` (roles, 2FA, audit), `health` (monitor, errors, AI usage), `restaurant_health`, `support` (tickets, "view as"), `announcements`, `uploads`, `realtime` |

---

## 3. Data model (MongoDB collections)

All tenant data carries **`cafe_id`** (a string ObjectId). There is no org, brand or outlet hierarchy: **one cafe is one tenant is one outlet.**

| Group | Collections (key fields) |
|---|---|
| Tenant & auth | `cafes` (`tax_config`, `payment_mode`, `payment_gateway.*` with encrypted secrets, `plan`, `billing.*`, `cache_version`), `staff_users` (`role` owner/staff/platform_admin, `permissions[]`, `token_version`), `sessions` (diner, TTL) |
| Menu | `menu_items` (`price_paise`, `variants[]`, `add_ons[]`, combo fields, `track_stock`, `stock`, `stock_daily`, `stock_reset_day`), `menu_categories`, `deals`, `menu_imports`, `menu_health` |
| Ordering | `carts` (TTL 24 h), `group_orders` (TTL), `orders` (embedded `items[]`, `payments[]`, `status_history[]`, `refunds[]`, `stock_lines[]`, unique partial `idempotency_key`, unique `(cafe_id, payments.utr)`), `bills` (unique `(cafe_id, bill_number)`), `tables` (`qr_token`) |
| Money | `gateway_payments` (Razorpay order/payment rows), `billing_invoices`, `billing_webhook_events` (dedupe store, TTL 180 d), `settlements`, `day_closes` |
| Realtime | `events` (unique `(cafe_id, seq)`, **TTL 48 h**), `counters` (per-cafe sequences: `event_seq`, `bill_FYxx`, `kot_no:<day>`, POS tokens) |
| Printing | `print_jobs` (unique `(cafe_id, idempotency_key)`, TTL 30 d), `printers`, `print_stations`, `print_settings`, `print_agents`, `print_pairings` |
| Growth & CRM | `diner_events`, `dish_events` (unique per visitor/day; TTL 400 d), `customers`, `consents`, `campaigns`, `campaign_messages`, `feedback`, `brief_deliveries` |
| Platform ops | `plans`, `platform_settings`, `audit_logs` (TTL 400 d), `pii_access_log`, `privacy_requests`, `system_errors`, `error_events`, `health_checks`, `platform_alerts`, `ai_calls`, `support_*`, `announcement*` |

**Money is already integer paise everywhere** (`*_paise` fields, `int()` on every calculation). There are no floats in stored money. Tax *rates* are floats (`gst_rate_percent: 5.0`).

---

## 4. Request paths that matter

### 4.1 QR order: diner scans and places an order
1. Diner scans a **signed QR** (`create_qr_token` JWT, also stored on `tables.qr_token`). `POST /v1/sessions` verifies both and issues a 4 h customer session token (`auth_tenancy/router.py:284`).
2. Cart lines are stored server-side. `POST /v1/orders` → `OrderService.create_order_from_cart` (`orders/service.py`):
   idempotency lookup → cafe open / platform not paused → resolve group cart → **re-price every line from the live menu** (`cart/pricing.price_line`) → stock check → deal discount → `compute_totals` → `reserve_stock` (atomic `$inc` with a `stock >= qty` guard, give-back on failure) → `insert_one` (a `DuplicateKeyError` on the idempotency key returns the existing order) → clear cart.
3. **After** the insert, the router calls `EventBus.publish("order.created")` (`orders/router.py:279`). That call persists to `events`, fires web push, fans out to sockets and triggers KOT printing in-process.

### 4.2 Order state machine
`orders/service.py:transition_order` holds an explicit allowed-transitions map:
`awaiting_payment → new | cancelled | expired`, `new → preparing | cancelled`, `preparing → ready | cancelled`, `ready → served | cancelled`, `served → completed`.
Each transition is a compare-and-set `find_one_and_update` that pushes an entry onto the embedded `status_history[]`. Cancel and expire release stock exactly once through a `stock_released` claim. Payment status is a separate field (`unpaid/submitted/verified/rejected/bill_requested/paid`) changed by its own CAS functions.

### 4.3 Payments
- **Restaurant's own Razorpay:** secrets are Fernet-encrypted at rest (`money/cafe_gateway.py`). There is a per-cafe webhook with signature check and dedupe by event id in `billing_webhook_events`. Late payments on closed orders auto-refund (restaurant switch).
- **Manual UPI:** UTR (regex-validated, unique per cafe via index) or a screenshot stored privately in R2. Staff approve or reject.
- **Counter:** POS `payment_method` or table settle (`floor/service.settle_table`), which allocates split payments across the table's open orders.
- Payments live **embedded in the order** (`payments[]`, `refunds[]`). There is no separate payment ledger.

### 4.4 Pricing & tax
- Line pricing: `cart/pricing.price_line`, one function for cart, QR, POS and AI-waiter-built carts. Good.
- Order totals: `orders/totals.compute_totals`, shared by carts, orders, POS and bills:
  `tax = int(taxable × gst_rate / 100)` (truncation), `service = int(taxable × sc% / 100)`, with GST and service charge both on the post-discount subtotal. There is one cafe-wide rate, **exclusive pricing only**, no per-item tax class or HSN, and no round-off line.
- `tax_config.is_composition_scheme` is stored and editable but **not read by `compute_totals`**, so a composition-scheme cafe with `gst_enabled` still charges GST.
- Bills (`bills/service.py`) copy order totals and split GST into CGST and SGST 50/50.
- Subscription invoices (`billing/gst.py`) do this correctly: Indian FY (Apr–Mar) and gapless `HT/2026-27/00001` numbering.

### 4.5 Stock
"Portions per dish" lives on `menu_items.stock`, with an atomic decrement per order, give-back on cancel or expire, a daily auto-refill (`apply_daily_restock`, checked lazily on every stock read) and `menu.stock` events. **There is no movement history:** the current number is the only record.

### 4.6 Printing (KOT and bills)
The server renders ESC/POS bytes (Indic scripts as raster) and routes them per station (item → category → default). `print_jobs` are idempotent per (order, kind, station). Delivery goes over WebSocket to the print agent, or to PrintNode. The agent acks; a 15 s sweeper retries stuck jobs on the same printer and then on the backup printer, and alerts. Shared-printer mode exists for restaurants that also run another POS. Design doc: `docs/kot-printing-plan.md`.

### 4.7 Realtime
- `EventBus.publish`: per-cafe monotonic `seq` from `counters` → insert into `events` → spawn push tasks → call in-process subscribers (WS hub, printing).
- `WebSocketHub`: ticket-authenticated sockets with role-based filtering (staff see everything; customers see their own session, group or order; print agents see only their own jobs). Clients send `{"type":"resume","last_seq":N}` and get **up to 100** missed events back.
- Cross-instance: every process tails `db.events.watch()` (change stream) and dedupes by `(cafe_id, seq)`, so horizontal scaling of sockets already works on Atlas.

### 4.8 Background work (all inside the API process, started in `lifespan`)
`run_sweeper` (expire unpaid orders, 60 s), `run_billing_sweeper`, `tail_event_store`, `run_brief_scheduler` (5 min), `run_monitor` (health checks plus Slack/Discord alerts), `run_announcement_scheduler`, `run_retention_daily`, `run_campaign_dispatcher`, `run_print_sweeper` (15 s).
They are made safe by **atomic claims**: CAS transitions, claim-then-send unique records such as `brief_deliveries` (`cafe_id`, `date`) and `campaign_messages` (`campaign_id`, `phone`), and stale-lease reclaim on campaigns. There is **no general job queue, no retry/backoff library, no dead-letter queue and no circuit breaker.** Web push and guest push are fire-and-forget `asyncio.create_task`.

---

## 5. Auth, permissions, tenancy, plan gating

| Concern | How it works today | Extension point |
|---|---|---|
| Staff / owner auth | HS256 JWT (12 h) with `token_version` revocation; account and cafe state re-checked through a 15 s per-process cache (`auth_tenancy/dependencies.py`) | — |
| Staff permissions | 10 keys (`orders`, `new_order`, `payments`, `tables`, `menu_availability`, `menu_edit`, `deals`, `reviews`, `printers`, `pause_ordering`); **server-enforced by ordered regex rules on method + path** (`auth_tenancy/permissions.py`). Owner-only pages are role-checked | Add keys to `STAFF_PERMISSIONS` and rules to `_RULES` |
| Platform admin | Roles with a permission catalogue (`admin_security/permissions.py`), TOTP 2FA, login events, audit log, read-only "view as restaurant" sessions | Add `*.view` / `*.manage` keys |
| Diner | Signed QR → customer session JWT (4 h); WebSocket ticket 60 s | — |
| Tenant isolation | `TenantRepository` forces `cafe_id` into every query; `tests/test_tenant_isolation.py`. Many modules still call `db.<collection>` directly with a hand-written `cafe_id` filter. **There is no database-level enforcement** (MongoDB has no row-level security) | A lint or test that flags tenant collections queried without `cafe_id` |
| Plan gating | `platform/entitlements.py`: a typed `FEATURES` registry (bool / int), `DEFAULTS` per plan, admin-editable per plan in `plans.entitlements`, `require_feature` / `check_count` returning **402 + `X-Plan-Limit` / `X-Upgrade-Plan`**, and "cheapest unlocking plan" | Add features to `FEATURES` and `DEFAULTS` |
| Feature flags | **None.** There are only platform kill switches in `platform_settings` (ordering paused, diner online payments, campaigns paused) | New |
| Secrets | Restaurant Razorpay secrets: Fernet derived from `SECRET_KEY`. Platform keys: env vars. PrintNode API key stored **plain** in `print_settings` | Reuse `cafe_gateway.encrypt` |

---

## 6. AI waiter tool layer
`modules/ai_waiter/`: `context.py` builds the prompt (menu index plus the current cart), `tools.py` defines OpenAI-style function tools (`get_item_details`, `add_item`, `update_line`, …, `checkout`, which hands off to the diner and never places the order) executed by `AIWaiterToolExecutor` through the normal `CartService`, so prices still come from `price_line`. `llm_client.py` runs the provider fallback chain, and `ai_calls` logs usage and quota. **This is the pattern to reuse for the owner assistant (M11) and staff voice ordering (M10):** a tool registry over existing services with no model-written queries.

---

## 7. Clients

| Client | Notes |
|---|---|
| `frontend/` | One SPA for three areas: `modules/user` (diner), `modules/restaurant` (29 panel views incl. `NewOrderView` = counter POS, `KitchenView` = KDS), `modules/admin` (25 views). `shared/realtime` handles WS with resume. Tests: 2 plain-node scripts (`cartCalculation`, `smartSearch`) |
| `mobile-restaurant/` | Expo app mirroring the panel (32 screens). `lib/kot.js` plus `wakeLock`. Built with EAS |
| `desktop-app/` | Electron window around `https://app.hellotable.in/restaurant/orders`. **No local data and no offline billing**: when offline it only shows `offline.html` |
| `print-app/`, `print-bridge/` | Print agents (see §4.6). Shared-printer mode in print app 1.0.4 |

---

## 8. Tests, CI/CD, deployment

- **Backend:** 59 pytest files, **349 tests, all passing** (about 2 min locally on 30 Nov 2026). They run on **`mongomock-motor`**, which means **no multi-document transactions and no change streams**. Behaviour that needs a real replica set is untested.
- **Frontend:** 2 node scripts. No component, E2E or browser tests.
- **CI: none.** There is no `.github/` directory. Tests run only when someone runs them.
- **Load tests: none.**
- **Deploy:** Railway auto-builds the backend (Railpack, `uvicorn app.main:app`, one process, `/health`; `/ready` pings Mongo). Vercel builds the SPA. Windows installer via `electron-builder`; Android via EAS; print app via Gradle and published to R2 (`backend/scripts/publish_print_app.py`).
- **Observability:** plain-text logs with `req=`, `cafe=`, `session=` appended; optional Sentry; an in-app health monitor with checks, alerts (Slack/Discord) and error grouping (`system_errors`). No metrics endpoint and no tracing.

---

## 9. Known weak points (under load and for the roadmap)

Ordered roughly by risk. File references are to `backend/app/`.

| # | Weak point | Evidence | Impact |
|---|---|---|---|
| W1 | **No outbox.** Order or payment writes and their event are separate operations; the KOT print is triggered by an in-process subscriber of that event | `orders/router.py:279`, `printing/service.on_domain_event`, `realtime/event_bus.publish` | A crash, deploy or exception between insert and publish means **no KOT, no panel alert and no push**. The print sweeper only retries jobs that already exist |
| W2 | **No transactions anywhere** | grep: no `start_session` / `with_transaction` | Multi-document effects (order + stock + cart, settle across orders) can half-apply. Today this is mitigated by compensation (`give_back`) |
| W3 | **Every background loop runs in every process** | `main.py` lifespan | Scaling to N instances multiplies sweeper and scheduler DB load by N. Safe thanks to CAS claims, but wasteful, and new jobs must remember to claim |
| W4 | **No job queue, retries, DLQ or circuit breakers** for external calls | push via `create_task`, WhatsApp and PrintNode inline | Lost notifications on restart; a slow provider ties up request handlers; nothing to replay |
| W5 | **Rate limiting is in-process memory** | `ratelimit.py` `_BUCKETS` | Limits multiply with instances and reset on deploy. No per-restaurant or per-session dimension |
| W6 | **N+1 reads on the order hot path** | `price_cart_lines` one `find_one` per line; `check_stock` one per dish; `apply_daily_restock` (`update_many` + `find`) runs on **every** stock check and reserve | QR order p95 grows with cart size; extra write load at peak |
| W7 | **Bill numbering does not follow the Indian FY** | `bills/service._get_next_bill_number` uses `FY{UTC year %y}` and resets 1 Jan | The series spans Jan–Dec; GST requires a per-FY (Apr–Mar) series. **Compliance bug** |
| W8 | **Issued bills are edited in place** | `bills/service.refresh_bill` (called from `orders/unavailable.py:319`) | Violates "invoices never edited"; no history of what was first issued |
| W9 | **Composition scheme flag is ignored** | `orders/totals.compute_totals` | Composition dealers may not collect GST from customers. **Compliance bug** if any cafe has both flags on |
| W10 | **Tax model is too simple** for parity | one rate, exclusive only, `int()` truncation, no HSN, no per-item rate, no round-off | Blocks M6 (GST), M3 (aggregators send their own taxes), M4 (PetPooja tax mapping) |
| W11 | **No ledgers** for order events, payments or stock | embedded `status_history[]`, `payments[]`; stock is a bare number | No rebuildable projections, no reconciliation, and stock drift cannot be detected |
| W12 | **Realtime resume is capped and silently lossy** | `get_events_after(limit=100)`, `events` TTL 48 h | A device offline through a busy service misses events with no "resync" signal |
| W13 | **Table settlement is not serialised** | `floor/service.settle_table`: per-order CAS but no table lock; reports `paid_paise` even if some orders failed CAS | Two cashiers settling at once can record a split that does not match what was applied |
| W14 | **Single uvicorn process in prod** | `railway.json` start command | No horizontal headroom configured yet (the design mostly allows it) |
| W15 | **Reports aggregate live `orders`** | 35 `.aggregate(` calls across admin, growth, health and campaigns | Heavy reports compete with order traffic at peak |
| W16 | **Log formatter mutates `record.msg`** | `logging.StructuredLogFormatter.format` | Context is appended once per handler (duplicated if a second handler is added). Logs are not JSON, so they are hard to query |
| W17 | **Secrets inconsistency** | `print_settings.printnode_api_key` stored in plain text | Minor; should use the same encryption as the gateway |
| W18 | **No CI and no real-DB tests** | — | Regressions are caught only by manual runs |

### Strengths to keep
- Money in paise everywhere; server re-prices every line; one line-pricing function across channels.
- Atomic CAS state transitions; idempotent order creation; idempotent print jobs; webhook signature check and dedupe.
- Per-cafe event sequence with resume, and change-stream fan-out across instances.
- Typed, admin-editable entitlements with 402 + "cheapest plan" upsell.
- Server-enforced staff permissions; audit log; 2FA; encrypted gateway secrets.

---

## 10. Uncommitted work in the tree (30 Nov 2026)
Modified, not committed: `main.py`, `auth_tenancy/dependencies.py`, `cafes/public.py`, `push/*`, several admin and diner views, `vite.config.js`, `AppRoutes.jsx`. New: `auth_tenancy/account_deletion.py`, `frontend/src/modules/legal/`, `restaurant/lib/wakeLock.js`.
Parked on 30 Nov 2026 on the local branch `wip/account-deletion-legal-push`; Phase 0 branches from `main`.
