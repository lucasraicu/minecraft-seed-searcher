"""Comprehensive tests for fixed-work manifest, runner, replay exactness, and outer aborts.

Verifies:
1. Manifest creation, serialization, validation, identity binding, and corruption detection.
2. Exact work replay on real native computation (never cached or prerecorded).
3. Work order and output comparison (detecting altered requests, coordinates, or outputs).
4. Outer process wall and RSS limits (aborting rather than silently shortening work).
5. Paired complete durable-record trials and Delivery C bottleneck evaluation.
"""
from __future__ import annotations

import copy
import importlib.util
import tempfile
from pathlib import Path
from typing import Any

import pytest

_DIR = Path(__file__).resolve().parent


def _import_sibling(module_name: str) -> Any:
    target = _DIR / f"{module_name}.py"
    spec = importlib.util.spec_from_file_location(module_name, target)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


manifest_mod = _import_sibling("fixed_work_manifest")
runner_mod = _import_sibling("fixed_work_runner")


@pytest.fixture(scope="module")
def sample_bounds() -> dict[str, list[int]]:
    return {
        "overworld": [-1024, -1024, 1024, 1024],
        "nether": [-512, -512, 512, 512],
    }


@pytest.fixture(scope="module")
def sample_manifest(sample_bounds: dict[str, list[int]]) -> dict[str, Any]:
    return manifest_mod.create_manifest(
        17,
        bounds=sample_bounds,
        max_centers=81,
        seconds=10.0,
    )


def test_manifest_identities_and_binding() -> None:
    idents = manifest_mod.bind_manifest_identities("17")
    assert idents["seed"] == "17"
    assert idents["seed_int"] == 17
    assert idents["native"]["edition"] == "bedrock"
    assert len(idents["native"]["native_sha256"]) == 64
    assert len(idents["native"]["source_sha256"]) == 64
    assert idents["config"]["blueprint_revision"] == "catalog-realm-blueprint-dynamic-v3"
    assert idents["calibration"]["revision"] == "catalog-realm-calibration-v1"
    assert idents["registry"]["revision"] == "catalog-features-v2"

    deps = idents["dependencies"]
    for path in manifest_mod.DEPENDENCY_FILES:
        assert path in deps
        assert len(deps[path]) == 64


def test_manifest_creation_serialization_and_validation(sample_manifest: dict[str, Any]) -> None:
    assert sample_manifest["revision"] == manifest_mod.MANIFEST_REVISION
    assert len(sample_manifest["native_requests"]) > 0
    assert sample_manifest["nested_predicate_work"]["centers_evaluated_count"] == 162
    assert sample_manifest["expected_outputs"]["observation_sha256"]
    assert sample_manifest["expected_outputs"]["realm_trace_sha256"]

    with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as f:
        tmp_path = Path(f.name)
    try:
        manifest_mod.save_manifest(tmp_path, sample_manifest)
        loaded = manifest_mod.load_manifest(tmp_path, verify_environment=True)
        assert loaded["manifest_sha256"] == sample_manifest["manifest_sha256"]
        assert loaded == sample_manifest
    finally:
        if tmp_path.exists():
            tmp_path.unlink()


def test_manifest_tampering_and_corruption_rejected(sample_manifest: dict[str, Any]) -> None:
    # 1. Invalid revision
    corrupt_rev = copy.deepcopy(sample_manifest)
    corrupt_rev["revision"] = "unsupported-revision"
    with pytest.raises(ValueError, match="Unsupported manifest revision"):
        manifest_mod.validate_manifest(corrupt_rev)

    # 2. Checksum mismatch
    corrupt_chk = copy.deepcopy(sample_manifest)
    corrupt_chk["seed"] = "999"
    with pytest.raises(ValueError, match="Manifest checksum mismatch"):
        manifest_mod.validate_manifest(corrupt_chk)

    # 3. Environment drift / dependency mismatch
    corrupt_dep = copy.deepcopy(sample_manifest)
    corrupt_dep["identities"]["dependencies"]["src/seed_search/catalog/extract.py"] = "0" * 64
    # Recompute manifest_sha256 so checksum passes but environment check catches drift
    body = {k: v for k, v in corrupt_dep.items() if k != "manifest_sha256"}
    from seed_search.catalog.registry import canonical_json
    import hashlib
    corrupt_dep["manifest_sha256"] = hashlib.sha256(canonical_json(body)).hexdigest()

    with pytest.raises(ValueError, match="Dependency source drift detected"):
        manifest_mod.validate_manifest(corrupt_dep, verify_environment=True)


def test_exact_work_replay_on_real_native_computation(sample_manifest: dict[str, Any]) -> None:
    receipt = runner_mod.execute_manifest(sample_manifest, outer_wall_seconds=25.0)
    assert receipt["status"] == "SUCCESS"
    assert receipt["seed"] == sample_manifest["seed"]
    assert receipt["observation_sha256"] == sample_manifest["expected_outputs"]["observation_sha256"]
    assert receipt["realm_trace_sha256"] == sample_manifest["expected_outputs"]["realm_trace_sha256"]
    assert receipt["realm_output_sha256"] == sample_manifest["expected_outputs"]["realm_output_sha256"]
    assert receipt["native_requests_executed"] == len(sample_manifest["native_requests"])
    assert receipt["realm_events_executed"] == sample_manifest["nested_predicate_work"]["total_event_count"]

    stages = receipt["stages"]
    assert stages["native_c_seconds"] > 0
    assert stages["native_extraction_total_seconds"] > 0
    assert stages["realm_work_seconds"] > 0
    assert stages["summary_work_seconds"] > 0
    assert stages["summary_validation_seconds"] > 0
    assert stages["canonical_encoding_seconds"] > 0
    assert stages["compression_seconds"] > 0
    assert stages["fsync_seconds"] > 0
    assert stages["complete_durable_record_seconds"] > 0
    assert stages["peak_rss_bytes"] > 0


def test_work_order_and_parameter_mismatch_aborts(sample_manifest: dict[str, Any]) -> None:
    # 1. Tampering with request coordinates
    corrupt_req = copy.deepcopy(sample_manifest)
    corrupt_req["native_requests"][0]["bounds"] = [-9999, -9999, 9999, 9999]
    with pytest.raises(runner_mod.FixedWorkOrderMismatch, match="Bounds mismatch"):
        runner_mod.execute_manifest(corrupt_req, verify_identities=False)

    # 2. Tampering with request feature name
    corrupt_feat = copy.deepcopy(sample_manifest)
    corrupt_feat["native_requests"][0]["feature"] = "stronghold"
    with pytest.raises(runner_mod.FixedWorkOrderMismatch, match="Feature mismatch"):
        runner_mod.execute_manifest(corrupt_feat, verify_identities=False)

    # 3. Tampering with expected output sha256
    corrupt_out = copy.deepcopy(sample_manifest)
    corrupt_out["expected_outputs"]["realm_trace_sha256"] = "f" * 64
    with pytest.raises(runner_mod.FixedWorkOutputMismatch, match="Realm trace SHA mismatch"):
        runner_mod.execute_manifest(corrupt_out, verify_identities=False)


def test_outer_process_wall_and_rss_aborts(sample_manifest: dict[str, Any]) -> None:
    # In-process wall timeout abort
    with pytest.raises(runner_mod.FixedWorkTimeout):
        runner_mod.execute_manifest(sample_manifest, outer_wall_seconds=0.000001, verify_identities=False)

    # In-process RSS limit abort
    with pytest.raises(runner_mod.FixedWorkMemoryLimit):
        runner_mod.execute_manifest(sample_manifest, outer_rss_bytes=1000, verify_identities=False)


def test_subprocess_execution_and_aborts(sample_manifest: dict[str, Any]) -> None:
    with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as f:
        tmp_path = Path(f.name)
    try:
        manifest_mod.save_manifest(tmp_path, sample_manifest)

        # Successful subprocess execution
        receipt = runner_mod.execute_manifest_subprocess(tmp_path, outer_wall_seconds=25.0)
        assert receipt["status"] == "SUCCESS"
        assert receipt["stages"]["complete_durable_record_seconds"] > 0

        # Subprocess wall abort
        with pytest.raises(runner_mod.FixedWorkTimeout):
            runner_mod.execute_manifest_subprocess(tmp_path, outer_wall_seconds=0.001)

        # Subprocess RSS abort
        with pytest.raises(runner_mod.FixedWorkMemoryLimit):
            runner_mod.execute_manifest_subprocess(tmp_path, outer_rss_bytes=1000)

    finally:
        if tmp_path.exists():
            tmp_path.unlink()


def test_paired_trials_exactness_and_delivery_c(sample_bounds: dict[str, list[int]]) -> None:
    report = runner_mod.run_paired_trials(
        17,
        pairs_count=2,
        bounds=sample_bounds,
        max_centers=81,
        outer_wall_seconds=20.0,
        materiality_threshold_percent=20.0,
    )
    assert report["total_runs"] == 4
    for pair in report["trials"]:
        assert pair["run_a"]["observation_sha256"] == pair["run_b"]["observation_sha256"]
        assert pair["run_a"]["realm_trace_sha256"] == pair["run_b"]["realm_trace_sha256"]
        assert pair["run_a"]["realm_output_sha256"] == pair["run_b"]["realm_output_sha256"]

    eval_c = report["delivery_c_evaluation"]
    assert eval_c["materiality_threshold_percent"] == 20.0
    assert eval_c["is_material_bottleneck"] is False
    assert "MEASURED NO-GO" in eval_c["recommendation"]
