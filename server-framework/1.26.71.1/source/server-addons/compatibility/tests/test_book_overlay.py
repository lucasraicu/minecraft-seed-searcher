import io
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from build import (
    BuilderError,
    TargetNotFoundError,
    UnsupportedOverlayError,
    build_overlays,
    compute_sha256,
    inspect_vendor_overlays,
    overlay_archive_data,
    write_deterministic_zip,
    write_deterministic_zip_bytes,
)

AUTHORED_BOOK_JSON = {
    "format_version": "1.21.40",
    "minecraft:item": {
        "description": {
            "identifier": "ba:advancements_book",
            "menu_category": {"category": "items"},
        },
        "components": {
            "minecraft:hand_equipped": False,
            "minecraft:display_name": {"value": "item.ba:advancements_book.name"},
            "minecraft:icon": "advancements_book",
            "minecraft:max_stack_size": 1,
            "minecraft:interact_button": True,
        },
    },
}

OLD_BOOK_JSON = {
    "format_version": "1.21.40",
    "minecraft:item": {
        "description": {
            "identifier": "ba:advancements_book",
            "menu_category": {"category": "items"},
        },
        "components": {
            "minecraft:hand_equipped": False,
            "minecraft:display_name": {"value": "item.ba:advancements_book.name"},
            "minecraft:icon": "advancements_book",
            "minecraft:max_stack_size": 1,
            "minecraft:interact_button": False,
        },
    },
}

ADVANCEMENTS_UUID = "b8e4f9c2-3d6a-4f85-9c2e-7a4b8d1f6e9c"


class BookOverlayTests(unittest.TestCase):
    def inspect(self, vendor, item_path):
        with tempfile.TemporaryDirectory() as root:
            pack = Path(root) / vendor
            (pack / item_path).parent.mkdir(parents=True)
            (pack / "manifest.json").write_text(json.dumps({"header": {"uuid": "test-pack"}}))
            (pack / item_path).write_text("{}")
            return inspect_vendor_overlays(root)

    def test_dedicated_advancements_book_overlay_is_allowed(self):
        result = self.inspect("advancements", "items/advancements_book.json")
        self.assertIn("items/advancements_book.json", result["advancements"]["files"])

    def test_advancement_lectern_loot_keeps_the_block_without_reissuing_a_book(self):
        loot_path = "loot_tables/blocks/advancement_lectern.json"
        overlay = Path(__file__).resolve().parents[1] / "vendor/advancements" / loot_path
        payload = json.loads(overlay.read_text())
        self.assertEqual(
            [item["name"] for pool in payload["pools"] for item in pool["entries"]],
            ["minecraft:lectern"],
        )
        self.assertIn(loot_path, self.inspect("advancements", loot_path)["advancements"]["files"])
        with self.assertRaises(UnsupportedOverlayError):
            self.inspect("worldborder", loot_path)
        with self.assertRaises(UnsupportedOverlayError):
            self.inspect("advancements", "loot_tables/blocks/another_block.json")

    def test_other_item_assets_are_still_rejected(self):
        with self.assertRaises(UnsupportedOverlayError):
            self.inspect("advancements", "items/another_item.json")

    def test_exception_does_not_allow_items_in_other_vendors(self):
        with self.assertRaises(UnsupportedOverlayError):
            self.inspect("worldborder", "items/advancements_book.json")

    def test_overlay_archive_data_rejects_unauthorized_vendor_or_item(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            orig_zip = os.path.join(tmpdir, "pack.zip")
            manifest_bytes = json.dumps({
                "format_version": 2,
                "header": {"uuid": ADVANCEMENTS_UUID},
                "modules": [{"type": "script"}],
            }).encode("utf-8")
            write_deterministic_zip(orig_zip, {"manifest.json": manifest_bytes})

            # Advancements book item with wrong vendor name
            with self.assertRaises(UnsupportedOverlayError):
                overlay_archive_data(
                    orig_zip,
                    ADVANCEMENTS_UUID,
                    {
                        "name": "worldborder",
                        "uuid": ADVANCEMENTS_UUID,
                        "manifest_bytes": manifest_bytes,
                        "files": {
                            "manifest.json": manifest_bytes,
                            "items/advancements_book.json": b"{}",
                        },
                    },
                )

            # Advancements vendor with unknown non-script item
            with self.assertRaises(UnsupportedOverlayError):
                overlay_archive_data(
                    orig_zip,
                    ADVANCEMENTS_UUID,
                    {
                        "name": "advancements",
                        "uuid": ADVANCEMENTS_UUID,
                        "manifest_bytes": manifest_bytes,
                        "files": {
                            "manifest.json": manifest_bytes,
                            "items/custom_wand.json": b"{}",
                        },
                    },
                )

            # Unauthorized texture asset
            with self.assertRaises(UnsupportedOverlayError):
                overlay_archive_data(
                    orig_zip,
                    ADVANCEMENTS_UUID,
                    {
                        "name": "advancements",
                        "uuid": ADVANCEMENTS_UUID,
                        "manifest_bytes": manifest_bytes,
                        "files": {
                            "manifest.json": manifest_bytes,
                            "textures/item.png": b"PNG",
                        },
                    },
                )


class BookOverlayPackagingIntegrationTests(unittest.TestCase):
    def setUp(self):
        self.test_dir = tempfile.mkdtemp(prefix="book_overlay_test_")
        self.packs_dir = os.path.join(self.test_dir, "packs")
        self.output_dir = os.path.join(self.test_dir, "output")
        self.vendor_dir = os.path.join(self.test_dir, "vendor")
        os.makedirs(self.packs_dir)
        os.makedirs(self.output_dir)
        os.makedirs(self.vendor_dir)

    def tearDown(self):
        shutil.rmtree(self.test_dir, ignore_errors=True)

    def _setup_advancements_vendor(self, book_json_dict=AUTHORED_BOOK_JSON):
        v_path = os.path.join(self.vendor_dir, "advancements")
        os.makedirs(os.path.join(v_path, "scripts"), exist_ok=True)
        os.makedirs(os.path.join(v_path, "items"), exist_ok=True)

        manifest_data = {
            "format_version": 2,
            "header": {
                "name": "BedrockAdvancements",
                "uuid": ADVANCEMENTS_UUID,
                "version": [2, 0, 6],
                "min_engine_version": [1, 26, 0],
            },
            "modules": [
                {
                    "type": "script",
                    "uuid": "d9f5a6b3-8e2c-4d71-b3f8-9c5e7a2d4f8b",
                    "version": [2, 0, 6],
                    "entry": "scripts/main.js",
                    "language": "javascript",
                }
            ],
            "dependencies": [
                {"module_name": "@minecraft/server", "version": "2.10.0"},
                {"module_name": "@minecraft/server-ui", "version": "2.2.0"},
            ],
        }
        with open(os.path.join(v_path, "manifest.json"), "w", encoding="utf-8") as f:
            json.dump(manifest_data, f, indent=2)
        with open(os.path.join(v_path, "scripts", "main.js"), "w", encoding="utf-8") as f:
            f.write("console.log('patched advancements script');")
        with open(os.path.join(v_path, "items", "advancements_book.json"), "w", encoding="utf-8") as f:
            json.dump(book_json_dict, f, indent=2)

    def _create_lock_file(self, filename: str, manifest_origin: str) -> str:
        lock_path = os.path.join(self.test_dir, "test-lock.json")
        arch_path = os.path.join(self.packs_dir, filename)
        sha = compute_sha256(arch_path)
        size = os.path.getsize(arch_path)
        lock_data = {
            "schema": 1,
            "target": {"bedrock": "26.52", "bds": "1.26.52.3"},
            "archives": [
                {
                    "file": filename,
                    "size": size,
                    "sha256": sha,
                    "manifests": [
                        {
                            "origin": manifest_origin,
                            "header": {"uuid": ADVANCEMENTS_UUID},
                        }
                    ],
                }
            ],
        }
        with open(lock_path, "w", encoding="utf-8") as f:
            json.dump(lock_data, f, indent=2)
        return lock_path

    def test_flat_directory_layout_replacement_and_unaffected_fidelity(self):
        """Test directory-in-mcaddon layout replaces old book item with interact_button true."""
        self._setup_advancements_vendor()

        bp_manifest = {
            "format_version": 2,
            "header": {"name": "BedrockAdvancements BP", "uuid": ADVANCEMENTS_UUID, "version": [2, 0, 6]},
            "modules": [{"type": "script", "uuid": "d9f5a6b3-8e2c-4d71-b3f8-9c5e7a2d4f8b", "version": [2, 0, 6], "entry": "scripts/main.js"}],
        }
        rp_manifest = {
            "format_version": 2,
            "header": {"name": "BedrockAdvancements RP", "uuid": "c7d8e9f1-4a5b-6c2d-3e4f-9a8b7c6d5e4f", "version": [2, 0, 6]},
            "modules": [{"type": "resources", "uuid": "11111111-2222-3333-4444-555555555555", "version": [2, 0, 6]}],
        }

        unaffected_rp_texture = b"RESOURCE_PACK_ICON_PNG_RAW_BYTES_12345"
        unaffected_bp_entity = b"BP_ENTITY_TRACKER_JSON_PAYLOAD_ABCDE"
        unaffected_bp_script = b"console.log('untouched script');"

        entries = {
            "BedrockAdvancements_BP/manifest.json": json.dumps(bp_manifest).encode("utf-8"),
            "BedrockAdvancements_BP/scripts/main.js": b"console.log('old unpatched script');",
            "BedrockAdvancements_BP/scripts/untouched.js": unaffected_bp_script,
            "BedrockAdvancements_BP/items/advancements_book.json": json.dumps(OLD_BOOK_JSON).encode("utf-8"),
            "BedrockAdvancements_BP/entities/tracker.json": unaffected_bp_entity,
            "BedrockAdvancements_RP/manifest.json": json.dumps(rp_manifest).encode("utf-8"),
            "BedrockAdvancements_RP/textures/items/book.png": unaffected_rp_texture,
            "pack_icon.png": b"ROOT_PACK_ICON_RAW_BYTES",
        }

        arch_filename = "BedrockAdvancements-2.0.6.mcaddon"
        arch_path = os.path.join(self.packs_dir, arch_filename)
        write_deterministic_zip(arch_path, entries)
        orig_sha = compute_sha256(arch_path)
        orig_size = os.path.getsize(arch_path)

        lock_path = self._create_lock_file(
            arch_filename,
            f"{arch_filename}!BedrockAdvancements_BP/manifest.json",
        )

        res = build_overlays(
            packs_dir=self.packs_dir,
            output_dir=self.output_dir,
            vendor_dir=self.vendor_dir,
            lock_file=lock_path,
        )
        self.assertEqual(res["status"], "SUCCESS")

        # 1. Original archive unmodified
        self.assertEqual(compute_sha256(arch_path), orig_sha)
        self.assertEqual(os.path.getsize(arch_path), orig_size)

        # 2. Inspect candidate archive
        candidate_path = os.path.join(self.output_dir, arch_filename)
        self.assertTrue(os.path.isfile(candidate_path))

        with zipfile.ZipFile(candidate_path, "r") as zf:
            namelist = zf.namelist()
            target_entry = "BedrockAdvancements_BP/items/advancements_book.json"
            self.assertIn(target_entry, namelist)

            # Assert no duplicate entries exist in zip
            self.assertEqual(namelist.count(target_entry), 1)

            # Inspect book JSON
            item_data = json.loads(zf.read(target_entry).decode("utf-8"))
            interact_btn = item_data["minecraft:item"]["components"]["minecraft:interact_button"]
            self.assertIs(interact_btn, True)
            self.assertEqual(item_data, AUTHORED_BOOK_JSON)
            self.assertNotEqual(item_data, OLD_BOOK_JSON)

            # Assert unaffected RP and non-target BP entries remain byte-identical
            self.assertEqual(zf.read("BedrockAdvancements_RP/textures/items/book.png"), unaffected_rp_texture)
            self.assertEqual(zf.read("BedrockAdvancements_RP/manifest.json"), json.dumps(rp_manifest).encode("utf-8"))
            self.assertEqual(zf.read("BedrockAdvancements_BP/entities/tracker.json"), unaffected_bp_entity)
            self.assertEqual(zf.read("BedrockAdvancements_BP/scripts/untouched.js"), unaffected_bp_script)
            self.assertEqual(zf.read("pack_icon.png"), b"ROOT_PACK_ICON_RAW_BYTES")

        # 3. Check provenance manifest delta
        with open(res["provenance_manifest"], "r", encoding="utf-8") as f:
            prov = json.load(f)
        target_delta = prov["targets"][0]["delta"]
        self.assertEqual(target_delta["items_replaced"], ["items/advancements_book.json"])
        self.assertEqual(target_delta["items_added"], [])

    def test_flat_layout_item_addition_when_not_preexisting(self):
        """Test directory-in-mcaddon layout adds book item when not initially present."""
        self._setup_advancements_vendor()

        bp_manifest = {
            "format_version": 2,
            "header": {"name": "BedrockAdvancements BP", "uuid": ADVANCEMENTS_UUID, "version": [2, 0, 6]},
            "modules": [{"type": "script", "uuid": "d9f5a6b3-8e2c-4d71-b3f8-9c5e7a2d4f8b", "version": [2, 0, 6], "entry": "scripts/main.js"}],
        }
        entries = {
            "BedrockAdvancements_BP/manifest.json": json.dumps(bp_manifest).encode("utf-8"),
            "BedrockAdvancements_BP/scripts/main.js": b"console.log('old');",
            "pack_icon.png": b"ICON",
        }
        arch_filename = "BedrockAdvancements-2.0.6.mcaddon"
        arch_path = os.path.join(self.packs_dir, arch_filename)
        write_deterministic_zip(arch_path, entries)
        lock_path = self._create_lock_file(
            arch_filename,
            f"{arch_filename}!BedrockAdvancements_BP/manifest.json",
        )

        res = build_overlays(
            packs_dir=self.packs_dir,
            output_dir=self.output_dir,
            vendor_dir=self.vendor_dir,
            lock_file=lock_path,
        )
        self.assertEqual(res["status"], "SUCCESS")

        candidate_path = os.path.join(self.output_dir, arch_filename)
        with zipfile.ZipFile(candidate_path, "r") as zf:
            target_entry = "BedrockAdvancements_BP/items/advancements_book.json"
            self.assertIn(target_entry, zf.namelist())
            self.assertEqual(zf.namelist().count(target_entry), 1)
            item_data = json.loads(zf.read(target_entry).decode("utf-8"))
            self.assertIs(item_data["minecraft:item"]["components"]["minecraft:interact_button"], True)
            self.assertEqual(zf.read("pack_icon.png"), b"ICON")

        with open(res["provenance_manifest"], "r", encoding="utf-8") as f:
            prov = json.load(f)
        target_delta = prov["targets"][0]["delta"]
        self.assertEqual(target_delta["items_added"], ["items/advancements_book.json"])
        self.assertEqual(target_delta["items_replaced"], [])

    def test_flat_direct_pack_layout(self):
        """Test root direct .mcpack layout places book item at items/advancements_book.json."""
        bp_manifest = {
            "format_version": 2,
            "header": {"name": "Advancements BP Direct", "uuid": ADVANCEMENTS_UUID, "version": [2, 0, 6]},
            "modules": [{"type": "script", "uuid": "d9f5a6b3-8e2c-4d71-b3f8-9c5e7a2d4f8b", "version": [2, 0, 6], "entry": "scripts/main.js"}],
        }
        entries = {
            "manifest.json": json.dumps(bp_manifest).encode("utf-8"),
            "scripts/main.js": b"console.log('old direct');",
            "items/advancements_book.json": json.dumps(OLD_BOOK_JSON).encode("utf-8"),
            "entities/unaffected.json": b"UNAFFECTED_DATA",
        }
        arch_path = os.path.join(self.packs_dir, "advancements_direct.mcpack")
        write_deterministic_zip(arch_path, entries)

        vendor_overlay = {
            "name": "advancements",
            "uuid": ADVANCEMENTS_UUID,
            "manifest_bytes": json.dumps(bp_manifest).encode("utf-8"),
            "files": {
                "manifest.json": json.dumps(bp_manifest).encode("utf-8"),
                "scripts/main.js": b"console.log('patched direct');",
                "items/advancements_book.json": json.dumps(AUTHORED_BOOK_JSON).encode("utf-8"),
            },
        }

        output_entries, delta = overlay_archive_data(arch_path, ADVANCEMENTS_UUID, vendor_overlay)

        self.assertEqual(delta["layout"], "direct-pack")
        self.assertEqual(delta["items_replaced"], ["items/advancements_book.json"])
        self.assertIn("items/advancements_book.json", output_entries)
        item_data = json.loads(output_entries["items/advancements_book.json"].decode("utf-8"))
        self.assertIs(item_data["minecraft:item"]["components"]["minecraft:interact_button"], True)
        self.assertEqual(output_entries["entities/unaffected.json"], b"UNAFFECTED_DATA")

    def test_nested_mcpack_layout_packaging_and_replacement(self):
        """Test nested .mcpack inside .mcaddon outer archive layout with book item replacement."""
        self._setup_advancements_vendor()

        nested_bp_manifest = {
            "format_version": 2,
            "header": {"name": "Nested Advancements BP", "uuid": ADVANCEMENTS_UUID, "version": [2, 0, 6]},
            "modules": [{"type": "script", "uuid": "d9f5a6b3-8e2c-4d71-b3f8-9c5e7a2d4f8b", "version": [2, 0, 6], "entry": "scripts/main.js"}],
        }
        unaffected_nested_asset = b"NESTED_TRACKER_DATA_BYTES_67890"
        nested_bp_entries = {
            "manifest.json": json.dumps(nested_bp_manifest).encode("utf-8"),
            "scripts/main.js": b"console.log('old nested');",
            "items/advancements_book.json": json.dumps(OLD_BOOK_JSON).encode("utf-8"),
            "entities/tracker.json": unaffected_nested_asset,
        }
        nested_bp_bytes = write_deterministic_zip_bytes(nested_bp_entries)
        unaffected_rp_bytes = b"UNAFFECTED_RP_MCPACK_BINARY_BYTES_XYZ"

        outer_entries = {
            "advancements_bp.mcpack": nested_bp_bytes,
            "advancements_rp.mcpack": unaffected_rp_bytes,
            "pack_icon.png": b"OUTER_PACK_ICON",
        }
        arch_filename = "AdvancementsNested.mcaddon"
        arch_path = os.path.join(self.packs_dir, arch_filename)
        write_deterministic_zip(arch_path, outer_entries)

        lock_path = self._create_lock_file(
            arch_filename,
            f"{arch_filename}!advancements_bp.mcpack!manifest.json",
        )

        res = build_overlays(
            packs_dir=self.packs_dir,
            output_dir=self.output_dir,
            vendor_dir=self.vendor_dir,
            lock_file=lock_path,
        )
        self.assertEqual(res["status"], "SUCCESS")

        candidate_path = os.path.join(self.output_dir, arch_filename)
        with zipfile.ZipFile(candidate_path, "r") as outer_zf:
            # Verify outer unaffected entries preserved byte-for-byte
            self.assertEqual(outer_zf.read("advancements_rp.mcpack"), unaffected_rp_bytes)
            self.assertEqual(outer_zf.read("pack_icon.png"), b"OUTER_PACK_ICON")

            # Inspect inner .mcpack
            inner_bytes = outer_zf.read("advancements_bp.mcpack")
            with zipfile.ZipFile(io.BytesIO(inner_bytes), "r") as inner_zf:
                inner_namelist = inner_zf.namelist()
                target_entry = "items/advancements_book.json"
                self.assertIn(target_entry, inner_namelist)
                self.assertEqual(inner_namelist.count(target_entry), 1)

                item_data = json.loads(inner_zf.read(target_entry).decode("utf-8"))
                self.assertIs(item_data["minecraft:item"]["components"]["minecraft:interact_button"], True)
                self.assertEqual(item_data, AUTHORED_BOOK_JSON)
                self.assertNotEqual(item_data, OLD_BOOK_JSON)

                # Unaffected inner assets byte-identical
                self.assertEqual(inner_zf.read("entities/tracker.json"), unaffected_nested_asset)

        with open(res["provenance_manifest"], "r", encoding="utf-8") as f:
            prov = json.load(f)
        target_delta = prov["targets"][0]["delta"]
        self.assertEqual(target_delta["layout"], "nested-mcpack")
        self.assertEqual(target_delta["items_replaced"], ["items/advancements_book.json"])
        self.assertEqual(target_delta["items_added"], [])

    def test_nested_mcpack_layout_addition_when_not_preexisting(self):
        """Test nested .mcpack layout adds book item when not present in original."""
        self._setup_advancements_vendor()

        nested_bp_manifest = {
            "format_version": 2,
            "header": {"name": "Nested Advancements BP", "uuid": ADVANCEMENTS_UUID, "version": [2, 0, 6]},
            "modules": [{"type": "script", "uuid": "d9f5a6b3-8e2c-4d71-b3f8-9c5e7a2d4f8b", "version": [2, 0, 6], "entry": "scripts/main.js"}],
        }
        nested_bp_entries = {
            "manifest.json": json.dumps(nested_bp_manifest).encode("utf-8"),
            "scripts/main.js": b"console.log('old nested');",
        }
        nested_bp_bytes = write_deterministic_zip_bytes(nested_bp_entries)

        outer_entries = {
            "advancements_bp.mcpack": nested_bp_bytes,
            "advancements_rp.mcpack": b"RP_BYTES",
        }
        arch_filename = "AdvancementsNestedAdd.mcaddon"
        arch_path = os.path.join(self.packs_dir, arch_filename)
        write_deterministic_zip(arch_path, outer_entries)

        lock_path = self._create_lock_file(
            arch_filename,
            f"{arch_filename}!advancements_bp.mcpack!manifest.json",
        )

        res = build_overlays(
            packs_dir=self.packs_dir,
            output_dir=self.output_dir,
            vendor_dir=self.vendor_dir,
            lock_file=lock_path,
        )
        self.assertEqual(res["status"], "SUCCESS")

        candidate_path = os.path.join(self.output_dir, arch_filename)
        with zipfile.ZipFile(candidate_path, "r") as outer_zf:
            inner_bytes = outer_zf.read("advancements_bp.mcpack")
            with zipfile.ZipFile(io.BytesIO(inner_bytes), "r") as inner_zf:
                target_entry = "items/advancements_book.json"
                self.assertIn(target_entry, inner_zf.namelist())
                self.assertEqual(inner_zf.namelist().count(target_entry), 1)
                item_data = json.loads(inner_zf.read(target_entry).decode("utf-8"))
                self.assertIs(item_data["minecraft:item"]["components"]["minecraft:interact_button"], True)

        with open(res["provenance_manifest"], "r", encoding="utf-8") as f:
            prov = json.load(f)
        target_delta = prov["targets"][0]["delta"]
        self.assertEqual(target_delta["items_added"], ["items/advancements_book.json"])
        self.assertEqual(target_delta["items_replaced"], [])

    def test_deterministic_output(self):
        """Verify byte-for-byte identical output ZIP archives on deterministic reruns."""
        self._setup_advancements_vendor()

        bp_manifest = {
            "format_version": 2,
            "header": {"name": "BedrockAdvancements BP", "uuid": ADVANCEMENTS_UUID, "version": [2, 0, 6]},
            "modules": [{"type": "script", "uuid": "d9f5a6b3-8e2c-4d71-b3f8-9c5e7a2d4f8b", "version": [2, 0, 6], "entry": "scripts/main.js"}],
        }
        entries = {
            "BedrockAdvancements_BP/manifest.json": json.dumps(bp_manifest).encode("utf-8"),
            "BedrockAdvancements_BP/scripts/main.js": b"console.log('old');",
            "BedrockAdvancements_BP/items/advancements_book.json": json.dumps(OLD_BOOK_JSON).encode("utf-8"),
            "BedrockAdvancements_RP/textures/b.png": b"BBBB",
            "BedrockAdvancements_RP/textures/a.png": b"AAAA",
        }
        arch_filename = "BedrockAdvancements-2.0.6.mcaddon"
        arch_path = os.path.join(self.packs_dir, arch_filename)
        write_deterministic_zip(arch_path, entries)

        lock_path = self._create_lock_file(
            arch_filename,
            f"{arch_filename}!BedrockAdvancements_BP/manifest.json",
        )

        out1 = os.path.join(self.test_dir, "out1")
        out2 = os.path.join(self.test_dir, "out2")

        build_overlays(self.packs_dir, out1, self.vendor_dir, lock_path)
        build_overlays(self.packs_dir, out2, self.vendor_dir, lock_path)

        f1 = os.path.join(out1, arch_filename)
        f2 = os.path.join(out2, arch_filename)
        self.assertEqual(compute_sha256(f1), compute_sha256(f2))
        self.assertEqual(open(f1, "rb").read(), open(f2, "rb").read())

    def test_build_overlays_rejects_unknown_target(self):
        """Reject build when target name is not in vendor overlays."""
        self._setup_advancements_vendor()
        bp_manifest = {
            "format_version": 2,
            "header": {"name": "BedrockAdvancements BP", "uuid": ADVANCEMENTS_UUID, "version": [2, 0, 6]},
            "modules": [{"type": "script", "uuid": "d9f5a6b3-8e2c-4d71-b3f8-9c5e7a2d4f8b", "version": [2, 0, 6], "entry": "scripts/main.js"}],
        }
        arch_filename = "BedrockAdvancements-2.0.6.mcaddon"
        arch_path = os.path.join(self.packs_dir, arch_filename)
        write_deterministic_zip(arch_path, {"BedrockAdvancements_BP/manifest.json": json.dumps(bp_manifest).encode("utf-8")})
        lock_path = self._create_lock_file(
            arch_filename,
            f"{arch_filename}!BedrockAdvancements_BP/manifest.json",
        )

        with self.assertRaises(TargetNotFoundError):
            build_overlays(
                self.packs_dir,
                self.output_dir,
                self.vendor_dir,
                lock_path,
                targets=["unknown_addon"],
            )
