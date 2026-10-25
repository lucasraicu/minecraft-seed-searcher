"""Versioned finite work manifest for native extraction and Realm evaluation.

Captures and binds:
- Signed seed, native identity, config, calibration, registry, and dependency identities.
- Ordered native requests and lattice points (never cached or prerecorded answers).
- Enforced nested predicate work: pairs, triangles, centers, and spread allowances.
- Completed and pending extraction dispositions.
"""
from __future__ import annotations

import copy
import hashlib
import importlib.util
import json
import os
import tempfile
import time
from pathlib import Path
from typing import Any

from seed_search import _native
from seed_search.backend import (
    Backend,
    biome_name,
    model_metadata,
    native_runtime,
)
from seed_search.catalog.automation import derivation_pin
from seed_search.catalog.extract import extract_observation_v2
from seed_search.catalog.models import empty_observation_v2, identity, validate_identity
from seed_search.catalog.realm_evaluation import load_calibration
from seed_search.catalog.registry import (
    FEATURES_V2,
    REGISTRY_REVISION_V2,
    REGISTRY_V2,
    canonical_json,
    digest,
)
from seed_search.realm.biomes import canonical
from seed_search.realm.config import dynamic_v3_blueprint_config
from seed_search.realm.native_identity import native_source_fingerprint
from seed_search.seeds import parse_seed

_DIR = Path(__file__).resolve().parent
_ROOT = Path(__file__).resolve().parents[2]


def _import_sibling(module_name: str) -> Any:
    target = _DIR / f"{module_name}.py"
    spec = importlib.util.spec_from_file_location(module_name, target)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


_fixed_realm_work = _import_sibling("fixed_realm_work")

MANIFEST_REVISION = "fixed-work-manifest-v1"

DEPENDENCY_FILES = (
    "src/seed_search/catalog/extract.py",
    "src/seed_search/catalog/realm_evaluation.py",
    "src/seed_search/catalog/models.py",
    "src/seed_search/catalog/registry.py",
    "src/seed_search/catalog/geometry.py",
    "reviews/remaining-audit-work-2026-10-23/fixed_realm_work.py",
)


def _file_sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def compute_dependency_identities() -> dict[str, str]:
    result = {}
    for rel_path in DEPENDENCY_FILES:
        full_path = _ROOT / rel_path
        if not full_path.is_file():
            raise FileNotFoundError(f"Missing required dependency file: {rel_path}")
        result[rel_path] = _file_sha256(full_path)
    return result


def bind_manifest_identities(
    seed: int | str,
    *,
    calibration: dict[str, Any] | None = None,
    registry: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Bind native, config, calibration, registry, and dependency identities."""
    parsed_seed = parse_seed(seed)
    seed_str = str(parsed_seed)

    rt = native_runtime()
    native_bytes = Path(_native.__file__).read_bytes()
    native_sha256 = hashlib.sha256(native_bytes).hexdigest()
    src_fingerprint = native_source_fingerprint()
    model = model_metadata()["model"]

    native_ident = identity(
        seed_str,
        model_id=model,
        native_sha256=native_sha256,
        source_sha256=src_fingerprint or ("0" * 64),
    )
    validate_identity(native_ident)

    native_runtime_info = {
        "openmp": rt["openmp"],
        "runtime_sha256": rt.get("runtime_sha256"),
        "policy": rt.get("policy"),
    }

    bp_cfg = dynamic_v3_blueprint_config()
    cfg_ident = {
        "blueprint_revision": "catalog-realm-blueprint-dynamic-v3",
        "blueprint_digest": digest(bp_cfg),
        "candidate_policy": "grid81-plus-coordinate-events-v1",
        "derivation_pin": derivation_pin(),
    }

    cal = load_calibration() if calibration is None else calibration
    if cal is None:
        raise ValueError("Active calibration required for fixed work manifest")
    cal_ident = {
        "revision": cal.get("revision"),
        "status": cal.get("status"),
        "digest": digest(cal),
        "budgets": cal.get("budgets"),
    }

    reg = REGISTRY_V2 if registry is None else registry
    reg_ident = {
        "revision": reg.get("revision", "catalog-features-v2"),
        "digest": digest(reg),
        "features_count": len(FEATURES_V2),
    }

    dep_idents = compute_dependency_identities()

    return {
        "seed": seed_str,
        "seed_int": parsed_seed,
        "native": native_ident,
        "native_runtime": native_runtime_info,
        "config": cfg_ident,
        "calibration": cal_ident,
        "registry": reg_ident,
        "dependencies": dep_idents,
    }


class FixedWorkBackendInstrumenter:
    """Wrapper that records ordered native requests and lattice points.

    Captures parameters and input coordinates for every native call,
    while delegating computation to the real native backend.
    """

    def __init__(self, backend: Backend):
        self._backend = backend
        self.requests: list[dict[str, Any]] = []

    def structures(
        self,
        name: str,
        bounds: tuple[int, int, int, int],
        viable: bool = True,
    ) -> list[tuple[int, int]]:
        idx = len(self.requests)
        self.requests.append(
            {
                "index": idx,
                "op": "structures",
                "feature": name,
                "bounds": [int(b) for b in bounds],
                "viable": bool(viable),
            }
        )
        return self._backend.structures(name, bounds, viable=viable)

    def biome_points(
        self,
        xyz: list[list[int]],
        dimension: int = 0,
    ) -> Any:
        idx = len(self.requests)
        pts = [list(p) for p in xyz]
        self.requests.append(
            {
                "index": idx,
                "op": "biome_points",
                "dimension": int(dimension),
                "point_count": len(pts),
                "lattice_points": pts,
            }
        )
        return self._backend.biome_points(pts, dimension=dimension)

    def close(self) -> None:
        self._backend.close()

    def __enter__(self) -> FixedWorkBackendInstrumenter:
        return self

    def __exit__(self, *args: Any) -> None:
        self.close()


def capture_dispositions(observation: dict[str, Any]) -> dict[str, Any]:
    """Capture completed and pending extraction dispositions."""
    cov = observation.get("coverage", {})
    features = {}
    completed = []
    pending = []
    failed = []

    for fid in sorted(cov.keys()):
        item = cov[fid]
        status = item.get("status")
        features[fid] = {
            "status": status,
            "bounds": list(item.get("bounds", ())),
            "method_id": item.get("method_id"),
            "error": observation.get("errors", {}).get(fid),
        }
        if status == "complete":
            completed.append(fid)
        elif status in ("partial", "pending"):
            pending.append(fid)
        elif status == "failed":
            failed.append(fid)

    return {
        "features": features,
        "completed_features": completed,
        "pending_features": pending,
        "failed_features": failed,
        "pending_scopes": observation.get("metrics", {}).get("pending_scopes", []),
        "resource_stop": observation.get("metrics", {}).get("resource_stop"),
    }


def deterministic_observation(observation: dict[str, Any]) -> dict[str, Any]:
    """Strip variable per-run timing metrics while preserving survey content."""
    cleaned = copy.deepcopy(observation)
    if "metrics" in cleaned:
        meta = {}
        for k, v in cleaned["metrics"].items():
            if isinstance(v, dict):
                meta[k] = {
                    ik: iv
                    for ik, iv in v.items()
                    if ik not in ("wall_seconds", "cpu_seconds")
                }
            else:
                meta[k] = v
        cleaned["metrics"] = meta
    return cleaned


def create_manifest(
    seed: int | str,
    *,
    bounds: dict[str, list[int]] | None = None,
    max_centers: int = 81,
    seconds: float = 30.0,
    max_events: int = 200000,
    calibration: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Create a versioned finite work manifest from real native computations."""
    if bounds is None:
        bounds = {
            "overworld": [-5120, -5120, 5120, 5120],
            "nether": [-1024, -1024, 1024, 1024],
        }

    identities = bind_manifest_identities(seed, calibration=calibration)
    cal = load_calibration() if calibration is None else calibration

    # 1. Native Extraction with instrumentation
    with Backend(identities["seed"]) as backend:
        instrumenter = FixedWorkBackendInstrumenter(backend)
        obs = extract_observation_v2(
            identities["native"],
            instrumenter,
            name_for_id=lambda bid: canonical(biome_name(bid)),
            bounds=bounds,
        )

    dispositions = capture_dispositions(obs)
    obs_digest = digest(deterministic_observation(obs))

    # 2. Realm evaluation with checked expression instrumentation
    source_path = _ROOT / "src/seed_search/catalog/realm_evaluation.py"
    source_bytes = source_path.read_bytes()

    captured_realm = _fixed_realm_work.capture(
        source_bytes,
        obs,
        cal,
        max_centers=max_centers,
        max_events=max_events,
        seconds=seconds,
    )

    events = captured_realm["events"]
    centers = [e for e in events if e[0] == "center"]
    pairs = [e for e in events if e[0] == "pair"]
    triangle_edges = [e for e in events if e[0] == "triangle_edge"]
    triangle_members = [e for e in events if e[0] == "triangle_member"]

    nested_predicate_work = {
        "allowances": {
            "max_centers": max_centers,
            "max_events": max_events,
            "seconds": seconds,
            "spread_work_cap": 100000,
        },
        "centers_evaluated_count": len(centers),
        "centers": [[e[1], e[2]] for e in centers],
        "spread_pair_count": len(pairs),
        "spread_triangle_edge_count": len(triangle_edges),
        "spread_triangle_member_count": len(triangle_members),
        "total_event_count": len(events),
    }

    expected_outputs = {
        "observation_sha256": obs_digest,
        "observation_structure_counts": {
            k: len(v) for k, v in sorted(obs["structures"].items())
        },
        "observation_biome_counts": {
            k: len(v) for k, v in sorted(obs["biomes"].items())
        },
        "realm_trace_sha256": captured_realm["trace_sha256"],
        "realm_output": captured_realm["output"],
        "realm_output_sha256": digest(captured_realm["output"]),
    }

    manifest_body = {
        "revision": MANIFEST_REVISION,
        "seed": identities["seed"],
        "seed_int": identities["seed_int"],
        "identities": identities,
        "bounds": bounds,
        "native_requests": instrumenter.requests,
        "extraction_disposition": dispositions,
        "nested_predicate_work": nested_predicate_work,
        "expected_outputs": expected_outputs,
    }

    manifest_sha256 = hashlib.sha256(canonical_json(manifest_body)).hexdigest()
    manifest_body["manifest_sha256"] = manifest_sha256

    validate_manifest(manifest_body, verify_environment=True)
    return manifest_body


def validate_manifest(
    manifest: dict[str, Any],
    *,
    verify_environment: bool = False,
) -> None:
    """Validate manifest schema, checksum, and optionally environment identities."""
    if not isinstance(manifest, dict):
        raise ValueError("Manifest must be a dictionary")

    expected_fields = {
        "revision",
        "seed",
        "seed_int",
        "identities",
        "bounds",
        "native_requests",
        "extraction_disposition",
        "nested_predicate_work",
        "expected_outputs",
        "manifest_sha256",
    }
    if set(manifest.keys()) != expected_fields:
        raise ValueError(f"Invalid manifest fields: {sorted(manifest.keys())}")

    if manifest["revision"] != MANIFEST_REVISION:
        raise ValueError(f"Unsupported manifest revision: {manifest['revision']}")

    # Validate seed
    if str(parse_seed(manifest["seed"])) != manifest["seed"]:
        raise ValueError("Manifest seed canonical string mismatch")
    if parse_seed(manifest["seed_int"]) != manifest["seed_int"]:
        raise ValueError("Manifest seed_int mismatch")

    # Validate manifest checksum
    body = {k: v for k, v in manifest.items() if k != "manifest_sha256"}
    computed_sha = hashlib.sha256(canonical_json(body)).hexdigest()
    if computed_sha != manifest["manifest_sha256"]:
        raise ValueError("Manifest checksum mismatch")

    # Validate identities
    idents = manifest["identities"]
    for key in ("seed", "native", "config", "calibration", "registry", "dependencies"):
        if key not in idents:
            raise ValueError(f"Missing identity key in manifest: {key}")

    validate_identity(idents["native"])

    # Validate native requests order and fields
    reqs = manifest["native_requests"]
    if not isinstance(reqs, list):
        raise ValueError("native_requests must be a list")
    for i, req in enumerate(reqs):
        if req.get("index") != i:
            raise ValueError(f"Unordered native request index at {i}")
        op = req.get("op")
        if op == "structures":
            if "feature" not in req or "bounds" not in req or len(req["bounds"]) != 4:
                raise ValueError(f"Invalid structure request at {i}")
        elif op == "biome_points":
            if (
                "dimension" not in req
                or "point_count" not in req
                or "lattice_points" not in req
                or len(req["lattice_points"]) != req["point_count"]
            ):
                raise ValueError(f"Invalid biome request at {i}")
        else:
            raise ValueError(f"Unknown native op {op} at {i}")

    # Validate dispositions
    disp = manifest["extraction_disposition"]
    for k in ("features", "completed_features", "pending_features", "failed_features"):
        if k not in disp or not isinstance(disp[k], (dict, list)):
            raise ValueError(f"Invalid extraction disposition field: {k}")

    # Validate nested predicate work
    pred = manifest["nested_predicate_work"]
    for k in (
        "allowances",
        "centers_evaluated_count",
        "centers",
        "spread_pair_count",
        "spread_triangle_edge_count",
        "spread_triangle_member_count",
        "total_event_count",
    ):
        if k not in pred:
            raise ValueError(f"Missing nested predicate field: {k}")

    # Validate expected outputs
    out = manifest["expected_outputs"]
    for k in (
        "observation_sha256",
        "observation_structure_counts",
        "observation_biome_counts",
        "realm_trace_sha256",
        "realm_output",
        "realm_output_sha256",
    ):
        if k not in out:
            raise ValueError(f"Missing expected output field: {k}")

    if verify_environment:
        current_deps = compute_dependency_identities()
        if idents["dependencies"] != current_deps:
            mismatches = [
                k
                for k, v in idents["dependencies"].items()
                if current_deps.get(k) != v
            ]
            raise ValueError(f"Dependency source drift detected: {mismatches}")

        rt = native_runtime()
        current_model = model_metadata()["model"]
        if idents["native"]["model_id"] != current_model:
            raise ValueError("Model metadata mismatch")
        current_ext_sha = hashlib.sha256(
            Path(_native.__file__).read_bytes()
        ).hexdigest()
        if idents["native"]["native_sha256"] != current_ext_sha:
            raise ValueError("Native extension binary mismatch")


def save_manifest(path: str | Path, manifest: dict[str, Any]) -> None:
    """Deterministically serialize and atomically write a manifest."""
    validate_manifest(manifest, verify_environment=False)
    target = Path(path).resolve()
    target.parent.mkdir(parents=True, exist_ok=True)
    raw = canonical_json(manifest)

    tmp_dir = target.parent
    fd, tmp_path_str = tempfile.mkstemp(dir=tmp_dir, prefix=".manifest_", suffix=".tmp")
    tmp_path = Path(tmp_path_str)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(raw)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_path, target)
        dir_fd = os.open(str(target.parent), os.O_RDONLY)
        try:
            os.fsync(dir_fd)
        finally:
            os.close(dir_fd)
    finally:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


def load_manifest(
    path: str | Path,
    *,
    verify_environment: bool = False,
) -> dict[str, Any]:
    """Read, parse, and validate a manifest."""
    target = Path(path).resolve()
    if not target.is_file():
        raise FileNotFoundError(f"Manifest not found: {path}")
    raw = target.read_bytes()
    manifest = json.loads(raw.decode("utf-8"))
    validate_manifest(manifest, verify_environment=verify_environment)
    return manifest
