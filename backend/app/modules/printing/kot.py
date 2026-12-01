"""
The kitchen order ticket: what goes on it (a printer-independent document) and how it becomes
printer bytes, either as ESC/POS text or as a bitmap for scripts ESC/POS can't print (Hindi, Tamil...).
"""
import io
import os
import textwrap
from datetime import datetime
from functools import lru_cache
from typing import Any, Dict, List, Optional, Tuple

from PIL import Image, ImageDraw, ImageFont

from app.modules.orders.place import place_label
from app.modules.printing.escpos import EscPos
from app.timeutil import IST, as_utc, utcnow

# dots = printable width in printer dots; cpl = characters per line in the normal font.
PROFILES: Dict[str, Dict[str, Any]] = {
    "generic_80": {"label": "Generic 80mm (most printers)", "paper_mm": 80, "dots": 576, "cpl": 48},
    "generic_58": {"label": "Generic 58mm", "paper_mm": 58, "dots": 384, "cpl": 32},
    "epson_tm_t82": {"label": "Epson TM-T82 / TM-T81", "paper_mm": 80, "dots": 512, "cpl": 42},
    "epson_tm_t88": {"label": "Epson TM-T88 / TM-m30", "paper_mm": 80, "dots": 512, "cpl": 42},
    "tvs_rp3230": {"label": "TVS RP 3230 / RP 3200", "paper_mm": 80, "dots": 576, "cpl": 48},
    "xprinter_80": {"label": "Xprinter XP-N160 / Q838 (80mm)", "paper_mm": 80, "dots": 576, "cpl": 48},
    "xprinter_58": {"label": "Xprinter XP-58 (58mm)", "paper_mm": 58, "dots": 384, "cpl": 32},
    "rongta_80": {"label": "Rongta RP326 / RP332", "paper_mm": 80, "dots": 576, "cpl": 48},
    "posiflex_80": {"label": "Posiflex PP-8800 / Aura", "paper_mm": 80, "dots": 576, "cpl": 48},
    "star_escpos_80": {"label": "Star TSP143 / mC-Print (ESC/POS mode)", "paper_mm": 80, "dots": 576, "cpl": 48},
    "bt_58": {"label": "58mm Bluetooth portable", "paper_mm": 58, "dots": 384, "cpl": 32},
    "bt_80": {"label": "80mm Bluetooth portable", "paper_mm": 80, "dots": 576, "cpl": 48},
}
DEFAULT_PROFILE = "generic_80"
TEXT_MODES = ("auto", "text", "image")

KIND_BANNER = {"kot_void": "*** CANCELLED ***", "reprint": "REPRINT", "test": "TEST PRINT"}
ORDER_TYPE_LABEL = {"takeaway": "Parcel", "phone": "Phone order", "dine_in": "Dine-in"}


def resolve_profile(profile: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    profile = profile or {}
    base = PROFILES.get(profile.get("model") or DEFAULT_PROFILE, PROFILES[DEFAULT_PROFILE])
    out = {
        "model": profile.get("model") or DEFAULT_PROFILE,
        "dots": int(profile.get("dots") or base["dots"]),
        "cpl": int(profile.get("cpl") or base["cpl"]),
        "paper_mm": base["paper_mm"],
        "text_mode": profile.get("text_mode") if profile.get("text_mode") in TEXT_MODES else "auto",
        "cutter": profile.get("cutter", True),
        "beeper": profile.get("beeper", True),
        "codepage": profile.get("codepage") or "cp437",
    }
    return out


# ------------------------------------------------------------------ document


def kot_doc(
    order: Dict[str, Any],
    items: List[Dict[str, Any]],
    *,
    kind: str,
    kot_no: Optional[int],
    station: str,
    reprint: bool = False,
    show_prices: bool = False,
) -> Dict[str, Any]:
    created = as_utc(order.get("created_at")) or utcnow()
    lines = []
    for it in items:
        qty = int(it.get("quantity") or 1)
        lines.append({
            "qty": qty,
            "name": str(it.get("name") or "Item"),
            "variant": it.get("variant_name"),
            "parts": [
                f"{qty * int(p.get('quantity') or 1)} x {p.get('name') or 'Dish'}" for p in it.get("combo_parts") or []
            ],
            "add_ons": [str(a.get("name")) for a in (it.get("selected_add_ons") or []) if a.get("name")],
            "note": (it.get("special_instructions") or "").strip() or None,
            "price_paise": it.get("line_total_paise") if show_prices else None,
        })
    bag = (order.get("channel") or {}).get("bag_qr") if kind == "kot" else None
    out = {
        "kind": kind,
        "banner": KIND_BANNER.get("reprint" if reprint and kind == "kot" else kind),
        "kot_no": kot_no,
        "station": station,
        "place": place_label(order),
        "order_type": ORDER_TYPE_LABEL.get(order.get("order_type") or ""),
        "order_no": order.get("order_no") or str(order.get("_id", ""))[-6:].upper(),
        "customer": order.get("customer_name") if order.get("order_type") in ("takeaway", "phone") else None,
        "pickup_time": order.get("pickup_time"),
        "printed_at": utcnow().astimezone(IST).strftime("%d %b %I:%M %p"),
        "ordered_at": created.astimezone(IST).strftime("%I:%M %p").lstrip("0"),
        "items": lines,
        "notes": (order.get("special_instructions") or "").strip() or None,
    }
    if bag:  # an online order's slip goes in the bag: a QR to order direct next time
        out["bag_qr"] = bag
    return out


def test_doc(printer_name: str) -> Dict[str, Any]:
    return {
        "kind": "test", "banner": "TEST PRINT", "kot_no": None, "station": printer_name, "place": "Printer check",
        "order_type": None, "order_no": "TEST", "customer": None, "pickup_time": None,
        "printed_at": utcnow().astimezone(IST).strftime("%d %b %I:%M %p"), "ordered_at": "",
        "items": [
            {"qty": 2, "name": "Paneer Butter Masala", "variant": "Full", "add_ons": ["Extra butter"], "note": "less spicy", "price_paise": None},
            {"qty": 1, "name": "Butter Naan", "variant": None, "add_ons": [], "note": None, "price_paise": None},
        ],
        "notes": "If this prints cleanly, the printer is ready for KOTs.",
    }


def doc_lines(doc: Dict[str, Any]) -> List[Tuple[str, str]]:
    """
    (style, text) rows; wrapping is done by the renderer. Styles: banner, big, bold, normal, small, rule.
    A "_c" suffix centres the row. "pair", "pair_bold" and "pair_big" hold "left\x1fright" (a price column).
    """
    if doc.get("kind") == "bill":
        return bill_lines(doc)
    rows: List[Tuple[str, str]] = []
    if doc.get("banner"):
        rows.append(("banner", doc["banner"]))
    title = f"KOT #{doc['kot_no']}" if doc.get("kot_no") else "KOT"
    rows.append(("big_c", title))
    rows.append(("bold_c", str(doc.get("station") or "").upper()))
    rows.append(("rule", ""))
    place = doc["place"]
    if doc.get("order_type") and doc["order_type"] not in place:
        place = f"{place} · {doc['order_type']}"
    rows.append(("big", place))
    if doc.get("customer"):
        who = doc["customer"] + (f" · pickup {doc['pickup_time']}" if doc.get("pickup_time") else "")
        rows.append(("bold", who))
    meta = f"Order {doc['order_no']}"
    if doc.get("ordered_at"):
        meta += f" · {doc['ordered_at']}"
    rows.append(("normal", meta))
    if doc.get("notes") and doc.get("kind") != "test":
        # The guest's note goes above the dishes, boxed off, so the kitchen reads it first.
        rows.append(("rule", ""))
        rows.append(("bold_c", "*** NOTE FROM GUEST ***"))
        rows.append(("big", doc["notes"]))
    rows.append(("rule", ""))
    count = 0
    for it in doc["items"]:
        count += it["qty"]
        name = it["name"] + (f" ({it['variant']})" if it.get("variant") else "")
        price = f"  Rs {it['price_paise'] / 100:.0f}" if it.get("price_paise") is not None else ""
        rows.append(("big", f"{it['qty']} x {name}{price}"))
        for part in it.get("parts") or []:
            rows.append(("bold", f"   - {part}"))
        for add in it.get("add_ons") or []:
            rows.append(("normal", f"   + {add}"))
        if it.get("note"):
            rows.append(("bold", f"   >> {it['note']}"))
    rows.append(("rule", ""))
    if doc.get("notes") and doc.get("kind") == "test":
        rows.append(("bold", f"Note: {doc['notes']}"))
    rows.append(("normal", f"Items: {count}"))
    rows.append(("small", f"Printed {doc['printed_at']}"))
    if doc.get("bag_qr"):  # last, so a bitmap slip prints it after its picture with the printer's QR command
        rows.append(("rule", ""))
        rows.append(("bold_c", doc["bag_qr"]["caption"]))
        rows.append(("qr", doc["bag_qr"]["url"]))
    return rows


# ------------------------------------------------------------------ bills


def money(paise: Any) -> str:
    return f"{int(paise or 0) / 100:,.2f}"


def _pct(value: Any) -> str:
    return f"{float(value or 0):g}%"


def bill_items(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    out = []
    for it in items:
        qty = int(it.get("quantity") or 1)
        line = int(it.get("line_total_paise") or 0)
        out.append({
            "qty": qty,
            "name": str(it.get("name") or "Item") + (f" ({it['variant_name']})" if it.get("variant_name") else ""),
            "add_ons": [str(a.get("name")) for a in (it.get("selected_add_ons") or []) if a.get("name")],
            "parts": [str(p.get("name")) + (f" x{int(p['quantity'])}" if int(p.get("quantity") or 1) > 1 else "")
                      for p in it.get("combo_parts") or [] if p.get("name")],
            "unit_paise": int(it.get("unit_price_paise") or (line // qty if qty else 0)),
            "line_paise": line,
        })
    return out


def bill_doc(
    cafe: Dict[str, Any],
    *,
    place: str,
    items: List[Dict[str, Any]],
    subtotal_paise: int,
    discount_paise: int = 0,
    service_charge_paise: int = 0,
    gst_paise: int = 0,
    total_paise: int,
    paid_paise: int = 0,
    bill_no: Optional[str] = None,
    order_nos: Optional[List[str]] = None,
    customer: Optional[str] = None,
    payment_label: Optional[str] = None,
    created_at: Any = None,
    gst_rate_percent: Optional[float] = None,
    delivery_fee_paise: int = 0,
) -> Dict[str, Any]:
    """A customer bill for receipt paper. Amounts come from the stored bill or orders; nothing is re-priced here."""
    from app.modules.bills import format as bill_format

    tax = cafe.get("tax_config") or {}
    fmt = bill_format.format_of(cafe)
    due = max(0, total_paise - paid_paise)
    qr = bill_format.upi_link(cafe, due, f"Bill {bill_no}" if bill_no else place)
    city = " ".join(x for x in (cafe.get("city"), cafe.get("pincode")) if x)
    cafe_lines = [x for x in (cafe.get("address"), city, f"Ph: {cafe['phone']}" if cafe.get("phone") else None) if x]
    if gst_rate_percent is None:  # a bill stores the rate it was charged at; otherwise today's setting
        gst_rate_percent = float(tax.get("gst_rate_percent") or 0) if tax.get("gst_enabled") else 0.0
    gst_rate = float(gst_rate_percent)
    cgst = gst_paise // 2
    when = (as_utc(created_at) or utcnow()).astimezone(IST)
    return {
        "kind": "bill",
        "cafe_name": cafe.get("name") or "Restaurant",
        "cafe_lines": cafe_lines,
        "gstin": tax.get("gstin"),
        "title": "TAX INVOICE" if tax.get("gstin") and gst_paise else "BILL",
        "bill_no": bill_no,
        "date": when.strftime("%d %b %Y %I:%M %p"),
        "place": place,
        "order_nos": order_nos or [],
        "customer": customer if fmt["show_customer"] else None,
        "header_lines": bill_format.lines(fmt["header_text"]),
        "footer_lines": bill_format.lines(fmt["footer_text"]),
        "upi_qr": qr,
        "items": bill_items(items),
        "subtotal_paise": subtotal_paise,
        "discount_paise": discount_paise,
        "service_charge_paise": service_charge_paise,
        "service_charge_percent": tax.get("service_charge_percent") or 0,
        "delivery_fee_paise": delivery_fee_paise,
        "cgst_paise": cgst,
        "sgst_paise": gst_paise - cgst,
        "gst_half_percent": gst_rate / 2,
        "total_paise": total_paise,
        "paid_paise": paid_paise,
        "due_paise": max(0, total_paise - paid_paise),
        "payment_label": payment_label,
        "printed_at": utcnow().astimezone(IST).strftime("%d %b %I:%M %p"),
    }


def bill_lines(doc: Dict[str, Any]) -> List[Tuple[str, str]]:
    rows: List[Tuple[str, str]] = [("big_c", doc["cafe_name"])]
    rows += [("normal_c", line) for line in doc.get("cafe_lines") or []]
    rows += [("normal_c", line) for line in doc.get("header_lines") or []]
    if doc.get("gstin"):
        rows.append(("normal_c", f"GSTIN: {doc['gstin']}"))
    rows.append(("bold_c", doc.get("title") or "BILL"))
    rows.append(("rule", ""))
    label = f"Bill {doc['bill_no']}" if doc.get("bill_no") else "Table bill"
    rows.append(("pair", f"{label}\x1f{doc['date']}"))
    rows.append(("bold", doc["place"] + (f" · {doc['customer']}" if doc.get("customer") else "")))
    if doc.get("order_nos"):
        rows.append(("small", "Order " + ", ".join(doc["order_nos"])))
    rows.append(("rule", ""))
    rows.append(("pair_bold", "Item\x1fAmount"))
    for it in doc["items"]:
        rows.append(("normal", it["name"]))
        rows.append(("pair", f"   {it['qty']} x {money(it['unit_paise'])}\x1f{money(it['line_paise'])}"))
        if it.get("parts"):
            rows.append(("small", f"   ({', '.join(it['parts'])})"))
        for add in it.get("add_ons") or []:
            rows.append(("small", f"   + {add}"))
    rows.append(("rule", ""))
    rows.append(("pair", f"Subtotal\x1f{money(doc['subtotal_paise'])}"))
    if doc.get("discount_paise"):
        rows.append(("pair", f"Discount\x1f-{money(doc['discount_paise'])}"))
    if doc.get("service_charge_paise"):
        rows.append(("pair", f"Service charge {_pct(doc.get('service_charge_percent'))}\x1f{money(doc['service_charge_paise'])}"))
    if doc.get("delivery_fee_paise"):
        rows.append(("pair", f"Delivery charge\x1f{money(doc['delivery_fee_paise'])}"))
    if doc.get("cgst_paise") or doc.get("sgst_paise"):
        half = f" {_pct(doc['gst_half_percent'])}" if doc.get("gst_half_percent") else ""
        rows.append(("pair", f"CGST{half}\x1f{money(doc['cgst_paise'])}"))
        rows.append(("pair", f"SGST{half}\x1f{money(doc['sgst_paise'])}"))
    rows.append(("pair_big", f"TOTAL\x1fRs {money(doc['total_paise'])}"))
    rows.append(("rule", ""))
    if doc.get("paid_paise") and doc.get("due_paise"):
        rows.append(("pair", f"Paid\x1f{money(doc['paid_paise'])}"))
        rows.append(("pair_bold", f"Balance due\x1fRs {money(doc['due_paise'])}"))
    if doc.get("payment_label"):
        rows.append(("bold_c", doc["payment_label"]))
    footer = doc["footer_lines"] if "footer_lines" in doc else ["Thank you! Please visit again."]
    rows += [("normal_c", line) for line in footer]
    rows.append(("small_c", f"Printed {doc['printed_at']}"))
    if doc.get("upi_qr") and doc.get("due_paise"):
        # Last, so a bitmap bill can print the code after its picture with the printer's own QR command.
        rows.append(("bold_c", f"Scan to pay Rs {money(doc['due_paise'])} by UPI"))
        rows.append(("qr", doc["upi_qr"]))
    return rows


def _style(style: str) -> Tuple[str, bool, bool]:
    """(base size style, centred, price-column pair)."""
    if style.startswith("pair"):
        return {"pair": "normal", "pair_bold": "bold", "pair_big": "big"}[style], False, True
    if style.endswith("_c"):
        return style[:-2], True, False
    return style, style == "banner", False


def _printable(text: str) -> str:
    return text.replace("·", "-").replace("₹", "Rs ")


def needs_image(doc: Dict[str, Any], codepage: str = "cp437") -> bool:
    """True when some text can't be printed in the printer's built-in character set."""
    for _, text in doc_lines(doc):
        try:
            _printable(text).replace("\x1f", " ").encode(codepage)
        except UnicodeEncodeError:
            return True
    return False


def _beeps(doc: Dict[str, Any]) -> bool:
    return doc.get("kind") in ("kot", "kot_void")


# ------------------------------------------------------------------ ESC/POS text


def render_escpos_text(doc: Dict[str, Any], profile: Dict[str, Any]) -> bytes:
    cpl = profile["cpl"]
    p = EscPos(profile["codepage"])
    for style, text in doc_lines(doc):
        if style == "qr":
            p.align("center").qr(text).feed(1).align("left")
            continue
        text = _printable(text)
        if style == "rule":
            p.align("left").size(1, 1).bold(False).line("-" * cpl)
            continue
        if style == "banner":
            p.align("center").size(2, 2).bold(True)
            for part in textwrap.wrap(text, cpl // 2) or [""]:
                p.line(part)
            continue
        base, centred, pair = _style(style)
        big = base == "big"
        p.size(1, 2 if big else 1).bold(big or base == "bold")
        if pair:
            left, right = text.split("\x1f", 1)
            p.align("left")
            if len(left) + len(right) + 1 <= cpl:
                p.line(left + " " * (cpl - len(left) - len(right)) + right)
            else:
                for part in textwrap.wrap(left, cpl) or [""]:
                    p.line(part)
                p.line(right.rjust(cpl))
            continue
        p.align("center" if centred else "left")
        indent = "    " if big and not centred else ""
        for part in textwrap.wrap(text, cpl, subsequent_indent=indent, drop_whitespace=True) or [""]:
            p.line(part)
    p.size(1, 1).bold(False)
    return p.build(cut=profile["cutter"], beep=profile["beeper"] and _beeps(doc))


# ------------------------------------------------------------------ bitmap (any script)

# Unicode blocks of scripts ESC/POS can't print, and the Noto font for each.
_SCRIPTS = [
    (0x0900, 0x097F, "Devanagari"), (0x0980, 0x09FF, "Bengali"), (0x0A00, 0x0A7F, "Gurmukhi"),
    (0x0A80, 0x0AFF, "Gujarati"), (0x0B00, 0x0B7F, "Oriya"), (0x0B80, 0x0BFF, "Tamil"),
    (0x0C00, 0x0C7F, "Telugu"), (0x0C80, 0x0CFF, "Kannada"), (0x0D00, 0x0D7F, "Malayalam"),
    (0x0600, 0x06FF, "Arabic"), (0x0E00, 0x0E7F, "Thai"),
]
_FONT_DIRS = ["/usr/share/fonts/truetype/noto", "/usr/share/fonts/opentype/noto", "/usr/share/fonts/noto", "C:/Windows/Fonts"]


def _script(ch: str) -> Optional[str]:
    code = ord(ch)
    for lo, hi, name in _SCRIPTS:
        if lo <= code <= hi:
            return name
    return None


def _font_file(script: Optional[str], bold: bool) -> Optional[str]:
    custom = os.environ.get("KOT_FONT_PATH")
    names = []
    weight = "Bold" if bold else "Regular"
    if script:
        names += [f"NotoSans{script}-{weight}.ttf", f"NotoSans{script}-Regular.ttf", f"NotoSans{script}UI-{weight}.ttf"]
        names += ["Nirmala.ttc", "NirmalaB.ttc"] if script not in ("Arabic", "Thai") else ["arial.ttf", "tahoma.ttf"]
    names += [f"NotoSans-{weight}.ttf", "NotoSans-Regular.ttf", "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf",
              "arialbd.ttf" if bold else "arial.ttf"]
    if custom and os.path.exists(custom) and not script:
        return custom
    for d in _FONT_DIRS:
        for n in names:
            path = os.path.join(d, n)
            if os.path.exists(path):
                return path
    return custom if custom and os.path.exists(custom) else None


@lru_cache(maxsize=64)
def _font(script: Optional[str], bold: bool, size: int):
    path = _font_file(script, bold)
    if path:
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            pass
    return ImageFont.load_default(size=size)


def _runs(text: str) -> List[Tuple[Optional[str], str]]:
    """Splits a line into runs of one script; spaces, digits and punctuation join the run they sit in."""
    runs: List[Tuple[Optional[str], str]] = []
    for ch in text:
        s = _script(ch)
        if runs and (s == runs[-1][0] or (s is None and not ch.isalpha())):
            runs[-1] = (runs[-1][0], runs[-1][1] + ch)
        else:
            runs.append((s, ch))
    return runs


def _width(text: str, bold: bool, size: int) -> float:
    return sum(_font(s, bold, size).getlength(t) for s, t in _runs(text))


def _wrap(text: str, max_px: int, bold: bool, size: int, indent: str = "") -> List[str]:
    lead = text[: len(text) - len(text.lstrip(" "))]
    indent = indent or lead
    out, current = [], lead
    for word in text.strip(" ").split(" "):
        candidate = f"{current} {word}" if current else word
        if not current or _width(candidate, bold, size) <= max_px:
            current = candidate
        else:
            out.append(current)
            current = indent + word
    out.append(current)
    return out


def render_image(doc: Dict[str, Any], profile: Dict[str, Any]) -> Image.Image:
    width = profile["dots"]
    base = max(16, round(width / profile["cpl"] * 1.9))  # about cpl characters across, like the printer's font
    sizes = {"banner": base * 2, "big": round(base * 1.45), "bold": base, "normal": base, "small": round(base * 0.8)}
    pad = 4
    rows: List[Tuple[str, str, int, bool, bool]] = []  # (base style, text, size, centred, pair)
    for style, text in doc_lines(doc):
        if style == "qr":  # printed after the picture with the printer's QR command (see render_escpos_image)
            continue
        if style == "rule":
            rows.append(("rule", "", base, False, False))
            continue
        kind, centred, pair = _style(style)
        bold = kind in ("banner", "big", "bold")
        size = sizes[kind]
        if pair:
            left, right = text.split("\x1f", 1)
            if _width(left, bold, size) + _width(right, bold, size) + size <= width - 2 * pad:
                rows.append((kind, text, size, False, True))
            else:
                rows += [(kind, part, size, False, False) for part in _wrap(left, width - 2 * pad, bold, size)]
                rows.append((kind, "\x1f" + right, size, False, True))
            continue
        indent = "    " if kind == "big" and not centred else ""
        for part in _wrap(text, width - 2 * pad, bold, size, indent=indent):
            rows.append((kind, part, size, centred, False))

    heights = [(s // 2 if st == "rule" else round(s * 1.35)) for st, _, s, _, _ in rows]
    img = Image.new("L", (width, sum(heights) + 2 * pad), 255)
    draw = ImageDraw.Draw(img)

    def put(x: float, y: int, text: str, bold: bool, size: int, fill: int) -> None:
        for script, part in _runs(text):
            font = _font(script, bold, size)
            draw.text((x, y), part, font=font, fill=fill)
            x += font.getlength(part)

    y = pad
    for (kind, text, size, centred, pair), h in zip(rows, heights):
        if kind == "rule":
            draw.line((pad, y + h // 2, width - pad, y + h // 2), fill=0, width=2)
            y += h
            continue
        bold = kind in ("banner", "big", "bold")
        fill = 0
        if kind == "banner":
            draw.rectangle((pad, y, width - pad, y + h - 2), fill=0)
            fill = 255
        if pair:
            left, right = text.split("\x1f", 1)
            if left:
                put(pad, y, left, bold, size, fill)
            put(width - pad - _width(right, bold, size), y, right, bold, size, fill)
        else:
            x = (width - _width(text, bold, size)) / 2 if centred else pad
            put(x, y, text, bold, size, fill)
        y += h
    return img.point(lambda v: 0 if v < 160 else 255, mode="1")


def render_escpos_image(doc: Dict[str, Any], profile: Dict[str, Any]) -> bytes:
    p = EscPos(profile["codepage"])
    p.image(render_image(doc, profile))
    for style, text in doc_lines(doc):
        if style == "qr":
            p.align("center").qr(text).feed(1).align("left")
    return p.build(cut=profile["cutter"], beep=profile["beeper"] and _beeps(doc))


def render(doc: Dict[str, Any], profile: Dict[str, Any]) -> bytes:
    """Printer bytes for this document, picking text or bitmap mode from the printer's settings."""
    mode = profile["text_mode"]
    if mode == "image" or (mode == "auto" and needs_image(doc, profile["codepage"])):
        return render_escpos_image(doc, profile)
    return render_escpos_text(doc, profile)


def preview_png(doc: Dict[str, Any], profile: Dict[str, Any]) -> bytes:
    buf = io.BytesIO()
    render_image(doc, profile).convert("L").save(buf, format="PNG")
    return buf.getvalue()


def ist_day(now: Optional[datetime] = None) -> str:
    return (as_utc(now) or utcnow()).astimezone(IST).strftime("%Y-%m-%d")
