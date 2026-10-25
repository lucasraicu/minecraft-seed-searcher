"""Tests for contract resolution, packaging fallback, and installed resource roots."""
from __future__ import annotations

import json
from pathlib import Path
import pytest

from seed_search.catalog import registry
from seed_search.catalog.registry import _resolve_contract_root


def test_source_contract_fallback_and_constants():
    """Verify default resolution finds source-tree contracts and verifies real fields."""
    root = _resolve_contract_root()
    assert root.is_dir()
    assert (root / "feature_registry.json").is_file()
    assert (root / "public_policy.json").is_file()
    assert (root / "request_schema.json").is_file()

    # Sibling v2 and v3 exist relative to contract root parent
    assert (root.parent / "v2" / "feature_registry.json").is_file()
    assert (root.parent / "v3" / "feature_registry.json").is_file()
    assert (root.parent / "v3" / "sampling_profiles.json").is_file()

    # Verify real fields loaded into module constants
    assert registry.REGISTRY["schema_version"] == 1
    assert registry.REGISTRY["registry_id"] == "catalog-features-proposed-v1"
    assert registry.POLICY["policy_id"] == "catalog-policy-proposed-v1"
    assert registry.REQUEST_SCHEMA["properties"]["request_revision"]["const"] == "catalog-query-v1"

    # v2 and v3 use 'revision', not schema_version or registry_id
    assert registry.REGISTRY_V2["revision"] == "catalog-features-v2"
    assert registry.REGISTRY_V3["revision"] == "catalog-features-v3"
    assert registry.SAMPLING_PROFILES_V3["revision"] == "catalog-sampling-profiles-v3"

    assert len(registry.FEATURES) > 0
    assert len(registry.FEATURES_V2) > 0
    assert len(registry.FEATURES_V3) > 0
    assert registry.SIDES == (2048, 4096, 8192)
    assert registry.RADII == (256, 512, 1024)


def test_source_candidate_path_or_str(tmp_path: Path):
    """Verify explicit source candidate directory resolution with real contract bytes."""
    v1_dir = tmp_path / "custom_source" / "v1"
    v1_dir.mkdir(parents=True)
    real_v1_bytes = (registry.CONTRACT_ROOT / "feature_registry.json").read_bytes()
    (v1_dir / "feature_registry.json").write_bytes(real_v1_bytes)

    # Resolution via Path object
    resolved_path = _resolve_contract_root(source_candidate=v1_dir)
    assert resolved_path == v1_dir

    # Resolution via string path
    resolved_str = _resolve_contract_root(source_candidate=str(v1_dir))
    assert resolved_str == v1_dir


def test_simulated_installed_root_with_siblings(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Verify fallback to installed package resources and access to sibling v2/v3 contracts."""
    pkg_dir = tmp_path / "installed_site_packages" / "seed_search" / "catalog"
    contracts_dir = pkg_dir / "_contracts"
    v1_dir = contracts_dir / "v1"
    v2_dir = contracts_dir / "v2"
    v3_dir = contracts_dir / "v3"
    v1_dir.mkdir(parents=True)
    v2_dir.mkdir(parents=True)
    v3_dir.mkdir(parents=True)

    # Populate with real contract bytes
    (v1_dir / "feature_registry.json").write_bytes(
        (registry.CONTRACT_ROOT / "feature_registry.json").read_bytes()
    )
    (v1_dir / "public_policy.json").write_bytes(
        (registry.CONTRACT_ROOT / "public_policy.json").read_bytes()
    )
    (v1_dir / "request_schema.json").write_bytes(
        (registry.CONTRACT_ROOT / "request_schema.json").read_bytes()
    )
    (v2_dir / "feature_registry.json").write_bytes(
        (registry.CONTRACT_ROOT.parent / "v2" / "feature_registry.json").read_bytes()
    )
    (v3_dir / "feature_registry.json").write_bytes(
        (registry.CONTRACT_ROOT.parent / "v3" / "feature_registry.json").read_bytes()
    )
    (v3_dir / "sampling_profiles.json").write_bytes(
        (registry.CONTRACT_ROOT.parent / "v3" / "sampling_profiles.json").read_bytes()
    )

    # Mock importlib.resources.files("seed_search.catalog") to point to pkg_dir
    monkeypatch.setattr(
        registry.ilr,
        "files",
        lambda pkg: pkg_dir if pkg == "seed_search.catalog" else registry.ilr.files(pkg),
    )

    # Provide a non-existent source candidate to force installed resource fallback
    missing_source = tmp_path / "no_source_docs" / "v1"
    resolved = _resolve_contract_root(source_candidate=missing_source)

    assert resolved == v1_dir
    assert (resolved / "feature_registry.json").is_file()

    # Verify sibling contracts are accessible via resolved.parent
    contracts_root = resolved.parent
    v2_registry_path = contracts_root / "v2" / "feature_registry.json"
    v3_registry_path = contracts_root / "v3" / "feature_registry.json"
    v3_profiles_path = contracts_root / "v3" / "sampling_profiles.json"

    assert v2_registry_path.is_file()
    assert v3_registry_path.is_file()
    assert v3_profiles_path.is_file()

    # Parse and verify real fields from the resolved installed root
    v1_data = json.loads((resolved / "feature_registry.json").read_text())
    v2_data = json.loads(v2_registry_path.read_text())
    v3_data = json.loads(v3_registry_path.read_text())
    sp_data = json.loads(v3_profiles_path.read_text())

    assert v1_data["registry_id"] == "catalog-features-proposed-v1"
    assert v1_data["schema_version"] == 1
    assert v2_data["revision"] == "catalog-features-v2"
    assert v3_data["revision"] == "catalog-features-v3"
    assert sp_data["revision"] == "catalog-sampling-profiles-v3"


def test_missing_installed_resources_raises_filenotfound(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    """Verify FileNotFoundError is raised when both source and installed contracts are missing."""
    empty_pkg_dir = tmp_path / "empty_catalog"
    empty_pkg_dir.mkdir(parents=True)
    monkeypatch.setattr(registry.ilr, "files", lambda _pkg: empty_pkg_dir)

    missing_source = tmp_path / "no_source" / "v1"
    with pytest.raises(FileNotFoundError, match="Catalog contracts not found"):
        _resolve_contract_root(source_candidate=missing_source)


def test_malformed_installed_resources_raises_filenotfound(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    """Verify FileNotFoundError is raised when installed _contracts exists but v1 contract is missing."""
    pkg_dir = tmp_path / "malformed_catalog"
    (pkg_dir / "_contracts" / "v1").mkdir(parents=True)
    # feature_registry.json is deliberately omitted
    monkeypatch.setattr(registry.ilr, "files", lambda _pkg: pkg_dir)

    missing_source = tmp_path / "no_source" / "v1"
    with pytest.raises(FileNotFoundError, match="Catalog contracts not found"):
        _resolve_contract_root(source_candidate=missing_source)


def test_resource_exception_raises_filenotfound(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    """Verify unexpected importlib.resources error gracefully surfaces as FileNotFoundError."""
    def fail_files(_pkg):
        raise TypeError("Simulated resource error")

    monkeypatch.setattr(registry.ilr, "files", fail_files)

    missing_source = tmp_path / "no_source" / "v1"
    with pytest.raises(FileNotFoundError, match="Catalog contracts not found"):
        _resolve_contract_root(source_candidate=missing_source)
