#!/usr/bin/env python3
"""Generates the World Map Monument .mcstructure file for Minecraft Bedrock Edition."""

import sys
from pathlib import Path

# Add packaging nbt_codec to path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server-addons" / "economy" / "tools" / "packaging"))
import nbt_codec

SIZE_X = 12
SIZE_Y = 13
SIZE_Z = 5
TOTAL_INDICES = SIZE_X * SIZE_Y * SIZE_Z

def local_to_index(x: int, y: int, z: int) -> int:
    return x * (SIZE_Y * SIZE_Z) + y * SIZE_Z + z

def generate_monument():
    # Define Palette
    block_palette = [
        {"name": (8, "minecraft:air"), "states": (10, {}), "version": (3, 18168865)},                                                    # 0
        {"name": (8, "minecraft:quartz_block"), "states": (10, {"pillar_axis": (8, "y")}), "version": (3, 18168865)},                    # 1
        {"name": (8, "minecraft:chiseled_quartz_block"), "states": (10, {"pillar_axis": (8, "y")}), "version": (3, 18168865)},           # 2
        {"name": (8, "minecraft:quartz_pillar"), "states": (10, {"pillar_axis": (8, "y")}), "version": (3, 18168865)},                   # 3
        {"name": (8, "minecraft:polished_deepslate"), "states": (10, {}), "version": (3, 18168865)},                                     # 4
        {"name": (8, "minecraft:frame"), "states": (10, {"facing_direction": (3, 3), "item_frame_map_bit": (1, 1), "item_frame_photo_bit": (1, 0)}), "version": (3, 18168865)}, # 5
        {"name": (8, "minecraft:sea_lantern"), "states": (10, {}), "version": (3, 18168865)},                                            # 6
        {"name": (8, "minecraft:gold_block"), "states": (10, {}), "version": (3, 18168865)},                                             # 7
        {"name": (8, "minecraft:quartz_stairs"), "states": (10, {"minecraft:corner": (8, "none"), "upside_down_bit": (1, 0), "weirdo_direction": (3, 3)}), "version": (3, 18168865)}, # 8 (South normal)
        {"name": (8, "minecraft:quartz_stairs"), "states": (10, {"minecraft:corner": (8, "none"), "upside_down_bit": (1, 1), "weirdo_direction": (3, 3)}), "version": (3, 18168865)}, # 9 (South inverted)
        {"name": (8, "minecraft:cartography_table"), "states": (10, {}), "version": (3, 18168865)},                                      # 10
    ]

    indices = [0] * TOTAL_INDICES
    bpd = {}

    def set_block(x, y, z, pal_idx):
        if 0 <= x < SIZE_X and 0 <= y < SIZE_Y and 0 <= z < SIZE_Z:
            idx = local_to_index(x, y, z)
            indices[idx] = pal_idx

    # 1. Foundation (y=0)
    for x in range(SIZE_X):
        for z in range(SIZE_Z - 1):
            set_block(x, 0, z, 1)  # Quartz foundation
        set_block(x, 0, SIZE_Z - 1, 8)  # Quartz stairs step down to plaza

    # 2. Terrace Deck (y=1)
    for x in range(SIZE_X):
        for z in range(SIZE_Z - 2):
            set_block(x, 1, z, 1)  # Terrace floor
        set_block(x, 1, SIZE_Z - 2, 8)  # Terrace stairs down to foundation step

    # 3. Flanking Pillars (Left x=0,1 and Right x=10,11)
    for px in [0, 1, 10, 11]:
        for pz in [1, 2]:
            set_block(px, 2, pz, 2)  # Chiseled Quartz Base
            for py in range(3, 8):
                set_block(px, py, pz, 3)  # Quartz Pillar shaft
            set_block(px, 8, pz, 7)  # Gold Block Accent Ring
            set_block(px, 9, pz, 3)  # Quartz Pillar
            set_block(px, 10, pz, 2) # Chiseled Quartz Capital

    # 4. Map Backing Wall & Item Frames (x=2..9, y=2..9)
    for x in range(2, 10):
        for y in range(2, 10):
            # Backing Wall (z=1)
            set_block(x, y, 1, 4)  # Polished Deepslate
            # Item Frame Face (z=2)
            set_block(x, y, 2, 5)  # minecraft:frame facing South
            
            # Block entity data for ItemFrame
            idx = local_to_index(x, y, 2)
            bpd[str(idx)] = (
                10,
                {
                    "block_entity_data": (
                        10,
                        {
                            "id": (8, "ItemFrame"),
                            "x": (3, x),
                            "y": (3, y),
                            "z": (3, 2),
                            "ItemDropChance": (5, 1.0),
                            "ItemRotation": (5, 0.0),
                            "BlockEntityVersion": (3, 0),
                        },
                    )
                },
            )

    # 5. Upper Concealed Lighting & Frieze (y=10)
    for x in range(2, 10):
        set_block(x, 10, 1, 6)  # Sea Lantern (hidden downlight)
        set_block(x, 10, 2, 9)  # Inverted Quartz Stairs (concealing fascia)

    # 6. Upper Cornice & Pediment (y=11, 12)
    for x in range(SIZE_X):
        set_block(x, 11, 1, 1)  # Quartz block architrave
        set_block(x, 11, 2, 9)  # Inverted quartz stairs cornice

    # Classical Pediment Peak (y=12)
    for x in [3, 4, 7, 8]:
        set_block(x, 12, 1, 8)  # Quartz stairs slope
    set_block(5, 12, 1, 7)      # Gold block apex crest
    set_block(6, 12, 1, 7)      # Gold block apex crest

    # 7. Terrace Furnishings (y=2, z=3)
    set_block(5, 2, 3, 10)  # Cartography table for surveyors!
    set_block(6, 2, 3, 1)   # Polished quartz viewing pedestal

    # Construct Bedrock Structure NBT
    root = {
        "format_version": (3, 2),
        "size": (9, (3, [SIZE_X, SIZE_Y, SIZE_Z])),
        "structure_world_origin": (9, (3, [0, 0, 0])),
        "structure": (
            10,
            {
                "block_indices": (9, (11, [indices, [-1] * TOTAL_INDICES])),
                "entities": (9, (10, [])),
                "palette": (
                    10,
                    {
                        "default": (
                            10,
                            {
                                "block_palette": (9, (10, block_palette)),
                                "block_position_data": (10, bpd),
                            },
                        )
                    },
                ),
            },
        ),
    }

    out_bytes = nbt_codec.NBTWriter().to_bytes("", root)
    out_path = Path("structures/world_map_monument.mcstructure")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(out_bytes)

    print(f"Generated {out_path} ({len(out_bytes)} bytes)")
    print(f"Dimensions: {SIZE_X}w x {SIZE_Y}h x {SIZE_Z}d")
    print(f"Total ItemFrames embedded: {len(bpd)}")

if __name__ == "__main__":
    generate_monument()

