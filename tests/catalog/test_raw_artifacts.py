"""Tests for raw CAS artifact storage extension and validation."""
import hashlib
import os
from pathlib import Path
import tempfile
import unittest

from seed_search.catalog.artifacts import ArtifactStore


class TestRawArtifacts(unittest.TestCase):
    def setUp(self):
        self._temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self._temp_dir.name).resolve()
        self.store = ArtifactStore(self.root)

    def tearDown(self):
        self._temp_dir.cleanup()

    def test_cas_roundtrip(self):
        data = b"\x00\x01\x02\x03\xfe\xff arbitrary binary payload \xaa\xbb"
        manifest = self.store.put_bytes(data)

        self.assertEqual(manifest["codec"], "raw")
        self.assertEqual(manifest["byte_length"], len(data))
        self.assertEqual(manifest["uncompressed_length"], len(data))
        expected_sha = hashlib.sha256(data).hexdigest()
        self.assertEqual(manifest["sha256"], expected_sha)
        expected_rel_key = f"{expected_sha[:2]}/{expected_sha}.bin"
        self.assertEqual(manifest["relative_key"], expected_rel_key)

        # File exists at path
        file_path = self.root / expected_rel_key
        self.assertTrue(file_path.is_file())
        self.assertEqual(file_path.read_bytes(), data)

        # Roundtrip read
        read_back = self.store._read_verified_raw(manifest)
        self.assertEqual(read_back, data)

        # Idempotent re-put returns same manifest
        manifest2 = self.store.put_bytes(data)
        self.assertEqual(manifest, manifest2)

    def test_get_json_still_works(self):
        payload = {"key": "value", "list": [1, 2, 3], "nested": {"flag": True}}
        manifest_gzip = self.store.put_json(payload, codec="gzip")
        self.assertEqual(manifest_gzip["codec"], "gzip")
        self.assertTrue(manifest_gzip["relative_key"].endswith(".json.gz"))
        self.assertEqual(self.store.get_json(manifest_gzip), payload)

        manifest_zlib = self.store.put_json(payload, codec="zlib")
        self.assertEqual(manifest_zlib["codec"], "zlib")
        self.assertTrue(manifest_zlib["relative_key"].endswith(".json.gz"))
        self.assertEqual(self.store.get_json(manifest_zlib), payload)

    def test_get_json_raw_reject(self):
        # Raw bytes that represent valid JSON utf-8
        valid_json_bytes = b'{"msg": "hello", "count": 42}'
        manifest = self.store.put_bytes(valid_json_bytes)

        # get_json MUST reject raw codec, even though the bytes are valid JSON
        with self.assertRaises(ValueError):
            self.store.get_json(manifest)

        # Direct _decode_verified_raw must also explicitly reject raw codec
        with self.assertRaises(ValueError):
            self.store._decode_verified_raw(manifest, valid_json_bytes)

    def test_corrupt_detection(self):
        data = b"precious raw data"
        manifest = self.store.put_bytes(data)
        target_path = self.root / manifest["relative_key"]

        # Corrupt one byte on disk
        corrupt_data = bytearray(data)
        corrupt_data[0] ^= 0xFF
        target_path.write_bytes(bytes(corrupt_data))

        # _read_verified_raw must detect sha256 mismatch
        with self.assertRaises(ValueError):
            self.store._read_verified_raw(manifest)

        # put_bytes must detect corrupt existing artifact
        with self.assertRaises(ValueError):
            self.store.put_bytes(data)

    def test_truncated_detection(self):
        data = b"0123456789abcdef"
        manifest = self.store.put_bytes(data)
        target_path = self.root / manifest["relative_key"]

        # Truncate file on disk
        target_path.write_bytes(data[:5])

        # _read_verified_raw must detect byte length mismatch
        with self.assertRaises(ValueError):
            self.store._read_verified_raw(manifest)

    def test_symlink_rejection(self):
        # Symlink store root rejected
        symlink_root = self.root / "symlink_root"
        real_dir = self.root / "real_dir"
        real_dir.mkdir(parents=True, exist_ok=True)
        symlink_root.symlink_to(real_dir)
        with self.assertRaises(ValueError):
            ArtifactStore(symlink_root)

        # Symlink artifact component rejected in path resolution
        data = b"symlink target test"
        manifest = self.store.put_bytes(data)
        target_path = self.root / manifest["relative_key"]
        target_path.unlink()

        external_target = self.root / "outside.bin"
        external_target.write_bytes(data)
        target_path.symlink_to(external_target)

        with self.assertRaises(ValueError):
            self.store._safe_resolve_key(manifest["relative_key"])

    def test_oversized_rejection(self):
        small_store = ArtifactStore(self.root / "small", max_bytes=32)
        oversized_data = b"A" * 33

        with self.assertRaises(ValueError):
            small_store.put_bytes(oversized_data)

        valid_manifest = small_store.put_bytes(b"valid")

        # Manifest claiming oversized byte_length
        bad_manifest = dict(valid_manifest)
        bad_manifest["byte_length"] = 33
        bad_manifest["uncompressed_length"] = 33
        with self.assertRaises(ValueError):
            small_store._validate_manifest(bad_manifest)

        # Manifest claiming oversized uncompressed_length
        bad_manifest = dict(valid_manifest)
        bad_manifest["uncompressed_length"] = 33
        with self.assertRaises(ValueError):
            small_store._validate_manifest(bad_manifest)

    def test_empty_bytes(self):
        manifest = self.store.put_bytes(b"")
        self.assertEqual(manifest["byte_length"], 0)
        self.assertEqual(manifest["uncompressed_length"], 0)
        self.assertEqual(manifest["codec"], "raw")
        read_back = self.store._read_verified_raw(manifest)
        self.assertEqual(read_back, b"")

    def test_bad_manifest_and_bool_length(self):
        data = b"immutable bytes only"
        manifest = self.store.put_bytes(data)

        # Reject booleans for byte_length and uncompressed_length
        for bad_val in (True, False):
            bad = dict(manifest)
            bad["byte_length"] = bad_val
            with self.assertRaises(ValueError):
                self.store._validate_manifest(bad)

            bad = dict(manifest)
            bad["uncompressed_length"] = bad_val
            with self.assertRaises(ValueError):
                self.store._validate_manifest(bad)

        # Raw codec: byte_length must equal uncompressed_length
        bad = dict(manifest)
        bad["uncompressed_length"] = manifest["byte_length"] + 1
        with self.assertRaises(ValueError):
            self.store._validate_manifest(bad)

        # Raw codec: relative_key must end with .bin
        bad = dict(manifest)
        bad["relative_key"] = f"{manifest['sha256'][:2]}/{manifest['sha256']}.json.gz"
        with self.assertRaises(ValueError):
            self.store._validate_manifest(bad)

        bad = dict(manifest)
        bad["relative_key"] = f"{manifest['sha256'][:2]}/{manifest['sha256']}.raw"
        with self.assertRaises(ValueError):
            self.store._validate_manifest(bad)

        # Gzip codec cannot use .bin
        payload = {"x": 1}
        gzip_manifest = self.store.put_json(payload)
        bad = dict(gzip_manifest)
        bad["relative_key"] = f"{gzip_manifest['sha256'][:2]}/{gzip_manifest['sha256']}.bin"
        with self.assertRaises(ValueError):
            self.store._validate_manifest(bad)

        # Negative lengths
        bad = dict(manifest)
        bad["byte_length"] = -1
        with self.assertRaises(ValueError):
            self.store._validate_manifest(bad)

        bad = dict(manifest)
        bad["uncompressed_length"] = -1
        with self.assertRaises(ValueError):
            self.store._validate_manifest(bad)

        # Missing or extra manifest fields
        bad = dict(manifest)
        del bad["sha256"]
        with self.assertRaises(ValueError):
            self.store._validate_manifest(bad)

        bad = dict(manifest)
        bad["extra_field"] = "unexpected"
        with self.assertRaises(ValueError):
            self.store._validate_manifest(bad)

        # Non-immutable bytes input to put_bytes
        for invalid_input in ("string", bytearray(b"mutable"), memoryview(b"view"), [1, 2, 3], None, 123):
            with self.assertRaises(ValueError):
                self.store.put_bytes(invalid_input)

    def test_copy_raw_to(self):
        data = b"cross store copy raw test"
        manifest = self.store.put_bytes(data)

        dest_root = self.root / "dest_store"
        dest_store = ArtifactStore(dest_root)

        self.store.copy_raw_to(manifest["relative_key"], dest_store)
        dest_data = dest_store._read_verified_raw(manifest)
        self.assertEqual(dest_data, data)


if __name__ == "__main__":
    unittest.main()
