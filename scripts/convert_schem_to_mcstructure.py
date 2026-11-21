#!/usr/bin/env python3
"""Converts Sponge / WorldEdit .schem files (v1, v2, v3) to Minecraft Bedrock .mcstructure format."""

import gzip
import re
import struct
import sys
from pathlib import Path

# Add packaging nbt_codec to path
REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "server-addons" / "economy" / "tools" / "packaging"))
import nbt_codec


class NBTReaderBE:
    """Big-Endian NBT parser for Sponge/WorldEdit schematics."""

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
            raise ValueError(f"Unknown NBT tag type: {tag_type} at {self.pos}")


def decode_varints(raw_bytes: bytes) -> list[int]:
    """Decodes Sponge VarInt byte sequence."""
    vals = []
    i = 0
    l = len(raw_bytes)
    while i < l:
        val = 0
        shift = 0
        while True:
            b = raw_bytes[i]
            i += 1
            val |= (b & 0x7F) << shift
            shift += 7
            if not (b & 0x80):
                break
        vals.append(val)
    return vals


def parse_block_state_str(state_str: str) -> tuple[str, dict]:
    """Parses Java block state string like 'minecraft:spruce_stairs[facing=east,half=bottom]'."""
    m = re.match(r"^([^\[]+)(?:\[(.*)\])?$", state_str)
    if not m:
        return state_str, {}
    bname = m.group(1)
    props_str = m.group(2)
    props = {}
    if props_str:
        for pair in props_str.split(","):
            if "=" in pair:
                k, v = pair.split("=", 1)
                props[k.strip()] = v.strip()
    return bname, props


def convert_java_to_bedrock(state_str: str) -> tuple[str, dict]:
    """Converts a Java blockstate string to Bedrock block name and typed NBT states."""
    bname, props = parse_block_state_str(state_str)

    # Name conversions
    if bname.startswith("create:") and "deepslate" in bname and "stairs" in bname:
        bname = "minecraft:deepslate_brick_stairs"
    elif bname == "minecraft:cobblestone_stairs":
        bname = "minecraft:stone_stairs"
    elif bname == "minecraft:stone_stairs":
        bname = "minecraft:normal_stone_stairs"
    elif bname == "minecraft:stone_slab":
        bname = "minecraft:smooth_stone_slab"
    elif bname == "minecraft:flowering_azalea_leaves":
        bname = "minecraft:azalea_leaves_flowered"
    elif bname == "minecraft:cobweb":
        bname = "minecraft:web"
    elif bname in ("minecraft:potted_azalea_bush", "minecraft:potted_flowering_azalea_bush"):
        bname = "minecraft:flower_pot"
    elif "wall_banner" in bname:
        bname = "minecraft:wall_banner"

    states = {}
    TAG_BYTE = 1
    TAG_INT = 3
    TAG_STRING = 8

    if "stairs" in bname:
        facing_map = {"east": 0, "west": 1, "south": 2, "north": 3}
        weirdo = facing_map.get(props.get("facing", "north"), 3)
        upside_down = 1 if props.get("half") == "top" else 0
        shape = props.get("shape", "straight")
        corner = "none" if shape == "straight" else shape
        states["weirdo_direction"] = (TAG_INT, weirdo)
        states["upside_down_bit"] = (TAG_BYTE, upside_down)
        states["minecraft:corner"] = (TAG_STRING, corner)

    elif "slab" in bname:
        if props.get("type") == "double":
            bname = bname.replace("_slab", "_double_slab")
        else:
            v_half = "top" if props.get("type") == "top" else "bottom"
            states["minecraft:vertical_half"] = (TAG_STRING, v_half)

    elif "wall_banner" in bname:
        facing_map = {"north": 2, "south": 3, "west": 4, "east": 5}
        states["facing_direction"] = (TAG_INT, facing_map.get(props.get("facing", "north"), 2))

    elif bname == "minecraft:lever":
        face = props.get("face", "wall")
        facing = props.get("facing", "north")
        if face == "ceiling":
            ldir = "up_north_south" if facing in ("north", "south") else "up_east_west"
        elif face == "floor":
            ldir = "down_north_south" if facing in ("north", "south") else "down_east_west"
        else:
            ldir = facing
        states["lever_direction"] = (TAG_STRING, ldir)
        states["open_bit"] = (TAG_BYTE, 1 if props.get("powered") == "true" else 0)

    elif "tripwire" in bname and "hook" not in bname:
        states["attached_bit"] = (TAG_BYTE, 1 if props.get("attached") == "true" else 0)
        states["disarmed_bit"] = (TAG_BYTE, 1 if props.get("disarmed") == "true" else 0)
        states["powered_bit"] = (TAG_BYTE, 1 if props.get("powered") == "true" else 0)
        states["suspended_bit"] = (TAG_BYTE, 0)

    elif "wall" in bname:
        wall_map = {"none": "none", "low": "short", "tall": "tall"}
        states["wall_connection_type_east"] = (TAG_STRING, wall_map.get(props.get("east", "none"), "none"))
        states["wall_connection_type_north"] = (TAG_STRING, wall_map.get(props.get("north", "none"), "none"))
        states["wall_connection_type_south"] = (TAG_STRING, wall_map.get(props.get("south", "none"), "none"))
        states["wall_connection_type_west"] = (TAG_STRING, wall_map.get(props.get("west", "none"), "none"))
        states["wall_post_bit"] = (TAG_BYTE, 1 if props.get("up") == "true" else 0)

    elif "trapdoor" in bname:
        dir_map = {"south": 0, "west": 1, "north": 2, "east": 3}
        states["direction"] = (TAG_INT, dir_map.get(props.get("facing", "south"), 0))
        states["open_bit"] = (TAG_BYTE, 1 if props.get("open") == "true" else 0)
        states["upside_down_bit"] = (TAG_BYTE, 1 if props.get("half") == "top" else 0)

    elif "fence_gate" in bname:
        # facing: north, south, east, west
        states["minecraft:cardinal_direction"] = (TAG_STRING, props.get("facing", "south"))
        states["open_bit"] = (TAG_BYTE, 1 if props.get("open") == "true" else 0)
        states["in_wall_bit"] = (TAG_BYTE, 1 if props.get("in_wall") == "true" else 0)

    elif "button" in bname:
        # face: wall, floor, ceiling
        # facing: north, south, east, west
        facing_map = {"down": 0, "up": 1, "north": 2, "south": 3, "west": 4, "east": 5}
        face = props.get("face", "wall")
        if face == "floor":
            f_dir = 1
        elif face == "ceiling":
            f_dir = 0
        else:
            f_dir = facing_map.get(props.get("facing", "north"), 2)
        states["facing_direction"] = (TAG_INT, f_dir)
        states["button_pressed_bit"] = (TAG_BYTE, 1 if props.get("powered") == "true" else 0)

    elif "lantern" in bname:
        states["hanging"] = (TAG_BYTE, 1 if props.get("hanging") == "true" else 0)

    elif "fence" in bname:
        states["minecraft:connection_east"] = (TAG_BYTE, 1 if props.get("east") == "true" else 0)
        states["minecraft:connection_north"] = (TAG_BYTE, 1 if props.get("north") == "true" else 0)
        states["minecraft:connection_south"] = (TAG_BYTE, 1 if props.get("south") == "true" else 0)
        states["minecraft:connection_west"] = (TAG_BYTE, 1 if props.get("west") == "true" else 0)

    elif bname == "minecraft:water":
        states["liquid_depth"] = (TAG_INT, 0)

    return bname, states


def convert_schem_file(schem_path: Path, output_mcstructure: Path):
    print(f"Reading Sponge Schematic: {schem_path.name}")
    with gzip.open(schem_path, "rb") as f:
        raw_nbt = f.read()

    reader = NBTReaderBE(raw_nbt)
    root_tag = reader.read_ubyte()
    reader.read_string()
    root = reader.read_tag(root_tag)

    # Sponge V1/V2 puts keys in root; Sponge V3 puts keys in root['Schematic']
    schem = root.get("Schematic", root)

    width = schem["Width"]    # Size X
    height = schem["Height"]  # Size Y
    length = schem["Length"]  # Size Z
    total_volume = width * height * length
    print(f"Dimensions: {width}w x {height}h x {length}d (Volume: {total_volume})")

    # Extract Palette and Data
    if "Blocks" in schem and "Palette" in schem["Blocks"]:
        # Sponge V3
        raw_pal = schem["Blocks"]["Palette"]
        raw_data = schem["Blocks"]["Data"]
    elif "Palette" in schem:
        # Sponge V1/V2
        raw_pal = schem["Palette"]
        raw_data = schem["BlockData"]
    else:
        raise ValueError(f"Could not find Palette in {schem_path.name}")

    # Palette maps state_str -> palette_index
    # Invert so palette_index -> state_str
    inv_pal = {v: k for k, v in raw_pal.items()}
    palette_len = max(inv_pal.keys()) + 1

    # Convert to Bedrock Palette
    bedrock_palette = []
    for i in range(palette_len):
        state_str = inv_pal.get(i, "minecraft:air")
        bname, bstates = convert_java_to_bedrock(state_str)
        bedrock_palette.append({
            "name": (8, bname),
            "states": (10, bstates),
            "version": (3, 18168865),
        })

    # Decode VarInt block indices
    varints = decode_varints(raw_data)
    assert len(varints) == total_volume, f"VarInt count {len(varints)} != total volume {total_volume}"

    # Re-index from Sponge (Y -> Z -> X) to Bedrock (X -> Y -> Z)
    bedrock_layer0 = [0] * total_volume
    bedrock_layer1 = [-1] * total_volume
    bpd = {}
    non_air_count = 0

    sponge_idx = 0
    for y in range(height):
        for z in range(length):
            for x in range(width):
                pal_idx = varints[sponge_idx]
                state_str = inv_pal.get(pal_idx, "minecraft:air")
                if "minecraft:air" not in state_str:
                    non_air_count += 1

                b_idx = x * (height * length) + y * length + z
                bedrock_layer0[b_idx] = pal_idx

                # Potted plants in Bedrock store their plant in FlowerPot tile entity
                if "potted" in state_str:
                    plant_name = "minecraft:flowering_azalea" if "flowering" in state_str else "minecraft:azalea"
                    bpd[str(b_idx)] = (10, {
                        "block_entity_data": (10, {
                            "id": (8, "FlowerPot"),
                            "x": (3, x),
                            "y": (3, y),
                            "z": (3, z),
                            "PlantBlock": (10, {
                                "name": (8, plant_name),
                                "states": (10, {}),
                            }),
                        })
                    })

                # Waterlogging check
                if "waterlogged=true" in state_str:
                    # In Bedrock, waterlogged blocks store water in layer 1
                    # Find or add water to palette
                    water_idx = None
                    for pi, p_entry in enumerate(bedrock_palette):
                        if p_entry["name"][1] == "minecraft:water":
                            water_idx = pi
                            break
                    if water_idx is None:
                        water_idx = len(bedrock_palette)
                        bedrock_palette.append({
                            "name": (8, "minecraft:water"),
                            "states": (10, {"liquid_depth": (3, 0)}),
                            "version": (3, 18168865),
                        })
                    bedrock_layer1[b_idx] = water_idx

                sponge_idx += 1

    print(f"Decoded {non_air_count} non-air blocks into Bedrock indices (with {len(bpd)} tile entities).")

    # Construct Bedrock .mcstructure NBT
    structure_root = {
        "format_version": (3, 2),
        "size": (9, (3, [width, height, length])),
        "structure_world_origin": (9, (3, [0, 0, 0])),
        "structure": (10, {
            "block_indices": (9, (11, [
                bedrock_layer0,
                bedrock_layer1,
            ])),
            "entities": (9, (10, [])),
            "palette": (10, {
                "default": (10, {
                    "block_palette": (9, (10, bedrock_palette)),
                    "block_position_data": (10, bpd),
                })
            }),
        }),
    }

    writer = nbt_codec.NBTWriter()
    nbt_bytes = writer.to_bytes("", structure_root)

    output_mcstructure.parent.mkdir(parents=True, exist_ok=True)
    with open(output_mcstructure, "wb") as f:
        f.write(nbt_bytes)

    print(f"Saved: {output_mcstructure} ({len(nbt_bytes):,} bytes)")
    return nbt_bytes


if __name__ == "__main__":
    if len(sys.argv) >= 3:
        src = Path(sys.argv[1])
        dst = Path(sys.argv[2])
        convert_schem_file(src, dst)
    else:
        lamp_src = Path("/Users/lucasraicu/.gemini/antigravity/brain/7c47bce4-2c0d-43b1-8d19-954a76a23a6d/.user_uploaded/media_1792955249877_6e6f8acc.schem")
        lamp_dst = REPO_ROOT / "structures" / "lamp_post_medieval.mcstructure"
        if lamp_src.exists():
            convert_schem_file(lamp_src, lamp_dst)

        fountain_src = Path("/Users/lucasraicu/.gemini/antigravity/brain/7c47bce4-2c0d-43b1-8d19-954a76a23a6d/.user_uploaded/media_1792955263289_67eacbb1.schem")
        fountain_dst = REPO_ROOT / "structures" / "city_fountain.mcstructure"
        if fountain_src.exists():
            convert_schem_file(fountain_src, fountain_dst)

