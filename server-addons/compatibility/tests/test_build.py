import io
import json
import os
import shutil
import sys
import tempfile
import unittest
import zipfile

compat_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if compat_dir not in sys.path:
    sys.path.insert(0, compat_dir)

import build
from build import (
    AmbiguousManifestError,
    BuilderError,
    HashMismatchError,
    TargetNotFoundError,
    TraversalError,
    UnsupportedOverlayError,
    build_overlays,
    compute_sha256,
    compute_bytes_sha256,
    write_deterministic_zip,
    write_deterministic_zip_bytes,
)


class TestCompatibilityLockAndVendorResolution(unittest.TestCase):
    """Verify lock metadata indexing and vendor overlay discovery on real repository files."""

    def test_real_lock_and_vendor_integrity(self):
        repo_root = os.path.dirname(os.path.dirname(compat_dir))
        lock_path = os.path.join(repo_root, "server-addons/economy/config/compatibility-lock.json")
        vendor_dir = os.path.join(compat_dir, "vendor")

        self.assertTrue(os.path.isfile(lock_path), f"Lock file missing at {lock_path}")
        self.assertTrue(os.path.isdir(vendor_dir), f"Vendor dir missing at {vendor_dir}")

        lock_data = build.load_lock_metadata(lock_path)
        by_file, by_uuid = build.index_lock_archives(lock_data)

        vendor_overlays = build.inspect_vendor_overlays(vendor_dir)
        self.assertIn("landclaim", vendor_overlays)
        self.assertIn("worldborder", vendor_overlays)
        self.assertIn("stalkers", vendor_overlays)

        # Expected mappings
        expected_mappings = {
            "landclaim": ("3a50d43c-7306-4b15-8e24-7f925e365105", "The land claim Addon[4.0.0].mcaddon"),
            "worldborder": ("3e821d0f-d902-4ea1-ab8b-1b85ac8e8eab", "BedrockWorldBorder_v410.mcaddon"),
            "stalkers": ("f3a8c21e-9b4d-4e7f-a1c6-8d2e5f704931", "Twixxel's Stalkers 3.0.1 by PnTMC [Add-on] - V26+.mcaddon"),
        }

        for v_name, (expected_uuid, expected_file) in expected_mappings.items():
            overlay = vendor_overlays[v_name]
            self.assertEqual(overlay["uuid"], expected_uuid)
            matches = by_uuid.get(expected_uuid, [])
            self.assertEqual(len(matches), 1, f"Expected exactly 1 match for {v_name} UUID {expected_uuid}")
            self.assertEqual(matches[0][0]["file"], expected_file)

            # Check that vendor overlay contains only manifest.json and scripts/
            for rel_file in overlay["files"].keys():
                self.assertTrue(
                    rel_file == "manifest.json" or rel_file.startswith("scripts/") or
                    (v_name == "advancements" and rel_file == "items/advancements_book.json"),
                    f"Unexpected file in vendor overlay {v_name}: {rel_file}",
                )


class TestCompatibilityOverlayBuilder(unittest.TestCase):
    def setUp(self):
        self.test_dir = tempfile.mkdtemp(prefix="agy_build_test_")
        self.packs_dir = os.path.join(self.test_dir, "original_packs")
        self.output_dir = os.path.join(self.test_dir, "output")
        self.vendor_dir = os.path.join(self.test_dir, "vendor")
        os.makedirs(self.packs_dir)
        os.makedirs(self.output_dir)
        os.makedirs(self.vendor_dir)

    def tearDown(self):
        shutil.rmtree(self.test_dir, ignore_errors=True)

    def _create_mock_vendor(self, name: str, uuid: str, script_content: str = "console.log('vendor');"):
        v_path = os.path.join(self.vendor_dir, name)
        os.makedirs(os.path.join(v_path, "scripts"), exist_ok=True)
        manifest_data = {
            "format_version": 2,
            "header": {
                "name": f"Mock {name}",
                "uuid": uuid,
                "version": [1, 0, 0],
                "min_engine_version": [1, 26, 0],
            },
            "modules": [
                {
                    "type": "script",
                    "uuid": "11111111-2222-3333-4444-555555555555",
                    "version": [1, 0, 0],
                    "entry": "scripts/main.js",
                    "language": "javascript",
                }
            ],
            "dependencies": [
                {"module_name": "@minecraft/server", "version": "2.11.0-beta"}
            ],
        }
        with open(os.path.join(v_path, "manifest.json"), "w", encoding="utf-8") as f:
            json.dump(manifest_data, f, indent=2)
        with open(os.path.join(v_path, "scripts", "main.js"), "w", encoding="utf-8") as f:
            f.write(script_content)
        return v_path

    def _create_mock_archive(self, filename: str, entries: dict) -> str:
        path = os.path.join(self.packs_dir, filename)
        write_deterministic_zip(path, entries)
        return path

    def _create_lock_file(self, archive_specs: list) -> str:
        lock_path = os.path.join(self.test_dir, "test-lock.json")
        archives = []
        for filename, manifests in archive_specs:
            arch_path = os.path.join(self.packs_dir, filename)
            sha = compute_sha256(arch_path)
            size = os.path.getsize(arch_path)
            archives.append({
                "file": filename,
                "size": size,
                "sha256": sha,
                "manifests": manifests,
            })
        lock_data = {
            "schema": 1,
            "target": {"bedrock": "26.52", "bds": "1.26.52.3"},
            "archives": archives,
        }
        with open(lock_path, "w", encoding="utf-8") as f:
            json.dump(lock_data, f, indent=2)
        return lock_path

    def test_directory_in_mcaddon_overlay_and_provenance(self):
        """Test standard directory-in-mcaddon layout, hash verification, and delta provenance."""
        uuid_bp = "3a50d43c-7306-4b15-8e24-7f925e365105"
        uuid_rp = "c99fc491-08bc-4c78-9fd3-378352949a2c"
        self._create_mock_vendor("landclaim", uuid_bp, "console.log('patched landclaim');")

        orig_bp_manifest = {
            "format_version": 2,
            "header": {"name": "Orig BP", "uuid": uuid_bp, "version": [4, 0, 0]},
            "modules": [{"type": "script", "uuid": "aaa", "version": [4, 0, 0], "entry": "scripts/main.js"}],
        }
        orig_rp_manifest = {
            "format_version": 2,
            "header": {"name": "Orig RP", "uuid": uuid_rp, "version": [4, 0, 0]},
            "modules": [{"type": "resources", "uuid": "bbb", "version": [4, 0, 0]}],
        }

        untouched_asset_bytes = b"TEXTURE_DATA_PNG_BYTES_12345"
        orig_entries = {
            "The land claim Addon[4.0.0] BP/manifest.json": json.dumps(orig_bp_manifest).encode("utf-8"),
            "The land claim Addon[4.0.0] BP/scripts/main.js": b"console.log('original unpatched');",
            "The land claim Addon[4.0.0] BP/entities/claim.json": b"ENTITY_DEFINITION_DATA",
            "The land claim Addon[4.0.0] RP/manifest.json": json.dumps(orig_rp_manifest).encode("utf-8"),
            "The land claim Addon[4.0.0] RP/textures/icon.png": untouched_asset_bytes,
        }
        arch_filename = "The land claim Addon[4.0.0].mcaddon"
        self._create_mock_archive(arch_filename, orig_entries)

        lock_path = self._create_lock_file([
            (
                arch_filename,
                [
                    {
                        "origin": f"{arch_filename}!The land claim Addon[4.0.0] BP/manifest.json",
                        "header": {"uuid": uuid_bp},
                    },
                    {
                        "origin": f"{arch_filename}!The land claim Addon[4.0.0] RP/manifest.json",
                        "header": {"uuid": uuid_rp},
                    },
                ],
            )
        ])

        orig_sha_before = compute_sha256(os.path.join(self.packs_dir, arch_filename))

        # Run builder
        res = build_overlays(
            packs_dir=self.packs_dir,
            output_dir=self.output_dir,
            vendor_dir=self.vendor_dir,
            lock_file=lock_path,
        )

        self.assertEqual(res["status"], "SUCCESS")
        self.assertEqual(res["targets_count"], 1)

        # 1. Verify original archive was NEVER mutated
        orig_sha_after = compute_sha256(os.path.join(self.packs_dir, arch_filename))
        self.assertEqual(orig_sha_before, orig_sha_after, "Original archive was modified!")

        # 2. Verify candidate output archive
        candidate_path = os.path.join(self.output_dir, arch_filename)
        self.assertTrue(os.path.isfile(candidate_path))

        with zipfile.ZipFile(candidate_path, "r") as zf:
            # Manifest was replaced
            overlaid_manifest = json.loads(zf.read("The land claim Addon[4.0.0] BP/manifest.json").decode("utf-8"))
            self.assertEqual(overlaid_manifest["dependencies"][0]["version"], "2.11.0-beta")

            # Script was replaced
            overlaid_script = zf.read("The land claim Addon[4.0.0] BP/scripts/main.js").decode("utf-8")
            self.assertEqual(overlaid_script, "console.log('patched landclaim');")

            # Untouched RP and BP assets were preserved byte-for-byte!
            self.assertEqual(zf.read("The land claim Addon[4.0.0] RP/textures/icon.png"), untouched_asset_bytes)
            self.assertEqual(zf.read("The land claim Addon[4.0.0] BP/entities/claim.json"), b"ENTITY_DEFINITION_DATA")

        # 3. Verify provenance manifest
        prov_path = os.path.join(self.output_dir, "delta-provenance-manifest.json")
        self.assertTrue(os.path.isfile(prov_path))
        with open(prov_path, "r", encoding="utf-8") as f:
            prov = json.load(f)

        self.assertEqual(prov["runtime_status"], "CANDIDATE_UNQUALIFIED")
        self.assertIn("landclaim", prov["source_overlays"])
        self.assertEqual(len(prov["targets"]), 1)
        target_info = prov["targets"][0]
        self.assertEqual(target_info["layout"], "directory-in-mcaddon")
        self.assertEqual(target_info["candidate_archive"]["sha256"], compute_sha256(candidate_path))
        self.assertEqual(target_info["delta"]["unrelated_files_preserved_count"], 3)

    def test_nested_mcpack_layout(self):
        """Test nested .mcpack inside .mcaddon outer archive layout."""
        uuid_bp = "3e821d0f-d902-4ea1-ab8b-1b85ac8e8eab"
        self._create_mock_vendor("worldborder", uuid_bp, "console.log('nested worldborder patch');")

        bp_manifest = {
            "format_version": 2,
            "header": {"name": "Nested BP", "uuid": uuid_bp, "version": [4, 1, 0]},
            "modules": [{"type": "script", "uuid": "ccc", "version": [4, 1, 0], "entry": "scripts/main.js"}],
        }
        nested_bp_entries = {
            "manifest.json": json.dumps(bp_manifest).encode("utf-8"),
            "scripts/main.js": b"console.log('old nested');",
            "entities/border_wall.json": b"BORDER_WALL_DATA",
        }
        nested_bp_bytes = write_deterministic_zip_bytes(nested_bp_entries)

        nested_rp_bytes = b"DUMMY_RP_MCPACK_BINARY_BYTES_12345"

        outer_entries = {
            "worldborder_bp.mcpack": nested_bp_bytes,
            "worldborder_rp.mcpack": nested_rp_bytes,
            "pack_icon.png": b"OUTER_ICON_PNG_BYTES",
        }
        arch_filename = "BedrockWorldBorder_v410.mcaddon"
        self._create_mock_archive(arch_filename, outer_entries)

        lock_path = self._create_lock_file([
            (
                arch_filename,
                [
                    {
                        "origin": f"{arch_filename}!worldborder_bp.mcpack!manifest.json",
                        "header": {"uuid": uuid_bp},
                    }
                ],
            )
        ])

        # Run builder
        res = build_overlays(
            packs_dir=self.packs_dir,
            output_dir=self.output_dir,
            vendor_dir=self.vendor_dir,
            lock_file=lock_path,
        )

        self.assertEqual(res["status"], "SUCCESS")
        candidate_path = os.path.join(self.output_dir, arch_filename)

        with zipfile.ZipFile(candidate_path, "r") as outer_zf:
            # Verify outer untouched entries are preserved
            self.assertEqual(outer_zf.read("worldborder_rp.mcpack"), nested_rp_bytes)
            self.assertEqual(outer_zf.read("pack_icon.png"), b"OUTER_ICON_PNG_BYTES")

            # Read overlaid nested .mcpack
            new_nested_bytes = outer_zf.read("worldborder_bp.mcpack")
            with zipfile.ZipFile(io.BytesIO(new_nested_bytes), "r") as inner_zf:
                inner_script = inner_zf.read("scripts/main.js").decode("utf-8")
                self.assertEqual(inner_script, "console.log('nested worldborder patch');")
                self.assertEqual(inner_zf.read("entities/border_wall.json"), b"BORDER_WALL_DATA")

        # Verify provenance recorded nested layout
        with open(res["provenance_manifest"], "r", encoding="utf-8") as f:
            prov = json.load(f)
        self.assertEqual(prov["targets"][0]["layout"], "nested-mcpack")
        self.assertEqual(prov["targets"][0]["delta"]["nested_archive_entry"], "worldborder_bp.mcpack")

    def test_direct_pack_layout(self):
        """Test root direct .mcpack layout."""
        uuid_bp = "f3a8c21e-9b4d-4e7f-a1c6-8d2e5f704931"
        self._create_mock_vendor("stalkers", uuid_bp, "console.log('direct stalkers patch');")

        bp_manifest = {
            "format_version": 2,
            "header": {"name": "Direct Stalkers", "uuid": uuid_bp, "version": [3, 0, 1]},
            "modules": [{"type": "script", "uuid": "ddd", "version": [3, 0, 1], "entry": "scripts/main.js"}],
        }
        entries = {
            "manifest.json": json.dumps(bp_manifest).encode("utf-8"),
            "scripts/main.js": b"console.log('old direct');",
            "entities/stalker.json": b"STALKER_ENTITY_DATA",
        }
        arch_filename = "Twixxel's Stalkers 3.0.1 by PnTMC [Add-on] - V26+.mcaddon"
        self._create_mock_archive(arch_filename, entries)

        lock_path = self._create_lock_file([
            (
                arch_filename,
                [{"origin": f"{arch_filename}!manifest.json", "header": {"uuid": uuid_bp}}],
            )
        ])

        res = build_overlays(
            packs_dir=self.packs_dir,
            output_dir=self.output_dir,
            vendor_dir=self.vendor_dir,
            lock_file=lock_path,
        )
        self.assertEqual(res["status"], "SUCCESS")
        candidate_path = os.path.join(self.output_dir, arch_filename)

        with zipfile.ZipFile(candidate_path, "r") as zf:
            self.assertEqual(zf.read("scripts/main.js").decode("utf-8"), "console.log('direct stalkers patch');")
            self.assertEqual(zf.read("entities/stalker.json"), b"STALKER_ENTITY_DATA")

        with open(res["provenance_manifest"], "r", encoding="utf-8") as f:
            prov = json.load(f)
        self.assertEqual(prov["targets"][0]["layout"], "direct-pack")

    def test_preserved_untouched_files_fidelity(self):
        """Verify 100% byte fidelity for arbitrary payload assets across deep hierarchies."""
        uuid_bp = "3a50d43c-7306-4b15-8e24-7f925e365105"
        self._create_mock_vendor("landclaim", uuid_bp)

        bp_manifest = {
            "format_version": 2,
            "header": {"name": "BP", "uuid": uuid_bp, "version": [4, 0, 0]},
            "modules": [{"type": "script", "uuid": "aaa", "entry": "scripts/main.js"}],
        }

        # Create distinct test payloads
        payload_rp_tex = os.urandom(16384)
        payload_rp_sound = os.urandom(8192)
        payload_bp_loot = b'{"pools": [{"rolls": 1}]}'
        payload_bp_recipe = b'{"type": "crafting_shaped"}'

        entries = {
            "BP/manifest.json": json.dumps(bp_manifest).encode("utf-8"),
            "BP/scripts/main.js": b"old",
            "BP/loot_tables/chests/simple.json": payload_bp_loot,
            "BP/recipes/claim_block.json": payload_bp_recipe,
            "RP/manifest.json": json.dumps({"format_version": 2, "header": {"uuid": "rp-1"}}).encode("utf-8"),
            "RP/textures/blocks/claim.png": payload_rp_tex,
            "RP/sounds/claim/chime.ogg": payload_rp_sound,
        }
        arch_filename = "The land claim Addon[4.0.0].mcaddon"
        self._create_mock_archive(arch_filename, entries)

        lock_path = self._create_lock_file([
            (arch_filename, [{"header": {"uuid": uuid_bp}}])
        ])

        build_overlays(self.packs_dir, self.output_dir, self.vendor_dir, lock_path)
        candidate_path = os.path.join(self.output_dir, arch_filename)

        with zipfile.ZipFile(candidate_path, "r") as zf:
            self.assertEqual(zf.read("BP/loot_tables/chests/simple.json"), payload_bp_loot)
            self.assertEqual(zf.read("BP/recipes/claim_block.json"), payload_bp_recipe)
            self.assertEqual(zf.read("RP/textures/blocks/claim.png"), payload_rp_tex)
            self.assertEqual(zf.read("RP/sounds/claim/chime.ogg"), payload_rp_sound)

    def test_bad_hash_rejection(self):
        """Reject archive when original SHA256 does not match lock metadata."""
        uuid_bp = "3a50d43c-7306-4b15-8e24-7f925e365105"
        self._create_mock_vendor("landclaim", uuid_bp)

        arch_filename = "The land claim Addon[4.0.0].mcaddon"
        self._create_mock_archive(arch_filename, {"manifest.json": b"{}"})

        # Create lock file with an intentionally wrong SHA
        lock_path = os.path.join(self.test_dir, "bad-hash-lock.json")
        lock_data = {
            "schema": 1,
            "archives": [
                {
                    "file": arch_filename,
                    "sha256": "0000000000000000000000000000000000000000000000000000000000000000",
                    "manifests": [{"header": {"uuid": uuid_bp}}],
                }
            ],
        }
        with open(lock_path, "w", encoding="utf-8") as f:
            json.dump(lock_data, f)

        with self.assertRaises(HashMismatchError) as ctx:
            build_overlays(
                packs_dir=self.packs_dir,
                output_dir=self.output_dir,
                vendor_dir=self.vendor_dir,
                lock_file=lock_path,
            )
        self.assertIn("SHA256 mismatch", str(ctx.exception))

    def test_deterministic_reruns(self):
        """Verify byte-for-byte identical output ZIP archives on deterministic reruns."""
        uuid_bp = "3a50d43c-7306-4b15-8e24-7f925e365105"
        self._create_mock_vendor("landclaim", uuid_bp, "console.log('deterministic rerun');")

        bp_manifest = {
            "format_version": 2,
            "header": {"name": "BP", "uuid": uuid_bp, "version": [1, 0, 0]},
            "modules": [{"type": "script", "uuid": "aaa", "version": [1, 0, 0], "entry": "scripts/main.js"}],
        }
        entries = {
            "Pack_BP/manifest.json": json.dumps(bp_manifest).encode("utf-8"),
            "Pack_BP/scripts/main.js": b"old",
            "Pack_RP/texture_b.png": b"BBBB",
            "Pack_RP/texture_a.png": b"AAAA",
            "Pack_RP/texture_c.png": b"CCCC",
        }
        arch_filename = "The land claim Addon[4.0.0].mcaddon"
        self._create_mock_archive(arch_filename, entries)

        lock_path = self._create_lock_file([
            (arch_filename, [{"origin": f"{arch_filename}!Pack_BP/manifest.json", "header": {"uuid": uuid_bp}}])
        ])

        out1 = os.path.join(self.test_dir, "out1")
        out2 = os.path.join(self.test_dir, "out2")

        build_overlays(self.packs_dir, out1, self.vendor_dir, lock_path)
        build_overlays(self.packs_dir, out2, self.vendor_dir, lock_path)

        f1 = os.path.join(out1, arch_filename)
        f2 = os.path.join(out2, arch_filename)

        sha1 = compute_sha256(f1)
        sha2 = compute_sha256(f2)
        self.assertEqual(sha1, sha2, "Reruns produced different archive hashes!")

        with open(f1, "rb") as fp1, open(f2, "rb") as fp2:
            self.assertEqual(fp1.read(), fp2.read(), "Archive bytes differ across runs!")

    def test_traversal_rejection_in_archive(self):
        """Reject archive containing path traversal entries."""
        uuid_bp = "3a50d43c-7306-4b15-8e24-7f925e365105"
        self._create_mock_vendor("landclaim", uuid_bp)

        arch_filename = "The land claim Addon[4.0.0].mcaddon"
        path = os.path.join(self.packs_dir, arch_filename)

        # Create zip with malicious traversal entry
        with zipfile.ZipFile(path, "w") as zf:
            zf.writestr("manifest.json", json.dumps({"header": {"uuid": uuid_bp}}))
            zf.writestr("../evil.txt", b"EVIL")

        lock_path = self._create_lock_file([
            (arch_filename, [{"header": {"uuid": uuid_bp}}])
        ])

        with self.assertRaises(TraversalError):
            build_overlays(self.packs_dir, self.output_dir, self.vendor_dir, lock_path)

    def test_traversal_rejection_in_nested_archive(self):
        """Reject archive where a nested .mcpack contains traversal."""
        uuid_bp = "3a50d43c-7306-4b15-8e24-7f925e365105"
        self._create_mock_vendor("landclaim", uuid_bp)

        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as nzf:
            nzf.writestr("manifest.json", json.dumps({"header": {"uuid": uuid_bp}}))
            nzf.writestr("../escaped.txt", b"EVIL_NESTED")
        nested_bytes = buf.getvalue()

        arch_filename = "The land claim Addon[4.0.0].mcaddon"
        path = os.path.join(self.packs_dir, arch_filename)
        with zipfile.ZipFile(path, "w") as zf:
            zf.writestr("nested.mcpack", nested_bytes)

        lock_path = self._create_lock_file([
            (arch_filename, [{"header": {"uuid": uuid_bp}}])
        ])

        with self.assertRaises(TraversalError):
            build_overlays(self.packs_dir, self.output_dir, self.vendor_dir, lock_path)

    def test_traversal_rejection_in_vendor(self):
        """Reject vendor overlay directory containing path traversal."""
        uuid_bp = "3a50d43c-7306-4b15-8e24-7f925e365105"
        self._create_mock_vendor("landclaim", uuid_bp)

        with self.assertRaises(TraversalError):
            build.validate_path_safety("../evil.js")
        with self.assertRaises(TraversalError):
            build.validate_path_safety("/absolute/path.js")
        with self.assertRaises(TraversalError):
            build.validate_path_safety("scripts/../../escape.js")
        with self.assertRaises(TraversalError):
            build.validate_path_safety("C:/windows/system32.dll")
        with self.assertRaises(TraversalError):
            build.validate_path_safety("scripts/\x00evil.js")

    def test_unsupported_overlay_files_rejection(self):
        """Reject vendor overlay containing files outside manifest.json and scripts/."""
        uuid_bp = "3a50d43c-7306-4b15-8e24-7f925e365105"
        v_path = self._create_mock_vendor("landclaim", uuid_bp)

        with open(os.path.join(v_path, "unauthorized_asset.png"), "wb") as f:
            f.write(b"PNG")

        with self.assertRaises(UnsupportedOverlayError) as ctx:
            build.inspect_vendor_overlays(self.vendor_dir)
        self.assertIn("unsupported file", str(ctx.exception))

    def test_duplicate_ambiguous_manifests_rejection(self):
        """Reject archive containing multiple manifests with identical target UUID."""
        uuid_bp = "3a50d43c-7306-4b15-8e24-7f925e365105"
        self._create_mock_vendor("landclaim", uuid_bp)

        manifest_data = json.dumps({
            "format_version": 2,
            "header": {"uuid": uuid_bp},
            "modules": [{"type": "script", "entry": "scripts/main.js"}],
        }).encode("utf-8")

        entries = {
            "Pack_A/manifest.json": manifest_data,
            "Pack_B/manifest.json": manifest_data,
        }
        arch_filename = "The land claim Addon[4.0.0].mcaddon"
        self._create_mock_archive(arch_filename, entries)

        lock_path = self._create_lock_file([
            (arch_filename, [{"header": {"uuid": uuid_bp}}])
        ])

        with self.assertRaises(AmbiguousManifestError) as ctx:
            build_overlays(self.packs_dir, self.output_dir, self.vendor_dir, lock_path)
        self.assertIn("Ambiguous target", str(ctx.exception))

    def test_duplicate_vendor_overlay_uuids_rejection(self):
        """Reject vendor directory if two vendor overlays declare the same UUID."""
        shared_uuid = "3a50d43c-7306-4b15-8e24-7f925e365105"
        self._create_mock_vendor("landclaim_a", shared_uuid)
        self._create_mock_vendor("landclaim_b", shared_uuid)

        with self.assertRaises(AmbiguousManifestError) as ctx:
            build.inspect_vendor_overlays(self.vendor_dir)
        self.assertIn("Duplicate vendor overlay UUID", str(ctx.exception))

    def test_resource_pack_target_rejection(self):
        """Reject overlay if the target UUID points to a Resource Pack instead of Behavior Pack."""
        uuid_rp = "c99fc491-08bc-4c78-9fd3-378352949a2c"
        self._create_mock_vendor("landclaim", uuid_rp)

        rp_manifest = {
            "format_version": 2,
            "header": {"name": "RP", "uuid": uuid_rp, "version": [1, 0, 0]},
            "modules": [{"type": "resources", "uuid": "rrr", "version": [1, 0, 0]}],
        }
        arch_filename = "The land claim Addon[4.0.0].mcaddon"
        self._create_mock_archive(arch_filename, {"manifest.json": json.dumps(rp_manifest).encode("utf-8")})

        lock_path = self._create_lock_file([
            (arch_filename, [{"header": {"uuid": uuid_rp}}])
        ])

        with self.assertRaises(UnsupportedOverlayError) as ctx:
            build_overlays(self.packs_dir, self.output_dir, self.vendor_dir, lock_path)
        self.assertIn("Resource Pack", str(ctx.exception))

    def test_output_dir_equals_packs_dir_rejection(self):
        """Reject build if output_dir is identical to packs_dir."""
        with self.assertRaises(BuilderError) as ctx:
            build_overlays(self.packs_dir, self.packs_dir, self.vendor_dir, "fake-lock.json")
        self.assertIn("cannot be identical", str(ctx.exception))

    def test_malformed_archive_manifest_json_rejection(self):
        """Reject build if manifest inside archive is corrupted/invalid JSON."""
        uuid_bp = "3a50d43c-7306-4b15-8e24-7f925e365105"
        self._create_mock_vendor("landclaim", uuid_bp)

        arch_filename = "The land claim Addon[4.0.0].mcaddon"
        self._create_mock_archive(arch_filename, {"manifest.json": b"NOT_VALID_JSON{{{"})

        lock_path = self._create_lock_file([
            (arch_filename, [{"header": {"uuid": uuid_bp}}])
        ])

        with self.assertRaises(BuilderError) as ctx:
            build_overlays(self.packs_dir, self.output_dir, self.vendor_dir, lock_path)
        self.assertIn("Malformed manifest JSON", str(ctx.exception))

    def test_missing_archive_in_packs_dir_rejection(self):
        """Reject build with clear error if original archive is missing from packs_dir."""
        uuid_bp = "3a50d43c-7306-4b15-8e24-7f925e365105"
        self._create_mock_vendor("landclaim", uuid_bp)

        arch_filename = "The land claim Addon[4.0.0].mcaddon"
        lock_path = os.path.join(self.test_dir, "missing-arch-lock.json")
        lock_data = {
            "schema": 1,
            "archives": [
                {
                    "file": arch_filename,
                    "sha256": "abcdef123456",
                    "manifests": [{"header": {"uuid": uuid_bp}}],
                }
            ],
        }
        with open(lock_path, "w", encoding="utf-8") as f:
            json.dump(lock_data, f)

        with self.assertRaises(FileNotFoundError) as ctx:
            build_overlays(self.packs_dir, self.output_dir, self.vendor_dir, lock_path)
        self.assertIn("not found in packs directory", str(ctx.exception))

    def test_copy_untouched_archives_flag(self):
        """Test optional copying of non-overlaid locked archives with hash check."""
        uuid_bp = "3a50d43c-7306-4b15-8e24-7f925e365105"
        self._create_mock_vendor("landclaim", uuid_bp)

        # Target archive
        arch_landclaim = "The land claim Addon[4.0.0].mcaddon"
        self._create_mock_archive(arch_landclaim, {
            "manifest.json": json.dumps({
                "header": {"uuid": uuid_bp},
                "modules": [{"type": "script", "entry": "scripts/main.js"}],
            }).encode("utf-8")
        })

        # Untouched archive (e.g. Brewing Potion Guide)
        arch_untouched = "Brewing Potion Guide 1.5.0.mcpack"
        self._create_mock_archive(arch_untouched, {
            "manifest.json": json.dumps({"header": {"uuid": "other-uuid-999"}}).encode("utf-8")
        })

        lock_path = self._create_lock_file([
            (arch_landclaim, [{"header": {"uuid": uuid_bp}}]),
            (arch_untouched, [{"header": {"uuid": "other-uuid-999"}}]),
        ])

        res = build_overlays(
            packs_dir=self.packs_dir,
            output_dir=self.output_dir,
            vendor_dir=self.vendor_dir,
            lock_file=lock_path,
            copy_untouched=True,
        )

        self.assertEqual(res["status"], "SUCCESS")
        self.assertTrue(os.path.isfile(os.path.join(self.output_dir, arch_landclaim)))
        self.assertTrue(os.path.isfile(os.path.join(self.output_dir, arch_untouched)))
        # Untouched copy has exact same SHA
        orig_sha = compute_sha256(os.path.join(self.packs_dir, arch_untouched))
        copy_sha = compute_sha256(os.path.join(self.output_dir, arch_untouched))
        self.assertEqual(orig_sha, copy_sha)

    def test_cli_execution(self):
        """Test CLI main entry point."""
        uuid_bp = "3a50d43c-7306-4b15-8e24-7f925e365105"
        self._create_mock_vendor("landclaim", uuid_bp)

        bp_manifest = {
            "format_version": 2,
            "header": {"name": "BP", "uuid": uuid_bp, "version": [1, 0, 0]},
            "modules": [{"type": "script", "uuid": "aaa", "entry": "scripts/main.js"}],
        }
        arch_filename = "The land claim Addon[4.0.0].mcaddon"
        self._create_mock_archive(arch_filename, {"manifest.json": json.dumps(bp_manifest).encode("utf-8")})

        lock_path = self._create_lock_file([
            (arch_filename, [{"header": {"uuid": uuid_bp}}])
        ])

        # Run via CLI
        code = build.main([
            "--packs-dir", self.packs_dir,
            "--output-dir", self.output_dir,
            "--vendor-dir", self.vendor_dir,
            "--lock-file", lock_path,
        ])
        self.assertEqual(code, 0)
        self.assertTrue(os.path.isfile(os.path.join(self.output_dir, arch_filename)))


if __name__ == "__main__":
    unittest.main()
