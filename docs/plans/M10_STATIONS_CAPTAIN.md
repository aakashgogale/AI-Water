# M10: Station-wise kitchen screens and captain mode

> Status: built on branch `feature/m10-stations-captain` (stacked on M2). No existing data or prices change:
> station progress, courses and held flags are new optional fields; the plain kitchen display is unchanged.

## What was built

### Station kitchen screens
- **One set of routing rules for paper and screens.** Stations (Printers page: Bar, Tandoor, Chinese …, matched by
  dish or section) now also drive the kitchen screens. A dish appears on the screen of the station whose printer
  prints its KOT. The rules are refactored into `printing.assign_lines`, so they can't drift apart.
- **Kitchen display tabs:** *All orders* (the existing board, unchanged), one tab per station, and *Pass*. The choice
  is remembered on each device, so the bar's tablet stays on "Bar".
- **Station screen:** only that station's dishes, oldest first, with a wait timer (red after 15 min), notes, combo
  parts and "N held for a later course". It has **Start** and **Ready** per ticket.
- **The order follows its stations:**
  - the first station to **Start** moves the order from New to Preparing (which prints its KOT, as accepting
    always did);
  - when **every** station with dishes in the order is **Ready**, and nothing is held, the order becomes **Ready**;
  - the guest's tracker and the Pass see it at once.
  
  Bumping is compare-and-set and never goes backwards, so a double tap is harmless.
- **Pass (expo) screen:** orders every station finished, each with a **Served** button.
- **Bump times:** today's average minutes from order to ready, per station, shown above the station tabs.
- A restaurant with no stations gets one "Kitchen" station.

### Captain mode
- New staff permission **Captain (table-side orders)**. The owner ticks it in Staff and types the captain's table
  numbers (empty means every table).
- The **Captain** page shows the captain's tables first: state (free, seated, wants the bill, needs you), amount due
  and held dishes. Each table has:
  - **Take order:** New order opens for that table;
  - **Fire course N:** sends the next held course;
  - **Bill:** the existing table bill drawer, to print and settle.
- **Courses and hold on New order** (table orders): each line can be C1, C2 or C3 and/or **Hold**.
  - Held dishes are billed like any dish, but stay **off the KOT and the station screens** until fired.
  - Firing prints a KOT for just those dishes, labelled "fire 2", "fire 3" …, with its own print-job key, so nothing
    prints twice.
  - An order is never marked Ready while dishes are held.
- **Enforced on the server:** a captain-only login can order, fire and settle **only at their own tables**, and only
  dine-in. Captains can see the floor and their bills, but not the kitchen screens.

## Rules followed
| Rule | How |
|---|---|
| Tenant isolation | Every query is scoped to the caller's restaurant; another restaurant bumping an order gets 404 (tested) |
| Permissions | `/v1/kds/*` needs *Orders & kitchen*. Firing: orders, captain or counter. Captain rules for POS, floor and bills, and the assigned-table check |
| Plan gating | New entitlements `kds_stations` and `captain_mode`: **on for Growth Pro and Enterprise, off for Starter**. Starter sees the upgrade lock (402 + cheapest plan). *Proposed: please confirm.* |
| Feature flags | `kds.stations` and `captain.mode` (default on; per restaurant or % off switch) |
| Money | Untouched. Held dishes are priced and billed at order time through the same pricing |
| Idempotency | Bump and fire are compare-and-set; fired KOTs have per-round keys |

## Not in this PR (needs your decision or comes later)
- **Moving single dishes between tables.** This changes the totals of existing orders, so per your rule it waits for
  your approval. Whole-table move and merge already exist.
- **AI voice ordering for staff:** a later step.
- **Mobile panel app:** lives on the unmerged `wip/account-deletion-legal-push` branch. The web panel works on phones
  meanwhile.

## How to test
1. **Printers → Stations:** add **Bar** (section "Beverages & Brews") and **Kitchen** (default). Printers are
   optional for the screens.
2. **New order:** order a coffee and fries. **Kitchen display → Bar** shows only the coffee; **Kitchen** shows only the
   fries.
3. Bump **Bar: Ready**: the order is still preparing. Bump **Kitchen: Start → Ready**: the order moves to **Pass**.
   Press **Served**.
4. **Staff:** give a login only *Captain*, tables `1, 2`. Sign in as them: **Captain** is in the menu.
5. **Take order** at table 1: fries as C1, burger as C2 + Hold. The KOT and the screen show only the fries. Press
   **Fire course 2** on the Captain page: the burger prints and appears on its station.
6. That captain trying table 3, or a parcel order, gets "not one of your tables".

## Tests
- **Backend:** 5 tests in `tests/test_kds_captain.py`:
  - station split and the order following its stations;
  - the one-station fallback, and a QR order being accepted on Start;
  - held courses off the KOT and screens until fired, with round KOTs and no double fire;
  - captain table limits;
  - plan, flag and tenant checks.
- **Existing:** printing tests still pass after the routing refactor.
