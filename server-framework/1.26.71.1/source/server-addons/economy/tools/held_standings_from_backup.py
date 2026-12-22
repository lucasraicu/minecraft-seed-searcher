#!/usr/bin/env python3
"""Print host console commands for staff review from a verified, stopped paired backup."""

import argparse
import hashlib
import importlib.util
import json
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

sys.dont_write_bytecode = True
ECONOMY = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ECONOMY / 'tools/packaging'))
from nbt_codec import NBTReader
STOPPED_BACKUP = ECONOMY.parents[1] / "reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py"
SHARD_PREFIX = "bedrock_econ:shard:"
MAX_DB_BYTES = 512 * 1024 * 1024


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def extract_shards(raw, economy_id):
    _, root = NBTReader(raw).parse_root()
    namespace = [value for key, value in root.items() if key.strip("{}").lower() == economy_id]
    if len(namespace) != 1 or namespace[0][0] != 10:
        raise ValueError("Expected one verified Economy dynamic-property namespace")
    shards = {}
    for key, (kind, value) in namespace[0][1].items():
        if not key.startswith(SHARD_PREFIX + "econ_"):
            continue
        if kind != 8 or len(value.encode("utf-8")) > 30_000:
            raise ValueError(f"Invalid saved Economy shard {key}")
        shards[key[len(SHARD_PREFIX):]] = value
    if "econ_meta" not in shards:
        raise ValueError("Published Economy root is missing")
    return shards


def backup_shards(folder, world, manifest_sha, work):
    backup = folder.resolve()
    receipt = backup / "paired_backup.json"
    if folder.is_symlink() or not (backup / "worlds").is_dir() or sha(receipt) != manifest_sha:
        raise ValueError("Backup directory and trusted manifest digest differ")
    if not world or Path(world).name != world or world in {".", ".."}:
        raise ValueError("Use an exact saved world name")
    source = backup / "worlds" / world
    if work.resolve().is_relative_to(backup):
        raise ValueError("Scratch must be outside the backup")
    spec = importlib.util.spec_from_file_location("stopped_backup", STOPPED_BACKUP)
    helper = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(helper)
    if helper.verify_backup(backup).get("resourcePacksIncluded") is not True:
        raise ValueError("A complete paired backup containing both pack stacks and configuration is required")
    if any(p.is_symlink() for p in backup.rglob("*")):
        raise ValueError("Backup contains a symbolic link")
    stop = json.loads((backup / "stop_result.json").read_text())
    if stop.get("Running") is not False or type(stop.get("ExitCode")) is not int or stop["ExitCode"] != 0:
        raise ValueError("Clean-stop proof is missing")
    economy_id = json.loads((ECONOMY / "economy_BP/manifest.json").read_text())["header"]["uuid"]
    packs = json.loads((source / "world_behavior_packs.json").read_text())
    selected = [entry["version"] for entry in packs if entry.get("pack_id") == economy_id]
    paired = [
        header["version"] for pack in (backup / "behavior_packs").glob("*/manifest.json")
        if (header := json.loads(pack.read_text())["header"]).get("uuid") == economy_id
    ]
    if len(selected) != 1 or paired != selected:
        raise ValueError("Selected Economy pack does not match the paired behavior pack")
    db = source / "db"
    if not (db / "CURRENT").is_file() or sum(p.stat().st_size for p in db.rglob("*") if p.is_file()) > MAX_DB_BYTES:
        raise ValueError("Paired LevelDB is missing or exceeds the bounded recovery reader")
    from amulet.leveldb import LevelDB
    copy = work / "db"
    shutil.copytree(db, copy)
    db_copy = LevelDB(str(copy), False)
    try:
        return extract_shards(db_copy.get(b"DynamicProperties"), economy_id)
    finally:
        db_copy.close()
        if sha(receipt) != manifest_sha:
            raise ValueError("Backup manifest changed during copy")
        helper.verify_backup(backup)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backup", required=True, type=Path)
    parser.add_argument("--manifest-sha256", required=True)
    parser.add_argument("--world", required=True)
    parser.add_argument("--week", required=True, help="Held week key exactly as shown in the operator menu")
    parser.add_argument("--scratch", required=True, type=Path)
    args = parser.parse_args()
    with TemporaryDirectory(prefix="held-standings-", dir=args.scratch) as scratch:
        work = Path(scratch)
        shards = backup_shards(args.backup, args.world, args.manifest_sha256, work)
        bundle = work / "verify.cjs"
        subprocess.run([
            str(ECONOMY / "node_modules/esbuild/bin/esbuild"), str(ECONOMY / "tools/held-standings-evidence.ts"),
            "--bundle", "--platform=node", "--format=cjs", f"--outfile={bundle}",
        ], check=True)
        subprocess.run(["node", str(bundle)], input=json.dumps({
            "manifest": args.manifest_sha256, "week": args.week, "shards": shards,
        }), text=True, check=True)


if __name__ == "__main__":
    main()
