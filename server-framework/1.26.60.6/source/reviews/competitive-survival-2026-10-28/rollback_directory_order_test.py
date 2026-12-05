"""Regression: paired restore and installer rollback compare directory sets independent of order.

`inventory()` lists directories in Path traversal order, where `vanilla_1.16/__brarchive`
precedes its sibling `vanilla_1.16.100`; string sorting puts `.` (0x2E) before `/` (0x2F) and
reverses them. Every Bedrock server ships both names, so an order-sensitive comparison refused
an exact restore of 5,134 files and 939 directories in the populated rehearsal.
"""
from __future__ import annotations

import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import central_town_install as installer  # noqa: E402
import central_town_release as release  # noqa: E402

WORLD = "Order World"
NESTED = "behavior_packs/vanilla_1.16/__brarchive"
SIBLING = "behavior_packs/vanilla_1.16.100"
EVIDENCE = {"exitCode": 0, "runtimeRevision": {"image": "fixture"}}


def make_server(root: Path) -> Path:
    for rel in (NESTED, SIBLING, "resource_packs/vanilla_1.16", "resource_packs/vanilla_1.16.100",
                "config/default", f"worlds/{WORLD}/db", "empty_dir"):
        (root / rel).mkdir(parents=True, exist_ok=True)
    files = {
        "server.properties": f"level-name={WORLD}\n",
        f"worlds/{WORLD}/level.dat": "level",
        f"worlds/{WORLD}/world_behavior_packs.json": "[]",
        f"worlds/{WORLD}/world_resource_packs.json": "[]",
        f"worlds/{WORLD}/db/CURRENT": "MANIFEST-000001\n",
        f"worlds/{WORLD}/db/MANIFEST-000001": "manifest",
        f"{NESTED}/entry.json": "{}",
        f"{SIBLING}/manifest.json": "{}",
        "config/default/permissions.json": '{"allowed_modules": []}',
    }
    for rel, text in files.items():
        (root / rel).write_text(text)
    return root


class DirectoryOrder(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="rollback-order-"))
        self.addCleanup(shutil.rmtree, self.tmp)
        self.server = make_server(self.tmp / "server")
        self.backup = self.tmp / "backup"
        release.create_paired_backup(self.server, self.backup, WORLD, EVIDENCE)

    def test_fixture_reproduces_the_order_mismatch(self):
        _, directories = release.inventory(self.server)
        self.assertIn(NESTED, directories)
        self.assertIn(SIBLING, directories)
        self.assertLess(directories.index(NESTED), directories.index(SIBLING))
        self.assertNotEqual(directories, sorted(directories))

    def test_exact_restore_is_accepted(self):
        result = release.restore_paired_backup(self.backup, self.tmp / "restored")
        files, directories = release.inventory(self.tmp / "restored")
        metadata = release.verify_paired_backup(self.backup)
        self.assertEqual(sorted(directories), sorted(metadata["directories"]))
        self.assertEqual({r["path"]: r["sha256"] for r in files}, {r["path"]: r["sha256"] for r in metadata["files"]})
        self.assertEqual(result["files"], len(metadata["files"]))
        self.assertTrue((self.tmp / "restored/empty_dir").is_dir())

    def test_restore_still_refuses_a_missing_or_extra_directory(self):
        for label, change in (("missing", lambda d: d.remove("empty_dir")), ("extra", lambda d: d.append("unrecorded_dir"))):
            with self.subTest(label):
                real = release.inventory

                def altered(root, _real=real, _change=change):
                    files, directories = _real(root)
                    directories = list(directories)
                    if Path(root).name == "restored-" + label:
                        _change(directories)
                    return files, directories

                release.inventory = altered
                try:
                    with self.assertRaisesRegex(release.Refusal, "Restored directory set differs"):
                        release.restore_paired_backup(self.backup, self.tmp / ("restored-" + label))
                finally:
                    release.inventory = real

    def test_installer_rollback_restores_and_accepts_exact_tree(self):
        transaction = self.tmp / "transaction"
        transaction.mkdir()
        (self.server / f"{SIBLING}/manifest.json").write_text('{"changed": true}')
        (self.server / "behavior_packs/pack_new").mkdir()
        (self.server / "behavior_packs/pack_new/manifest.json").write_text("{}")
        installer.rollback(self.server, self.backup, transaction)
        files, directories = release.inventory(self.server)
        metadata = release.verify_paired_backup(self.backup)
        self.assertEqual({r["path"]: r["sha256"] for r in files}, {r["path"]: r["sha256"] for r in metadata["files"]})
        self.assertEqual(sorted(directories), sorted(metadata["directories"]))
        self.assertFalse((self.server / "behavior_packs/pack_new").exists())
        self.assertFalse((transaction / "restore-staging").exists())


if __name__ == "__main__":
    unittest.main()
