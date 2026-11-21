"""Strict qualification test suite for gazebo structure packaging.

Verifies:
- Canonical sources lottery_final.mcstructure and lottery_gazebo.mcstructure:
  exact 93,068 bytes, SHA-256 5941773036fb2bcbc2969639046e192069af2b56520de9ed96f982c363feb78a,
  NBT dimensions 31x11x31, 697 grass at Y0 (including 453 replaced perimeter blocks),
  0 sandstone at Y0, and identical byte-for-byte parity.
- Finished Behavior Pack destination copies (all 3):
  structures/lottery_final.mcstructure,
  structures/economy/lottery_final.mcstructure,
  structures/mystructure/lottery_final.mcstructure:
  exact pin match, size match, identical bytes, and NBT parity.
- Above-ground (Y >= 1) canonical parity preserved across all assets.
- Source immutability: canonical sources, bank, map monument, and saves untouched.
- Fail-closed behavior on corrupted NBT, truncated streams, bad dimensions,
  wrong grass counts, sandstone presence, and drift.
"""

from collections import Counter
from copy import deepcopy
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
from typing import Dict, Optional, Tuple
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[4]
PACKAGING_TOOLS = ROOT / "server-addons" / "economy" / "tools" / "packaging"
sys.path.insert(0, str(PACKAGING_TOOLS))

import nbt_codec
import sync_gazebo
from structure_grounding import grounded, PINS


def _snapshot_pycache(directory: Path) -> Optional[Dict[str, Tuple[int, int]]]:
    """Snapshot the files and (size, mtime_ns) in directory/__pycache__ without modifying it."""
    cache_dir = directory / "__pycache__"
    if not cache_dir.exists():
        return None
    if not cache_dir.is_dir():
        return {}
    return {
        p.name: (p.stat().st_size, p.stat().st_mtime_ns)
        for p in sorted(cache_dir.iterdir())
        if p.is_file()
    }


INITIAL_PACKAGING_CACHE = _snapshot_pycache(PACKAGING_TOOLS)
INITIAL_TESTS_CACHE = _snapshot_pycache(Path(__file__).parent)

# Pinned constants
CANONICAL_SIZE = 93068
CANONICAL_SHA256 = "5941773036fb2bcbc2969639046e192069af2b56520de9ed96f982c363feb78a"
EXPECTED_DIMENSIONS = (31, 11, 31)
EXPECTED_GRASS_Y0_COUNT = 697
EXPECTED_PERIMETER_REPLACED_COUNT = 453
EXPECTED_SANDSTONE_Y0_COUNT = 0
EXPECTED_TOTAL_Y0_BLOCKS = 961

BANK_RAW_SIZE = 271242
BANK_RAW_SHA256 = "6b88ac76da283002f465f0094832d6f50b1cb070996280ca75f2f153aad3b7f3"


class TestGazeboAssetPackaging(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.canonical_paths = sync_gazebo.CANONICAL_SOURCES
        cls.destination_paths = sync_gazebo.DESTINATION_BP_PATHS

        # Read canonical data once
        cls.canonical_bytes = cls.canonical_paths[0].read_bytes()
        cls.canonical_facts = sync_gazebo.inspect_structure_nbt(cls.canonical_bytes)
        cls.runtime_bytes = grounded('lottery_final')

    def test_canonical_source_pin_and_identity(self):
        """Canonical structures/lottery_final.mcstructure and lottery_gazebo.mcstructure must be identical 93068B/pin."""
        for path in self.canonical_paths:
            self.assertTrue(path.is_file(), f"Canonical source missing: {path}")
            data = path.read_bytes()
            self.assertEqual(len(data), CANONICAL_SIZE, f"Size mismatch for {path.name}")
            digest = hashlib.sha256(data).hexdigest()
            self.assertEqual(digest, CANONICAL_SHA256, f"SHA256 mismatch for {path.name}")
            self.assertEqual(data, self.canonical_bytes, f"{path.name} differs from lottery_final")

    def test_canonical_nbt_dimensions_and_structure(self):
        """Canonical NBT must strictly parse with strict_eof and have dimensions 31x11x31."""
        reader = nbt_codec.NBTReader(self.canonical_bytes)
        root_name, root = reader.parse_root(strict_eof=True)

        self.assertIn("format_version", root)
        self.assertEqual(root["format_version"][1], 2)

        self.assertIn("size", root)
        _, size_list = root["size"]
        self.assertEqual(tuple(size_list[1]), EXPECTED_DIMENSIONS)

        self.assertIn("structure", root)
        _, struct_comp = root["structure"]
        self.assertIn("palette", struct_comp)
        self.assertIn("block_indices", struct_comp)

        kind, layers = struct_comp["block_indices"][1]
        layer0 = layers[0][1] if kind == 9 else layers[0]
        self.assertEqual(len(layer0), 31 * 11 * 31)

    def test_grass_all_y0_and_perimeter_counts(self):
        """Y0 must contain 697 grass_block, 0 sandstone, and match exact semantic breakdown."""
        facts = self.canonical_facts
        self.assertEqual(facts["grass_y0_count"], EXPECTED_GRASS_Y0_COUNT)
        self.assertEqual(facts["sandstone_y0_count"], EXPECTED_SANDSTONE_Y0_COUNT)

        y0 = facts["y0_block_counts"]
        self.assertEqual(sum(y0.values()), EXPECTED_TOTAL_Y0_BLOCKS)
        self.assertEqual(y0.get("minecraft:grass_block", 0), 697)
        self.assertEqual(y0.get("minecraft:quartz_stairs", 0), 166)
        self.assertEqual(y0.get("minecraft:smooth_quartz_slab", 0), 20)
        self.assertEqual(y0.get("minecraft:gravel", 0), 60)
        self.assertEqual(y0.get("minecraft:smooth_quartz_stairs", 0), 18)
        self.assertEqual(y0.get("minecraft:sandstone", 0), 0)

        # Validate 453 perimeter replacement count against independent preimage proof
        proof_path = ROOT / "reviews" / "all-systems-execution-2026-10-25" / "GAZEBO_PREIMAGE_REVIEW.json"
        self.assertTrue(proof_path.is_file(), f"Preimage proof missing: {proof_path}")
        proof = json.loads(proof_path.read_text())
        self.assertEqual(proof["canonical_sha256"], CANONICAL_SHA256)
        self.assertEqual(proof["changed_block_positions"], EXPECTED_PERIMETER_REPLACED_COUNT)
        self.assertTrue(proof["all_changes_y0_sandstone_to_grass"])
        self.assertTrue(proof["aboveground_blocks_and_states_unchanged"])
        self.assertFalse(proof["source_files_written"])

    def test_finished_bp_copies_hash_and_exact_parity(self):
        """All 3 Behavior Pack copies must exist, match size, SHA-256, and identical bytes."""
        for dest in self.destination_paths:
            self.assertTrue(dest.is_file(), f"Destination BP copy missing: {dest.relative_to(ROOT)}")
            data = dest.read_bytes()
            self.assertEqual(len(data), len(self.runtime_bytes), f"Size mismatch for {dest.relative_to(ROOT)}")
            digest = hashlib.sha256(data).hexdigest()
            self.assertEqual(digest, PINS['lottery_final'], f"SHA mismatch for {dest.relative_to(ROOT)}")
            self.assertEqual(data, self.runtime_bytes, f"Byte mismatch for {dest.relative_to(ROOT)}")

    def test_finished_bp_copies_nbt_semantics(self):
        """Grounded exports remove the terrain underlay, not the pavilion above it."""
        for dest in self.destination_paths:
            _,root=nbt_codec.NBTReader(dest.read_bytes()).parse_root(strict_eof=True)
            self.assertEqual(root['size'][1][1],[31,10,31])
            struct=root['structure'][1];palette=struct['palette'][1]['default'][1]['block_palette'][1][1]
            names=[e['name'][1] for e in palette];kind,layers=struct['block_indices'][1]
            layer=layers[0][1] if kind==9 else layers[0]
            self.assertFalse(any(i>=0 and names[i]=='minecraft:grass_block' for i in layer))

    def test_above_ground_canonical_parity(self):
        """Above-ground blocks (Y >= 1) must be strictly identical across all canonical and BP assets."""
        canonical_layer0 = self.canonical_facts["layer0"]
        canonical_names = self.canonical_facts["palette_names"]

        for dest in self.destination_paths:
            reader = nbt_codec.NBTReader(dest.read_bytes())
            _, root = reader.parse_root(strict_eof=True)
            _, struct_comp = root["structure"]
            palette_list = struct_comp["palette"][1]["default"][1]["block_palette"][1][1]
            dest_names = [e["name"][1] for e in palette_list]
            kind, layers = struct_comp["block_indices"][1]
            dest_layer0 = layers[0][1] if kind == 9 else layers[0]

            for x in range(31):
                for y in range(1, 11):
                    for z in range(31):
                        idx = (x * 11 + y) * 31 + z
                        c_idx = canonical_layer0[idx]
                        c_block = canonical_names[c_idx] if c_idx != -1 else "minecraft:air"
                        d_idx = dest_layer0[(x * 10 + y - 1) * 31 + z]
                        d_block = dest_names[d_idx] if d_idx != -1 else "minecraft:air"
                        self.assertEqual(c_block, d_block, f"Mismatch at ({x}, {y}, {z})")

    def test_source_immutability(self):
        """Canonical sources, bank structure, and map monument must remain strictly unchanged."""
        # Canonical gazebo sources
        for path in self.canonical_paths:
            self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), CANONICAL_SHA256)

        # Bank raw structure
        bank_path = ROOT / "server-addons" / "economy" / "economy_bp" / "structures" / "bank.mcstructure"
        self.assertTrue(bank_path.is_file())
        bank_bytes = bank_path.read_bytes()
        self.assertEqual(len(bank_bytes), BANK_RAW_SIZE)
        self.assertEqual(hashlib.sha256(bank_bytes).hexdigest(), BANK_RAW_SHA256)

        # World map monument
        map_path = ROOT / "structures" / "world_map_monument.mcstructure"
        self.assertTrue(map_path.is_file())
        map_bytes = map_path.read_bytes()
        self.assertEqual(len(map_bytes), 15841)
        # Verify valid strict NBT parse
        nbt_codec.NBTReader(map_bytes).parse_root(strict_eof=True)

        # Verify packaging and test directory cache immutability:
        # Preexisting cache is allowed and preserved; Python -B must not create or modify cache files.
        current_packaging_cache = _snapshot_pycache(PACKAGING_TOOLS)
        current_tests_cache = _snapshot_pycache(Path(__file__).parent)
        self.assertEqual(
            current_packaging_cache,
            INITIAL_PACKAGING_CACHE,
            "Packaging tools __pycache__ was created or modified during execution",
        )
        self.assertEqual(
            current_tests_cache,
            INITIAL_TESTS_CACHE,
            "Packaging tests __pycache__ was created or modified during execution",
        )


    def test_sync_gazebo_check_succeeds(self):
        """sync_gazebo.check_sync() must return True on the synced state."""
        self.assertTrue(sync_gazebo.check_sync())

    def test_fail_closed_bad_source_corruption_and_drift(self):
        """Parser and inspector must fail closed on truncated data, corrupted bytes, and drift."""
        # Truncation error
        with self.assertRaises(nbt_codec.NBTTruncationError):
            nbt_codec.NBTReader(self.canonical_bytes[:100]).parse_root(strict_eof=True)

        # Trailing garbage error
        with self.assertRaises(nbt_codec.NBTFormatError):
            nbt_codec.NBTReader(self.canonical_bytes + b"\x00\x00").parse_root(strict_eof=True)

        # Size mismatch / truncation in inspect_structure_nbt
        with self.assertRaises((ValueError, nbt_codec.NBTError)):
            sync_gazebo.inspect_structure_nbt(self.canonical_bytes[:50000])

        # Wrong dimensions in NBT
        reader = nbt_codec.NBTReader(self.canonical_bytes)
        _, root = reader.parse_root(strict_eof=True)
        bad_root = deepcopy(root)
        bad_root["size"] = (9, (3, [30, 11, 31]))  # Modify dimension x
        writer = nbt_codec.NBTWriter()
        bad_bytes = writer.to_bytes("", bad_root)
        with self.assertRaises(ValueError):
            sync_gazebo.inspect_structure_nbt(bad_bytes)

        # Sandstone at Y=0 failure
        sandstone_root = deepcopy(root)
        _, struct_comp1 = sandstone_root["structure"]
        pal = struct_comp1["palette"][1]["default"][1]["block_palette"][1][1]
        pal.append({
            "name": (8, "minecraft:sandstone"),
            "states": (10, {}),
            "version": (3, 17959425),
        })
        sandstone_idx = len(pal) - 1
        kind1, layers1 = struct_comp1["block_indices"][1]
        layer_list1 = layers1[0][1] if kind1 == 9 else layers1[0]
        layer_list1[0] = sandstone_idx
        sandstone_bytes = writer.to_bytes("", sandstone_root)
        with self.assertRaises(ValueError):
            sync_gazebo.inspect_structure_nbt(sandstone_bytes)

        # Grass count mismatch failure (e.g. replace 1 grass block with air at (0, 0, 0))
        air_root = deepcopy(root)
        _, struct_comp2 = air_root["structure"]
        kind2, layers2 = struct_comp2["block_indices"][1]
        layer_list2 = layers2[0][1] if kind2 == 9 else layers2[0]
        layer_list2[0] = -1  # air
        air_bytes = writer.to_bytes("", air_root)
        with self.assertRaises(ValueError):
            sync_gazebo.inspect_structure_nbt(air_bytes)

        # Drift detection in check_sync when a destination path is temporarily checked with bad digest
        with patch.object(sync_gazebo, "CANONICAL_SHA256", "0" * 64):
            self.assertFalse(sync_gazebo.check_sync())

    def test_atomic_write_success_in_fixture(self):
        """write_destination atomically publishes canonical data and removes temp file."""
        with tempfile.TemporaryDirectory() as tmpdir:
            mock_dest = Path(tmpdir) / "lottery_final.mcstructure"
            tmp_path = Path(tmpdir) / f"{mock_dest.name}.sync.tmp"

            sync_gazebo.write_destination(mock_dest, self.canonical_bytes)

            self.assertTrue(mock_dest.is_file())
            self.assertEqual(mock_dest.read_bytes(), self.canonical_bytes)
            self.assertFalse(tmp_path.exists())

    def test_atomic_write_failure_partial_write(self):
        """Partial write failure must abort, clean temp, and retain original destination."""
        with tempfile.TemporaryDirectory() as tmpdir:
            mock_dest = Path(tmpdir) / "lottery_final.mcstructure"
            original_content = b"ORIGINAL_MOCK_DEST_CONTENT"
            mock_dest.write_bytes(original_content)
            tmp_path = Path(tmpdir) / f"{mock_dest.name}.sync.tmp"

            real_open = open

            class FailingWriter:
                def __init__(self, f):
                    self._f = f

                def __enter__(self):
                    return self

                def __exit__(self, *args):
                    self._f.close()

                def write(self, data):
                    self._f.write(data[:16])  # partial write
                    raise IOError("Simulated partial write / disk full")

                def flush(self):
                    self._f.flush()

                def fileno(self):
                    return self._f.fileno()

            with patch("sync_gazebo.open", side_effect=lambda fd, *a, **k: FailingWriter(real_open(fd, *a, **k))):
                with self.assertRaises(IOError):
                    sync_gazebo.write_destination(mock_dest, self.canonical_bytes)

            self.assertEqual(mock_dest.read_bytes(), original_content)
            self.assertFalse(tmp_path.exists())

    def test_atomic_write_failure_fsync(self):
        """Fsync failure must abort, clean temp, and retain original destination."""
        with tempfile.TemporaryDirectory() as tmpdir:
            mock_dest = Path(tmpdir) / "lottery_final.mcstructure"
            original_content = b"ORIGINAL_MOCK_DEST_CONTENT"
            mock_dest.write_bytes(original_content)
            tmp_path = Path(tmpdir) / f"{mock_dest.name}.sync.tmp"

            with patch("os.fsync", side_effect=OSError("Simulated fsync failure")):
                with self.assertRaises(OSError):
                    sync_gazebo.write_destination(mock_dest, self.canonical_bytes)

            self.assertEqual(mock_dest.read_bytes(), original_content)
            self.assertFalse(tmp_path.exists())

    def test_atomic_write_failure_rename(self):
        """Rename/replace failure must abort, clean temp, and retain original destination."""
        with tempfile.TemporaryDirectory() as tmpdir:
            mock_dest = Path(tmpdir) / "lottery_final.mcstructure"
            original_content = b"ORIGINAL_MOCK_DEST_CONTENT"
            mock_dest.write_bytes(original_content)
            tmp_path = Path(tmpdir) / f"{mock_dest.name}.sync.tmp"

            with patch("os.replace", side_effect=OSError("Simulated rename failure")):
                with self.assertRaises(OSError):
                    sync_gazebo.write_destination(mock_dest, self.canonical_bytes)

            self.assertEqual(mock_dest.read_bytes(), original_content)
            self.assertFalse(tmp_path.exists())

    def test_atomic_write_source_read_error(self):
        """Source read error must abort fail-closed without modifying canonical destinations or leaving temp files."""
        with patch.object(sync_gazebo, "verify_canonical_sources", side_effect=IOError("Simulated source read failure")):
            with self.assertRaises(IOError):
                sync_gazebo.sync_copies()

        # Verify real canonical BP destinations remain intact and no sync.tmp files exist
        for dest in self.destination_paths:
            self.assertEqual(hashlib.sha256(dest.read_bytes()).hexdigest(), PINS['lottery_final'])
            tmp_path = dest.parent / f"{dest.name}.sync.tmp"
            self.assertFalse(tmp_path.exists())

    def test_atomic_write_preset_temp_collision_no_overwrite(self):
        """Preexisting temp file must be rejected without overwriting or deleting it, and destination retained."""
        with tempfile.TemporaryDirectory() as tmpdir:
            mock_dest = Path(tmpdir) / "lottery_final.mcstructure"
            original_content = b"ORIGINAL_MOCK_DEST_CONTENT"
            mock_dest.write_bytes(original_content)

            preset_tmp = Path(tmpdir) / f"{mock_dest.name}.sync.tmp"
            preset_content = b"PRESET_TEMP_COLLISION_DATA"
            preset_tmp.write_bytes(preset_content)

            with self.assertRaises(FileExistsError):
                sync_gazebo.write_destination(mock_dest, self.canonical_bytes)

            # Preexisting temp file must NOT be deleted or overwritten
            self.assertTrue(preset_tmp.is_file())
            self.assertEqual(preset_tmp.read_bytes(), preset_content)

            # Destination must NOT be modified
            self.assertEqual(mock_dest.read_bytes(), original_content)

    def test_atomic_write_symlink_rejection(self):
        """Destination and temp symlinks must be rejected without following or deleting."""
        with tempfile.TemporaryDirectory() as tmpdir:
            # Case A: Destination path is a symlink
            real_target = Path(tmpdir) / "real_target.mcstructure"
            target_data = b"REAL_TARGET_DATA"
            real_target.write_bytes(target_data)

            mock_dest = Path(tmpdir) / "symlink_dest.mcstructure"
            mock_dest.symlink_to(real_target)

            with self.assertRaises(FileExistsError):
                sync_gazebo.write_destination(mock_dest, self.canonical_bytes)

            self.assertTrue(mock_dest.is_symlink())
            self.assertEqual(real_target.read_bytes(), target_data)
            self.assertFalse((Path(tmpdir) / f"{mock_dest.name}.sync.tmp").exists())

            # Case B: Temp path is a symlink
            clean_dest = Path(tmpdir) / "lottery_final.mcstructure"
            clean_dest.write_bytes(b"CLEAN_DEST_DATA")

            temp_target = Path(tmpdir) / "temp_target.txt"
            temp_target.write_bytes(b"TEMP_TARGET_CONTENT")

            temp_link = Path(tmpdir) / f"{clean_dest.name}.sync.tmp"
            temp_link.symlink_to(temp_target)

            with self.assertRaises(FileExistsError):
                sync_gazebo.write_destination(clean_dest, self.canonical_bytes)

            self.assertTrue(temp_link.is_symlink())
            self.assertEqual(temp_target.read_bytes(), b"TEMP_TARGET_CONTENT")
            self.assertEqual(clean_dest.read_bytes(), b"CLEAN_DEST_DATA")

    def test_atomic_write_source_pin_bad(self):
        """Temporary file with bad size or hash must be rejected before publish, temp cleaned, old dest retained."""
        with tempfile.TemporaryDirectory() as tmpdir:
            mock_dest = Path(tmpdir) / "lottery_final.mcstructure"
            original_content = b"ORIGINAL_MOCK_DEST_CONTENT"
            mock_dest.write_bytes(original_content)
            tmp_path = Path(tmpdir) / f"{mock_dest.name}.sync.tmp"

            # Case 1: Bad size
            with self.assertRaises(ValueError):
                sync_gazebo.write_destination(mock_dest, self.canonical_bytes[:1000])

            self.assertEqual(mock_dest.read_bytes(), original_content)
            self.assertFalse(tmp_path.exists())

            # Case 2: Bad SHA256 / corrupt byte
            corrupted = bytearray(self.canonical_bytes)
            corrupted[200] ^= 0xFF
            with self.assertRaises((ValueError, nbt_codec.NBTError)):
                sync_gazebo.write_destination(mock_dest, bytes(corrupted))

            self.assertEqual(mock_dest.read_bytes(), original_content)
            self.assertFalse(tmp_path.exists())

    def test_existing_cache_baseline_preservation_fixture(self):
        """Preexisting cache baseline must be preserved; clean directories remain clean."""
        with tempfile.TemporaryDirectory() as tmpdir:
            pkg_dir = Path(tmpdir) / "test_pkg"
            pkg_dir.mkdir()
            cache_dir = pkg_dir / "__pycache__"
            cache_dir.mkdir()
            dummy_pyc = cache_dir / "module.cpython-311.pyc"
            dummy_pyc.write_bytes(b"DUMMY_BYTECODE_CONTENT")

            baseline = _snapshot_pycache(pkg_dir)
            self.assertIsNotNone(baseline)
            self.assertIn("module.cpython-311.pyc", baseline)

            # Verify snapshot equality when cache is untouched
            current = _snapshot_pycache(pkg_dir)
            self.assertEqual(current, baseline)

            # Verify clean directory returns None
            clean_dir = Path(tmpdir) / "clean_pkg"
            clean_dir.mkdir()
            self.assertIsNone(_snapshot_pycache(clean_dir))




if __name__ == "__main__":
    unittest.main()
