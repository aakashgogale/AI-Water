# M8: Loyalty points and referrals

> Branch `feature/m8-loyalty` (stacked on M5b). Nothing changes for restaurants that don't switch it on: earning and
> redeeming only happen when the owner turns the programme on, the plan includes it and the flag is on.
> Points are **per restaurant** (earned and spent at the same restaurant: closed loop).

## Section 3 sub-sections
| # | Sub-section | Status |
|---|---|---|
| 3.1 | Points ledger and earn rules: per ₹100, visit bonus, dish multipliers, expiry, min / max redemption | ✅ |
| 3.2 | Redemption at the counter, captain and QR menu, through the same pricing; held before saving, given back on failure or cancel | ✅ |
| 3.3 | Referral codes; both sides rewarded on the new guest's first paid order; guards (own code, not a first visit, the referrer's phone, monthly cap) | ✅ |
| 3.4 | Guest balance, history and referral code in the diner app after OTP; "use points" in the cart | ✅ |
| 3.5 | WhatsApp: "points lapse soon" reminder (consent + sending hours); expiry | ✅ (birthday and win-back need guests' birthdays and a segment: next step with Campaigns) |
| 3.6 | Prepaid wallet top-ups | ⏸ needs a legal check: a stored-value wallet may be a regulated prepaid instrument (RBI). Added to the CA / legal questions |

## How it works
- **Ledger:** `loyalty_ledger` is append-only (earn, earn reversal, redeem, redeem reversal, referral, expire, adjust).
  Each line has a key unique per restaurant. `loyalty_accounts.balance` is the projection, together with the
  guest's referral code.
- **Earning follows the order.**
  - Target: points for a **paid, live** order on what was paid for the food (after discounts, before tax); zero once
    cancelled or expired.
  - Only the difference from the ledger is posted, keyed by the order's `updated_at`. Duplicate or stale events post
    nothing, and a sweeper (every 60 s) catches missed ones.
- **Redeeming:**
  - The server re-checks the balance and the rules: at least `min_redeem`, at most `max_redeem_bp` of the bill.
  - The points discount is added to the order's discount **before tax**.
  - The points are taken atomically (never below zero) **before** the order is saved, and given back if saving fails
    or the order is cancelled.
  - **QR orders need the guest's OTP token** for the same phone.
- **Referral:** the new guest gives a friend's code (diner app or counter). On their first paid order both are
  rewarded once, within the referrer's monthly cap.
- **Expiry:** points lapse after `expiry_days` without a paid visit. Guests who agreed to messages get a WhatsApp
  reminder a week before, inside the campaign sending hours.

## Screens
- **Loyalty** (owner, new menu item):
  - programme on/off and every rule;
  - guests with points (phones masked);
  - **Adjust points** with a reason (audit-logged, posted once).
- **New order:**
  - a guest mobile box with **Points**: balance, value, and "use N points on this bill";
  - the quote shows the points discount;
  - a friend's code for a first visit.
- **Diner app:**
  - **Profile → Your points:** verify by OTP, then balance, value, referral code to share, enter a friend's code,
    history.
  - **Cart:** "Use N points (₹X off)" once verified.

## Rules followed
- **Tenants:** points are scoped to one restaurant (tested).
- **Permissions:**
  - the counter, captain and payments staff look guests up;
  - rules, members and adjustments are owner-only (tested);
  - a cook with only kitchen access is refused.
- **Plan:** entitlement `loyalty`, **Growth Pro and Enterprise** (proposed).
- **Flag:** `loyalty.program`.
- **Idempotency:** earning and the referral reward by key; the redemption hold by order; adjustments by `client_ref`.
- **OTP:**
  - 6 digits, stored hashed, 10-minute expiry, 5 attempts;
  - rate-limited per IP and per phone;
  - the token lasts 30 minutes;
  - in production without WhatsApp configured, no code is sent (no fallback that leaks it).

## Configure
- WhatsApp templates (Meta-approved):
  - `WHATSAPP_OTP_TEMPLATE` (default `loyalty_otp`, {{1}} the code);
  - `WHATSAPP_LOYALTY_TEMPLATE` (default `loyalty_points_expiring`, {{1}} restaurant, {{2}} points, {{3}} value).

## Questions for the CA
- GST on a bill paid partly with points: is the points discount a discount that reduces the taxable value (as built)?
- A prepaid wallet (3.6): RBI rules for stored value at a single restaurant.

## How to test
1. **Loyalty:** switch it on (10 points per ₹100, 1 point = ₹0.10, min 50, up to 20% of a bill).
2. **New order:** a ₹600 parcel paid by cash for 98765 00001 earns 65 points (60 + 5 visit bonus). Cancel it and the
   points go.
3. On the next bill, enter the mobile, press **Points** and tick "use": the quote shows the discount.
4. **Diner menu → Profile → Your points:** verify (the test code is shown locally), share your code, then use points
   in the cart.

## Tests
`tests/test_loyalty.py`, 8 tests:
- earning maths (discounts, visit bonus, multipliers);
- redemption limits and rule bounds;
- earning once, only when paid, and reversed on cancel;
- counter redemption (quote, order, balance), with points back and earned points reversed on cancel, and a retried
  hold taking nothing more;
- referrals (own code, unknown code, both rewarded once, first visit only);
- expiry;
- OTP sign-in and QR redemption (wrong code, another phone refused, forged token refused);
- plan, permissions, retry-safe adjustments and per-restaurant points.
