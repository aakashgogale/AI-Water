"""
A pretend kitchen printer for testing without hardware.

It listens like a real network receipt printer (raw TCP, port 9100), decodes the ESC/POS it
receives and saves each ticket as a PNG in tools/out/, printing the text in the console too.

    python tools/fake_printer.py                     # Kitchen on 9100
    python tools/fake_printer.py --port 9101 --name Bar --width 384

Needs Pillow (already in backend/requirements.txt).
"""
import argparse
import datetime as dt
import os
import socket
import threading
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent / "out"


def mono_font(size: int):
    for path in ("C:/Windows/Fonts/consola.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
                 "/System/Library/Fonts/Menlo.ttc"):
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default(size=size)


def decode(data: bytes):
    """ESC/POS bytes -> blocks: ("text", line, style) | ("image", PIL.Image) | ("cut",) | ("beep",)."""
    blocks, line = [], bytearray()
    style = {"align": 0, "bold": False, "w": 1, "h": 1}

    def flush():
        blocks.append(("text", line.decode("cp437", errors="replace"), dict(style)))
        line.clear()

    i, n = 0, len(data)
    while i < n:
        b = data[i]
        if b == 0x0A:
            flush()
            i += 1
        elif b == 0x1B and i + 1 < n:  # ESC
            c = data[i + 1]
            if c == ord("@"):
                style.update(align=0, bold=False, w=1, h=1)
                i += 2
            elif c == ord("a"):
                style["align"] = data[i + 2] % 48 if i + 2 < n else 0
                i += 3
            elif c == ord("E"):
                style["bold"] = bool(data[i + 2]) if i + 2 < n else False
                i += 3
            elif c == ord("!"):
                v = data[i + 2] if i + 2 < n else 0
                style.update(bold=bool(v & 8), h=2 if v & 16 else 1, w=2 if v & 32 else 1)
                i += 3
            elif c == ord("d"):
                if line:
                    flush()
                blocks.extend([("text", "", dict(style))] * (data[i + 2] if i + 2 < n else 1))
                i += 3
            elif c == ord("B"):
                blocks.append(("beep",))
                i += 4
            elif c == ord("t") or c == ord("-") or c == ord("M"):
                i += 3
            else:
                i += 2
        elif b == 0x1D and i + 1 < n:  # GS
            c = data[i + 1]
            if c == ord("!"):
                v = data[i + 2] if i + 2 < n else 0
                style.update(w=(v >> 4) + 1, h=(v & 0x0F) + 1)
                i += 3
            elif c == ord("V"):
                if line:
                    flush()
                blocks.append(("cut",))
                i += 4 if i + 2 < n and data[i + 2] in (65, 66) else 3
            elif c == ord("v") and i + 7 < n and data[i + 2] == 0x30:
                xl, xh, yl, yh = data[i + 4], data[i + 5], data[i + 6], data[i + 7]
                row, h = xl + xh * 256, yl + yh * 256
                raw = data[i + 8: i + 8 + row * h]
                img = Image.frombytes("1", (row * 8, h), bytes(x ^ 0xFF for x in raw))
                if line:
                    flush()
                blocks.append(("image", img))
                i += 8 + row * h
            else:
                i += 3
        else:
            line.append(b)
            i += 1
    if line:
        flush()
    return blocks


def fitted_font(width: int, cpl: int):
    """The largest mono font that fits exactly `cpl` characters across, like the printer's built-in font."""
    size = 8
    while mono_font(size + 1).getlength("M" * cpl) <= width:
        size += 1
    return mono_font(size), size


def render(blocks, width: int) -> Image.Image:
    cpl = 48 if width >= 512 else 32
    font, size = fitted_font(width, cpl)
    line_h = int(size * 1.3)
    parts = []
    for blk in blocks:
        if blk[0] == "image":
            parts.append(blk[1].convert("L"))
        elif blk[0] == "text":
            _, text, st = blk
            # Draw at normal size, then stretch: a printer's double height/width scales each character cell.
            w_px = max(1, int(font.getlength(text)) + 2)
            cell = Image.new("L", (w_px, line_h), 255)
            ImageDraw.Draw(cell).text((0, 0), text, font=font, fill=0, stroke_width=1 if st["bold"] else 0, stroke_fill=0)
            cell = cell.resize((w_px * st["w"], line_h * st["h"]), Image.LANCZOS)
            row = Image.new("L", (width, cell.size[1]), 255)
            x = {0: 0, 1: (width - cell.size[0]) // 2, 2: width - cell.size[0]}.get(st["align"], 0)
            row.paste(cell, (max(0, x), 0))  # anything wider than the paper is cut off, as on a real printer
            parts.append(row)
        elif blk[0] == "cut":
            img = Image.new("L", (width, 14), 255)
            ImageDraw.Draw(img).line((0, 7, width, 7), fill=120, width=1)
            parts.append(img)
    total = sum(p.size[1] for p in parts) or 1
    paper = Image.new("L", (width + 24, total + 24), 255)
    y = 12
    for p in parts:
        paper.paste(p, (12, y))
        y += p.size[1]
    return paper


def handle(conn: socket.socket, addr, args):
    conn.settimeout(2.0)
    data = bytearray()
    try:
        while True:
            chunk = conn.recv(65536)
            if not chunk:
                break
            data += chunk
    except socket.timeout:
        pass
    finally:
        conn.close()
    if not data:
        return  # a discovery probe or a status check
    blocks = decode(bytes(data))
    OUT.mkdir(exist_ok=True)
    stamp = dt.datetime.now().strftime("%H%M%S-%f")[:-3]
    path = OUT / f"{args.name.lower()}-{stamp}.png"
    render(blocks, args.width).save(path)
    text = "\n".join(b[1] for b in blocks if b[0] == "text").strip("\n")
    images = sum(1 for b in blocks if b[0] == "image")
    beeps = any(b[0] == "beep" for b in blocks)
    print(f"\n=== {args.name} printer · {len(data)} bytes from {addr[0]}{' · BEEP' if beeps else ''} ===")
    print(text if text else f"[{images} image block(s): printed as a picture]")
    print(f"--- saved {path}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=9100)
    ap.add_argument("--name", default="Kitchen")
    ap.add_argument("--width", type=int, default=576, help="paper width in dots: 576 for 80mm, 384 for 58mm")
    ap.add_argument("--host", default="0.0.0.0")
    args = ap.parse_args()
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind((args.host, args.port))
    srv.listen(16)
    print(f"Fake {args.name} printer listening on {args.host}:{args.port} ({args.width} dots). Tickets go to {OUT}")
    while True:
        conn, addr = srv.accept()
        threading.Thread(target=handle, args=(conn, addr, args), daemon=True).start()


if __name__ == "__main__":
    main()
