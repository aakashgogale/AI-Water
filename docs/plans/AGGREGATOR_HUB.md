# Online Orders & Aggregator Hub (M3): plan for approval

> One inbox for every channel, one master menu, free payout reconciliation, and growth from direct orders.
> Builds on what exists: orders, KDS, KOT printing, tokens, menu, portion stock and inventory (M5c holds and auto
> sold-out), loyalty, kiosk / screens, reservations (its booking-platform adapter is the pattern used here).
> Partner APIs (Swiggy, Zomato, ONDC, Dunzo / Porter / Shadowfax) need partner access: until then every adapter is a
> **mock** with the same interface, and every field we have not confirmed with a partner is marked `TODO(verify)`.

## 0. Decisions needed

- **H1: Base branch.**
  - The hub needs the **job queue** (leases, retries with backoff, dead-letter queue, admin replay) from
    `phase-0/foundations` and the **order + KOT outbox** from `hotfix/kot-outbox`. Neither is in the feature stack
    (M2 → … → M5c).
  - Recommended: merge both into the hub branch first. They go to `main` before the hub anyway, and the hub then uses
    them instead of a second queue.
- **H2: Auto-accept default.** Recommended: **off**. Per channel, the owner can switch on "accept automatically
  between 11:00 and 23:00 when the kitchen has fewer than N open tickets".
- **H3: Channel price rules (pricing).**
  - Per-channel rules (e.g. Swiggy +12%, rounded to ₹5) change only the prices **sent to that channel**. The dine-in,
    QR and counter prices never change.
  - Every publish shows a diff and needs a tap.
- **H4: Overload protection.**
  - Above a threshold (open tickets or average ticket age), the hub can raise the prep time it quotes.
  - It can also **pause** a channel for N minutes and resume it by itself.
  - Recommended: raise prep time **on**, pause **off** by default (pausing loses sales and can affect ranking on the
    platform).
- **H5: Plans.**
  - Hub (inbox, menu sync, reconciliation) on Growth Pro and Enterprise.
  - The number of external channels is a plan limit (e.g. Pro 2, Enterprise unlimited).
  - Phone orders and own riders on every plan.
- **H6: Phone-order customer data.**
  - Saved addresses and caller history are personal data. They are kept per restaurant, with the existing privacy
    tools (export / erase) covering them.
  - Recommended: addresses saved only with the guest's OK, captured as a tick on the phone order.

## 1. Channels (dynamic registry)

- `channels` config per restaurant, built from a code registry: `swiggy`, `zomato`, `ondc`, `website`, `whatsapp`,
  `phone`, `qr`, `pos`, `kiosk`.
  - Each entry: enabled, credentials (encrypted, as payment keys today), auto-accept rules, prep time, price rule,
    paused-until.
- **One adapter interface:**
  - `parse_order(payload) -> ChannelOrder`
  - `verify(headers, body)` (webhook signature)
  - `accept / reject / ready / picked_up` (status back to the platform)
  - `publish_menu(menu)`
  - `set_item_stock(item, on)`
  - `pause / resume`
  - `parse_payout(file)`
- **Mocks** implement all of it, plus a panel "simulate an order" button. Real adapters replace a mock without
  touching the rest.
- **Inbound path, never lost and never doubled:**
  1. The webhook is verified and the raw payload is stored with the channel's order id. A unique key
     `(cafe, channel, external_id)` makes a duplicate webhook a no-op.
  2. The webhook answers 200 at once.
  3. A queue job turns it into an order through the **same order path as the counter** (pricing snapshot from the
     channel, stock holds, KOT, KDS, token, loyalty off for aggregator orders). The KOT and the order are written
     together through the outbox, so the KOT happens exactly once.
- **Isolation:** one queue lane and one circuit breaker per channel, so a failing channel (or its API) never blocks
  the others. Failed jobs retry with backoff, then go to the dead-letter queue, where an admin can replay them.

## 2. One inbox (web + mobile)

- **Columns:** New → Accepted / preparing → Ready → Picked up, each order showing its channel badge.
- **Timers:** the accept countdown and the platform's prep-time promise.
- **Actions:** accept with a prep time (one tap: 10 / 15 / 20 / 30 min), reject with a reason, mark ready, and
  **rider OTP check-in** (the rider's OTP or the order's last digits are checked before "picked up").
- **Overload watcher (H4):** checks every 30 s and raises prep time or pauses; every change is logged and reverses by
  itself.
- **Sound and push** for new orders; works in the mobile app with the same API.

## 3. Menu sync

- **One master menu** (the existing one); each channel sees it through:
  - its price rule;
  - per-dish overrides;
  - which dishes and sections are listed on it.
- **Publish:** a **diff preview** (added / removed / price changed / sold out per channel), then publish through the
  queue. Results are shown per channel.
- **Sold out:** one tap sets a dish sold out on all channels. Auto sold-out from inventory (M5c) and portion stock
  pushes the same sold-out to the channels.

## 4. Free reconciliation

- **Import** a payout file per channel (CSV / XLSX; `parse_payout` per adapter; column maps marked `TODO(verify)`).
- **Matched against our orders,** with flags for:
  - an order missing from the payout;
  - a payout line without an order;
  - commission different from the agreed % (per channel, with GST on commission);
  - wrong packaging or other fees;
  - an amount mismatch.
- **Dispute pack:** a CSV plus a PDF summary of the flagged orders, with our evidence (order time, items, amounts,
  status history).
- **Profit after commission:**
  - per order;
  - per dish (dish margin from inventory costs minus its share of commission and fees).

## 5. Growth

- **Parcel-bag QR:** printed on the aggregator KOT / bill slip, leading to the restaurant's own menu with a
  "direct-order" offer code (existing deals).
- **Dashboard:**
  - commission paid per channel this month;
  - direct orders that came from bag QRs;
  - commission saved by direct orders;
  - repeat guests.

## 6. Phone orders

- **Caller lookup:** type or paste a number (caller-ID integration later) to see the guest, their past orders,
  favourite dishes and saved addresses (with consent, H6).
- **One-tap repeat:** last order or any past order, through the counter's pricing (today's prices).
- **Delivery fields:** address, landmark, delivery charge; then it goes into the inbox like any channel.

## 7. Delivery

- **Own riders:** a rider list, assign an order, a rider link (no login: a token) with the address, navigation, call,
  and "picked up / delivered" with OTP or photo; cash collected goes to day close.
- **Third-party delivery** (Dunzo / Porter / Shadowfax style): an adapter interface with mocks (quote, book, track,
  cancel).

## 8. PR order (after approval)

1. **Foundation:**
   - merge the job queue and outbox (H1);
   - channel registry and config;
   - adapter interface and mocks;
   - idempotent webhook intake;
   - per-channel queue lanes and breakers.
2. **Inbox:**
   - accept / reject / prep time / ready / rider OTP;
   - auto-accept rules;
   - overload watcher;
   - web screen.
3. **Menu sync:** price rules, diff preview, publish, sold out on all channels (manual and automatic).
4. **Phone orders:** caller lookup, saved addresses, repeat; own riders and the rider link; third-party delivery
   mocks.
5. **Reconciliation:** payout import, mismatch flags, dispute pack, profit per order and per dish.
6. **Growth:** bag QR and the commission vs direct-savings dashboard.

## 9. Acceptance tests

- 200 orders in 5 minutes across channels, every webhook sent 2–3 times and some out of order: each order exists
  once, with one KOT and one stock deduction (real replica set for the outbox path).
- A channel whose adapter raises or times out: its jobs retry and dead-letter, while other channels' orders flow
  normally.
- Reconciliation on a planted payout file (missing orders, extra lines, wrong commission %, wrong fees, amount
  mismatches): every planted mismatch is flagged, and nothing else.
- Menu publish: the diff matches what is sent; one-tap sold out reaches every enabled channel; inventory auto
  sold-out propagates.

## 10. Built (approved H1–H6 as recommended)

| PR | Branch | What |
|---|---|---|
| 0 | `feature/aggregator-hub` | Job queue (phase-0) and KOT outbox merged into the stack (H1); feature sweepers now lease-held in `app/background.py`; kiosk orders use the outbox |
| 1 | `feature/aggregator-hub` | Channel registry, adapter interface + mocks, idempotent webhook intake, per-channel queue lanes and breakers, platform cancellations, Channels page |
| 2 | `feature/hub-inbox` | Inbox: accept with prep time, reject, ready, rider OTP pick-up, auto-accept rules, overload watcher (raise prep / pause and resume) |
| 3 | `feature/hub-menu-sync` | Per-platform price rules, diff preview, publish (snapshot on success), sold out everywhere (one tap or any dish going off) |
| 4 | `feature/hub-phone-delivery` | Caller lookup, saved addresses with consent, one-tap repeat, own riders with a link, third-party delivery mock |
| 5 | `feature/hub-reconciliation` | Payout import, seven mismatch flags, dispute pack, profit per order and per dish after commission |
| 6 | `feature/hub-growth` | Parcel-bag QR (WhatsApp + offer code) and commission vs direct-savings dashboard |

**Open:**
- Real Swiggy / Zomato / ONDC adapters need partner access (fields marked `TODO(verify)`).
- A direct online-ordering web page for delivery (the "website" channel), so the bag QR can open a menu instead
  of WhatsApp.
- PDF dispute summary (CSV only today).
- Rider photo proof.
- Caller-ID integration.
- The 200-order test runs on the mock database; a run on a real replica set (harness on `phase-0`) is still to do.
- `test_privacy` flakes in full runs only (passes alone): to investigate.
