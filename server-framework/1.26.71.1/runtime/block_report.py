#!/usr/bin/env python3
"""Read-only CLI to inspect active custom blocks and correlate BDS log warnings."""
from __future__ import annotations
import argparse, json, re, sys, unittest
from pathlib import Path
from typing import Any

DEFAULT_WORLD = "Central Town Device Test"
EXPECTED_PACKS = {
    "0db99973-12b3-4c67-abbb-90e4726e73e1": ("Gravestones", 9),
    "8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d": ("Central Bank Economy", 5),
    "b8e4f9c2-3d6a-4f85-9c2e-7a4b8d1f6e9c": ("BedrockAdvancements", 1),
}
_COMMENT_RE = re.compile(r'"(?:\\.|[^"\\])*"|//[^\n]*|/\*[\s\S]*?\*/')
_COMMA_RE = re.compile(r'"(?:\\.|[^"\\])*"|,\s*(?=[}\]])')
_WARN_RE = re.compile(r"\b(?:WARN(?:ING)?|ERROR|CRITICAL|FATAL)\b", re.I)
_BLOCK_HINT_RE = re.compile(r"(?:\bblocks?\b|blocks/|minecraft:(?:block|destructible_by_mining|collision_box|destroy_time)|seconds_to_destroy|collision_box|destroy_time)", re.I)


class ReportError(RuntimeError):
    """Raised when required paths, block schemas, or pack block counts fail validation."""


def parse_jsonc(text: str) -> Any:
    """Parse JSON or JSONC text (comments, trailing commas, UTF-8 BOM)."""
    no_c = _COMMENT_RE.sub(lambda m: m.group(0) if m.group(0).startswith('"') else " ", text.lstrip("\ufeff"))
    return json.loads(_COMMA_RE.sub(lambda m: m.group(0) if m.group(0).startswith('"') else "", no_c))


def _extract_mc(comp: dict[str, Any]) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    """Extract mining and collision field metadata from a components mapping."""
    mining: dict[str, Any] = {}
    if "minecraft:destructible_by_mining" in comp:
        val = comp["minecraft:destructible_by_mining"]
        mining = {"destructible_by_mining": val, **({"seconds_to_destroy": val["seconds_to_destroy"]} if isinstance(val, dict) and "seconds_to_destroy" in val else {})}
    if "minecraft:destroy_time" in comp:
        mining["destroy_time"] = comp["minecraft:destroy_time"]
    if "minecraft:collision_box" not in comp:
        return (mining or None), None
    cb = comp["minecraft:collision_box"]
    form = "boolean" if isinstance(cb, bool) else "array" if isinstance(cb, list) else "object" if isinstance(cb, dict) else type(cb).__name__
    return (mining or None), {"form": form, "value": cb}


def build_report(world_name: str, active_packs: list[dict[str, Any]], pack_blocks: dict[str, dict[str, str]], log_text: str, pack_names: dict[str, str] | None = None) -> dict[str, Any]:
    """Validate active block counts and correlate warning/error log lines in memory."""
    names, blocks, counts, seen = pack_names or {}, [], {}, set()
    for entry in active_packs:
        if not isinstance(entry, dict) or not isinstance(entry.get("pack_id"), str):
            raise ReportError("Invalid entry in world_behavior_packs.json")
        pid = entry["pack_id"].strip().lower()
        if pid in seen:
            continue
        seen.add(pid)
        pack_name, files = names.get(pid) or EXPECTED_PACKS.get(pid, (pid, 0))[0], pack_blocks.get(pid, {})
        counts[pid] = len(files)
        for rel_file, raw in sorted(files.items()):
            doc = parse_jsonc(raw)
            bobj = doc.get("minecraft:block") if isinstance(doc, dict) else None
            ident = bobj.get("description", {}).get("identifier") if isinstance(bobj, dict) and isinstance(bobj.get("description"), dict) else None
            if not isinstance(bobj, dict) or not isinstance(ident, str) or not ident:
                raise ReportError(f"Invalid block definition in {pid}:{rel_file}")
            mining, collision = _extract_mc(bobj.get("components") if isinstance(bobj.get("components"), dict) else {})
            perms = [{"index": i, "condition": p.get("condition"), "mining": pm, "collision": pc} for i, p in enumerate(bobj.get("permutations") or []) if isinstance(p, dict) and isinstance(p.get("components"), dict) for pm, pc in [_extract_mc(p["components"])] if pm is not None or pc is not None]
            blocks.append({"pack": {"uuid": pid, "name": pack_name}, "relative_file": rel_file, "format_version": doc.get("format_version"), "identifier": ident, "mining": mining, "collision": collision, "permutations": perms, "log_lines": []})
    for pid, (label, expected) in EXPECTED_PACKS.items():
        if pid not in seen or counts.get(pid, 0) != expected:
            raise ReportError(f"Expected {expected} blocks for {label} ({pid}), found {counts.get(pid, 0)} (active={pid in seen})")
    if (extra := {pid: c for pid, c in counts.items() if c and pid not in EXPECTED_PACKS}) or len(blocks) != 15:
        raise ReportError(f"Unexpected block counts: total={len(blocks)}, extra={extra}")
    matchers = [(re.compile(rf"(?:^|[^A-Za-z0-9_.-]){re.escape(Path(b['relative_file']).name)}(?:$|[^A-Za-z0-9_])", re.I), re.compile(rf"(?:^|[^A-Za-z0-9_:-]){re.escape(b['identifier'])}(?:$|[^A-Za-z0-9_:-])", re.I)) for b in blocks]
    unmatched: list[str] = []
    for line in log_text.splitlines():
        if line.strip() and _WARN_RE.search(line):
            hits = [b["log_lines"].append(line) for b, pats in zip(blocks, matchers) if any(p.search(line) for p in pats)]
            if not hits and _BLOCK_HINT_RE.search(line):
                unmatched.append(line)
    return {"world": world_name, "behavior_verified": False, "note": "No warnings does not confirm clean runtime behavior; verify mining, collision, placement, rotation, and drops.", "expected_total": 15, "total_blocks": len(blocks), "pack_counts": {EXPECTED_PACKS[k][0]: counts[k] for k in EXPECTED_PACKS}, "blocks": blocks, "unmatched_block_warnings": unmatched}


def inspect_server(server_root: Path, log_path: Path, world_name: str = DEFAULT_WORLD) -> dict[str, Any]:
    """Read active packs, block JSONs, and log file from disk, then build report."""
    world_packs = server_root / "worlds" / world_name / "world_behavior_packs.json"
    if not server_root.exists() or not world_packs.exists() or not log_path.is_file():
        raise ReportError(f"Missing required path: {server_root}, {world_packs}, or {log_path}")
    active = parse_jsonc(world_packs.read_text(encoding="utf-8"))
    if not isinstance(active, list):
        raise ReportError(f"world_behavior_packs.json must be a JSON array: {world_packs}")
    pack_blocks, pack_names = {}, {}
    for entry in active:
        raw_id = entry.get("pack_id") if isinstance(entry, dict) else None
        if not isinstance(raw_id, str):
            raise ReportError("Invalid pack_id in world_behavior_packs.json")
        pid = raw_id.strip().lower()
        pdir = next((server_root / "behavior_packs" / f"pack_{c}" for c in (raw_id.strip(), pid) if (server_root / "behavior_packs" / f"pack_{c}").is_dir()), None)
        if pdir is None:
            raise ReportError(f"Missing active behavior pack directory: {server_root / 'behavior_packs' / f'pack_{pid}'}")
        if (mfile := pdir / "manifest.json").is_file() and isinstance((mdata := parse_jsonc(mfile.read_text(encoding="utf-8"))), dict) and isinstance(mdata.get("header"), dict) and isinstance(mdata["header"].get("name"), str):
            pack_names[pid] = mdata["header"]["name"]
        bdir = pdir / "blocks"
        pack_blocks[pid] = {p.relative_to(pdir).as_posix(): p.read_text(encoding="utf-8") for p in sorted(bdir.rglob("*.json")) if p.is_file()} if bdir.is_dir() else {}
    return build_report(world_name, active, pack_blocks, log_path.read_text(encoding="utf-8", errors="replace"), pack_names)


def run_self_tests() -> None:
    """Run in-memory unit tests covering positive, missing-count, and log-matching cases."""
    def mk(ident: str, fmt: str = "1.21.40", cb: Any = None, pcb: Any = None) -> str:
        blk = {"description": {"identifier": ident}, "components": {"minecraft:destructible_by_mining": {"seconds_to_destroy": 2.0}, "minecraft:collision_box": cb or {"origin": [-8, 0, -8], "size": [16, 16, 16]}}, **({"permutations": [{"condition": "q.block_state('facing') == 1", "components": {"minecraft:collision_box": pcb}}]} if pcb is not None else {})}
        return json.dumps({"format_version": fmt, "minecraft:block": blk})
    class BlockReportTests(unittest.TestCase):
        def setUp(self) -> None:
            self.ids = list(EXPECTED_PACKS)
            self.active = [{"pack_id": pid, "version": [1, 0, 0]} for pid in self.ids]
            self.packs = {self.ids[0]: {f"blocks/grave_{i}.json": mk(f"grave:block_{i}", "1.21.0", pcb=[{"origin": [-4, 0, -4], "size": [8, 8, 8]}]) for i in range(9)}, self.ids[1]: {f"blocks/nested/econ_{i}.json": mk(f"economy:block_{i}", cb=True) for i in range(5)}, self.ids[2]: {"blocks/lectern.json": mk("adv:lectern")}, "inactive-uuid": {"blocks/ignored.json": mk("x:ignored")}}
        def test_positive_and_no_clean_claim(self) -> None:
            rep = build_report(DEFAULT_WORLD, self.active, self.packs, "[INFO] Server started\n")
            self.assertEqual((rep["total_blocks"], rep["behavior_verified"], rep["pack_counts"]), (15, False, {"Gravestones": 9, "Central Bank Economy": 5, "BedrockAdvancements": 1}))
            self.assertEqual((rep["blocks"][0]["permutations"][0]["collision"]["form"], rep["blocks"][9]["collision"]["form"]), ("array", "boolean"))
        def test_missing_count_and_missing_files_fail(self) -> None:
            self.packs[self.ids[0]].pop("blocks/grave_8.json")
            self.assertRaises(ReportError, build_report, DEFAULT_WORLD, self.active, self.packs, "")
            self.assertRaises(ReportError, inspect_server, Path("/nonexistent/server_root"), Path("/nonexistent/bds.log"))
        def test_log_matching_and_unmatched(self) -> None:
            rep = build_report(DEFAULT_WORLD, self.active, self.packs, "[WARN] [Blocks] blocks/grave_0.json uses seconds_to_destroy\n[ERROR] Block economy:block_2 invalid collision_box\n[WARN] [Blocks] economy:block_20 unrelated\n[INFO] adv:lectern ok\n")
            by_id = {b["identifier"]: b for b in rep["blocks"]}
            self.assertEqual((len(by_id["grave:block_0"]["log_lines"]), len(by_id["economy:block_2"]["log_lines"]), by_id["adv:lectern"]["log_lines"]), (1, 1, []))
            self.assertEqual(rep["unmatched_block_warnings"], ["[WARN] [Blocks] economy:block_20 unrelated"])
    if not unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(BlockReportTests)).wasSuccessful(): sys.exit(1)

def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Inspect active custom block definitions and correlate BDS log warnings.")
    for opt, kw in [("server_root", {"nargs": "?"}), ("log", {"nargs": "?"}), ("--world", {"default": DEFAULT_WORLD}), ("--self-test", {"action": "store_true"})]:
        p.add_argument(opt, **kw)
    args = p.parse_args(argv)
    if args.self_test:
        return run_self_tests() or 0
    if not args.server_root or not args.log:
        p.error("SERVER_ROOT and LOG are required unless --self-test is provided")
    try:
        print(json.dumps(inspect_server(Path(args.server_root), Path(args.log), args.world), indent=2))
        return 0
    except (ReportError, OSError, json.JSONDecodeError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

if __name__ == "__main__":
    raise SystemExit(main())
