import os
import sys
import json
import zipfile
import tempfile
import shutil
import hashlib
import importlib.util
import unittest
from pathlib import Path

def _find_and_load_packager():
    candidates = [
        Path(__file__).resolve().parent.parent / "tools" / "packaging" / "packager.py",
        Path.cwd() / "server-addons" / "economy" / "tools" / "packaging" / "packager.py",
        Path.cwd() / "tools" / "packaging" / "packager.py",
    ]
    for cand in candidates:
        if cand.is_file():
            spec = importlib.util.spec_from_file_location("economy_packager", cand)
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            return mod
    raise ImportError("Could not locate packager.py for testing")

pkg = _find_and_load_packager()

def _write_le_nbt_compound(entries: dict) -> bytes:
    out = bytearray()
    for k, (tag_type, payload) in entries.items():
        out.append(tag_type)
        kb = k.encode("utf-8")
        out += len(kb).to_bytes(2, "little")
        out += kb
        out += _write_payload(tag_type, payload)
    out.append(0)  # TAG_End
    return bytes(out)

def _write_payload(tag_type: int, payload) -> bytes:
    if tag_type == 3:  # TAG_Int
        return int(payload).to_bytes(4, "little", signed=True)
    elif tag_type == 8:  # TAG_String
        sb = str(payload).encode("utf-8")
        return len(sb).to_bytes(2, "little") + sb
    elif tag_type == 9:  # TAG_List: (elem_type, items)
        elem_type, items = payload
        buf = bytearray()
        buf.append(elem_type)
        buf += len(items).to_bytes(4, "little")
        for it in items:
            if elem_type == 9:  # nested list
                sub_elem, sub_items = it
                buf.append(sub_elem)
                buf += len(sub_items).to_bytes(4, "little")
                for s_it in sub_items:
                    buf += _write_payload(sub_elem, s_it)
            elif elem_type == 10:
                buf += _write_le_nbt_compound(it)
            else:
                buf += _write_payload(elem_type, it)
        return bytes(buf)
    elif tag_type == 10:  # TAG_Compound
        return _write_le_nbt_compound(payload)
    raise NotImplementedError(f"Unsupported tag type: {tag_type}")

def _build_valid_canonical_nbt() -> bytes:
    vol = 33 * 32 * 37  # 39072
    block_indices = (9, [(3, [-1] * vol), (3, [-1] * vol)])
    palette = (10, [{"name": (8, "minecraft:air"), "states": (10, {}), "version": (3, 17959425)}])
    structure = {
        "block_indices": (9, block_indices),
        "entities": (9, (10, [])),
        "palette": (10, {"default": (10, {"block_palette": (9, palette)})}),
    }
    root = {
        "format_version": (3, 2),
        "size": (9, (3, [33, 32, 37])),
        "structure_world_origin": (9, (3, [0, 0, 0])),
        "structure": (10, structure),
    }
    root_comp = _write_le_nbt_compound(root)
    return b"\x0a\x00\x00" + root_comp


class QualificationPackagingTests(unittest.TestCase):
    def setUp(self):
        self.tmp_dir = tempfile.mkdtemp(prefix="pack_test_")
        self.root = Path(self.tmp_dir)
        self.canon_nbt = _build_valid_canonical_nbt()
        self.canon_sha = hashlib.sha256(self.canon_nbt).hexdigest()
        self.canon_size = len(self.canon_nbt)

    def tearDown(self):
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    def test_original_bank_reject(self):
        raw_bank = b"MCSTRUCT_ORIGINAL_MALFORMED_UNQUALIFIED_DATA" * 2000
        with self.assertRaises(ValueError) as ctx:
            pkg.validate_mcstructure_data(raw_bank, base_dir=self.root)
        self.assertTrue(len(str(ctx.exception)) > 0)

    def test_normalized_bank_valid(self):
        result = pkg.validate_mcstructure_data(self.canon_nbt, base_dir=self.root)
        self.assertEqual(result["format_version"], 2)
        self.assertEqual(result["size"], [33, 32, 37])
        self.assertEqual(result["palette_count"], 1)

    def test_garbage_data_reject(self):
        with self.assertRaises(ValueError) as ctx:
            pkg.validate_mcstructure_data(b"\xde\xad\xbe\xef\x00\x11\x22\x33", base_dir=self.root)
        self.assertNotIn("unrelated", str(ctx.exception).lower())

    def test_truncated_data_reject(self):
        trunc = self.canon_nbt[:64]
        with self.assertRaises(ValueError) as ctx:
            pkg.validate_mcstructure_data(trunc, base_dir=self.root)
        self.assertTrue(len(str(ctx.exception)) > 0)

    def test_wrong_typed_list_reject(self):
        bad_root = {
            "format_version": (8, "2"),  # Wrong type: TAG_String instead of TAG_Int
            "size": (9, (3, [33, 32, 37])),
            "structure_world_origin": (9, (3, [0, 0, 0])),
            "structure": (10, {}),
        }
        bad_data = b"\x0a\x00\x00" + _write_le_nbt_compound(bad_root)
        with self.assertRaises(ValueError) as ctx:
            pkg.validate_mcstructure_data(bad_data, base_dir=self.root)
        self.assertIn("format_version", str(ctx.exception))

    def test_unsafe_zip_reject(self):
        zip_path = self.root / "traversal.zip"
        with zipfile.ZipFile(zip_path, "w") as zf:
            zf.writestr("../../evil.txt", b"pwned")
        with self.assertRaises(ValueError) as ctx:
            with zipfile.ZipFile(zip_path, "r") as zf:
                pkg.validate_zip_safety(zf, "traversal.zip")
        self.assertIn("directory traversal", str(ctx.exception))

    def test_missing_and_duplicate_entry_reject(self):
        zip_path = self.root / "empty.zip"
        with zipfile.ZipFile(zip_path, "w") as zf:
            pass
        with self.assertRaises(ValueError) as ctx:
            with zipfile.ZipFile(zip_path, "r") as zf:
                pkg.validate_zip_safety(zf, "empty.zip")
        self.assertIn("empty", str(ctx.exception).lower())

    def test_uuid_mismatch_and_collision_reject(self):
        colliding_uuid = "11111111-2222-3333-4444-555555555555"
        bp_m = {"format_version": 2, "header": {"uuid": colliding_uuid, "version": [1, 0, 0]},
                "modules": [{"type": "script", "uuid": colliding_uuid, "entry": "scripts/main.js"}]}
        zip_path = self.root / "bad_uuid.mcpack"
        with zipfile.ZipFile(zip_path, "w") as zf:
            zf.writestr("manifest.json", json.dumps(bp_m))
            zf.writestr("scripts/main.js", "console.log('@minecraft/server');")
            zf.writestr("structures/economy/bank.mcstructure", self.canon_nbt)
        with self.assertRaises(ValueError) as ctx:
            pkg.validate_archive_structure(zip_path, "bp_mcpack", canonical_bank_sha=self.canon_sha, canonical_bank_size=self.canon_size)
        self.assertIn("duplicates header UUID", str(ctx.exception))

    def test_checksum_tamper_reject(self):
        tampered = bytearray(self.canon_nbt)
        tampered[-5] ^= 0xFF
        zip_path = self.root / "tampered.mcpack"
        bp_m = {"format_version": 2, "header": {"uuid": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "version": [1, 0, 0]},
                "modules": [{"type": "script", "uuid": "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", "entry": "scripts/main.js"}],
                "dependencies": [{"module_name": "@minecraft/server", "version": "2.10.0"}]}
        with zipfile.ZipFile(zip_path, "w") as zf:
            zf.writestr("manifest.json", json.dumps(bp_m))
            zf.writestr("scripts/main.js", "import '@minecraft/server';")
            zf.writestr("structures/economy/bank.mcstructure", tampered)
        with self.assertRaises(ValueError) as ctx:
            pkg.validate_archive_structure(zip_path, "bp_mcpack", canonical_bank_sha=self.canon_sha, canonical_bank_size=self.canon_size)
        self.assertIn("Bank SHA mismatch", str(ctx.exception))

    def test_ready_status_with_remaining_checks_reject(self):
        gen_dir = self.root / "generated"
        gen_dir.mkdir(parents=True, exist_ok=True)
        qual = {"release_status": "ready", "passed_checks": ["lint"], "remaining_checks": ["bds_test"]}
        (gen_dir / "qualification.json").write_text(json.dumps(qual), encoding="utf-8")
        with self.assertRaises(ValueError) as ctx:
            pkg.load_and_verify_qualification(self.root)
        self.assertIn("remaining_checks to be empty", str(ctx.exception))

    def test_candidate_status_allowed(self):
        gen_dir = self.root / "generated"
        gen_dir.mkdir(parents=True, exist_ok=True)
        qual = {"release_status": "candidate", "passed_checks": ["lint"], "remaining_checks": ["manual_review"]}
        (gen_dir / "qualification.json").write_text(json.dumps(qual), encoding="utf-8")
        loaded = pkg.load_and_verify_qualification(self.root)
        self.assertEqual(loaded["release_status"], "candidate")

    def test_deterministic_build_2x(self):
        src = self.root / "addon_src"
        src.mkdir()
        (src / "file1.txt").write_text("content1")
        (src / "file2.txt").write_text("content2")
        out1 = self.root / "out1.zip"
        out2 = self.root / "out2.zip"
        with zipfile.ZipFile(out1, "w") as zf:
            pkg.add_dir_to_zip(zf, src)
        with zipfile.ZipFile(out2, "w") as zf:
            pkg.add_dir_to_zip(zf, src)
        self.assertEqual(hashlib.sha256(out1.read_bytes()).hexdigest(), hashlib.sha256(out2.read_bytes()).hexdigest())


if __name__ == "__main__":
    unittest.main()
