"""Central Town 16-pack release checks shared by the installer, the release-stack
verifier and the paired restore tool. Everything here is read-only except the
explicit backup/restore helpers, which only write to new, caller-named paths.

CLI (read-only):
  python3 central_town_release.py verify-stack --manifest RELEASE_STACK.json \
      [--base VERSION_ROOT] [--pinned-manifest PINNED_RELEASE_STACK.json]
"""
from __future__ import annotations

import argparse
import hashlib
import re
import importlib.util
import json
import os
import shutil
from pathlib import Path

HERE = Path(__file__).resolve().parent

# Test-only "Preview Town Notifications" behavior pack (published by Codex). It is
# reserved for a separate disposable 17-pack copy and never part of production.
PREVIEW_PACK_UUID = "4d89f353-4a42-4750-8021-cec912d6e602"
DYNAMIC_LIGHTING = {"657087d5-3a90-4ea6-b7dc-10ae07e31ce5", "f94c7e73-0928-4acf-904f-70920c796729"}
SILENT_MOVEMENT = "48e422e3-d218-5676-a842-ab941b8f5fae"
VCMC_REALMS_WORLD = {"51e19c42-4822-446f-ae73-146d77925a6f", "58491bdc-4370-4c04-b34e-a363969b885f"}
# Packs a pre-upgrade world may still list; the installer drops them from the world lists.
RETIRED_PACKS = DYNAMIC_LIGHTING | {SILENT_MOVEMENT}
FORBIDDEN_IN_PRODUCTION = DYNAMIC_LIGHTING | {SILENT_MOVEMENT, PREVIEW_PACK_UUID} | VCMC_REALMS_WORLD

ECONOMY_BP = "8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d"
VCMC_PACKS = {"3960504b-f277-484b-9c7b-c865e19bc50e": "behavior_packs", "73f2c582-9ff0-4fc1-a7a7-8c77bb18f44c": "resource_packs"}
# Exact load lists. Behaviour packs are in UUID order (as assembled); resources in
# declared priority order. Pinned independently of the assembler.
BEHAVIOR_ORDER = (
    "0db99973-12b3-4c67-abbb-90e4726e73e1",  # Grave
    "3960504b-f277-484b-9c7b-c865e19bc50e",  # VCMC dedicated server
    "3a50d43c-7306-4b15-8e24-7f925e365105",  # Land Claim
    "3e821d0f-d902-4ea1-ab8b-1b85ac8e8eab",  # WorldBorder
    "8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d",  # Economy
    "b8e4f9c2-3d6a-4f85-9c2e-7a4b8d1f6e9c",  # Advancements
    "f3a8c21e-9b4d-4e7f-a1c6-8d2e5f704931",  # Stalkers
)
RESOURCE_ORDER = (
    "1c6e5d47-8a9b-4f0e-2d34-5a6b7c8d9e0a",  # Economy
    "5499ad8a-8bd0-43a5-9751-c0f89a841aa4",  # Clear Glass
    "73f2c582-9ff0-4fc1-a7a7-8c77bb18f44c",  # VCMC
    "a4c9e6d2-1f8b-4a5c-b7e3-9d0f2a8c6154",  # Stalkers
    "c7d8e9f1-4a5b-6c2d-3e4f-9a8b7c6d5e4f",  # Advancements
    "a7f3c8e2-5d91-4b3a-9c6f-2e8d4a1b7f9c",  # WorldBorder
    "b17af4d5-486d-480e-8d1f-f864c9a33a20",  # Gravestones
    "c99fc491-08bc-4c78-9fd3-378352949a2c",  # Land Claim
    "d4a9f04d-9f14-4b2c-a2a1-c7e612381c33",  # Brewing Potion Guide
)
# The certified candidate whose VCMC trees are frozen. A pinned manifest given for VCMC
# parity must be this exact file.
PINNED_CANDIDATE_SHA256 = "155892914c288c7691700060706dbc5d208d51dcaf55c6fe5ebceda7669bb6e3"
CERTIFIED_STATUS = "PRODUCTION_STACK_NATIVE_PASS_FOR_RECORDED_INPUTS"
FIXTURE_STATUS = "FIXTURE_CERTIFICATE_NOT_FOR_PRODUCTION"
# Script modules every production world may use; GameTest is granted only to the
# Economy script module through its scoped config/<module uuid>/permissions.json.
DEFAULT_SCRIPT_MODULES = ["@minecraft/server", "@minecraft/server-ui", "@minecraft/server-admin", "@minecraft/server-net"]
GAMETEST = "@minecraft/server-gametest"
REQUIRED_PROPERTIES = {
    "gamemode": "survival",
    "allow-cheats": "false",
    "default-player-permission-level": "member",
    "online-mode": "true",
}
DISPOSABLE_MARKER = ".central_town_disposable_fixture"


class Refusal(Exception):
    """A precondition failed; nothing was (or may be) changed."""


def sha_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def require(condition, message: str):
    if not condition:
        raise Refusal(message)


def tree_hashes(folder: Path) -> dict[str, str]:
    """Hashes of every file under folder; refuses symlinks anywhere in the tree."""
    require(folder.is_dir() and not folder.is_symlink(), f"Missing or symlinked directory: {folder}")
    result = {}
    for path in sorted(folder.rglob("*")):
        require(not path.is_symlink(), f"Symlink refused: {path}")
        if path.is_file():
            result[path.relative_to(folder).as_posix()] = sha(path)
    return result


_JSONC = None


def parse_jsonc(data: bytes):
    """Bedrock manifests are JSON with comments; reuse the overlay builder's parser."""
    global _JSONC
    if _JSONC is None:
        builder = HERE.parents[1] / "server-addons/compatibility/build.py"
        spec = importlib.util.spec_from_file_location("central_town_jsonc", builder)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        _JSONC = module.parse_jsonc
    return _JSONC(data)


def read_json(path: Path, what: str):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError) as error:
        raise Refusal(f"Unreadable {what} {path}: {error}") from error


def default_base(manifest_path: Path) -> Path:
    # <base>/source/reviews/competitive-survival-2026-10-28/RELEASE_STACK.json
    return manifest_path.resolve().parents[3]


# ---------------------------------------------------------------------------
# Release stack
# ---------------------------------------------------------------------------

def verify_release_stack(manifest_path: Path, base: Path | None = None, pinned_manifest: Path | None = None) -> dict:
    """Verifies the exact 16-pack manifest and every staged file. Returns a summary."""
    manifest_path = manifest_path.resolve()
    base = (base or default_base(manifest_path)).resolve()
    stack = read_json(manifest_path, "release manifest")
    require(stack.get("version") == 1 and stack.get("target") == "1.26.60.6", "Unexpected release manifest version/target")
    require(stack.get("status") == "CANDIDATE_NOT_DEPLOYED", "Release manifest status is not CANDIDATE_NOT_DEPLOYED")
    rows = stack.get("packs")
    require(isinstance(rows, list), "Release manifest has no pack list")
    uuids = [row.get("uuid") for row in rows]
    for uid in uuids:
        require(uid != PREVIEW_PACK_UUID, "Preview notification pack is test-only and cannot be installed in production")
        require(uid not in FORBIDDEN_IN_PRODUCTION, f"Excluded pack in release manifest: {uid}")
    require(len(set(uuids)) == len(uuids), "Duplicate pack UUID in release manifest")
    behaviour = [row["uuid"] for row in rows if row.get("category") == "behavior_packs"]
    resource = [row["uuid"] for row in rows if row.get("category") == "resource_packs"]
    require(len(rows) == 16 and len(behaviour) == 7 and len(resource) == 9, f"Expected exactly 7 BP + 9 RP, got {len(behaviour)} BP + {len(resource)} RP of {len(rows)}")
    require(tuple(behaviour) == BEHAVIOR_ORDER, "Behaviour pack selection or order differs from the 16-pack release")
    require(tuple(resource) == RESOURCE_ORDER, "Resource pack selection or order differs from the 16-pack release")
    require(uuids == [*BEHAVIOR_ORDER, *RESOURCE_ORDER], "Manifest pack order differs from BP-then-RP release order")

    stage_root = (manifest_path.parent / "release-stack").resolve()
    require(stage_root.is_dir(), f"Missing staged release tree: {stage_root}")
    top = {child.name for child in stage_root.iterdir()}
    require(top == {"behavior_packs", "resource_packs"}, f"Unexpected entries in release-stack: {sorted(top)}")
    for category in ("behavior_packs", "resource_packs"):
        expected = {"pack_" + row["uuid"] for row in rows if row["category"] == category}
        staged = {child.name for child in (stage_root / category).iterdir()}
        for extra in sorted(staged - expected):
            folder = stage_root / category / extra
            manifest_file = folder / "manifest.json"
            uid = None
            if folder.is_dir() and not folder.is_symlink() and manifest_file.is_file():
                try:
                    uid = (parse_jsonc(manifest_file.read_bytes()).get("header") or {}).get("uuid")
                except Exception:  # noqa: BLE001 - reported as an unlisted folder below
                    uid = None
            require(uid != PREVIEW_PACK_UUID and PREVIEW_PACK_UUID not in extra,
                    f"Preview notification pack staged in release-stack/{category}/{extra}; production refuses it")
            raise Refusal(f"Staged {category} folder not in the manifest: {extra}")
        require(staged == expected, f"Staged {category} folders differ from the manifest")
    headers = {}
    module_needs: dict[str, set[str]] = {}
    for row in rows:
        folder = (base / row["folder"])
        require(not folder.is_symlink() and folder.resolve().is_relative_to(stage_root), f"Pack folder escapes release-stack: {row['folder']}")
        require(folder.name == "pack_" + row["uuid"] and folder.parent.name == row["category"], f"Unexpected staged folder name for {row['uuid']}")
        actual = tree_hashes(folder)
        require(actual == row["hashes"], f"Staged pack files differ from manifest: {row['uuid']} ({_diff(row['hashes'], actual)})")
        manifest = parse_jsonc((folder / "manifest.json").read_bytes())
        header = manifest.get("header") or {}
        require(header.get("uuid") == row["uuid"] and header.get("version") == row["version"], f"Pack header differs from manifest row: {row['uuid']}")
        for module in manifest.get("modules") or []:
            require(module.get("uuid") != PREVIEW_PACK_UUID, "Preview notification pack UUID found in a staged module")
        headers[row["uuid"]] = manifest
    versions = {row["uuid"]: row["version"] for row in rows}
    for row in rows:
        for dep in headers[row["uuid"]].get("dependencies") or []:
            if "uuid" in dep:
                require(dep["uuid"] != PREVIEW_PACK_UUID, "A production pack depends on the preview notification pack")
                require(dep["uuid"] in versions, f"Missing pack dependency {dep['uuid']} of {row['uuid']}")
                require(dep.get("version") == versions[dep["uuid"]], f"Dependency version pin mismatch {row['uuid']} -> {dep['uuid']}")
            elif "module_name" in dep:
                module_needs.setdefault(dep["module_name"], set()).add(row["uuid"])
    for module, users in module_needs.items():
        if module == GAMETEST:
            require(users == {ECONOMY_BP}, f"Only Economy may use {GAMETEST}; also requested by {sorted(users - {ECONOMY_BP})}")
        else:
            require(module in DEFAULT_SCRIPT_MODULES, f"Script module {module} is not permitted for production (needed by {sorted(users)})")

    vcmc = {}
    if pinned_manifest:
        require(sha(pinned_manifest) == PINNED_CANDIDATE_SHA256, "Pinned manifest is not the certified candidate manifest")
        pinned = {row["uuid"]: row for row in read_json(pinned_manifest, "pinned manifest")["packs"]}
        for uid in VCMC_PACKS:
            row = next(r for r in rows if r["uuid"] == uid)
            require(uid in pinned and pinned[uid]["version"] == row["version"] and pinned[uid]["hashes"] == row["hashes"], f"VCMC pack {uid} differs from the pinned candidate bytes")
            vcmc[uid] = {"files": len(row["hashes"]), "matchesPinned": True}
    return {
        "manifest": str(manifest_path),
        "manifestSha256": sha(manifest_path),
        "packs": len(rows),
        "behaviorPacks": list(BEHAVIOR_ORDER),
        "resourcePacks": list(RESOURCE_ORDER),
        "files": sum(len(row["hashes"]) for row in rows),
        "versions": versions,
        "economyScriptModule": economy_script_module(headers[ECONOMY_BP]),
        "economyNeedsGameTest": ECONOMY_BP in module_needs.get(GAMETEST, set()),
        "vcmcPinned": vcmc,
        "rows": rows,
        "base": str(base),
    }


def _diff(expected: dict, actual: dict) -> str:
    missing = sorted(set(expected) - set(actual))[:3]
    extra = sorted(set(actual) - set(expected))[:3]
    changed = sorted(k for k in set(expected) & set(actual) if expected[k] != actual[k])[:3]
    return f"missing={missing} extra={extra} changed={changed}"


def economy_script_module(manifest: dict) -> str:
    scripts = [m["uuid"] for m in manifest.get("modules") or [] if m.get("type") == "script"]
    require(len(scripts) == 1, "Economy must declare exactly one script module")
    return scripts[0]


def expected_permissions(summary: dict) -> dict[str, list[str]]:
    """config/<dir>/permissions.json contents the 16-pack world requires."""
    files = {"default": list(DEFAULT_SCRIPT_MODULES)}
    if summary["economyNeedsGameTest"]:
        files[summary["economyScriptModule"]] = [*DEFAULT_SCRIPT_MODULES, GAMETEST]
    return files


# ---------------------------------------------------------------------------
# Certificate
# ---------------------------------------------------------------------------

def verify_certificate(certificate_path: Path, manifest_sha: str, allow_fixture: bool = False, image_id: str | None = None) -> dict:
    """Binds the certificate and its native receipts to this exact manifest."""
    certificate_path = certificate_path.resolve()
    cert = read_json(certificate_path, "certificate")
    fixture = cert.get("fixture") is True or cert.get("status") == FIXTURE_STATUS
    require(cert.get("releaseStackSha256") == manifest_sha, "Stale or mismatched certificate: it does not bind this release manifest")
    if fixture:
        require(allow_fixture, "Fixture certificate refused: production installs require the matching native certificate")
        require(cert.get("status") == FIXTURE_STATUS and cert.get("fixture") is True, "Fixture certificate must be explicitly labelled")
        return {"certificate": str(certificate_path), "fixture": True, "productionEligible": False}
    require(cert.get("version") == 1 and cert.get("status") == CERTIFIED_STATUS, "Certificate status is not a native production-stack pass")
    require(isinstance(cert.get("imageId"), str) and cert["imageId"].startswith("sha256:"), "Certificate lacks the certified runtime image")
    if image_id is not None:
        require(cert.get("imageId") == image_id, "Certificate was issued for a different runtime image")
    folder = certificate_path.parent
    results = []
    for phase, boots in (("capture", 1), ("restore", 2)):
        name = cert.get(phase + "Result", "")
        path = (folder / name).resolve()
        require(path.parent == folder and path.name.startswith(f"RESULT_release_{phase}_") and path.is_file(), f"Certificate {phase} receipt missing or outside the review")
        require(sha(path) == cert.get(phase + "ResultSha256"), f"Certificate {phase} receipt hash mismatch")
        result = read_json(path, f"{phase} receipt")
        receipt = result.get("receipt") or {}
        require(result.get("status") == "PASS" and result.get("errors") == [] and result.get("releaseStackSha256") == manifest_sha, f"{phase} receipt does not pass for this manifest")
        require(receipt.get("productionPacks") == 16 and receipt.get("qualificationOverrides") is False and receipt.get("boots") == boots, f"{phase} receipt is not an exact 16-pack production proof")
        require((result.get("imagePinned") or {}).get("id") == cert.get("imageId"), f"{phase} receipt image differs from certificate")
        results.append(result)
    capture, restore = results
    require(capture.get("pairedBackupPath") == restore.get("restoredBackupPath") == cert.get("pairedBackupPath"), "Certificate restore is not paired with its capture")
    require(capture.get("pairedBackupManifestSha256") == restore.get("restoredBackupManifestSha256") == cert.get("pairedBackupManifestSha256"), "Certificate paired backup manifest mismatch")
    return {"certificate": str(certificate_path), "fixture": False, "productionEligible": True, "imageId": cert.get("imageId"), "pairedBackupPath": cert.get("pairedBackupPath")}


# ---------------------------------------------------------------------------
# Server configuration
# ---------------------------------------------------------------------------

def read_properties(path: Path) -> dict[str, str]:
    require(path.is_file() and not path.is_symlink(), f"Missing server.properties: {path}")
    values: dict[str, str] = {}
    for line in path.read_text().splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, value = stripped.split("=", 1)
        require(key not in values, f"Duplicate server property {key}")
        values[key.strip()] = value.strip()
    return values


def check_server_properties(server: Path, world: str) -> dict[str, str]:
    """Refuses operator-default, cheats-on, non-survival or wrong-world configurations."""
    values = read_properties(server / "server.properties")
    for key, expected in {**REQUIRED_PROPERTIES, "level-name": world}.items():
        require(key in values, f"Missing server property {key}")
        require(values[key] == expected, f"Unsafe server property {key}={values[key]} (expected {expected})")
    return {key: values[key] for key in [*REQUIRED_PROPERTIES, "level-name"]}


def pack_headers(folder: Path) -> dict[Path, str]:
    """Header UUID of every pack folder directly under a server pack directory."""
    found = {}
    if not folder.is_dir():
        return found
    for child in sorted(folder.iterdir()):
        require(not child.is_symlink(), f"Symlink refused: {child}")
        manifest = child / "manifest.json"
        if child.is_dir() and manifest.is_file():
            try:
                found[child] = parse_jsonc(manifest.read_bytes())["header"]["uuid"]
            except Exception as error:  # noqa: BLE001 - an unreadable pack is a refusal
                raise Refusal(f"Unreadable pack manifest {manifest}: {error}") from error
    return found


# ---------------------------------------------------------------------------
# Paired backup (whole stopped server root) and restore
# ---------------------------------------------------------------------------

BACKUP_FORMAT = "central-town-paired-backup-v1"
NATIVE_FORMAT_STATUS = "STOPPED_PAIRED_BACKUP"
NATIVE_ROOTS = ("worlds", "behavior_packs", "resource_packs", "config", "server.properties")


def inventory(root: Path) -> tuple[list[dict], list[str]]:
    files, directories = [], []
    for path in sorted(root.rglob("*")):
        require(not path.is_symlink(), f"Symlink refused: {path}")
        rel = path.relative_to(root).as_posix()
        if path.is_dir():
            directories.append(rel)
        elif path.is_file():
            files.append({"path": rel, "sha256": sha(path), "size": path.stat().st_size})
        else:
            raise Refusal(f"Unsupported file type: {path}")
    return files, directories


def required_paths(world: str) -> list[str]:
    return [*required_files(world), *required_dirs(world)]


def required_files(world: str) -> list[str]:
    return ["server.properties", f"worlds/{world}/level.dat",
            f"worlds/{world}/world_behavior_packs.json", f"worlds/{world}/world_resource_packs.json"]


def required_dirs(world: str) -> list[str]:
    return ["behavior_packs", "resource_packs", "config", f"worlds/{world}/db"]


CURRENT_PATTERN = re.compile(r"^(MANIFEST-[0-9]{6,})\n?$")


def leveldb_manifest(current: bytes) -> str:
    """Name of the manifest a LevelDB CURRENT file references, or a refusal."""
    try:
        text = current.decode("ascii")
    except UnicodeDecodeError as error:
        raise Refusal("Corrupt LevelDB CURRENT file") from error
    match = CURRENT_PATTERN.match(text)
    require(match, "Corrupt LevelDB CURRENT file")
    return match.group(1)


def check_server_root(server: Path, world: str) -> None:
    """Typed required paths and a plausible stopped LevelDB in the live root."""
    for rel in required_files(world):
        path = server / rel
        require(path.is_file() and not path.is_symlink(), f"Server root lacks file {rel}")
    for rel in required_dirs(world):
        path = server / rel
        require(path.is_dir() and not path.is_symlink(), f"Server root lacks directory {rel}")
    require((server / f"worlds/{world}/level.dat").stat().st_size > 0, "Empty level.dat")
    db = server / f"worlds/{world}/db"
    require((db / "CURRENT").is_file(), f"World database lacks LevelDB CURRENT: worlds/{world}/db")
    manifest = leveldb_manifest((db / "CURRENT").read_bytes())
    require((db / manifest).is_file() and (db / manifest).stat().st_size > 0, f"World database lacks referenced {manifest}")


def check_recorded_leveldb(root: Path, files: set[str], db: str) -> None:
    """Backup-side LevelDB plausibility from recorded files only."""
    current = f"{db}/CURRENT"
    require(current in files, f"Incomplete paired backup, missing {current}")
    manifest = leveldb_manifest((root / current).read_bytes())
    require(f"{db}/{manifest}" in files, f"Incomplete paired backup, missing {db}/{manifest}")
    require((root / db / manifest).stat().st_size > 0, f"Empty LevelDB manifest {db}/{manifest}")


def create_paired_backup(server: Path, destination: Path, world: str, evidence: dict, copy=shutil.copy2) -> dict:
    """Copies the complete stopped server root into destination/server and records it."""
    require(not destination.exists(), f"Backup destination already exists: {destination}")
    check_server_root(server, world)
    files, directories = inventory(server)
    destination.mkdir(parents=True)
    root = destination / "server"
    root.mkdir()
    for rel in directories:
        (root / rel).mkdir(parents=True, exist_ok=True)
    for row in files:
        copy(server / row["path"], root / row["path"])
    metadata = {
        "format": BACKUP_FORMAT,
        "status": "CLEAN_STOPPED_PAIRED_BACKUP",
        "world": world,
        "serverRoot": str(server),
        "files": files,
        "directories": directories,
        "totalBytes": sum(row["size"] for row in files),
        **evidence,
    }
    (destination / "paired_backup.json").write_text(json.dumps(metadata, indent=2) + "\n")
    verify_paired_backup(destination)
    # The copy must equal the stopped source it was taken from.
    current, _ = inventory(server)
    require(current == files, "Server root changed while the paired backup was being taken")
    return metadata


def verify_paired_backup(backup: Path) -> dict:
    """Complete-set verification of a Central Town or native stopped paired backup."""
    metadata = read_json(backup / "paired_backup.json", "paired backup manifest")
    paths = [row["path"] for row in metadata.get("files", [])]
    require(len(paths) == len(set(paths)), "Duplicate backup file records")
    if metadata.get("format") == BACKUP_FORMAT:
        require(metadata.get("status") == "CLEAN_STOPPED_PAIRED_BACKUP" and metadata.get("exitCode") == 0, "Backup lacks a verified clean stop")
        require(metadata.get("runtimeRevision"), "Backup does not record the runtime revision it pairs with")
        root = (backup / "server").resolve()
        world = metadata["world"]
        recorded_dirs = set(metadata.get("directories", []))
        missing = [p for p in required_files(world) if p not in paths] + [p for p in required_dirs(world) if p not in recorded_dirs]
        require(not missing, f"Incomplete paired backup, missing {missing}")
    else:
        require(metadata.get("status") == NATIVE_FORMAT_STATUS and metadata.get("exitCode") == 0, "Backup lacks a verified clean stop")
        require(metadata.get("resourcePacksIncluded") is True, "Native backup does not include resource packs and config")
        root = backup.resolve()
        for name in NATIVE_ROOTS:
            require((root / name).exists() and not (root / name).is_symlink(), f"Incomplete paired backup, missing {name}")
        require((root / "server.properties").is_file(), "Incomplete paired backup, server.properties is not a file")
        recorded_dirs = None
    for row in metadata["files"]:
        path = root / row["path"]
        require(not path.is_symlink() and path.resolve().is_relative_to(root) and path.is_file(), f"Backup file missing: {row['path']}")
        require(sha(path) == row["sha256"], f"Backup hash mismatch: {row['path']}")
    recorded = set(paths)
    if metadata.get("format") == BACKUP_FORMAT:
        check_recorded_leveldb(root, recorded, f"worlds/{metadata['world']}/db")
    else:
        worlds = sorted({p.split("/")[1] for p in recorded if p.startswith("worlds/") and p.count("/") >= 2})
        require(worlds, "Incomplete paired backup, no world")
        for name in worlds:
            check_recorded_leveldb(root, recorded, f"worlds/{name}/db")
    actual_files, actual_dirs = inventory(root)
    actual = {row["path"] for row in actual_files} - ({"paired_backup.json"} if metadata.get("format") != BACKUP_FORMAT else set())
    require(actual == set(paths), f"Unrecorded or missing backup files: {sorted(actual ^ set(paths))[:5]}")
    if recorded_dirs is not None:
        require(set(actual_dirs) == recorded_dirs, "Backup directory set differs from its record")
    return metadata


def restore_paired_backup(backup: Path, destination: Path, copy=shutil.copy2) -> dict:
    """Restores a verified paired backup into a fresh location and verifies it exactly."""
    metadata = verify_paired_backup(backup)
    backup = backup.resolve()
    require(not destination.exists() and not destination.is_symlink(), f"Restore destination must be a fresh location: {destination}")
    target = destination.parent.resolve() / destination.name
    require(not target.is_relative_to(backup) and not backup.is_relative_to(target), "Backup and restore paths must not overlap")
    native = metadata.get("format") != BACKUP_FORMAT
    root = backup if native else backup / "server"
    rows = [row for row in metadata["files"] if not native or row["path"].split("/")[0] in NATIVE_ROOTS]
    directories = metadata.get("directories", []) if not native else sorted({str(Path(row["path"]).parent.as_posix()) for row in rows} - {"."})
    target.mkdir()
    for rel in directories:
        (target / rel).mkdir(parents=True, exist_ok=True)
    for row in rows:
        (target / row["path"]).parent.mkdir(parents=True, exist_ok=True)
        copy(root / row["path"], target / row["path"])
    restored, restored_dirs = inventory(target)
    require({row["path"]: row["sha256"] for row in restored} == {row["path"]: row["sha256"] for row in rows}, "Restored files differ from the paired backup")
    if not native:
        # inventory() lists Path traversal order; compare both sides in one order.
        require(sorted(restored_dirs) == sorted(directories), "Restored directory set differs from the paired backup")
    return {"backup": str(backup), "restoredTo": str(target), "files": len(rows), "bytes": sum(row.get("size", 0) for row in restored),
            "format": metadata.get("format", NATIVE_FORMAT_STATUS)}


def verify_restored_stack(root: Path, summary: dict, world: str | None = None) -> dict:
    """Checks a restored/installed server root carries every candidate pack byte-for-byte."""
    checked = {}
    for row in summary["rows"]:
        folder = root / row["category"] / ("pack_" + row["uuid"])
        require(tree_hashes(folder) == row["hashes"], f"Installed pack differs from candidate: {row['uuid']}")
        checked[row["uuid"]] = len(row["hashes"])
    if world:
        for category, name, order in (("behavior_packs", "world_behavior_packs.json", BEHAVIOR_ORDER), ("resource_packs", "world_resource_packs.json", RESOURCE_ORDER)):
            listed = read_json(root / "worlds" / world / name, name)
            require([row.get("pack_id") for row in listed] == list(order), f"{name} differs from the exact 16-pack load list")
            require(all(row.get("version") == summary["versions"][row["pack_id"]] for row in listed), f"{name} version pins differ from candidate")
    return {"packsVerified": len(checked), "vcmcVerified": sorted(uid for uid in VCMC_PACKS if uid in checked)}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    stack = sub.add_parser("verify-stack")
    stack.add_argument("--manifest", type=Path, required=True)
    stack.add_argument("--base", type=Path)
    stack.add_argument("--pinned-manifest", type=Path)
    stack.add_argument("--certificate", type=Path)
    stack.add_argument("--allow-fixture-certificate", action="store_true")
    args = parser.parse_args(argv)
    try:
        summary = verify_release_stack(args.manifest, args.base, args.pinned_manifest)
        out = {key: value for key, value in summary.items() if key != "rows"}
        if args.certificate:
            out["certificate"] = verify_certificate(args.certificate, summary["manifestSha256"], args.allow_fixture_certificate)
        print(json.dumps({"status": "VERIFIED", **out}, indent=2))
        return 0
    except Refusal as error:
        print(json.dumps({"status": "REFUSED", "reason": str(error)}))
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
