# M17: Expenses and profit & loss

> Branch `feature/m17-expenses-pnl` (stacked on M15). Nothing changes for restaurants that don't use it.
> Entitlement `expenses` (Growth Pro and Enterprise, proposed). Flag `expenses.pnl`.

## Section 6 sub-sections
| # | Sub-section | Status |
|---|---|---|
| 6.1 | Expense categories, expenses with receipts (photo or PDF), recurring expenses (monthly / weekly) | ✅ |
| 6.2 | P&L by month: sales − food cost (from inventory) − expenses; 12-month trend | ✅ |
| 6.3 | Export CSV (opens in Excel): the month's expenses and the P&L by month | ✅ (a native .xlsx file needs a new library: later if you want it) |

## How it works
- **Categories:**
  - Every restaurant starts with: rent, salaries and wages, electricity and water, gas and fuel, repairs, marketing,
    packaging, platform and bank fees, raw materials (without inventory), other.
  - Owners add, rename or hide categories.
  - A category is **food cost** or **operating**.
- **Expenses:**
  - Each records the date, category, amount (paise), GST in it (optional, for your accountant), how it was paid,
    the payee, a note and a receipt.
  - Retry-safe by `client_ref`.
  - Owners can correct one (audit-logged) or **void** it with a reason. It is never deleted, so the trail stays.
- **Recurring:**
  - Rent on the 1st, a salary on the 7th, a weekly gas cylinder, and so on.
  - Each period's expense is created once (keyed by template and period) when the month or week arrives: by an
    hourly job and whenever expenses or the P&L are opened.
  - Pausing a template stops new ones. The ones already created stay.
- **P&L for a month (IST):**
  - **Sales:** food sales after discounts (points and deals included) on orders that were made (not cancelled),
    plus the service charge. GST collected is shown separately; it isn't income.
  - **Food cost:** what those orders took from stock at their cost (advanced inventory), wastage, plus expenses
    in food-cost categories.
  - **Gross profit**, **operating expenses** by category, **net profit**, and margins.
  - Without inventory, food cost is only what you enter as raw-material expenses. The P&L says so. Purchases
    received into inventory are not expenses, so nothing is counted twice.
- **CSV safety:** cells that start with `= + - @` are escaped so a spreadsheet never runs them as formulas.

## Screens
- **Expenses & P&L** (Business menu):
  - **Expenses:** the month's total by category, the list, **Add expense** with a receipt photo, and void.
  - **Recurring** (owner): the templates, pause or resume.
  - **P&L** (owner): the month's statement, the 12-month trend, and CSV downloads.

## Rules followed
- **Tenants:** every query is scoped by restaurant (tested).
- **Permissions:**
  - new staff right **Expenses**: add expenses and see the ones they added;
  - categories, corrections, voids, recurring, P&L and exports are owner-only.
- **Paise only;** idempotent writes (client_ref; recurring by template and period).
- **Plan and flag** checked on every call.

## How to test
1. **Expenses → Add expense:** Rent ₹40,000, paid by bank, attach the receipt.
2. **Recurring:** Salary ₹15,000 every month on the 7th. This month's appears once, however often you open the
   page.
3. Take a few paid orders (with recipes set in Inventory to see food cost).
4. **P&L:** sales, food cost, gross profit, expenses by category, net profit. Download the CSV.

## Tests
`tests/test_expenses.py`:
- P&L arithmetic (sales, service charge, GST apart, stock cost, wastage, food-cost expenses, voids excluded,
  cancelled orders excluded);
- recurring created once per period (monthly, weekly, start date, paused);
- retry-safe create;
- void with reason, and edits audited;
- staff see only their own;
- owner-only P&L;
- CSV escaping;
- plan and tenants.
