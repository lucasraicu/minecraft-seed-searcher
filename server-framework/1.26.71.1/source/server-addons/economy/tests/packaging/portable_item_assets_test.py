"""Custom portable items must actually permit the supported offhand flow."""
import json
from pathlib import Path
import unittest

BASE = Path(__file__).resolve().parents[2]

class PortableItemAssets(unittest.TestCase):
    def test_offhand_portables_keep_nonstackable_identity_support(self):
        for name in ("bank_card", "bounty_compass"):
            with self.subTest(item=name):
                item = json.loads((BASE / "economy_bp/items" / (name + ".json")).read_text())["minecraft:item"]
                self.assertEqual(item["description"]["identifier"], "economy:" + name)
                self.assertEqual(item["components"]["minecraft:max_stack_size"], 1)
                self.assertIs(item["components"].get("minecraft:allow_off_hand"), True)

if __name__ == "__main__":
    unittest.main()
