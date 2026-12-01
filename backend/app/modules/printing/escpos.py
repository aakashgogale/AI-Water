"""
A small ESC/POS encoder: the subset every Epson-compatible receipt printer understands
(Epson, TVS, Xprinter, Rongta, Posiflex, Everycom, Hoin and most Bluetooth portables).
"""
from typing import Optional

from PIL import Image

ESC = b"\x1b"
GS = b"\x1d"


class EscPos:
    def __init__(self, codepage: str = "cp437"):
        self.buf = bytearray()
        self.codepage = codepage
        self.raw(ESC + b"@")  # reset

    def raw(self, data: bytes) -> "EscPos":
        self.buf += data
        return self

    def align(self, where: str) -> "EscPos":
        return self.raw(ESC + b"a" + bytes([{"left": 0, "center": 1, "right": 2}[where]]))

    def bold(self, on: bool) -> "EscPos":
        return self.raw(ESC + b"E" + bytes([1 if on else 0]))

    def size(self, width: int = 1, height: int = 1) -> "EscPos":
        """Character magnification, 1..8 each way."""
        return self.raw(GS + b"!" + bytes([((width - 1) << 4) | (height - 1)]))

    def text(self, value: str) -> "EscPos":
        return self.raw(value.encode(self.codepage, errors="replace"))

    def line(self, value: str = "") -> "EscPos":
        return self.text(value).raw(b"\n")

    def feed(self, lines: int = 1) -> "EscPos":
        return self.raw(ESC + b"d" + bytes([max(0, min(lines, 255))]))

    def cut(self, partial: bool = True) -> "EscPos":
        # GS V 66 n: feed n dots then cut, so the last line clears the blade.
        return self.raw(GS + b"V" + bytes([66 if partial else 65, 48]))

    def beep(self, times: int = 2) -> "EscPos":
        # ESC B n t: the buzzer most kitchen printers have (ignored by those without one).
        return self.raw(ESC + b"B" + bytes([max(1, min(times, 9)), 3]))

    def qr(self, data: str, size: int = 6) -> "EscPos":
        """A QR code with the printer's own command (GS ( k, model 2, error correction M). Printers without it skip it."""
        payload = data.encode("ascii", "ignore")[:700]
        n = len(payload) + 3
        fn = GS + b"(k"
        self.raw(fn + bytes([4, 0, 49, 65, 50, 0]))  # model 2
        self.raw(fn + bytes([3, 0, 49, 67, max(1, min(size, 16))]))  # module size
        self.raw(fn + bytes([3, 0, 49, 69, 49]))  # error correction M
        self.raw(fn + bytes([n % 256, n // 256, 49, 80, 48]) + payload)  # store the data
        return self.raw(fn + bytes([3, 0, 49, 81, 48]))  # print it

    def image(self, img: Image.Image) -> "EscPos":
        """Prints a picture as a raster bitmap (GS v 0), in bands so slow printers' buffers keep up."""
        mono = img.convert("1")
        width, height = mono.size
        row_bytes = (width + 7) // 8
        band = 128
        for top in range(0, height, band):
            part = mono.crop((0, top, width, min(top + band, height)))
            h = part.size[1]
            # PIL "1" mode: 0 = black. ESC/POS: bit set = black, so invert.
            data = bytes(b ^ 0xFF for b in part.tobytes())
            # tobytes() pads each row to whole bytes already, matching row_bytes.
            self.raw(GS + b"v0" + bytes([0, row_bytes & 0xFF, row_bytes >> 8, h & 0xFF, h >> 8]) + data)
        return self

    def build(self, cut: bool = True, beep: bool = False, feed: int = 3, partial: Optional[bool] = True) -> bytes:
        if beep:
            self.beep()
        self.feed(feed)
        if cut:
            self.cut(partial=bool(partial))
        return bytes(self.buf)
