"""
The orderable menu as the AI waiter sees it. Each dish gets a short code (the last 6 characters of its id) so
the model copies 6 characters instead of a 24-character ObjectId; codes stay the same for the whole session
because they come from the id, not from the dish's position in the list.
"""
import re
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple
from app.modules.cafes.hours import unorderable_sections
from app.modules.menu import combos as combo_rules
from app.modules.menu.stock import is_sold_out, today_ist
from app.modules.menu.repository import MenuRepository
from app.modules.menu.serializers import food_type

# Above this many dishes the list stops going into the prompt and the waiter searches instead.
PROMPT_MENU_LIMIT = 250
_DESCRIPTION_CHARS = 70


def _rupees(paise: int) -> str:
    value = paise / 100
    return f"₹{value:.0f}" if value == int(value) else f"₹{value:.2f}"


@dataclass
class MenuIndex:
    items: List[Dict[str, Any]] = field(default_factory=list)
    # The dishes inside the combos on this menu, by id (a combo's line and details name them).
    components: Dict[str, Dict[str, Any]] = field(default_factory=dict)
    _by_code: Dict[str, Dict[str, Any]] = field(default_factory=dict)
    _code_of: Dict[str, str] = field(default_factory=dict)

    @classmethod
    def build(cls, items: List[Dict[str, Any]], components: Optional[Dict[str, Dict[str, Any]]] = None) -> "MenuIndex":
        index = cls(items=items, components=components or {})
        short: Dict[str, List[str]] = defaultdict(list)
        for item in items:
            short[str(item["_id"])[-6:]].append(str(item["_id"]))
        for item in items:
            full = str(item["_id"])
            code = full[-6:] if len(short[full[-6:]]) == 1 else full  # a clash keeps the full id
            index._code_of[full] = code
            index._by_code[code] = item
            index._by_code[full] = item
        return index

    @property
    def fits_in_prompt(self) -> bool:
        return len(self.items) <= PROMPT_MENU_LIMIT

    def code(self, item_id: str) -> str:
        return self._code_of.get(str(item_id), str(item_id))

    def find(self, code_or_id: Any) -> Optional[Dict[str, Any]]:
        """A dish by its short code or full id, or None when it is not on the orderable menu."""
        return self._by_code.get(str(code_or_id or "").strip())

    def mentions(self, text: str, limit: int = 4) -> List[Dict[str, Any]]:
        """
        The dishes a reply names, in the order it names them (at most `limit`): "Try the Paneer Tikka Roll or a
        Cold Coffee" gives those two. Longer names are matched first, so "Cold Coffee" is not also read as
        "Coffee"; a name must stand as whole words, so "Tea" never matches inside "Steak".
        """
        lowered = (text or "").lower()
        if not lowered.strip():
            return []
        taken: List[range] = []
        found: List[Tuple[int, Dict[str, Any]]] = []
        for item in sorted(self.items, key=lambda i: -len(str(i.get("name") or ""))):
            name = " ".join(str(item.get("name") or "").lower().split())
            if len(name) < 3:
                continue
            for match in re.finditer(rf"(?<![\w]){re.escape(name)}(?![\w])", lowered):
                span = range(match.start(), match.end())
                if any(span.start < t.stop and t.start < span.stop for t in taken):
                    continue
                taken.append(span)
                found.append((match.start(), item))
                break
        seen, ordered = set(), []
        for _, item in sorted(found, key=lambda f: f[0]):
            if str(item["_id"]) not in seen:
                seen.add(str(item["_id"]))
                ordered.append(item)
        return ordered[:limit]

    def combo_text(self, item: Dict[str, Any]) -> str:
        """`COMBO: Veg Burger + Fries + Drink (Coke / Cold Coffee +₹30) · ₹329 separately, saves ₹80`"""
        bits = []
        for part in combo_rules.fixed_parts(item):
            doc = self.components.get(str(part["item_id"]))
            if doc:
                qty = int(part.get("quantity") or 1)
                bits.append(f"{qty} x {doc['name']}" if qty > 1 else doc["name"])
        for group in combo_rules.choice_groups(item):
            options = []
            for option in group.get("options") or []:
                doc = self.components.get(str(option.get("item_id")))
                if combo_rules.part_orderable(doc):
                    extra = int(option.get("extra_price_paise") or 0)
                    options.append(doc["name"] + (f" +{_rupees(extra)}" if extra else ""))
            bits.append(f"{group.get('name') or 'choice'} ({' / '.join(options)})")
        text = "COMBO: " + " + ".join(bits)
        separate = combo_rules.separate_price_paise(item, self.components)
        saves = separate - int(item.get("price_paise") or 0)
        if saves > 0:
            text += f" · {_rupees(separate)} separately, saves {_rupees(saves)}"
        return text

    def sections(self) -> List[str]:
        return sorted({(i.get("category") or "").strip() for i in self.items if (i.get("category") or "").strip()})

    def line(self, item: Dict[str, Any], with_description: bool = True) -> str:
        """`a1b2c3 Paneer Tikka · ₹249 · veg · sizes: Half ₹149 / Full ₹249 · add-ons · "Smoky cottage cheese..."`"""
        parts = [f"{self.code(item['_id'])} {item['name']}", _rupees(int(item["price_paise"])), food_type(item)]
        variants = item.get("variants") or []
        if variants:
            parts.append("sizes: " + " / ".join(f"{v['name']} {_rupees(int(v['price_paise']))}" for v in variants))
        if item.get("add_ons"):
            parts.append("add-ons")
        if combo_rules.is_combo(item):
            parts.append(self.combo_text(item))
        tags = [t for t in item.get("dietary_tags") or [] if str(t).lower() in ("vegan", "jain", "spicy", "gluten-free")]
        if tags:
            parts.append(", ".join(tags))
        spice = (item.get("spice_level") or "").strip().lower()
        if spice in ("mild", "medium", "hot"):
            parts.append({"mild": "mild spice", "medium": "medium spice", "hot": "hot & spicy"}[spice])
        cal = item.get("calories")
        if isinstance(cal, (int, float)) and not isinstance(cal, bool) and cal > 0:
            parts.append(f"{int(cal)} kcal")
        if item.get("is_chefs_special"):
            parts.append("CHEF'S SPECIAL")
        if item.get("is_new"):
            parts.append("NEW")
        if item.get("is_promoted"):
            parts.append("popular")
        if item.get("special_on") and item.get("special_on") == today_ist():
            note = " ".join(str(item.get("special_note") or "").split())
            parts.append("TODAY'S SPECIAL" + (f" ({note})" if note else ""))
        description = " ".join(str(item.get("description") or "").split())
        if with_description and description:
            cut = description[:_DESCRIPTION_CHARS]
            parts.append(f'"{cut}{"..." if len(description) > _DESCRIPTION_CHARS else ""}"')
        return " · ".join(parts)

    def as_prompt_text(self) -> str:
        by_section: Dict[str, List[str]] = defaultdict(list)
        for item in self.items:
            by_section[(item.get("category") or "").strip() or "Other"].append(self.line(item))
        return "\n".join(
            f"### {section}\n" + "\n".join(f"- {line}" for line in lines) for section, lines in by_section.items()
        )


async def load_menu_index(menu_repo: MenuRepository, cafe_id: str) -> MenuIndex:
    """
    What diners can order right now: published, available, in a section that is on and inside its time slot;
    combos only while the restaurant sells them and every dish inside can be made.
    """
    hidden = await unorderable_sections(menu_repo.db, cafe_id)
    items = [
        i for i in await menu_repo.get_published_menu(cafe_id)
        if i.get("is_available", True) and not is_sold_out(i) and (i.get("category") or "").strip().lower() not in hidden
    ]
    components: Dict[str, Dict[str, Any]] = {}
    if any(combo_rules.is_combo(i) for i in items):
        if await combo_rules.combos_active(menu_repo.db, cafe_id):
            components = await combo_rules.load_components(menu_repo.db, cafe_id, items)
            items = [i for i in items if not combo_rules.combo_problem(i, components)]
        else:
            items = [i for i in items if not combo_rules.is_combo(i)]
    return MenuIndex.build(items, components)
