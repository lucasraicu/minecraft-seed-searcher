"""Central Town 16-pack installer for a clean-stopped Bedrock server root.

Default mode is a read-only preflight. --execute additionally requires the
separate deployment approval, recorded verbatim with --approval-evidence. The
installer never starts, stops or restarts a server and never edits the live town
without that approval. It:

  1. verifies the exact 16-pack manifest, all staged file hashes, dependencies,
     and the certificate binding that manifest (fixture certificates only with
     --allow-fixture-certificate, which also makes the result production-ineligible
     and is accepted only for a marked disposable server root);
  2. refuses unsafe server configuration (operator default, cheats on, not
     survival, wrong level-name, missing properties), a running/unclean/restartable
     container, the preview notification pack, unknown world packs, and too little
     disk space -- all before any mutation;
  3. copies the whole stopped server root into a paired backup, verifies it
     against the stopped source, then installs the packs, the exact BP/RP world
     load lists and the script permissions (GameTest scoped to Economy's script
     module only), and verifies world data is unchanged;
  4. on any failure after mutation restores the whole paired root and verifies
     it; if that fails too it stops and reports HELD_FOR_PAIRED_ROLLBACK_REVIEW.
"""
from __future__ import annotations

import argparse
import datetime
import json
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import central_town_release as release  # noqa: E402
from central_town_release import Refusal, require  # noqa: E402

LIST_FILES = {"behavior_packs": "world_behavior_packs.json", "resource_packs": "world_resource_packs.json"}


def docker(*args: str) -> str:
    return subprocess.check_output(["docker", *args], text=True, stderr=subprocess.PIPE, timeout=30).strip()


def container_state(name: str, server: Path) -> dict:
    """A clean, already-stopped container whose /srv/bds is this server root."""
    info = json.loads(docker("inspect", name))[0]
    state, host = info["State"], info["HostConfig"]
    require(state.get("Running") is False, f"Container {name} is running; stop it cleanly first")
    require(state.get("ExitCode") == 0, f"Container {name} last exited {state.get('ExitCode')}; a clean stop (exit 0) is required before backup")
    require((host.get("RestartPolicy") or {}).get("Name") == "no", f"Container {name} restart policy must be 'no' during installation")
    mounts = [m for m in info.get("Mounts", []) if m.get("Destination") == "/srv/bds"]
    require(len(mounts) == 1 and Path(mounts[0]["Source"]).resolve() == server, f"Container {name} does not mount this server root at /srv/bds")
    return {"container": name, "exitCode": 0, "image": info.get("Image"), "finishedAt": state.get("FinishedAt")}


def stop_evidence(args, server: Path) -> dict:
    if args.container:
        return container_state(args.container, server)
    marker = server / release.DISPOSABLE_MARKER
    require(marker.is_file() and not marker.is_symlink(), "No container given: only a marked disposable server root may be used")
    return {"container": None, "exitCode": 0, "image": None, "disposableFixture": True}


def world_lists(server: Path, world: str) -> dict[str, list]:
    lists = {}
    for category, name in LIST_FILES.items():
        data = release.read_json(server / "worlds" / world / name, name)
        require(isinstance(data, list) and all(isinstance(r, dict) and isinstance(r.get("pack_id"), str) for r in data), f"Malformed {name}")
        lists[category] = data
    return lists


def preflight(args) -> dict:
    server = args.server.resolve()
    require(server.is_dir() and not args.server.is_symlink(), f"Server root missing: {server}")
    world_dir = server / "worlds" / args.world
    release.check_server_root(server, args.world)
    require(args.pinned_manifest or args.allow_fixture_certificate,
            "--pinned-manifest (the certified candidate manifest) is required to prove VCMC parity")
    summary = release.verify_release_stack(args.manifest, args.base, args.pinned_manifest)
    image_id = None
    if args.image_json:
        image_id = release.read_json(args.image_json, "runtime image record")["id"]
    certificate = release.verify_certificate(args.certificate, summary["manifestSha256"], args.allow_fixture_certificate, image_id)
    stopped = stop_evidence(args, server)
    if certificate["fixture"]:
        require(stopped.get("disposableFixture"), "Fixture certificates may only install into a marked disposable server root")
    if image_id and stopped.get("image"):
        require(stopped["image"] == image_id, "Container image differs from the pinned runtime revision")
    if not certificate["fixture"] and stopped.get("container"):
        require(stopped.get("image") == certificate["imageId"], "Container image differs from the image the certificate was issued for")
    # Production eligibility needs the certified image proven on the real stopped container
    # and the frozen VCMC bytes; a disposable rehearsal is never eligible.
    certificate = {**certificate, "productionEligible": bool(certificate["productionEligible"] and stopped.get("container")
                                                            and stopped.get("image") == certificate.get("imageId") and summary["vcmcPinned"])}
    properties = release.check_server_properties(server, args.world)

    # Preview pack and duplicate UUIDs anywhere in the server's pack folders.
    candidate = {row["uuid"] for row in summary["rows"]}
    displaced = []
    for category in LIST_FILES:
        for folder, uid in release.pack_headers(server / category).items():
            require(uid != release.PREVIEW_PACK_UUID, f"Preview notification pack present in {folder}; this is a preview copy, not a production target")
            if uid in candidate and folder.name != "pack_" + uid:
                displaced.append(str(folder.relative_to(server)))
    lists = world_lists(server, args.world)
    for category, rows in lists.items():
        for row in rows:
            uid = row["pack_id"]
            require(uid != release.PREVIEW_PACK_UUID, "World lists the preview notification pack; refuse to upgrade a preview copy")
            require(uid in candidate or uid in release.RETIRED_PACKS, f"World lists a pack outside the release that installation would drop: {uid}")
    for other in sorted((server / "config").iterdir()) if (server / "config").is_dir() else []:
        perms = other / "permissions.json"
        if other.is_dir() and perms.is_file() and other.name not in release.expected_permissions(summary):
            modules = release.read_json(perms, "permissions").get("allowed_modules", [])
            require(release.GAMETEST not in modules, f"Unexpected GameTest grant in config/{other.name}")
    files, _ = release.inventory(server)
    needed = 2 * sum(row["size"] for row in files) + 64 * 2**20
    require(args.transaction is not None, "--transaction is required (a new directory outside the server root)")
    transaction = args.transaction.parent.resolve() / args.transaction.name
    require(not transaction.exists(), f"Transaction directory already exists: {transaction}")
    require(not transaction.is_relative_to(server) and not server.is_relative_to(transaction), "Transaction directory must be outside the server root")
    free = shutil.disk_usage(transaction.parent).free
    require(free >= needed, f"Insufficient disk space for the paired backup: {free} < {needed} bytes")
    return {
        "server": server, "world": args.world, "worldDir": world_dir, "transaction": transaction, "summary": summary,
        "certificate": certificate, "stopped": stopped, "properties": properties, "lists": lists, "displaced": displaced,
        "permissions": release.expected_permissions(summary), "serverFiles": len(files),
    }


def install(plan: dict, args, hooks=None) -> dict:
    """Backup, mutate and verify. hooks lets tests inject failures at named steps."""
    hooks = hooks or {}
    step = lambda name: hooks.get(name, lambda: None)()  # noqa: E731
    server, world, transaction, summary = plan["server"], plan["world"], plan["transaction"], plan["summary"]
    receipt = {
        "status": "PREPARED", "approvalEvidence": args.approval_evidence, "server": str(server), "world": world,
        "manifestSha256": summary["manifestSha256"], "certificate": plan["certificate"],
        "productionEligible": plan["certificate"]["productionEligible"], "transaction": str(transaction),
        "startedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(), "serverStarted": False,
    }
    transaction.mkdir(parents=True)
    backup = transaction / "paired-before"
    runtime = {"image": plan["stopped"].get("image"), "binarySha256": None}
    binary = server / "bedrock_server"
    if binary.is_file():
        runtime["binarySha256"] = release.sha(binary)
    evidence = {"exitCode": 0, "stopEvidence": plan["stopped"], "runtimeRevision": runtime,
                "priorWorldLists": plan["lists"], "serverProperties": plan["properties"]}
    receipt["pairedBackup"] = str(backup)

    def write_receipt():
        (transaction / "INSTALL_RECEIPT.json").write_text(json.dumps(receipt, indent=2) + "\n")

    try:
        before = release.create_paired_backup(server, backup, world, evidence, copy=hooks.get("backup_copy", shutil.copy2))
    except BaseException as error:  # nothing has been mutated yet
        receipt.update(status="REFUSED_BACKUP_UNVERIFIED", error=str(error))
        write_receipt()
        raise
    before_hashes = {row["path"]: row["sha256"] for row in before["files"]}
    receipt.update(backupFiles=len(before_hashes), backupBytes=before["totalBytes"])

    mutated = False
    try:
        stage = transaction / "candidate-stage"
        stage.mkdir()
        for row in summary["rows"]:
            staged = stage / row["category"] / ("pack_" + row["uuid"])
            shutil.copytree(Path(summary["base"]) / row["folder"], staged)
            require(release.tree_hashes(staged) == row["hashes"], f"Staged copy differs: {row['uuid']}")
        # Recheck the certified stop and image just before the first target mutation.
        step("before_recheck")
        if args.container:
            state = container_state(args.container, server)
            require(state["image"] == plan["stopped"]["image"], "Container image changed since preflight")
        current, _ = release.inventory(server)
        require(current == before["files"], "Server root changed after the paired backup")
        replaced = transaction / "replaced"
        mutated = True
        step("before_packs")
        for rel in plan["displaced"]:
            (replaced / rel).parent.mkdir(parents=True, exist_ok=True)
            (server / rel).rename(replaced / rel)
        for row in summary["rows"]:
            target = server / row["category"] / ("pack_" + row["uuid"])
            if target.exists():
                (replaced / row["category"]).mkdir(parents=True, exist_ok=True)
                target.rename(replaced / row["category"] / target.name)
            target.parent.mkdir(parents=True, exist_ok=True)
            (stage / row["category"] / target.name).rename(target)
            step("after_pack")
        step("before_lists")
        for category, name in LIST_FILES.items():
            rows = [{"pack_id": r["uuid"], "version": r["version"]} for r in summary["rows"] if r["category"] == category]
            (plan["worldDir"] / name).write_text(json.dumps(rows, indent=2) + "\n")
        step("before_permissions")
        for folder, modules in plan["permissions"].items():
            path = server / "config" / folder / "permissions.json"
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps({"allowed_modules": modules}, indent=2) + "\n")
        step("before_verify")
        # World data, properties and everything outside the replaced packs must be unchanged.
        after, _ = release.inventory(server)
        after_hashes = {row["path"]: row["sha256"] for row in after}
        owned_files = {f"worlds/{world}/{name}" for name in LIST_FILES.values()}
        owned_files |= {f"config/{folder}/permissions.json" for folder in plan["permissions"]}
        owned_dirs = [f"{r['category']}/pack_{r['uuid']}/" for r in summary["rows"]] + [rel + "/" for rel in plan["displaced"]]
        touched = lambda p: p in owned_files or any(p.startswith(d) for d in owned_dirs)  # noqa: E731
        changed = sorted(p for p in set(before_hashes) | set(after_hashes) if not touched(p) and before_hashes.get(p) != after_hashes.get(p))
        require(not changed, f"Installation changed files it does not own: {changed[:5]}")
        release.verify_restored_stack(server, summary, world)
        for folder, modules in plan["permissions"].items():
            data = release.read_json(server / "config" / folder / "permissions.json", "permissions")
            require(data == {"allowed_modules": modules}, f"Script permissions differ in config/{folder}")
        require(release.read_properties(server / "server.properties") == release.read_properties(backup / "server/server.properties"), "server.properties changed")
        receipt.update(status="INSTALLED_STOPPED_AWAITING_SEPARATE_BOOT_APPROVAL", worldDataUnchanged=True,
                       installedPacks=len(summary["rows"]), scriptPermissions=plan["permissions"], displacedPackFolders=plan["displaced"])
        write_receipt()
        return receipt
    except BaseException as error:
        receipt.update(status="FAILED", error=str(error))
        if mutated:
            try:
                rollback(server, backup, transaction, hooks)
                receipt["status"] = "ROLLED_BACK_AFTER_FAILURE"
            except BaseException as rollback_error:  # leave everything in place for review
                receipt.update(status="HELD_FOR_PAIRED_ROLLBACK_REVIEW", rollbackError=str(rollback_error), serverStarted=False)
        write_receipt()
        raise


def rollback(server: Path, backup: Path, transaction: Path, hooks=None) -> None:
    """Restores and verifies the whole paired root in a fresh sibling first, then swaps it
    in. If the swap fails part-way, every moved entry is put back and the error raised, so
    the served root is never left emptied."""
    hooks = hooks or {}
    fresh = transaction / "restore-staging"
    release.restore_paired_backup(backup, fresh, copy=hooks.get("rollback_copy", shutil.copy2))
    metadata = release.verify_paired_backup(backup)
    staged, staged_dirs = release.inventory(fresh)
    require({r["path"]: r["sha256"] for r in staged} == {r["path"]: r["sha256"] for r in metadata["files"]}, "Restore staging differs from the paired backup")
    failed = transaction / "failed-server"
    failed.mkdir()
    moved_out, moved_in = [], []
    move = hooks.get("rollback_move", lambda source, target: source.rename(target))
    try:
        for child in sorted(server.iterdir()):
            move(child, failed / child.name)
            moved_out.append(child.name)
        for child in sorted(fresh.iterdir()):
            move(child, server / child.name)
            moved_in.append(child.name)
    except BaseException:
        for name in reversed(moved_in):
            (server / name).rename(fresh / name)
        for name in reversed(moved_out):
            (failed / name).rename(server / name)
        raise
    fresh.rmdir()
    files, directories = release.inventory(server)
    require({r["path"]: r["sha256"] for r in files} == {r["path"]: r["sha256"] for r in metadata["files"]}, "Rollback differs from the verified paired backup")
    # inventory() lists Path traversal order; compare both sides in one order.
    require(sorted(directories) == sorted(metadata["directories"]), "Rollback directory set differs from the paired backup")


def parse_args(argv=None):
    here = Path(__file__).resolve().parent
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--server", type=Path, required=True, help="Clean-stopped server root (mounted at /srv/bds)")
    parser.add_argument("--world", required=True, help="World folder name; must equal level-name")
    parser.add_argument("--manifest", type=Path, default=here / "RELEASE_STACK.json")
    parser.add_argument("--certificate", type=Path, default=here / "RELEASE_VERIFICATION.json")
    parser.add_argument("--base", type=Path, help="Version root the manifest folders are relative to")
    parser.add_argument("--pinned-manifest", type=Path, help="Pinned candidate manifest for VCMC byte parity")
    parser.add_argument("--image-json", type=Path, help="runtime/IMAGE.json pinning the engine image")
    parser.add_argument("--container", help="Stopped container that mounts the server root")
    parser.add_argument("--transaction", type=Path, help="New directory for the backup, staging and receipt")
    parser.add_argument("--allow-fixture-certificate", action="store_true", help="Offline tests only; never production-eligible")
    parser.add_argument("--execute", action="store_true")
    parser.add_argument("--approval-evidence")
    return parser.parse_args(argv)


def main(argv=None, hooks=None) -> int:
    args = parse_args(argv)
    try:
        require(not args.execute or (args.approval_evidence and len(args.approval_evidence.strip()) >= 3), "Record the separate deployment approval with --approval-evidence")
        plan = preflight(args)
    except Refusal as error:
        print(json.dumps({"status": "REFUSED", "reason": str(error), "modified": False}))
        return 2
    if not args.execute:
        print(json.dumps({"status": "PREFLIGHT_PASSED_NO_CHANGES", "modified": False, "world": plan["world"],
                          "manifestSha256": plan["summary"]["manifestSha256"], "productionEligible": plan["certificate"]["productionEligible"],
                          "serverFiles": plan["serverFiles"], "permissions": plan["permissions"], "displaced": plan["displaced"]}))
        return 0
    try:
        receipt = install(plan, args, hooks)
    except BaseException as error:  # noqa: BLE001 - reported with the receipt status
        receipt = release.read_json(plan["transaction"] / "INSTALL_RECEIPT.json", "receipt") if (plan["transaction"] / "INSTALL_RECEIPT.json").is_file() else {"status": "FAILED"}
        print(json.dumps({"status": receipt["status"], "reason": str(error), "transaction": str(plan["transaction"])}))
        return 3
    print(json.dumps({"status": receipt["status"], "productionEligible": receipt["productionEligible"], "transaction": receipt["transaction"], "serverStarted": False}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
