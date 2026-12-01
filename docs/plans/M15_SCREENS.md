# M15: Front-of-house screens: token display, menu board, kiosk, table buttons

> Branch `feature/m15-screens` (stacked on M9). Nothing changes until an owner pairs a screen. Entitlement `screens`
> (Growth Pro and Enterprise, proposed). Flag `screens.foh`.

## Section 5 sub-sections
| # | Sub-section | Status |
|---|---|---|
| 5.1 | Token display for any TV: parcel / phone tokens "Preparing" and "Ready", a chime when one is ready | ✅ |
| 5.2 | Digital menu board: live prices and sold-out from the menu, sections in their time slots (breakfast…), pages that rotate | ✅ |
| 5.3 | Kiosk: guests order parcel at a touch screen, get a token; pay at the counter or by UPI (staff verify); resets after each order and when idle | ✅ (card / online payment at the kiosk: later, with the payment gateway) |
| 5.4 | Screen pairing with device tokens (revocable); wireless table-button adapter with a mock | ✅ |

## How it works
- **Pairing:**
  - Open `/screen` on the TV or tablet. It shows a 6-digit code (valid 10 minutes).
  - The owner opens **Screens → Add screen**, types the code and picks what the screen shows.
  - The screen receives its own device token (stored hashed on the server) and keeps it. Removing the screen
    revokes it at once.
  - Screens never see staff logins.
- **Token display:**
  - Today's orders with a token (parcel, phone, kiosk): new and preparing on the left, ready on the right (newest
    first).
  - A token leaves the board when it is handed over, or after "ready for" minutes.
  - Numbers only, never names.
- **Menu board:**
  - The same menu the diners see: prices, sold-out dishes and sections outside their time slot hidden.
  - Optionally only some sections. Pages rotate every N seconds.
- **Kiosk:**
  - The menu (dishes with sizes and add-ons; combos are ordered at the counter), a cart, then name and mobile
    (optional) and how to pay.
  - The order goes through the same path as the counter (same pricing, deals, stock, KOT printing and realtime)
    as a **parcel with a token**, source `kiosk`, and is retry-safe.
  - UPI shows the restaurant's UPI QR for the amount. The order is unpaid until staff verify it, as with any UPI
    payment.
  - Back to the start after every order, and after N idle seconds.
  - Rate-limited per screen.
- **Table buttons:**
  - A button hub is paired like a screen.
  - Its presses (mock adapter: `{button, action: call | water | bill}`) become table requests on the panel,
    exactly like a guest tapping "Call waiter".
  - Unknown buttons are listed so the owner can assign them to a table.
  - The same button and action within 30 seconds count once.

## Screens
- **Screens** (owner, new menu item under Manage): the paired screens with online / offline, what each shows and
  its settings; add, change, remove.
- **`/screen`** (the device): pairing code, then the token board, menu board, kiosk or button-hub tester.

## Rules followed
- **Tenants:** every device call is scoped to its screen's restaurant (tested).
- **Owner only:** pairing, settings and removal.
- **Plan and flag:** the plan (`screens`) and the flag (`screens.foh`) are checked on every device call, so
  downgrading stops screens.
- **Idempotency:** kiosk orders by idempotency key; button presses de-duplicated.
- **Abuse:**
  - pairing-code requests rate-limited per IP;
  - kiosk orders rate-limited per screen;
  - codes expire.

## How to test
1. Open `/screen` in another browser: it shows a code.
2. **Screens → Add screen**: type the code, pick **Token display**. The TV switches to the board.
3. **New order** → parcel → place it. The token appears under Preparing. Mark it ready in Orders: it moves to
   Ready with a chime.
4. Pair a second browser as **Kiosk**, order a dish, pick "Pay at counter". The token shows and the order is in
   Orders.
5. Pair a third as **Table buttons**, press a button on the tester: it shows under Screens to assign. Assign it
   to table 4 and press again: a request appears in Table requests.

## Tests
`tests/test_screens.py`:
- pairing (code, claim once, expired code, token one-shot);
- revoked token refused;
- token board columns;
- kiosk order (token, source, idempotent, closed restaurant, wrong kind);
- button presses (assign, de-duplicate, unknown button);
- plan, flag, owner-only and tenants.
