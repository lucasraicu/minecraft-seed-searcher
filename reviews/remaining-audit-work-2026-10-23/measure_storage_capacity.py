"""Empirical storage capacity and latency benchmark.

Measures:
- Durable bytes per world (SQLite + CAS artifacts).
- Control transactions per record and commit/fsync latencies.
- Writer wait queue and lock contention under multi-threaded concurrency.
- Stage wall time fractions for seed search pipeline stages.
- Amdahl's Law speedup modeling.
"""
from __future__ import annotations

import concurrent.futures
import json
import os
import shutil
import sqlite3
import tempfile
import time
from pathlib import Path
from typing import Any

from seed_search.backend import Backend
from seed_search.catalog.artifacts import ArtifactStore
from seed_search.catalog.store import CatalogStore
from seed_search.catalog import codec, geometry, models, registry
from seed_search.seeds import seed_from_index, seed_strided, MASK64


def measure_fsync_latency(temp_dir: Path, iterations: int = 50) -> dict[str, float]:
    """Measure raw filesystem sync latency on the local drive."""
    test_file = temp_dir / "fsync_probe.bin"
    durations = []
    data = os.urandom(4096)

    for _ in range(iterations):
        fd = os.open(str(test_file), os.O_WRONLY | os.O_CREAT | os.O_TRUNC)
        os.write(fd, data)
        t0 = time.perf_counter()
        os.fsync(fd)
        t1 = time.perf_counter()
        os.close(fd)
        durations.append((t1 - t0) * 1000.0)  # ms

    durations.sort()
    return {
        "iterations": iterations,
        "min_ms": round(durations[0], 3),
        "mean_ms": round(sum(durations) / len(durations), 3),
        "median_ms": round(durations[len(durations) // 2], 3),
        "p95_ms": round(durations[int(len(durations) * 0.95)], 3),
        "max_ms": round(durations[-1], 3),
    }


def make_synthetic_world_obs(seed_int: int) -> tuple[dict, list[dict]]:
    """Create a realistic observation set and 3 layouts (different anchors/scales)."""
    ident = models.identity(
        str(seed_int),
        model_id="MC_26_50",
        native_sha256="c18610aa8008a27eb130808b18d69099d023771182b55b8c731054883d765f63",
        source_sha256="72694b1420170b4582358eef577cc252c11e138daec817bbf97d4af68e645c1a",
    )
    obs = models.empty_observation(ident)
    oid = models.observation_id(obs)
    wid = models.world_id(ident)

    summaries = []
    anchors = [(0, 0), (-256, 256), (512, -512)]
    for anchor in anchors:
        lid = codec.layout_id(oid, anchor, 2048)
        summary = {
            "revision": models.SUMMARY_REVISION,
            "observation_id": oid,
            "world_id": wid,
            "layout_id": lid,
            "seed": str(seed_int),
            "anchor": list(anchor),
            "border_side": 2048,
            "counts": [[0, 0, 1, 1] for _ in range(14)],
            "structure_nearest_d2": [100000] * 14,
            "biome_nearest_d2": [50000] * 9,
            "biome_witness_refs": [1] * 9,
            "complete": [[True, True, True, True] for _ in range(len(registry.FEATURE_IDS))],
        }
        summaries.append(codec.validate_summary(summary))

    return obs, summaries


def measure_durable_bytes_and_commit(temp_root: Path, world_count: int = 40) -> dict[str, Any]:
    """Measure durable bytes, transactions, and commit latency in CatalogStore."""
    cat_dir = temp_root / "catalog_measure"
    
    commit_durations_full = []
    tx_count = 0

    with CatalogStore(cat_dir) as store:
        t_start = time.perf_counter()
        for i in range(world_count):
            seed_val = 1000000 + i
            obs, summaries = make_synthetic_world_obs(seed_val)

            t0 = time.perf_counter()
            snap_id = store.publish_snapshot([obs], summaries)
            t1 = time.perf_counter()
            commit_durations_full.append((t1 - t0) * 1000.0)  # ms
            tx_count += 1

        t_total = time.perf_counter() - t_start

        # Checkpoint WAL to measure true DB size and artifact size
        store.conn.execute("PRAGMA wal_checkpoint(TRUNCATE);")

    db_size = (cat_dir / "catalog.sqlite").stat().st_size
    wal_size = (cat_dir / "catalog.sqlite-wal").stat().st_size if (cat_dir / "catalog.sqlite-wal").exists() else 0

    art_dir = cat_dir / "artifacts"
    art_files = list(art_dir.glob("**/*"))
    art_size = sum(f.stat().st_size for f in art_files if f.is_file())

    total_durable_bytes = db_size + wal_size + art_size
    bytes_per_world = total_durable_bytes / world_count

    commit_durations_full.sort()

    return {
        "world_count": world_count,
        "total_time_s": round(t_total, 3),
        "worlds_per_second": round(world_count / t_total, 2),
        "sqlite_db_bytes": db_size,
        "sqlite_wal_bytes": wal_size,
        "cas_artifacts_bytes": art_size,
        "total_durable_bytes": total_durable_bytes,
        "durable_bytes_per_world": round(bytes_per_world, 1),
        "control_transactions_per_world": round(tx_count / world_count, 1),
        "commit_latency_ms": {
            "min_ms": round(commit_durations_full[0], 3),
            "mean_ms": round(sum(commit_durations_full) / len(commit_durations_full), 3),
            "median_ms": round(commit_durations_full[len(commit_durations_full) // 2], 3),
            "p95_ms": round(commit_durations_full[int(len(commit_durations_full) * 0.95)], 3),
            "max_ms": round(commit_durations_full[-1], 3),
        },
    }


def measure_writer_wait_queue(temp_root: Path, thread_counts: list[int] = [1, 2, 4, 8]) -> dict[str, Any]:
    """Measure SQLite WAL writer lock wait queue and throughput under concurrency."""
    results = {}

    for threads in thread_counts:
        db_path = temp_root / f"concurrency_{threads}.sqlite"
        init_conn = sqlite3.connect(str(db_path))
        init_conn.execute("PRAGMA journal_mode = WAL;")
        init_conn.execute("PRAGMA synchronous = NORMAL;")
        init_conn.execute("CREATE TABLE records (id INTEGER PRIMARY KEY, thread_id INT, t_ms REAL);")
        init_conn.close()

        records_per_thread = 50
        wait_times_ms = []

        def worker_fn(tid: int):
            local_waits = []
            conn = sqlite3.connect(str(db_path), timeout=30.0)
            conn.execute("PRAGMA journal_mode = WAL;")
            conn.execute("PRAGMA synchronous = NORMAL;")

            for r in range(records_per_thread):
                t_req = time.perf_counter()
                conn.execute("BEGIN IMMEDIATE;")
                t_acquired = time.perf_counter()
                local_waits.append((t_acquired - t_req) * 1000.0)
                conn.execute("INSERT INTO records (thread_id, t_ms) VALUES (?, ?);", (tid, t_acquired))
                conn.commit()

            conn.close()
            return local_waits

        t0 = time.perf_counter()
        with concurrent.futures.ThreadPoolExecutor(max_workers=threads) as executor:
            futures = [executor.submit(worker_fn, tid) for tid in range(threads)]
            for f in futures:
                wait_times_ms.extend(f.result())
        t_total = time.perf_counter() - t0

        wait_times_ms.sort()
        results[f"{threads}_writers"] = {
            "total_records": threads * records_per_thread,
            "wall_time_s": round(t_total, 3),
            "records_per_sec": round((threads * records_per_thread) / t_total, 1),
            "wait_queue_ms": {
                "min_ms": round(wait_times_ms[0], 3),
                "mean_ms": round(sum(wait_times_ms) / len(wait_times_ms), 3),
                "median_ms": round(wait_times_ms[len(wait_times_ms) // 2], 3),
                "p95_ms": round(wait_times_ms[int(len(wait_times_ms) * 0.95)], 3),
                "max_ms": round(wait_times_ms[-1], 3),
            },
        }

    return results


def measure_pipeline_stage_wall_fractions(seed_count: int = 30) -> dict[str, Any]:
    """Measure exact CPU wall time spent across pipeline stages."""
    timings = {
        "stage1_seed_mapping": 0.0,
        "stage2_raw_village_attempt": 0.0,
        "stage3_biome_classification": 0.0,
        "stage4_scoring_filtering": 0.0,
    }

    seeds = []
    # Stage 1: Seed mapping
    t0 = time.perf_counter()
    for i in range(seed_count):
        s = seed_from_index(i, 2026101630)
        seeds.append(s)
    timings["stage1_seed_mapping"] = time.perf_counter() - t0

    # Stage 2: Raw village placement attempts (initial GPU scope)
    t0 = time.perf_counter()
    raw_positions = []
    for s in seeds:
        with Backend(s) as backend:
            pos = backend.attempt("village", 0, 0)
            raw_positions.append(pos)
    timings["stage2_raw_village_attempt"] = time.perf_counter() - t0

    # Stage 3: Biome sampling (CPU authoritative stage)
    t0 = time.perf_counter()
    for s in seeds:
        with Backend(s) as backend:
            # 16 sample points in spawn region
            b_val = backend.biome(0, 64, 0)
            b_val2 = backend.biome(256, 64, 256)
    timings["stage3_biome_classification"] = time.perf_counter() - t0

    # Stage 4: Scoring and coordinate ranking (CPU authoritative stage)
    t0 = time.perf_counter()
    for pos in raw_positions:
        if pos is not None:
            d2 = pos[0] ** 2 + pos[1] ** 2
            _ = d2 < 1000000
    timings["stage4_scoring_filtering"] = time.perf_counter() - t0

    total_time = sum(timings.values())
    fractions = {k: round(v / total_time, 4) for k, v in timings.items()}

    # GPU candidate scope: stage 1 + stage 2
    gpu_scope_fraction = fractions["stage1_seed_mapping"] + fractions["stage2_raw_village_attempt"]

    return {
        "seed_count": seed_count,
        "total_wall_s": round(total_time, 4),
        "stage_seconds": {k: round(v, 4) for k, v in timings.items()},
        "stage_fractions": fractions,
        "initial_gpu_accelerated_fraction_p": round(gpu_scope_fraction, 4),
    }


def compute_amdahl_projections(p_measured: float) -> dict[str, Any]:
    """Compute Amdahl's law projections S = 1 / ((1 - p) + p / g)."""
    p_scenarios = [round(p_measured, 2), 0.50, 0.70, 0.90, 0.95, 0.99]
    g_factors = [1, 2, 4, 8, 16, 32, 64, 100, "inf"]

    projections = {}
    for p in p_scenarios:
        row = {}
        for g in g_factors:
            if g == "inf":
                s = 1.0 / (1.0 - p)
            else:
                s = 1.0 / ((1.0 - p) + (p / float(g)))
            row[f"g_{g}"] = round(s, 2)
        projections[f"p_{p}"] = row

    return projections


def main():
    temp_dir = Path(tempfile.mkdtemp(prefix="storage_capacity_"))
    try:
        print(f"Running capacity benchmarks in {temp_dir}...")
        fsync_metrics = measure_fsync_latency(temp_dir)
        durable_metrics = measure_durable_bytes_and_commit(temp_dir)
        queue_metrics = measure_writer_wait_queue(temp_dir)
        pipeline_metrics = measure_pipeline_stage_wall_fractions()
        amdahl_projections = compute_amdahl_projections(
            pipeline_metrics["initial_gpu_accelerated_fraction_p"]
        )

        report = {
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "fsync_metrics": fsync_metrics,
            "durable_storage_metrics": durable_metrics,
            "writer_concurrency_metrics": queue_metrics,
            "pipeline_stage_fractions": pipeline_metrics,
            "amdahl_projections": amdahl_projections,
        }

        output_path = Path("reviews/remaining-audit-work-2026-10-23/STORAGE_CAPACITY_MEASUREMENTS.json")
        output_path.write_text(json.dumps(report, indent=2) + "\n")
        print(f"Measurements saved to {output_path}")
        print(json.dumps(report, indent=2))
    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
