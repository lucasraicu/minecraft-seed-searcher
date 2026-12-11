"""Fall-through and fixed-cutoff evidence for deferred Stronghold discovery."""

import hashlib

import pytest

from seed_search.realm.config import dynamic_v3_blueprint_config
from seed_search.realm.native_batch import METRICS, Prototype
from seed_search.seeds import MASK64


# C6 candidates across the score range, plus rejected inputs.
SEEDS = [
    0, -7149491891033172604, -8282482395026432135,
    7408231549408194287, -4244002382487708455, 1,
    836108021475490257, -7600317637986329002, 2,
]


def without_runtime_metrics(value):
    if isinstance(value, dict):
        return {key: without_runtime_metrics(item) for key, item in value.items() if key not in METRICS}
    if isinstance(value, list):
        return [without_runtime_metrics(item) for item in value]
    return value


def semantic_anchor(record):
    anchor = without_runtime_metrics(record["anchors"][0])
    anchor.pop("retention", None)
    return anchor


@pytest.mark.parametrize("refine", [False, True], ids=["unrefined", "refined"])
def test_survivors_match_full_cutoff_evidence(refine):
    prototype = Prototype(None, dynamic_v3_blueprint_config())
    with prototype.sweep(SEEDS, refine_centers=refine) as batch:
        oracle = {
            int(row["seed"]): semantic_anchor(row)
            for row in batch.records() if row["anchors"]
        }
    assert len(oracle) >= 2
    assert 0 not in oracle

    scores = sorted(anchor["baseline_score"] for anchor in oracle.values())
    middle_score = scores[len(scores) // 2]
    for cutoff in (0, middle_score - 1, middle_score, middle_score + 1):
        expected = {
            seed: anchor for seed, anchor in oracle.items()
            if anchor["baseline_score"] >= cutoff
        }
        with prototype.sweep(
            SEEDS, retention="survivors", cutoff_score=cutoff, refine_centers=refine,
        ) as batch:
            observed = {
                int(row["seed"]): semantic_anchor(row)
                for row in batch.retained_records()
            }
            receipt = batch.retention_receipt()

        assert observed == expected
        verdicts = prototype.ffi.new("NBVerdict[]", len(SEEDS))
        for verdict, seed in zip(verdicts, SEEDS):
            verdict.seed = seed & MASK64
            verdict.anchors = verdict.retained = int(seed in expected)
        digest = hashlib.sha256(prototype.ffi.buffer(verdicts)).hexdigest()
        assert receipt == {
            "version": "native-retention-receipt-v1",
            "inputs": len(SEEDS),
            "input_decisions_sha256": digest,
            "retained_inputs": len(expected),
            "retained_anchors": len(expected),
            "discovered_anchors": len(expected),
        }
