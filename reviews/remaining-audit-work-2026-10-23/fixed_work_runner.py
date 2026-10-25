"""Fixed-work benchmark runner: executes versioned finite manifests on real native computation.

Features:
- Executes exact work from manifest on real Backend (never cached or prerecorded).
- Enforces ordered native requests, lattice points, and nested predicate work.
- Enforces outer process wall and RSS limits (aborts trial rather than silently shortening work).
- Measures stage breakdown: native work, canonical encoding, compression, fsync,
  summary/Realm work, peak RSS, and complete durable-record time.
- Verifies output and work trace bit-for-bit against manifest expectations.
- Evaluates Delivery C: tests if summary validation is a material bottleneck.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import importlib.util
import json
import os
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

from seed_search.backend import Backend, biome_name
from seed_search.catalog.codec import validate_summary_v2
from seed_search.catalog.extract import extract_observation_v2
from seed_search.catalog.realm_evaluation import load_calibration
from seed_search.catalog.registry import canonical_json, digest
from seed_search.catalog.summaries import summarize_v2
from seed_search.realm.biomes import canonical

_DIR = Path(__file__).resolve().parent
_ROOT = Path(__file__).resolve().parents[2]


def _import_sibling(module_name: str) -> Any:
    target = _DIR / f"{module_name}.py"
    spec = importlib.util.spec_from_file_location(module_name, target)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


_fixed_realm_work = _import_sibling("fixed_realm_work")
_fixed_work_manifest = _import_sibling("fixed_work_manifest")


class FixedWorkAbort(BaseException):
    """Base class for all fixed-work benchmark aborts."""


class FixedWorkTimeout(FixedWorkAbort):
    """Raised when the outer wall clock deadline is exceeded."""


class FixedWorkMemoryLimit(FixedWorkAbort):
    """Raised when the outer RSS limit is exceeded."""


class FixedWorkOrderMismatch(FixedWorkAbort):
    """Raised when native requests or work events deviate from the manifest."""


class FixedWorkOutputMismatch(FixedWorkAbort):
    """Raised when recomputed outputs do not match manifest expectations."""


class FixedWorkIdentityMismatch(FixedWorkAbort):
    """Raised when environment or bound dependency identities do not match."""


def get_process_rss(pid: int | None = None) -> int:
    """Return process tree or self RSS in bytes.

    For the current process, uses getrusage to avoid expensive subprocess `ps` calls.
    For external child processes, queries aggregate tree RSS.
    """
    import resource
    target_pid = pid or os.getpid()
    if target_pid == os.getpid():
        ru = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        return ru if sys.platform == "darwin" else ru * 1024
    try:
        from seed_search.catalog.ingestion import _get_aggregate_rss
        return _get_aggregate_rss(target_pid)
    except Exception:
        ru = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        return ru if sys.platform == "darwin" else ru * 1024


class FixedWorkReplayBackend:
    """Backend wrapper that strictly validates native call order against manifest.

    Every request is forwarded to the REAL native backend for execution.
    No results are cached or prerecorded.
    """

    def __init__(
        self,
        backend: Backend,
        expected_requests: list[dict[str, Any]],
        *,
        on_call: Any = None,
    ):
        self._backend = backend
        self._expected = expected_requests
        self.current_index = 0
        self.native_time_seconds = 0.0
        self.on_call = on_call
        self.first_error: FixedWorkOrderMismatch | None = None

    def structures(
        self,
        name: str,
        bounds: tuple[int, int, int, int],
        viable: bool = True,
    ) -> list[tuple[int, int]]:
        if self.on_call:
            self.on_call()

        if self.current_index >= len(self._expected):
            err = FixedWorkOrderMismatch(
                f"Unexpected extra structure request at index {self.current_index}: {name}"
            )
            self.first_error = err
            raise err

        exp = self._expected[self.current_index]
        if exp.get("op") != "structures":
            err = FixedWorkOrderMismatch(
                f"Operation mismatch at index {self.current_index}: expected {exp.get('op')}, got structures"
            )
            self.first_error = err
            raise err
        if exp.get("feature") != name:
            err = FixedWorkOrderMismatch(
                f"Feature mismatch at index {self.current_index}: expected {exp.get('feature')}, got {name}"
            )
            self.first_error = err
            raise err
        if exp.get("bounds") != [int(b) for b in bounds]:
            err = FixedWorkOrderMismatch(
                f"Bounds mismatch at index {self.current_index}: expected {exp.get('bounds')}, got {list(bounds)}"
            )
            self.first_error = err
            raise err
        if exp.get("viable") != viable:
            err = FixedWorkOrderMismatch(
                f"Viable flag mismatch at index {self.current_index}: expected {exp.get('viable')}, got {viable}"
            )
            self.first_error = err
            raise err

        self.current_index += 1
        t0 = time.perf_counter()
        res = self._backend.structures(name, bounds, viable=viable)
        self.native_time_seconds += time.perf_counter() - t0
        return res

    def biome_points(
        self,
        xyz: list[list[int]],
        dimension: int = 0,
    ) -> Any:
        if self.on_call:
            self.on_call()

        if self.current_index >= len(self._expected):
            err = FixedWorkOrderMismatch(
                f"Unexpected extra biome request at index {self.current_index}"
            )
            self.first_error = err
            raise err

        exp = self._expected[self.current_index]
        if exp.get("op") != "biome_points":
            err = FixedWorkOrderMismatch(
                f"Operation mismatch at index {self.current_index}: expected {exp.get('op')}, got biome_points"
            )
            self.first_error = err
            raise err
        if exp.get("dimension") != dimension:
            err = FixedWorkOrderMismatch(
                f"Dimension mismatch at index {self.current_index}: expected {exp.get('dimension')}, got {dimension}"
            )
            self.first_error = err
            raise err
        if exp.get("point_count") != len(xyz):
            err = FixedWorkOrderMismatch(
                f"Point count mismatch at index {self.current_index}: expected {exp.get('point_count')}, got {len(xyz)}"
            )
            self.first_error = err
            raise err

        pts = [list(p) for p in xyz]
        if exp.get("lattice_points") != pts:
            err = FixedWorkOrderMismatch(
                f"Lattice coordinates mismatch at index {self.current_index}"
            )
            self.first_error = err
            raise err

        self.current_index += 1
        t0 = time.perf_counter()
        res = self._backend.biome_points(pts, dimension=dimension)
        self.native_time_seconds += time.perf_counter() - t0
        return res

    def close(self) -> None:
        self._backend.close()

    def __enter__(self) -> FixedWorkReplayBackend:
        return self

    def __exit__(self, *args: Any) -> None:
        self.close()


def execute_manifest(
    manifest: dict[str, Any],
    *,
    outer_wall_seconds: float | None = None,
    outer_rss_bytes: int | None = None,
    verify_identities: bool = True,
    run_durable_stages: bool = True,
    tmp_root: str | Path | None = None,
) -> dict[str, Any]:
    """Execute the exact work specified in manifest using real native computation.

    Enforces outer process wall and RSS limits. Aborts on limit violation or mismatch.
    Measures separate stage costs and peak RSS.
    """
    trial_start_wall = time.monotonic()
    trial_start_perf = time.perf_counter()
    deadline = (
        trial_start_wall + outer_wall_seconds
        if outer_wall_seconds is not None
        else None
    )

    peak_rss = get_process_rss()

    def check_limits() -> None:
        nonlocal peak_rss
        current_rss = get_process_rss()
        if current_rss > peak_rss:
            peak_rss = current_rss

        if outer_rss_bytes is not None and current_rss >= outer_rss_bytes:
            raise FixedWorkMemoryLimit(
                f"Fixed work outer RSS cap exceeded: current {current_rss} bytes >= limit {outer_rss_bytes} bytes"
            )

        if deadline is not None and time.monotonic() >= deadline:
            raise FixedWorkTimeout(
                f"Fixed work outer wall deadline exceeded: {outer_wall_seconds}s limit"
            )

    check_limits()

    if verify_identities:
        try:
            _fixed_work_manifest.validate_manifest(manifest, verify_environment=True)
        except ValueError as exc:
            raise FixedWorkIdentityMismatch(str(exc)) from exc

    seed = manifest["seed"]
    identities = manifest["identities"]
    expected_outputs = manifest["expected_outputs"]
    bounds = manifest["bounds"]
    nested_pred = manifest["nested_predicate_work"]
    allowances = nested_pred["allowances"]

    # 1. Real Native Extraction Replay
    t_extract_start = time.perf_counter()
    with Backend(seed) as real_backend:
        replay_backend = FixedWorkReplayBackend(
            real_backend,
            manifest["native_requests"],
            on_call=check_limits,
        )
        obs = extract_observation_v2(
            identities["native"],
            replay_backend,
            name_for_id=lambda bid: canonical(biome_name(bid)),
            bounds=bounds,
        )
    t_extract_end = time.perf_counter()
    t_extract_total = t_extract_end - t_extract_start
    t_native_c = replay_backend.native_time_seconds

    if replay_backend.first_error is not None:
        raise replay_backend.first_error

    if replay_backend.current_index != len(manifest["native_requests"]):
        raise FixedWorkOrderMismatch(
            f"Extraction completed early: executed {replay_backend.current_index} of {len(manifest['native_requests'])} native requests"
        )

    check_limits()

    # Verify extracted observation digest and dispositions
    obs_digest = digest(_fixed_work_manifest.deterministic_observation(obs))
    if obs_digest != expected_outputs["observation_sha256"]:
        raise FixedWorkOutputMismatch(
            f"Extracted observation SHA mismatch: expected {expected_outputs['observation_sha256']}, got {obs_digest}"
        )

    actual_disp = _fixed_work_manifest.capture_dispositions(obs)
    if actual_disp != manifest["extraction_disposition"]:
        raise FixedWorkOutputMismatch("Extraction disposition mismatch")

    # 2. Realm Evaluation Replay
    cal = load_calibration()
    source_bytes = (_ROOT / "src/seed_search/catalog/realm_evaluation.py").read_bytes()

    t_realm_start = time.perf_counter()
    captured_realm = _fixed_realm_work.capture(
        source_bytes,
        obs,
        cal,
        max_centers=allowances["max_centers"],
        max_events=allowances["max_events"],
        seconds=allowances["seconds"],
    )
    t_realm_end = time.perf_counter()
    t_realm_total = t_realm_end - t_realm_start

    check_limits()

    # Verify trace digest and realm outputs
    if captured_realm["trace_sha256"] != expected_outputs["realm_trace_sha256"]:
        raise FixedWorkOutputMismatch(
            f"Realm trace SHA mismatch: expected {expected_outputs['realm_trace_sha256']}, got {captured_realm['trace_sha256']}"
        )

    if digest(captured_realm["output"]) != expected_outputs["realm_output_sha256"]:
        raise FixedWorkOutputMismatch("Realm output mismatch")

    t_summary_work = 0.0
    t_summary_val = 0.0
    t_encoding = 0.0
    t_compression = 0.0
    t_fsync = 0.0

    if run_durable_stages:
        # 3. Summary Derivation
        t_sum_start = time.perf_counter()
        summaries = summarize_v2(obs)
        t_summary_work = time.perf_counter() - t_sum_start

        check_limits()

        # 4. Summary Validation (measuring Delivery C candidate bottleneck)
        t_val_start = time.perf_counter()
        for s in summaries:
            validate_summary_v2(s)
        t_summary_val = time.perf_counter() - t_val_start

        check_limits()

        # 5. Canonical JSON Encoding
        bundle = {
            "observation": obs,
            "summaries": summaries,
            "realm": captured_realm["output"],
        }
        t_enc_start = time.perf_counter()
        raw_payload = canonical_json(bundle)
        t_encoding = time.perf_counter() - t_enc_start

        check_limits()

        # 6. Compression
        t_comp_start = time.perf_counter()
        compressed = gzip.compress(raw_payload, compresslevel=9, mtime=0)
        t_compression = time.perf_counter() - t_comp_start

        check_limits()

        # 7. Durable CAS storage write & fsync
        t_fsync_start = time.perf_counter()
        base_dir = Path(tmp_root) if tmp_root else Path(tempfile.gettempdir())
        staging_dir = base_dir / f".fixed_work_stage_{os.getpid()}"
        staging_dir.mkdir(parents=True, exist_ok=True)
        dest_file = staging_dir / f"{hashlib.sha256(compressed).hexdigest()}.json.gz"
        try:
            with dest_file.open("wb") as f:
                f.write(compressed)
                f.flush()
                os.fsync(f.fileno())
            dir_fd = os.open(str(staging_dir), os.O_RDONLY)
            try:
                os.fsync(dir_fd)
            finally:
                os.close(dir_fd)
        finally:
            if dest_file.exists():
                try:
                    dest_file.unlink()
                except OSError:
                    pass
            try:
                staging_dir.rmdir()
            except OSError:
                pass
        t_fsync = time.perf_counter() - t_fsync_start

    check_limits()
    complete_total_wall = time.perf_counter() - trial_start_perf

    return {
        "status": "SUCCESS",
        "seed": seed,
        "manifest_sha256": manifest["manifest_sha256"],
        "observation_sha256": obs_digest,
        "realm_trace_sha256": captured_realm["trace_sha256"],
        "realm_output_sha256": expected_outputs["realm_output_sha256"],
        "native_requests_executed": replay_backend.current_index,
        "realm_events_executed": len(captured_realm["events"]),
        "stages": {
            "native_c_seconds": t_native_c,
            "native_extraction_total_seconds": t_extract_total,
            "realm_work_seconds": t_realm_total,
            "summary_work_seconds": t_summary_work,
            "summary_validation_seconds": t_summary_val,
            "canonical_encoding_seconds": t_encoding,
            "compression_seconds": t_compression,
            "fsync_seconds": t_fsync,
            "complete_durable_record_seconds": complete_total_wall,
            "peak_rss_bytes": peak_rss,
        },
    }


def execute_manifest_subprocess(
    manifest_path: str | Path,
    *,
    outer_wall_seconds: float = 30.0,
    outer_rss_bytes: int = 1024 * 1024 * 1024,
) -> dict[str, Any]:
    """Execute manifest in an isolated child process with hard outer wall/RSS monitoring."""
    target_path = Path(manifest_path).resolve()
    if not target_path.is_file():
        raise FileNotFoundError(f"Manifest not found: {manifest_path}")

    runner_script = Path(__file__).resolve()
    env = dict(os.environ)
    env["PYTHONPATH"] = str(_ROOT)

    proc = subprocess.Popen(
        [
            sys.executable,
            str(runner_script),
            "--child",
            str(target_path),
            "--outer-wall",
            str(outer_wall_seconds),
            "--outer-rss",
            str(outer_rss_bytes),
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        env=env,
        start_new_session=True,
    )

    started = time.monotonic()
    peak_rss = 0

    try:
        while proc.poll() is None:
            now = time.monotonic()
            if now - started >= outer_wall_seconds:
                _kill_process_group(proc.pid)
                raise FixedWorkTimeout(
                    f"Child process exceeded outer wall budget of {outer_wall_seconds}s"
                )

            current_rss = get_process_rss(proc.pid)
            if current_rss > peak_rss:
                peak_rss = current_rss

            if current_rss >= outer_rss_bytes:
                _kill_process_group(proc.pid)
                raise FixedWorkMemoryLimit(
                    f"Child process exceeded outer RSS cap: {current_rss} >= {outer_rss_bytes}"
                )

            time.sleep(0.02)

        stdout, stderr = proc.communicate(timeout=5)
        if proc.returncode != 0:
            err_text = stderr.decode("utf-8", errors="replace")[:1000]
            if "FixedWorkMemoryLimit" in err_text or "MemoryError" in err_text:
                raise FixedWorkMemoryLimit(f"Child process RSS abort: {err_text}")
            if "FixedWorkTimeout" in err_text or "TimeoutError" in err_text:
                raise FixedWorkTimeout(f"Child process wall abort: {err_text}")
            if "FixedWorkOrderMismatch" in err_text:
                raise FixedWorkOrderMismatch(f"Child process order mismatch: {err_text}")
            if "FixedWorkOutputMismatch" in err_text:
                raise FixedWorkOutputMismatch(f"Child process output mismatch: {err_text}")
            raise FixedWorkAbort(f"Child process failed with code {proc.returncode}: {err_text}")

        receipt = json.loads(stdout.decode("utf-8"))
        receipt["stages"]["peak_rss_bytes"] = max(receipt["stages"]["peak_rss_bytes"], peak_rss)
        return receipt

    finally:
        _kill_process_group(proc.pid)


def _kill_process_group(pid: int) -> None:
    try:
        pgid = os.getpgid(pid)
        os.killpg(pgid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError, OSError):
        pass


def run_paired_trials(
    seed: int | str,
    pairs_count: int = 3,
    *,
    bounds: dict[str, list[int]] | None = None,
    max_centers: int = 81,
    outer_wall_seconds: float = 30.0,
    outer_rss_bytes: int = 1024 * 1024 * 1024,
    materiality_threshold_percent: float = 10.0,
) -> dict[str, Any]:
    """Execute paired complete durable-record trials and verify exact trace match."""
    manifest = _fixed_work_manifest.create_manifest(
        seed,
        bounds=bounds,
        max_centers=max_centers,
        seconds=outer_wall_seconds,
    )

    trials_data: list[dict[str, Any]] = []

    for pair_idx in range(pairs_count):
        run_a = execute_manifest(
            manifest,
            outer_wall_seconds=outer_wall_seconds,
            outer_rss_bytes=outer_rss_bytes,
        )
        run_b = execute_manifest(
            manifest,
            outer_wall_seconds=outer_wall_seconds,
            outer_rss_bytes=outer_rss_bytes,
        )

        # Bit-for-bit exactness check across paired complete runs
        for key in ("observation_sha256", "realm_trace_sha256", "realm_output_sha256"):
            if run_a[key] != run_b[key]:
                raise FixedWorkOutputMismatch(
                    f"Paired trial {pair_idx} mismatch on {key}: {run_a[key]} != {run_b[key]}"
                )

        trials_data.append({"pair_index": pair_idx, "run_a": run_a, "run_b": run_b})

    all_runs = []
    for pair in trials_data:
        all_runs.append(pair["run_a"])
        all_runs.append(pair["run_b"])

    stage_keys = (
        "native_c_seconds",
        "native_extraction_total_seconds",
        "realm_work_seconds",
        "summary_work_seconds",
        "summary_validation_seconds",
        "canonical_encoding_seconds",
        "compression_seconds",
        "fsync_seconds",
        "complete_durable_record_seconds",
    )

    summary_stages: dict[str, dict[str, float]] = {}
    total_avg_seconds = sum(r["stages"]["complete_durable_record_seconds"] for r in all_runs) / len(all_runs)

    for k in stage_keys:
        vals = [r["stages"][k] for r in all_runs]
        avg = sum(vals) / len(vals)
        summary_stages[k] = {
            "mean_seconds": avg,
            "min_seconds": min(vals),
            "max_seconds": max(vals),
            "percent_of_total": (avg / total_avg_seconds * 100.0) if total_avg_seconds > 0 else 0.0,
        }

    peak_rss_vals = [r["stages"]["peak_rss_bytes"] for r in all_runs]
    summary_stages["peak_rss_bytes"] = {
        "mean_bytes": sum(peak_rss_vals) / len(peak_rss_vals),
        "max_bytes": max(peak_rss_vals),
        "max_mb": max(peak_rss_vals) / (1024 * 1024),
    }

    delivery_c_eval = evaluate_delivery_c(
        summary_stages,
        materiality_threshold_percent=materiality_threshold_percent,
    )

    return {
        "revision": "paired-trials-v1",
        "seed": manifest["seed"],
        "pairs_count": pairs_count,
        "total_runs": len(all_runs),
        "manifest_sha256": manifest["manifest_sha256"],
        "stages_summary": summary_stages,
        "delivery_c_evaluation": delivery_c_eval,
        "trials": trials_data,
    }


def evaluate_delivery_c(
    stage_summary: dict[str, Any],
    *,
    materiality_threshold_percent: float = 10.0,
) -> dict[str, Any]:
    """Evaluate whether duplicate summary validation is a material bottleneck."""
    val_pct = stage_summary.get("summary_validation_seconds", {}).get("percent_of_total", 0.0)
    val_mean = stage_summary.get("summary_validation_seconds", {}).get("mean_seconds", 0.0)
    total_mean = stage_summary.get("complete_durable_record_seconds", {}).get("mean_seconds", 0.0)
    native_mean = stage_summary.get("native_extraction_total_seconds", {}).get("mean_seconds", 0.0)
    realm_mean = stage_summary.get("realm_work_seconds", {}).get("mean_seconds", 0.0)

    is_material = val_pct >= materiality_threshold_percent

    recommendation = (
        "PROCEED: Validation overhead is material. Proceed with versioned summary module."
        if is_material
        else "MEASURED NO-GO: Summary validation overhead is immaterial (<10% of durable record time). Retain benchmark without code churn."
    )

    return {
        "summary_validation_percent_of_total": val_pct,
        "summary_validation_mean_seconds": val_mean,
        "complete_durable_record_mean_seconds": total_mean,
        "native_extraction_mean_seconds": native_mean,
        "realm_evaluation_mean_seconds": realm_mean,
        "materiality_threshold_percent": materiality_threshold_percent,
        "is_material_bottleneck": is_material,
        "recommendation": recommendation,
    }


def _child_cli() -> None:
    parser = argparse.ArgumentParser(description="Child fixed work runner")
    parser.add_argument("--child", required=True, help="Path to manifest JSON")
    parser.add_argument("--outer-wall", type=float, default=30.0)
    parser.add_argument("--outer-rss", type=int, default=1024 * 1024 * 1024)
    args = parser.parse_args()

    manifest = _fixed_work_manifest.load_manifest(args.child, verify_environment=True)
    receipt = execute_manifest(
        manifest,
        outer_wall_seconds=args.outer_wall,
        outer_rss_bytes=args.outer_rss,
    )
    sys.stdout.write(json.dumps(receipt))
    sys.stdout.flush()
    sys.exit(0)


if __name__ == "__main__":
    _child_cli()
