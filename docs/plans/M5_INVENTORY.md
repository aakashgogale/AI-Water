# M5: Inventory and recipes

> **M5a** (this PR, branch `feature/m5-inventory`, stacked on M10): Advanced mode core.
> **M5b** (next): purchasing (vendors, purchase orders, goods receipts, purchase invoices, AI purchase-bill scan,
> vendor payments), variance and dead-stock reports, and recipe versions with effective dates.
> No existing data or prices change. **Simple mode** (portions per dish on the Stock page) is untouched and remains
> the default; Advanced is switched on per restaurant by the owner and can be switched back without losing data.

## Model
| Collection | What it holds |
|---|---|
| `ingredients` | raw materials and **preps** (semi-finished: gravy, dough). Base unit g / ml / pcs, category, pack size, alert level (min) and refill level (par), `on_hand_milli` (a projection of the ledger) and `avg_cost_mp` (moving average, millipaise per base unit) |
| `recipes` | one per target: `item:<dish>`, `variant:<dish>:<size>` (replaces the dish's recipe), `addon:<dish>:<add-on>` (on top), `prep:<ingredient>` (a batch with a yield). Lines, wastage %, version |
| `recipe_versions` | every saved version, kept |
| `stock_movements` | **append-only ledger**: sale, sale_reversal, purchase, wastage, count. Signed quantity, cost at the time, a key unique per restaurant, the order or reason, who and when |

- **Quantities** are integer thousandths of the base unit (2.5 kg = 2,500,000). **Money** is integer paise.
- **Recipe maths** use exact fractions and are rounded once per order. There are no floats anywhere.
- **Multi-stage:** a dish line that uses a prep is exploded into the prep's raw materials, through its yield and
  wastage. Recipes that loop back on themselves are refused.

## Automatic deduction (every channel: QR, POS, captain, AI waiter)
- **What triggers it:** any order change (created, status, payment, a dish taken off) calls `reconcile_order`.
  - It reads the **current** order and works out what it should have consumed: its live dishes while counted (new to
    completed), and **nothing once cancelled or expired**.
  - It posts only the **difference** from what the ledger already holds for that order.
- **Idempotency:** each posting's key is order + ingredient + the order's `updated_at`. The same change seen twice
  posts once, and a stale or duplicate event re-reads the newer order and posts nothing.
- **Safety net:** a sweeper (every 60 s) re-checks orders of Advanced-mode restaurants whose stock is behind their
  latest change.
- **Rebuild:** recomputes every `on_hand` from the ledger. A dry run lists the differences; *apply* fixes them
  (owner-only, audit-logged).

## Screens (Inventory page, permission "Inventory & recipes")
- **Ingredients:**
  - add a raw material or prep;
  - stock level and Low badge, average cost per kg / L / piece;
  - **Stock in** (quantity + what was paid, so the moving-average cost updates);
  - **Waste** (reason required);
  - **Count** (shows the difference in quantity and ₹).
- **Recipes:** every dish, size, add-on and prep, with a recipe editor (ingredient, quantity, unit, wastage %, prep
  batch yield). Shows the cost per portion and food cost %.
- **Ledger:** every movement, newest first.
- **Reports:**
  - food cost % today and for the last 7 days (cost of what orders took, at the cost when taken, against sales);
  - running-low list with how much to buy to reach the refill level;
  - usage in the last 7 days.
- **Owner:** switch between Simple and Advanced.

## Rules followed
- **Tenants:** every query is scoped to the restaurant; another restaurant gets 404 (tested).
- **Permissions:** a new staff key *Inventory & recipes*; switching mode and rebuilding are owner-only (tested).
- **Plan:** entitlement `inventory_advanced`, **Growth Pro and Enterprise** (proposed). Starter sees the upgrade
  lock.
- **Flag:** `inventory.advanced` (default on).
- **Idempotency:** order deductions via keys, and manual stock in / waste / count via `client_ref`, so a retry is
  posted once (tested).
- **Audit:** mode switch, wastage, count and rebuild.

## How to test
1. Owner: **Inventory → Switch to Advanced**.
2. Add *Milk* (volume, alert below 2 L, refill to 12 L), *Coffee beans* (weight), *Sugar* (weight) and *Coffee base*
   (prep, volume).
3. **Recipes:**
   - *Coffee base*: 50 g coffee beans, batch makes 500 ml, wastage 10%;
   - *Classic Cold Coffee*: 100 ml coffee base, 200 ml milk, 10 g sugar.
4. **Stock in:** milk 10 L for ₹600, coffee 1 kg for ₹800, sugar 1 kg for ₹50. Cold coffee costs ₹21.80 (milk 1200 +
   coffee 880 + sugar 50 paise).
5. Place a POS order for 2 cold coffees: within a minute milk drops by 400 ml, coffee by 22 g, sugar by 20 g. Cancel
   it: everything comes back.
6. **Count** milk: the difference is recorded. Reports show food cost and what's running low.

## Tests
`tests/test_inventory.py`, 10 tests:
- **Units:** conversions and refusals.
- **Recipe maths:** multi-stage yield and wastage with exact numbers, sizes, add-ons, combos, cycles refused.
- **10,000 orders:** consumption equals the recipes exactly.
- **Deduction:**
  - once per order despite 5× duplicate events;
  - cancel gives everything back;
  - a dish taken off returns its share;
  - a missed event is caught by the sweeper;
  - 60 orders × 3 shuffled duplicate events match the ledger, and rebuild finds no difference.
- **Stock in / out:** purchase retry posted once; moving average; dish cost; wastage reason; count variance; low-stock
  alert and buy suggestion; a broken projection repaired by rebuild.
- **Rules:** plan, mode, permissions, owner-only actions, tenant isolation, Simple mode untouched.

The master prompt asks for the 10,000-order run with duplicate events *through the database*. That's covered at the
maths level (10,000) and through the database at 60 × 3. The full 10,000-order database run belongs in the load-test
harness (Phase 0, parked).

---

# M5b: Purchasing (branch `feature/m5b-purchasing`, stacked on M5a)

## What was built
| Piece | Notes |
|---|---|
| **Vendors** | Name (unique per restaurant), phone, GSTIN (validated), address; what you owe each one |
| **Purchase orders** | Draft → **Send** (copies a message to paste on WhatsApp) → part received → received; cancel anything not fully received. The same dish on two lines is merged. A retried create returns the first (`client_ref`) |
| **Goods received** | With or without a PO: bill number and date, lines (quantity + amount), tax. Stock goes up at the price paid (moving average); the vendor's balance goes up by the bill total. **Safe to retry and crash-proof:** the receipt is saved first under a unique client reference; each stock posting and the vendor invoice have their own keys, so a resend finishes the same receipt and posts nothing twice. PO quantities are recomputed from all receipts |
| **Vendor ledger and payments** | Invoices (+) and payments (−); outstanding per vendor and in total. **Payments are owner-only**, idempotent and audit-logged |
| **AI purchase-bill scan** | A photo of the supplier's bill becomes a **draft** on screen. Every number is re-validated; lines are matched to your ingredients by name, and a doubtful match is flagged ("Choose the ingredient"), not guessed. A unit that doesn't fit (litres of sugar) is flagged, and so are totals that don't add up. **Nothing is saved until a person presses Save**. Rate-limited per restaurant and logged with the other AI calls |
| **Reports** | Count differences (quantity and ₹), dead stock (in stock, unused for 14 days, with its value), purchases by vendor with what is still owed |

## How to test
1. **Inventory → Vendors → Add vendor** (try a wrong GSTIN: refused).
2. **Purchases → New order:** milk 20 L ₹1,200, sugar 5 kg ₹250. Press **Send**; the message is copied.
3. **Receive** 12 L now: the order shows *Part received*. Receive the rest: *Received*. Milk stock rises at the price
   paid.
4. **Receive goods → Scan bill photo:** the lines are filled in for you to check. Unknown items ask you to choose.
5. **Vendors:** the amount owed shows. **Pay** (owner) brings it down.
6. **Reports:** count differences, dead stock, purchases by vendor.

## Tests
`tests/test_purchasing.py`, 6 tests:
- a PO in two deliveries, with merge, retry, draft refused and status changes;
- receipt retries, and finishing a receipt left by a crash;
- payments owner-only and posted once, GSTIN and duplicate-name checks;
- the bill scan making a draft only, with matched, unmatched and unit-mismatch lines;
- reports and tenant isolation;
- word-matching rules.
