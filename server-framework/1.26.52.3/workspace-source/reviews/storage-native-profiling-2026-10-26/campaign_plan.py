"""Deterministic balanced campaign plan and schedule generator."""
from pathlib import Path
import sys
from typing import Dict, List, Any

CAMPAIGN_DIR = Path(__file__).resolve().parent
if str(CAMPAIGN_DIR) not in sys.path:
    sys.path.insert(0, str(CAMPAIGN_DIR))

try:
    from .campaign_config import (
        CAMPAIGN_ID,
        FORBIDDEN_FACTORS,
        PERMITTED_CANDIDATES,
        POPULATIONS,
        REPEATS,
        TOTAL_PLANNED_RUNS,
        WORKFLOW_NAMES,
    )
except ImportError:
    from campaign_config import (
        CAMPAIGN_ID,
        FORBIDDEN_FACTORS,
        PERMITTED_CANDIDATES,
        POPULATIONS,
        REPEATS,
        TOTAL_PLANNED_RUNS,
        WORKFLOW_NAMES,
    )

def validate_candidate_mask(mask: str) -> None:
    """Fail closed on invalid candidate masks or any presence of forbidden B, D, E factors."""
    if not isinstance(mask, str) or len(mask) != 5 or not all(c in "01" for c in mask):
        raise ValueError(f"Malformed candidate mask: {mask!r}")
    if mask not in PERMITTED_CANDIDATES:
        raise ValueError(f"Candidate mask {mask} is not approved in this campaign. Permitted: {PERMITTED_CANDIDATES}")
    # Explicit factor check: index 1 is B, index 3 is D, index 4 is E
    if mask[1] == "1":
        raise ValueError(f"Factor B (Immutable Sharing) is defective and strictly forbidden: {mask}")
    if mask[3] == "1":
        raise ValueError(f"Factor D (String Reuse) is unpromising and strictly forbidden: {mask}")
    if mask[4] == "1":
        raise ValueError(f"Factor E (Aggregate Revision) is defective and strictly forbidden: {mask}")


def generate_balanced_schedule() -> List[Dict[str, Any]]:
    """Generates the deterministic, balanced 31-attempt schedule.
    Order:
      1. Smoke (1 run, pop 16, mask 00000, 5 samples, SMOKE / MINIMAL)
      2. Diagnostics (3 runs, pop 64, masks [00000, 00100, 10100], 55 samples, DIAGNOSTIC / DETAILED)
      3. Main matrix (27 runs, 3 repeats x 3 populations x 3 candidates, 55 samples, MAIN / MINIMAL)
    Main runs use a balanced Latin-square rotation per population block across repeats to prevent
    systematic ordering or warming bias.
    """
    for mask in PERMITTED_CANDIDATES:
        validate_candidate_mask(mask)

    schedule: List[Dict[str, Any]] = []
    attempt_index = 1

    # 1. Smoke run
    schedule.append({
        "attempt_index": attempt_index,
        "run_id": f"smoke_p16_00000_att{attempt_index:02d}",
        "run_kind": "SMOKE",
        "profile_mode": "MINIMAL",
        "candidate_mask": "00000",
        "population": 16,
        "repeat_index": 0,
        "sample_limit": 5,
        "total_samples": 5,
        "gating_purpose": "profiler_smoke",
    })
    attempt_index += 1

    # 2. Diagnostic runs (one for each permitted candidate at population 64)
    for mask in PERMITTED_CANDIDATES:
        schedule.append({
            "attempt_index": attempt_index,
            "run_id": f"diag_p64_{mask}_att{attempt_index:02d}",
            "run_kind": "DIAGNOSTIC",
            "profile_mode": "DETAILED",
            "candidate_mask": mask,
            "population": 64,
            "repeat_index": 0,
            "sample_limit": 55,
            "total_samples": 55,
            "gating_purpose": "detailed_nested_breakdown",
        })
        attempt_index += 1

    # 3. Main benchmark matrix: 3 candidates x 3 populations x 3 repeats = 27 runs
    # Latin-square rotation offsets per repeat:
    # Repeat 1: pop16 offset 0, pop64 offset 1, pop256 offset 2
    # Repeat 2: pop16 offset 1, pop64 offset 2, pop256 offset 0
    # Repeat 3: pop16 offset 2, pop64 offset 0, pop256 offset 1
    candidates = list(PERMITTED_CANDIDATES)
    n_cand = len(candidates)

    for rep in REPEATS:
        rep_idx = rep - 1  # 0, 1, 2
        for pop_idx, pop in enumerate(POPULATIONS):
            offset = (rep_idx + pop_idx) % n_cand
            ordered_candidates = [candidates[(offset + i) % n_cand] for i in range(n_cand)]
            for mask in ordered_candidates:
                schedule.append({
                    "attempt_index": attempt_index,
                    "run_id": f"main_r{rep}_p{pop}_{mask}_att{attempt_index:02d}",
                    "run_kind": "MAIN",
                    "profile_mode": "MINIMAL",
                    "candidate_mask": mask,
                    "population": pop,
                    "repeat_index": rep,
                    "sample_limit": 55,
                    "total_samples": 55,
                    "gating_purpose": "matrix_qualification",
                })
                attempt_index += 1

    if len(schedule) != TOTAL_PLANNED_RUNS:
        raise ValueError(f"Expected schedule length {TOTAL_PLANNED_RUNS}, got {len(schedule)}")

    run_ids = [s["run_id"] for s in schedule]
    if len(run_ids) != len(set(run_ids)):
        raise ValueError("Schedule contains duplicate run_ids")

    return schedule


def get_campaign_plan() -> Dict[str, Any]:
    """Returns the immutable campaign plan specification."""
    schedule = generate_balanced_schedule()
    return {
        "campaign_id": CAMPAIGN_ID,
        "max_attempts": TOTAL_PLANNED_RUNS,
        "main_run_count": 27,
        "smoke_run_count": 1,
        "diagnostic_run_count": 3,
        "total_runs": TOTAL_PLANNED_RUNS,
        "permitted_candidates": list(PERMITTED_CANDIDATES),
        "forbidden_factors": list(FORBIDDEN_FACTORS),
        "populations": list(POPULATIONS),
        "repeats": list(REPEATS),
        "schedule": schedule,
    }
