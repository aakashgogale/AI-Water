"""
Units for raw materials. Every quantity is stored as an integer number of thousandths of the ingredient's base unit
("milli"): 1 kg of a gram-based ingredient is 1,000,000; half a lemon (pcs) is 500. No floats are ever stored.

Base units: g (weight), ml (volume), pcs (count). People type kg, g, L, ml, pcs or dozen; packs are per ingredient.
"""
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Optional

BASES = ("g", "ml", "pcs")
UNITS = {
    "kg": ("g", 1000), "g": ("g", 1),
    "l": ("ml", 1000), "ml": ("ml", 1),
    "pcs": ("pcs", 1), "dozen": ("pcs", 12),
}
MILLI = 1000


class UnitError(ValueError):
    pass


def to_milli(quantity, unit: str, base: str, pack_milli: Optional[int] = None) -> int:
    """'2.5', 'kg', base 'g' -> 2,500,000. 'pack' uses the ingredient's pack size. Refuses units of another kind."""
    try:
        amount = Decimal(str(quantity).strip())
    except (InvalidOperation, AttributeError):
        raise UnitError("Enter a number, e.g. 2.5")
    if not amount.is_finite():
        raise UnitError("Enter a number, e.g. 2.5")
    unit = (unit or base).strip().lower()
    if unit == "pack":
        if not pack_milli:
            raise UnitError("This ingredient has no pack size set")
        return int((amount * pack_milli).quantize(Decimal(1), rounding=ROUND_HALF_UP))
    if unit not in UNITS:
        raise UnitError(f"Unknown unit '{unit}'")
    unit_base, factor = UNITS[unit]
    if unit_base != base:
        raise UnitError(f"{unit} is not a unit of {base}")
    return int((amount * factor * MILLI).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def show(milli: int, base: str) -> str:
    """2,500,000 g-milli -> '2.5 kg'; 750,000 -> '750 g'; 1,500 pcs-milli -> '1.5 pcs'."""
    value = Decimal(milli) / MILLI
    big = {"g": ("kg", 1000), "ml": ("L", 1000)}.get(base)
    if big and abs(value) >= big[1]:
        return f"{(value / big[1]).normalize():f} {big[0]}"
    return f"{value.normalize():f} {base}"
