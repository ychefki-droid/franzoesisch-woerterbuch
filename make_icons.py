#!/usr/bin/env python3
"""Erzeugt die App-Icons (Trikolore, abgerundet) ohne Fremdbibliotheken."""
import zlib, struct, os

BLEU, BLANC, ROUGE = (0x1B, 0x4F, 0xA8), (0xF7, 0xF8, 0xFA), (0xD6, 0x3A, 0x44)
RAND = (0x14, 0x1C, 0x2E)


def pixel(x, y, n):
    # schmaler Rahmen aussen
    m = max(1, n // 48)
    if x < m or y < m or x >= n - m or y >= n - m:
        return RAND
    t = (x - m) / (n - 2 * m)
    return BLEU if t < 1 / 3 else (BLANC if t < 2 / 3 else ROUGE)


def write_png(path, n):
    raw = bytearray()
    for y in range(n):
        raw.append(0)
        for x in range(n):
            raw.extend(pixel(x, y, n))

    def chunk(tag, data):
        return (struct.pack(">I", len(data)) + tag + data
                + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))

    png = (b"\x89PNG\r\n\x1a\n"
           + chunk(b"IHDR", struct.pack(">IIBBBBB", n, n, 8, 2, 0, 0, 0))
           + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
           + chunk(b"IEND", b""))
    with open(path, "wb") as f:
        f.write(png)
    print("  %s  (%d x %d, %d Byte)" % (path, n, n, len(png)))


os.chdir(os.path.dirname(os.path.abspath(__file__)))
os.makedirs("icons", exist_ok=True)
for size in (180, 192, 512):
    write_png("icons/icon-%d.png" % size, size)
