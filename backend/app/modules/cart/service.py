from typing import List, Optional, Sequence
from app.modules.cafes.repository import CafeRepository
from app.modules.cart.models import Cart, CartItem, SelectedAddOn
from app.modules.cart.pricing import orderable_problem, price_line
from app.modules.cart.repository import CartRepository
from app.modules.menu.deals import deal_discount
from app.modules.cafes.hours import unorderable_sections
from app.modules.menu.stock import apply_daily_restock, is_tracked, shortage_message
from app.modules.menu.repository import DealRepository, MenuRepository
from app.modules.orders.totals import compute_totals


class CartService:
    """The table session's single cart. The menu screens and the AI waiter both change it through here."""

    def __init__(
        self,
        cart_repo: CartRepository,
        menu_repo: MenuRepository,
        deal_repo: DealRepository,
        cafe_repo: CafeRepository,
    ):
        self.cart_repo = cart_repo
        self.menu_repo = menu_repo
        self.deal_repo = deal_repo
        self.cafe_repo = cafe_repo

    async def get_or_create_cart(self, cafe_id: str, session_id: str, table_id: str) -> Cart:
        data = await self.cart_repo.get_cart(cafe_id, session_id)
        if data:
            return Cart(**data)
        cart = Cart(session_id=session_id, cafe_id=cafe_id, table_id=table_id)
        await self._save(cart)
        return cart

    async def refresh(self, cafe_id: str, session_id: str, table_id: str) -> Cart:
        """Re-prices every line from the live menu and drops lines that can no longer be ordered (named in `removed`)."""
        cart = await self.get_or_create_cart(cafe_id, session_id, table_id)
        if not cart.items:
            return cart
        hidden = await unorderable_sections(self.menu_repo.db, cafe_id)
        kept: List[CartItem] = []
        removed: List[str] = []
        changed = False
        for line in cart.items:
            item = await self.menu_repo.get_item(cafe_id, line.item_id)
            try:
                if orderable_problem(item, hidden):
                    raise ValueError
                priced = price_line(item, line.variant_id, [a.id for a in line.selected_add_ons])
            except ValueError:
                removed.append(line.name)
                changed = True
                continue
            if priced.unit_price_paise != line.unit_price_paise or priced.name != line.name:
                changed = True
                line.unit_price_paise = priced.unit_price_paise
                line.name = priced.name
                line.line_total_paise = priced.unit_price_paise * line.quantity
            kept.append(line)
        if changed:
            cart.items = kept
            await self._recalculate_and_save(cart)
        cart.removed = removed
        return cart

    async def add_item(
        self,
        cafe_id: str,
        session_id: str,
        table_id: str,
        item_id: str,
        quantity: int = 1,
        variant_id: Optional[str] = None,
        add_on_ids: Sequence[str] = (),
        note: Optional[str] = None,
        by_ai: bool = False,
        source: Optional[str] = None,
    ) -> Cart:
        if quantity < 1:
            raise ValueError("Quantity must be at least 1.")
        await apply_daily_restock(self.menu_repo.db, cafe_id)
        item = await self.menu_repo.get_item(cafe_id, item_id)
        problem = orderable_problem(item, await unorderable_sections(self.menu_repo.db, cafe_id))
        if problem:
            raise ValueError(problem)
        priced = price_line(item, variant_id, add_on_ids)
        note = (note or "").strip() or None

        cart = await self.get_or_create_cart(cafe_id, session_id, table_id)
        if is_tracked(item):
            in_cart = sum(line.quantity for line in cart.items if line.item_id == item_id)
            if in_cart + quantity > item["stock"]:
                raise ValueError(shortage_message(item, in_cart + quantity))
        same = next(
            (
                line for line in cart.items
                if line.item_id == item_id
                and line.variant_id == priced.variant_id
                and [a.id for a in line.selected_add_ons] == [a["id"] for a in priced.add_ons]
                and line.special_instructions == note
            ),
            None,
        )
        if same:
            same.quantity = min(50, same.quantity + quantity)
            same.unit_price_paise = priced.unit_price_paise
            same.line_total_paise = same.unit_price_paise * same.quantity
        else:
            cart.items.append(
                CartItem(
                    item_id=item_id,
                    name=priced.name,
                    variant_id=priced.variant_id,
                    variant_name=priced.variant_name,
                    quantity=min(50, quantity),
                    unit_price_paise=priced.unit_price_paise,
                    selected_add_ons=[SelectedAddOn(**a) for a in priced.add_ons],
                    special_instructions=note,
                    line_total_paise=priced.unit_price_paise * min(50, quantity),
                    image_url=item.get("image_url"),
                    source="suggestion" if source == "suggestion" else None,
                )
            )
        cart.ai_assisted = cart.ai_assisted or by_ai
        await self._recalculate_and_save(cart)
        return cart

    async def update_line(
        self,
        cafe_id: str,
        session_id: str,
        table_id: str,
        line_id: str,
        quantity: int,
        note: Optional[str] = None,
    ) -> Cart:
        """Sets a line's quantity (0 removes it) and, when given, its note."""
        cart = await self.get_or_create_cart(cafe_id, session_id, table_id)
        line = next((l for l in cart.items if l.line_id == line_id), None)
        if not line:
            raise LookupError("That item is no longer in the cart.")
        if quantity <= 0:
            cart.items = [l for l in cart.items if l.line_id != line_id]
        else:
            line.quantity = min(50, quantity)
            line.line_total_paise = line.unit_price_paise * line.quantity
            if note is not None:
                line.special_instructions = note.strip() or None
        await self._recalculate_and_save(cart)
        return cart

    async def remove_line(self, cafe_id: str, session_id: str, table_id: str, line_id: str) -> Cart:
        return await self.update_line(cafe_id, session_id, table_id, line_id, quantity=0)

    async def clear(self, cafe_id: str, session_id: str, table_id: str) -> Cart:
        await self.cart_repo.clear_cart(cafe_id, session_id)
        return await self.get_or_create_cart(cafe_id, session_id, table_id)

    async def apply_deal(self, cafe_id: str, session_id: str, table_id: str, code: str) -> Cart:
        """Keeps the code on the cart even below its minimum order; the discount starts once the minimum is met."""
        deal = await self.deal_repo.get_by_code(cafe_id, code)
        if not deal:
            raise ValueError(f"Invalid or expired promo code: {code.strip().upper()}")
        cart = await self.get_or_create_cart(cafe_id, session_id, table_id)
        cart.applied_deal_code = deal["code"]
        await self._recalculate_and_save(cart)
        return cart

    async def remove_deal(self, cafe_id: str, session_id: str, table_id: str) -> Cart:
        cart = await self.get_or_create_cart(cafe_id, session_id, table_id)
        cart.applied_deal_code = None
        await self._recalculate_and_save(cart)
        return cart

    async def _recalculate_and_save(self, cart: Cart) -> None:
        subtotal = sum(i.line_total_paise for i in cart.items)
        discount = 0
        if cart.applied_deal_code:
            deal = await self.deal_repo.get_by_code(cart.cafe_id, cart.applied_deal_code)
            if deal:
                discount = deal_discount(deal, subtotal)
            else:
                cart.applied_deal_code = None  # expired or switched off since it was applied
        cafe = await self.cafe_repo.get_by_id(cart.cafe_id)
        totals = compute_totals(cafe, subtotal, discount)
        cart.subtotal_paise = subtotal
        cart.discount_paise = min(discount, subtotal)
        cart.tax_paise = totals["tax_paise"]
        cart.service_charge_paise = totals["service_charge_paise"]
        cart.total_paise = totals["total_paise"]
        await self._save(cart)

    async def _save(self, cart: Cart) -> None:
        await self.cart_repo.save_cart(cart.cafe_id, cart.session_id, cart.model_dump(exclude={"removed"}))
