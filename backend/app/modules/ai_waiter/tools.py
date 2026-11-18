"""
The AI waiter's tools. The menu list and the diner's cart are already in the prompt (see context.py), so tools
are only for what the prompt does not hold (a dish's full details, allergens) and for changing things (the cart,
calling staff). The waiter never places an order itself: `checkout` hands the cart to the diner, who confirms
and pays on the cart screen.
"""
import json
import re
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Set
from app.modules.ai_waiter.menu_index import MenuIndex, _rupees
from app.modules.cafes.repository import CafeRepository
from app.modules.cart.models import Cart
from app.modules.cart.service import CartService
from app.modules.menu.repository import DealRepository
from app.modules.menu.deals import deal_min_total
from app.modules.menu.serializers import food_type
from app.logging import logger

_ITEM = {"type": "string", "description": "The dish's code from the menu list (e.g. \"a1b2c3\")"}
_LINE = {"type": "string", "description": "The cart line's id from the current cart (e.g. \"9f3c2a1b\")"}


def _fn(name: str, description: str, properties: Dict[str, Any], required: Optional[List[str]] = None) -> Dict[str, Any]:
    params: Dict[str, Any] = {"type": "object", "properties": properties}
    if required:
        params["required"] = required
    return {"type": "function", "function": {"name": name, "description": description, "parameters": params}}


BASE_TOOLS: List[Dict[str, Any]] = [
    _fn(
        "get_item_details",
        "Full details of one dish: description, sizes, add-ons, preparation time and allergens. Call it before "
        "answering any allergen or ingredient question, and when the guest asks about a dish in detail.",
        {"item": _ITEM},
        ["item"],
    ),
    _fn(
        "add_item",
        "Add a dish to the guest's cart. A dish with sizes needs `size`; ask the guest if they have not said.",
        {
            "item": _ITEM,
            "quantity": {"type": "integer", "description": "How many, 1 to 50", "default": 1},
            "size": {"type": "string", "description": "Size name as listed, e.g. \"Half\" or \"Full\""},
            "add_ons": {"type": "array", "items": {"type": "string"}, "description": "Add-on names from get_item_details"},
            "note": {"type": "string", "description": "Cooking note for the kitchen, e.g. \"less spicy\""},
        },
        ["item"],
    ),
    _fn(
        "update_line",
        "Change the quantity or the note of one line already in the cart. Quantity 0 removes the line.",
        {
            "line_id": _LINE,
            "quantity": {"type": "integer", "description": "New quantity, 0 to 50"},
            "note": {"type": "string", "description": "New cooking note; empty string clears it"},
        },
        ["line_id", "quantity"],
    ),
    _fn("remove_line", "Remove one line from the cart.", {"line_id": _LINE}, ["line_id"]),
    _fn(
        "apply_promo",
        "Apply one of today's offers to the cart by its code. Only one code can be on the cart.",
        {"code": {"type": "string", "description": "Offer code from the offers list"}},
        ["code"],
    ),
    _fn("remove_promo", "Take the offer code off the cart.", {}),
    _fn(
        "checkout",
        "Call when the guest is ready to order. It shows them their cart with a button to review, choose how to "
        "pay and confirm. It does not place the order; the guest does that.",
        {},
    ),
    _fn(
        "call_staff",
        "Ask a staff member to come to the table (water, cutlery, help, a complaint).",
        {"reason": {"type": "string", "description": "Short reason, e.g. \"needs water\""}},
        ["reason"],
    ),
    _fn("request_bill", "Tell the staff the table would like the bill. Returns the amount left to pay for the whole table.", {}),
    _fn(
        "request_order_change",
        "An order already sent to the kitchen cannot be edited here. This asks the staff to change or cancel it.",
        {
            "order_no": {"type": "string", "description": "Order number from the placed orders list, e.g. \"ORD-1A2B3C\""},
            "change": {"type": "string", "description": "What the guest wants changed"},
        },
        ["order_no", "change"],
    ),
]

SEARCH_TOOL = _fn(
    "search_menu",
    "Search the menu by words, section or food type. Only for this restaurant's large menu, which is not listed in full.",
    {
        "query": {"type": "string", "description": "Words to look for in dish names and descriptions"},
        "section": {"type": "string", "description": "Menu section name"},
        "food_type": {"type": "string", "enum": ["veg", "egg", "non-veg"]},
    },
)


def tool_definitions(menu: MenuIndex) -> List[Dict[str, Any]]:
    return BASE_TOOLS if menu.fits_in_prompt else BASE_TOOLS + [SEARCH_TOOL]


TOOL_LABELS = {
    "get_item_details": "Looking at the dish...",
    "add_item": "Adding to your cart...",
    "update_line": "Updating your cart...",
    "remove_line": "Updating your cart...",
    "apply_promo": "Applying the offer...",
    "remove_promo": "Updating your cart...",
    "checkout": "Getting your order ready...",
    "call_staff": "Calling the staff...",
    "request_bill": "Asking for the bill...",
    "request_order_change": "Telling the staff...",
    "search_menu": "Checking the menu...",
}


def cart_for_model(cart: Cart, menu: MenuIndex) -> Dict[str, Any]:
    """The cart as the model reads it: line ids to edit with, dish codes, rupees."""
    return {
        "lines": [
            {
                "line_id": line.line_id,
                "item": menu.code(line.item_id),
                "name": line.name,
                "quantity": line.quantity,
                "line_total": _rupees(line.line_total_paise),
                **({"add_ons": [a.name for a in line.selected_add_ons]} if line.selected_add_ons else {}),
                **({"note": line.special_instructions} if line.special_instructions else {}),
            }
            for line in cart.items
        ],
        "subtotal": _rupees(cart.subtotal_paise),
        "promo": cart.applied_deal_code,
        "discount": _rupees(cart.discount_paise),
        "total": _rupees(cart.total_paise),
    }


@dataclass
class ToolOutcome:
    result: Dict[str, Any]
    cart: Optional[Cart] = None  # set when the tool changed the cart: the diner's screens refresh from it
    checkout: bool = False


def _words(text: str) -> Set[str]:
    return {w[:-1] if len(w) > 3 and w.endswith("s") else w for w in re.findall(r"[a-z0-9]+", str(text).lower()) if len(w) > 1}


class AIWaiterToolExecutor:
    def __init__(
        self,
        db,
        cafe_id: str,
        session_id: str,
        table_id: str,
        table_number: str,
        menu: MenuIndex,
        cart_service: CartService,
        preferences: List[str] = (),
    ):
        self.db = db
        self.cafe_id = cafe_id
        self.session_id = session_id
        self.table_id = table_id
        self.table_number = table_number
        self.menu = menu
        self.cart_service = cart_service
        self.veg_only = "veg_only" in (preferences or [])

    async def execute(self, name: str, args: Dict[str, Any]) -> ToolOutcome:
        handler = getattr(self, f"_tool_{name}", None)
        if handler is None or (name == "search_menu" and self.menu.fits_in_prompt):
            return ToolOutcome({"error": f"Unknown tool: {name}"})
        try:
            return await handler(args or {})
        except (ValueError, LookupError) as e:
            return ToolOutcome({"error": str(e)})
        except Exception as e:  # never let a tool crash the turn; the model explains the problem instead
            logger.error(f"AI waiter tool {name} failed: {e}")
            return ToolOutcome({"error": "That did not work just now. Please try again."})

    def _dish(self, code: Any) -> Dict[str, Any]:
        item = self.menu.find(code)
        if not item:
            raise LookupError(f"No dish with code {code!r} is on the menu right now. Use a code from the menu list.")
        return item

    # ------------------------------------------------------------------------------------------- read

    async def _tool_get_item_details(self, args: Dict[str, Any]) -> ToolOutcome:
        item = self._dish(args.get("item"))
        allergens = item.get("allergens") or {}
        verified = bool(allergens.get("is_verified"))
        return ToolOutcome({
            "item": self.menu.code(item["_id"]),
            "name": item["name"],
            "price": _rupees(int(item["price_paise"])),
            "food_type": food_type(item),
            "description": item.get("description") or "",
            "sizes": [{"name": v["name"], "price": _rupees(int(v["price_paise"]))} for v in item.get("variants") or []],
            "add_ons": [{"name": a["name"], "price": _rupees(int(a["price_paise"]))} for a in item.get("add_ons") or []],
            "dietary_tags": item.get("dietary_tags") or [],
            "preparation_time": item.get("preparation_time"),
            "allergens": {
                "verified": verified,
                # Unverified data is never passed on as fact.
                "contains": (allergens.get("contains") or []) if verified else "unknown",
                "notes": allergens.get("notes"),
                "disclaimer": (
                    "Allergen information is verified by the restaurant."
                    if verified
                    else "Allergen data has NOT been verified for this dish. The guest must confirm with staff before ordering."
                ),
            },
        })

    async def _tool_search_menu(self, args: Dict[str, Any]) -> ToolOutcome:
        query, section, kind = _words(args.get("query") or ""), _words(args.get("section") or ""), args.get("food_type")
        scored = []
        for item in self.menu.items:
            if kind and food_type(item) != kind:
                continue
            if section and not section & _words(item.get("category", "")):
                continue
            score = 0
            if query:
                score = 3 * len(query & _words(item["name"])) + len(query & _words(f"{item.get('category', '')} {item.get('description', '')}"))
                if not score:
                    continue
            scored.append((score, item))
        scored.sort(key=lambda pair: -pair[0])
        return ToolOutcome({"dishes": [self.menu.line(i) for _, i in scored[:25]], "more": max(0, len(scored) - 25)})

    # ------------------------------------------------------------------------------------------- cart

    async def _tool_add_item(self, args: Dict[str, Any]) -> ToolOutcome:
        item = self._dish(args.get("item"))
        if self.veg_only and food_type(item) != "veg":
            raise ValueError(
                f"Veg Mode is on, so '{item['name']}' ({food_type(item)}) cannot be added. "
                "The guest can switch Veg Mode off on the menu screen if they want it."
            )
        variant_id = None
        variants = item.get("variants") or []
        size = str(args.get("size") or "").strip().lower()
        if variants:
            match = next((v for v in variants if size in (str(v["name"]).lower(), str(v["id"]).lower())), None)
            if not match:
                names = " / ".join(v["name"] for v in variants)
                raise ValueError(f"'{item['name']}' comes in {names}. Ask the guest which size they want.")
            variant_id = str(match["id"])
        offered = {str(a["name"]).lower(): str(a["id"]) for a in item.get("add_ons") or []}
        offered.update({str(a["id"]).lower(): str(a["id"]) for a in item.get("add_ons") or []})
        add_on_ids = []
        for wanted in args.get("add_ons") or []:
            add_on_id = offered.get(str(wanted).strip().lower())
            if not add_on_id:
                raise ValueError(f"'{item['name']}' has no add-on called {wanted!r}.")
            add_on_ids.append(add_on_id)
        quantity = int(args.get("quantity") or 1)
        cart = await self.cart_service.add_item(
            self.cafe_id, self.session_id, self.table_id, str(item["_id"]),
            quantity=quantity, variant_id=variant_id, add_on_ids=add_on_ids, note=args.get("note"), by_ai=True,
        )
        return ToolOutcome({"status": "added", "cart": cart_for_model(cart, self.menu)}, cart=cart)

    async def _tool_update_line(self, args: Dict[str, Any]) -> ToolOutcome:
        cart = await self.cart_service.update_line(
            self.cafe_id, self.session_id, self.table_id, str(args.get("line_id") or ""),
            int(args.get("quantity", 0)), args.get("note"),
        )
        return ToolOutcome({"status": "updated", "cart": cart_for_model(cart, self.menu)}, cart=cart)

    async def _tool_remove_line(self, args: Dict[str, Any]) -> ToolOutcome:
        cart = await self.cart_service.remove_line(self.cafe_id, self.session_id, self.table_id, str(args.get("line_id") or ""))
        return ToolOutcome({"status": "removed", "cart": cart_for_model(cart, self.menu)}, cart=cart)

    async def _tool_apply_promo(self, args: Dict[str, Any]) -> ToolOutcome:
        cart = await self.cart_service.apply_deal(self.cafe_id, self.session_id, self.table_id, str(args.get("code") or ""))
        result: Dict[str, Any] = {"status": "applied", "cart": cart_for_model(cart, self.menu)}
        if cart.discount_paise == 0:
            deal = await DealRepository(self.db).get_by_code(self.cafe_id, cart.applied_deal_code or "")
            short = max(0, deal_min_total(deal) - cart.subtotal_paise) if deal else 0
            if short:
                result["note"] = f"The discount starts once the cart reaches the minimum: {_rupees(short)} more."
        return ToolOutcome(result, cart=cart)

    async def _tool_remove_promo(self, args: Dict[str, Any]) -> ToolOutcome:
        cart = await self.cart_service.remove_deal(self.cafe_id, self.session_id, self.table_id)
        return ToolOutcome({"status": "removed", "cart": cart_for_model(cart, self.menu)}, cart=cart)

    async def _tool_checkout(self, args: Dict[str, Any]) -> ToolOutcome:
        cart = await self.cart_service.refresh(self.cafe_id, self.session_id, self.table_id)
        if not cart.items:
            raise ValueError("The cart is empty. Add something first.")
        result: Dict[str, Any] = {
            "status": "shown",
            "cart": cart_for_model(cart, self.menu),
            "next": "The guest now sees a button to review the order, choose how to pay and confirm it.",
        }
        if cart.removed:
            result["removed_since_added"] = cart.removed
        return ToolOutcome(result, cart=cart, checkout=True)

    # ------------------------------------------------------------------------------------------- staff

    async def _raise(self, reason: str, notes: Optional[str] = None) -> Dict[str, Any]:
        from app.modules.staff_calls.service import raise_call

        cafe = await CafeRepository(self.db).get_by_id(self.cafe_id)
        if not cafe:
            raise LookupError("Restaurant not found.")
        await raise_call(self.db, cafe, self.table_number, reason[:100], notes, self.session_id)
        return {"status": "sent"}

    async def _tool_call_staff(self, args: Dict[str, Any]) -> ToolOutcome:
        result = await self._raise(str(args.get("reason") or "Assistance requested"), "Requested through the AI waiter")
        result["message"] = "A staff member has been notified and will come to the table."
        return ToolOutcome(result)

    async def _tool_request_bill(self, args: Dict[str, Any]) -> ToolOutcome:
        # The same running bill as "Ask for the bill" in the app: one call for the table, never a second ring.
        from types import SimpleNamespace
        from fastapi import HTTPException
        from app.modules.floor.service import request_table_bill

        cafe = await CafeRepository(self.db).get_by_id(self.cafe_id)
        if not cafe:
            raise LookupError("Restaurant not found.")
        session = SimpleNamespace(session_id=self.session_id, table_number=self.table_number)
        try:
            bill = await request_table_bill(self.db, cafe, session)
        except HTTPException as exc:
            return ToolOutcome({"status": "not_sent", "message": exc.detail})
        unpaid = [r for r in bill["rounds"] if not r["paid"]]
        return ToolOutcome({
            "status": "sent",
            "to_pay": _rupees(bill["to_pay_paise"]),
            "orders": len(unpaid),
            "message": "The staff know the table would like the bill. The guest can see the whole bill on the Bill page.",
        })

    async def _tool_request_order_change(self, args: Dict[str, Any]) -> ToolOutcome:
        order_no = str(args.get("order_no") or "").strip().upper()
        order = await self.db.orders.find_one(
            {"cafe_id": self.cafe_id, "session_id": self.session_id, "order_no": order_no}, {"order_status": 1}
        )
        if not order:
            raise LookupError(f"No order {order_no} was placed from this table session.")
        if order.get("order_status") in ("served", "completed", "cancelled", "expired"):
            raise ValueError(f"{order_no} is already {order['order_status']}; it can no longer be changed.")
        change = str(args.get("change") or "").strip()[:200]
        result = await self._raise("order change", f"{order_no}: {change}")
        result["message"] = "The staff have the request. They will confirm what can still be changed."
        return ToolOutcome(result)


def tool_result_json(outcome: ToolOutcome) -> str:
    return json.dumps(outcome.result, default=str, ensure_ascii=False)
