#!/usr/bin/env python3
"""Read-only Build 58 pack inventory verifier (stdlib only, Python 3.10+)."""
from __future__ import annotations

import argparse, hashlib, io, json, os, re, sys, unittest
from pathlib import Path, PurePosixPath
from typing import Any

DEFAULT_WORLD = "Central Town Device Test"
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
CATEGORIES = (("behavior_packs", "world_behavior_packs.json", 6), ("resource_packs", "world_resource_packs.json", 8))

class VerificationError(Exception):
    """Raised when inventory verification or input safety fails."""

def _int0(v: Any) -> bool: return isinstance(v, int) and not isinstance(v, bool) and v >= 0
def _ver3(v: Any) -> bool: return isinstance(v, list) and len(v) == 3 and all(_int0(x) for x in v)
def _seg(name: str, label: str) -> str:
    if not name or name in {".", ".."} or any(c in name for c in ("/", "\\", "\x00")): raise VerificationError(f"Unsafe {label}: {name!r}")
    return name
def _uuid(val: Any, label: str) -> str:
    if not isinstance(val, str) or not UUID_RE.match(val): raise VerificationError(f"Unsafe or invalid UUID for {label}: {val!r}")
    return val
def _tree_digest(entries: list[tuple[str, int, bytes]]) -> tuple[int, int, str]:
    h, total = hashlib.sha256(), 0
    for rel, size, digest in sorted(entries, key=lambda item: item[0]): h.update(rel.encode("utf-8") + b"\x00" + digest); total += size
    return len(entries), total, h.hexdigest()

class DiskFS:
    """Read-only filesystem adapter rejecting symlinks and unsafe entries."""
    def require_dir(self, p: Path) -> None:
        if p.is_symlink() or not p.is_dir(): raise VerificationError(f"Missing or invalid directory: {p}")
    def read_bytes(self, p: Path) -> bytes:
        if p.is_symlink() or not p.is_file(): raise VerificationError(f"Missing or invalid file: {p}")
        return p.read_bytes()
    def scan_pack(self, pack_dir: Path) -> list[tuple[str, int, bytes]]:
        self.require_dir(pack_dir); out, stack = [], [(pack_dir, ())]
        while stack:
            cur, rel = stack.pop()
            with os.scandir(cur) as it:
                for e in it:
                    name = _seg(e.name, "pack entry")
                    if e.is_symlink(): raise VerificationError(f"Symlink rejected: {e.path}")
                    parts = rel + (name,)
                    if e.is_dir(follow_symlinks=False): stack.append((Path(e.path), parts))
                    elif e.is_file(follow_symlinks=False): data = Path(e.path).read_bytes(); out.append(("/".join(parts), len(data), hashlib.sha256(data).digest()))
                    else: raise VerificationError(f"Unsupported file type: {e.path}")
        return out
class MemoryFS:
    """In-memory filesystem adapter for write-free self-tests."""
    def __init__(self, files: dict[str, bytes], dirs: set[str], symlinks: set[str] | None = None):
        self.files = {self._norm(k): v for k, v in files.items()}
        self.symlinks = {self._norm(s) for s in (symlinks or set())}
        self.dirs = {self._norm(d) for d in dirs} | {str(par) for p in self.files for par in PurePosixPath(p).parents if str(par) not in {".", "/"}}
    @staticmethod
    def _norm(p: Path | str) -> str: return PurePosixPath(str(p).replace("\\", "/")).as_posix().rstrip("/") or "."
    def require_dir(self, p: Path) -> None:
        if (k := self._norm(p)) in self.symlinks or k not in self.dirs: raise VerificationError(f"Missing or invalid directory: {p}")
    def read_bytes(self, p: Path) -> bytes:
        if (k := self._norm(p)) in self.symlinks or k not in self.files: raise VerificationError(f"Missing or invalid file: {p}")
        return self.files[k]
    def scan_pack(self, pack_dir: Path) -> list[tuple[str, int, bytes]]:
        self.require_dir(pack_dir); prefix = self._norm(pack_dir) + "/"
        if any(s.startswith(prefix) for s in self.symlinks): raise VerificationError(f"Symlink rejected inside {pack_dir}")
        return [("/".join(_seg(s, "pack entry") for s in p[len(prefix):].split("/")), len(d), hashlib.sha256(d).digest()) for p, d in self.files.items() if p.startswith(prefix)]

def verify_inventory(server_root: Path, inventory_path: Path, world_name: str = DEFAULT_WORLD, fs: Any = None) -> dict[str, Any]:
    """Verify sealed Build 58 activation lists and pack trees against inventory JSON."""
    fs = fs or DiskFS(); _seg(world_name, "world name"); world_dir = server_root / "worlds" / world_name
    for d in (server_root, server_root / "worlds", world_dir, server_root / "behavior_packs", server_root / "resource_packs"): fs.require_dir(d)
    inv = json.loads(fs.read_bytes(inventory_path).decode("utf-8"))
    if not isinstance(inv, dict) or not isinstance(inv.get("activation_file_sha256"), dict): raise VerificationError("Invalid inventory structure")
    total_files, total_bytes, packs = 0, 0, []
    for cat, act_name, count in CATEGORIES:
        exp_sha = inv["activation_file_sha256"].get(act_name)
        if not isinstance(exp_sha, str) or not SHA256_RE.match(exp_sha): raise VerificationError(f"Invalid activation hash: {act_name}")
        raw_act = fs.read_bytes(world_dir / act_name)
        if hashlib.sha256(raw_act).hexdigest() != exp_sha: raise VerificationError(f"Activation hash mismatch: {act_name}")
        act_rows, inv_packs = json.loads(raw_act.decode("utf-8")), inv.get(cat)
        if not isinstance(inv_packs, list) or len(inv_packs) != count or not isinstance(act_rows, list) or len(act_rows) != count: raise VerificationError(f"Expected {count} entries for {cat}")
        seen: set[str] = set()
        for idx, (exp, row) in enumerate(zip(inv_packs, act_rows), start=1):
            if not isinstance(exp, dict) or not isinstance(row, dict) or ("position" in exp and exp["position"] != idx): raise VerificationError(f"Invalid or out-of-order entry in {cat} at {idx}")
            uid = _uuid(exp.get("uuid"), f"{cat}[{idx}].uuid")
            if uid in seen: raise VerificationError(f"Duplicate UUID in {cat}: {uid}")
            seen.add(uid); exp_tree = exp.get("tree_sha256")
            if not _ver3(exp.get("version")) or not _int0(exp.get("files")) or not _int0(exp.get("bytes")) or not isinstance(exp_tree, str) or not SHA256_RE.match(exp_tree): raise VerificationError(f"Invalid metadata for {cat} {uid}")
            if _uuid(row.get("pack_id"), f"{act_name}[{idx}].pack_id") != uid or not _ver3(row.get("version")) or row["version"] != exp["version"]: raise VerificationError(f"Activation mismatch in {act_name} at {idx}")
            f_cnt, b_cnt, tree_sha = _tree_digest(fs.scan_pack(server_root / cat / f"pack_{uid}"))
            if (f_cnt, b_cnt, tree_sha) != (exp["files"], exp["bytes"], exp_tree): raise VerificationError(f"Pack tree mismatch for {cat}/pack_{uid}")
            total_files, total_bytes = total_files + f_cnt, total_bytes + b_cnt; packs.append({"category": cat, "uuid": uid, "version": exp["version"], "files": f_cnt, "bytes": b_cnt})
    return {"ok": True, "world": world_name, "behavior_packs": 6, "resource_packs": 8, "total_files": total_files, "total_bytes": total_bytes, "packs": packs}

def _build_fixture() -> tuple[dict[str, bytes], set[str]]:
    inv: dict[str, Any] = {"activation_file_sha256": {}, "behavior_packs": [], "resource_packs": []}
    files, dirs = {"srv/behavior_packs/pack_ffffffff-ffff-4fff-8fff-ffffffffffff/manifest.json": b"{}"}, {"srv", "srv/worlds", f"srv/worlds/{DEFAULT_WORLD}", "srv/behavior_packs", "srv/resource_packs"}
    for cat, act_name, count in CATEGORIES:
        prefix, rows = ("00000000-0000-4000-8000-0000000000" if cat == "behavior_packs" else "10000000-0000-4000-8000-0000000000"), []
        for i in range(1, count + 1):
            uid, ver, pdir = f"{prefix}{i:02d}", [1, 0, i], f"srv/{cat}/pack_{prefix}{i:02d}"
            pfiles = {f"{pdir}/.hidden": b"dot", f"{pdir}/sub/data.json": f'{{"i":{i}}}'.encode()}; files.update(pfiles)
            f_cnt, b_cnt, tree_sha = _tree_digest([(k[len(pdir) + 1:], len(v), hashlib.sha256(v).digest()) for k, v in pfiles.items()])
            inv[cat].append({"position": i, "uuid": uid, "version": ver, "files": f_cnt, "bytes": b_cnt, "tree_sha256": tree_sha}); rows.append({"pack_id": uid, "version": ver})
        raw = json.dumps(rows).encode("utf-8"); files[f"srv/worlds/{DEFAULT_WORLD}/{act_name}"] = raw; inv["activation_file_sha256"][act_name] = hashlib.sha256(raw).hexdigest()
    files["inv.json"] = json.dumps(inv).encode("utf-8"); return files, dirs
def _run_self_tests() -> dict[str, Any]:
    bp1, w_bp = "srv/behavior_packs/pack_00000000-0000-4000-8000-000000000001", f"srv/worlds/{DEFAULT_WORLD}/world_behavior_packs.json"
    def mj(path: str, fn: Any, rehash: str | None = None) -> Any:
        def _run(f: dict[str, bytes], d: set[str], s: set[str]) -> None:
            obj = json.loads(f[path]); fn(obj); f[path] = json.dumps(obj).encode()
            if rehash: inv = json.loads(f["inv.json"]); inv["activation_file_sha256"][rehash] = hashlib.sha256(f[path]).hexdigest(); f["inv.json"] = json.dumps(inv).encode()
        return _run
    class InventoryTests(unittest.TestCase):
        def test_valid(self) -> None:
            f, d = _build_fixture(); res = verify_inventory(Path("srv"), Path("inv.json"), fs=MemoryFS(f, d))
            self.assertEqual((res["ok"], res["behavior_packs"], res["resource_packs"], res["total_files"]), (True, 6, 8, 28))
        def test_failures(self) -> None:
            cases = [
                ("changed_bytes", lambda f, d, s: f.__setitem__(f"{bp1}/.hidden", b"mod"), DEFAULT_WORLD), ("missing_file", lambda f, d, s: f.pop(f"{bp1}/sub/data.json"), DEFAULT_WORLD),
                ("missing_dir", lambda f, d, s: (f.pop(f"{bp1}/.hidden"), f.pop(f"{bp1}/sub/data.json"), d.discard(bp1)), DEFAULT_WORLD), ("act_hash", lambda f, d, s: f.__setitem__(w_bp, f[w_bp] + b" "), DEFAULT_WORLD),
                ("act_order", mj(w_bp, lambda r: r.__setitem__(slice(0, 2), [r[1], r[0]]), "world_behavior_packs.json"), DEFAULT_WORLD), ("act_version", mj(w_bp, lambda r: r[0].__setitem__("version", [9, 9, 9]), "world_behavior_packs.json"), DEFAULT_WORLD),
                ("wrong_count", mj("inv.json", lambda inv: inv["behavior_packs"].pop()), DEFAULT_WORLD), ("unsafe_uuid", mj("inv.json", lambda inv: inv["behavior_packs"][0].__setitem__("uuid", "../../evil")), DEFAULT_WORLD),
                ("symlink_file", lambda f, d, s: s.add(f"{bp1}/.hidden"), DEFAULT_WORLD), ("symlink_dir", lambda f, d, s: s.add(bp1), DEFAULT_WORLD),
                ("traversal", lambda f, d, s: f.__setitem__(f"{bp1}/../leak", b"x"), DEFAULT_WORLD), ("unsafe_world", lambda f, d, s: None, "../evil"),
            ]
            for label, mutator, world in cases:
                with self.subTest(case=label):
                    f, d = _build_fixture(); syms: set[str] = set(); mutator(f, d, syms)
                    with self.assertRaises(VerificationError): verify_inventory(Path("srv"), Path("inv.json"), world_name=world, fs=MemoryFS(f, d, syms))
    result = unittest.TextTestRunner(stream=io.StringIO(), verbosity=0).run(unittest.defaultTestLoader.loadTestsFromTestCase(InventoryTests))
    if not result.wasSuccessful(): raise VerificationError(f"Self-test failed: {len(result.failures)} failures, {len(result.errors)} errors")
    return {"ok": True, "self_test": True, "tests_run": result.testsRun, "subtests_checked": 12}

def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify sealed Build 58 pack inventory.")
    parser.add_argument("server_root", nargs="?", type=Path); parser.add_argument("inventory_json", nargs="?", type=Path)
    parser.add_argument("--world", default=DEFAULT_WORLD); parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args(argv)
    try:
        out = _run_self_tests() if args.self_test else (parser.error("SERVER_ROOT and INVENTORY_JSON are required") if (args.server_root is None or args.inventory_json is None) else verify_inventory(args.server_root, args.inventory_json, args.world))
        print(json.dumps(out, indent=2)); return 0
    except (VerificationError, OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, indent=2)); return 1
if __name__ == "__main__": sys.exit(main())
