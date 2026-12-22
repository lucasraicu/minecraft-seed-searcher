"""Asset generator for Bedrock Central Bank & Player Economy addon.

Generates:
- 16x16 bank_card.png item texture
- 64x64 pack_icon.png for Behavior Pack
- 64x64 pack_icon.png for Resource Pack
"""

import os
import struct
import zlib
from pathlib import Path


def create_png(width: int, height: int, rgba_rows: list[list[tuple[int, int, int, int]]]) -> bytes:
    """Create a valid PNG binary from RGBA pixel rows."""
    signature = b"\x89PNG\r\n\x1a\n"

    # IHDR
    ihdr_data = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    ihdr_crc = zlib.crc32(b"IHDR" + ihdr_data)
    ihdr_chunk = struct.pack(">I", len(ihdr_data)) + b"IHDR" + ihdr_data + struct.pack(">I", ihdr_crc)

    # Raw scanlines: each line starts with filter byte 0 (None)
    raw_lines = bytearray()
    for row in rgba_rows:
        raw_lines.append(0)  # filter type 0
        for r, g, b, a in row:
            raw_lines.extend((r, g, b, a))

    compressed = zlib.compress(bytes(raw_lines), 9)
    idat_crc = zlib.crc32(b"IDAT" + compressed)
    idat_chunk = struct.pack(">I", len(compressed)) + b"IDAT" + compressed + struct.pack(">I", idat_crc)

    # IEND
    iend_crc = zlib.crc32(b"IEND")
    iend_chunk = struct.pack(">I", 0) + b"IEND" + struct.pack(">I", iend_crc)

    return signature + ihdr_chunk + idat_chunk + iend_chunk


def generate_bank_card_16x16() -> bytes:
    """Generate 16x16 pixel icon for economy:bank_card."""
    width, height = 16, 16
    pixels = [[(0, 0, 0, 0) for _ in range(width)] for _ in range(height)]

    # Card rectangle: x in [1, 14], y in [3, 12]
    # Border: dark gold (160, 120, 20, 255)
    # Background: metallic gold (220, 180, 50, 255)
    # Chip: bright gold / brass (255, 240, 140, 255) at (3, 6) - (5, 8)
    # Magnetic band / strip: dark slate (40, 40, 50, 255) across row 4
    # Embossed number dots: white/light gold at row 10
    for y in range(height):
        for x in range(width):
            if 3 <= y <= 12 and 1 <= x <= 14:
                # Border
                if y == 3 or y == 12 or x == 1 or x == 14:
                    pixels[y][x] = (140, 100, 20, 255)
                elif y == 4 and 2 <= x <= 13:
                    # Magnetic stripe
                    pixels[y][x] = (50, 45, 40, 255)
                elif 6 <= y <= 8 and 3 <= x <= 5:
                    # Gold security chip
                    pixels[y][x] = (255, 235, 120, 255)
                elif y == 10 and x in (4, 5, 7, 8, 10, 11):
                    # Card digits
                    pixels[y][x] = (255, 255, 240, 255)
                else:
                    # Card body gold gradient
                    base_g = 170 + (y - 3) * 5
                    pixels[y][x] = (225, base_g, 45, 255)

    return create_png(width, height, pixels)


def generate_hunting_cache_16x16() -> bytes:
    """Spruce prize chest with green straps and a brass arrow latch."""
    sprite = (
        "................", "................", "....########....", "..##hhggwwgg##..",
        ".#hhwwggwwggww#.", ".#wwwwggwwggww#.", ".##############.", ".#hwwggoowggdd#.",
        ".#hwwgooogggdd#.", ".#hwwggowwggdd#.", ".#wwwggwwwggdd#.", ".#dddggdddggdd#.",
        ".##############.", "..##........##..", "................", "................",
    )
    palette = {".": (0, 0, 0, 0), "#": (42, 34, 30, 255), "w": (156, 100, 55, 255),
               "h": (213, 155, 87, 255), "d": (102, 62, 43, 255),
               "g": (65, 110, 65, 255), "o": (255, 211, 104, 255)}
    return create_png(16, 16, [[palette[pixel] for pixel in row] for row in sprite])


def generate_pack_icon_64x64(is_rp: bool = False) -> bytes:
    """Generate 64x64 pack icon with central bank vault motif."""
    width, height = 64, 64
    pixels = [[(0, 0, 0, 0) for _ in range(width)] for _ in range(height)]

    bg_main = (30, 40, 55, 255) if not is_rp else (40, 35, 55, 255)
    border_col = (212, 175, 55, 255)  # gold border

    for y in range(height):
        for x in range(width):
            # Outer frame
            if x in (0, 1, 62, 63) or y in (0, 1, 62, 63):
                pixels[y][x] = border_col
            elif x in (2, 61) or y in (2, 61):
                pixels[y][x] = (160, 120, 30, 255)
            else:
                # Background
                pixels[y][x] = bg_main

    # Draw bank columns and roof
    # Pediment / Triangle Roof (y: 10 to 22, centered at x=32)
    for y in range(10, 22):
        span = (y - 10) * 2 + 2
        for x in range(32 - span, 32 + span):
            if 4 <= x <= 59:
                pixels[y][x] = (230, 200, 90, 255)

    # Architrave beam (y: 22 to 25)
    for y in range(22, 26):
        for x in range(8, 56):
            pixels[y][x] = (212, 175, 55, 255)

    # 4 Columns (x ranges: [12..15], [22..25], [38..41], [48..51], y: 26 to 48)
    columns = [(12, 16), (22, 26), (38, 42), (48, 52)]
    for col_start, col_end in columns:
        for y in range(26, 49):
            for x in range(col_start, col_end):
                pixels[y][x] = (240, 220, 130, 255)

    # Base steps (y: 49 to 54)
    for y in range(49, 52):
        for x in range(6, 58):
            pixels[y][x] = (180, 145, 40, 255)
    for y in range(52, 55):
        for x in range(4, 60):
            pixels[y][x] = (150, 115, 30, 255)

    # Central emblem: Diamond / Coin in center (y: 33 to 42, x: 28 to 35)
    coin_color = (0, 230, 255, 255) if not is_rp else (255, 215, 0, 255)
    for y in range(33, 43):
        for x in range(28, 36):
            dx = abs(x - 31.5)
            dy = abs(y - 37.5)
            if dx + dy <= 4.5:
                pixels[y][x] = coin_color

    return create_png(width, height, pixels)


def main():
    root = Path(__file__).resolve().parent.parent.parent
    bp_dir = root / "economy_bp"
    rp_dir = root / "economy_rp"

    # Items directory in RP
    items_dir = rp_dir / "textures" / "items"
    items_dir.mkdir(parents=True, exist_ok=True)

    # Write bank_card.png
    card_png = generate_bank_card_16x16()
    (items_dir / "bank_card.png").write_bytes(card_png)
    print(f"Generated {items_dir / 'bank_card.png'} ({len(card_png)} bytes)")

    (items_dir / "hunting_cache.png").write_bytes(generate_hunting_cache_16x16())

    # Write pack icons
    bp_icon = generate_pack_icon_64x64(is_rp=False)
    (bp_dir / "pack_icon.png").write_bytes(bp_icon)
    print(f"Generated {bp_dir / 'pack_icon.png'} ({len(bp_icon)} bytes)")

    rp_icon = generate_pack_icon_64x64(is_rp=True)
    (rp_dir / "pack_icon.png").write_bytes(rp_icon)
    print(f"Generated {rp_dir / 'pack_icon.png'} ({len(rp_icon)} bytes)")


if __name__ == "__main__":
    main()
