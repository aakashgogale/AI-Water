"""
What each staff login may do, chosen by the owner when adding or editing them ("tick what Rahul can use").

Owners always have everything. A staff account carries a list of permission keys; an account saved before this
existed has none stored and keeps the full staff access it always had. Pages that only owners use (reports,
guest list, campaigns, staff, settings, plan) stay owner-only and are not offered here.

The rules are enforced on the server for every request a staff login makes (not just hidden in the sidebar):
the first rule matching the method and path names the permissions that open it (any one is enough). Requests
no rule mentions (signing in, the restaurant's name, announcements, help, live updates, reading the menu and the
order board that rings for new orders) stay open to every staff login.
"""
import re
from typing import Iterable, List, Optional, Set, Tuple

# key, what the owner sees on the checkbox, what it opens
STAFF_PERMISSIONS: List[Tuple[str, str, str]] = [
    ("orders", "Orders & kitchen", "Live orders, order history and the kitchen display; move orders along and take off dishes that ran out."),
    ("new_order", "Take orders at the counter", "Enter dine-in, parcel and phone orders from the panel."),
    ("payments", "Payments & refunds", "Verify UPI payments, mark orders paid, settle a table's bill, refunds and day close."),
    ("tables", "Tables & table requests", "Tables and QR codes, guests' requests (water, bill), move, merge and clear tables."),
    ("menu_availability", "Mark dishes sold out", "Switch dishes in or out of stock and update stock counts."),
    ("menu_edit", "Edit the menu", "Add and change dishes, prices, sections and photos; menu import and menu health."),
    ("deals", "Deals", "Create and change discount codes."),
    ("discounts", "Discounts on bills", "Give a discount (with a reason) on an unpaid bill: staff up to 20%, recorded with their name."),
    ("reviews", "Guest reviews", "Read guest feedback and handle complaints."),
    ("printers", "Printers", "Set up and test KOT and bill printers."),
    ("reports", "Reports", "See the sales report and the daily report (money figures: give it only to managers)."),
    ("pause_ordering", "Pause ordering", "Turn 'Accepting orders' off and on."),
    ("inventory", "Inventory & recipes", "Raw materials, recipes, stock in, wastage and counts, food cost."),
    ("reservations", "Reservations & waitlist", "Table bookings, the waitlist at the door, seating guests and no-shows."),
    ("expenses", "Expenses", "Add expenses with a receipt (petty cash, bills) and see the ones they added."),
    ("captain", "Captain (table-side orders)", "Take orders at the tables they are given, hold and fire courses, print and settle those tables' bills."),
]
ALL_PERMISSIONS: List[str] = [key for key, _, _ in STAFF_PERMISSIONS]
# Money and figures: never given by default. Staff saved without a list ("everything"), old and new, don't get these
# until the owner ticks them, so adding one of these rights never widens an existing login's access.
OPT_IN = {"discounts", "expenses", "reports"}
DEFAULT_GRANT: List[str] = [key for key in ALL_PERMISSIONS if key not in OPT_IN]

# How the rights are grouped on the Staff screen (the panel builds its sections from this, in this order).
GROUPS: List[Tuple[str, str, List[str]]] = [
    ("billing", "Billing & payments", ["new_order", "payments", "discounts", "captain"]),
    ("kitchen", "KOT & kitchen", ["orders", "printers"]),
    ("floor", "Tables & guests", ["tables", "reservations", "reviews"]),
    ("menu", "Menu & stock", ["menu_availability", "menu_edit", "deals", "inventory", "pause_ordering"]),
    ("money", "Reports & money", ["reports", "expenses"]),
]
_GROUP_OF = {key: (g, label) for g, label, keys in GROUPS for key in keys}


def catalog() -> List[dict]:
    """The rights for the Staff screen: key, label, description, group, and whether it is a money right (opt-in)."""
    out = []
    for key, label, description in STAFF_PERMISSIONS:
        group, group_label = _GROUP_OF.get(key, ("other", "Other"))
        out.append({"key": key, "label": label, "description": description, "group": group, "group_label": group_label,
                    "sensitive": key in OPT_IN})
    return out
LABELS = {key: label for key, label, _ in STAFF_PERMISSIONS}

_ANY = "*"
# (methods, path pattern, permissions any of which opens it). First match wins, so specific rules come first.
_RULES: List[Tuple[str, "re.Pattern[str]", Set[str]]] = [
    (method, re.compile(pattern), set(perms))
    for method, pattern, perms in [
        # Money
        ("POST", r"^/v1/orders/[^/]+/verify-payment$", {"payments"}),
        ("POST", r"^/v1/orders/[^/]+/refunds/", {"payments"}),
        ("POST", r"^/v1/admin/orders/[^/]+/mark-paid$", {"payments"}),
        (_ANY, r"^/v1/floor/tables/[^/]+/settle$", {"payments", "captain"}),
        (_ANY, r"^/v1/day-close", {"payments"}),
        # Orders and the kitchen
        (_ANY, r"^/v1/orders/[^/]+/(transition|unavailable)$", {"orders"}),
        ("GET", r"^/v1/admin/orders", {"orders", "payments", "tables", "captain"}),  # the payments and table screens list orders too
        (_ANY, r"^/v1/admin/orders", {"orders"}),
        ("POST", r"^/v1/pos/orders/[^/]+/discount$", {"discounts"}),
        (_ANY, r"^/v1/pos", {"new_order", "captain"}),
        # Online orders hub: the inbox is for whoever handles orders; channel settings are owner-only in the routes.
        (_ANY, r"^/v1/hub", {"orders", "new_order"}),
        (_ANY, r"^/v1/admin/bills", {"orders", "payments", "tables", "captain"}),
        ("GET", r"^/v1/floor/orders/[^/]+/bill", {"orders", "payments", "tables", "captain"}),
        (_ANY, r"^/v1/printing/(orders|tables|jobs)", {"orders", "payments", "tables", "printers", "captain"}),
        # Kitchen station screens; firing a held course is also for captains and the counter.
        ("POST", r"^/v1/kds/orders/[^/]+/fire$", {"orders", "captain", "new_order"}),
        (_ANY, r"^/v1/kds", {"orders"}),
        (_ANY, r"^/v1/inventory", {"inventory"}),
        # Loyalty: the counter, captains and cashiers look guests up (rules, members and adjustments are owner-only).
        (_ANY, r"^/v1/loyalty", {"new_order", "payments", "captain"}),
        # Reservations: the host at the door (the Tables right opens it too); settings are owner-only in the route.
        ("GET", r"^/v1/reservations", {"reservations", "tables", "captain"}),
        # Expenses: staff add theirs; categories, corrections, recurring, P&L and exports are owner-only in the routes.
        (_ANY, r"^/v1/expenses", {"expenses"}),
        (_ANY, r"^/v1/reservations", {"reservations", "tables"}),
        # Tables and guests' requests (captains see the floor and their tables' bills)
        ("GET", r"^/v1/floor", {"tables", "captain"}),
        (_ANY, r"^/v1/floor", {"tables"}),
        ("GET", r"^/v1/admin/tables", {"tables", "captain"}),
        (_ANY, r"^/v1/admin/tables", {"tables"}),
        (_ANY, r"^/v1/tables", {"tables"}),
        ("POST", r"^/v1/admin/staff-calls/", {"tables"}),
        # Menu
        (_ANY, r"^/v1/(admin/)?menu/deals", {"deals"}),
        ("PATCH", r"^/v1/menu/items/[^/]+$", {"menu_edit", "menu_availability"}),  # which fields: see the endpoint
        (_ANY, r"^/v1/stock", {"menu_edit", "menu_availability"}),
        ("POST", r"^/v1/menu/(items|categories|imports|short-codes)", {"menu_edit"}),
        ("PUT", r"^/v1/menu/imports", {"menu_edit"}),
        ("DELETE", r"^/v1/menu/imports", {"menu_edit"}),
        ("GET", r"^/v1/menu/imports", {"menu_edit"}),
        ("PATCH", r"^/v1/admin/menu/", {"menu_edit"}),
        ("DELETE", r"^/v1/admin/menu/", {"menu_edit"}),
        (_ANY, r"^/v1/menu-health", {"menu_edit"}),
        # Guests and printers
        (_ANY, r"^/v1/feedback", {"reviews"}),
        (_ANY, r"^/v1/printing", {"printers"}),
        # Reports (opt-in): the sales summary and the daily report, read-only.
        ("GET", r"^/v1/admin/reports/summary$", {"reports"}),
        ("GET", r"^/v1/briefs/daily$", {"reports"}),
        ("GET", r"^/v1/staff-activity", {"reports"}),
    ]
]


def clean(perms: Optional[Iterable[str]]) -> List[str]:
    """The known keys, in the catalog's order (unknown or repeated keys dropped)."""
    wanted = set(perms or [])
    return [key for key in ALL_PERMISSIONS if key in wanted]


def effective(stored: Optional[Iterable[str]]) -> List[str]:
    """A staff account's permissions: what was saved, or everything for accounts saved before permissions existed."""
    return DEFAULT_GRANT[:] if stored is None else clean(stored)


def to_save(requested: Optional[Iterable[str]]) -> List[str]:
    """The permissions to store for a staff login: everything when none were given; an unknown key is an error."""
    from fastapi import HTTPException, status

    if requested is None:
        return DEFAULT_GRANT[:]
    unknown = sorted(set(requested) - set(ALL_PERMISSIONS))
    if unknown:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Unknown permission: {', '.join(unknown)}")
    return clean(requested)


def needed_for(method: str, path: str) -> Optional[Set[str]]:
    """The permissions that open this request (any one of them), or None when every staff login may make it."""
    for rule_method, pattern, perms in _RULES:
        if (rule_method == _ANY or rule_method == method.upper()) and pattern.search(path):
            return perms
    return None


def captain_only(granted: Optional[Iterable[str]]) -> bool:
    """A captain login without the counter or table permissions: limited to the tables the owner gave them."""
    if granted is None:
        return False
    perms = set(granted)
    return "captain" in perms and not perms & {"new_order", "tables", "payments"}


def refusal(method: str, path: str, granted: Iterable[str]) -> Optional[str]:
    """Why a staff login may not make this request, or None when it may."""
    needed = needed_for(method, path)
    if not needed or needed & set(granted):
        return None
    names = " or ".join(LABELS[p] for p in ALL_PERMISSIONS if p in needed)
    return f"You don't have access to {names}. Ask the owner to give you access in Staff."
