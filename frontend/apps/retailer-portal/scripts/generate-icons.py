#!/usr/bin/env python3
"""Draws the portal's app icons (public/icon-*.png) with the standard library only.

The mark is the favicon's "D" on the brand blue. `icon-192.png` and `icon-512.png` are rounded
(purpose "any"); `icon-maskable-512.png` is full-bleed with the mark inside the safe zone.
Run: python3 scripts/generate-icons.py
"""
import math
import struct
import zlib
from pathlib import Path

BLUE = (0x27, 0x54, 0xC5)
WHITE = (255, 255, 255)
OUT = Path(__file__).resolve().parent.parent / "public"


def seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def glyph_dist(x, y):
    """Distance (in 32-unit space) to the centre line of the D: M8 22V10h7a6 6 0 0 1 0 12z."""
    d = min(
        seg_dist(x, y, 8, 22, 8, 10),
        seg_dist(x, y, 8, 10, 15, 10),
        seg_dist(x, y, 15, 22, 8, 22),
    )
    if x >= 15:  # the half circle, centre (15, 16), radius 6
        d = min(d, abs(math.hypot(x - 15, y - 16) - 6))
    else:  # left of the centre the arc's end points are the nearest parts
        d = min(d, math.hypot(x - 15, y - 10), math.hypot(x - 15, y - 22))
    return d


def in_rounded_square(x, y, radius):
    cx = min(max(x, radius), 32 - radius)
    cy = min(max(y, radius), 32 - radius)
    return math.hypot(x - cx, y - cy) <= radius


def render(size, rounded, glyph_scale):
    samples = 3
    rows = []
    for py in range(size):
        row = bytearray([0])
        for px in range(size):
            r = g = b = a = 0.0
            for sy in range(samples):
                for sx in range(samples):
                    x = (px + (sx + 0.5) / samples) / size * 32
                    y = (py + (sy + 0.5) / samples) / size * 32
                    if rounded and not in_rounded_square(x, y, 6):
                        continue
                    # Scale the mark about the centre (16, 16) for the safe zone.
                    gx = 16 + (x - 16) / glyph_scale
                    gy = 16 + (y - 16) / glyph_scale
                    on = glyph_dist(gx, gy) <= 1.5
                    colour = WHITE if on else BLUE
                    r, g, b, a = r + colour[0], g + colour[1], b + colour[2], a + 1
            n = samples * samples
            if a == 0:
                row += bytes([0, 0, 0, 0])
            else:
                row += bytes([round(r / a), round(g / a), round(b / a), round(255 * a / n)])
        rows.append(bytes(row))
    return b"".join(rows)


def png(size, rounded, glyph_scale):
    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    data = zlib.compress(render(size, rounded, glyph_scale), 9)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", data) + chunk(b"IEND", b"")


for name, size, rounded, scale in [
    ("icon-192.png", 192, True, 1.0),
    ("icon-512.png", 512, True, 1.0),
    ("icon-maskable-512.png", 512, False, 0.62),
]:
    (OUT / name).write_bytes(png(size, rounded, scale))
    print("wrote", name)
