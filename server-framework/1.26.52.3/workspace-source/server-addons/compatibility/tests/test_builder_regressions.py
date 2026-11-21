import io
import json
import os
import sys
import tempfile
import unittest
import zipfile

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from build import (
    AmbiguousManifestError,
    BuilderError,
    UnsupportedOverlayError,
    build_overlays,
    compute_sha256,
    inspect_vendor_overlays,
    overlay_archive_data,
    parse_jsonc,
)


class TestBuilderRegressions(unittest.TestCase):
    def test_jsonc_parsing_complex_strings(self):
        jsonc = """{
            // Top single-line comment
            "header": {
                "uuid": "11111111-2222-3333-4444-555555555555",
                "url": "https://example.com/api?a=1&b=2//not_comment",
                "notes": "Line with /* not a comment */ inside string",
                "escaped": "Quote \\" // also not a comment",
                "trailing_comma_str": "value,}",
            },
            /* Multi-line block
               comment with commas, and quotes "hello" */
            "modules": [
                {
                    "type": "script",
                    "entry": "scripts/main.js", // inline comment
                },
            ],
        }"""
        data = parse_jsonc(jsonc)
        self.assertEqual(data["header"]["uuid"], "11111111-2222-3333-4444-555555555555")
        self.assertEqual(data["header"]["url"], "https://example.com/api?a=1&b=2//not_comment")
        self.assertEqual(data["header"]["notes"], "Line with /* not a comment */ inside string")
        self.assertEqual(data["header"]["escaped"], 'Quote " // also not a comment')
        self.assertEqual(data["header"]["trailing_comma_str"], "value,}")
        self.assertEqual(data["modules"][0]["type"], "script")

    def test_untouched_script_preserved(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr(
                "manifest.json",
                json.dumps({
                    "header": {"uuid": "test-uuid-1"},
                    "modules": [{"type": "script"}],
                }),
            )
            zf.writestr("scripts/untouched.js", b"console.log('original untouched');")
            zf.writestr("scripts/replaced.js", b"console.log('original replaced');")
            zf.writestr("textures/icon.png", b"fake_png")

        with tempfile.TemporaryDirectory() as tmpdir:
            orig_zip = os.path.join(tmpdir, "pack.zip")
            with open(orig_zip, "wb") as f:
                f.write(buf.getvalue())

            vendor_overlay = {
                "uuid": "test-uuid-1",
                "manifest_bytes": b'{"header":{"uuid":"test-uuid-1"},"modules":[{"type":"script"}]}',
                "files": {
                    "scripts/replaced.js": b"console.log('vendor replaced');",
                    "scripts/added.js": b"console.log('vendor added');",
                },
            }

            output_entries, delta = overlay_archive_data(orig_zip, "test-uuid-1", vendor_overlay)
            self.assertIn("scripts/untouched.js", output_entries)
            self.assertEqual(output_entries["scripts/untouched.js"], b"console.log('original untouched');")
            self.assertEqual(output_entries["scripts/replaced.js"], b"console.log('vendor replaced');")
            self.assertEqual(output_entries["scripts/added.js"], b"console.log('vendor added');")
            self.assertEqual(output_entries["textures/icon.png"], b"fake_png")
            self.assertEqual(delta["scripts_removed"], [])
            self.assertIn("replaced.js", delta["scripts_replaced"])
            self.assertIn("added.js", delta["scripts_added"])

    def test_reject_duplicate_zip_entries(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("manifest.json", b'{"header":{"uuid":"test-uuid-2"},"modules":[{"type":"script"}]}')
            zf.writestr("scripts/script.js", b"v1")
            zf.writestr("scripts/script.js", b"v2")

        with tempfile.TemporaryDirectory() as tmpdir:
            orig_zip = os.path.join(tmpdir, "dup.zip")
            with open(orig_zip, "wb") as f:
                f.write(buf.getvalue())

            vendor_overlay = {
                "uuid": "test-uuid-2",
                "manifest_bytes": b'{"header":{"uuid":"test-uuid-2"},"modules":[{"type":"script"}]}',
                "files": {"scripts/script.js": b"v3"},
            }
            with self.assertRaises(BuilderError) as ctx:
                overlay_archive_data(orig_zip, "test-uuid-2", vendor_overlay)
            self.assertIn("Duplicate entry", str(ctx.exception))

    def test_reject_nested_duplicate_zip_entries(self):
        nested_buf = io.BytesIO()
        with zipfile.ZipFile(nested_buf, "w") as nzf:
            nzf.writestr("manifest.json", b'{"header":{"uuid":"test-uuid-3"},"modules":[{"type":"script"}]}')
            nzf.writestr("scripts/dup.js", b"v1")
            nzf.writestr("scripts/dup.js", b"v2")

        outer_buf = io.BytesIO()
        with zipfile.ZipFile(outer_buf, "w") as ozf:
            ozf.writestr("inner.mcpack", nested_buf.getvalue())

        with tempfile.TemporaryDirectory() as tmpdir:
            orig_zip = os.path.join(tmpdir, "outer.mcaddon")
            with open(orig_zip, "wb") as f:
                f.write(outer_buf.getvalue())

            vendor_overlay = {
                "uuid": "test-uuid-3",
                "manifest_bytes": b'{"header":{"uuid":"test-uuid-3"},"modules":[{"type":"script"}]}',
                "files": {"scripts/dup.js": b"v3"},
            }
            with self.assertRaises(BuilderError) as ctx:
                overlay_archive_data(orig_zip, "test-uuid-3", vendor_overlay)
            self.assertIn("Duplicate entry", str(ctx.exception))

    def test_vendor_root_tests_ignored_and_unknown_rejected(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            vendor_dir = os.path.join(tmpdir, "vendor")
            os.makedirs(vendor_dir)

            ov_dir = os.path.join(vendor_dir, "addon1")
            os.makedirs(os.path.join(ov_dir, "scripts"))
            with open(os.path.join(ov_dir, "manifest.json"), "w") as f:
                f.write('{"header": {"uuid": "valid-uuid-1"}}')
            with open(os.path.join(ov_dir, "scripts", "main.js"), "w") as f:
                f.write("console.log('main');")

            tests_dir = os.path.join(vendor_dir, "tests")
            os.makedirs(tests_dir)
            with open(os.path.join(tests_dir, "some_test.py"), "w") as f:
                f.write("# test file")

            overlays = inspect_vendor_overlays(vendor_dir)
            self.assertIn("addon1", overlays)
            self.assertNotIn("tests", overlays)

            with open(os.path.join(vendor_dir, "notes.txt"), "w") as f:
                f.write("notes")
            with self.assertRaises(UnsupportedOverlayError):
                inspect_vendor_overlays(vendor_dir)

    def test_vendor_symlink_outside_root_rejected(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            vendor_dir = os.path.join(tmpdir, "vendor")
            outside_dir = os.path.join(tmpdir, "outside")
            os.makedirs(vendor_dir)
            os.makedirs(outside_dir)

            with open(os.path.join(outside_dir, "manifest.json"), "w") as f:
                f.write('{"header": {"uuid": "symlink-uuid"}}')

            symlink_overlay = os.path.join(vendor_dir, "sym_overlay")
            try:
                os.symlink(outside_dir, symlink_overlay)
            except OSError:
                self.skipTest("Symlinks not supported in environment")

            with self.assertRaises(UnsupportedOverlayError):
                inspect_vendor_overlays(vendor_dir)

    def test_reject_preexisting_alias_to_locked_original(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            packs_dir = os.path.join(tmpdir, "packs")
            output_dir = os.path.join(tmpdir, "output")
            vendor_dir = os.path.join(tmpdir, "vendor")
            os.makedirs(packs_dir)
            os.makedirs(output_dir)
            os.makedirs(vendor_dir)

            orig_zip = os.path.join(packs_dir, "orig.zip")
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as zf:
                zf.writestr("manifest.json", b'{"header":{"uuid":"u-1"},"modules":[{"type":"script"}]}')
            raw_orig = buf.getvalue()
            with open(orig_zip, "wb") as f:
                f.write(raw_orig)

            orig_sha = compute_sha256(orig_zip)
            lock_file = os.path.join(tmpdir, "lock.json")
            with open(lock_file, "w") as f:
                json.dump({
                    "archives": [{
                        "file": "orig.zip",
                        "sha256": orig_sha,
                        "manifests": [{"header": {"uuid": "u-1"}}],
                    }]
                }, f)

            ov_dir = os.path.join(vendor_dir, "ov1")
            os.makedirs(ov_dir)
            with open(os.path.join(ov_dir, "manifest.json"), "w") as f:
                f.write('{"header":{"uuid":"u-1"}}')

            alias_path = os.path.join(output_dir, "different_name.json")
            try:
                os.link(orig_zip, alias_path)
            except OSError:
                self.skipTest("Hardlinks not supported in environment")

            with self.assertRaises(BuilderError) as ctx:
                build_overlays(packs_dir, output_dir, vendor_dir, lock_file)
            self.assertIn("alias", str(ctx.exception).lower())
            self.assertEqual(compute_sha256(orig_zip), orig_sha)

    def test_multi_overlay_same_archive_rejected_before_writes(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            packs_dir = os.path.join(tmpdir, "packs")
            output_dir = os.path.join(tmpdir, "output")
            vendor_dir = os.path.join(tmpdir, "vendor")
            os.makedirs(packs_dir)
            os.makedirs(vendor_dir)

            orig_zip = os.path.join(packs_dir, "orig.zip")
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as zf:
                zf.writestr("p1/manifest.json", b'{"header":{"uuid":"u-1"},"modules":[{"type":"script"}]}')
                zf.writestr("p2/manifest.json", b'{"header":{"uuid":"u-2"},"modules":[{"type":"script"}]}')
            with open(orig_zip, "wb") as f:
                f.write(buf.getvalue())

            orig_sha = compute_sha256(orig_zip)
            lock_file = os.path.join(tmpdir, "lock.json")
            with open(lock_file, "w") as f:
                json.dump({
                    "archives": [{
                        "file": "orig.zip",
                        "sha256": orig_sha,
                        "manifests": [
                            {"header": {"uuid": "u-1"}},
                            {"header": {"uuid": "u-2"}},
                        ],
                    }]
                }, f)

            for ov_name, u in [("ov1", "u-1"), ("ov2", "u-2")]:
                d = os.path.join(vendor_dir, ov_name)
                os.makedirs(d)
                with open(os.path.join(d, "manifest.json"), "w") as f:
                    f.write(json.dumps({"header": {"uuid": u}}))

            with self.assertRaises(AmbiguousManifestError):
                build_overlays(packs_dir, output_dir, vendor_dir, lock_file)

            if os.path.exists(output_dir):
                self.assertEqual(len(os.listdir(output_dir)), 0)


if __name__ == "__main__":
    unittest.main()
