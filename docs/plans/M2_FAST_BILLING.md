# M2: Fast counter billing

> Status: built on branch `feature/m2-fast-billing`. It changes no existing data or prices: codes are new, optional,
> and set only by the owner (or the "Short codes" button).

## Goal
A trained cashier bills a 4-item parcel order and prints the bill in **3 key presses or fewer after picking the
dishes**, and search stays **under 100 ms on 2,000-dish menus**.

## What was built
| Piece | Where |
|---|---|
| **Short code per dish** (`12`, `PT`): 1–6 letters or digits, unique per restaurant (API check + unique index), never sent to diners | `menu/models.py`, `menu/router.py`, `database.py`, `menu/serializers.py` |
| **Auto-assign codes**: gives dishes without one the next free number, section by section; codes already set never change | `POST /v1/menu/short-codes/auto`, **Short codes** button on Menu |
| **Counter favourites**: a per-dish switch, shown as a strip on New order | item editor → *Counter billing* |
| **Recent dishes**: last 12 added on this device | `lib/posSearch.js` (local storage) |
| **Search**: code exact or prefix, name, any word, initials (`pt`), shorthand with skipped letters (`pnr tk`), word starts (`pan tik`), loose fallback | `lib/posSearch.js` (pure, tested) |
| **Keys**: `/` search · `↑ ↓` pick · `Enter` add · `3*pt` adds 3 · `Esc` clear · `F1` Cash · `F2` UPI · `F3` Card · `F4` Pay later (each places the order once priced) · after placing: `P` print bill, `N` new order | `NewOrderView.jsx` |
| **Feature flag** `pos.fast_billing` (default on): admins can switch it off for all, some restaurants, or a % (audit-logged) | `app/core/flags.py`, `GET /v1/flags`, `GET/PUT /v1/admin/flags/{key}` |
| **Plan entitlement** `pos_fast_billing`: on in every plan; the auto-assign endpoint is gated | `platform/entitlements.py` |
| Panel menu limit raised from 1,000 to 5,000 dishes | `admin/panel_router.py` |

## Rules followed
- **Tenant isolation:** codes are unique *within* a restaurant; auto-assign touches only the caller's restaurant (tested).
- **Permissions:** setting codes or favourites and auto-assigning need **Edit the menu**. Staff with only "Mark dishes
  sold out" are refused (tested).
- **Money:** no change. Prices still come from the server quote. F1–F4 wait for the fresh server price before placing.
- **Idempotency:** placing still uses the existing per-ticket idempotency key, so a double press places one order.
- **Data:** additive optional fields only; empty codes are not stored.

## Not in this PR
- **Mobile panel app:** it lives on the unmerged branch `wip/account-deletion-legal-push`, so the same keys and codes
  will be added there once it is merged.
- **Touch-first tablet variant:** the existing photo-grid view already serves tablets. A dedicated large-tile layout
  can follow if pilots ask for it.

## How to test
1. **Menu:** press **Short codes**. Every dish gets a number. Open a dish; *Counter billing* shows its code and a
   *Counter favourite* switch. Turn it on for 2–3 dishes.
2. **New order:** the Favourites strip appears. Type `12` and press Enter: that dish is added. Type `3*pt`
   (for a dish like Paneer Tikka) and press Enter: 3 are added. Try `pnr tk` and use ↑ ↓.
3. Press **F1**: the order is placed as Cash. Press **P** to print the bill, then **N** for a new order.
4. Check that a guest's QR menu does not show any code.
5. **Admin:** `PUT /v1/admin/flags/pos.fast_billing {"cafes_off": ["<cafe id>"]}`. That restaurant's New order goes
   back to the plain search.

## Tests
- **Backend:** 7 tests in `tests/test_fast_billing.py`, covering codes, uniqueness per restaurant, auto-assign,
  permissions, plan gate, flags and rollout stability.
- **Real MongoDB:** the unique index was checked on a real replica set. It builds with existing dishes, the same code
  works in two restaurants, and a duplicate in one is refused.
- **Frontend:** 8 tests in `src/tests/posSearch.test.js`, including **2,000 dishes: slowest search 20 ms**.
