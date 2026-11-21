#!/usr/bin/env python3
"""Converts Java .litematic schematics to Minecraft Bedrock .mcstructure format."""

import gzip
import math
import os
import struct
import sys
from pathlib import Path

# Add packaging nbt_codec to path
REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "server-addons" / "economy" / "tools" / "packaging"))
import nbt_codec


class NBTReaderBE:
    """Big-Endian NBT parser for Java edition schematics."""

    def __init__(self, data: bytes):
        self.data = data
        self.pos = 0

    def read_byte(self) -> int:
        val = struct.unpack(">b", self.data[self.pos : self.pos + 1])[0]
        self.pos += 1
        return val

    def read_ubyte(self) -> int:
        val = struct.unpack(">B", self.data[self.pos : self.pos + 1])[0]
        self.pos += 1
        return val

    def read_short(self) -> int:
        val = struct.unpack(">h", self.data[self.pos : self.pos + 2])[0]
        self.pos += 2
        return val

    def read_int(self) -> int:
        val = struct.unpack(">i", self.data[self.pos : self.pos + 4])[0]
        self.pos += 4
        return val

    def read_long(self) -> int:
        val = struct.unpack(">q", self.data[self.pos : self.pos + 8])[0]
        self.pos += 8
        return val

    def read_float(self) -> float:
        val = struct.unpack(">f", self.data[self.pos : self.pos + 4])[0]
        self.pos += 4
        return val

    def read_double(self) -> float:
        val = struct.unpack(">d", self.data[self.pos : self.pos + 8])[0]
        self.pos += 8
        return val

    def read_string(self) -> str:
        length = struct.unpack(">H", self.data[self.pos : self.pos + 2])[0]
        self.pos += 2
        s = self.data[self.pos : self.pos + length].decode("utf-8", errors="replace")
        self.pos += length
        return s

    def read_tag(self, tag_type: int):
        if tag_type == 0:
            return None
        elif tag_type == 1:
            return self.read_byte()
        elif tag_type == 2:
            return self.read_short()
        elif tag_type == 3:
            return self.read_int()
        elif tag_type == 4:
            return self.read_long()
        elif tag_type == 5:
            return self.read_float()
        elif tag_type == 6:
            return self.read_double()
        elif tag_type == 7:
            length = self.read_int()
            d = self.data[self.pos : self.pos + length]
            self.pos += length
            return d
        elif tag_type == 8:
            return self.read_string()
        elif tag_type == 9:
            sub_type = self.read_ubyte()
            length = self.read_int()
            return [self.read_tag(sub_type) for _ in range(length)]
        elif tag_type == 10:
            res = {}
            while True:
                tt = self.read_ubyte()
                if tt == 0:
                    break
                k = self.read_string()
                res[k] = self.read_tag(tt)
            return res
        elif tag_type == 11:
            length = self.read_int()
            v = struct.unpack(f">{length}i", self.data[self.pos : self.pos + length * 4])
            self.pos += length * 4
            return list(v)
        elif tag_type == 12:
            length = self.read_int()
            v = struct.unpack(f">{length}q", self.data[self.pos : self.pos + length * 8])
            self.pos += length * 8
            return list(v)
        else:
            raise ValueError(f"Unknown NBT tag type: {tag_type} at offset {self.pos}")


def convert_java_block_state_to_bedrock(name: str, props: dict) -> tuple[str, dict]:
    """Maps a Java block identifier and state dictionary to Bedrock name and states."""
    # 1. Block name mappings
    if name == "minecraft:cobweb":
        name = "minecraft:web"
    elif name == "minecraft:flowering_azalea_leaves":
        name = "minecraft:azalea_leaves_flowered"

    states = {}
    TAG_BYTE = 1
    TAG_INT = 3
    TAG_STRING = 8

    # 2. Block-specific state conversions
    if "stairs" in name:
        # weirdo_direction: 0=east, 1=west, 2=south, 3=north
        facing_map = {"east": 0, "west": 1, "south": 2, "north": 3}
        weirdo = facing_map.get(props.get("facing", "north"), 3)
        upside_down = 1 if props.get("half") == "top" else 0
        shape = props.get("shape", "straight")
        corner = "none" if shape == "straight" else shape
        states["weirdo_direction"] = (TAG_INT, weirdo)
        states["upside_down_bit"] = (TAG_BYTE, upside_down)
        states["minecraft:corner"] = (TAG_STRING, corner)

    elif "slab" in name:
        v_half = "top" if props.get("type") == "top" else "bottom"
        states["minecraft:vertical_half"] = (TAG_STRING, v_half)

    elif "wall" in name:
        wall_map = {"none": "none", "low": "short", "tall": "tall"}
        states["wall_connection_type_east"] = (TAG_STRING, wall_map.get(props.get("east", "none"), "none"))
        states["wall_connection_type_north"] = (TAG_STRING, wall_map.get(props.get("north", "none"), "none"))
        states["wall_connection_type_south"] = (TAG_STRING, wall_map.get(props.get("south", "none"), "none"))
        states["wall_connection_type_west"] = (TAG_STRING, wall_map.get(props.get("west", "none"), "none"))
        states["wall_post_bit"] = (TAG_BYTE, 1 if props.get("up") == "true" else 0)

    elif "trapdoor" in name:
        # direction: 0=south, 1=west, 2=north, 3=east
        dir_map = {"south": 0, "west": 1, "north": 2, "east": 3}
        states["direction"] = (TAG_INT, dir_map.get(props.get("facing", "south"), 0))
        states["open_bit"] = (TAG_BYTE, 1 if props.get("open") == "true" else 0)
        states["upside_down_bit"] = (TAG_BYTE, 1 if props.get("half") == "top" else 0)

    elif "shelf" in name:
        states["minecraft:cardinal_direction"] = (TAG_STRING, props.get("facing", "north"))
        states["powered_bit"] = (TAG_BYTE, 1 if props.get("powered") == "true" else 0)
        states["powered_shelf_type"] = (TAG_INT, 0)

    elif name == "minecraft:pointed_dripstone":
        thickness = props.get("thickness", "tip")
        states["dripstone_thickness"] = (TAG_STRING, thickness)
        states["hanging"] = (TAG_BYTE, 1 if props.get("vertical_direction") == "down" else 0)

    elif "candle" in name:
        candle_count = int(props.get("candles", 1)) - 1
        states["candles"] = (TAG_INT, max(0, min(3, candle_count)))
        states["lit"] = (TAG_BYTE, 1 if props.get("lit") == "true" else 0)

    elif "amethyst" in name:
        states["minecraft:block_face"] = (TAG_STRING, props.get("facing", "up"))

    elif name == "minecraft:dried_ghast":
        states["minecraft:cardinal_direction"] = (TAG_STRING, props.get("facing", "north"))
        states["rehydration_level"] = (TAG_INT, int(props.get("hydration", 0)))

    elif "lantern" in name:
        states["hanging"] = (TAG_BYTE, 1 if props.get("hanging") == "true" else 0)

    elif "chain" in name or "froglight" in name:
        axis = props.get("axis", "y")
        states["pillar_axis"] = (TAG_STRING, axis)

    elif "fence" in name:
        states["minecraft:connection_east"] = (TAG_BYTE, 1 if props.get("east") == "true" else 0)
        states["minecraft:connection_north"] = (TAG_BYTE, 1 if props.get("north") == "true" else 0)
        states["minecraft:connection_south"] = (TAG_BYTE, 1 if props.get("south") == "true" else 0)
        states["minecraft:connection_west"] = (TAG_BYTE, 1 if props.get("west") == "true" else 0)

    elif name == "minecraft:pale_oak_hanging_sign":
        states["attached_bit"] = (TAG_BYTE, 1 if props.get("attached") == "true" else 0)
        states["facing_direction"] = (TAG_INT, 0)
        states["ground_sign_direction"] = (TAG_INT, 0)
        states["hanging"] = (TAG_BYTE, 1)

    elif name == "minecraft:pale_oak_sapling":
        states["age_bit"] = (TAG_BYTE, 0)

    return name, states


def convert_litematic(litematic_path: Path, output_mcstructure_path: Path):
    print(f"Reading Litematic from: {litematic_path}")
    with gzip.open(litematic_path, "rb") as f:
        raw_nbt = f.read()

    reader = NBTReaderBE(raw_nbt)
    root_tag = reader.read_ubyte()
    reader.read_string()
    root = reader.read_tag(root_tag)

    metadata = root.get("Metadata", {})
    regions = root.get("Regions", {})
    print(f"Author: {metadata.get('Author')}, Total Blocks: {metadata.get('TotalBlocks')}")

    # Use first region
    region_name = next(iter(regions.keys()))
    region = regions[region_name]

    sx = abs(region["Size"]["x"])
    sy = abs(region["Size"]["y"])
    sz = abs(region["Size"]["z"])
    total_volume = sx * sy * sz
    print(f"Region '{region_name}': Size={sx}x{sy}x{sz} (Total Volume: {total_volume})")

    java_palette = region["BlockStatePalette"]
    block_states = region["BlockStates"]
    bits = max(2, math.ceil(math.log2(len(java_palette))))
    u_longs = [x & 0xFFFFFFFFFFFFFFFF for x in block_states]

    def get_litematic_block(index: int) -> int:
        start_bit = index * bits
        start_long = start_bit // 64
        bit_offset = start_bit % 64
        end_long = (start_bit + bits - 1) // 64
        if start_long == end_long:
            return (u_longs[start_long] >> bit_offset) & ((1 << bits) - 1)
        else:
            p1 = u_longs[start_long] >> bit_offset
            p2 = u_longs[end_long] << (64 - bit_offset)
            return (p1 | p2) & ((1 << bits) - 1)

    # Convert Java Palette to Bedrock Palette
    # Each entry in Bedrock: {'name': (8, str), 'states': (10, dict), 'version': (3, 18168865)}
    bedrock_palette = []
    for p in java_palette:
        jname = p["Name"]
        jprops = p.get("Properties", {})
        bname, bstates = convert_java_block_state_to_bedrock(jname, jprops)
        bedrock_palette.append({
            "name": (8, bname),
            "states": (10, bstates),
            "version": (3, 18168865),
        })

    # Bedrock structure ordering:
    # idx = x * (sy * sz) + y * sz + z
    # Layer 0: block indices
    # Layer 1: -1
    bedrock_indices = [0] * total_volume
    lit_idx = 0
    non_air_count = 0

    for y in range(sy):
        for z in range(sz):
            for x in range(sx):
                pal_idx = get_litematic_block(lit_idx)
                if pal_idx != 0:
                    non_air_count += 1
                b_idx = x * (sy * sz) + y * sz + z
                bedrock_indices[b_idx] = pal_idx
                lit_idx += 1

    print(f"Decoded {non_air_count} non-air blocks into Bedrock indices.")

    # Construct Bedrock .mcstructure NBT root
    # TAG_COMPOUND = 10, TAG_LIST = 9, TAG_INT = 3, TAG_INT_ARRAY = 11
    structure_root = {
        "format_version": (3, 2),
        "size": (9, (3, [sx, sy, sz])),
        "structure_world_origin": (9, (3, [0, 0, 0])),
        "structure": (10, {
            "block_indices": (9, (11, [
                bedrock_indices,
                [-1] * total_volume,
            ])),
            "entities": (9, (10, [])),
            "palette": (10, {
                "default": (10, {
                    "block_palette": (9, (10, bedrock_palette)),
                    "block_position_data": (10, {}),
                })
            }),
        }),
    }

    writer = nbt_codec.NBTWriter()
    nbt_bytes = writer.to_bytes("", structure_root)

    output_mcstructure_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_mcstructure_path, "wb") as f:
        f.write(nbt_bytes)

    print(f"Successfully generated Bedrock .mcstructure: {output_mcstructure_path} ({len(nbt_bytes):,} bytes)")
    return nbt_bytes


if __name__ == "__main__":
    src = Path("/Users/lucasraicu/.gemini/antigravity/brain/7c47bce4-2c0d-43b1-8d19-954a76a23a6d/.user_uploaded/media_1792935187066_455b21cf.litematic")
    dst = REPO_ROOT / "structures" / "nether_portal_hub.mcstructure"
    convert_litematic(src, dst)
