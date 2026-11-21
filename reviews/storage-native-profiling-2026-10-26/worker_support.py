"""Worker support CLI for profiling test suite execution and campaign inspection."""
import json
from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(__file__).resolve().parent
ADDON = ROOT / 'server-addons/economy'
TOOLS = ADDON / 'tools'

CAMPAIGN_DIR = Path(__file__).resolve().parent
if str(CAMPAIGN_DIR) not in sys.path:
    sys.path.insert(0, str(CAMPAIGN_DIR))

# Import local campaign modules
try:
    from .campaign_config import (
        APPROVED_CAMPAIGN_CAP_SEC,
        CAMPAIGN_ID,
        DEFAULT_HARNESS_CAP_SEC,
        EXPECTED_ENVELOPE_FACTS,
        FORBIDDEN_FACTORS,
        HARD_TIMEOUT_SEC,
        HEADROOM_RESERVE_SEC,
        PERMITTED_CANDIDATES,
        POPULATIONS,
        PRIOR_USAGE_SEC,
        REPEATS,
        REQUIRED_CHECKS,
        TARGET_MAX_MS,
        TARGET_NOTIFY_P95_MS,
        TARGET_P95_MS,
        TOTAL_PLANNED_RUNS,
        WORKFLOW_NAMES,
    )
    from .campaign_plan import generate_balanced_schedule, get_campaign_plan, validate_candidate_mask
    from .campaign_journal import CampaignJournal
    from .campaign_collector import CampaignCollector, calc_percentiles
    from .campaign_runner import CampaignRunner
except ImportError:
    from campaign_config import (
        APPROVED_CAMPAIGN_CAP_SEC,
        CAMPAIGN_ID,
        DEFAULT_HARNESS_CAP_SEC,
        EXPECTED_ENVELOPE_FACTS,
        FORBIDDEN_FACTORS,
        HARD_TIMEOUT_SEC,
        HEADROOM_RESERVE_SEC,
        PERMITTED_CANDIDATES,
        POPULATIONS,
        PRIOR_USAGE_SEC,
        REPEATS,
        REQUIRED_CHECKS,
        TARGET_MAX_MS,
        TARGET_NOTIFY_P95_MS,
        TARGET_P95_MS,
        TOTAL_PLANNED_RUNS,
        WORKFLOW_NAMES,
    )
    from campaign_plan import generate_balanced_schedule, get_campaign_plan, validate_candidate_mask
    from campaign_journal import CampaignJournal
    from campaign_collector import CampaignCollector, calc_percentiles
    from campaign_runner import CampaignRunner

# Import bedrock harness budget functions
sys.path.insert(0, str(TOOLS / 'bedrock'))
import harness


class TestCampaignBudgetAPI(unittest.TestCase):
    """Verifies approved campaign cap 6000s, default 1800s retention, and fail-closed validation."""

    def test_default_cap_1800_retained_when_campaign_omitted(self):
        with tempfile.TemporaryDirectory() as tmp:
            bfile = Path(tmp) / "budget.json"
            res = harness.record_budget_charge(100.0, category="automated", budget_file=str(bfile))
            self.assertEqual(res["cap_sec"], 1800.0)
            self.assertFalse(res["exceeded"])
            # Reservation of 1700s fails (100 + 1700 = 1800 is at cap, but 100 + 1701 > 1800 fails)
            with self.assertRaises(RuntimeError):
                harness.check_budget_available(category="automated", budget_file=str(bfile), reserve_sec=1701.0)

    def test_approved_campaign_cap_6000_both_paths(self):
        with tempfile.TemporaryDirectory() as tmp:
            bfile = Path(tmp) / "budget.json"
            # Record prior usage of 1382.89s
            harness.record_budget_charge(PRIOR_USAGE_SEC, category="automated", budget_file=str(bfile))
            # Under default 1800, reserve of 450s fails (1382.89 + 450 = 1832.89 > 1800)
            with self.assertRaises(RuntimeError):
                harness.check_budget_available(category="automated", budget_file=str(bfile), reserve_sec=450.0)

            # Under approved campaign ID, reserve of 450s succeeds (1382.89 + 450 <= 6000)
            harness.check_budget_available(
                category="automated",
                budget_file=str(bfile),
                reserve_sec=450.0,
                campaign_id=CAMPAIGN_ID,
            )

            # Charge of 500s succeeds under approved campaign ID
            charge_res = harness.record_budget_charge(
                500.0,
                category="automated",
                budget_file=str(bfile),
                campaign_id=CAMPAIGN_ID,
            )
            self.assertEqual(charge_res["cap_sec"], 6000.0)
            self.assertEqual(charge_res["cumulative_sec"], 1882.89)
            self.assertFalse(charge_res["exceeded"])
            self.assertEqual(charge_res["campaign_id"], CAMPAIGN_ID)

    def test_unapproved_campaign_id_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            bfile = Path(tmp) / "budget.json"
            with self.assertRaises(ValueError):
                harness.check_budget_available(budget_file=str(bfile), campaign_id="unapproved_campaign_123")
            with self.assertRaises(ValueError):
                harness.record_budget_charge(10.0, budget_file=str(bfile), campaign_id="unapproved_campaign_123")

    def test_category_bypass_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            bfile = Path(tmp) / "budget.json"
            # Attempting soak category with approved campaign ID must be rejected
            with self.assertRaises(ValueError):
                harness.check_budget_available(category="soak", budget_file=str(bfile), campaign_id=CAMPAIGN_ID)
            with self.assertRaises(ValueError):
                harness.record_budget_charge(10.0, category="soak", budget_file=str(bfile), campaign_id=CAMPAIGN_ID)


class TestCampaignPlanAndCandidates(unittest.TestCase):
    """Verifies deterministic balanced schedule, 31 attempts, and candidate exclusions."""

    def test_schedule_exact_31_attempts_and_balance(self):
        schedule = generate_balanced_schedule()
        self.assertEqual(len(schedule), 31)

        # Check attempt indices
        indices = [s["attempt_index"] for s in schedule]
        self.assertEqual(indices, list(range(1, 32)))

        # Smoke is first
        smoke = schedule[0]
        self.assertEqual(smoke["run_kind"], "SMOKE")
        self.assertEqual(smoke["sample_limit"], 5)

        # 3 diagnostics follow
        diagnostics = schedule[1:4]
        for d in diagnostics:
            self.assertEqual(d["run_kind"], "DIAGNOSTIC")
            self.assertEqual(d["profile_mode"], "DETAILED")
            self.assertEqual(d["population"], 64)

        # 27 main runs follow
        main_runs = schedule[4:]
        self.assertEqual(len(main_runs), 27)
        for m in main_runs:
            self.assertEqual(m["run_kind"], "MAIN")
            self.assertEqual(m["profile_mode"], "MINIMAL")
            self.assertEqual(m["total_samples"], 55)

    def test_forbidden_factors_fail_closed(self):
        # Permitted candidates: 00000, 00100, 10100
        for m in ("00000", "00100", "10100"):
            validate_candidate_mask(m)

        # B is forbidden (index 1)
        with self.assertRaises(ValueError):
            validate_candidate_mask("01000")
        with self.assertRaises(ValueError):
            validate_candidate_mask("01100")

        # D is forbidden (index 3)
        with self.assertRaises(ValueError):
            validate_candidate_mask("00010")

        # E is forbidden (index 4)
        with self.assertRaises(ValueError):
            validate_candidate_mask("00001")

        # 11101 (ABCE) from previous defect-bearing run must be strictly rejected
        with self.assertRaises(ValueError):
            validate_candidate_mask("11101")


class TestCampaignJournalAndResumption(unittest.TestCase):
    """Verifies journal integrity, max attempt enforcement, and safe resumption."""

    def test_journal_max_attempts_cap(self):
        with tempfile.TemporaryDirectory() as tmp:
            jpath = Path(tmp) / "journal.jsonl"
            journal = CampaignJournal(jpath)

            dummy_run = {"run_id": "dummy", "run_kind": "MAIN", "candidate_mask": "00000", "population": 16}
            for i in range(1, 32):
                dummy_run_i = dict(dummy_run, run_id=f"run_{i}")
                journal.record_start(i, dummy_run_i)
                journal.record_finish(i, f"run_{i}", "PASS", 1.0)

            # 32nd attempt must fail
            with self.assertRaises(RuntimeError):
                journal.record_start(32, {"run_id": "run_32"})

    def test_safe_resumption_skips_completed(self):
        with tempfile.TemporaryDirectory() as tmp:
            jpath = Path(tmp) / "journal.jsonl"
            runner = CampaignRunner(campaign_dir=Path(tmp), budget_file=Path(tmp)/"b.json", journal_path=jpath, dispatch_fn=lambda request: dict(request, status="TEST_ONLY"))

            # Execute run 1 (smoke)
            res1 = runner.execute_next_run()
            self.assertIsNotNone(res1)
            self.assertEqual(res1["run_kind"], "SMOKE")

            # Create fresh runner on same journal; next run should be diagnostic 1 (run 2), NOT smoke again
            runner2 = CampaignRunner(campaign_dir=Path(tmp), budget_file=Path(tmp)/"b.json", journal_path=jpath, dispatch_fn=lambda request: dict(request, status="TEST_ONLY"))
            res2 = runner2.execute_next_run()
            self.assertIsNotNone(res2)
            self.assertEqual(res2["run_kind"], "DIAGNOSTIC")
            self.assertNotEqual(res1["run_id"], res2["run_id"])


class TestCampaignCollectorAndDecisions(unittest.TestCase):
    """Verifies collector regressions: failure classification, incomplete/unsafe winner rejection, and diagnostics."""

    def _create_mock_run(self, run_id, mask, pop, repeat, run_kind="MAIN", tx_time=15.0, safety_pass=True):
        samples = [tx_time] * (5 if run_kind == "SMOKE" else 55)
        stats = calc_percentiles(samples)
        notify_samples = [1.0] * len(samples)
        notify_stats = calc_percentiles(notify_samples)
        return {
            "status": "PASS" if safety_pass and tx_time <= 25.0 else ("FAIL" if not safety_pass else "PASS"),
            "run_id": run_id,
            "candidate_mask": mask,
            "selectedPopulation": pop,
            "run_kind": run_kind,
            "repeat_index": repeat,
            "receipt": {
                "passed": safety_pass,
                "config": {
                    "optimization_mask": mask,
                    "profiling_mode": "MINIMAL" if run_kind == "MAIN" else "DETAILED",
                    "run_kind": run_kind,
                    "populations": [pop],
                },
                "checks": {c: safety_pass for c in REQUIRED_CHECKS},
                "envelope_facts": dict(EXPECTED_ENVELOPE_FACTS),
                "sample_stats": {
                    str(pop): {
                        "sample_count": len(samples),
                        "full_transaction_ms": samples,
                        "notification_ms": notify_samples,
                        "tick_deltas": [1] * len(samples),
                        "targets_met": (tx_time <= 25.0 and safety_pass),
                    }
                },
                "phase_breakdowns": {
                    str(pop): {
                        "draft_p50": 1.0,
                        "validation_p50": 1.0,
                        "tree_traversal_p50": 2.0,
                        "serialization_p50": 1.0,
                        "hashing_p50": 1.0,
                        "segmentation_p50": 0.5,
                        "publication_p50": 2.0,
                        "cache_promotion_p50": 0.5,
                        "gc_journal_p50": 0.5,
                        "notification_p50": 0.5,
                    }
                }
            }
        }

    def test_collector_rejects_crowning_incomplete_winner(self):
        with tempfile.TemporaryDirectory() as tmp:
            collector = CampaignCollector(Path(tmp))
            # Ingest only 26 of 27 main runs (omit 1 run)
            schedule = generate_balanced_schedule()
            main_runs = [s for s in schedule if s["run_kind"] == "MAIN"]
            for s in main_runs[:-1]:
                mock_run = self._create_mock_run(s["run_id"], s["candidate_mask"], s["population"], s["repeat_index"])
                collector.ingest_run_result(s["run_id"], mock_run)

            analysis = collector.analyze_campaign()
            self.assertFalse(analysis["is_complete"])
            self.assertEqual(analysis["verdict"], "INCOMPLETE")
            self.assertIsNone(analysis["winner"])

    def test_collector_rejects_crowning_unsafe_candidate(self):
        with tempfile.TemporaryDirectory() as tmp:
            collector = CampaignCollector(Path(tmp))
            schedule = generate_balanced_schedule()
            for s in schedule:
                # If candidate is 10100, make one run fail safety
                safety = False if (s["candidate_mask"] == "10100" and s["population"] == 64 and s["repeat_index"] == 1) else True
                # Make candidate 00000 and 00100 fail latency (>25ms) so only 10100 would be fast, but it's unsafe!
                tx = 15.0 if s["candidate_mask"] == "10100" else 30.0
                mock_run = self._create_mock_run(s["run_id"], s["candidate_mask"], s["population"], s["repeat_index"], run_kind=s["run_kind"], tx_time=tx, safety_pass=safety)
                collector.ingest_run_result(s["run_id"], mock_run)

            analysis = collector.analyze_campaign()
            self.assertTrue(analysis["is_complete"])
            # 10100 must be marked UNSAFE and NOT crowned
            self.assertEqual(analysis["candidates"]["10100"]["status"], "UNSAFE")
            self.assertIsNone(analysis["winner"])
            self.assertEqual(analysis["verdict"], "GATE_FAILED")

    def test_profiler_unavailability_handled_gracefully(self):
        with tempfile.TemporaryDirectory() as tmp:
            collector = CampaignCollector(Path(tmp))
            smoke = self._create_mock_run("smoke_01", "00000", 16, 0, run_kind="SMOKE")
            smoke["profiler_status"] = "UNAVAILABLE"
            collector.ingest_run_result("smoke_01", smoke)

            analysis = collector.analyze_campaign()
            self.assertEqual(analysis["profiler_status"], "UNAVAILABLE")

    def test_diagnostic_phase_breakdown_and_signed_residual(self):
        with tempfile.TemporaryDirectory() as tmp:
            collector = CampaignCollector(Path(tmp))
            diag = self._create_mock_run("diag_01", "00100", 64, 0, run_kind="DIAGNOSTIC", tx_time=12.0)
            collector.ingest_run_result("diag_01", diag)

            analysis = collector.analyze_campaign()
            cand_diag = analysis["diagnostics"]["00100"]
            self.assertEqual(cand_diag["total_tx_p50_ms"], 12.0)
            # Sum of leaf phases = 1+1+2+1+1+0.5+2+0.5+0.5+0.5 = 10.0
            self.assertEqual(cand_diag["sum_leaf_ms"], 10.0)
            # Signed residual = 12.0 - 10.0 = 2.0
            self.assertEqual(cand_diag["signed_residual_ms"], 2.0)

    def test_artifacts_generation(self):
        with tempfile.TemporaryDirectory() as tmp:
            collector = CampaignCollector(Path(tmp))
            schedule = generate_balanced_schedule()
            for s in schedule:
                mock_run = self._create_mock_run(s["run_id"], s["candidate_mask"], s["population"], s["repeat_index"], run_kind=s["run_kind"], tx_time=12.0)
                collector.ingest_run_result(s["run_id"], mock_run)

            paths = collector.write_artifacts(Path(tmp))
            self.assertTrue(paths["MANIFEST.json"].is_file())
            self.assertTrue(paths["SAMPLES.csv"].is_file())
            self.assertTrue(paths["COMPARISON.csv"].is_file())

            # Read CSVs and manifest
            samples_content = paths["SAMPLES.csv"].read_text()
            self.assertIn("workflow", samples_content)
            self.assertIn("duration_ms", samples_content)

            manifest_data = json.loads(paths["MANIFEST.json"].read_text())
            self.assertTrue(manifest_data["is_complete"])
            self.assertEqual(manifest_data["verdict"], "WINNER_00000")


def run_tests():
    suite = unittest.TestSuite()
    for cls in (TestCampaignBudgetAPI, TestCampaignPlanAndCandidates, TestCampaignJournalAndResumption, TestCampaignCollectorAndDecisions):
        suite.addTests(unittest.defaultTestLoader.loadTestsFromTestCase(cls))
    res = unittest.TextTestRunner(verbosity=2).run(suite)
    return 0 if res.wasSuccessful() else 1


def run_inspect():
    plan = get_campaign_plan()
    report = {
        "campaign_id": CAMPAIGN_ID,
        "approved_cap_sec": APPROVED_CAMPAIGN_CAP_SEC,
        "default_cap_sec": DEFAULT_HARNESS_CAP_SEC,
        "prior_usage_sec": PRIOR_USAGE_SEC,
        "remaining_approved_sec": APPROVED_CAMPAIGN_CAP_SEC - PRIOR_USAGE_SEC,
        "headroom_reserve_sec": HEADROOM_RESERVE_SEC,
        "total_planned_attempts": TOTAL_PLANNED_RUNS,
        "permitted_candidates": list(PERMITTED_CANDIDATES),
        "forbidden_factors": list(FORBIDDEN_FACTORS),
        "sla_targets": {
            "p95_ms": TARGET_P95_MS,
            "max_ms": TARGET_MAX_MS,
            "notify_p95_ms": TARGET_NOTIFY_P95_MS,
        },
        "deterministic_schedule_sample": [
            plan["schedule"][0],
            plan["schedule"][1],
            plan["schedule"][4],
            plan["schedule"][-1],
        ]
    }
    print(json.dumps(report, indent=2))
    return 0


def main():
    if len(sys.argv) < 2:
        print("Usage: python3 worker_support.py [tests|inspect]", file=sys.stderr)
        return 1
    action = sys.argv[1]
    if action == "tests":
        return run_tests()
    elif action == "inspect":
        return run_inspect()
    else:
        print(f"Unknown action: {action}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
