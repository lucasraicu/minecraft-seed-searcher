import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from build import inspect_vendor_overlays, UnsupportedOverlayError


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

    def test_other_item_assets_are_still_rejected(self):
        with self.assertRaises(UnsupportedOverlayError):
            self.inspect("advancements", "items/another_item.json")

    def test_exception_does_not_allow_items_in_other_vendors(self):
        with self.assertRaises(UnsupportedOverlayError):
            self.inspect("worldborder", "items/advancements_book.json")
