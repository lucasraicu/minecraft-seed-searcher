"""Journal manager for campaign execution, attempt budgeting, and safe resumption."""
import json
from pathlib import Path
import sys
import time
from typing import Any, Dict, List, Optional, Set

CAMPAIGN_DIR = Path(__file__).resolve().parent
if str(CAMPAIGN_DIR) not in sys.path:
    sys.path.insert(0, str(CAMPAIGN_DIR))

try:
    from .campaign_config import MAX_ATTEMPTS
except ImportError:
    from campaign_config import MAX_ATTEMPTS

class CampaignJournal:
    """Manages append-only JSONL journal of attempts and completions."""

    def __init__(self, journal_path: Path):
        self.journal_path = Path(journal_path)
        self.journal_path.parent.mkdir(parents=True, exist_ok=True)

    def load_entries(self) -> List[Dict[str, Any]]:
        if not self.journal_path.is_file():
            return []
        entries = []
        with open(self.journal_path, "r", encoding="utf-8") as f:
            for line_no, line in enumerate(f, 1):
                line = line.strip()
                if not line:
                    continue
                try:
                    data = json.loads(line)
                except Exception as e:
                    raise ValueError(f"Corrupt journal entry at line {line_no} in {self.journal_path}: {e}")
                if not isinstance(data, dict) or "event" not in data or "attempt" not in data or "run_id" not in data:
                    raise ValueError(f"Malformed journal entry schema at line {line_no}: {line}")
                entries.append(data)
        return entries

    def get_completed_run_ids(self) -> Set[str]:
        completed = set()
        for e in self.load_entries():
            if e.get("event") == "FINISH" and e.get("run_id"):
                completed.add(e["run_id"])
        return completed

    def get_attempt_count(self) -> int:
        starts = 0
        for e in self.load_entries():
            if e.get("event") == "START":
                starts += 1
        return starts

    def record_start(self, attempt_index: int, run_info: Dict[str, Any]) -> None:
        attempts = self.get_attempt_count()
        if attempts >= MAX_ATTEMPTS:
            raise RuntimeError(f"Campaign attempt limit reached: {attempts} >= {MAX_ATTEMPTS}. Refusing new attempt.")
        entry = {
            "event": "START",
            "attempt": attempt_index,
            "run_id": run_info["run_id"],
            "run_kind": run_info.get("run_kind"),
            "profile_mode": run_info.get("profile_mode"),
            "candidate_mask": run_info.get("candidate_mask"),
            "population": run_info.get("population"),
            "repeat_index": run_info.get("repeat_index"),
            "timestamp": time.time(),
        }
        with open(self.journal_path, "a", encoding="utf-8") as f:
            f.write(json.dumps(entry) + "\n")

    def record_finish(
        self,
        attempt_index: int,
        run_id: str,
        status: str,
        elapsed_sec: float,
        receipt_sha: Optional[str] = None,
        errors: Optional[List[str]] = None,
        profiler_status: Optional[str] = None,
    ) -> None:
        entry = {
            "event": "FINISH",
            "attempt": attempt_index,
            "run_id": run_id,
            "status": status,
            "elapsed_sec": round(float(elapsed_sec), 2),
            "receipt_sha": receipt_sha,
            "errors": errors or [],
            "profiler_status": profiler_status or "UNSPECIFIED",
            "timestamp": time.time(),
        }
        with open(self.journal_path, "a", encoding="utf-8") as f:
            f.write(json.dumps(entry) + "\n")

    def get_next_run(self, schedule: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        """Returns the next scheduled run that has not yet finished, or None if all are done."""
        completed = self.get_completed_run_ids()
        for run_info in schedule:
            if run_info["run_id"] not in completed:
                return run_info
        return None
