#!/usr/bin/env python3
"""Independent stdlib fail-closed re-verifier for the final private release ZIP."""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import re
import stat
import sys
import tempfile
import unittest
import warnings
import zipfile
import zlib
from pathlib import Path
from typing import Any

UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
PACK_DIR_RE = re.compile(r"^pack_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$")
SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
DRIVE_PREFIX_RE = re.compile(r"^[A-Za-z]:")

ALLOWED_TOP_DIRS = frozenset({"behavior_packs", "resource_packs", "worlds", "config"})
ALLOWED_ROOT_FILES = frozenset({"files.json", "changes.json"})
ALLOWED_PACK_COUNTS = frozenset({(6, 8), (7, 9)})
WORLD_ACT_FILES = (
    ("behavior_packs", "world_behavior_packs.json"),
    ("resource_packs", "world_resource_packs.json"),
)

FORBIDDEN_BASENAMES = frozenset({
    "bedrock_server",
    "bedrock_server.exe",
    "bedrock_server_symbols.debug",
    "bedrock_server.pdb",
    "endstone",
    "server.properties",
    "allowlist.json",
    "whitelist.json",
    "allowlist",
    "whitelist",
    "ops.json",
    "banned-players.json",
    "banned-ips.json",
    "level.dat",
    "level.dat_old",
    "levelname.txt",
    "current",
    "lock",
    ".env",
    ".npmrc",
    ".netrc",
    ".pypirc",
    "credentials.json",
    "secrets.json",
    "secret.json",
})

FORBIDDEN_EXTENSIONS = frozenset({
    ".ldb",
    ".sst",
    ".vlog",
    ".sqlite",
    ".sqlite3",
    ".db",
    ".exe",
    ".dll",
    ".so",
    ".dylib",
    ".whl",
    ".pem",
    ".key",
    ".p12",
    ".pfx",
    ".jks",
    ".keystore",
    ".py",
    ".pyc",
    ".pyo",
    ".sh",
    ".bash",
    ".zsh",
    ".ps1",
    ".bat",
    ".cmd",
    ".ts",
    ".tsx",
    ".mjs",
    ".cjs",
})

FORBIDDEN_TEST_JS_RE = re.compile(
    r"^(?:probe|test|tests|smoke|harness|.*_probe|probe_.*|.*_bundle|.*\.test|.*\.spec|.*_test|test_.*)\.js$",
    re.IGNORECASE,
)
FORBIDDEN_BASENAME_RE = re.compile(
    r"^(?:\.env\..+|manifest-\d+|id_rsa.*|id_ed25519.*|id_ecdsa.*|service-account.*\.json)$",
    re.IGNORECASE,
)
MACHO_MAGICS = frozenset({
    b"\xfe\xed\xfa\xce",
    b"\xfe\xed\xfa\xcf",
    b"\xce\xfa\xed\xfe",
    b"\xcf\xfa\xed\xfe",
})

SECRET_PATTERNS: tuple[tuple[str, re.Pattern[bytes]], ...] = (
    ("private key", re.compile(rb"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----")),
    ("AWS access key", re.compile(rb"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("GitHub token", re.compile(rb"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b")),
    ("GitHub PAT", re.compile(rb"\bgithub_pat_[A-Za-z0-9_]{20,}\b")),
    ("Google API key", re.compile(rb"\bAIza[0-9A-Za-z_-]{35}\b")),
    ("Slack token", re.compile(rb"\bxox[baprs]-[0-9A-Za-z-]{10,}\b")),
    ("API secret key", re.compile(rb"\bsk-(?:proj|ant-api\d+)-[A-Za-z0-9_-]{20,}\b")),
    ("live payment key", re.compile(rb"\b(?:sk|rk)_live_[0-9A-Za-z]{20,}\b")),
    ("Tailscale key", re.compile(rb"\btskey-(?:auth|api|client)-[A-Za-z0-9-]{16,}\b")),
    ("Discord webhook", re.compile(rb"https://discord(?:app)?\.com/api/webhooks/\d+/[A-Za-z0-9_-]{20,}")),
    ("JWT credential", re.compile(rb"\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\b")),
)


class VerificationError(Exception):
    """Raised whenever release archive verification fails."""


def _validate_rel_path(raw_path: str, label: str = "path") -> tuple[str, ...]:
    if not isinstance(raw_path, str) or not raw_path:
        raise VerificationError(f"Empty {label}")
    if "\\" in raw_path or "\x00" in raw_path:
        raise VerificationError(f"Unsafe character in {label}: {raw_path!r}")
    if raw_path.startswith("/") or raw_path.endswith("/") or DRIVE_PREFIX_RE.match(raw_path):
        raise VerificationError(f"Non-relative or directory {label}: {raw_path!r}")
    parts = tuple(raw_path.split("/"))
    for seg in parts:
        if not seg or seg in {".", ".."}:
            raise VerificationError(f"Unsafe path segment in {label}: {raw_path!r}")
    return parts


def _record_casefold(
    parts: tuple[str, ...],
    rel: str,
    file_cf: dict[str, str],
    dir_cf: dict[str, str],
    source: str,
) -> None:
    cf = rel.casefold()
    if cf in file_cf:
        raise VerificationError(f"Casefold file collision in {source}: {rel!r} vs {file_cf[cf]!r}")
    if cf in dir_cf:
        raise VerificationError(f"Casefold file/directory collision in {source}: {rel!r} vs {dir_cf[cf]!r}")
    file_cf[cf] = rel
    for i in range(1, len(parts)):
        d_rel = "/".join(parts[:i])
        d_cf = d_rel.casefold()
        if d_cf in file_cf:
            raise VerificationError(f"Casefold directory/file collision in {source}: {d_rel!r} vs {file_cf[d_cf]!r}")
        prev = dir_cf.get(d_cf)
        if prev is not None and prev != d_rel:
            raise VerificationError(f"Casefold directory casing collision in {source}: {d_rel!r} vs {prev!r}")
        dir_cf[d_cf] = d_rel


def _check_top_layout(parts: tuple[str, ...], source: str) -> None:
    if len(parts) == 1:
        if parts[0] not in ALLOWED_ROOT_FILES:
            raise VerificationError(f"Unexpected root file in {source}: {parts[0]!r}")
    elif parts[0] not in ALLOWED_TOP_DIRS:
        raise VerificationError(f"Unexpected top-level directory in {source}: {parts[0]!r}")


def _read_zip_tree(archive: Path) -> tuple[dict[str, bytes], dict[str, str]]:
    if archive.is_symlink() or not archive.is_file():
        raise VerificationError(f"Archive must be a regular non-symlink file: {archive}")
    zip_bytes: dict[str, bytes] = {}
    zip_hashes: dict[str, str] = {}
    file_cf: dict[str, str] = {}
    dir_cf: dict[str, str] = {}
    try:
        with zipfile.ZipFile(archive, "r") as zf:
            bad_member = zf.testzip()
            if bad_member is not None:
                raise VerificationError(f"Corrupted ZIP member CRC: {bad_member!r}")
            for info in zf.infolist():
                name = info.filename
                if info.flag_bits & 0x1:
                    raise VerificationError(f"Encrypted ZIP entry rejected: {name!r}")
                if info.is_dir() or name.endswith("/"):
                    raise VerificationError(f"Directory entry rejected in file-only ZIP: {name!r}")
                mode = stat.S_IFMT(info.external_attr >> 16)
                if stat.S_ISLNK(mode):
                    raise VerificationError(f"Symlink entry rejected in ZIP: {name!r}")
                if mode != 0 and not stat.S_ISREG(mode):
                    raise VerificationError(f"Non-regular file entry rejected in ZIP: {name!r} (mode={oct(mode)})")
                parts = _validate_rel_path(name, "ZIP entry")
                if name in zip_bytes:
                    raise VerificationError(f"Duplicate ZIP entry rejected: {name!r}")
                _record_casefold(parts, name, file_cf, dir_cf, "ZIP")
                _check_top_layout(parts, "ZIP")
                payload = zf.read(info)
                if len(payload) != info.file_size:
                    raise VerificationError(f"ZIP entry size mismatch for {name!r}")
                zip_bytes[name] = payload
                zip_hashes[name] = hashlib.sha256(payload).hexdigest()
    except VerificationError:
        raise
    except (zipfile.BadZipFile, zlib.error, EOFError, RuntimeError, OSError) as exc:
        raise VerificationError(f"Invalid or corrupted ZIP archive {archive}: {exc}") from exc
    return zip_bytes, zip_hashes


def _scan_expected_root(expected_root: Path) -> tuple[dict[str, bytes], dict[str, str]]:
    if expected_root.is_symlink() or not expected_root.is_dir():
        raise VerificationError(f"Expected root must be a non-symlink directory: {expected_root}")
    disk_bytes: dict[str, bytes] = {}
    disk_hashes: dict[str, str] = {}
    file_cf: dict[str, str] = {}
    dir_cf: dict[str, str] = {}
    stack: list[tuple[Path, tuple[str, ...]]] = [(expected_root, ())]
    while stack:
        cur, rel_parts = stack.pop()
        with os.scandir(cur) as it:
            entries = sorted(it, key=lambda e: e.name)
        if not entries:
            raise VerificationError(f"Empty directory rejected in expected_root: {cur}")
        for entry in entries:
            name = entry.name
            if not name or name in {".", ".."} or any(c in name for c in ("/", "\\", "\x00")):
                raise VerificationError(f"Unsafe filesystem entry name: {entry.path!r}")
            if entry.is_symlink():
                raise VerificationError(f"Symlink rejected in expected_root: {entry.path!r}")
            parts = rel_parts + (name,)
            rel = "/".join(parts)
            if entry.is_dir(follow_symlinks=False):
                if len(parts) == 1 and name not in ALLOWED_TOP_DIRS:
                    raise VerificationError(f"Unexpected top-level directory in expected_root: {name!r}")
                if parts[0] == "worlds" and len(parts) >= 3:
                    raise VerificationError(f"Unexpected subdirectory inside world folder: {rel!r}")
                d_cf = rel.casefold()
                if d_cf in file_cf or (d_cf in dir_cf and dir_cf[d_cf] != rel):
                    raise VerificationError(f"Casefold collision in expected_root: {rel!r}")
                dir_cf[d_cf] = rel
                stack.append((Path(entry.path), parts))
            elif entry.is_file(follow_symlinks=False):
                _validate_rel_path(rel, "expected_root file")
                _record_casefold(parts, rel, file_cf, dir_cf, "expected_root")
                _check_top_layout(parts, "expected_root")
                payload = Path(entry.path).read_bytes()
                disk_bytes[rel] = payload
                disk_hashes[rel] = hashlib.sha256(payload).hexdigest()
            else:
                raise VerificationError(f"Unsupported non-regular filesystem entry: {entry.path!r}")
    return disk_bytes, disk_hashes


def _parse_json_strict(raw: bytes, label: str) -> Any:
    try:
        return json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise VerificationError(f"Invalid UTF-8 JSON in {label}: {exc}") from exc


def _verify_manifests(zip_bytes: dict[str, bytes], zip_hashes: dict[str, str]) -> int:
    for req in ("files.json", "changes.json"):
        if req not in zip_bytes:
            raise VerificationError(f"Missing required root file: {req}")

    files_obj = _parse_json_strict(zip_bytes["files.json"], "files.json")
    if not isinstance(files_obj, dict):
        raise VerificationError("files.json must be a JSON object")
    if "files.json" in files_obj:
        raise VerificationError("files.json must not reference itself")

    manifest_paths: set[str] = set()
    for rel, expected_sha in files_obj.items():
        _validate_rel_path(rel, "files.json key")
        if not isinstance(expected_sha, str) or not SHA256_RE.match(expected_sha):
            raise VerificationError(f"Invalid SHA-256 in files.json for {rel!r}")
        if rel not in zip_hashes:
            raise VerificationError(f"files.json references missing archive file: {rel!r}")
        if zip_hashes[rel] != expected_sha:
            raise VerificationError(f"files.json hash mismatch for {rel!r}")
        manifest_paths.add(rel)

    actual_non_manifest = set(zip_hashes) - {"files.json"}
    if manifest_paths != actual_non_manifest:
        extra = sorted(actual_non_manifest - manifest_paths)
        missing = sorted(manifest_paths - actual_non_manifest)
        raise VerificationError(f"files.json tree mismatch: extra={extra[:5]}, missing={missing[:5]}")

    changes_obj = _parse_json_strict(zip_bytes["changes.json"], "changes.json")
    rc = isinstance(changes_obj, dict)
    if rc:
        if set(changes_obj) != {"variant","baseSeal","relativeToPhase5"} or changes_obj["variant"] not in ("plain","heads"):
            raise VerificationError("Invalid release variant descriptor")
        reference = Path(__file__).resolve().parents[1] / "packages/candidate/files.json"
        baseline = reference.read_bytes()
        seal = hashlib.sha256(baseline).hexdigest()
        if seal != "0fdeeb346422757492b225a6648d723d083334a3f00ee52084b6dd787d3fe0cd" or changes_obj["baseSeal"] != seal:
            raise VerificationError("Phase 5 base seal mismatch")
        original = json.loads(baseline)
        if not original.keys() <= zip_hashes.keys():
            raise VerificationError("Release omitted an existing Phase 5 file")
        expected = [{"path":k,"old":original.get(k),"new":v} for k,v in sorted(zip_hashes.items())
                    if k not in ("changes.json","files.json") and original.get(k)!=v]
        changes_obj = changes_obj["relativeToPhase5"]
        if changes_obj != expected:
            raise VerificationError("Release delta differs from complete Phase 5 comparison")
    if not isinstance(changes_obj, list):
        raise VerificationError("changes.json must be a JSON array")
    seen_changes: set[str] = set()
    for idx, entry in enumerate(changes_obj):
        if not isinstance(entry, dict) or set(entry.keys()) != {"path", "old", "new"}:
            raise VerificationError(f"Invalid changes.json entry at index {idx}")
        cpath, old_sha, new_sha = entry["path"], entry["old"], entry["new"]
        _validate_rel_path(cpath, f"changes.json[{idx}].path")
        if cpath in seen_changes:
            raise VerificationError(f"Duplicate path in changes.json: {cpath!r}")
        seen_changes.add(cpath)
        if not (rc and old_sha is None) and (not isinstance(old_sha, str) or not SHA256_RE.match(old_sha)):
            raise VerificationError(f"Invalid old hash in changes.json for {cpath!r}")
        if not isinstance(new_sha, str) or not SHA256_RE.match(new_sha):
            raise VerificationError(f"Invalid new hash in changes.json for {cpath!r}")
        if cpath not in zip_hashes:
            raise VerificationError(f"changes.json references missing file: {cpath!r}")
        if zip_hashes[cpath] != new_sha:
            raise VerificationError(f"changes.json new hash mismatch for {cpath!r}")
    return len(changes_obj)


def _verify_packs_and_world(zip_bytes: dict[str, bytes]) -> tuple[str, int, int]:
    world_files = [rel for rel in zip_bytes if rel.startswith("worlds/")]
    if not world_files:
        raise VerificationError("Missing worlds/<world_name>/ activation files")

    world_names: set[str] = set()
    for rel in world_files:
        parts = rel.split("/")
        if len(parts) != 3:
            raise VerificationError(f"Unexpected world file depth or database artifact: {rel!r}")
        world_names.add(parts[1])
        if parts[2] not in {"world_behavior_packs.json", "world_resource_packs.json"}:
            raise VerificationError(f"Unexpected world file (database/config artifact?): {rel!r}")
    if len(world_names) != 1:
        raise VerificationError(f"Expected exactly 1 world directory, found {sorted(world_names)}")
    world_name = next(iter(world_names))

    active_by_cat: dict[str, list[str]] = {}
    for cat, act_file in WORLD_ACT_FILES:
        act_rel = f"worlds/{world_name}/{act_file}"
        if act_rel not in zip_bytes:
            raise VerificationError(f"Missing world activation file: {act_rel!r}")
        rows = _parse_json_strict(zip_bytes[act_rel], act_rel)
        if not isinstance(rows, list):
            raise VerificationError(f"{act_rel} must be a JSON array")
        seen_ids: set[str] = set()
        ordered_ids: list[str] = []
        for idx, row in enumerate(rows):
            if not isinstance(row, dict):
                raise VerificationError(f"Invalid row {idx} in {act_rel}")
            if "xuid" in row or "permission" in row:
                raise VerificationError(f"Player permission fields forbidden in {act_rel}")
            uid = row.get("pack_id")
            ver = row.get("version")
            if not isinstance(uid, str) or not UUID_RE.match(uid):
                raise VerificationError(f"Invalid pack_id in {act_rel}[{idx}]: {uid!r}")
            if not isinstance(ver, list) or len(ver) != 3 or not all(
                isinstance(n, int) and not isinstance(n, bool) and n >= 0 for n in ver
            ):
                raise VerificationError(f"Invalid version in {act_rel}[{idx}]: {ver!r}")
            if uid in seen_ids:
                raise VerificationError(f"Duplicate pack_id {uid!r} in {act_rel}")
            seen_ids.add(uid)
            ordered_ids.append(uid)
        active_by_cat[cat] = ordered_ids

    bp_ids = active_by_cat["behavior_packs"]
    rp_ids = active_by_cat["resource_packs"]
    if set(bp_ids) & set(rp_ids):
        raise VerificationError("Pack UUID overlap between behavior_packs and resource_packs")
    if (len(bp_ids), len(rp_ids)) not in ALLOWED_PACK_COUNTS:
        raise VerificationError(
            f"Expected 6BP/8RP or 7BP/9RP active packs, found {len(bp_ids)}BP/{len(rp_ids)}RP"
        )

    for cat in ("behavior_packs", "resource_packs"):
        folder_ids: set[str] = set()
        for rel in zip_bytes:
            if not rel.startswith(f"{cat}/"):
                continue
            parts = rel.split("/")
            if len(parts) < 3:
                raise VerificationError(f"Loose file directly under {cat}/: {rel!r}")
            m = PACK_DIR_RE.match(parts[1])
            if not m:
                raise VerificationError(f"Invalid pack folder name under {cat}/: {parts[1]!r}")
            folder_ids.add(m.group(1))
        expected_ids = set(active_by_cat[cat])
        if folder_ids != expected_ids:
            extra = sorted(folder_ids - expected_ids)
            missing = sorted(expected_ids - folder_ids)
            raise VerificationError(
                f"Pack folder mismatch for {cat}: extra_folders={extra}, missing_folders={missing}"
            )
        for uid in expected_ids:
            if f"{cat}/pack_{uid}/manifest.json" not in zip_bytes:
                raise VerificationError(f"Missing manifest.json in {cat}/pack_{uid}")

    return world_name, len(bp_ids), len(rp_ids)


def _verify_config_and_hygiene(zip_bytes: dict[str, bytes]) -> list[str]:
    grants: list[str] = []
    for rel, payload in sorted(zip_bytes.items()):
        parts = rel.split("/")
        base = parts[-1]
        base_low = base.lower()
        _, ext = os.path.splitext(base_low)

        if parts[0] == "config":
            if len(parts) != 3 or parts[2] != "permissions.json" or not (
                parts[1] == "default" or UUID_RE.match(parts[1])
            ):
                raise VerificationError(f"Unexpected file in config/: {rel!r}")
            obj = _parse_json_strict(payload, rel)
            if not isinstance(obj, dict) or set(obj.keys()) != {"allowed_modules"}:
                raise VerificationError(
                    f"config permissions.json must contain only 'allowed_modules': {rel!r}"
                )
            modules = obj["allowed_modules"]
            if not isinstance(modules, list) or not all(
                isinstance(m, str) and m.startswith("@minecraft/") for m in modules
            ):
                raise VerificationError(f"Invalid allowed_modules list in {rel!r}")
            grants.append(parts[1])
        elif base_low == "permissions.json":
            raise VerificationError(f"permissions.json is only allowed for module grants in config/: {rel!r}")

        if base_low in FORBIDDEN_BASENAMES or FORBIDDEN_BASENAME_RE.match(base_low):
            raise VerificationError(f"Forbidden server/credential/database file: {rel!r}")
        if ext in FORBIDDEN_EXTENSIONS:
            raise VerificationError(f"Forbidden file extension ({ext}) in archive: {rel!r}")
        if parts[0] == "worlds" and any(seg.lower() == "db" for seg in parts[1:-1]):
            raise VerificationError(f"World database path rejected: {rel!r}")

        if parts[0] in {"behavior_packs", "resource_packs"}:
            inner_dirs = [seg.lower() for seg in parts[2:-1]]
            if any(seg in {"test", "tests", "__tests__"} for seg in inner_dirs):
                raise VerificationError(f"Test script directory rejected: {rel!r}")
            if ext == ".js" and FORBIDDEN_TEST_JS_RE.match(base_low):
                raise VerificationError(f"Test script file rejected: {rel!r}")

        if payload.startswith(b"\x7fELF") or payload[:4] in MACHO_MAGICS:
            raise VerificationError(f"Native executable binary rejected: {rel!r}")

        for label, pat in SECRET_PATTERNS:
            if pat.search(payload):
                raise VerificationError(f"Potential real secret ({label}) detected in {rel!r}")

    return grants


def verify(archive: Path, expected_root: Path) -> dict[str, Any]:
    """Independently verify that a private release ZIP byte-matches expected_root and passes all safety gates."""
    archive_path = Path(archive)
    root_path = Path(expected_root)

    zip_bytes, zip_hashes = _read_zip_tree(archive_path)
    disk_bytes, disk_hashes = _scan_expected_root(root_path)

    if set(zip_bytes) != set(disk_bytes):
        extra = sorted(set(zip_bytes) - set(disk_bytes))
        missing = sorted(set(disk_bytes) - set(zip_bytes))
        raise VerificationError(f"Archive vs expected_root mismatch: extra={extra[:5]}, missing={missing[:5]}")

    for rel, zdata in zip_bytes.items():
        if zip_hashes[rel] != disk_hashes[rel] or zdata != disk_bytes[rel]:
            raise VerificationError(f"File content mismatch between archive and expected_root: {rel!r}")

    changes_count = _verify_manifests(zip_bytes, zip_hashes)
    world_name, bp_count, rp_count = _verify_packs_and_world(zip_bytes)
    grants = _verify_config_and_hygiene(zip_bytes)

    return {
        "ok": True,
        "archive": str(archive_path),
        "expected_root": str(root_path),
        "world": world_name,
        "files_verified": len(zip_bytes),
        "total_bytes": sum(len(v) for v in zip_bytes.values()),
        "behavior_packs": bp_count,
        "resource_packs": rp_count,
        "config_grants": grants,
        "changes_count": changes_count,
        "files_json_sha256": zip_hashes["files.json"],
    }


def _build_fixture_tree(
    root: Path,
    bp_count: int = 6,
    rp_count: int = 8,
    world_name: str = "Central Town Device Test",
) -> None:
    world_dir = root / "worlds" / world_name
    world_dir.mkdir(parents=True, exist_ok=True)
    bp_rows: list[dict[str, Any]] = []
    rp_rows: list[dict[str, Any]] = []

    for idx in range(1, bp_count + 1):
        uid = f"00000000-0000-4000-8000-0000000000{idx:02d}"
        pdir = root / "behavior_packs" / f"pack_{uid}"
        pdir.mkdir(parents=True, exist_ok=True)
        if idx == 1: (pdir / "scripts").mkdir()
        manifest_text = (
            '{\n'
            f'  "format_version": 2,\n'
            f'  "header": {{"uuid": "{uid}", "version": [1, 0, {idx}]}}\n'
            '}\n'
            '/* Third-party credits: MIT License, original author credits preserved */\n'
        )
        (pdir / "manifest.json").write_text(manifest_text, encoding="utf-8")
        if idx == 1:
            script_text = (
                'import { world, PlayerPermissionLevel } from "@minecraft/server";\n'
                'import { spawnSimulatedPlayer } from "@minecraft/server-gametest";\n'
                'const tokenLabel = "Grave Key";\n'
                'export function handleAuthorization(p) { return p.name + tokenLabel; }\n'
            )
            (pdir / "scripts" / "main.js").write_text(script_text, encoding="utf-8")
        bp_rows.append({"pack_id": uid, "version": [1, 0, idx]})

    for idx in range(1, rp_count + 1):
        uid = f"10000000-0000-4000-8000-0000000000{idx:02d}"
        pdir = root / "resource_packs" / f"pack_{uid}"
        (pdir / "texts").mkdir(parents=True, exist_ok=True)
        (pdir / "manifest.json").write_text(
            f'{{"format_version": 2, "header": {{"uuid": "{uid}", "version": [1, 0, {idx}]}}}}// vendor comment\n',
            encoding="utf-8",
        )
        (pdir / "texts" / "credits.txt").write_text(
            "Third-party sound and texture credits: CC-BY-4.0 Attribution.\n",
            encoding="utf-8",
        )
        rp_rows.append({"pack_id": uid, "version": [1, 0, idx]})

    (world_dir / "world_behavior_packs.json").write_text(json.dumps(bp_rows, indent=2) + "\n", encoding="utf-8")
    (world_dir / "world_resource_packs.json").write_text(json.dumps(rp_rows, indent=2) + "\n", encoding="utf-8")

    mod_uid = "e1bcc5eb-5c3f-4b21-bd19-165642d62b24"
    cfg_dir = root / "config" / mod_uid
    cfg_dir.mkdir(parents=True, exist_ok=True)
    (cfg_dir / "permissions.json").write_text(
        json.dumps({"allowed_modules": ["@minecraft/server", "@minecraft/server-net"]}, indent=2) + "\n",
        encoding="utf-8",
    )
    _rewrite_manifests(root)


def _rewrite_manifests(root: Path, include_change: bool = True) -> None:
    first_bp = sorted((root / "behavior_packs").iterdir())[0]
    first_manifest = first_bp / "manifest.json"
    if include_change and first_manifest.is_file():
        new_sha = hashlib.sha256(first_manifest.read_bytes()).hexdigest()
        rel = first_manifest.relative_to(root).as_posix()
        changes = [{"path": rel, "old": "0" * 64, "new": new_sha}]
    else:
        changes = []
    (root / "changes.json").write_text(json.dumps(changes, indent=2) + "\n", encoding="utf-8")

    tree: dict[str, str] = {}
    for p in sorted(root.rglob("*")):
        if p.is_file() and p.relative_to(root).as_posix() != "files.json":
            tree[p.relative_to(root).as_posix()] = hashlib.sha256(p.read_bytes()).hexdigest()
    (root / "files.json").write_text(json.dumps(tree, indent=2) + "\n", encoding="utf-8")


def _write_zip_from_root(root: Path, archive: Path, compression: int = zipfile.ZIP_DEFLATED) -> None:
    with zipfile.ZipFile(archive, "w", compression=compression) as zf:
        for p in sorted(root.rglob("*")):
            if p.is_file():
                zf.write(p, p.relative_to(root).as_posix())


def _run_self_tests() -> dict[str, Any]:
    class ReleaseCheckTests(unittest.TestCase):
        def _setup_pair(
            self, tmp: str, bp_count: int = 6, rp_count: int = 8, compression: int = zipfile.ZIP_DEFLATED
        ) -> tuple[Path, Path]:
            root = Path(tmp) / "expected_root"
            archive = Path(tmp) / "release.zip"
            _build_fixture_tree(root, bp_count=bp_count, rp_count=rp_count)
            _write_zip_from_root(root, archive, compression=compression)
            return archive, root

        def test_valid_6bp_8rp_and_7bp_9rp(self) -> None:
            for bp, rp in ((6, 8), (7, 9)):
                with self.subTest(bp=bp, rp=rp), tempfile.TemporaryDirectory() as tmp:
                    archive, root = self._setup_pair(tmp, bp_count=bp, rp_count=rp)
                    res = verify(archive, root)
                    self.assertTrue(res["ok"])
                    self.assertEqual((res["behavior_packs"], res["resource_packs"]), (bp, rp))

        def test_reject_zip_anomalies(self) -> None:
            def mutate_duplicate(archive: Path, root: Path) -> None:
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore", UserWarning)
                    with zipfile.ZipFile(archive, "a") as zf:
                        zf.writestr("changes.json", (root / "changes.json").read_bytes())

            def mutate_bad_entry(entry_name: str, data: bytes = b"x", attr: int | None = None) -> Any:
                def _fn(archive: Path, _root: Path) -> None:
                    with zipfile.ZipFile(archive, "a") as zf:
                        zi = zipfile.ZipInfo(entry_name)
                        if attr is not None:
                            zi.create_system = 3
                            zi.external_attr = attr
                        zf.writestr(zi, data)
                return _fn

            def mutate_casefold(archive: Path, _root: Path) -> None:
                with zipfile.ZipFile(archive, "a") as zf:
                    zf.writestr("behavior_packs/pack_00000000-0000-4000-8000-000000000001/Note.txt", b"a")
                    zf.writestr("behavior_packs/pack_00000000-0000-4000-8000-000000000001/note.txt", b"b")

            def mutate_missing(archive: Path, root: Path) -> None:
                with zipfile.ZipFile(archive, "w") as zf:
                    for p in sorted(root.rglob("*")):
                        if p.is_file() and p.name != "credits.txt":
                            zf.write(p, p.relative_to(root).as_posix())

            def mutate_changed(archive: Path, root: Path) -> None:
                target = root / "resource_packs/pack_10000000-0000-4000-8000-000000000001/texts/credits.txt"
                target.write_bytes(b"tampered bytes")

            def mutate_crc_corrupt(archive: Path, root: Path) -> None:
                marker = b"CORRUPT_TARGET_PAYLOAD_BYTES"
                target = root / "resource_packs/pack_10000000-0000-4000-8000-000000000001/texts/credits.txt"
                target.write_bytes(marker)
                _rewrite_manifests(root)
                _write_zip_from_root(root, archive, compression=zipfile.ZIP_STORED)
                raw = archive.read_bytes()
                idx = raw.index(marker)
                archive.write_bytes(raw[:idx] + b"X" + raw[idx + 1 :])

            def mutate_disk_symlink(_archive: Path, root: Path) -> None:
                os.symlink(
                    root / "changes.json",
                    root / "behavior_packs/pack_00000000-0000-4000-8000-000000000001/symlink.txt",
                )

            cases = [
                ("duplicate", mutate_duplicate),
                ("traversal", mutate_bad_entry("../escape.txt")),
                ("absolute", mutate_bad_entry("/etc/passwd")),
                ("backslash", mutate_bad_entry("behavior_packs\\pack_00000000-0000-4000-8000-000000000001\\a.txt")),
                ("dir_entry", mutate_bad_entry("behavior_packs/")),
                ("zip_symlink", mutate_bad_entry("behavior_packs/pack_00000000-0000-4000-8000-000000000001/lnk", b"x", (stat.S_IFLNK | 0o777) << 16)),
                ("extra_file", mutate_bad_entry("behavior_packs/pack_00000000-0000-4000-8000-000000000001/extra.txt")),
                ("casefold", mutate_casefold),
                ("missing_file", mutate_missing),
                ("changed_file", mutate_changed),
                ("crc_corrupt", mutate_crc_corrupt),
                ("disk_symlink", mutate_disk_symlink),
            ]
            for label, mutator in cases:
                with self.subTest(case=label), tempfile.TemporaryDirectory() as tmp:
                    archive, root = self._setup_pair(tmp)
                    mutator(archive, root)
                    with self.assertRaises(VerificationError):
                        verify(archive, root)

        def test_reject_forbidden_artifacts_and_activation_mismatches(self) -> None:
            bp1 = "behavior_packs/pack_00000000-0000-4000-8000-000000000001"
            world_bp = "worlds/Central Town Device Test/world_behavior_packs.json"

            def add_file(rel: str, content: bytes) -> Any:
                def _fn(root: Path) -> None:
                    p = root / rel
                    p.parent.mkdir(parents=True, exist_ok=True)
                    p.write_bytes(content)
                return _fn

            def bad_player_perms(root: Path) -> None:
                p = root / "config/e1bcc5eb-5c3f-4b21-bd19-165642d62b24/permissions.json"
                p.write_text(json.dumps([{"permission": "operator", "xuid": "2535400000000001"}]), encoding="utf-8")

            def bad_activation_count(root: Path) -> None:
                p = root / world_bp
                rows = json.loads(p.read_text(encoding="utf-8"))
                rows.pop()
                p.write_text(json.dumps(rows), encoding="utf-8")

            def bad_pack_folder_name(root: Path) -> None:
                (root / "behavior_packs/not_a_uuid/manifest.json").parent.mkdir(parents=True)
                (root / "behavior_packs/not_a_uuid/manifest.json").write_text("{}", encoding="utf-8")

            cases = [
                ("top_dir", add_file("logs/server.log", b"hi")),
                ("root_file", add_file("README.txt", b"hi")),
                ("world_db", add_file("worlds/Central Town Device Test/db/CURRENT", b"MANIFEST-000001\n")),
                ("level_dat", add_file("worlds/Central Town Device Test/level.dat", b"BEDROCK")),
                ("server_binary", add_file("bedrock_server", b"\x7fELF\x02\x01\x01\x00")),
                ("nested_elf", add_file(f"{bp1}/helper", b"\x7fELF\x02\x01\x01\x00")),
                ("server_properties", add_file("server.properties", b"server-port=19132\n")),
                ("allowlist", add_file("allowlist.json", b"[]")),
                ("root_permissions", add_file("permissions.json", b"[]")),
                ("player_perm_entries", bad_player_perms),
                ("real_secret_key", add_file(f"{bp1}/texts/note.txt", b"-----BEGIN PRIVATE KEY-----\nABC\n")),
                ("real_secret_token", add_file(f"{bp1}/scripts/main.js", b"const t = 'ghp_1234567890abcdefghijklmnopqrstuvwxyz';\n")),
                ("dotenv_secret", add_file(f"{bp1}/.env", b"API_KEY=12345\n")),
                ("test_script_probe", add_file(f"{bp1}/scripts/probe.js", b"console.log('probe');\n")),
                ("test_script_py", add_file(f"{bp1}/scripts/check.py", b"print(1)\n")),
                ("bad_activation_count", bad_activation_count),
                ("bad_pack_folder", bad_pack_folder_name),
            ]
            for label, mutator in cases:
                with self.subTest(case=label), tempfile.TemporaryDirectory() as tmp:
                    root = Path(tmp) / "expected_root"
                    archive = Path(tmp) / "release.zip"
                    _build_fixture_tree(root)
                    mutator(root)
                    _rewrite_manifests(root, include_change=False)
                    _write_zip_from_root(root, archive)
                    with self.assertRaises(VerificationError):
                        verify(archive, root)

    suite = unittest.defaultTestLoader.loadTestsFromTestCase(ReleaseCheckTests)
    result = unittest.TextTestRunner(stream=io.StringIO(), verbosity=0).run(suite)
    if not result.wasSuccessful():
        details = "; ".join(str(err[1]).splitlines()[-1] for err in (result.failures + result.errors))
        raise VerificationError(f"Self-test failed ({len(result.failures)} failures, {len(result.errors)} errors): {details}")
    return {"ok": True, "self_test": True, "tests_run": result.testsRun}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Fail-closed independent verifier for final private release ZIP.")
    parser.add_argument("archive", nargs="?", type=Path, help="Path to private release ZIP archive")
    parser.add_argument("expected_root", nargs="?", type=Path, help="Path to expected extracted root tree")
    parser.add_argument("--self-test", action="store_true", help="Run temporary-directory positive and negative self-tests")
    args = parser.parse_args(argv)
    try:
        if args.self_test:
            out = _run_self_tests()
        elif args.archive is None or args.expected_root is None:
            parser.error("ARCHIVE and EXPECTED_ROOT are required unless --self-test is provided")
            return 2
        else:
            out = verify(args.archive, args.expected_root)
        print(json.dumps(out, indent=2))
        return 0
    except (VerificationError, OSError, UnicodeDecodeError, json.JSONDecodeError, zipfile.BadZipFile) as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, indent=2))
        return 1


if __name__ == "__main__":
    sys.exit(main())
