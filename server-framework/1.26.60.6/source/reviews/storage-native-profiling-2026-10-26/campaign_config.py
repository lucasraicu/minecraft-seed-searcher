"""Campaign configuration and constants for storage native profiling 2026-10-26."""
from pathlib import Path

CAMPAIGN_ID = "storage-native-profiling-2026-10-26"
APPROVED_CAMPAIGN_CAP_SEC = 6000.0
DEFAULT_HARNESS_CAP_SEC = 1800.0
PRIOR_USAGE_SEC = 1382.89
MAX_ATTEMPTS = 31

# Permitted candidates in this campaign:
# Only baseline (00000), C-only (00100), and A+C (10100).
# Factors: A (Segment memoization), B (Immutable sharing - DEFECTIVE),
# C (Boot page promotion), D (String reuse - UNPROMISING), E (Aggregate revision - DEFECTIVE).
# B, D, and E are strictly excluded and forbidden.
PERMITTED_CANDIDATES = ("00000", "00100", "10100")
FORBIDDEN_FACTORS = ("B", "D", "E")

POPULATIONS = (16, 64, 256)
REPEATS = (1, 2, 3)

MAIN_RUN_COUNT = len(PERMITTED_CANDIDATES) * len(POPULATIONS) * len(REPEATS)  # 27
SMOKE_RUN_COUNT = 1
DIAGNOSTIC_RUN_COUNT = len(PERMITTED_CANDIDATES)  # 3 (at pop 64)
TOTAL_PLANNED_RUNS = MAIN_RUN_COUNT + SMOKE_RUN_COUNT + DIAGNOSTIC_RUN_COUNT  # 31

# SLA Thresholds
TARGET_P95_MS = 25.0
TARGET_MAX_MS = 50.0
TARGET_NOTIFY_P95_MS = 10.0

HARD_TIMEOUT_SEC = 120
HEADROOM_RESERVE_SEC = HARD_TIMEOUT_SEC + 140  # 260s

WORKFLOW_NAMES = (
    "deposit", "withdraw", "transfer", "buy_receipt_restock",
    "job_delivery", "job_pickup", "lottery_ticket_burn",
    "draw_prize_claim", "offline_credit", "return_162_manifest",
    "split_overflow_churn"
)

REQUIRED_CHECKS = (
    'unicode_byte_checks', 'descriptor_checksums_verified', 'dynamic_property_readback_verified',
    'meta_under_30k_ceiling', 'hierarchical_tree_verified', 'large_record_segmentation_verified',
    'cow_path_copying_verified', 'dual_root_gc_verified', 'receipt_ring_resolution_verified',
    'monetary_conservation_verified', 'intent_and_final_commits_verified', 'staged_setup_no_watchdog',
    'incremental_async_boot_verified', 'all_10_workflows_executed', 'all_workflows_executed',
    'ticket_negative_acceptance_verified'
)

EXPECTED_ENVELOPE_FACTS = {
    'stalls_count': 20,
    'buffer_slots_count': 3240,
    'job_slots_count': 1080,
    'lifecycles_count': 1000,
    'ops_count': 1000,
    'recoveries_count': 1000,
    'tickets_count': 1280,
    'claims_count': 128,
    'history_rounds_count': 50,
    'receipts_per_account': 20,
    'zero_job_slot_overflow': True,
    'balanced_funds_zero_arbitrary_pad': True,
}
