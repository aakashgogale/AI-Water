from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Sequence, Tuple
from app.modules.cafes.repository import CafeRepository
from app.modules.cart.models import Cart, CartItem, ComboPart, ComboPick, SelectedAddOn
from app.modules.cart.pricing import orderable_problem, price_line
from app.modules.cart.repository import CartRepository
from app.modules.group_orders.service import get_cart_lock, resolve_cart_context
from app.modules.menu.deals import deal_discount
from app.modules.cafes.hours import unorderable_sections
from app.modules.menu.combos import combo_problem, combos_active, is_combo, load_components
from app.modules.menu.stock import apply_daily_restock, first_shortage, portions_needed
from app.modules.menu.repository import DealRepository, MenuRepository
from app.modules.orders.totals import compute_totals
from app.modules.realtime.event_bus import EventBus


class CartPermissionError(PermissionError):
    """Raised when a group participant tries an action reserved for the host or line owner (HTTP 403)."""


class CartLockedError(PermissionError):
    """Raised when a non-host participant tries to edit a locked group cart (HTTP 423)."""


class CartService:
    """The table session's cart (solo or shared group cart). Menu screens and AI waiter both change it through here."""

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

    async def _context(
        self, cafe_id: str, session_id: str
    ) -> Tuple[str, Optional[Dict[str, Any]], Optional[Dict[str, Any]]]:
        return await resolve_cart_context(self.cart_repo.db, cafe_id, session_id)

    def _attach_group_meta(self, cart: Cart, group: Optional[Dict[str, Any]]) -> Cart:
        if group:
            cart.group_id = group["group_id"]
            cart.locked = group.get("status") == "locked"
        else:
            cart.group_id = None
            cart.locked = False
        return cart

    def _assert_unlocked(self, group: Optional[Dict[str, Any]], session_id: str) -> None:
        if group and group.get("status") == "locked" and group.get("host_session_id") != session_id:
            host_name = next(
                (p["name"] for p in group.get("participants") or [] if p["session_id"] == group["host_session_id"]),
                "The host",
            )
            raise CartLockedError(f"{host_name} has locked the cart while placing the order.")

    async def _broadcast_group_cart_change(
        self,
        cafe_id: str,
        group: Optional[Dict[str, Any]],
        actor_session_id: str,
        actor_name: Optional[str],
        action: str,
        item_name: Optional[str] = None,
        reset_ready: bool = False,
    ) -> None:
        if not group:
            return
        db = self.cart_repo.db
        now = datetime.now(timezone.utc)
        update_ops: Dict[str, Any] = {"$set": {"updated_at": now}, "$inc": {"version": 1}}
        if reset_ready:
            await db.group_orders.update_one(
                {"group_id": group["group_id"], "cafe_id": cafe_id, "participants.session_id": actor_session_id},
                {"$set": {"participants.$.is_ready": False, "updated_at": now}, "$inc": {"version": 1}},
            )
        else:
            await db.group_orders.update_one(
                {"group_id": group["group_id"], "cafe_id": cafe_id},
                update_ops,
            )

        targets = [p["session_id"] for p in group.get("participants") or [] if p.get("session_id")]
        try:
            await EventBus(db).publish(
                cafe_id=cafe_id,
                event_type="group.cart_updated",
                data={
                    "group_id": group["group_id"],
                    "action": action,
                    "actor_session_id": actor_session_id,
                    "actor_name": actor_name or "",
                    "item_name": item_name,
                    "version": int(group.get("version") or 1) + 1,
                    "target_sessions": targets,
                },
            )
        except Exception:
            pass

    async def get_or_create_cart(self, cafe_id: str, session_id: str, table_id: str) -> Cart:
        effective_id, group, _ = await self._context(cafe_id, session_id)
        return await self._get_or_create_by_key(cafe_id, effective_id, table_id, group)

    async def _get_or_create_by_key(
        self, cafe_id: str, cart_session_id: str, table_id: str, group: Optional[Dict[str, Any]]
    ) -> Cart:
        data = await self.cart_repo.get_cart(cafe_id, cart_session_id)
        if data:
            return self._attach_group_meta(Cart(**data), group)
        cart = Cart(session_id=cart_session_id, cafe_id=cafe_id, table_id=table_id)
        await self._save(cart)
        return self._attach_group_meta(cart, group)

    async def refresh(self, cafe_id: str, session_id: str, table_id: str) -> Cart:
        """Re-prices every line from the live menu and drops lines that can no longer be ordered (named in `removed`)."""
        effective_id, group, _ = await self._context(cafe_id, session_id)
        cart = await self._get_or_create_by_key(cafe_id, effective_id, table_id, group)
        if not cart.items:
            return cart
        db = self.menu_repo.db
        hidden = await unorderable_sections(db, cafe_id)
        docs = {line.item_id: await self.menu_repo.get_item(cafe_id, line.item_id) for line in cart.items}
        components = await load_components(db, cafe_id, docs.values())
        combos_on = await combos_active(db, cafe_id) if any(is_combo(d) for d in docs.values()) else True
        kept: List[CartItem] = []
        removed: List[str] = []
        changed = False
        for line in cart.items:
            item = docs.get(line.item_id)
            try:
                if orderable_problem(item, hidden) or combo_problem(item, components, combos_on):
                    raise ValueError
                priced = price_line(
                    item, line.variant_id, [a.id for a in line.selected_add_ons],
                    [p.model_dump() for p in line.combo_picks], components,
                )
            except ValueError:
                removed.append(line.name)
                changed = True
                continue
            parts = [ComboPart(**p) for p in priced.combo_parts]
            if priced.unit_price_paise != line.unit_price_paise or priced.name != line.name or parts != line.combo_parts:
                changed = True
                line.unit_price_paise = priced.unit_price_paise
                line.name = priced.name
                line.combo_parts = parts
                line.combo_picks = [ComboPick(**p) for p in priced.combo_picks]
                line.line_total_paise = priced.unit_price_paise * line.quantity
            kept.append(line)
        if changed:
            async with get_cart_lock(cafe_id, effective_id):
                cart.items = kept
                await self._recalculate_and_save(cart)
        cart.removed = removed
        return self._attach_group_meta(cart, group)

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
        combo_picks: Optional[Sequence[Dict[str, str]]] = None,
    ) -> Cart:
        if quantity < 1:
            raise ValueError("Quantity must be at least 1.")
        effective_id, group, participant = await self._context(cafe_id, session_id)
        self._assert_unlocked(group, session_id)

        db = self.menu_repo.db
        await apply_daily_restock(db, cafe_id)
        item = await self.menu_repo.get_item(cafe_id, item_id)
        problem = orderable_problem(item, await unorderable_sections(db, cafe_id))
        components: Dict[str, Dict[str, Any]] = {}
        if not problem and is_combo(item):
            components = await load_components(db, cafe_id, [item])
            problem = combo_problem(item, components, await combos_active(db, cafe_id))
        if problem:
            raise ValueError(problem)
        priced = price_line(item, variant_id, add_on_ids, combo_picks, components)
        note = (note or "").strip() or None

        added_by_session_id = session_id if group else None
        added_by_name = (participant or {}).get("name") if group else None

        async with get_cart_lock(cafe_id, effective_id):
            cart = await self._get_or_create_by_key(cafe_id, effective_id, table_id, group)
            # Counted dishes: this one, and for a combo every dish inside it, against everything in the cart.
            new_line = {"item_id": item_id, "quantity": quantity, "combo_parts": priced.combo_parts}
            needed = portions_needed([line.model_dump() for line in cart.items] + [new_line])
            shortage = first_shortage(
                {item_id: item, **components}, needed, [item_id] + [p["item_id"] for p in priced.combo_parts]
            )
            if shortage:
                raise ValueError(shortage)
            same = next(
                (
                    line for line in cart.items
                    if line.item_id == item_id
                    and line.variant_id == priced.variant_id
                    and [a.id for a in line.selected_add_ons] == [a["id"] for a in priced.add_ons]
                    and [p.model_dump() for p in line.combo_picks] == priced.combo_picks
                    and line.special_instructions == note
                    and (not group or line.added_by_session_id == added_by_session_id)
                ),
                None,
            )
            if same:
                same.quantity = min(50, same.quantity + quantity)
                same.unit_price_paise = priced.unit_price_paise
                same.line_total_paise = same.unit_price_paise * same.quantity
                if group and added_by_name:
                    same.added_by_name = added_by_name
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
                        combo_picks=[ComboPick(**p) for p in priced.combo_picks],
                        combo_parts=[ComboPart(**p) for p in priced.combo_parts],
                        special_instructions=note,
                        line_total_paise=priced.unit_price_paise * min(50, quantity),
                        image_url=item.get("image_url"),
                        source="suggestion" if source == "suggestion" else None,
                        added_by_session_id=added_by_session_id,
                        added_by_name=added_by_name,
                    )
                )
            cart.ai_assisted = cart.ai_assisted or by_ai
            await self._recalculate_and_save(cart)

        await self._broadcast_group_cart_change(
            cafe_id,
            group,
            session_id,
            added_by_name,
            action="added",
            item_name=priced.name,
            reset_ready=bool(participant and participant.get("is_ready")),
        )
        return self._attach_group_meta(cart, group)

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
        effective_id, group, participant = await self._context(cafe_id, session_id)
        self._assert_unlocked(group, session_id)
        is_host = bool(group and group.get("host_session_id") == session_id)
        actor_name = (participant or {}).get("name") if group else None

        async with get_cart_lock(cafe_id, effective_id):
            cart = await self._get_or_create_by_key(cafe_id, effective_id, table_id, group)
            line = next((l for l in cart.items if l.line_id == line_id), None)
            if not line:
                raise LookupError("That item is no longer in the cart.")
            if group and not is_host and line.added_by_session_id and line.added_by_session_id != session_id:
                owner = line.added_by_name or "another member"
                raise CartPermissionError(f"Only {owner} or the host can edit this item.")
            item_name = line.name
            if quantity <= 0:
                cart.items = [l for l in cart.items if l.line_id != line_id]
            else:
                # Re-check stock when increasing quantity in shared carts
                if quantity > line.quantity:
                    item = await self.menu_repo.get_item(cafe_id, line.item_id)
                    if item:
                        components = await load_components(self.menu_repo.db, cafe_id, [item])
                        others = [l.model_dump() for l in cart.items if l.line_id != line_id]
                        needed = portions_needed(others + [{**line.model_dump(), "quantity": quantity}])
                        shortage = first_shortage(
                            {line.item_id: item, **components}, needed, [line.item_id] + [p.item_id for p in line.combo_parts]
                        )
                        if shortage:
                            raise ValueError(shortage)
                line.quantity = min(50, quantity)
                line.line_total_paise = line.unit_price_paise * line.quantity
                if note is not None:
                    line.special_instructions = note.strip() or None
            await self._recalculate_and_save(cart)

        await self._broadcast_group_cart_change(
            cafe_id,
            group,
            session_id,
            actor_name,
            action="removed" if quantity <= 0 else "updated",
            item_name=item_name,
            reset_ready=bool(participant and participant.get("is_ready")),
        )
        return self._attach_group_meta(cart, group)

    async def remove_line(self, cafe_id: str, session_id: str, table_id: str, line_id: str) -> Cart:
        return await self.update_line(cafe_id, session_id, table_id, line_id, quantity=0)

    async def clear(self, cafe_id: str, session_id: str, table_id: str) -> Cart:
        effective_id, group, participant = await self._context(cafe_id, session_id)
        if group and group.get("host_session_id") != session_id:
            raise CartPermissionError("Only the host can clear the entire group cart.")
        async with get_cart_lock(cafe_id, effective_id):
            await self.cart_repo.clear_cart(cafe_id, effective_id)
            cart = await self._get_or_create_by_key(cafe_id, effective_id, table_id, group)
        await self._broadcast_group_cart_change(
            cafe_id, group, session_id, (participant or {}).get("name"), action="cleared"
        )
        return self._attach_group_meta(cart, group)

    async def apply_deal(self, cafe_id: str, session_id: str, table_id: str, code: str) -> Cart:
        """Keeps the code on the cart even below its minimum order; the discount starts once the minimum is met."""
        effective_id, group, participant = await self._context(cafe_id, session_id)
        self._assert_unlocked(group, session_id)
        deal = await self.deal_repo.get_by_code(cafe_id, code)
        if not deal:
            raise ValueError(f"Invalid or expired promo code: {code.strip().upper()}")
        async with get_cart_lock(cafe_id, effective_id):
            cart = await self._get_or_create_by_key(cafe_id, effective_id, table_id, group)
            cart.applied_deal_code = deal["code"]
            await self._recalculate_and_save(cart)
        await self._broadcast_group_cart_change(
            cafe_id, group, session_id, (participant or {}).get("name"), action="deal_applied"
        )
        return self._attach_group_meta(cart, group)

    async def remove_deal(self, cafe_id: str, session_id: str, table_id: str) -> Cart:
        effective_id, group, participant = await self._context(cafe_id, session_id)
        self._assert_unlocked(group, session_id)
        async with get_cart_lock(cafe_id, effective_id):
            cart = await self._get_or_create_by_key(cafe_id, effective_id, table_id, group)
            cart.applied_deal_code = None
            await self._recalculate_and_save(cart)
        await self._broadcast_group_cart_change(
            cafe_id, group, session_id, (participant or {}).get("name"), action="deal_removed"
        )
        return self._attach_group_meta(cart, group)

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
        await self.cart_repo.save_cart(
            cart.cafe_id,
            cart.session_id,
            cart.model_dump(exclude={"removed", "group_id", "locked"}),
        )
