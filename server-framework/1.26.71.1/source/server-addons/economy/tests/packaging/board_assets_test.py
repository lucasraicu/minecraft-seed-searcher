"""Strict packaging and schema qualification tests for bank wallboard and lottery terminal assets.

Validates the 4 new custom block fixtures (3 thin wall-mounted boards + 1 lottery terminal),
resource pack geometry models, texture atlas aliases, sound mappings, localization entries,
and non-destructive preservation of existing assets.
Includes negative test cases verifying that invalid fixtures are properly rejected.
"""
from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest

BASE = Path(__file__).resolve().parents[2]
BP_BLOCKS = BASE / "economy_bp" / "blocks"
RP_MODELS = BASE / "economy_rp" / "models" / "blocks"
RP_ROOT = BASE / "economy_rp"

BOARD_IDS = [
    "economy:market_board",
    "economy:wealth_board",
    "economy:job_board",
]
ALL_FIXTURE_IDS = BOARD_IDS + ["economy:lottery_terminal"]

PREEXISTING_ATLAS_KEYS = {
    "economy_stall_side": "textures/blocks/barrel_side",
    "economy_stall_top": "textures/blocks/barrel_top",
    "economy_stall_bottom": "textures/blocks/barrel_bottom",
}

PREEXISTING_LANG_KEYS = {
    "pack.name": "Central Bank & Player Economy",
    "pack.description": "Official server central bank, player shop stalls, offline transactions, and ledger system.",
    "item.economy:bank_card.name": "Bank Card",
    "entity.economy:teller.name": "Bank Teller",
    "entity.economy:display.name": "Economy Hologram Display",
    "tile.economy:market_stall.name": "Market Stall Barrel",
    "item.economy:bank_storage_double_chest.name": "Bank Storage Double Chest Builder",
}


def parse_lang_file(path: Path) -> dict:
    entries = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if "=" in line:
            key, val = line.split("=", 1)
            entries[key.strip()] = val.strip()
    return entries


def validate_bp_block_schema(data: dict, expected_id: str, is_thin_board: bool = True):
    """Validates structural BP block schema, identifier, and prohibited components."""
    if data.get("format_version") != "1.21.0":
        raise ValueError(f"Expected format_version 1.21.0, got {data.get('format_version')}")
    block = data.get("minecraft:block")
    if not isinstance(block, dict):
        raise ValueError("Missing 'minecraft:block' object")

    desc = block.get("description", {})
    if desc.get("identifier") != expected_id:
        raise ValueError(f"Expected identifier {expected_id}, got {desc.get('identifier')}")

    comps = block.get("components", {})
    if not isinstance(comps, dict):
        raise ValueError("Missing 'components' object")

    # Prohibited native inventory / container / loot components
    for prohibited in ["minecraft:inventory", "minecraft:container", "minecraft:loot"]:
        if prohibited in comps:
            raise ValueError(f"Prohibited component '{prohibited}' detected in {expected_id}")

    # Material instances required
    materials = comps.get("minecraft:material_instances")
    if not isinstance(materials, dict) or not materials:
        raise ValueError(f"Missing or empty material_instances in {expected_id}")

    if is_thin_board:
        traits = desc.get("traits", {})
        placement = traits.get("minecraft:placement_direction", {})
        states = placement.get("enabled_states", [])
        if "minecraft:cardinal_direction" not in states:
            raise ValueError(f"Missing 'minecraft:cardinal_direction' placement direction trait in {expected_id}")

        perms = block.get("permutations", [])
        if not isinstance(perms, list) or len(perms) < 4:
            raise ValueError(f"Expected at least 4 permutations for 4 cardinal directions in {expected_id}")

        covered = set()
        for p in perms:
            cond = p.get("condition", "")
            for direction in ["north", "south", "east", "west"]:
                if f"'{direction}'" in cond:
                    covered.add(direction)
            if "economy:screen_edge" in cond:
                self_tex=p.get("components",{}).get("minecraft:material_instances",{}).get("*",{}).get("texture", "")
                if not self_tex.startswith("economy_screen_"):raise ValueError("Missing exact screen edge texture")
                continue
            trans = p.get("components", {}).get("minecraft:transformation", {})
            rot = trans.get("rotation")
            if not isinstance(rot, list) or len(rot) != 3:
                raise ValueError(f"Permutation missing 3-axis rotation vector: {p}")
            if any(axis % 90 != 0 for axis in rot):
                raise ValueError(f"Permutation rotation angles must be orthogonal (multiples of 90): {rot}")

        if covered != {"north", "south", "east", "west"}:
            raise ValueError(f"Incomplete cardinal directions covered: {covered}")

        col_box = comps.get("minecraft:collision_box")
        sel_box = comps.get("minecraft:selection_box")
        if not col_box or not sel_box:
            raise ValueError(f"Missing collision_box or selection_box in {expected_id}")

        col_size = col_box.get("size", [])
        sel_size = sel_box.get("size", [])
        if col_size != sel_size:
            raise ValueError(f"Collision box size {col_size} does not match selection box size {sel_size}")
        if len(sel_size) != 3 or sel_size[0] != 16 or sel_size[1] != 16 or sel_size[2] > 2:
            raise ValueError(f"Board selection box must be thin [16, 16, <=2], got {sel_size}")
    else:
        # Full block terminal
        geom = comps.get("minecraft:geometry")
        if geom != "minecraft:geometry.full_block":
            raise ValueError(f"Expected minecraft:geometry.full_block for terminal, got {geom}")


class TestBoardAssets(unittest.TestCase):
    """Qualification test suite for custom board fixtures and terminal assets."""

    @classmethod
    def setUpClass(cls):
        cls.blocks_json = json.loads((RP_ROOT / "blocks.json").read_text(encoding="utf-8"))
        cls.terrain_json = json.loads((RP_ROOT / "textures" / "terrain_texture.json").read_text(encoding="utf-8"))
        cls.geo_json = json.loads((RP_MODELS / "bank_board.geo.json").read_text(encoding="utf-8"))
        cls.lang_entries = parse_lang_file(RP_ROOT / "texts" / "en_US.lang")

    def test_all_bp_block_files_exist_and_validate(self):
        """All 4 BP block definitions exist, parse valid JSON, and meet structural schema."""
        for block_id in ALL_FIXTURE_IDS:
            fname = f"{block_id.split(':')[1]}.json"
            fpath = BP_BLOCKS / fname
            self.assertTrue(fpath.is_file(), f"Missing BP block file: {fpath}")
            data = json.loads(fpath.read_text(encoding="utf-8"))
            is_board = block_id in BOARD_IDS
            validate_bp_block_schema(data, block_id, is_thin_board=is_board)

    def test_blocks_json_registrations(self):
        """All 4 block IDs are registered in RP blocks.json with valid sound sets."""
        for block_id in ALL_FIXTURE_IDS:
            self.assertIn(block_id, self.blocks_json, f"Block {block_id} missing from blocks.json")
            entry = self.blocks_json[block_id]
            self.assertIn("sound", entry, f"Missing sound property for {block_id}")
            self.assertIn(entry["sound"], ["wood", "metal", "stone"], f"Unexpected sound: {entry['sound']}")

    def test_terrain_texture_atlas_refs_and_readable_service_panels(self):
        """Named panels ship their own lettering instead of anonymous vanilla surfaces."""
        tex_data = self.terrain_json.get("texture_data", {})
        self.assertIsInstance(tex_data, dict)

        for block_id in ALL_FIXTURE_IDS:
            fname = f"{block_id.split(':')[1]}.json"
            data = json.loads((BP_BLOCKS / fname).read_text(encoding="utf-8"))
            comps = data["minecraft:block"]["components"]
            materials = comps["minecraft:material_instances"]

            for face, mat in materials.items():
                alias = mat.get("texture")
                self.assertIsNotNone(alias, f"Material instance {face} missing texture alias in {block_id}")
                self.assertIn(alias, tex_data, f"Texture alias '{alias}' not found in terrain_texture.json")

                tex_def = tex_data[alias]
                tex_path = tex_def.get("textures")
                self.assertIsInstance(tex_path, str)
                self.assertTrue(
                    tex_path.startswith("textures/blocks/"),
                    f"Texture path '{tex_path}' must reference vanilla 'textures/blocks/'"
                )

        import sys,struct
        sys.path.insert(0,str(BASE/'tools/packaging'))
        from board_labels import LABELS,panel
        for name,lines in LABELS.items():
            self.assertEqual(tex_data['economy_'+name]['textures'],'textures/blocks/'+name)
            data=(RP_ROOT/'textures/blocks'/f'{name}.png').read_bytes()
            self.assertEqual(data,panel(lines))
            self.assertEqual(struct.unpack('>II',data[16:24]),(128,128))

    def test_bank_board_geometry_and_thickness(self):
        """Validate bank_board.geo.json structure, identifier, thin depth, and dimensions."""
        self.assertEqual(self.geo_json.get("format_version"), "1.12.0")
        geoms = self.geo_json.get("minecraft:geometry", [])
        self.assertEqual(len(geoms), 1)
        board_geom = geoms[0]

        desc = board_geom.get("description", {})
        self.assertEqual(desc.get("identifier"), "geometry.bank_board")

        bones = board_geom.get("bones", [])
        self.assertEqual(len(bones), 1)
        cubes = bones[0].get("cubes", [])
        self.assertEqual(len(cubes), 1)

        cube = cubes[0]
        size = cube.get("size")
        origin = cube.get("origin")
        self.assertEqual(size, [16, 16, 1], "Geometry must be exactly 16x16 with 1-unit thickness")
        self.assertEqual(origin, [-8, 0, 7], "Origin must position thin board flush against rear block plane")

    def test_four_cardinal_directions_permutations(self):
        """Verify the 3 wallboards define complete, orthogonal transformations for all 4 cardinal directions."""
        expected_angles = {
            "north": [0, 0, 0],
            "south": [0, 180, 0],
            "east": [0, 270, 0],
            "west": [0, 90, 0],
        }
        for board_id in BOARD_IDS:
            fname = f"{board_id.split(':')[1]}.json"
            data = json.loads((BP_BLOCKS / fname).read_text(encoding="utf-8"))
            perms = data["minecraft:block"]["permutations"]

            perm_rotations = {}
            for p in perms:
                cond = p["condition"]
                if "economy:screen_edge" in cond:continue
                rot = p["components"]["minecraft:transformation"]["rotation"]
                for direction in ["north", "south", "east", "west"]:
                    if f"'{direction}'" in cond:
                        perm_rotations[direction] = rot

            self.assertEqual(
                set(perm_rotations.keys()),
                {"north", "south", "east", "west"},
                f"Board {board_id} missing cardinal directions"
            )
            for d, expected_rot in expected_angles.items():
                self.assertEqual(
                    perm_rotations[d],
                    expected_rot,
                    f"Incorrect rotation for {d} in {board_id}: expected {expected_rot}, got {perm_rotations[d]}"
                )

    def test_selection_and_collision_box_clickable_parity(self):
        """Boxes are non-empty, thin, aligned, and compatible with touch/controller/keyboard interaction."""
        for board_id in BOARD_IDS:
            fname = f"{board_id.split(':')[1]}.json"
            data = json.loads((BP_BLOCKS / fname).read_text(encoding="utf-8"))
            comps = data["minecraft:block"]["components"]

            col = comps["minecraft:collision_box"]
            sel = comps["minecraft:selection_box"]

            self.assertEqual(col["size"], [16, 16, 1])
            self.assertEqual(sel["size"], [16, 16, 1])
            self.assertEqual(col["origin"], [-8, 0, 7])
            self.assertEqual(sel["origin"], [-8, 0, 7])

            # Clickable face volume is 16 * 16 * 1 = 256 unit volume, 16x16 crosshair raycast area
            vol = sel["size"][0] * sel["size"][1] * sel["size"][2]
            self.assertEqual(vol, 256)

    def test_localization_entries_present_and_human_readable(self):
        """All 4 custom blocks have human-readable names registered in en_US.lang."""
        expected_names = {
            "tile.economy:market_board.name": "Market Listings Directory",
            "tile.economy:wealth_board.name": "Wealth Leaderboard",
            "tile.economy:job_board.name": "Item Requests Board",
            "tile.economy:lottery_terminal.name": "Gazebo Lottery Terminal",
        }
        for key, name in expected_names.items():
            self.assertIn(key, self.lang_entries, f"Missing localization key: {key}")
            self.assertEqual(self.lang_entries[key], name)

    def test_non_destructive_preservation_of_existing_assets(self):
        """Ensure all preexisting stall/card/teller/builder entries in atlas, blocks, and lang are preserved."""
        # Check terrain_texture.json
        tex_data = self.terrain_json.get("texture_data", {})
        for key, path in PREEXISTING_ATLAS_KEYS.items():
            self.assertIn(key, tex_data, f"Preexisting atlas entry '{key}' was lost")
            self.assertEqual(tex_data[key].get("textures"), path)

        # Check blocks.json
        self.assertIn("economy:market_stall", self.blocks_json)
        self.assertEqual(self.blocks_json["economy:market_stall"].get("sound"), "wood")

        # Check en_US.lang
        for key, expected_val in PREEXISTING_LANG_KEYS.items():
            self.assertIn(key, self.lang_entries, f"Preexisting lang key '{key}' was lost")
            self.assertEqual(self.lang_entries[key], expected_val)

    def test_invalid_fixture_cases_rejected(self):
        """Negative test suite verifying that broken/malformed fixtures are detected and rejected."""
        valid_board = json.loads((BP_BLOCKS / "market_board.json").read_text(encoding="utf-8"))

        # 1. Invalid identifier
        corrupted = deepcopy(valid_board)
        corrupted["minecraft:block"]["description"]["identifier"] = "minecraft:invalid_board"
        with self.assertRaises(ValueError) as ctx:
            validate_bp_block_schema(corrupted, "economy:market_board", is_thin_board=True)
        self.assertIn("Expected identifier", str(ctx.exception))

        # 2a. Incomplete cardinal rotation (fewer than 4 permutations)
        corrupted = deepcopy(valid_board)
        corrupted["minecraft:block"]["permutations"] = corrupted["minecraft:block"]["permutations"][:3]
        with self.assertRaises(ValueError) as ctx:
            validate_bp_block_schema(corrupted, "economy:market_board", is_thin_board=True)
        self.assertIn("Expected at least 4 permutations", str(ctx.exception))

        # 2b. Incomplete cardinal rotation (4 permutations but missing 'west')
        corrupted = deepcopy(valid_board)
        corrupted["minecraft:block"]["permutations"][3] = corrupted["minecraft:block"]["permutations"][0]
        with self.assertRaises(ValueError) as ctx:
            validate_bp_block_schema(corrupted, "economy:market_board", is_thin_board=True)
        self.assertIn("Incomplete cardinal directions", str(ctx.exception))

        # 3. Thick / full-block board (thickness > 2)
        corrupted = deepcopy(valid_board)
        corrupted["minecraft:block"]["components"]["minecraft:selection_box"]["size"] = [16, 16, 16]
        corrupted["minecraft:block"]["components"]["minecraft:collision_box"]["size"] = [16, 16, 16]
        with self.assertRaises(ValueError) as ctx:
            validate_bp_block_schema(corrupted, "economy:market_board", is_thin_board=True)
        self.assertIn("Board selection box must be thin", str(ctx.exception))

        # 4. Inconsistent selection and collision boxes
        corrupted = deepcopy(valid_board)
        corrupted["minecraft:block"]["components"]["minecraft:collision_box"]["size"] = [16, 16, 2]
        with self.assertRaises(ValueError) as ctx:
            validate_bp_block_schema(corrupted, "economy:market_board", is_thin_board=True)
        self.assertIn("Collision box size", str(ctx.exception))

        # 5. Prohibited native inventory / container component attached
        corrupted = deepcopy(valid_board)
        corrupted["minecraft:block"]["components"]["minecraft:inventory"] = {"container_type": "inventory"}
        with self.assertRaises(ValueError) as ctx:
            validate_bp_block_schema(corrupted, "economy:market_board", is_thin_board=True)
        self.assertIn("Prohibited component 'minecraft:inventory'", str(ctx.exception))

        # 6. Prohibited loot component attached
        corrupted = deepcopy(valid_board)
        corrupted["minecraft:block"]["components"]["minecraft:loot"] = "loot_tables/currency.json"
        with self.assertRaises(ValueError) as ctx:
            validate_bp_block_schema(corrupted, "economy:market_board", is_thin_board=True)
        self.assertIn("Prohibited component 'minecraft:loot'", str(ctx.exception))

        # 7. Non-orthogonal rotation angle
        corrupted = deepcopy(valid_board)
        corrupted["minecraft:block"]["permutations"][0]["components"]["minecraft:transformation"]["rotation"] = [0, 45, 0]
        with self.assertRaises(ValueError) as ctx:
            validate_bp_block_schema(corrupted, "economy:market_board", is_thin_board=True)
        self.assertIn("Permutation rotation angles must be orthogonal", str(ctx.exception))

        # 8. Terminal without geometry.full_block
        valid_term = json.loads((BP_BLOCKS / "lottery_terminal.json").read_text(encoding="utf-8"))
        corrupted_term = deepcopy(valid_term)
        corrupted_term["minecraft:block"]["components"]["minecraft:geometry"] = "geometry.custom_terminal"
        with self.assertRaises(ValueError) as ctx:
            validate_bp_block_schema(corrupted_term, "economy:lottery_terminal", is_thin_board=False)
        self.assertIn("Expected minecraft:geometry.full_block", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
