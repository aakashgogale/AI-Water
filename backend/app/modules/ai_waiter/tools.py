import re
from typing import Any, Dict, List, Set
from app.modules.cafes.repository import CafeRepository
from app.modules.cart.service import CartService
from app.modules.menu.repository import DealRepository, MenuRepository, hidden_category_names
from app.modules.menu.serializers import food_type, is_veg
from app.modules.orders.service import OrderService
from app.modules.realtime.event_bus import EventBus
from app.logging import logger

def _words(text: str) -> Set[str]:
    return {w[:-1] if len(w) > 3 and w.endswith("s") else w for w in re.findall(r"[a-z0-9]+", str(text).lower()) if len(w) > 1}


def _brief(item: Dict[str, Any], with_description: bool = True) -> Dict[str, Any]:
    brief = {
        "item_id": str(item["_id"]),
        "name": item["name"],
        "price_rupees": f"{item['price_paise'] / 100:.2f}",
        "category": item.get("category", ""),
        "veg": is_veg(item),
        "food_type": food_type(item),
    }
    if with_description:
        brief["description"] = (item.get("description") or "")[:120]
    return brief


AI_WAITING_TOOLS: List[Dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "search_menu",
            "description": "Search the cafe menu by name, keyword, dietary tags (veg, vegan, non-veg, jain), or category. If nothing matches the words used, the whole menu comes back so you can pick suitable items.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Dish or item name, or keyword"},
                    "dietary_tag": {"type": "string", "description": "e.g. veg, vegan, non-veg, jain"},
                    "category": {"type": "string", "description": "Specific menu category"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_item_details",
            "description": "Get detailed description, price, options, and availability for a specific menu item.",
            "parameters": {
                "type": "object",
                "properties": {
                    "item_id": {"type": "string", "description": "The unique ID of the menu item"},
                },
                "required": ["item_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_allergens",
            "description": "Fetch verified allergen information for a menu item. MUST be called whenever customer asks about allergens or ingredients.",
            "parameters": {
                "type": "object",
                "properties": {
                    "item_id": {"type": "string", "description": "The unique ID of the menu item"},
                },
                "required": ["item_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_active_deals",
            "description": "Check current valid deals and promotions available for this cafe.",
            "parameters": {
                "type": "object",
                "properties": {},
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "view_cart",
            "description": "View current items in the customer's cart, subtotal, discounts, and total.",
            "parameters": {
                "type": "object",
                "properties": {},
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "add_to_cart",
            "description": "Add a menu item to the cart with optional add-ons and instructions.",
            "parameters": {
                "type": "object",
                "properties": {
                    "item_id": {"type": "string", "description": "ID of item to add"},
                    "quantity": {"type": "integer", "default": 1, "description": "Quantity to add"},
                    "special_instructions": {"type": "string", "description": "Cooking or dietary instructions"},
                },
                "required": ["item_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "remove_from_cart",
            "description": "Remove an item from the customer's cart.",
            "parameters": {
                "type": "object",
                "properties": {
                    "item_id": {"type": "string", "description": "ID of item to remove"},
                },
                "required": ["item_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "place_order",
            "description": "Submit and place the final order from the customer's current cart.",
            "parameters": {
                "type": "object",
                "properties": {
                    "special_instructions": {"type": "string", "description": "Overall order notes"},
                    "customer_name": {"type": "string", "description": "Optional customer name"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "call_staff",
            "description": "Call cafe staff/waiter to the table for physical assistance.",
            "parameters": {
                "type": "object",
                "properties": {
                    "reason": {"type": "string", "description": "Reason for calling staff"},
                },
            },
        },
    },
]


class AIWaiterToolExecutor:
    def __init__(
        self,
        cafe_id: str,
        session_id: str,
        table_id: str,
        table_number: str,
        menu_repo: MenuRepository,
        deal_repo: DealRepository,
        cart_service: CartService,
        order_service: OrderService,
        cafe_repo: CafeRepository,
        event_bus: EventBus,
        diet_note: str = "",
    ):
        self.diet_note = diet_note  # the guest's diet/allergy choices, added to orders like the cart does
        self.cafe_id = cafe_id
        self.session_id = session_id
        self.table_id = table_id
        self.table_number = table_number
        self.menu_repo = menu_repo
        self.deal_repo = deal_repo
        self.cart_service = cart_service
        self.order_service = order_service
        self.cafe_repo = cafe_repo
        self.event_bus = event_bus

    async def execute(self, tool_name: str, args: Dict[str, Any]) -> Dict[str, Any]:
        try:
            if tool_name == "search_menu":
                return await self._search_menu(args)
            elif tool_name == "get_item_details":
                return await self._get_item_details(args.get("item_id", ""))
            elif tool_name == "get_allergens":
                return await self._get_allergens(args.get("item_id", ""))
            elif tool_name == "get_active_deals":
                return await self._get_active_deals()
            elif tool_name == "view_cart":
                return await self._view_cart()
            elif tool_name == "add_to_cart":
                return await self._add_to_cart(args)
            elif tool_name == "remove_from_cart":
                return await self._remove_from_cart(args.get("item_id", ""))
            elif tool_name == "place_order":
                return await self._place_order(args)
            elif tool_name == "call_staff":
                return await self._call_staff(args.get("reason", "Customer requested assistance"))
            else:
                return {"error": f"Unknown tool: {tool_name}"}
        except Exception as e:
            logger.error(f"Tool execution error for {tool_name}: {e}")
            return {"error": str(e)}

    async def _search_menu(self, args: Dict[str, Any]) -> Dict[str, Any]:
        query = str(args.get("query") or "").lower().strip()
        dietary_tag = str(args.get("dietary_tag") or "").lower().strip()
        category = str(args.get("category") or "").strip()

        # Only what diners can order: available dishes outside switched-off categories (as on the menu page).
        hidden = await hidden_category_names(self.menu_repo.db, self.cafe_id)
        menu = [
            i for i in await self.menu_repo.get_published_menu(self.cafe_id)
            if i.get("is_available", True) and (i.get("category") or "").strip().lower() not in hidden
        ]

        def fits_diet(item: Dict[str, Any]) -> bool:
            if dietary_tag in ("veg", "vegetarian"):
                return is_veg(item)
            if dietary_tag in ("non-veg", "nonveg", "non veg", "non-vegetarian"):
                return food_type(item) == "non-veg"
            if dietary_tag == "egg":
                return food_type(item) == "egg"
            return not dietary_tag or dietary_tag in [t.lower() for t in item.get("dietary_tags", [])]

        # Words in any order, singular or plural ("veg burgers" finds "Veg Burger"); a category matches on any
        # shared word ("beverages" finds "Beverages & Brews").
        q_words, cat_words = _words(query), _words(category)
        scored = []
        for item in menu:
            if not fits_diet(item):
                continue
            if cat_words and not cat_words & _words(item.get("category", "")):
                continue
            score = 0
            if q_words:
                # A word in the dish name counts more than one in its section or description.
                score = 3 * len(q_words & _words(item.get("name", "")))
                score += len(q_words & _words(f"{item.get('category', '')} {item.get('description', '')}"))
                score += 5 if query in item.get("name", "").lower() else 0
                if not score:
                    continue
            scored.append((score, item))
        scored.sort(key=lambda pair: -pair[0])
        if scored:
            return {"items": [_brief(i) for _, i in scored[:15]]}

        # Nothing matched the words used (e.g. "drinks" when the section is "Beverages & Brews"): hand over the
        # whole menu so the waiter can choose what fits instead of telling the guest it does not exist.
        return {
            "items": [],
            "no_exact_match": True,
            "note": "No dish matched those exact words. This is the full menu; pick the items that fit the guest's request.",
            "full_menu": [_brief(i, with_description=False) for i in menu if fits_diet(i)][:80],
        }

    async def _get_item_details(self, item_id: str) -> Dict[str, Any]:
        item = await self.menu_repo.get_item(self.cafe_id, item_id)
        if not item:
            return {"error": "Item not found"}
        return {
            "item_id": str(item["_id"]),
            "name": item["name"],
            "description": item.get("description", ""),
            "price_rupees": f"{item['price_paise'] / 100:.2f}",
            "is_available": item.get("is_available", True),
            "dietary_tags": item.get("dietary_tags", []),
            "add_ons": [
                {"id": a["id"], "name": a["name"], "price_rupees": f"{a['price_paise'] / 100:.2f}"}
                for a in item.get("add_ons", [])
            ],
        }

    async def _get_allergens(self, item_id: str) -> Dict[str, Any]:
        item = await self.menu_repo.get_item(self.cafe_id, item_id)
        if not item:
            return {"error": "Item not found"}

        allergen_info = item.get("allergens", {})
        is_verified = allergen_info.get("is_verified", False)
        contains = allergen_info.get("contains", [])

        # Hard guardrail: If not verified, state clearly that it is unknown and require staff check
        disclaimer = (
            "Allergen information is cafe-verified."
            if is_verified
            else "Allergen data has NOT been verified for this item. Please confirm with staff before ordering."
        )

        return {
            "item_name": item["name"],
            "is_verified": is_verified,
            "contains_allergens": contains if is_verified else "Unknown / Unverified",
            "notes": allergen_info.get("notes"),
            "backend_disclaimer": disclaimer,
        }

    async def _get_active_deals(self) -> Dict[str, Any]:
        deals = await self.deal_repo.get_active_deals(self.cafe_id)
        return {
            "deals": [
                {
                    "code": d["code"],
                    "title": d["title"],
                    "description": d.get("description", ""),
                    "discount": f"{d['discount_value']}%" if d["discount_type"] == "percentage" else f"₹{d['discount_value']/100:.2f} off",
                }
                for d in deals
            ]
        }

    async def _view_cart(self) -> Dict[str, Any]:
        cart = await self.cart_service.get_or_create_cart(self.cafe_id, self.session_id, self.table_id)
        return {
            "items": [
                {
                    "item_id": i.item_id,
                    "name": i.name,
                    "quantity": i.quantity,
                    "price_rupees": f"{i.line_total_paise / 100:.2f}",
                }
                for i in cart.items
            ],
            "subtotal_rupees": f"{cart.subtotal_paise / 100:.2f}",
            "discount_rupees": f"{cart.discount_paise / 100:.2f}",
            "tax_rupees": f"{cart.tax_paise / 100:.2f}",
            "total_rupees": f"{cart.total_paise / 100:.2f}",
        }

    async def _add_to_cart(self, args: Dict[str, Any]) -> Dict[str, Any]:
        item_id = args.get("item_id")
        quantity = args.get("quantity", 1)
        instructions = args.get("special_instructions")
        cart = await self.cart_service.add_item_to_cart(
            cafe_id=self.cafe_id,
            session_id=self.session_id,
            table_id=self.table_id,
            item_id=item_id,
            quantity=quantity,
            special_instructions=instructions,
        )
        return {
            "status": "success",
            "message": f"Added to cart. Current cart total: ₹{cart.total_paise / 100:.2f}",
            "cart": cart.model_dump(mode="json"),
        }

    async def _remove_from_cart(self, item_id: str) -> Dict[str, Any]:
        cart = await self.cart_service.remove_item_from_cart(
            cafe_id=self.cafe_id,
            session_id=self.session_id,
            table_id=self.table_id,
            item_id=item_id,
        )
        return {
            "status": "success",
            "message": f"Item removed. Current cart total: ₹{cart.total_paise / 100:.2f}",
            "cart": cart.model_dump(mode="json"),
        }

    async def _place_order(self, args: Dict[str, Any]) -> Dict[str, Any]:
        order = await self.order_service.create_order_from_cart(
            cafe_id=self.cafe_id,
            session_id=self.session_id,
            table_id=self.table_id,
            table_number=self.table_number,
            special_instructions="; ".join(filter(None, [str(args.get("special_instructions") or "").strip(), self.diet_note])) or None,
            customer_name=args.get("customer_name"),
            source="ai_waiter",
        )
        # Publish event
        await self.event_bus.publish(
            cafe_id=self.cafe_id,
            event_type="order.created",
            data={
                "order_id": str(order["_id"]),
                "table_number": self.table_number,
                "total_paise": order["total_paise"],
                "order_status": order["order_status"],
                "session_id": self.session_id,
            },
        )
        cafe = await self.cafe_repo.get_by_id(self.cafe_id)
        upi_id = cafe.get("upi_id", "cafe@upi") if cafe else "cafe@upi"
        return {
            "status": "success",
            "order_id": str(order["_id"]),
            "order_no": order.get("order_no"),
            "tracking_token": order.get("public_token"),
            "order_status": order["order_status"],
            "total_rupees": f"{order['total_paise'] / 100:.2f}",
            "payment_mode": order.get("order_status"),
            "upi_id": upi_id,
        }

    async def _call_staff(self, reason: str) -> Dict[str, Any]:
        # Persist the call so it appears in the panel call list, not only as a transient event.
        from app.modules.staff_calls.service import raise_call

        cafe = await self.cafe_repo.get_by_id(self.cafe_id)
        if not cafe:
            return {"error": "Cafe not found"}
        await raise_call(self.event_bus.db, cafe, self.table_number, str(reason)[:100], None, self.session_id)
        return {"status": "success", "message": "Staff has been notified and is on the way to your table."}
