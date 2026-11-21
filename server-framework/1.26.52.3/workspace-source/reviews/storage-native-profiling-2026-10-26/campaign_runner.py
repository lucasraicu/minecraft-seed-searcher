"""Sequential campaign coordinator and execution engine."""
from pathlib import Path
import sys
import time
from typing import Any, Callable, Dict, List, Optional

CAMPAIGN_DIR = Path(__file__).resolve().parent
if str(CAMPAIGN_DIR) not in sys.path:
    sys.path.insert(0, str(CAMPAIGN_DIR))

try:
    from .campaign_config import (
        APPROVED_CAMPAIGN_CAP_SEC,
        CAMPAIGN_ID,
        DEFAULT_HARNESS_CAP_SEC,
        HARD_TIMEOUT_SEC,
        HEADROOM_RESERVE_SEC,
        PERMITTED_CANDIDATES,
        TOTAL_PLANNED_RUNS,
    )
    from .campaign_journal import CampaignJournal
    from .campaign_plan import generate_balanced_schedule, validate_candidate_mask
except ImportError:
    from campaign_config import (
        APPROVED_CAMPAIGN_CAP_SEC,
        CAMPAIGN_ID,
        DEFAULT_HARNESS_CAP_SEC,
        HARD_TIMEOUT_SEC,
        HEADROOM_RESERVE_SEC,
        PERMITTED_CANDIDATES,
        TOTAL_PLANNED_RUNS,
    )
    from campaign_journal import CampaignJournal
    from campaign_plan import generate_balanced_schedule, validate_candidate_mask

ROOT = Path(__file__).resolve().parents[2]
TOOLS = ROOT / 'server-addons/economy/tools'

class CampaignRunner:
    """Coordinates execution of the 31-attempt profiling matrix under approved budget."""

    def __init__(
        self,
        campaign_dir: Path,
        budget_file: Path,
        journal_path: Optional[Path] = None,
        dispatch_fn: Optional[Callable[[Dict[str, Any]], Dict[str, Any]]] = None,
    ):
        self.campaign_dir = Path(campaign_dir)
        self.campaign_dir.mkdir(parents=True, exist_ok=True)
        self.budget_file = Path(budget_file)
        self.journal = CampaignJournal(journal_path or (self.campaign_dir / "journal.jsonl"))
        self.schedule = generate_balanced_schedule()
        self.dispatch_fn = dispatch_fn or self._missing_native_dispatch
        self.profiler_available = False

    def _missing_native_dispatch(self, run_info):
        raise RuntimeError("No native adapter configured. Use native_study.py; mocks must be explicitly injected by tests.")

    def execute_next_run(self) -> Optional[Dict[str, Any]]:
        """Finds and executes the next scheduled run, respecting attempt caps and budget."""
        next_run = self.journal.get_next_run(self.schedule)
        if not next_run:
            return None  # All runs completed

        attempt_idx = self.journal.get_attempt_count() + 1
        if attempt_idx > TOTAL_PLANNED_RUNS:
            raise RuntimeError(f"Cannot dispatch: attempt {attempt_idx} exceeds maximum allowed {TOTAL_PLANNED_RUNS}")

        # Validate candidate mask fail-closed
        validate_candidate_mask(next_run["candidate_mask"])

        # Journal start of attempt before running
        self.journal.record_start(attempt_idx, next_run)

        # Dispatch execution
        start_time = time.time()
        try:
            result = self.dispatch_fn(next_run)
            elapsed = max(round(time.time() - start_time, 2), 0.1)
            status = result.get("status", "FAIL")

            # Check profiler smoke outcome
            if next_run["run_kind"] == "SMOKE":
                self.profiler_available = (result.get("profiler_status") == "AVAILABLE")

            self.journal.record_finish(
                attempt_index=attempt_idx,
                run_id=next_run["run_id"],
                status=status,
                elapsed_sec=elapsed,
                receipt_sha=result.get("receipt_sha"),
                errors=result.get("errors", []),
                profiler_status=result.get("profiler_status", "UNAVAILABLE"),
            )
            return result
        except Exception as e:
            elapsed = max(round(time.time() - start_time, 2), 0.1)
            self.journal.record_finish(
                attempt_index=attempt_idx,
                run_id=next_run["run_id"],
                status="FAIL",
                elapsed_sec=elapsed,
                errors=[str(e)],
                profiler_status="UNAVAILABLE",
            )
            raise
