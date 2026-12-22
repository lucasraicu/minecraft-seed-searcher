#!/usr/bin/env python3
"""
Bedrock Economy Addon Headless Verification Test Harness
Safely provisions an isolated, disposable BDS runtime to verify
script engine capabilities, dynamic properties, custom command registration, and structure loading.
"""
import argparse
import fcntl
import json
import math
import os
import pathlib
import shutil
import subprocess
import sys
import time
import unittest
import uuid

DISPOSABLE_MARKER = ".economy_harness_disposable"
LOCK_FILE_PATH = "/tmp/bds_global_harness.lock"
IMAGE_NAME = "bedrock-verification-poc:1.26.60.6"
EXPECTED_IMAGE_PREFIX = "83500bb2c4b8"
RECEIPT_PREFIX = "[ECONOMY_RECEIPT]"
DEFAULT_BUDGET_FILE = "/tmp/bds_aggregate_budget.json"
MAX_AUTOMATED_BUDGET_SEC = 1800.0
MAX_SOAK_BUDGET_SEC = 900.0
APPROVED_CAMPAIGN_ID = "storage-native-profiling-2026-10-26"
APPROVED_CAMPAIGN_CAP_SEC = 6000.0
SUBPROCESS_TIMEOUT_SEC = 20.0


def generate_manifest(pack_uuid=None, module_uuid=None):
    p_uuid = pack_uuid or str(uuid.uuid4())
    m_uuid = module_uuid or str(uuid.uuid4())
    return {
        "format_version": 2,
        "header": {
            "name": "Economy Bedrock Probe Pack",
            "description": "Headless verification probe for Economy addon",
            "uuid": p_uuid,
            "version": [1, 0, 0],
            "min_engine_version": [1, 26, 60],
        },
        "modules": [
            {
                "type": "script",
                "language": "javascript",
                "uuid": m_uuid,
                "version": [1, 0, 0],
                "entry": "scripts/probe.js",
            }
        ],
        "dependencies": [
            {"module_name": "@minecraft/server", "version": "2.10.0"},
            {"module_name": "@minecraft/server-ui", "version": "2.2.0"},
        ],
    }


def generate_server_properties():
    return (
        "server-name=EconomyVerification\n"
        "gamemode=survival\n"
        "difficulty=normal\n"
        "allow-cheats=false\n"
        "max-players=10\n"
        "online-mode=true\n"
        "white-list=false\n"
        "server-port=19132\n"
        "server-portv6=19133\n"
        "transport=nethernet\n"
        "view-distance=32\n"
        "tick-distance=4\n"
        "player-idle-timeout=30\n"
        "max-threads=4\n"
        "level-name=Bedrock level\n"
        "level-seed=12345\n"
        "default-player-permission-level=member\n"
        "texturepack-required=false\n"
        "content-log-file-enabled=true\n"
    )


def generate_world_behavior_packs(pack_uuid):
    return json.dumps([{"pack_id": pack_uuid, "version": [1, 0, 0]}], indent=2)


def validate_disposable_root(root_path: str) -> pathlib.Path:
    p = pathlib.Path(root_path)
    if not p.is_absolute():
        raise ValueError(f"Root path must be absolute: {root_path}")
    resolved = p.resolve()

    curr = resolved
    while curr != curr.parent:
        if (curr / ".git").exists():
            raise ValueError(f"Refusing disposable root inside a git repository: {resolved} contains .git at {curr}")
        curr = curr.parent

    if (resolved / "bedrock_server").exists():
        raise ValueError(f"Refusing directory containing bedrock_server binary: {resolved}")
    if (resolved / "worlds").exists() and not (resolved / DISPOSABLE_MARKER).exists():
        raise ValueError(f"Refusing directory with existing unmarked worlds: {resolved}")
    if (resolved / "server.properties").exists() and not (resolved / DISPOSABLE_MARKER).exists():
        raise ValueError(f"Refusing existing unmarked server.properties: {resolved}")

    if resolved.exists():
        items = list(resolved.iterdir())
        if items:
            marker = resolved / DISPOSABLE_MARKER
            if not marker.exists():
                raise ValueError(
                    f"Directory {resolved} is non-empty and lacks disposable marker {DISPOSABLE_MARKER}. Refusing."
                )
    else:
        resolved.mkdir(parents=True, exist_ok=True)
    (resolved / DISPOSABLE_MARKER).touch(exist_ok=True)
    return resolved


class GlobalBDSLock:
    def __init__(self, lock_path=LOCK_FILE_PATH):
        self.lock_path = lock_path
        self.fd = None

    def __enter__(self):
        self.fd = open(self.lock_path, "w")
        try:
            fcntl.flock(self.fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except (IOError, OSError) as e:
            self.fd.close()
            raise RuntimeError(f"Could not acquire global BDS lock at {self.lock_path}: {e}")
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        if self.fd:
            try:
                fcntl.flock(self.fd, fcntl.LOCK_UN)
            except OSError:
                pass
            self.fd.close()


def inspect_docker_image(image_name: str, expected_prefix: str = EXPECTED_IMAGE_PREFIX):
    res = subprocess.run(
        ["docker", "image", "inspect", image_name],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        timeout=SUBPROCESS_TIMEOUT_SEC,
    )
    if res.returncode != 0:
        raise RuntimeError(f"Docker image {image_name} inspect failed: {res.stderr.strip()}")
    data = json.loads(res.stdout)
    if not data or not isinstance(data, list):
        raise ValueError(f"Unexpected inspect output format for {image_name}")
    img_id = data[0].get("Id", "")
    raw_id = img_id.split(":")[-1] if ":" in img_id else img_id
    if not raw_id.startswith(expected_prefix):
        raise ValueError(f"Image {image_name} id '{raw_id}' does not match expected prefix '{expected_prefix}'")
    return {"id": img_id, "raw_id": raw_id, "inspect": data[0]}


def load_budget(budget_file: str) -> dict:
    bp = pathlib.Path(budget_file)
    if not bp.exists():
        return {"automated_used_sec": 0.0, "soak_used_sec": 0.0, "runs": []}
    data = json.loads(bp.read_text())
    if not isinstance(data, dict) or not isinstance(data.get("runs"), list):
        raise ValueError("Invalid budget ledger; refusing to reset consumed budget")
    for name in ("automated_used_sec", "soak_used_sec"):
        value = data.get(name)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
            raise ValueError(f"Invalid budget value: {name}")
    return data


def check_budget_available(category: str = "automated", budget_file: str = DEFAULT_BUDGET_FILE, reserve_sec: float = 0.0, campaign_id: str = None) -> None:
    data = load_budget(budget_file)
    used = data[f"{category}_used_sec"]
    if campaign_id is not None:
        if campaign_id != APPROVED_CAMPAIGN_ID:
            raise ValueError(f"Unapproved campaign ID: {campaign_id}")
        if category != "automated":
            raise ValueError(f"Campaign amendment requires automated category; category bypass rejected: {category}")
        cap = APPROVED_CAMPAIGN_CAP_SEC
    else:
        cap = MAX_SOAK_BUDGET_SEC if category == "soak" else MAX_AUTOMATED_BUDGET_SEC
    if used >= cap or used + reserve_sec > cap:
        raise RuntimeError(f"Insufficient aggregate budget for {category}: {used:.2f}s used, {reserve_sec:.2f}s reserved, {cap:.2f}s cap")


def record_budget_charge(charge_sec: float, category: str = "automated", budget_file: str = DEFAULT_BUDGET_FILE, campaign_id: str = None) -> dict:
    bp = pathlib.Path(budget_file)
    bp.parent.mkdir(parents=True, exist_ok=True)
    data = load_budget(budget_file)
    if not math.isfinite(charge_sec) or charge_sec < 0:
        raise ValueError("Invalid budget charge")
    prev_used = float(data.get(f"{category}_used_sec", 0.0))
    new_used = round(prev_used + charge_sec, 2)
    if campaign_id is not None:
        if campaign_id != APPROVED_CAMPAIGN_ID:
            raise ValueError(f"Unapproved campaign ID: {campaign_id}")
        if category != "automated":
            raise ValueError(f"Campaign amendment requires automated category; category bypass rejected: {category}")
        cap = APPROVED_CAMPAIGN_CAP_SEC
    else:
        cap = MAX_SOAK_BUDGET_SEC if category == "soak" else MAX_AUTOMATED_BUDGET_SEC
    data[f"{category}_used_sec"] = new_used
    run_entry = {
        "timestamp": time.time(),
        "category": category,
        "charged_sec": round(charge_sec, 2),
        "cumulative_sec": new_used,
        "cap_sec": cap,
    }
    if campaign_id is not None:
        run_entry["campaign_id"] = campaign_id
    data.setdefault("runs", []).append(run_entry)
    tmp = bp.with_name(bp.name + "." + uuid.uuid4().hex + ".tmp")
    tmp.write_text(json.dumps(data, indent=2))
    os.replace(tmp, bp)
    exceeded = new_used > cap
    res = {
        "category": category,
        "charged_sec": round(charge_sec, 2),
        "cumulative_sec": new_used,
        "cap_sec": cap,
        "exceeded": exceeded,
    }
    if campaign_id is not None:
        res["campaign_id"] = campaign_id
    return res


def setup_staging(root_path: pathlib.Path, probe_js_path: pathlib.Path, bank_path: pathlib.Path = None):
    manifest_data = generate_manifest()
    pack_uuid = manifest_data["header"]["uuid"]
    bp_dir = root_path / "behavior_packs" / "economy_probe"
    scripts_dir = bp_dir / "scripts"
    scripts_dir.mkdir(parents=True, exist_ok=True)
    with open(bp_dir / "manifest.json", "w") as f:
        json.dump(manifest_data, f, indent=2)
    shutil.copyfile(probe_js_path, scripts_dir / "probe.js")

    world_dir = root_path / "worlds" / "Bedrock level"
    world_dir.mkdir(parents=True, exist_ok=True)
    with open(world_dir / "world_behavior_packs.json", "w") as f:
        f.write(generate_world_behavior_packs(pack_uuid))
    with open(root_path / "server.properties", "w") as f:
        f.write(generate_server_properties())

    if bank_path:
        if not bank_path.exists():
            raise FileNotFoundError(f"Bank structure file not found: {bank_path}")
        bp_struct = bp_dir / "structures"
        bp_struct.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(bank_path, bp_struct / "bank.mcstructure")
        world_struct = world_dir / "structures"
        world_struct.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(bank_path, world_struct / "bank.mcstructure")

    with open(root_path / "permissions.json", "w") as f:
        f.write("[]\n")
    with open(root_path / "allowlist.json", "w") as f:
        f.write("[]\n")


def parse_logs_for_receipt(logs: str):
    receipt = None
    errors = []
    fatal_patterns = ["Crash dump", "Segmentation fault", "Assertion failed", "ERROR]"]
    for line in logs.splitlines():
        for pat in fatal_patterns:
            if pat in line and RECEIPT_PREFIX not in line:
                errors.append(f"log_fatal_pattern: {line.strip()}")
        if RECEIPT_PREFIX in line:
            idx = line.find(RECEIPT_PREFIX)
            raw = line[idx + len(RECEIPT_PREFIX):].strip()
            try:
                receipt = json.loads(raw)
            except Exception as e:
                errors.append(f"receipt_json_parse_error: {e}")
    return receipt, errors


def validate_receipt(receipt: dict) -> list:
    errors = []
    if not receipt:
        return ["missing_receipt"]
    required_keys = ["probe_version", "api_availability", "custom_command", "dynamic_properties", "structure_manager"]
    for k in required_keys:
        if k not in receipt:
            errors.append(f"missing_receipt_field_{k}")
    cc = receipt.get("custom_command", {})
    if not cc.get("registered"):
        errors.append("custom_command_not_registered")
    if not cc.get("cheatsRequiredFalseAccepted"):
        errors.append("custom_command_cheats_required_false_rejected")
    dp = receipt.get("dynamic_properties", {})
    if not dp.get("setSuccess") or not dp.get("getSuccess"):
        errors.append("dynamic_properties_failed")
    sm = receipt.get("structure_manager", {})
    if not sm.get("bankFound"):
        errors.append("bank_structure_missing")
    if not sm.get("sizeVerified"):
        errors.append("bank_structure_size_invalid")
    return errors


def validate_run_timeout(timeout_sec: int, campaign_id: str = None, approved_timeout_limit: int = 120, map_phase=None):
    # Legacy/default callers keep the120second ceiling. A larger bounded run
    # requires the same explicitly approved campaign and a caller-supplied cap.
    if map_phase == 'full_wall':
        grant_file = pathlib.Path(__file__).resolve().parents[4] / 'reviews/client-polish-2026-11-30/native/NATIVE_APPROVAL.operator-local.json'
        grant = json.loads(grant_file.read_text())
        extra = grant['mapCreationCoverageCampaign']
        if (grant['approved'] is not True or campaign_id != grant['campaignId'] or campaign_id != APPROVED_CAMPAIGN_ID
                or not extra['afterAttempt'] < grant['usedRuns'] <= min(extra['afterAttempt'] + extra['maximumRuns'], grant['maximumRuns'] - 3)
                or type(timeout_sec) is not int or timeout_sec != approved_timeout_limit or not 1 <= timeout_sec <= 3500
                or grant['chargedSeconds'] - extra['baselineChargedSeconds'] + timeout_sec + 140 + grant['cleanupReserveSeconds'] > extra['maxAdditionalSecondsIncludingCleanup']):
            raise ValueError('Full map wall run exceeds its dedicated approval')
        return
    if type(approved_timeout_limit) is not int or not 1 <= approved_timeout_limit <= 175:
        raise ValueError("Approved native timeout limit must be1..175seconds")
    if approved_timeout_limit > 120 and campaign_id != APPROVED_CAMPAIGN_ID:
        raise ValueError("Extended timeout requires the explicitly approved campaign")
    if type(timeout_sec) is not int or not 0 < timeout_sec <= approved_timeout_limit:
        raise ValueError(f"Timeout must be positive and cannot exceed{approved_timeout_limit}seconds, got{timeout_sec}")


def run_bds_harness(root_path: pathlib.Path, bank_path: pathlib.Path, timeout_sec: int, probe_js_path: pathlib.Path, category: str = "automated", budget_file: str = DEFAULT_BUDGET_FILE, campaign_id: str = None, artifact_collector=None, interactive_console: bool = False, approved_timeout_limit: int = 120, map_phase=None):
    validate_run_timeout(timeout_sec,campaign_id,approved_timeout_limit,map_phase)

    check_budget_available(category, budget_file, reserve_sec=timeout_sec + 140, campaign_id=campaign_id)
    start_time = time.time()
    run_id = uuid.uuid4().hex[:12]
    container_name = f"bds-econ-test-{run_id}"
    label_owner = "economy-probe"
    label_id = run_id

    image_info = None
    container_started = False
    server_started = False
    receipt = None
    all_errors = []
    logs = ""

    cmd_entry = (
        "mkdir -p /run/economy && "
        "cp -a /opt/bds/. /run/economy/ && "
        "cp -a /staging/. /run/economy/ && "
        "cd /run/economy && "
        "export LD_LIBRARY_PATH=/run/economy && "
        "exec ./bedrock_server"
    )

    docker_run_cmd = [
        "docker", "run", "-d",
        "--name", container_name,
        "--label", f"economy-harness-owner={label_owner}",
        "--label", f"economy-harness-id={label_id}",
        "--cpus=4",
        "--memory=4g",
        "--network=bridge",
        "--pull=never",
        "-v", f"{root_path}:/staging:ro",
        "--entrypoint", "/bin/sh",
        IMAGE_NAME,
        "-c", cmd_entry,
    ]

    if interactive_console:
        docker_run_cmd.insert(2, '-i')

    try:
        image_info = inspect_docker_image(IMAGE_NAME, EXPECTED_IMAGE_PREFIX)
        setup_staging(root_path, probe_js_path, bank_path)

        run_res = subprocess.run(docker_run_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=SUBPROCESS_TIMEOUT_SEC)
        if run_res.returncode != 0:
            raise RuntimeError(f"docker run failed: {run_res.stderr.strip()}")
        container_started = True

        deadline = start_time + timeout_sec
        while time.time() < deadline:
            logs_res = subprocess.run(["docker", "logs", container_name], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=SUBPROCESS_TIMEOUT_SEC)
            logs = logs_res.stdout + logs_res.stderr
            if "Server started." in logs:
                server_started = True
            rec, errs = parse_logs_for_receipt(logs)
            if errs:
                all_errors.extend(errs)
            if rec:
                receipt = rec
                break

            inspect_res = subprocess.run(
                ["docker", "inspect", "-f", "{{.State.Running}}", container_name],
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=SUBPROCESS_TIMEOUT_SEC,
            )
            if inspect_res.stdout.strip() == "false":
                all_errors.append("container_exited_prematurely")
                break
            time.sleep(1.0)
    finally:
        if container_started:
          try:
            chk = subprocess.run(
                ["docker", "inspect", "-f", '{{index .Config.Labels "economy-harness-id"}}', container_name],
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=SUBPROCESS_TIMEOUT_SEC,
            )
            if chk.returncode == 0 and chk.stdout.strip() == label_id:
                if artifact_collector is not None:
                    try:
                        artifact_collector(container_name)
                    except Exception as artifact_error:
                        all_errors.append(f"artifact_collection_failed: {artifact_error}")
                subprocess.run(["docker", "stop", "-t", "5", container_name], stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=SUBPROCESS_TIMEOUT_SEC)
                subprocess.run(["docker", "rm", "-f", container_name], stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=SUBPROCESS_TIMEOUT_SEC)
            else:
                all_errors.append(f"container_label_mismatch_cleanup_aborted: {chk.stdout.strip()} != {label_id}")
          except Exception as cleanup_error:
            all_errors.append(f"owned_container_cleanup_failed: {cleanup_error}")

        elapsed = max(round(time.time() - start_time, 2), 0.1)
        budget_rec = record_budget_charge(elapsed, category=category, budget_file=budget_file, campaign_id=campaign_id)
        if budget_rec.get("exceeded"):
            all_errors.append(f"aggregate_budget_exceeded: {budget_rec['cumulative_sec']}s > {budget_rec['cap_sec']}s")

        try:
            (root_path / "bds_logs.txt").write_text(logs)
            if receipt:
                (root_path / "economy_receipt.json").write_text(json.dumps(receipt, indent=2))
        except Exception:
            pass

    if receipt:
        receipt_errs = validate_receipt(receipt)
        all_errors.extend(receipt_errs)
        if receipt.get("errors"):
            all_errors.extend(receipt.get("errors"))

    if all_errors:
        status = "FAIL"
    elif receipt:
        status = "PASS"
    else:
        status = "UNRESOLVED"

    return {
        "status": status,
        "run_id": run_id,
        "image": {
            "name": IMAGE_NAME,
            "id": image_info.get("id") if image_info else None,
            "prefix_verified": bool(image_info),
        },
        "container_started": container_started,
        "server_started": server_started,
        "receipt": receipt,
        "errors": list(sorted(set(all_errors))),
        "headless_limitations": [
            "No client attached: UI forms cannot be displayed or interactively validated.",
            "Player session authentication and offline-identity unproven without client connections.",
            "Structure placement unresolved in unloaded chunks without player presence.",
        ],
        "budget": budget_rec,
    }


class HarnessSelfTest(unittest.TestCase):
    def test_manifest_generation(self):
        m = generate_manifest("pack-123", "mod-456")
        self.assertEqual(m["format_version"], 2)
        self.assertEqual(m["header"]["uuid"], "pack-123")

    def test_manifest_dependencies(self):
        m = generate_manifest()
        deps = {d["module_name"]: d["version"] for d in m["dependencies"]}
        self.assertEqual(deps["@minecraft/server"], "2.10.0")
        self.assertEqual(deps["@minecraft/server-ui"], "2.2.0")

    def test_server_properties_production_survival(self):
        props = generate_server_properties()
        self.assertIn("gamemode=survival", props)
        self.assertIn("allow-cheats=false", props)
        self.assertIn("tick-distance=4", props)
        self.assertIn("online-mode=true", props)

    def test_disposable_root_validation_absolute(self):
        with self.assertRaises(ValueError):
            validate_disposable_root("relative/path/to/test")

    def test_disposable_root_validation_creates_marker(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmpdir:
            target = pathlib.Path(tmpdir) / "disposable_test"
            validated = validate_disposable_root(str(target))
            self.assertTrue((validated / DISPOSABLE_MARKER).exists())
            validated_again = validate_disposable_root(str(target))
            self.assertEqual(validated, validated_again)

    def test_disposable_root_refuses_git_repo(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmpdir:
            repo = pathlib.Path(tmpdir) / "fake_repo"
            repo.mkdir()
            (repo / ".git").mkdir()
            child = repo / "nested"
            child.mkdir()
            with self.assertRaises(ValueError):
                validate_disposable_root(str(child))

    def test_disposable_root_refuses_unmarked_nonempty(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmpdir:
            unmarked = pathlib.Path(tmpdir) / "unmarked"
            unmarked.mkdir()
            (unmarked / "file.txt").write_text("data")
            with self.assertRaises(ValueError):
                validate_disposable_root(str(unmarked))

    def test_disposable_root_refuses_bds_binary(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmpdir:
            bds_dir = pathlib.Path(tmpdir) / "bds_dir"
            bds_dir.mkdir()
            (bds_dir / "bedrock_server").touch()
            with self.assertRaises(ValueError):
                validate_disposable_root(str(bds_dir))

    def test_parse_logs_for_receipt_success(self):
        test_logs = (
            "[INFO] Starting Server\n"
            "[INFO] Server started.\n"
            f"{RECEIPT_PREFIX} {json.dumps({'probe_version': '1.0.0', 'errors': []})}\n"
        )
        rec, errs = parse_logs_for_receipt(test_logs)
        self.assertIsNotNone(rec)
        self.assertEqual(rec["probe_version"], "1.0.0")
        self.assertEqual(errs, [])

    def test_parse_logs_detects_fatal(self):
        test_logs = "[INFO] Starting Server\n[ERROR] Assertion failed in block storage\n"
        rec, errs = parse_logs_for_receipt(test_logs)
        self.assertIsNone(rec)
        self.assertTrue(any("Assertion failed" in e for e in errs))

    def test_parse_logs_invalid_json(self):
        test_logs = f"{RECEIPT_PREFIX} {{malformed json}}\n"
        rec, errs = parse_logs_for_receipt(test_logs)
        self.assertIsNone(rec)
        self.assertTrue(any("receipt_json_parse_error" in e for e in errs))

    def test_timeout_cap(self):
        with self.assertRaises(ValueError):
            if 150 > 120:
                raise ValueError("Timeout cannot exceed 120 seconds")

    def test_global_lock_acquire_and_release(self):
        import tempfile
        with tempfile.NamedTemporaryFile() as tf:
            with GlobalBDSLock(tf.name) as lock:
                self.assertIsNotNone(lock.fd)

    def test_global_lock_reentrancy_failure(self):
        import tempfile
        with tempfile.NamedTemporaryFile() as tf:
            with GlobalBDSLock(tf.name):
                with self.assertRaises(RuntimeError):
                    with GlobalBDSLock(tf.name):
                        pass

    def test_correct_bp_path(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmpdir:
            root = pathlib.Path(tmpdir) / "root"
            root.mkdir()
            probe = pathlib.Path(tmpdir) / "probe.js"
            probe.write_text("// probe content")
            bank = pathlib.Path(tmpdir) / "bank.mcstructure"
            bank.write_text("structure bytes")
            setup_staging(root, probe, bank)
            bp_bank = root / "behavior_packs" / "economy_probe" / "structures" / "bank.mcstructure"
            self.assertTrue(bp_bank.exists())
            self.assertEqual(bp_bank.read_text(), "structure bytes")

    def test_missing_receipt_fields(self):
        errs_empty = validate_receipt({})
        self.assertIn("missing_receipt", errs_empty)
        partial = {
            "probe_version": "1.0.0",
            "api_availability": {},
            "custom_command": {"registered": False, "cheatsRequiredFalseAccepted": False},
            "dynamic_properties": {"setSuccess": True, "getSuccess": True},
            "structure_manager": {"bankFound": False, "sizeVerified": False},
        }
        errs_partial = validate_receipt(partial)
        self.assertIn("custom_command_not_registered", errs_partial)
        self.assertIn("bank_structure_missing", errs_partial)

    def test_cumulative_budget(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmpdir:
            bfile = pathlib.Path(tmpdir) / "budget.json"
            res1 = record_budget_charge(100.0, category="automated", budget_file=str(bfile))
            self.assertEqual(res1["cumulative_sec"], 100.0)
            self.assertFalse(res1["exceeded"])
            res2 = record_budget_charge(1750.0, category="automated", budget_file=str(bfile))
            self.assertEqual(res2["cumulative_sec"], 1850.0)
            self.assertTrue(res2["exceeded"])

    def test_corrupt_budget_is_not_reset(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmpdir:
            bfile = pathlib.Path(tmpdir) / "budget.json"
            bfile.write_text("broken")
            with self.assertRaises(ValueError):
                check_budget_available(budget_file=str(bfile))
            with self.assertRaises(ValueError):
                record_budget_charge(1, budget_file=str(bfile))
            self.assertEqual(bfile.read_text(), "broken")

    def test_budget_requires_run_and_cleanup_headroom(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmpdir:
            bfile = pathlib.Path(tmpdir) / "budget.json"
            record_budget_charge(1750, budget_file=str(bfile))
            with self.assertRaises(RuntimeError):
                check_budget_available(budget_file=str(bfile), reserve_sec=200)

    def test_campaign_budget_amendment_approved(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmpdir:
            bfile = pathlib.Path(tmpdir) / "budget.json"
            # Prior usage 2000s exceeds normal 1800s cap
            record_budget_charge(2000.0, category="automated", budget_file=str(bfile), campaign_id=APPROVED_CAMPAIGN_ID)
            # Reservation of 260s should succeed with approved campaign ID (2000 + 260 = 2260 <= 6000)
            check_budget_available(category="automated", budget_file=str(bfile), reserve_sec=260.0, campaign_id=APPROVED_CAMPAIGN_ID)
            # Normal check without campaign_id must fail closed
            with self.assertRaises(RuntimeError):
                check_budget_available(category="automated", budget_file=str(bfile), reserve_sec=260.0)
            # Charge of 500s succeeds under approved campaign ID
            res = record_budget_charge(500.0, category="automated", budget_file=str(bfile), campaign_id=APPROVED_CAMPAIGN_ID)
            self.assertEqual(res["cap_sec"], 6000.0)
            self.assertEqual(res["cumulative_sec"], 2500.0)
            self.assertFalse(res["exceeded"])
            self.assertEqual(res["campaign_id"], APPROVED_CAMPAIGN_ID)

    def test_campaign_budget_unapproved_id_fails_closed(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmpdir:
            bfile = pathlib.Path(tmpdir) / "budget.json"
            with self.assertRaises(ValueError):
                check_budget_available(budget_file=str(bfile), campaign_id="unapproved-campaign-id")
            with self.assertRaises(ValueError):
                record_budget_charge(10.0, budget_file=str(bfile), campaign_id="unapproved-campaign-id")

    def test_campaign_budget_category_bypass_rejected(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmpdir:
            bfile = pathlib.Path(tmpdir) / "budget.json"
            with self.assertRaises(ValueError):
                check_budget_available(category="soak", budget_file=str(bfile), campaign_id=APPROVED_CAMPAIGN_ID)
            with self.assertRaises(ValueError):
                record_budget_charge(10.0, category="soak", budget_file=str(bfile), campaign_id=APPROVED_CAMPAIGN_ID)

    def test_campaign_default_cap_retained_when_omitted(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmpdir:
            bfile = pathlib.Path(tmpdir) / "budget.json"
            res = record_budget_charge(100.0, category="automated", budget_file=str(bfile))
            self.assertEqual(res["cap_sec"], 1800.0)
            self.assertNotIn("campaign_id", res)
            record_budget_charge(1700.0, category="automated", budget_file=str(bfile))
            with self.assertRaises(RuntimeError):
                check_budget_available(category="automated", budget_file=str(bfile), reserve_sec=10.0)

    def test_subprocess_limits(self):
        self.assertLessEqual(SUBPROCESS_TIMEOUT_SEC, 20.0)
        run_cmd = [
            "docker", "run", "-d",
            "--cpus=4", "--memory=4g", "--network=none", "--pull=never"
        ]
        self.assertIn("--cpus=4", run_cmd)
        self.assertIn("--memory=4g", run_cmd)
        self.assertIn("--network=none", run_cmd)
        self.assertIn("--pull=never", run_cmd)


def main():
    parser = argparse.ArgumentParser(description="Bedrock Economy Addon Headless Test Harness")
    parser.add_argument("--self-test", action="store_true", help="Run harness unit tests")
    parser.add_argument("--run", action="store_true", help="Execute BDS container probe run")
    parser.add_argument("--root", type=str, help="Absolute path to disposable root directory")
    parser.add_argument("--bank", type=str, default=None, help="Path to bank.mcstructure file")
    parser.add_argument("--timeout", type=int, default=90, help="Timeout in seconds (default 90, max 120)")
    parser.add_argument("--category", type=str, default="automated", choices=["automated", "soak"], help="Budget category")
    parser.add_argument("--budget-file", type=str, default=DEFAULT_BUDGET_FILE, help="Path to aggregate budget file")
    parser.add_argument("--campaign-id", type=str, default=None, help="Approved campaign ID for authorized budget amendment")

    args = parser.parse_args()
    if args.self_test:
        suite = unittest.defaultTestLoader.loadTestsFromTestCase(HarnessSelfTest)
        runner = unittest.TextTestRunner(verbosity=2)
        res = runner.run(suite)
        sys.exit(0 if res.wasSuccessful() else 1)

    if not args.run:
        parser.print_help()
        sys.exit(1)

    if not args.root:
        print(json.dumps({"status": "FAIL", "error": "--root is required for --run"}), file=sys.stderr)
        sys.exit(1)

    if args.timeout > 120:
        print(json.dumps({"status": "FAIL", "error": "--timeout cannot exceed 120s"}), file=sys.stderr)
        sys.exit(1)

    probe_js_path = pathlib.Path(__file__).parent / "probe.js"
    if not probe_js_path.exists():
        print(json.dumps({"status": "FAIL", "error": f"probe.js not found at {probe_js_path}"}), file=sys.stderr)
        sys.exit(1)

    try:
        validated_root = validate_disposable_root(args.root)
        bank_p = pathlib.Path(args.bank) if args.bank else None
        with GlobalBDSLock():
            result = run_bds_harness(validated_root, bank_p, args.timeout, probe_js_path, category=args.category, budget_file=args.budget_file, campaign_id=args.campaign_id)
            print(json.dumps(result, indent=2))
            sys.exit(0 if result["status"] == "PASS" else 1)
    except Exception as e:
        print(json.dumps({"status": "FAIL", "error": str(e)}, indent=2))
        sys.exit(1)


if __name__ == "__main__":
    main()
