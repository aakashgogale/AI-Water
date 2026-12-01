# HelloTable add-on suite (vs PetPooja marketplace): plan for approval

> Many of these exist already (built earlier in this stack). This plan lists what is there, what is missing, and
> builds only the gaps, one PR per item. Same rules as always: tenant isolation, permissions, plan gating, flags,
> paise, idempotency, tests, mobile-first.

## 1. What exists vs the brief

| # | Add-on | Already built | Gap to build |
|---|---|---|---|
| 1 | **Kiosk mode** | M15 kiosk screen (`/screen`): its own touch menu, parcel orders with a token, pay at the counter or by UPI QR, idle reset | Run the **real diner app** locked full-screen (same menu, combos, AI waiter); **voice** ordering; **pay at the kiosk** online; exit only with a staff PIN |
| 2 | **Digital menu board** | M15: live prices and sold-out, sections in their time slots, rotating pages, dark / light | **Combos and offers** pages (deals); **schedules** per board (e.g. breakfast board 7–11); **recovers after network loss** with a status dot |
| 3 | **Token display** | M15: preparing / ready, chime, numbers only; aggregator orders included (Hub) | **WhatsApp / push "your order is ready"** (consent, quiet hours); **recovers after network loss** |
| 4 | **Captain mode** | M10 web captain: assigned tables, courses, hold / fire, settle a table's bill (cash / UPI / card); AI waiter tool layer exists | **Installable mobile captain** (PWA) with an **offline order queue** (sent once on reconnect); **Hinglish voice** ordering through the AI waiter tools; **AI upsell** suggestion per ticket |
| 5 | **Table buttons** | M15 button hub (mock adapter): presses become table requests, de-duplicated, unknown buttons to assign | **Response time per request** (press → acknowledged → resolved) and a report per table, staff and hour |
| 6 | **Reservations & waitlist** | M9: booking link, phone / walk-ins, WhatsApp confirmations and reminders, no-shows, waitlist, platform adapter mock | Mobile check of the panel screens only |
| 7 | **Business website** | Storefront designer (diner page look); Hub "website" channel reserved | **One-click site** from the menu + storefront design (`/s/<slug>`): home, menu, about, hours, map, reviews; **direct ordering** (pickup / delivery) into the POS and inbox, zero commission |
| 8 | **Loyalty & referrals** | M8: points ledger, rules, expiry, redemption limits, referral codes with fraud guards, OTP, WhatsApp expiry reminder | **Cashback mode** (₹ instead of points), **blacklist** (no earning / redeeming), **balance on WhatsApp** (reply "POINTS") |
| 9 | **CRM** | Guest list, consent records, WhatsApp campaigns with consent, sending hours and caps | **Labels** (VIP, corporate …), **groups / segments** by rules, **corporate discount rules**, **SMS as backup** to WhatsApp with the same consent and caps |
| 10 | **Reports** | Sales, daily, dish insights, growth, staff activity, P&L, inventory, payouts | **Custom report builder** (metrics × dimensions × filters; save, schedule by WhatsApp / email, export CSV); **AI owner assistant** that answers only from the restaurant's own data, with the numbers it used |

## 2. Decisions needed

- **A1: Kiosk payment at the kiosk.**
  - Recommended: the restaurant's own online payment (the existing Razorpay route the diner app uses), and the
    order goes to the kitchen when paid.
  - Card machines (EDC) are later (vendor SDK).
- **A2: Captain app form.**
  - Recommended: an **installable web app (PWA)** with offline queueing, built from the web captain screen. It ships
    now on every phone.
  - The native Expo app on `wip/account-deletion-legal-push` is not merged, so captain features there come later.
- **A3: Website address.**
  - Recommended: `https://<our domain>/s/<slug>` now.
  - Custom domains (`www.restaurant.com`, with automatic SSL) as a follow-up, because they need DNS / SSL
    automation on the hosting.
- **A4: Direct online ordering on the website.**
  - Delivery needs an address and a delivery fee (a new charge) and a delivery radius.
  - Recommended: pickup and dine-in first; delivery with a flat fee and a radius per restaurant, set by the owner.
- **A5: SMS backup channel.**
  - In India SMS needs **DLT registration** (entity + templates) and a provider account (MSG91 / Gupshup / Kaleyra).
  - Recommended: a provider adapter with a **mock** until you choose and register; same consent and caps as
    WhatsApp; SMS only when WhatsApp fails or the guest has no WhatsApp.
- **A6: Corporate discount rules (pricing).**
  - Rules like "Infosys employees 10% on weekdays 12–3" apply only to guests in that group, through the existing
    deal engine. Verification is by an employee code or a guest label set by staff.
  - These change prices for those guests: your OK needed.
- **A7: Cashback (money-like).**
  - Cashback in ₹ that can only be spent at the restaurant (closed loop) is a discount, not a wallet; no top-ups.
  - Recommended as an option next to points. The CA question already on file covers it.
- **A8: AI owner assistant.**
  - Answers only from this restaurant's data, through fixed read-only tools (sales, dishes, staff, stock, guests);
    it never sees other restaurants and never writes.
  - It counts against the plan's AI allowance.
  - Recommended: Growth Pro and Enterprise.
- **A9: Plans.**
  - Kiosk, menu board, token display: `screens` (Pro).
  - Website ordering: Pro (Free gets the site without ordering).
  - CRM groups / SMS and the report builder: Pro.
  - AI assistant: Pro with the AI allowance.

## 3. PR order (after approval)

1. **Screens:**
   - board offers / combos pages and per-board schedules;
   - token "order ready" WhatsApp / push (consent, quiet hours);
   - network-loss recovery for kiosk, board and token (cached last state, back-off retry, status dot, auto-reload
     after long outages).
2. **Kiosk on the diner app:**
   - locked full-screen (wake lock, no navigation out, staff PIN to exit), idle reset, AI waiter + voice
     (browser speech, Hinglish);
   - pay at the counter or online (A1).
3. **Table buttons:** response-time tracking and a report (by table, staff, hour; slow-response alerts).
4. **Captain PWA (A2):**
   - installable, offline order queue (idempotent, sent once), Hinglish voice through the AI waiter tools, AI upsell
     per ticket;
   - settle at table (exists, mobile pass).
5. **Business website (A3, A4):** one-click site, SEO basics, direct pickup / dine-in ordering into POS and the hub
   inbox; delivery with fee and radius.
6. **Loyalty gaps (A7):** cashback mode, blacklist, WhatsApp "POINTS" balance reply.
7. **CRM (A5, A6):** labels, rule-based groups, corporate discount rules, SMS backup adapter (mock).
8. **Reports (A8):** custom report builder (save, schedule, export) and the AI owner assistant.
9. **Mobile pass on reservations** and every screen above (narrow-screen layouts, touch targets).

## 4. Acceptance (tests per PR)

- **Every feature:**
  - works at 360 px wide;
  - plan limits refuse with 402;
  - other restaurants see nothing;
  - writes are retry-safe.
- **Kiosk, board and token screens:**
  - with the API down they keep the last screen;
  - they show "reconnecting";
  - they recover without a touch when it is back (tested with a simulated outage).
- **Captain offline:**
  - orders taken offline are sent once on reconnect;
  - a duplicate send is ignored (idempotency key).
- **AI assistant:** every number it states comes from a tool call on the restaurant's own data (tested with a fake
  model); it refuses questions about other restaurants.

## 5. Build status

- **PR 1–4:** built and pushed (screens, kiosk on the diner app, table-request response times, captain PWA).
- **PR 5, business website:** built.
  - `/s/<slug>`: home, menu, about, hours, map, reviews (first names only), book a table, SEO (title, description,
    Open Graph, schema.org Restaurant). Only listed fields are public (the storefront Wi-Fi password never is).
  - "Order now" opens a pickup session in the diner app: parcel with a token, `source` "website", in the POS,
    kitchen and online-orders inbox. Gated by `website_ordering` (Pro, Enterprise) and flag `website.ordering`.
  - Own delivery (A4): owner sets a flat fee, radius, minimum order and the restaurant's location (Online orders →
    Your website). The radius is checked when the guest starts (straight-line distance); the fee is added to the
    order total, shown on the bill and the printed receipt as "Delivery charge".
  - **For the CA:** no GST is added on the delivery fee yet; confirm its treatment (composite supply with the food,
    or separate) before restaurants switch delivery on.
  - Dine-in from the website is the existing table QR; there is no separate website dine-in flow.
