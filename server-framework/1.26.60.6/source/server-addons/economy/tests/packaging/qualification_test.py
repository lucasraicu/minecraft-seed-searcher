"""Automated packaging qualification test suite.

Validates real normalized and baseline bank fixtures, strict NBT parsing,
clean rebuild determinism across all 6 release deliverables, archive structure
safety, and specific-cause negative assertions.
"""
import copy
import hashlib
import importlib.util
import io
import json
import os
import re
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
import zipfile


def get_addon_root() -> Path:
    return Path(__file__).resolve().parents[2]


def load_packager(root: Path):
    for cand in [
        root / "tools" / "packaging" / "packager.py",
        root / "tools" / "packager.py",
        root / "packager.py",
    ]:
        if cand.is_file():
            spec = importlib.util.spec_from_file_location("packager", cand)
            if spec and spec.loader:
                mod = importlib.util.module_from_spec(spec)
                sys.modules["packager"] = mod
                spec.loader.exec_module(mod)
                return mod
    raise ImportError(f"Cannot find packager.py under {root}")


def load_codec(root: Path):
    for cand in [
        root / "tools" / "mcstructure" / "nbt_codec.py",
        root / "tools" / "packaging" / "nbt_codec.py",
        root / "nbt_codec.py",
    ]:
        if cand.is_file():
            spec = importlib.util.spec_from_file_location("nbt_codec", cand)
            if spec and spec.loader:
                mod = importlib.util.module_from_spec(spec)
                sys.modules["nbt_codec"] = mod
                spec.loader.exec_module(mod)
                return mod
    raise ImportError(f"Cannot find nbt_codec.py under {root}")


def serialize_nbt_root(codec, root_dict):
    return codec.NBTWriter().to_bytes("", root_dict)

def build_packages_helper(packager_mod, src_dir: Path, out_dir: Path):
    result = packager_mod.build_packages(src_dir)
    shutil.copytree(src_dir / "dist", out_dir, dirs_exist_ok=True)
    return result

def copy_addon_tree(src: Path, dst: Path):
    items = ["src", "economy_bp", "economy_rp", "tools", "config", "generated", "docs",
             "package.json", "package-lock.json", "tsconfig.json"]
    for item in items:
        sp = src / item
        dp = dst / item
        if sp.is_dir():
            shutil.copytree(sp, dp, ignore=shutil.ignore_patterns("__pycache__", ".git", "node_modules"))
        elif sp.is_file():
            dp.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(sp, dp)
    # A qualified addon is part of its versioned source/evidence tree. Preserve
    # that real evidence in the isolated copy instead of changing the generated
    # gate to false or weakening the packager when a native proof becomes true.
    assert dst.name == "economy" and dst.parent.name == "server-addons" and dst.parent.parent.name == "source"
    original_version, copied_version = src.parents[2], dst.parents[2]
    assert original_version.resolve() != copied_version.resolve()
    # Both open and closed gates validate the version's image registry. Preserve
    # the registry and its recipes together, including files referenced by profiles.
    shutil.copytree(original_version / "runtime", copied_version / "runtime",
                    ignore=shutil.ignore_patterns("__pycache__", "node_modules"))
    gate = (src / "src/runtime/bank_setup_evidence.ts").read_text()
    match = re.search(r'BANK_SETUP_NATIVE_EVIDENCE_SHA256="([a-f0-9]{64})"', gate)
    if match:
        receipts = original_version / "source/reviews/competitive-survival-2026-10-28"
        receipt = next(path for path in receipts.glob("RESULT_bank_setup_*.json")
                       if hashlib.sha256(path.read_bytes()).hexdigest() == match[1])
        result = json.loads(receipt.read_text())
        for name, expected in result["inputs"].items():
            original = (original_version / name).resolve()
            target = (copied_version / name).resolve()
            assert original.is_relative_to(original_version.resolve()) and target.is_relative_to(copied_version.resolve())
            assert hashlib.sha256(original.read_bytes()).hexdigest() == expected
            if target.exists():
                assert hashlib.sha256(target.read_bytes()).hexdigest() == expected
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(original, target)
        target = copied_version / receipt.relative_to(original_version)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(receipt, target)


class TestMCStructureValidation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = get_addon_root()
        cls.packager = load_packager(cls.root)
        cls.codec = load_codec(cls.root)

    def test_actual_normalized_bank_fixture(self):
        bank_path = self.root / "generated" / "bank.mcstructure"
        self.assertTrue(bank_path.is_file(), f"Missing {bank_path}")
        bank_bytes = bank_path.read_bytes()
        self.assertEqual(len(bank_bytes), self.packager.EXPECTED_BANK_SIZE)
        self.assertEqual(self.packager.compute_sha256(bank_bytes), self.packager.EXPECTED_BANK_SHA256)
        res = self.packager.validate_mcstructure_data(bank_bytes, base_dir=self.root)
        self.assertEqual(res["format_version"], 2)
        self.assertEqual(res["size"], self.packager.CANONICAL_DIMENSIONS)
        _, root = self.codec.NBTReader(bank_bytes, tolerant=False).parse_root(strict_eof=True)
        structure = root["structure"][1]
        layer_type, layers = structure["block_indices"][1]
        self.assertIn(layer_type, (9, 11))
        self.assertIn(len(layers), (1, 2))
        for layer in layers:
            idx_list = layer[1] if layer_type == 9 else layer
            self.assertEqual(len(idx_list), self.packager.CANONICAL_VOLUME)

    def test_actual_original_bank_strict_reject(self):
        orig_path = self.root / "economy_bp" / "structures" / "bank.mcstructure"
        self.assertTrue(orig_path.is_file(), "Original baseline bank fixture is required")
        orig_bytes = orig_path.read_bytes()
        self.assertEqual(len(orig_bytes), self.packager.EXPECTED_ORIGINAL_BANK_SIZE)
        self.assertEqual(self.packager.compute_sha256(orig_bytes), self.packager.EXPECTED_ORIGINAL_BANK_SHA256)
        with self.assertRaises(ValueError) as cm:
            self.packager.validate_mcstructure_data(orig_bytes, base_dir=self.root)
        self.assertIn("Invalid strict NBT", str(cm.exception))

    def test_strict_nbt_codec_invalid_cases(self):
        bank_path = self.root / "generated" / "bank.mcstructure"
        valid_bytes = bank_path.read_bytes()
        with self.assertRaises(ValueError) as cm:
            self.packager.validate_mcstructure_data(valid_bytes[:1000], base_dir=self.root)
        self.assertIn("Invalid strict NBT", str(cm.exception))
        with self.assertRaises(ValueError) as cm:
            self.packager.validate_mcstructure_data(valid_bytes + b"TRAILING_GARBAGE", base_dir=self.root)
        self.assertIn("Invalid strict NBT", str(cm.exception))
        with self.assertRaises(ValueError):
            self.packager.validate_mcstructure_data(b"", base_dir=self.root)

    def test_mutated_nbt_semantic_rejections(self):
        bank_path = self.root / "generated" / "bank.mcstructure"
        _, root = self.codec.NBTReader(bank_path.read_bytes(), tolerant=False).parse_root(strict_eof=True)
        r1 = copy.deepcopy(root)
        r1["format_version"] = (3, 99)
        with self.assertRaises(ValueError) as cm:
            self.packager.validate_mcstructure_data(serialize_nbt_root(self.codec, r1), base_dir=self.root)
        self.assertEqual(str(cm.exception), "format_version must equal 2")
        r2 = copy.deepcopy(root)
        r2["size"] = (9, (3, [33, 32, 999]))
        with self.assertRaises(ValueError) as cm:
            self.packager.validate_mcstructure_data(serialize_nbt_root(self.codec, r2), base_dir=self.root)
        self.assertEqual(str(cm.exception), "Incorrect structure dimensions")
        r3 = copy.deepcopy(root)
        r3["structure"][1]["palette"][1]["default"][1]["block_palette"] = (9, (10, []))
        with self.assertRaises(ValueError) as cm:
            self.packager.validate_mcstructure_data(serialize_nbt_root(self.codec, r3), base_dir=self.root)
        self.assertEqual(str(cm.exception), "Empty block_palette")
        r4 = copy.deepcopy(root)
        lt, layers = r4["structure"][1]["block_indices"][1]
        mutated_layers = []
        for l in layers:
            vals = list(l[1] if lt == 9 else l)
            vals[0] = -5
            mutated_layers.append((3, vals) if lt == 9 else vals)
        r4["structure"][1]["block_indices"] = (9, (lt, mutated_layers))
        with self.assertRaises(ValueError) as cm:
            self.packager.validate_mcstructure_data(serialize_nbt_root(self.codec, r4), base_dir=self.root)
        self.assertEqual(str(cm.exception), "Block index out of palette bounds")


class TestCandidateMetadata(unittest.TestCase):
    def test_candidate_deployment_and_entity_names(self):
        root = get_addon_root()
        qualification = json.loads((root / "generated/qualification.json").read_text())
        self.assertIs(qualification["live_deployment_approved"], False)
        language = (root / "economy_rp/texts/en_US.lang").read_text().splitlines()
        for entity in ("lottery_host", "bounty_host", "display_extractor"):
            prefix = f"entity.economy:{entity}.name="
            names = [row[len(prefix):] for row in language if row.startswith(prefix)]
            self.assertEqual(len(names), 1)
            self.assertTrue(names[0].strip())


class TestProvenanceAndQualification(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = get_addon_root()
        cls.packager = load_packager(cls.root)

    def test_actual_provenance_and_qualification(self):
        prov, bbytes = self.packager.load_and_verify_provenance(self.root)
        self.assertEqual(prov["candidate_sha256"], self.packager.EXPECTED_BANK_SHA256)
        self.assertEqual(prov["size"], self.packager.EXPECTED_BANK_SIZE)
        self.assertEqual(len(bbytes), self.packager.EXPECTED_BANK_SIZE)
        self.assertTrue(prov["runtime_load_verified"])
        qual = self.packager.load_and_verify_qualification(self.root)
        self.assertIn(qual["release_status"].lower(), ("candidate", "ready", "rc", "ga", "production", "release"))

    def test_provenance_validation_failures(self):
        with tempfile.TemporaryDirectory() as td:
            troot = Path(td)
            gen = troot / "generated"
            gen.mkdir(parents=True)
            shutil.copy2(self.root / "generated" / "bank.mcstructure", gen / "bank.mcstructure")
            orig_prov = json.loads((self.root / "generated" / "bank-provenance.json").read_text(encoding="utf-8"))
            bad_prov = dict(orig_prov)
            del bad_prov["runtime_load_verified"]
            (gen / "bank-provenance.json").write_text(json.dumps(bad_prov), encoding="utf-8")
            with self.assertRaises(ValueError) as cm:
                self.packager.load_and_verify_provenance(troot)
            self.assertIn("missing required field 'runtime_load_verified'", str(cm.exception))
            bad_prov2 = dict(orig_prov, runtime_load_verified=False)
            (gen / "bank-provenance.json").write_text(json.dumps(bad_prov2), encoding="utf-8")
            with self.assertRaises(ValueError) as cm:
                self.packager.load_and_verify_provenance(troot)
            self.assertIn("runtime_load_verified must be true", str(cm.exception))
            bad_prov3 = dict(orig_prov, candidate_sha256="0" * 64)
            (gen / "bank-provenance.json").write_text(json.dumps(bad_prov3), encoding="utf-8")
            with self.assertRaises(ValueError) as cm:
                self.packager.load_and_verify_provenance(troot)
            self.assertIn("Canonical bank SHA256 mismatch", str(cm.exception))

    def test_qualification_status_rules(self):
        with tempfile.TemporaryDirectory() as td:
            troot = Path(td)
            gen = troot / "generated"
            gen.mkdir(parents=True)
            q_ready_bad = {"release_status": "ready", "passed_checks": ["p1"], "remaining_checks": ["r1"]}
            (gen / "qualification.json").write_text(json.dumps(q_ready_bad), encoding="utf-8")
            with self.assertRaises(ValueError) as cm:
                self.packager.load_and_verify_qualification(troot)
            self.assertIn("requires remaining_checks to be empty", str(cm.exception))
            q_candidate = {"release_status": "candidate", "passed_checks": ["p1"], "remaining_checks": ["r1"]}
            (gen / "qualification.json").write_text(json.dumps(q_candidate), encoding="utf-8")
            res = self.packager.load_and_verify_qualification(troot)
            self.assertEqual(res["release_status"], "candidate")
            q_invalid = {"release_status": "invalid_xyz", "passed_checks": [], "remaining_checks": []}
            (gen / "qualification.json").write_text(json.dumps(q_invalid), encoding="utf-8")
            with self.assertRaises(ValueError) as cm:
                self.packager.load_and_verify_qualification(troot)
            self.assertIn("Invalid release_status", str(cm.exception))


class TestPackagingDeterminismAndSafety(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = get_addon_root()
        cls.packager = load_packager(cls.root)
        cls.tmp_dir = tempfile.TemporaryDirectory()
        cls.base_tmp = Path(cls.tmp_dir.name)
        cls.src1 = cls.base_tmp / "version1/source/server-addons/economy"
        cls.src2 = cls.base_tmp / "version2/source/server-addons/economy"
        copy_addon_tree(cls.root, cls.src1)
        copy_addon_tree(cls.root, cls.src2)
        cls.out1 = cls.base_tmp / "dist1"
        cls.out2 = cls.base_tmp / "dist2"
        cls.out1.mkdir()
        cls.out2.mkdir()
        build_packages_helper(cls.packager, cls.src1, cls.out1)
        build_packages_helper(cls.packager, cls.src2, cls.out2)
        cls.deliverables = [
            "Central_Bank_Economy.mcaddon",
            "economy_bp.mcpack",
            "economy_rp.mcpack",
            "Central_Bank_Economy_BDS.zip",
            "build-metadata.json",
            "SHA256SUMS",
        ]

    @classmethod
    def tearDownClass(cls):
        cls.tmp_dir.cleanup()

    def test_all_six_deliverables_byte_identical(self):
        for name in self.deliverables:
            p1 = self.out1 / name
            p2 = self.out2 / name
            self.assertTrue(p1.is_file(), f"Missing deliverable {name} in out1")
            self.assertTrue(p2.is_file(), f"Missing deliverable {name} in out2")
            b1 = p1.read_bytes()
            b2 = p2.read_bytes()
            self.assertEqual(hashlib.sha256(b1).hexdigest(), hashlib.sha256(b2).hexdigest(),
                             f"Non-deterministic deliverable: {name}")

    def test_bds_export_binding_and_only_empty_structure_distributed(self):
        with zipfile.ZipFile(self.out1 / 'Central_Bank_Economy_BDS.zip') as zf:
            runtime = 'behavior_packs/economy_bp/structures/economy/bank_empty.mcstructure'
            self.assertEqual(zf.read(runtime), zf.read('templates/bank-empty.mcstructure'))
            mcstructures = {n for n in zf.namelist() if n.endswith('.mcstructure')}
            self.assertIn(runtime, mcstructures)
            self.assertIn('templates/bank-empty.mcstructure', mcstructures)
            self.assertFalse(any(n.endswith('structures/bank.mcstructure') for n in mcstructures))
            for s in mcstructures:
                self.assertTrue(self.packager.is_approved_distributable_structure(s), f"Unapproved structure: {s}")
            entries = {n: zf.read(n) for n in zf.namelist()}
        entries['templates/bank-empty.mcstructure'] = b'occupied-or-stale-export'
        target = self.base_tmp / 'mismatched-export.zip'
        with zipfile.ZipFile(target, 'w') as zf:
            for name, data in entries.items():
                zf.writestr(name, data)
        with self.assertRaisesRegex(ValueError, 'Exported fresh template differs'):
            self.packager.validate_archive_structure(target, 'bds_zip')

    def test_sha256sums_integrity(self):
        sums_text = (self.out1 / "SHA256SUMS").read_text(encoding="utf-8")
        lines = [line.strip().split() for line in sums_text.strip().splitlines() if line.strip()]
        for sha, fname in lines:
            target = self.out1 / Path(fname).name
            self.assertTrue(target.is_file(), f"Target {fname} from SHA256SUMS missing")
            self.assertEqual(sha, hashlib.sha256(target.read_bytes()).hexdigest())

    def test_valid_archives_structure_pass(self):
        self.packager.validate_archive_structure(self.out1 / "Central_Bank_Economy.mcaddon", "mcaddon")
        self.packager.validate_archive_structure(self.out1 / "economy_bp.mcpack", "bp_mcpack")
        self.packager.validate_archive_structure(self.out1 / "economy_rp.mcpack", "rp_mcpack")
        self.packager.validate_archive_structure(self.out1 / "Central_Bank_Economy_BDS.zip", "bds_zip")

    def test_combat_structures_present_in_distribution_artifacts(self):
        with zipfile.ZipFile(self.out1 / "economy_bp.mcpack") as zf:
            bp_names = set(zf.namelist())
            self.assertIn("structures/economy/arena_colosseum.mcstructure", bp_names)
            self.assertFalse(any(name.endswith("bounty_board_monument.mcstructure") for name in bp_names))
        with zipfile.ZipFile(self.out1 / "Central_Bank_Economy_BDS.zip") as zf:
            bds_names = set(zf.namelist())
            self.assertIn("behavior_packs/economy_bp/structures/economy/arena_colosseum.mcstructure", bds_names)
            self.assertFalse(any(name.endswith("bounty_board_monument.mcstructure") for name in bds_names))

    def test_retired_bounty_monument_is_refused_but_preserved_for_rollback(self):
        for name in ("structures/bounty_board_monument.mcstructure",
                     "structures/economy/bounty_board_monument.mcstructure",
                     "structures/mystructure/bounty_board_monument.mcstructure",
                     "behavior_packs/economy_bp/structures/economy/bounty_board_monument.mcstructure"):
            self.assertFalse(self.packager.is_approved_distributable_structure(name), name)
        self.assertTrue(self.packager.is_approved_distributable_structure("structures/economy/lottery_final.mcstructure"))
        root = get_addon_root()
        self.assertFalse(list((root / "economy_bp").rglob("bounty_board_monument.mcstructure")))
        rollback = root.parents[1] / "structures" / "bounty_board_monument.mcstructure"
        self.assertEqual(hashlib.sha256(rollback.read_bytes()).hexdigest(),
                         "1d7727c9f8b585b35d169478338ba4c0c90e430d60c010513b1bc7240435ca81")


class TestNegativeMutations(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = get_addon_root()
        cls.packager = load_packager(cls.root)
        cls.tmp_dir = tempfile.TemporaryDirectory()
        cls.tpath = Path(cls.tmp_dir.name)
        cls.src = cls.tpath / "source/server-addons/economy"
        copy_addon_tree(cls.root, cls.src)
        cls.dist = cls.tpath / "dist"
        cls.dist.mkdir()
        build_packages_helper(cls.packager, cls.src, cls.dist)
        cls.base_addon = cls.dist / "Central_Bank_Economy.mcaddon"
        cls.packager.validate_archive_structure(cls.base_addon, "mcaddon")

    @classmethod
    def tearDownClass(cls):
        cls.tmp_dir.cleanup()

    def _repack_addon(self, bp_modifier=None, rp_modifier=None) -> Path:
        out_path = self.tpath / f"mutated_{os.urandom(4).hex()}.mcaddon"
        with zipfile.ZipFile(self.base_addon, "r") as z_in, zipfile.ZipFile(out_path, "w") as z_out:
            for item in z_in.infolist():
                data = z_in.read(item.filename)
                if "bp" in item.filename.lower() and bp_modifier:
                    data = self._modify_nested_mcpack(data, bp_modifier)
                elif "rp" in item.filename.lower() and rp_modifier:
                    data = self._modify_nested_mcpack(data, rp_modifier)
                zinfo = zipfile.ZipInfo(item.filename, date_time=(1980, 1, 1, 0, 0, 0))
                zinfo.compress_type = zipfile.ZIP_DEFLATED
                zinfo.external_attr = 0o100644 << 16
                z_out.writestr(zinfo, data)
        return out_path

    def _modify_nested_mcpack(self, pack_bytes: bytes, modifier) -> bytes:
        in_buf = io.BytesIO(pack_bytes)
        out_buf = io.BytesIO()
        with zipfile.ZipFile(in_buf, "r") as z_in, zipfile.ZipFile(out_buf, "w") as z_out:
            entries = {it.filename: z_in.read(it.filename) for it in z_in.infolist()}
            entries = modifier(entries)
            for fname, content in sorted(entries.items()):
                zi = zipfile.ZipInfo(fname, date_time=(1980, 1, 1, 0, 0, 0))
                zi.compress_type = zipfile.ZIP_DEFLATED
                zi.external_attr = 0o100644 << 16
                z_out.writestr(zi, content)
        return out_buf.getvalue()

    def test_tamper_bank_byte_nested_zip(self):
        def mod(entries):
            bank_key = "structures/economy/bank_empty.mcstructure"
            b = bytearray(entries[bank_key])
            b[100] = (b[100] + 1) % 256
            entries[bank_key] = bytes(b)
            return entries
        mutated = self._repack_addon(bp_modifier=mod)
        with self.assertRaises(ValueError) as cm:
            self.packager.validate_archive_structure(mutated, "mcaddon")
        self.assertIn("Nested BP bank SHA mismatch", str(cm.exception))

    def test_remove_rp_manifest(self):
        def mod(entries):
            entries.pop("manifest.json", None)
            return entries
        mutated = self._repack_addon(rp_modifier=mod)
        with self.assertRaises(ValueError) as cm:
            self.packager.validate_archive_structure(mutated, "mcaddon")
        self.assertIn("Nested RP missing manifest.json", str(cm.exception))

    def test_remove_bp_script(self):
        def mod(entries):
            entries.pop("scripts/main.js", None)
            return entries
        mutated = self._repack_addon(bp_modifier=mod)
        with self.assertRaises(ValueError) as cm:
            self.packager.validate_archive_structure(mutated, "mcaddon")
        self.assertIn("Nested BP missing scripts/main.js", str(cm.exception))

    def test_link_mismatch_bp_dependency_rp(self):
        def mod(entries):
            m = json.loads(entries["manifest.json"].decode("utf-8"))
            for dep in m.get("dependencies", []):
                if "uuid" in dep:
                    dep["uuid"] = "00000000-0000-0000-0000-000000000000"
            entries["manifest.json"] = json.dumps(m).encode("utf-8")
            return entries
        mutated = self._repack_addon(bp_modifier=mod)
        with self.assertRaises(ValueError) as cm:
            self.packager.validate_archive_structure(mutated, "mcaddon")
        self.assertIn("BP manifest does not declare dependency on RP UUID", str(cm.exception))

    def test_header_module_uuid_collision(self):
        def mod(entries):
            m = json.loads(entries["manifest.json"].decode("utf-8"))
            hdr_uuid = m["header"]["uuid"]
            m["modules"][0]["uuid"] = hdr_uuid
            entries["manifest.json"] = json.dumps(m).encode("utf-8")
            return entries
        mutated = self._repack_addon(bp_modifier=mod)
        with self.assertRaises(ValueError) as cm:
            self.packager.validate_archive_structure(mutated, "mcaddon")
        self.assertIn("module UUID duplicates header UUID", str(cm.exception))

    def test_duplicate_zip_entries(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("test.txt", b"hello")
            zf.writestr("test.txt", b"duplicate")
        buf.seek(0)
        with zipfile.ZipFile(buf, "r") as zf:
            with self.assertRaises(ValueError) as cm:
                self.packager.validate_zip_safety(zf, "archive.zip")
            self.assertIn("Duplicate entry paths detected", str(cm.exception))

    def test_zip_traversal(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("../traversal.txt", b"bad")
        buf.seek(0)
        with zipfile.ZipFile(buf, "r") as zf:
            with self.assertRaises(ValueError) as cm:
                self.packager.validate_zip_safety(zf, "archive.zip")
            self.assertIn("directory traversal '..'", str(cm.exception))

    def test_zip_symlink(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zi = zipfile.ZipInfo("symlink_entry", (1980, 1, 1, 0, 0, 0))
            zi.external_attr = 0o120777 << 16
            zf.writestr(zi, b"/etc/passwd")
        buf.seek(0)
        with zipfile.ZipFile(buf, "r") as zf:
            with self.assertRaises(ValueError) as cm:
                self.packager.validate_zip_safety(zf, "archive.zip")
            self.assertIn("symlink entry not permitted", str(cm.exception))

    def test_bad_crc(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("test.txt", b"original data")
        raw = bytearray(buf.getvalue())
        idx = raw.find(b"original data")
        if idx != -1:
            raw[idx] = ord("X")
        else:
            raw[-30] ^= 0xFF
        with zipfile.ZipFile(io.BytesIO(raw), "r") as zf:
            with self.assertRaises(ValueError) as cm:
                self.packager.validate_zip_safety(zf, "corrupt.zip")
            self.assertIn("CRC-32 check failed", str(cm.exception))

    def test_original_bank_forbidden(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("structures/bank.mcstructure", b"dummy")
        buf.seek(0)
        with zipfile.ZipFile(buf, "r") as zf:
            with self.assertRaises(ValueError) as cm:
                self.packager.validate_zip_safety(zf, "archive.zip")
            self.assertIn("original baseline bank must never be distributed", str(cm.exception))


class TestDistVerificationCli(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = get_addon_root()
        cls.packager = load_packager(cls.root)
        cls.tmp_dir = tempfile.TemporaryDirectory()
        cls.tpath = Path(cls.tmp_dir.name)
        cls.src = cls.tpath / "source/server-addons/economy"
        copy_addon_tree(cls.root, cls.src)
        cls.dist = cls.tpath / "dist"
        cls.dist.mkdir()
        build_packages_helper(cls.packager, cls.src, cls.dist)

    @classmethod
    def tearDownClass(cls):
        cls.tmp_dir.cleanup()

    def test_verify_dist_tamper_detected(self):
        verify_fn = lambda _: (self.packager.verify_dist_cli(self.src) is None)
        if verify_fn:
            self.assertTrue(verify_fn(self.dist))
        target = self.dist / "economy_bp.mcpack"
        orig_bytes = target.read_bytes()
        try:
            target.write_bytes(orig_bytes + b"\x00")
            (self.src / "dist" / target.name).write_bytes(target.read_bytes())
            if verify_fn:
                with self.assertRaises((ValueError, SystemExit)):
                    verify_fn(self.dist)
            sums = (self.dist / "SHA256SUMS").read_text(encoding="utf-8")
            matched = False
            for line in sums.strip().splitlines():
                sha, fn = line.strip().split()
                if Path(fn).name == target.name:
                    self.assertNotEqual(sha, hashlib.sha256(target.read_bytes()).hexdigest())
                    matched = True
            self.assertTrue(matched)
        finally:
            target.write_bytes(orig_bytes)
            (self.src / "dist" / target.name).write_bytes(orig_bytes)


# Include fresh-template regressions in the existing full qualification entrypoint.
from bank_template_test import TestFreshBankTemplate

if __name__ == '__main__':
    unittest.main()
