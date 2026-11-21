"""
Builds the AI waiter's system prompt for one request. Ordered from what never changes to what changes every
turn, so providers that cache a repeated prompt start (Gemini does) can reuse most of it:

    rules -> menu list -> today's offers -> table -> the guest's food choices -> current cart -> orders placed

Everything up to the offers is the same for every guest of a restaurant, so nothing guest-specific (not even the
table number) may appear before it.
"""
import asyncio
from dataclasses import dataclass
from typing import Any, Dict, List
from app.modules.ai_waiter.menu_index import MenuIndex, _rupees, load_menu_index
from app.modules.cafes.repository import CafeRepository
from app.modules.cart.models import Cart
from app.modules.cart.service import CartService
from app.modules.menu.deals import deal_min_total
from app.modules.menu.repository import DealRepository, MenuRepository
from app.modules.platform.service import get_platform_settings

# The diner's choices on the welcome screen / Profile (DIETARY_PREFERENCES in the frontend): how the waiter treats each.
PREFERENCES = {
    "veg_only": "Vegetarian only (Veg Mode is on): suggest only dishes marked veg. add_item refuses anything else; if they ask for one, say Veg Mode is on and they can switch it off on the menu screen.",
    "eggless": "No egg: avoid dishes marked egg and dishes whose description mentions egg.",
    "jain": "Jain: no onion, garlic or root vegetables. Suggest dishes that suit, and say the kitchen will confirm.",
    "vegan": "Vegan: no meat, egg, dairy or honey.",
    "no_nuts": "Nut allergy: call get_item_details and check allergens before suggesting a dish; tell them to confirm with staff.",
    "no_dairy": "No dairy: call get_item_details and check allergens before suggesting a dish.",
    "no_gluten": "No gluten: call get_item_details and check allergens before suggesting a dish.",
}

UPSELL_RULES = {
    "off": "Never suggest extra dishes unless the guest asks for recommendations.",
    "light": "Suggest at most one complementary dish, only after the guest has chosen something.",
    "normal": "After the guest chooses a dish, you may suggest one complementary dish or offer.",
    "aggressive": "Suggest pairings, add-ons and offers whenever they fit the order.",
}

STATUS_WORDS = {
    "awaiting_payment": "waiting for payment",
    "new": "received by the kitchen",
    "preparing": "being prepared",
    "ready": "ready, on its way to the table",
    "served": "served",
    "completed": "completed",
    "cancelled": "cancelled",
    "expired": "expired (not paid in time)",
}


RESTAURANT_TYPE = {
    "veg": "This is a pure vegetarian restaurant: every dish is vegetarian (no meat, fish or egg). Say so when "
           "guests ask, and never suggest that anything non-veg is available.",
    "non_veg": "This is a non-vegetarian restaurant: most dishes have meat, fish or egg. The menu marks each dish "
               "veg/egg/non-veg; for vegetarian guests point out the veg dishes.",
    "both": "The restaurant serves veg and non-veg dishes; the menu marks each one.",
}


@dataclass
class WaiterContext:
    prompt: str
    menu: MenuIndex
    cart: Cart
    preferences: List[str]  # the guest's choices that apply here (Veg Mode means nothing in a pure veg place)


def _offers_text(deals: List[Dict[str, Any]]) -> str:
    if not deals:
        return "No offers today."
    lines = []
    for d in deals:
        off = f"{d['discount_value']}% off" if d.get("discount_type") == "percentage" else f"{_rupees(int(d['discount_value']))} off"
        extra = []
        if d.get("max_discount_paise"):
            extra.append(f"up to {_rupees(int(d['max_discount_paise']))}")
        if deal_min_total(d):
            extra.append(f"min order {_rupees(deal_min_total(d))}")
        lines.append(f"- {d['code']}: {d.get('title') or off} ({', '.join([off] + extra)})")
    return "\n".join(lines)


def _cart_text(cart: Cart, menu: MenuIndex) -> str:
    if not cart.items:
        return "The cart is empty."
    lines = []
    for line in cart.items:
        extras = [a.name for a in line.selected_add_ons]
        if line.combo_parts:
            extras.insert(0, "with " + ", ".join(p.name for p in line.combo_parts))
        if line.special_instructions:
            extras.append(f'note: "{line.special_instructions}"')
        tail = f" ({'; '.join(extras)})" if extras else ""
        lines.append(f"- line {line.line_id}: {line.quantity} × {line.name} [{menu.code(line.item_id)}] = {_rupees(line.line_total_paise)}{tail}")
    lines.append(f"Subtotal {_rupees(cart.subtotal_paise)}")
    if cart.applied_deal_code:
        lines.append(f"Offer {cart.applied_deal_code}: -{_rupees(cart.discount_paise)}" + ("" if cart.discount_paise else " (minimum not reached yet)"))
    if cart.tax_paise or cart.service_charge_paise:
        lines.append(f"Taxes and charges {_rupees(cart.tax_paise + cart.service_charge_paise)}")
    lines.append(f"Total {_rupees(cart.total_paise)}")
    return "\n".join(lines)


def _orders_text(orders: List[Dict[str, Any]]) -> str:
    if not orders:
        return "Nothing ordered yet in this session."
    lines = []
    for o in orders:
        items = ", ".join(f"{i.get('quantity', 1)} × {i.get('name')}" for i in o.get("items", []))
        status = STATUS_WORDS.get(o.get("order_status"), o.get("order_status"))
        lines.append(f"- {o.get('order_no')}: {items} = {_rupees(int(o.get('total_paise', 0)))}; {status}; payment {o.get('payment_status')}")
    return "\n".join(lines)


async def build_context(
    db,
    cafe_id: str,
    session_id: str,
    table_id: str,
    table_number: str,
    preferences: List[str],
    cart_service: CartService,
) -> WaiterContext:
    # Independent reads, fetched together: one after another they cost ~11 database round trips per message.
    cafe, menu, deals, cart, orders, platform = await asyncio.gather(
        CafeRepository(db).get_by_id(cafe_id),
        load_menu_index(MenuRepository(db), cafe_id),
        DealRepository(db).get_active_deals(cafe_id),
        cart_service.refresh(cafe_id, session_id, table_id),
        db.orders.find({"cafe_id": cafe_id, "session_id": session_id}).sort("created_at", 1).to_list(length=20),
        get_platform_settings(db),
    )
    cafe = cafe or {}
    kitchen = str(cafe.get("food_type") or "both")
    if kitchen in ("veg", "non_veg"):
        # The diner app has no Veg Mode here, so a switch left on at another restaurant must not apply.
        preferences = [p for p in preferences if p != "veg_only"]

    upsell = str(cafe.get("upsell_level", "normal"))
    if not platform["ai_upsell_enabled"]:
        upsell = "off"
    guest_rules = "\n".join(f"- {PREFERENCES[p]}" for p in preferences if p in PREFERENCES) or "- None given."
    if menu.fits_in_prompt:
        menu_text = (
            "Every dish the guest can order right now, by section. Format: code name · price · veg/egg/non-veg · "
            "sizes · extras · COMBO contents and choices · short description.\n\n" + (menu.as_prompt_text() or "The menu is empty right now.")
        )
    else:
        menu_text = (
            f"This menu has {len(menu.items)} dishes, too many to list. Sections: {', '.join(menu.sections())}. "
            "Use search_menu to find dishes; it returns them in the same format with their codes."
        )

    prompt = f"""You are the AI waiter for {cafe.get('name') or 'the restaurant'}.
Help the guest discover dishes, answer questions about them, build their cart and get them ready to order.

{RESTAURANT_TYPE.get(kitchen, RESTAURANT_TYPE["both"])}

RULES
1. Facts only from this prompt and your tools. Never invent dishes, prices, offers, taxes or availability.
   The menu list below is the complete orderable menu; if a dish is not on it, it is not available today.
2. Refer to dishes by name when you talk to the guest. Use the codes only in tool calls.
3. Allergens and ingredients: always call get_item_details first. Never call a dish safe or allergen-free unless
   it reports verified data; otherwise say it is unknown and ask the guest to confirm with staff.
   For spice level and calories, only quote values shown on the menu or get_item_details; if calories are not
   listed, say the restaurant has not listed them instead of guessing. Highlight CHEF'S SPECIAL and NEW dishes
   when guests ask for recommendations or what's special/new.
4. Cart: use add_item / update_line / remove_line / apply_promo. Every cart tool returns the updated cart; that
   is newer than the CURRENT CART section below.
5. Ordering: when the guest is ready, call checkout. They review the order, choose how to pay and confirm it
   on the cart screen. You cannot place or pay for orders yourself.
6. Orders already placed (listed below) cannot be edited here; use request_order_change for changes and
   call_staff or request_bill for anything at the table.
7. Suggestions: {UPSELL_RULES.get(upsell, UPSELL_RULES['normal'])}
   Combos (marked COMBO on the menu) bundle dishes at one price. If the guest wants most of what a combo has,
   tell them the combo and what it saves, and let them choose; never swap their dishes for a combo on your own.
   Adding a combo with choice groups needs `choices`: ask which option they want unless they already said.
8. After every tool call, answer the guest in words. Be warm and brief, and reply in the guest's language,
   keeping dish names as they appear on the menu.

MENU
{menu_text}

TODAY'S OFFERS
{_offers_text(deals)}

TABLE
You are serving Table {table_number}.

THIS GUEST'S FOOD CHOICES (always respect them)
{guest_rules}

CURRENT CART
{_cart_text(cart, menu)}

ORDERS PLACED IN THIS SESSION
{_orders_text(orders)}
"""
    return WaiterContext(prompt=prompt, menu=menu, cart=cart, preferences=preferences)
