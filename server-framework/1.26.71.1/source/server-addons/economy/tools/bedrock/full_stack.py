#!/usr/bin/env python3
"""
Bedrock Full-Stack Headless Verification Harness
Safely provisions an isolated disposable BDS runtime to verify the actual built
economy pack alongside 9 original archives, World_BP variant selection (Realms_BP skipped),
beta API probe dependencies, and little-endian level.dat experiment toggles.
"""
import re
import argparse
import hashlib
import importlib.util
import io
import json
import os
import pathlib
import shutil
import struct
import sys
import time
import unittest
import uuid
import zipfile

DEFAULT_BUDGET_FILE = str(pathlib.Path.home() / "Downloads/minecraft-economy-tests-20261024/budget.json")
MAX_SCRATCH_BYTES = 5 * 1024 * 1024 * 1024  # 5 GiB scratch limit
RUNTIME_MARKER = "[ECONOMY_RUNTIME]"
ECONOMY_ONLY = False
RETARGET_LANDCLAIM = False
COMPATIBILITY_VENDOR = None
MIN_OBSERVATION_SECONDS = 0

ALLOWED_COMPATIBILITY_PACKS = {
    "landclaim": "3a50d43c-7306-4b15-8e24-7f925e365105",
    "worldborder": "3e821d0f-d902-4ea1-ab8b-1b85ac8e8eab",
    "stalkers": "f3a8c21e-9b4d-4e7f-a1c6-8d2e5f704931",
    "vcmc": "58491bdc-4370-4c04-b34e-a363969b885f",
}

# Import sibling harness exact via importlib without altering original functions
HARNESS_PATH = pathlib.Path(__file__).resolve().parent / "harness.py"
if not HARNESS_PATH.exists():
    raise FileNotFoundError(f"harness.py not found as sibling to {__file__}")
spec = importlib.util.spec_from_file_location("bedrock_harness", str(HARNESS_PATH))
if not spec or not spec.loader:
    raise ImportError(f"Cannot load bedrock harness from {HARNESS_PATH}")
harness = importlib.util.module_from_spec(spec)
spec.loader.exec_module(harness)
ORIGINAL_SETUP = harness.setup_staging

# Import strict local NBT codec from tools/packaging/nbt_codec.py
CODEC_PATH = pathlib.Path(__file__).resolve().parent.parent / "packaging" / "nbt_codec.py"
if not CODEC_PATH.exists():
    CODEC_PATH = pathlib.Path.cwd() / "tools" / "packaging" / "nbt_codec.py"
if not CODEC_PATH.exists():
    raise FileNotFoundError(f"nbt_codec.py not found at {CODEC_PATH}")
codec_spec = importlib.util.spec_from_file_location("nbt_codec", str(CODEC_PATH))
if not codec_spec or not codec_spec.loader:
    raise ImportError(f"Cannot load nbt_codec from {CODEC_PATH}")
nbt_codec = importlib.util.module_from_spec(codec_spec)
codec_spec.loader.exec_module(nbt_codec)

TAG_COMPOUND = getattr(nbt_codec, "TAG_COMPOUND", 10)
TAG_BYTE = getattr(nbt_codec, "TAG_BYTE", 1)

TAG_STRING = nbt_codec.TAG_STRING
TAG_LONG = nbt_codec.TAG_LONG

def decode_nbt_root(raw_nbt: bytes):
    return nbt_codec.NBTReader(raw_nbt, tolerant=False).parse_root(strict_eof=True)

def encode_nbt_root(root_name: str, data: dict) -> bytes:
    return nbt_codec.NBTWriter().to_bytes(root_name, data)

def patch_level_dat_experiments(level_dat_path: pathlib.Path) -> dict:
    raw = level_dat_path.read_bytes()
    if len(raw) < 8:
        raise ValueError(f"level.dat too small: {len(raw)} bytes")
    ver, length = struct.unpack("<II", raw[:8])
    if len(raw) - 8 != length:
        raise ValueError(f"level.dat header length mismatch: header says {length}, got {len(raw) - 8}")
    payload = raw[8:8+length]
    root_name, data = decode_nbt_root(payload)
    exp_tag = data.get("experiments")
    if exp_tag is not None and (not isinstance(exp_tag, tuple) or exp_tag[0] != TAG_COMPOUND):
        raise ValueError("Invalid experiments compound")
    exp_dict = exp_tag[1] if exp_tag else {}
    data["experiments"] = (TAG_COMPOUND, exp_dict)
    for key in ("gametest", "experiments_ever_used", "saved_with_toggled_experiments"):
        exp_dict[key] = (TAG_BYTE, 1)
    new_payload = encode_nbt_root(root_name, data)
    new_header = struct.pack("<II", ver, len(new_payload))
    level_dat_path.write_bytes(new_header + new_payload)
    return {"gametest": 1, "experiments_ever_used": 1, "saved_with_toggled_experiments": 1, "storage_version": ver, "candidate_only": True}

def compute_sha256(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()

MAX_FILES_CAP = 10000
MAX_RECURSION_DEPTH = 5
MAX_ONE_PASS_BYTES = 2048 * 1024 * 1024

def safe_extract_archive(archive_path: pathlib.Path, target_dir: pathlib.Path, total_extracted: int = 0, current_depth: int = 0) -> int:
    if current_depth > MAX_RECURSION_DEPTH:
        raise ValueError(f"Archive recursion depth exceeded limit ({MAX_RECURSION_DEPTH})")
    target_dir = target_dir.resolve()
    seen_paths = set()
    file_count = 0
    with zipfile.ZipFile(archive_path, "r") as zf:
        for member in zf.infolist():
            file_count += 1
            if file_count > MAX_FILES_CAP:
                raise ValueError(f"Archive entry count exceeds cap of {MAX_FILES_CAP} files")
            if (member.external_attr >> 16) & 0o170000 == 0o120000:
                raise ValueError(f"Symlinks forbidden in archive: {member.filename}")
            if member.flag_bits & 0x1:
                raise ValueError(f"Encrypted archive entries forbidden: {member.filename}")
            if "\\" in member.filename:
                raise ValueError(f"Backslash path separators forbidden in archive: {member.filename}")
            if member.filename.startswith("/") or pathlib.PurePosixPath(member.filename).is_absolute():
                raise ValueError(f"Absolute paths forbidden in archive: {member.filename}")
            if member.filename in seen_paths:
                raise ValueError(f"Duplicate path forbidden in archive: {member.filename}")
            seen_paths.add(member.filename)
            if member.file_size > MAX_ONE_PASS_BYTES:
                raise ValueError(f"Entry {member.filename} exceeds single-pass limit of 2048MiB")
            dest = (target_dir / member.filename).resolve()
            if not dest.is_relative_to(target_dir) or dest == target_dir:
                raise ValueError(f"Path traversal detected in archive: {member.filename}")
            total_extracted += member.file_size
            if total_extracted > MAX_SCRATCH_BYTES:
                raise ValueError(f"Scratch limit exceeded (>5GiB): {total_extracted} bytes")
            if member.is_dir():
                dest.mkdir(parents=True, exist_ok=True)
            else:
                dest.parent.mkdir(parents=True, exist_ok=True)
                with zf.open(member) as src, open(dest, "wb") as dst:
                    shutil.copyfileobj(src, dst)
    for root, _, files in os.walk(target_dir):
        for f in files:
            p = pathlib.Path(root) / f
            if p.suffix.lower() in [".mcpack", ".mcaddon"] or (p.suffix.lower() == ".zip" and "pack" in p.name.lower()):
                nested_dest = p.with_suffix("")
                if not nested_dest.exists() and zipfile.is_zipfile(p):
                    total_extracted = safe_extract_archive(p, nested_dest, total_extracted, current_depth + 1)
    return total_extracted

def compute_dir_sha256(pack_dir: pathlib.Path) -> str:
    h = hashlib.sha256()
    for p in sorted(pack_dir.rglob("*")):
        if p.is_file():
            h.update(p.relative_to(pack_dir).as_posix().encode("utf-8"))
            with open(p, "rb") as f:
                while chunk := f.read(65536):
                    h.update(chunk)
    return h.hexdigest()

def discover_packs(extracted_root: pathlib.Path):
    manifests = []
    for mf in sorted(extracted_root.rglob("manifest.json")):
        try:
            source = mf.read_text(encoding="utf-8-sig").lstrip()
            data, end = json.JSONDecoder().raw_decode(source)
            if not re.fullmatch(r"(?:\s|/\*[\s\S]*?\*/|//[^\n]*(?:\n|$))*", source[end:]):
                raise ValueError("Non-comment trailing manifest data")
        except Exception as e:
            raise ValueError(f"Malformed manifest JSON at {mf}: {e}")
        header = data.get("header")
        if not isinstance(header, dict):
            raise ValueError(f"Manifest missing header dict at {mf}")
        pack_uuid = header.get("uuid")
        if not pack_uuid:
            raise ValueError(f"Manifest missing header.uuid at {mf}")
        try:
            uuid.UUID(str(pack_uuid))
        except (ValueError, TypeError, AttributeError):
            raise ValueError(f"Invalid UUID '{pack_uuid}' in manifest {mf}")
        ver = header.get("version", [1, 0, 0])
        name = header.get("name", mf.parent.name)
        modules = data.get("modules", [])
        if not isinstance(modules, list):
            raise ValueError(f"Manifest modules must be a list at {mf}")
        is_rp = any(isinstance(m, dict) and m.get("type") == "resources" for m in modules)
        manifests.append({"manifest_path": mf, "pack_dir": mf.parent, "uuid": str(pack_uuid), "version": ver, "name": name, "is_rp": is_rp})
    return manifests

def select_and_stage_packs(manifests, root_path: pathlib.Path, staged_uuids: dict = None):
    if staged_uuids is None:
        staged_uuids = {}
    activated_bps = []
    activated_rps = []
    skipped_packs = []
    versions_map = {}
    for item in manifests:
        if ECONOMY_ONLY and item["uuid"] not in {"8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d", "1c6e5d47-8a9b-4f0e-2d34-5a6b7c8d9e0a"}:
            continue
        uuid_str = item["uuid"]
        name = item["name"]
        pack_dir = item["pack_dir"]
        path_str = str(item["manifest_path"])
        versions_map[name or uuid_str] = item["version"]
        if "realms_bp" in path_str.lower() or "realms" in name.lower():
            skipped_packs.append({"uuid": uuid_str, "name": name, "reason": "VCMC Realms_BP variant skipped in favor of World_BP"})
            continue
        if "servermilestones" in path_str.lower() or "servermilestones" in name.lower():
            skipped_packs.append({"uuid": uuid_str, "name": name, "reason": "user original ServerMilestones replaced by companion pack"})
            continue
        pack_hash = compute_dir_sha256(pack_dir)
        if uuid_str in staged_uuids:
            prev_hash, prev_name = staged_uuids[uuid_str]
            if prev_hash != pack_hash:
                raise ValueError(f"Conflicting pack content for UUID {uuid_str}: '{name}' differs from '{prev_name}'")
            continue
        staged_uuids[uuid_str] = (pack_hash, name)
        folder_name = f"pack_{uuid_str}"
        if item["is_rp"]:
            dest_dir = root_path / "resource_packs" / folder_name
            shutil.copytree(pack_dir, dest_dir, dirs_exist_ok=True)
            activated_rps.append({"pack_id": uuid_str, "version": item["version"], "name": name})
        else:
            dest_dir = root_path / "behavior_packs" / folder_name
            shutil.copytree(pack_dir, dest_dir, dirs_exist_ok=True)
            activated_bps.append({"pack_id": uuid_str, "version": item["version"], "name": name})
    return activated_bps, activated_rps, skipped_packs, versions_map


def stage_compatibility_overlays(root_path, vendor_path):
    """Apply explicit local BP overlays after locked original archives were staged."""
    root_path, vendor_path = pathlib.Path(root_path).resolve(), pathlib.Path(vendor_path)
    if vendor_path.is_symlink() or not vendor_path.is_dir():
        raise ValueError("Compatibility source must be an existing non-symlink directory")
    planned = []
    for vendor in sorted(vendor_path.iterdir()):
        if vendor.name not in ALLOWED_COMPATIBILITY_PACKS or vendor.is_symlink() or not vendor.is_dir():
            raise ValueError(f"Unknown compatibility source: {vendor.name}")
        uuid = ALLOWED_COMPATIBILITY_PACKS[vendor.name]
        manifest_file = vendor / "manifest.json"
        if manifest_file.is_symlink(): raise ValueError("Symlink manifest refused")
        candidate = json.loads(manifest_file.read_text(encoding="utf-8-sig"))
        if candidate.get("header", {}).get("uuid") != uuid: raise ValueError("Overlay UUID mismatch")
        destination = root_path / "behavior_packs" / f"pack_{uuid}"
        if destination.is_symlink() or not destination.is_dir(): raise ValueError("Staged target BP missing")
        existing, _ = json.JSONDecoder().raw_decode((destination / "manifest.json").read_text(encoding="utf-8-sig").lstrip())
        if existing.get("header", {}).get("uuid") != uuid: raise ValueError("Staged UUID mismatch")
        for source in sorted(vendor.rglob("*")):
            if source.is_symlink(): raise ValueError("Symlink overlay refused")
            if source.is_dir(): continue
            relative = source.relative_to(vendor)
            if relative.parts[0] == "tests": continue
            if relative.as_posix() != "manifest.json" and relative.parts[0] != "scripts":
                raise ValueError(f"Unsupported overlay file: {relative}")
            target = destination / relative
            if any(parent.is_symlink() for parent in [target, *target.parents]): raise ValueError("Symlink target refused")
            raw = source.read_bytes()
            planned.append((uuid, relative.as_posix(), target, raw))
    receipts = []
    for uuid, relative, target, raw in planned:
        before = compute_sha256(target) if target.exists() else None
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(raw)
        receipts.append({"pack": uuid, "path": relative, "before_sha256": before, "after_sha256": compute_sha256(target)})
    return receipts

def setup_full_stack_staging(root_path: pathlib.Path, probe_js_path: pathlib.Path, addon_path: pathlib.Path, packs_path: pathlib.Path, bank_path: pathlib.Path = None, source_world_path: pathlib.Path = None):
    ORIGINAL_SETUP(root_path, probe_js_path, bank_path)
    probe_manifest = root_path / "behavior_packs" / "economy_probe" / "manifest.json"
    if probe_manifest.exists():
        pm = json.loads(probe_manifest.read_text())
        pm["dependencies"] = [{"module_name": "@minecraft/server", "version": "2.11.0-beta"}, {"module_name": "@minecraft/server-ui", "version": "2.3.0-beta"}]
        probe_manifest.write_text(json.dumps(pm, indent=2))
        probe_script = probe_manifest.parent / "scripts/probe.js"
        probe_script.write_text(probe_script.read_text().replace('server: "2.10.0"', 'server: "2.11.0-beta"').replace('server_ui: "2.2.0"', 'server_ui: "2.3.0-beta"'))

    world_dir = root_path / "worlds" / "Bedrock level"
    wbp_file = world_dir / "world_behavior_packs.json"
    wbp_list = json.loads(wbp_file.read_text()) if wbp_file.exists() else []

    scratch_temp = root_path / "scratch_staging"
    scratch_temp.mkdir(parents=True, exist_ok=True)
    total_extracted = 0
    archive_shas = {}
    staged_uuids = {}

    addon_p = pathlib.Path(addon_path)
    if addon_p.is_file() and zipfile.is_zipfile(addon_p):
        archive_shas[addon_p.name] = compute_sha256(addon_p)
        addon_dest = scratch_temp / "addon_extracted"
        total_extracted = safe_extract_archive(addon_p, addon_dest, total_extracted)
    elif addon_p.is_dir():
        addon_dest = addon_p
    else:
        raise ValueError(f"Invalid addon path: {addon_path}")

    addon_manifests = discover_packs(addon_dest)
    addon_bps, addon_rps, addon_skipped, addon_versions = select_and_stage_packs(addon_manifests, root_path, staged_uuids)

    packs_p = pathlib.Path(packs_path)
    if not packs_p.exists():
        raise FileNotFoundError(f"Packs path not found: {packs_path}")
    archive_files = [f for f in sorted(packs_p.iterdir()) if f.suffix.lower() in [".zip", ".mcpack", ".mcaddon"]] if packs_p.is_dir() else [packs_p]

    archives_dest = scratch_temp / "archives"
    archives_dest.mkdir(parents=True, exist_ok=True)
    lock_path = pathlib.Path(__file__).resolve().parents[2] / "config/compatibility-lock.json"
    locked = {row["file"]: row["sha256"] for row in json.loads(lock_path.read_text())["archives"]}
    if {arch.name for arch in archive_files} != set(locked):
        raise ValueError("External archives differ from the reviewed nine-pack compatibility lock")
    for arch in archive_files:
        if compute_sha256(arch) != locked[arch.name]:
            raise ValueError(f"External archive changed since review: {arch.name}")
        archive_shas[arch.name] = compute_sha256(arch)
        arch_dest = archives_dest / f"arch_{arch.stem}"
        total_extracted = safe_extract_archive(arch, arch_dest, total_extracted)

    arch_manifests = discover_packs(archives_dest)
    arch_bps, arch_rps, arch_skipped, arch_versions = select_and_stage_packs(arch_manifests, root_path, staged_uuids)

    # Explicitly requested test-only local manifest retarget or compatibility overlays; originals remain hash-locked.
    local_patches = []
    if COMPATIBILITY_VENDOR and not ECONOMY_ONLY:
        if RETARGET_LANDCLAIM:
            raise ValueError("--retarget-landclaim-test-copy and --compatibility-vendor are mutually exclusive")
        overlay_patches = stage_compatibility_overlays(root_path, COMPATIBILITY_VENDOR)
        local_patches.extend(overlay_patches)
    elif RETARGET_LANDCLAIM and not ECONOMY_ONLY:
        manifest_path = root_path / "behavior_packs/pack_3a50d43c-7306-4b15-8e24-7f925e365105/manifest.json"
        source = manifest_path.read_text(encoding="utf-8-sig").lstrip()
        manifest, _ = json.JSONDecoder().raw_decode(source)
        for dependency in manifest.get("dependencies", []):
            expected = {"@minecraft/server": ("2.10.0-beta", "2.11.0-beta"), "@minecraft/server-ui": ("2.2.0-beta", "2.3.0-beta")}.get(dependency.get("module_name"))
            if expected:
                if dependency.get("version") != expected[0]: raise ValueError("Land Claim source dependency changed")
                dependency["version"] = expected[1]
                local_patches.append({"pack": manifest["header"]["uuid"], "module": dependency["module_name"], "before": expected[0], "after": expected[1]})
        if len(local_patches) != 2: raise ValueError("Expected exactly two Land Claim test-copy changes")
        manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")

    all_bps = wbp_list + [{"pack_id": b["pack_id"], "version": b["version"]} for b in addon_bps + arch_bps if b.get("pack_id")]
    wbp_file.write_text(json.dumps(all_bps, indent=2))
    all_rps = [{"pack_id": r["pack_id"], "version": r["version"]} for r in addon_rps + arch_rps if r.get("pack_id")]
    (world_dir / "world_resource_packs.json").write_text(json.dumps(all_rps, indent=2))

    exp_settings = {}
    if source_world_path:
        sw_p = pathlib.Path(source_world_path)
        if sw_p.exists() and zipfile.is_zipfile(sw_p):
            with zipfile.ZipFile(sw_p, "r") as zf:
                for zname in zf.namelist():
                    if zname.endswith("level.dat") and not zname.startswith("/"):
                        with zf.open(zname) as src, open(world_dir / "level.dat", "wb") as dst:
                            shutil.copyfileobj(src, dst)
                        break
        elif sw_p.is_dir() and (sw_p / "level.dat").exists():
            shutil.copyfile(sw_p / "level.dat", world_dir / "level.dat")
    target_ld = world_dir / "level.dat"
    if target_ld.exists():
        exp_settings = patch_level_dat_experiments(target_ld)

    shutil.rmtree(scratch_temp, ignore_errors=True)
    return {"local_manifest_patches": local_patches, "archive_shas": archive_shas, "versions": {**addon_versions, **arch_versions}, "selected_bp_rp": {"behavior_packs": [b["name"] for b in addon_bps + arch_bps], "resource_packs": [r["name"] for r in addon_rps + arch_rps], "selected_vcmc_variant": "World_BP", "skipped_vcmc_variant": "Realms_BP", "skipped_packs": addon_skipped + arch_skipped}, "experiment_settings": exp_settings}

def make_full_stack_log_parser(staging_metadata):
    orig_parse = harness.parse_logs_for_receipt
    observation_started = time.monotonic()
    def parse_logs_full_stack(logs: str):
        receipt, errors = orig_parse(logs)
        runtime_marker_found = False
        runtime_healthy = False
        runtime_details = {}
        fatal_script_patterns = ["[Scripting][error]", "[Content][error]", "SyntaxError", "ReferenceError", "TypeError"]
        for line in logs.splitlines():
            for pat in fatal_script_patterns:
                if pat in line and harness.RECEIPT_PREFIX not in line:
                    if any(w in line.lower() for w in ["failed", "error", "exception"]):
                        errors.append(f"content_script_error: {line.strip()}")
            if RUNTIME_MARKER in line:
                runtime_marker_found = True
                raw = line[line.find(RUNTIME_MARKER) + len(RUNTIME_MARKER):].strip()
                try:
                    parsed = json.loads(raw)
                    if isinstance(parsed, dict):
                        runtime_details = parsed
                        if (
                            runtime_details.get("healthy") is True
                            and runtime_details.get("invariantHolds") is True
                            and runtime_details.get("commandsRegistered") is True
                        ):
                            runtime_healthy = True
                except Exception:
                    pass
        if receipt is not None:
            if not runtime_marker_found:
                errors.append("missing_healthy_economy_runtime_marker")
            elif not runtime_healthy:
                errors.append("economy_runtime_not_healthy")
        if receipt:
            receipt["idle_observation_seconds"] = round(time.monotonic() - observation_started, 2)
            receipt["local_manifest_patches"] = staging_metadata.get("local_manifest_patches", [])
            receipt["scope"] = "economy_only" if ECONOMY_ONLY else "full_stack_original_archives"
            receipt["archive_shas"] = staging_metadata.get("archive_shas", {})
            receipt["versions"] = staging_metadata.get("versions", {})
            receipt["selected_bp_rp"] = staging_metadata.get("selected_bp_rp", {})
            receipt["experiment_settings"] = staging_metadata.get("experiment_settings", {})
            receipt["beta_module_versions"] = {
                "@minecraft/server": "2.11.0-beta",
                "@minecraft/server-ui": "2.3.0-beta",
            }
            api_avail = receipt.get("api_availability", {})
            server_avail = all(api_avail.get(key) is True for key in ("world", "system", "serverUi"))
            has_fatal = any("content_script_error" in e for e in errors)
            receipt["beta_module_probe_verified"] = bool(server_avail and not has_fatal and bool(staging_metadata.get("experiment_settings", {}).get("gametest")))
            receipt["actual_economy_boot_verified"] = runtime_healthy
            receipt["economy_runtime_details"] = runtime_details
            receipt["headless_limitations"] = [
                "No client attached: UI forms cannot be displayed or interactively validated.",
                "Player session authentication and offline-identity unproven without client connections.",
                "Structure placement unresolved in unloaded chunks without player presence.",
                "BDS support for VCMC World_BP variant unverified with live clients; Realms_BP skipped.",
            ]
        if receipt and time.monotonic() - observation_started < MIN_OBSERVATION_SECONDS:
            return None, errors
        return receipt, errors
    return parse_logs_full_stack

def run_full_stack_harness(root_path: pathlib.Path, addon_path: pathlib.Path, packs_path: pathlib.Path, bank_path: pathlib.Path = None, source_world_path: pathlib.Path = None, timeout_sec: int = 120, category: str = "automated", budget_file: str = DEFAULT_BUDGET_FILE):
    probe_js_path = pathlib.Path(__file__).resolve().parent / "probe.js"
    if not probe_js_path.exists():
        probe_js_path = HARNESS_PATH.parent / "probe.js"
    shared_metadata = {}

    def custom_setup_staging(r_path, p_js_path, b_path=None):
        meta = setup_full_stack_staging(
            root_path=r_path,
            probe_js_path=p_js_path,
            addon_path=addon_path,
            packs_path=packs_path,
            bank_path=b_path or bank_path,
            source_world_path=source_world_path,
        )
        shared_metadata.update(meta)
        return meta

    orig_setup = harness.setup_staging
    orig_parser = harness.parse_logs_for_receipt
    harness.setup_staging = custom_setup_staging
    harness.parse_logs_for_receipt = make_full_stack_log_parser(shared_metadata)
    try:
        res = harness.run_bds_harness(
            root_path=root_path,
            bank_path=bank_path,
            timeout_sec=timeout_sec,
            probe_js_path=probe_js_path,
            category=category,
            budget_file=budget_file,
        )
    finally:
        harness.setup_staging = orig_setup
        harness.parse_logs_for_receipt = orig_parser
    return res

class FullStackSelfTest(unittest.TestCase):
    def test_nbt_roundtrip_and_experiments(self):
        root_data = {"LevelName": (TAG_STRING, "TestBedrock"), "RandomSeed": (TAG_LONG, 12345), "experiments": (TAG_COMPOUND, {})}
        encoded = encode_nbt_root("", root_data)
        raw = struct.pack("<II", 10, len(encoded)) + encoded
        import tempfile
        with tempfile.TemporaryDirectory() as td:
            ld = pathlib.Path(td) / "level.dat"
            ld.write_bytes(raw)
            meta = patch_level_dat_experiments(ld)
            self.assertEqual(meta["gametest"], 1)
            self.assertEqual(meta["experiments_ever_used"], 1)
            self.assertEqual(meta["saved_with_toggled_experiments"], 1)
            r_raw = ld.read_bytes()
            r_ver, r_len = struct.unpack("<II", r_raw[:8])
            self.assertEqual(r_ver, 10)
            self.assertEqual(len(r_raw[8:]), r_len)
            _, d = decode_nbt_root(r_raw[8:])
            exp = d["experiments"][1]
            self.assertEqual(exp["gametest"][1], 1)
            self.assertEqual(exp["experiments_ever_used"][1], 1)
            self.assertEqual(exp["saved_with_toggled_experiments"][1], 1)

    def test_safe_extract_path_traversal(self):
        import tempfile
        with tempfile.TemporaryDirectory() as td:
            zf_path = pathlib.Path(td) / "bad.zip"
            with zipfile.ZipFile(zf_path, "w") as zf:
                zf.writestr("../evil.txt", "exploit")
            target = pathlib.Path(td) / "out"
            target.mkdir()
            with self.assertRaises(ValueError):
                safe_extract_archive(zf_path, target)

    def test_vcmc_and_milestones_selection(self):
        manifests = [
            {"uuid": "u1", "name": "VCMC World_BP", "manifest_path": pathlib.Path("/tmp/VCMC/World_BP/manifest.json"), "pack_dir": pathlib.Path("/tmp/VCMC/World_BP"), "is_rp": False, "version": [1,0,0]},
            {"uuid": "u2", "name": "VCMC Realms_BP", "manifest_path": pathlib.Path("/tmp/VCMC/Realms_BP/manifest.json"), "pack_dir": pathlib.Path("/tmp/VCMC/Realms_BP"), "is_rp": False, "version": [1,0,0]},
            {"uuid": "u3", "name": "ServerMilestones", "manifest_path": pathlib.Path("/tmp/orig/ServerMilestones/manifest.json"), "pack_dir": pathlib.Path("/tmp/orig/ServerMilestones"), "is_rp": False, "version": [1,0,0]},
        ]
        import tempfile
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            (root / "behavior_packs").mkdir()
            (root / "resource_packs").mkdir()
            for m in manifests:
                m["pack_dir"].mkdir(parents=True, exist_ok=True)
                (m["pack_dir"] / "manifest.json").touch()
            bps, rps, skipped, _ = select_and_stage_packs(manifests, root)
            bp_ids = [b["pack_id"] for b in bps]
            self.assertIn("u1", bp_ids)
            self.assertNotIn("u2", bp_ids)
            self.assertNotIn("u3", bp_ids)
            self.assertTrue(any("Realms_BP" in s["reason"] for s in skipped))
            self.assertTrue(any("ServerMilestones" in s["reason"] for s in skipped))

    def test_log_parser_healthy_runtime(self):
        logs = (
            "[INFO] Server started.\n"
            f"{harness.RECEIPT_PREFIX} {json.dumps({'probe_version': '1.0.0', 'api_availability': {'world': True, 'system': True, 'serverUi': True}})}\n"
            f"{RUNTIME_MARKER} {json.dumps({'healthy': True, 'invariantHolds': True, 'commandsRegistered': True})}\n"
        )
        parser = make_full_stack_log_parser({"archive_shas": {}, "versions": {}, "selected_bp_rp": {}, "experiment_settings": {"gametest": 1}})
        rec, errs = parser(logs)
        self.assertIsNotNone(rec)
        self.assertTrue(rec.get("actual_economy_boot_verified"))
        self.assertTrue(rec.get("beta_module_probe_verified"))
        self.assertEqual(errs, [])

    def test_log_parser_missing_runtime_fails(self):
        logs = "[INFO] Server started.\n" + f"{harness.RECEIPT_PREFIX} {json.dumps({'probe_version': '1.0.0', 'api_availability': {'world': True, 'system': True, 'serverUi': True}})}\n"
        parser = make_full_stack_log_parser({})
        rec, errs = parser(logs)
        self.assertIn("missing_healthy_economy_runtime_marker", errs)

    def test_early_parser_no_false_fail(self):
        logs = "[INFO] Server starting up...\n"
        parser = make_full_stack_log_parser({})
        rec, errs = parser(logs)
        self.assertIsNone(rec)
        self.assertEqual(errs, [])

    def test_parser_rejects_malformed_string_true(self):
        logs = (
            "[INFO] Server started.\n"
            f"{harness.RECEIPT_PREFIX} {json.dumps({'probe_version': '1.0.0', 'api_availability': {'world': True, 'system': True, 'serverUi': True}})}\n"
            f"{RUNTIME_MARKER} status: true but not valid json\n"
        )
        parser = make_full_stack_log_parser({})
        rec, errs = parser(logs)
        self.assertIn("economy_runtime_not_healthy", errs)

def main():
    global ECONOMY_ONLY, RETARGET_LANDCLAIM, COMPATIBILITY_VENDOR, MIN_OBSERVATION_SECONDS
    parser = argparse.ArgumentParser(description="Bedrock Full-Stack Headless Test Harness")
    parser.add_argument("--minimum-observation-seconds", type=int, default=0, help="Keep polling logs for an idle observation window; must be below timeout")
    parser.add_argument("--retarget-landclaim-test-copy", action="store_true", help="Explicit authorized two-field manifest retarget in disposable copy only")
    parser.add_argument("--compatibility-candidates", "--compatibility-vendor", dest="compatibility_vendor", type=str, default=None, help="Explicit path to compatibility vendor overlay directory")
    parser.add_argument("--economy-only", action="store_true", help="Diagnostic economy + beta-probe boot; third-party packs not activated")
    parser.add_argument("--self-test", action="store_true", help="Run harness unit tests")
    parser.add_argument("--run", action="store_true", help="Execute full-stack BDS run")
    parser.add_argument("--root", type=str, help="Absolute path to disposable root directory outside git")
    parser.add_argument("--addon", type=str, help="Path to built economy addon archive or directory")
    parser.add_argument("--packs", type=str, help="Path to directory containing 9 original archives")
    parser.add_argument("--source-world", type=str, default=None, help="Path to source world archive/mcworld")
    parser.add_argument("--bank", type=str, default=None, help="Path to bank.mcstructure file")
    parser.add_argument("--timeout", type=int, default=120, help="Timeout in seconds (1..120)")
    parser.add_argument("--category", type=str, default="automated", choices=["automated", "soak"])
    parser.add_argument("--budget-file", type=str, default=DEFAULT_BUDGET_FILE)
    args = parser.parse_args()
    ECONOMY_ONLY = args.economy_only
    RETARGET_LANDCLAIM = args.retarget_landclaim_test_copy
    COMPATIBILITY_VENDOR = pathlib.Path(args.compatibility_vendor) if args.compatibility_vendor else None
    MIN_OBSERVATION_SECONDS = args.minimum_observation_seconds
    if RETARGET_LANDCLAIM and COMPATIBILITY_VENDOR:
        raise ValueError("--retarget-landclaim-test-copy and --compatibility-vendor are mutually exclusive")
    if not 0 <= MIN_OBSERVATION_SECONDS < args.timeout <= 120:
        raise ValueError("Require 0 <= minimum observation < timeout <=120")
    if args.self_test:
        suite = unittest.defaultTestLoader.loadTestsFromTestCase(FullStackSelfTest)
        runner = unittest.TextTestRunner(verbosity=2)
        res = runner.run(suite)
        sys.exit(0 if res.wasSuccessful() else 1)
    if not args.run:
        parser.print_help()
        sys.exit(1)
    for req, val in [("--root", args.root), ("--addon", args.addon), ("--packs", args.packs)]:
        if not val:
            print(json.dumps({"status": "FAIL", "error": f"{req} is required for --run"}), file=sys.stderr)
            sys.exit(1)
    if args.timeout < 1 or args.timeout > 120:
        print(json.dumps({"status": "FAIL", "error": "--timeout must be between 1 and 120s"}), file=sys.stderr)
        sys.exit(1)
    validated_root = harness.validate_disposable_root(args.root)
    bank_p = pathlib.Path(args.bank) if args.bank else None
    addon_p = pathlib.Path(args.addon)
    packs_p = pathlib.Path(args.packs)
    sw_p = pathlib.Path(args.source_world) if args.source_world else None
    with harness.GlobalBDSLock():
        result = run_full_stack_harness(root_path=validated_root, addon_path=addon_p, packs_path=packs_p, bank_path=bank_p, source_world_path=sw_p, timeout_sec=args.timeout, category=args.category, budget_file=args.budget_file)
        print(json.dumps(result, indent=2))
        sys.exit(0 if result.get("status") == "PASS" else 1)

if __name__ == "__main__":
    main()
