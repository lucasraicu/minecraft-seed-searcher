import importlib.util
import json
import pathlib
import tempfile
import unittest

MODULE = pathlib.Path(__file__).resolve().parents[2] / 'economy/tools/bedrock/full_stack.py'
spec = importlib.util.spec_from_file_location('remediation_full_stack', MODULE)
full_stack = importlib.util.module_from_spec(spec)
spec.loader.exec_module(full_stack)


class OverlayStagingTests(unittest.TestCase):
    def fixture(self, root):
        root = pathlib.Path(root)
        uuid = full_stack.ALLOWED_COMPATIBILITY_PACKS['landclaim']
        staged = root / 'staging/behavior_packs' / f'pack_{uuid}'
        vendor = root / 'vendor/landclaim'
        staged.mkdir(parents=True)
        vendor.mkdir(parents=True)
        manifest = json.dumps({'header': {'uuid': uuid}})
        (staged / 'manifest.json').write_text(manifest)
        (vendor / 'manifest.json').write_text(manifest)
        (vendor / 'scripts').mkdir()
        (vendor / 'scripts/main.js').write_text('patched')
        (staged / 'texture.bin').write_bytes(b'unchanged')
        return root / 'staging', root / 'vendor', staged, vendor

    def test_allowed_overlay_records_hashes_and_preserves_assets(self):
        with tempfile.TemporaryDirectory() as root:
            staging, vendors, target, source = self.fixture(root)
            receipts = full_stack.stage_compatibility_overlays(staging, vendors)
            self.assertEqual((target / 'scripts/main.js').read_text(), 'patched')
            self.assertEqual((target / 'texture.bin').read_bytes(), b'unchanged')
            self.assertEqual((source / 'scripts/main.js').read_text(), 'patched')
            self.assertEqual(len(receipts), 2)
            self.assertTrue(all(len(row['after_sha256']) == 64 for row in receipts))

    def test_mismatched_uuid_rejected_before_staging(self):
        with tempfile.TemporaryDirectory() as root:
            staging, vendors, target, source = self.fixture(root)
            (source / 'manifest.json').write_text(json.dumps({'header': {'uuid': 'wrong'}}))
            with self.assertRaises(ValueError): full_stack.stage_compatibility_overlays(staging, vendors)
            self.assertFalse((target / 'scripts/main.js').exists())

    def test_symlink_source_rejected(self):
        with tempfile.TemporaryDirectory() as root:
            staging, vendors, target, source = self.fixture(root)
            (source / 'scripts/escape.js').symlink_to(target / 'texture.bin')
            with self.assertRaises(ValueError): full_stack.stage_compatibility_overlays(staging, vendors)
            self.assertFalse((target / 'scripts/main.js').exists())
