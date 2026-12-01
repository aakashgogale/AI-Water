# Inventory & Recipes v2 (M5c): plan for approval

> Builds on what is already live: M5a (`feature/m5-inventory`) and M5b (`feature/m5b-purchasing`). Nothing below
> breaks "portions per dish" (the Stock page). Waiting for approval before building.

## 1. What exists vs the brief

| Brief | Status today | Plan |
|---|---|---|
| **Level 1: Portions** (stock count per dish) | ✅ | Unchanged |
| **Level 2: Smart Simple** (key ingredients only, top 15–20 suggested) | ❌ (only off / advanced) | **Build** |
| **Level 3: Full** | ✅ raw materials, units, multi-stage recipes, vendors, POs, partial receiving | Keep |
| Units with conversion, min stock, category | ✅ | Add a separate purchase unit vs usage unit ("1 bag = 25 kg") |
| Recipes per dish, size, add-on | ✅ (versioned) | Keep |
| AI recipe drafts from dish names, reviewed before saving | ❌ | **Build** |
| Semi-finished items, multi-stage | ✅ recipes can use preps, but preps are exploded into raw materials at sale | **Build "Made 5 L" batches** (see decision D1) |
| Append-only ledger + rebuildable projection | ✅ (sale, sale_reversal, purchase, wastage, count) | Add `batch_in`, `batch_out`, `transfer` |
| Auto-deduction from every channel, idempotent; reversal on cancel / take-off | ✅ (event + 60 s sweeper; QR, POS, captain, kiosk) | Keep |
| **Auto sold-out** from ingredients, restored when stock returns; last-portion race | ❌ | **Build** (decision D2) |
| AI bill scan → draft → confirm; vendors; POs | ✅ | Add **price-change alerts** (unit cost up more than X% on receipt) |
| Wastage, one tap with reason | ✅ (with reason) | Add the fixed reasons: burnt, expired, spilled, staff meal |
| Daily quick count of key items, variance in ₹ | 🟡 counts and a variance report exist | **Build** a "Today's count" screen (key items only); a **WhatsApp reply** count (needs an approved template) |
| Suggested purchase list each morning | ❌ | **Build** (explainable: average daily use by weekday × days to the next delivery − stock; accuracy tracked) |
| Live cost and margin per dish; alert below target with a suggested price | 🟡 dish cost and margin report | **Build** the target margin, alert and suggested price |
| Reports: food cost %, consumption, wastage, variance, low / dead stock, purchases, margins | ✅ | Keep |
| Mobile-first, Hindi + English, ≤ 3 taps daily, setup wizard, explaining empty states | 🟡 mobile-friendly, English only | **Build** the setup wizard, Hindi labels for the inventory screens, daily "3-tap" home |
| Multi-outlet / central kitchen | ❌ | **Later phase** (as the brief says): the ledger's `transfer` kind is reserved now |
| Works offline (deduct on sync, once) | Deduction is server-side and keyed by order, so a synced offline order deducts once | Proven by test now; the offline POS itself is M1 |

## 2. Decisions needed (they change existing behaviour or data)

- **D1: Preps become stocked.**
  - Today a gravy used in a dish takes its raw materials at sale time.
  - With batches, "Made 5 L" takes the raw materials and adds 5 L of gravy; sales then take gravy.
  - Restaurants that already have prep recipes would switch on a date (no history rewritten).
  - Recommended: a per-prep switch "track as a batch", default off for existing preps, on for new ones.
- **D2: Auto sold-out.**
  - When a key ingredient can't cover one more portion, the dishes using it go sold out on the QR menu, POS and
    AI waiter, and come back when stock returns.
  - This changes what guests can order based on counts staff may not keep accurate.
  - Recommended: an owner switch, **off by default**, only for ingredients marked "auto sold-out", and a clear
    "sold out because paneer is 0" note on the dish.
- **D3: Last-portion race.**
  - With auto sold-out on, two simultaneous orders for the last portion: one succeeds, one gets "just sold out".
  - This needs a stock hold at order time for those ingredients (like the dish-portion stock does today).
- **D4: Plan placement.**
  - Smart Simple on Growth Pro; Full on Growth Pro and Enterprise (as M5a).
  - AI recipe drafts and the bill scan count against the AI message allowance.

## 3. Build order (one PR each, after approval)

1. **Levels + setup wizard + Smart Simple:**
   - choose level;
   - pick key ingredients (top 15–20 suggested by cost from the menu and AI drafts);
   - upgrade without losing data.
2. **AI recipe drafts:**
   - dish names → a draft recipe per dish (ingredient, quantity, unit) to review;
   - nothing is saved until confirmed;
   - target: a 60-dish menu set up in under 15 minutes.
3. **Batches (D1):**
   - "Made 5 L" in one tap;
   - `batch_out` for the inputs and `batch_in` for the prep;
   - prep stock and cost.
4. **Auto sold-out (D2, D3):**
   - holds on key ingredients at order time;
   - dish availability recomputed on every movement;
   - restore when stock returns;
   - shown on QR, POS and AI waiter.
5. **Daily routine:**
   - today's count (key items, variance in ₹);
   - one-tap wastage reasons;
   - suggested purchase list each morning;
   - WhatsApp count reply (template approval needed).
6. **Margins:**
   - target margin per dish or menu;
   - alert when a price rise drops it, with a suggested new price;
   - price-change alerts on receipts.
7. **Hindi + English labels** for the inventory screens; mobile "3-tap" home.
8. **Later:** multi-outlet (central kitchen indents, dispatch, receive, transfers).

## 4. Acceptance tests (added to the suite)

- 10,000 orders with duplicate and out-of-order events: stock exactly right; rebuild from the ledger equals live
  stock.
- Last portion, two orders at once: one succeeds, one gets "just sold out" (real replica set test for the hold).
- An order created offline and synced twice deducts once.
- Smart Simple setup with AI recipes for a 60-dish menu: timed walkthrough under 15 minutes (manual test script).
- Batches: inputs out, prep in, sale takes prep; rebuild equal; cost carried through.

## 5. Built (approved D1–D4 as recommended)

| PR | Branch | What |
|---|---|---|
| 1 | `feature/m5c-inventory-levels` | Levels (Portions / Smart Simple / Full), key-ingredient suggestions with reasons, resumable setup wizard |
| 2 | `feature/m5c-recipe-ai` | AI recipe drafts (25 dishes a round), review screen, bulk save that adds new ingredients |
| 3 | `feature/m5c-batches` | "Made 5 L" batches; batch preps taken from their own stock; dish costs still exploded |
| 4 | `feature/m5c-auto-soldout` | Auto sold-out (off by default), watched ingredients, last-portion hold on every order path |
| 5 | `feature/m5c-daily` | Today tab: count sheet, wastage reasons, suggested purchases with reasons and accuracy |
| 6 | `feature/m5c-margins` | Target food cost, suggested prices, price-rise alerts with the dishes they hit |
| 7 | `feature/m5c-hindi` | Hindi + English labels on the inventory screens |

**Still open:**
- **WhatsApp count reply:** needs a Meta-approved template and an inbound webhook.
- **Multi-outlet / central kitchen:** later phase; the `transfer` kind is reserved.
- **Last-portion race on a real replica set:** currently tested on the mock. The replica-set harness is on
  `phase-0/foundations`.
- **10,000-order acceptance run:** the duplicate / out-of-order test covers the logic at a smaller size.
