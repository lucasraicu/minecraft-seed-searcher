#!/usr/bin/env python3
"""Generates the Bounty Board Monument .mcstructure file for Minecraft Bedrock Edition."""

import sys
from pathlib import Path

# Add packaging nbt_codec to path
REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "server-addons" / "economy" / "tools" / "packaging"))
import nbt_codec

SIZE_X = 11
SIZE_Y = 9
SIZE_Z = 5
TOTAL_INDICES = SIZE_X * SIZE_Y * SIZE_Z


def local_to_index(x: int, y: int, z: int) -> int:
    return x * (SIZE_Y * SIZE_Z) + y * SIZE_Z + z


def generate_monument():
    block_palette = [
        {"name": (8, "minecraft:air"), "states": (10, {}), "version": (3, 18168865)},
        {"name": (8, "minecraft:quartz_block"), "states": (10, {}), "version": (3, 18168865)},
        {"name": (8, "minecraft:chiseled_quartz_block"), "states": (10, {}), "version": (3, 18168865)},
        {"name": (8, "minecraft:quartz_pillar"), "states": (10, {"pillar_axis": (8, "y")}), "version": (3, 18168865)},
        {"name": (8, "minecraft:stripped_dark_oak_wood"), "states": (10, {"pillar_axis": (8, "y")}), "version": (3, 18168865)},
        {"name": (8, "minecraft:dark_oak_planks"), "states": (10, {}), "version": (3, 18168865)},
        {"name": (8, "minecraft:frame"), "states": (10, {"facing_direction": (3, 3), "item_frame_map_bit": (1, 0), "item_frame_photo_bit": (1, 0)}), "version": (3, 18168865)},
        {"name": (8, "minecraft:gold_block"), "states": (10, {}), "version": (3, 18168865)},
        {"name": (8, "minecraft:quartz_stairs"), "states": (10, {"minecraft:corner": (8, "none"), "upside_down_bit": (1, 0), "weirdo_direction": (3, 3)}), "version": (3, 18168865)},
        {"name": (8, "minecraft:quartz_stairs"), "states": (10, {"minecraft:corner": (8, "none"), "upside_down_bit": (1, 1), "weirdo_direction": (3, 3)}), "version": (3, 18168865)},
        {"name": (8, "minecraft:lantern"), "states": (10, {"hanging": (1, 1)}), "version": (3, 18168865)},
        {"name": (8, "minecraft:chain"), "states": (10, {"pillar_axis": (8, "y")}), "version": (3, 18168865)},
        {"name": (8, "minecraft:lectern"), "states": (10, {"facing_direction": (3, 3), "powered_bit": (1, 0)}), "version": (3, 18168865)},
        {"name": (8, "minecraft:polished_deepslate"), "states": (10, {}), "version": (3, 18168865)},
    ]

    indices = [0] * TOTAL_INDICES
    bpd = {}

    def set_block(x, y, z, pal_idx):
        if 0 <= x < SIZE_X and 0 <= y < SIZE_Y and 0 <= z < SIZE_Z:
            idx = local_to_index(x, y, z)
            indices[idx] = pal_idx

    # 1. Base terrace (Y=0, Y=1)
    for x in range(SIZE_X):
        for z in range(SIZE_Z - 1):
            set_block(x, 0, z, 1)
        set_block(x, 0, SIZE_Z - 1, 8)
    for x in range(1, SIZE_X - 1):
        for z in range(1, SIZE_Z - 2):
            set_block(x, 1, z, 1)
        set_block(x, 1, SIZE_Z - 2, 8)

    # 2. Flanking Pillars (x=1, x=SIZE_X-2)
    for px in [1, SIZE_X - 2]:
        for pz in [1, 2]:
            set_block(px, 2, pz, 2)
            for py in range(3, 7):
                set_block(px, py, pz, 3)
            set_block(px, 7, pz, 7)
            set_block(px, 8, pz, 2)

    # 3. Wooden Notice Board backing & item frames (x=2..8, y=2..6)
    for x in range(2, SIZE_X - 2):
        for y in range(2, 7):
            set_block(x, y, 1, 5)  # Dark oak planks
            if y in (3, 5) and x in (2, 4, 6, 8):
                set_block(x, y, 2, 6)  # Item frame
                idx = local_to_index(x, y, 2)
                bpd[str(idx)] = (10, {
                    "block_entity_data": (10, {
                        "id": (8, "ItemFrame"),
                        "x": (3, x),
                        "y": (3, y),
                        "z": (3, 2),
                        "ItemDropChance": (5, 1.0),
                        "ItemRotation": (5, 0.0),
                        "BlockEntityVersion": (3, 0),
                    })
                })

    # 4. Central Lectern Terminal (X=5, Y=2, Z=2)
    set_block(5, 2, 2, 12)

    # 5. Entablature & Roof (Y=7, Y=8)
    for x in range(SIZE_X):
        set_block(x, 7, 1, 1)
        set_block(x, 8, 1, 8)
    for x in [0, SIZE_X - 1]:
        set_block(x, 6, 2, 11)
        set_block(x, 5, 2, 10)

    root = {
        "format_version": (3, 2),
        "size": (9, (3, [SIZE_X, SIZE_Y, SIZE_Z])),
        "structure_world_origin": (9, (3, [0, 0, 0])),
        "structure": (10, {
            "block_indices": (9, (11, [indices, [-1] * TOTAL_INDICES])),
            "entities": (9, (10, [])),
            "palette": (10, {
                "default": (10, {
                    "block_palette": (9, (10, block_palette)),
                    "block_position_data": (10, bpd),
                })
            }),
        }),
    }

    writer = nbt_codec.NBTWriter()
    out_bytes = writer.to_bytes("", root)
    out_path = REPO_ROOT / "structures" / "bounty_board_monument.mcstructure"
    with open(out_path, "wb") as f:
        f.write(out_bytes)
    print(f"Generated {out_path} ({len(out_bytes)} bytes)")


if __name__ == "__main__":
    generate_monument()
