#!/usr/bin/env python3
"""Verify the WorldBorder BP 1.26.71.1 manifest port and script tree parity."""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Any

WORLDBORDER_REL = Path("source/server-addons/compatibility/vendor/worldborder")
OLD_REL = Path("server-framework/1.26.60.6") / WORLDBORDER_REL
NEW_REL = Path("server-framework/1.26.71.1") / WORLDBORDER_REL

EXPECTED_RP_UUID = "a7f3c8e2-5d91-4b3a-9c6f-2e8d4a1b7f9c"
OLD_VERSION = [4, 1, 0]
NEW_VERSION = [4, 1, 1]
OLD_MIN_ENGINE = [1, 26, 60]
NEW_MIN_ENGINE = [1, 26, 71]
OLD_SERVER_DEP = "2.12.0-beta"
NEW_SERVER_DEP = "2.13.0-beta"
PRESERVED_UI_DEP = "2.2.0"


class BorderCheckError(AssertionError):
    """Raised when WorldBorder port verification fails."""


def _load_json(path: Path) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise BorderCheckError(f"failed to load JSON {path}: {exc}") from exc
    if not isinstance(data, dict):
        raise BorderCheckError(f"manifest root must be a JSON object: {path}")
    return data


def _find_unique(items: Any, predicate: Any, label: str) -> dict[str, Any]:
    if not isinstance(items, list):
        raise BorderCheckError(f"expected list for {label}")
    matches = [item for item in items if isinstance(item, dict) and predicate(item)]
    if len(matches) != 1:
        raise BorderCheckError(f"expected exactly 1 {label}, found {len(matches)}")
    return matches[0]


def build_expected_manifest(old_manifest: dict[str, Any]) -> dict[str, Any]:
    """Derive the exact expected 1.26.71.1 manifest from the 1.26.60.6 baseline."""
    expected = copy.deepcopy(old_manifest)

    header = expected.get("header")
    if not isinstance(header, dict):
        raise BorderCheckError("old manifest missing header object")
    if header.get("version") != OLD_VERSION:
        raise BorderCheckError(f"unexpected old header.version: {header.get('version')!r}")
    if header.get("min_engine_version") != OLD_MIN_ENGINE:
        raise BorderCheckError(
            f"unexpected old header.min_engine_version: {header.get('min_engine_version')!r}"
        )
    header["version"] = list(NEW_VERSION)
    header["min_engine_version"] = list(NEW_MIN_ENGINE)

    script_mod = _find_unique(
        expected.get("modules"),
        lambda m: m.get("type") == "script",
        "script module",
    )
    if script_mod.get("version") != OLD_VERSION:
        raise BorderCheckError(f"unexpected old script module version: {script_mod.get('version')!r}")
    script_mod["version"] = list(NEW_VERSION)

    deps = expected.get("dependencies")
    server_dep = _find_unique(
        deps,
        lambda d: d.get("module_name") == "@minecraft/server",
        "@minecraft/server dependency",
    )
    if server_dep.get("version") != OLD_SERVER_DEP:
        raise BorderCheckError(f"unexpected old @minecraft/server version: {server_dep.get('version')!r}")
    server_dep["version"] = NEW_SERVER_DEP

    ui_dep = _find_unique(
        deps,
        lambda d: d.get("module_name") == "@minecraft/server-ui",
        "@minecraft/server-ui dependency",
    )
    if ui_dep.get("version") != PRESERVED_UI_DEP:
        raise BorderCheckError(f"unexpected old @minecraft/server-ui version: {ui_dep.get('version')!r}")

    rp_dep = _find_unique(
        deps,
        lambda d: d.get("uuid") == EXPECTED_RP_UUID,
        "paired RP dependency",
    )
    if rp_dep.get("version") != OLD_VERSION:
        raise BorderCheckError(f"unexpected old paired RP version: {rp_dep.get('version')!r}")
    rp_dep["version"] = list(NEW_VERSION)

    return expected


def _collect_diffs(expected: Any, actual: Any, path: str = "$") -> list[str]:
    if type(expected) is not type(actual):
        return [f"{path}: expected {expected!r}, got {actual!r}"]
    if isinstance(expected, dict):
        diffs: list[str] = []
        for key in sorted(set(expected) | set(actual)):
            if key not in expected:
                diffs.append(f"{path}.{key}: unexpected key {actual[key]!r}")
            elif key not in actual:
                diffs.append(f"{path}.{key}: missing key (expected {expected[key]!r})")
            else:
                diffs.extend(_collect_diffs(expected[key], actual[key], f"{path}.{key}"))
        return diffs
    if isinstance(expected, list):
        if len(expected) != len(actual):
            return [f"{path}: list length expected {len(expected)}, got {len(actual)}"]
        diffs = []
        for idx, (exp_item, act_item) in enumerate(zip(expected, actual)):
            diffs.extend(_collect_diffs(exp_item, act_item, f"{path}[{idx}]"))
        return diffs
    if expected != actual:
        return [f"{path}: expected {expected!r}, got {actual!r}"]
    return []


def hash_script_tree(scripts_dir: Path) -> dict[str, str]:
    """Return sorted relative POSIX path -> SHA-256 hex digest for all script files."""
    if not scripts_dir.is_dir() or scripts_dir.is_symlink():
        raise BorderCheckError(f"scripts directory missing or symlinked: {scripts_dir}")

    hashes: dict[str, str] = {}
    for entry in sorted(scripts_dir.rglob("*")):
        if entry.is_symlink():
            raise BorderCheckError(f"symlink not allowed in scripts tree: {entry}")
        if entry.is_file():
            rel = entry.relative_to(scripts_dir).as_posix()
            hashes[rel] = hashlib.sha256(entry.read_bytes()).hexdigest()

    if "main.js" not in hashes:
        raise BorderCheckError(f"scripts/main.js missing in {scripts_dir}")
    return hashes


def verify_worldborder(old_dir: Path, new_dir: Path) -> dict[str, Any]:
    """Verify manifest delta and script tree hash parity between old and new WorldBorder."""
    old_manifest = _load_json(old_dir / "manifest.json")
    new_manifest = _load_json(new_dir / "manifest.json")
    expected_manifest = build_expected_manifest(old_manifest)

    diffs = _collect_diffs(expected_manifest, new_manifest)
    if diffs:
        raise BorderCheckError("manifest mismatch:\n  " + "\n  ".join(diffs))

    old_hashes = hash_script_tree(old_dir / "scripts")
    new_hashes = hash_script_tree(new_dir / "scripts")
    if old_hashes != new_hashes:
        only_old = sorted(set(old_hashes) - set(new_hashes))
        only_new = sorted(set(new_hashes) - set(old_hashes))
        changed = sorted(
            k for k in set(old_hashes) & set(new_hashes) if old_hashes[k] != new_hashes[k]
        )
        raise BorderCheckError(
            f"script tree mismatch (only_old={only_old}, only_new={only_new}, changed={changed})"
        )

    return {
        "script_files_verified": len(new_hashes),
        "version": NEW_VERSION,
        "min_engine_version": NEW_MIN_ENGINE,
        "server_dependency": NEW_SERVER_DEP,
        "ui_dependency": PRESERVED_UI_DEP,
    }


class WorldBorderSelfTests(unittest.TestCase):
    """Self-tests covering valid repo/synthetic ports and negative failure cases."""

    repo_root = Path(__file__).resolve().parents[3]

    def _copy_fixture_pair(self, tmpdir: str) -> tuple[Path, Path]:
        root = Path(tmpdir)
        old_dir = root / "old"
        new_dir = root / "new"
        shutil.copytree(self.repo_root / OLD_REL, old_dir)
        shutil.copytree(self.repo_root / NEW_REL, new_dir)
        return old_dir, new_dir

    def test_repo_worldborder_port_is_valid(self) -> None:
        summary = verify_worldborder(self.repo_root / OLD_REL, self.repo_root / NEW_REL)
        self.assertGreater(summary["script_files_verified"], 0)
        self.assertEqual(summary["version"], NEW_VERSION)
        self.assertEqual(summary["min_engine_version"], NEW_MIN_ENGINE)
        self.assertEqual(summary["server_dependency"], NEW_SERVER_DEP)
        self.assertEqual(summary["ui_dependency"], PRESERVED_UI_DEP)

    def test_negative_unexpected_ui_bump_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            old_dir, new_dir = self._copy_fixture_pair(tmpdir)
            manifest_path = new_dir / "manifest.json"
            data = _load_json(manifest_path)
            for dep in data["dependencies"]:
                if dep.get("module_name") == "@minecraft/server-ui":
                    dep["version"] = "2.5.0-beta"
            manifest_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")

            with self.assertRaisesRegex(BorderCheckError, r"2\.2\.0.*2\.5\.0-beta"):
                verify_worldborder(old_dir, new_dir)

    def test_negative_missing_required_bump_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            old_dir, new_dir = self._copy_fixture_pair(tmpdir)
            manifest_path = new_dir / "manifest.json"
            data = _load_json(manifest_path)
            data["header"]["min_engine_version"] = list(OLD_MIN_ENGINE)
            manifest_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")

            with self.assertRaisesRegex(BorderCheckError, r"min_engine_version"):
                verify_worldborder(old_dir, new_dir)

    def test_negative_uuid_change_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            old_dir, new_dir = self._copy_fixture_pair(tmpdir)
            manifest_path = new_dir / "manifest.json"
            data = _load_json(manifest_path)
            data["header"]["uuid"] = "00000000-0000-0000-0000-000000000000"
            manifest_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")

            with self.assertRaisesRegex(BorderCheckError, r"header\.uuid"):
                verify_worldborder(old_dir, new_dir)

    def test_negative_script_hash_drift_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            old_dir, new_dir = self._copy_fixture_pair(tmpdir)
            main_js = new_dir / "scripts" / "main.js"
            main_js.write_text(main_js.read_text(encoding="utf-8") + "\n// drift\n", encoding="utf-8")

            with self.assertRaisesRegex(BorderCheckError, r"script tree mismatch"):
                verify_worldborder(old_dir, new_dir)


def _run_self_tests() -> int:
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(WorldBorderSelfTests)
    result = unittest.TextTestRunner(stream=sys.stdout, verbosity=2).run(suite)
    return 0 if result.wasSuccessful() else 1


def main(argv: list[str] | None = None) -> int:
    if sys.version_info < (3, 10):
        raise SystemExit("Python 3.10+ is required")

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--repo-root",
        type=Path,
        default=Path(__file__).resolve().parents[3],
        help="Repository root containing server-framework/1.26.60.6 and 1.26.71.1",
    )
    parser.add_argument(
        "--self-test",
        action="store_true",
        help="Run built-in positive and negative verification self-tests",
    )
    args = parser.parse_args(argv)

    if args.self_test:
        WorldBorderSelfTests.repo_root = args.repo_root.resolve()
        return _run_self_tests()

    try:
        summary = verify_worldborder(args.repo_root / OLD_REL, args.repo_root / NEW_REL)
    except BorderCheckError as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        return 1

    print(
        "OK: WorldBorder 1.26.71.1 manifest matches port spec; "
        f"{summary['script_files_verified']} script files match 1.26.60.6 hashes"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
