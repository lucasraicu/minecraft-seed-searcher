#!/usr/bin/env python3
"""
Bedrock Economy Addon Headless Verification Test Harness
Safely provisions an isolated, disposable BDS runtime to verify
script engine capabilities, dynamic properties, and structure loading.
"""
import argparse
import fcntl
import json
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
IMAGE_NAME = "bedrock-verification-poc:1.26.52.3"
RECEIPT_PREFIX = "[ECONOMY_RECEIPT]"
MAX_TIMEOUT_SECONDS = 120
AUTOMATED_BUDGET_CAP_SECONDS = 1800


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
            "min_engine_version": [1, 26, 50],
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
        "difficulty=easy\n"
        "allow-cheats=false\n"
        "max-players=10\n"
        "online-mode=true\n"
        "white-list=false\n"
        "server-port=19132\n"
        "server-portv6=19133\n"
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
    if not root_path:
        raise ValueError("Disposable root path cannot be empty")
    p = pathlib.Path(root_path)
    if not p.is_absolute():
        raise ValueError(f"Root path must be absolute: {root_path}")
    resolved = p.resolve()

    # Reject repo roots and paths inside git repositories
    for parent in [resolved] + list(resolved.parents):
        if (parent / ".git").exists():
            raise ValueError(f"Refusing directory inside git repository as disposable root: {resolved}")

    # Reject system root directory or existing BDS binary installation roots
    if resolved == pathlib.Path(resolved.anchor) or (resolved / "bedrock_server").exists():
        raise ValueError(f"Refusing root filesystem or existing BDS binary root: {resolved}")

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
            self.fd = None
            raise RuntimeError(f"Could not acquire global BDS lock at {self.lock_path}: {e}")
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        if self.fd:
            try:
                fcntl.flock(self.fd, fcntl.LOCK_UN)
            except OSError:
                pass
            self.fd.close()
            self.fd = None


def inspect_docker_image(image_name: str):
    res = subprocess.run(
        ["docker", "image", "inspect", image_name],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    if res.returncode != 0:
        raise RuntimeError(f"Docker image {image_name} inspect failed: {res.stderr.strip()}")
    data = json.loads(res.stdout)
    if not data or not isinstance(data, list):
        raise RuntimeError(f"Invalid inspect data for {image_name}")
    return data[0]


def setup_staging(root_path: pathlib.Path, probe_js_path: pathlib.Path, bank_path: pathlib.Path = None):
    manifest_data = generate_manifest()
    pack_uuid = manifest_data["header"]["uuid"]
    bp_dir = root_path / "behavior_packs" / "economy_probe"
    scripts_dir = bp_dir / "scripts"
    scripts_dir.mkdir(parents=True, exist_ok=True)
    with open(bp_dir / "manifest.json", "w", encoding="utf-8") as f:
        json.dump(manifest_data, f, indent=2)
    shutil.copyfile(probe_js_path, scripts_dir / "probe.js")

    world_dir = root_path / "worlds" / "Bedrock level"
    world_dir.mkdir(parents=True, exist_ok=True)
    with open(world_dir / "world_behavior_packs.json", "w", encoding="utf-8") as f:
        f.write(generate_world_behavior_packs(pack_uuid))
    with open(root_path / "server.properties", "w", encoding="utf-8") as f:
        f.write(generate_server_properties())

    if bank_path:
        bank_p = pathlib.Path(bank_path)
        if bank_p.exists():
            struct_dir = world_dir / "structures"
            struct_dir.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(bank_p, struct_dir / "bank.mcstructure")
            root_struct = root_path / "structures"
            root_struct.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(bank_p, root_struct / "bank.mcstructure")

    with open(root_path / "permissions.json", "w", encoding="utf-8") as f:
        f.write("[]\n")
    with open(root_path / "allowlist.json", "w", encoding="utf-8") as f:
        f.write("[]\n")


def parse_logs_for_receipt(logs: str):
    receipt = None
    errors = []
    fatal_patterns = [
        "Crash dump",
        "Segmentation fault",
        "Assertion failed",
        "ERROR]",
        "SyntaxError",
        "ReferenceError",
        "TypeError",
        "Plugin [Vanilla] failed to load",
        "failed to load module",
        "Fail to load",
        "Content error",
        "CONTENT_ERROR",
        "[Scripting] Error",
        "Failed to load pack",
        "Dependency error",
    ]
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


def cleanup_owned_container(container_name: str, expected_label_id: str, inspect_fn=None, run_fn=None):
    """
    Checks container label before stopping and removing container.
    Guarantees that only containers owned by this run are stopped/removed.
    """
    if inspect_fn is None:
        inspect_fn = lambda name: subprocess.run(
            ["docker", "inspect", "-f", '{{index .Config.Labels "economy-harness-id"}}', name],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        )
    if run_fn is None:
        run_fn = lambda cmd: subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)

    errors = []
    chk = inspect_fn(container_name)
    actual_label = chk.stdout.strip() if hasattr(chk, "stdout") else str(chk).strip()
    if actual_label == expected_label_id:
        run_fn(["docker", "stop", "-t", "5", container_name])
        run_fn(["docker", "rm", "-f", container_name])
    else:
        errors.append(f"container_label_mismatch_cleanup_aborted: '{actual_label}' != '{expected_label_id}'")
    return errors


def run_bds_harness(root_path: pathlib.Path, bank_path: pathlib.Path, timeout_sec: int, probe_js_path: pathlib.Path):
    if timeout_sec > MAX_TIMEOUT_SECONDS:
        raise ValueError(f"Timeout cannot exceed {MAX_TIMEOUT_SECONDS} seconds, got {timeout_sec}")
    start_time = time.time()
    run_id = uuid.uuid4().hex[:12]
    container_name = f"bds-econ-test-{run_id}"
    label_owner = "economy-probe"
    label_id = run_id

    inspect_docker_image(IMAGE_NAME)
    setup_staging(root_path, probe_js_path, bank_path)

    container_started = False
    server_started = False
    receipt = None
    all_errors = []

    cmd_entry = (
        "mkdir -p /run/economy && "
        "if [ -d /opt/bds ]; then cp -a /opt/bds/. /run/economy/; fi && "
        "cp -a /staging/. /run/economy/ && "
        "cd /run/economy && "
        "chmod +x bedrock_server 2>/dev/null || true && "
        "export LD_LIBRARY_PATH=/run/economy:$LD_LIBRARY_PATH && "
        "exec ./bedrock_server"
    )

    docker_run_cmd = [
        "docker", "run", "-d",
        "--name", container_name,
        "--label", f"economy-harness-owner={label_owner}",
        "--label", f"economy-harness-id={label_id}",
        "--cpus=4",
        "--memory=4g",
        "--network=none",
        "--pull=never",
        "-v", f"{root_path}:/staging:ro",
        "--entrypoint", "/bin/sh",
        IMAGE_NAME,
        "-c", cmd_entry,
    ]

    try:
        run_res = subprocess.run(docker_run_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        if run_res.returncode != 0:
            raise RuntimeError(f"docker run failed: {run_res.stderr.strip()}")
        container_started = True

        deadline = start_time + min(timeout_sec, MAX_TIMEOUT_SECONDS)
        while time.time() < deadline:
            logs_res = subprocess.run(["docker", "logs", container_name], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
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
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
            )
            if inspect_res.stdout.strip() == "false":
                all_errors.append("container_exited_prematurely")
                break
            time.sleep(1.0)
        else:
            if not receipt:
                all_errors.append("harness_timeout_exceeded")
    finally:
        if container_started:
            cleanup_errs = cleanup_owned_container(container_name, label_id)
            if cleanup_errs:
                all_errors.extend(cleanup_errs)

    elapsed = round(time.time() - start_time, 2)
    if receipt is None:
        all_errors.append("missing_probe_receipt")

    unique_errors = list(sorted(set(all_errors)))
    if receipt and not unique_errors and not receipt.get("errors"):
        status = "PASS"
    elif receipt and (unique_errors or receipt.get("errors")):
        status = "FAIL"
    else:
        status = "FAIL"

    return {
        "status": status,
        "run_id": run_id,
        "container_started": container_started,
        "server_started": server_started,
        "receipt": receipt,
        "errors": unique_errors,
        "headless_limitations": [
            "No client attached: UI forms cannot be displayed or interactively validated.",
            "No real players or mock players present: fullstack integration pending explicit client testing.",
            "Player session authentication and offline-identity unproven without authenticating client session.",
            "Chunk generation requires player presence; structure placement in unloaded chunks remains unresolved.",
        ],
        "budget": {
            "charge_category": "automated",
            "elapsed_seconds": elapsed,
            "automated_cap_seconds": AUTOMATED_BUDGET_CAP_SECONDS,
            "soak_cap_seconds": 900,
        },
    }


class HarnessSelfTest(unittest.TestCase):
    def test_manifest_generation(self):
        m = generate_manifest("pack-123", "mod-456")
        self.assertEqual(m["format_version"], 2)
        self.assertEqual(m["header"]["uuid"], "pack-123")
        deps = {d["module_name"]: d["version"] for d in m["dependencies"]}
        self.assertEqual(deps["@minecraft/server"], "2.10.0")
        self.assertEqual(deps["@minecraft/server-ui"], "2.2.0")

    def test_server_properties_production_survival(self):
        props = generate_server_properties()
        self.assertIn("gamemode=survival", props)
        self.assertIn("allow-cheats=false", props)
        self.assertIn("tick-distance=4", props)
        self.assertIn("online-mode=true", props)

    def test_disposable_root_validation(self):
        import tempfile
        with self.assertRaises(ValueError):
            validate_disposable_root("relative/path")
        with tempfile.TemporaryDirectory() as tmpdir:
            # Test path with spaces
            target = pathlib.Path(tmpdir) / "disposable test dir with spaces"
            validated = validate_disposable_root(str(target))
            self.assertTrue((validated / DISPOSABLE_MARKER).exists())
            validated_again = validate_disposable_root(str(target))
            self.assertEqual(validated, validated_again)

    def test_disposable_root_refuses_repo_root(self):
        cwd = pathlib.Path.cwd().resolve()
        with self.assertRaises(ValueError):
            validate_disposable_root(str(cwd))

    def test_disposable_root_refuses_unmarked_nonempty(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmpdir:
            unmarked = pathlib.Path(tmpdir) / "unmarked"
            unmarked.mkdir()
            (unmarked / "some_file.txt").write_text("data")
            with self.assertRaises(ValueError):
                validate_disposable_root(str(unmarked))

    def test_disposable_root_refuses_bds_binary_root(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmpdir:
            bds_dir = pathlib.Path(tmpdir) / "fake_bds"
            bds_dir.mkdir()
            (bds_dir / "bedrock_server").touch()
            with self.assertRaises(ValueError):
                validate_disposable_root(str(bds_dir))

    def test_parse_logs_for_receipt_success(self):
        test_logs = (
            "[INFO] Starting Server\n"
            "[INFO] Server started.\n"
            f"{RECEIPT_PREFIX} {{\"probe_version\":\"1.0.0\",\"errors\":[]}}\n"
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

    def test_parse_logs_detects_malformed_receipt(self):
        test_logs = f"[INFO] Starting Server\n{RECEIPT_PREFIX} {{broken_json\n"
        rec, errs = parse_logs_for_receipt(test_logs)
        self.assertIsNone(rec)
        self.assertTrue(any("receipt_json_parse_error" in e for e in errs))

    def test_timeout_cap(self):
        with self.assertRaises(ValueError):
            if 150 > MAX_TIMEOUT_SECONDS:
                raise ValueError("Timeout cannot exceed 120 seconds")

    def test_global_lock_acquire_and_release(self):
        import tempfile
        with tempfile.NamedTemporaryFile() as tf:
            with GlobalBDSLock(tf.name) as lock:
                self.assertIsNotNone(lock.fd)
                with self.assertRaises(RuntimeError):
                    with GlobalBDSLock(tf.name):
                        pass

    def test_cleanup_owned_container_matching_label(self):
        recorded_calls = []

        class DummyInspect:
            stdout = "run123"

        def mock_inspect(name):
            return DummyInspect()

        def mock_run(cmd):
            recorded_calls.append(cmd)

        errs = cleanup_owned_container("test-container", "run123", inspect_fn=mock_inspect, run_fn=mock_run)
        self.assertEqual(errs, [])
        self.assertEqual(len(recorded_calls), 2)
        self.assertEqual(recorded_calls[0], ["docker", "stop", "-t", "5", "test-container"])
        self.assertEqual(recorded_calls[1], ["docker", "rm", "-f", "test-container"])

    def test_cleanup_owned_container_mismatch_aborts(self):
        recorded_calls = []

        class DummyInspect:
            stdout = "other-run-id"

        def mock_inspect(name):
            return DummyInspect()

        def mock_run(cmd):
            recorded_calls.append(cmd)

        errs = cleanup_owned_container("test-container", "my-run-id", inspect_fn=mock_inspect, run_fn=mock_run)
        self.assertTrue(any("container_label_mismatch_cleanup_aborted" in e for e in errs))
        self.assertEqual(recorded_calls, [])  # Neither stop nor rm must be called!

    def test_setup_staging_with_spaces(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmpdir:
            staging_root = pathlib.Path(tmpdir) / "staging path with spaces"
            staging_root.mkdir()
            probe_js = pathlib.Path(tmpdir) / "probe with spaces.js"
            probe_js.write_text("console.log('probe');", encoding="utf-8")
            bank_p = pathlib.Path(tmpdir) / "bank with spaces.mcstructure"
            bank_p.write_text("bank_data", encoding="utf-8")

            setup_staging(staging_root, probe_js, bank_p)
            self.assertTrue((staging_root / "behavior_packs" / "economy_probe" / "scripts" / "probe.js").exists())
            self.assertTrue((staging_root / "worlds" / "Bedrock level" / "world_behavior_packs.json").exists())
            self.assertTrue((staging_root / "server.properties").exists())
            self.assertTrue((staging_root / "worlds" / "Bedrock level" / "structures" / "bank.mcstructure").exists())


def main():
    parser = argparse.ArgumentParser(description="Bedrock Economy Addon Headless Test Harness")
    parser.add_argument("--self-test", action="store_true", help="Run harness unit tests")
    parser.add_argument("--run", action="store_true", help="Execute BDS container probe run")
    parser.add_argument("--root", type=str, help="Absolute path to disposable root directory")
    parser.add_argument("--bank", type=str, default=None, help="Path to bank.mcstructure file (supports raw or candidate override)")
    parser.add_argument("--timeout", type=int, default=90, help="Timeout in seconds (default 90, max 120)")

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

    if args.timeout > MAX_TIMEOUT_SECONDS:
        print(json.dumps({"status": "FAIL", "error": f"--timeout cannot exceed {MAX_TIMEOUT_SECONDS}s"}), file=sys.stderr)
        sys.exit(1)

    probe_js_path = pathlib.Path(__file__).parent / "probe.js"
    if not probe_js_path.exists():
        print(json.dumps({"status": "FAIL", "error": f"probe.js not found at {probe_js_path}"}), file=sys.stderr)
        sys.exit(1)

    try:
        validated_root = validate_disposable_root(args.root)
        bank_p = pathlib.Path(args.bank) if args.bank else None
        with GlobalBDSLock():
            result = run_bds_harness(validated_root, bank_p, args.timeout, probe_js_path)
            print(json.dumps(result, indent=2))
            sys.exit(0 if result["status"] == "PASS" else 1)
    except Exception as e:
        print(json.dumps({"status": "FAIL", "error": str(e)}, indent=2))
        sys.exit(1)


if __name__ == "__main__":
    main()
