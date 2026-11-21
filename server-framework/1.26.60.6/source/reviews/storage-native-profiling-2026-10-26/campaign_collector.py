"""Aggregate collector and analysis engine for storage native profiling campaign."""
import csv
import io
import json
import math
from pathlib import Path
import sys
from typing import Any, Dict, List, Optional, Tuple

CAMPAIGN_DIR = Path(__file__).resolve().parent
if str(CAMPAIGN_DIR) not in sys.path:
    sys.path.insert(0, str(CAMPAIGN_DIR))

try:
    from .campaign_config import (
        CAMPAIGN_ID,
        EXPECTED_ENVELOPE_FACTS,
        PERMITTED_CANDIDATES,
        POPULATIONS,
        REPEATS,
        REQUIRED_CHECKS,
        TARGET_MAX_MS,
        TARGET_NOTIFY_P95_MS,
        TARGET_P95_MS,
        WORKFLOW_NAMES,
    )
except ImportError:
    from campaign_config import (
        CAMPAIGN_ID,
        EXPECTED_ENVELOPE_FACTS,
        PERMITTED_CANDIDATES,
        POPULATIONS,
        REPEATS,
        REQUIRED_CHECKS,
        TARGET_MAX_MS,
        TARGET_NOTIFY_P95_MS,
        TARGET_P95_MS,
        WORKFLOW_NAMES,
    )

def calc_percentiles(samples: List[float]) -> Dict[str, float]:
    if not samples:
        return {"count": 0, "min": 0.0, "max": 0.0, "p50": 0.0, "p95": 0.0, "avg": 0.0}
    s = sorted(samples)
    n = len(s)

    def interp(p: float) -> float:
        if n == 1:
            return round(float(s[0]), 3)
        idx = (n - 1) * p
        lo = int(idx)
        hi = min(lo + 1, n - 1)
        w = idx - lo
        return round(float(s[lo]) + w * float(s[hi] - s[lo]), 3)

    return {
        "count": n,
        "min": round(float(s[0]), 3),
        "max": round(float(s[-1]), 3),
        "p50": interp(0.5),
        "p95": interp(0.95),
        "avg": round(sum(s) / n, 3),
    }


class CampaignCollector:
    """Collects, validates, ranks, and outputs campaign profiling evidence."""

    def __init__(self, campaign_dir: Path):
        self.campaign_dir = Path(campaign_dir)
        self.runs: Dict[str, Dict[str, Any]] = {}
        self.raw_samples: List[Dict[str, Any]] = []
        self.errors: List[str] = []

    def ingest_run_result(self, run_id: str, run_data: Dict[str, Any]) -> None:
        """Validates and ingests a single run result artifact."""
        if not isinstance(run_data, dict):
            self.errors.append(f"malformed_run_data_{run_id}: expected dict")
            return

        status = run_data.get("status")
        receipt = run_data.get("receipt", {})
        candidate_mask = run_data.get("candidate_mask") or receipt.get("config", {}).get("optimization_mask")
        pop = run_data.get("selectedPopulation") or (receipt.get("config", {}).get("populations", [None])[0])
        run_kind = run_data.get("run_kind") or receipt.get("config", {}).get("run_kind", "MAIN")
        profile_mode = run_data.get("profile_mode") or receipt.get("config", {}).get("profiling_mode", "MINIMAL")
        repeat_idx = run_data.get("repeat_index", 0)

        # Basic schema validation
        if not candidate_mask or candidate_mask not in PERMITTED_CANDIDATES:
            self.errors.append(f"invalid_or_unapproved_candidate_{run_id}: {candidate_mask}")
            return

        # Distinguish safety checks vs latency checks
        safety_passed = True
        safety_errors = []
        latency_errors = []

        if status != "PASS":
            # Determine if status was caused by host error / crash / safety or latency
            host_errors = run_data.get("errors", [])
            for err in host_errors:
                if any(k in err for k in ("fatal", "mismatch", "crash", "missing", "corrupt", "rejection")):
                    safety_passed = False
                    safety_errors.append(err)
                else:
                    latency_errors.append(err)

        # Validate receipt checks if receipt present
        if not receipt:
            safety_passed = False
            safety_errors.append(f"missing_receipt_{run_id}")
        else:
            checks = receipt.get("checks", {})
            for c in REQUIRED_CHECKS:
                if checks.get(c) is not True:
                    safety_passed = False
                    safety_errors.append(f"safety_check_failed_{c}_{run_id}")

            ef = receipt.get("envelope_facts", {})
            for k, exp_val in EXPECTED_ENVELOPE_FACTS.items():
                if ef.get(k) != exp_val:
                    safety_passed = False
                    safety_errors.append(f"envelope_fact_mismatch_{k}_{run_id}")

        # Validate samples
        stats_data = receipt.get("sample_stats", {}).get(str(pop), {}) if receipt else {}
        tx_samples = stats_data.get("full_transaction_ms", [])
        notify_samples = stats_data.get("notification_ms", [])
        tick_deltas = stats_data.get("tick_deltas", [])

        expected_count = 5 if run_kind == "SMOKE" else 55
        if len(tx_samples) != expected_count:
            safety_passed = False
            safety_errors.append(f"sample_count_mismatch_{run_id}: expected {expected_count}, got {len(tx_samples)}")

        invalid_tx = [x for x in tx_samples if not (isinstance(x, (int, float)) and math.isfinite(x) and x >= 0)]
        if invalid_tx:
            safety_passed = False
            safety_errors.append(f"non_finite_tx_samples_{run_id}")

        tx_stats = calc_percentiles(tx_samples) if tx_samples else {"p50": 0, "p95": 0, "max": 0, "avg": 0}
        notify_stats = calc_percentiles(notify_samples) if notify_samples else {"p50": 0, "p95": 0, "max": 0, "avg": 0}

        targets_met = (
            tx_stats["p95"] <= TARGET_P95_MS
            and tx_stats["max"] <= TARGET_MAX_MS
            and notify_stats["p95"] <= TARGET_NOTIFY_P95_MS
        )

        if not targets_met and run_kind == "MAIN":
            latency_errors.append(f"sla_target_exceeded_{run_id}: p95={tx_stats['p95']}, max={tx_stats['max']}")

        # Store run analysis
        self.runs[run_id] = {
            "run_id": run_id,
            "candidate_mask": candidate_mask,
            "population": pop,
            "repeat_index": repeat_idx,
            "run_kind": run_kind,
            "profile_mode": profile_mode,
            "safety_passed": safety_passed,
            "targets_met": targets_met,
            "safety_errors": safety_errors,
            "latency_errors": latency_errors,
            "tx_stats": tx_stats,
            "notify_stats": notify_stats,
            "receipt": receipt,
            "profiler_output": run_data.get("profiler_output"),
            "profiler_status": run_data.get("profiler_status", "UNSPECIFIED"),
        }

        # Ingest raw samples
        workflows = receipt.get("config", {}).get("workflows", WORKFLOW_NAMES)
        samples_per_wf = 5 if run_kind != "SMOKE" else 1
        for idx, duration in enumerate(tx_samples):
            wf_idx = (idx // samples_per_wf) % len(workflows)
            wf_sample_idx = idx % samples_per_wf
            self.raw_samples.append({
                "run_id": run_id,
                "candidate_mask": candidate_mask,
                "population": pop,
                "repeat_idx": repeat_idx,
                "run_kind": run_kind,
                "profile_mode": profile_mode,
                "workflow": workflows[wf_idx] if wf_idx < len(workflows) else "unknown",
                "sample_idx": wf_sample_idx,
                "duration_ms": duration,
                "notification_ms": notify_samples[idx] if idx < len(notify_samples) else 0.0,
                "tick_delta": tick_deltas[idx] if idx < len(tick_deltas) else 0,
            })

    def analyze_campaign(self) -> Dict[str, Any]:
        """Performs full campaign synthesis, failure taxonomy classification, and ranking."""
        main_runs = [r for r in self.runs.values() if r["run_kind"] == "MAIN"]
        diag_runs = [r for r in self.runs.values() if r["run_kind"] == "DIAGNOSTIC"]
        smoke_runs = [r for r in self.runs.values() if r["run_kind"] == "SMOKE"]

        # Check completeness: 27 main runs expected (3 cand x 3 pop x 3 rep)
        expected_main_keys = set()
        for cand in PERMITTED_CANDIDATES:
            for pop in POPULATIONS:
                for rep in REPEATS:
                    expected_main_keys.add((cand, pop, rep))

        ingested_main_keys = set(
            (r["candidate_mask"], r["population"], r["repeat_index"]) for r in main_runs
        )
        missing_keys = expected_main_keys - ingested_main_keys
        is_complete = (len(missing_keys) == 0 and len(main_runs) == 27)

        # Candidate level aggregation
        candidate_summary: Dict[str, Dict[str, Any]] = {}
        for cand in PERMITTED_CANDIDATES:
            cand_runs = [r for r in main_runs if r["candidate_mask"] == cand]
            cand_safety = all(r["safety_passed"] for r in cand_runs) if cand_runs else False

            all_p95 = [r["tx_stats"]["p95"] for r in cand_runs]
            all_max = [r["tx_stats"]["max"] for r in cand_runs]
            all_notify_p95 = [r["notify_stats"]["p95"] for r in cand_runs]
            all_p50 = [r["tx_stats"]["p50"] for r in cand_runs]

            s_score = max(all_p95) if all_p95 else 999.0
            m_score = max(all_max) if all_max else 999.0
            n_score = max(all_notify_p95) if all_notify_p95 else 999.0
            avg_p50 = round(sum(all_p50) / len(all_p50), 3) if all_p50 else 999.0

            targets_met = (
                cand_safety
                and len(cand_runs) == 9  # 3 pops x 3 repeats
                and s_score <= TARGET_P95_MS
                and m_score <= TARGET_MAX_MS
                and n_score <= TARGET_NOTIFY_P95_MS
            )

            status = "PASS" if targets_met else ("UNSAFE" if not cand_safety else "GATE_FAILED")

            candidate_summary[cand] = {
                "candidate_mask": cand,
                "run_count": len(cand_runs),
                "safety_passed": cand_safety,
                "targets_met": targets_met,
                "status": status,
                "S_worst_p95_ms": s_score,
                "M_worst_max_ms": m_score,
                "N_worst_notify_p95_ms": n_score,
                "avg_p50_ms": avg_p50,
            }

        # Diagnostic Phase Breakdown & Signed Residuals
        # Non-overlapping leaf phases only; never sum overlapping medians!
        diag_summary = {}
        for dr in diag_runs:
            cand = dr["candidate_mask"]
            rec = dr.get("receipt", {})
            phases = rec.get("phase_breakdowns", {}).get("64", {})
            total_tx = dr["tx_stats"].get("p50", 0.0)

            # Extract leaf phase values (or 0 if not present)
            draft = phases.get("draft_p50", 0.0)
            validation = phases.get("validation_p50", 0.0)
            tree_traversal = phases.get("tree_traversal_p50", phases.get("intent_tree_p50", 0.0))
            serialization = phases.get("serialization_p50", 0.0)
            hashing = phases.get("hashing_p50", 0.0)
            segmentation = phases.get("segmentation_p50", 0.0)
            publication = phases.get("publication_p50", phases.get("final_tree_p50", 0.0))
            cache_promotion = phases.get("cache_promotion_p50", 0.0)
            gc_journal = phases.get("gc_journal_p50", 0.0)
            notification = phases.get("notification_p50", 0.0)

            sum_leaf = (
                draft + validation + tree_traversal + serialization
                + hashing + segmentation + publication + cache_promotion
                + gc_journal + notification
            )
            # Retain signed residual (total - sum of leaf phases); do NOT clamp away negative residual
            signed_residual = round(total_tx - sum_leaf, 3)

            diag_summary[cand] = {
                "total_tx_p50_ms": total_tx,
                "leaf_phases": {
                    "draft_ms": draft,
                    "validation_ms": validation,
                    "tree_traversal_ms": tree_traversal,
                    "serialization_ms": serialization,
                    "hashing_ms": hashing,
                    "segmentation_ms": segmentation,
                    "publication_ms": publication,
                    "cache_promotion_ms": cache_promotion,
                    "gc_journal_ms": gc_journal,
                    "notification_ms": notification,
                },
                "sum_leaf_ms": round(sum_leaf, 3),
                "signed_residual_ms": signed_residual,
            }

        # Profiler smoke status
        profiler_status = "UNAVAILABLE"
        if smoke_runs:
            sr = smoke_runs[0]
            profiler_status = sr.get("profiler_status", "UNAVAILABLE")

        # Winner Determination Logic
        # Rule: Collector NEVER crowns incomplete or unsafe winner, nor from accounting-only checks!
        winner = None
        verdict = "INCOMPLETE"

        if not is_complete:
            verdict = "INCOMPLETE"
        else:
            eligible_candidates = [
                c for c in candidate_summary.values()
                if c["safety_passed"] and c["targets_met"]
            ]
            if not eligible_candidates:
                verdict = "GATE_FAILED"
            else:
                # Sort by S (worst p95) ascending, then M (worst max) ascending
                eligible_candidates.sort(key=lambda x: (x["S_worst_p95_ms"], x["M_worst_max_ms"]))
                winner = eligible_candidates[0]["candidate_mask"]
                verdict = f"WINNER_{winner}"

        return {
            "campaign_id": CAMPAIGN_ID,
            "verdict": verdict,
            "winner": winner,
            "is_complete": is_complete,
            "missing_runs_count": len(missing_keys),
            "main_runs_count": len(main_runs),
            "diag_runs_count": len(diag_runs),
            "smoke_runs_count": len(smoke_runs),
            "profiler_status": profiler_status,
            "candidates": candidate_summary,
            "diagnostics": diag_summary,
        }

    def generate_csv_samples(self) -> str:
        output = io.StringIO()
        fieldnames = [
            "run_id", "candidate_mask", "population", "repeat_idx", "run_kind",
            "profile_mode", "workflow", "sample_idx", "duration_ms",
            "notification_ms", "tick_delta"
        ]
        writer = csv.DictWriter(output, fieldnames=fieldnames)
        writer.writeheader()
        for s in self.raw_samples:
            writer.writerow(s)
        return output.getvalue()

    def generate_csv_comparison(self) -> str:
        output = io.StringIO()
        fieldnames = [
            "mask", "factorA", "factorB", "factorC", "factorD", "factorE",
            "population", "repeat", "p50_ms", "p95_ms", "max_ms", "avg_ms",
            "notify_p95_ms", "targets_met", "safety_passed", "status"
        ]
        writer = csv.DictWriter(output, fieldnames=fieldnames)
        writer.writeheader()
        main_runs = [r for r in self.runs.values() if r["run_kind"] == "MAIN"]
        for r in sorted(main_runs, key=lambda x: (x["candidate_mask"], x["population"], x["repeat_index"])):
            mask = r["candidate_mask"]
            writer.writerow({
                "mask": mask,
                "factorA": int(mask[0]),
                "factorB": int(mask[1]),
                "factorC": int(mask[2]),
                "factorD": int(mask[3]),
                "factorE": int(mask[4]),
                "population": r["population"],
                "repeat": r["repeat_index"],
                "p50_ms": r["tx_stats"]["p50"],
                "p95_ms": r["tx_stats"]["p95"],
                "max_ms": r["tx_stats"]["max"],
                "avg_ms": r["tx_stats"]["avg"],
                "notify_p95_ms": r["notify_stats"]["p95"],
                "targets_met": r["targets_met"],
                "safety_passed": r["safety_passed"],
                "status": "PASS" if r["targets_met"] and r["safety_passed"] else ("UNSAFE" if not r["safety_passed"] else "FAIL"),
            })
        return output.getvalue()

    def write_artifacts(self, dest_dir: Path) -> Dict[str, Path]:
        dest = Path(dest_dir)
        dest.mkdir(parents=True, exist_ok=True)
        analysis = self.analyze_campaign()

        manifest_path = dest / "MANIFEST.json"
        samples_path = dest / "SAMPLES.csv"
        comparison_path = dest / "COMPARISON.csv"

        manifest_path.write_text(json.dumps(analysis, indent=2) + "\n", encoding="utf-8")
        samples_path.write_text(self.generate_csv_samples(), encoding="utf-8")
        comparison_path.write_text(self.generate_csv_comparison(), encoding="utf-8")

        return {
            "MANIFEST.json": manifest_path,
            "SAMPLES.csv": samples_path,
            "COMPARISON.csv": comparison_path,
        }
