"""Fail-closed runtime overlay for BedrockAdvancements events.js on disposable BP roots."""

import hashlib
from pathlib import Path

HISTORICAL_EVENTS = (Path(__file__).resolve().parents[1] / "packages/candidate/behavior_packs/pack_b8e4f9c2-3d6a-4f85-9c2e-7a4b8d1f6e9c/scripts/core/events.js")
EVENTS_REL_PATH = Path("scripts/core/events.js")
ANCHOR_LINE = b'    if (name === "playerSpawn" && !ev.player?.isValid) return;'
GUARD_LINE = b'    if (name === "playerInventoryItemChange" && !ev?.player?.isValid) return;'


def _sha256_bytes(data: bytes) -> str:
    """Return lowercase hexadecimal SHA-256 digest of raw bytes."""
    return hashlib.sha256(data).hexdigest()


def _resolve_events_path(pack: Path) -> Path:
    """Resolve scripts/core/events.js inside an unpacked BP root, failing closed on escape."""
    pack_dir = Path(pack)
    if not pack_dir.is_dir():
        raise FileNotFoundError(f"Unpacked BP root does not exist: {pack_dir}")
    pack_root = pack_dir.resolve()
    target = pack_dir / EVENTS_REL_PATH
    if target.is_symlink() or not target.is_file():
        raise FileNotFoundError(f"Missing regular target script: {target}")
    if not target.resolve().is_relative_to(pack_root):
        raise ValueError(f"Target script escapes BP root: {target}")
    return target


def _load_reference_bytes() -> bytes:
    """Load exact bytes of the referenced historical Advancements events.js script."""
    if HISTORICAL_EVENTS.is_symlink() or not HISTORICAL_EVENTS.is_file():
        raise FileNotFoundError(f"Missing referenced historical script: {HISTORICAL_EVENTS}")
    original = HISTORICAL_EVENTS.read_bytes()
    if _sha256_bytes(original) != "feb938e296b203231140ff3b9e9bdd11586869943d2ea6f7a3473a0e3617733f":
        raise ValueError("Unexpected Phase 5 Advancements source")
    return original


def _build_patched_bytes(ref_bytes: bytes) -> tuple[bytes, bytes]:
    """Build exact patched bytes from ref_bytes while preserving line endings and all other bytes."""
    newline = b"\r\n" if b"\r\n" in ref_bytes else b"\n"
    anchor = ANCHOR_LINE + newline
    guard = GUARD_LINE + newline
    if GUARD_LINE in ref_bytes:
        raise ValueError("Reference script unexpectedly already contains inventory guard")
    if ref_bytes.count(anchor) != 1:
        raise ValueError("Expected exactly one playerSpawn validity anchor in reference script")
    return ref_bytes.replace(anchor, anchor + guard, 1), guard


def apply(pack: Path) -> dict[str, str]:
    """Validate exact input SHA-256 and apply the narrow playerInventoryItemChange guard once."""
    target = _resolve_events_path(pack)
    ref_bytes = _load_reference_bytes()
    ref_sha256 = _sha256_bytes(ref_bytes)
    patched_bytes, _ = _build_patched_bytes(ref_bytes)
    patched_sha256 = _sha256_bytes(patched_bytes)

    raw = target.read_bytes()
    actual_sha256 = _sha256_bytes(raw)
    if actual_sha256 == patched_sha256:
        raise ValueError(f"Refusing double patch: {target} already matches patched sha256 {patched_sha256}")
    if actual_sha256 != ref_sha256:
        raise ValueError(f"Input sha256 mismatch for {target}: expected {ref_sha256}, got {actual_sha256}")

    target.write_bytes(patched_bytes)
    written_sha256 = _sha256_bytes(target.read_bytes())
    if written_sha256 != patched_sha256:
        raise IOError(f"Post-write sha256 mismatch for {target}: expected {patched_sha256}, got {written_sha256}")
    return {
        "target": str(target),
        "input_sha256": ref_sha256,
        "patched_sha256": written_sha256,
    }


def verify(pack: Path, baseline_pack: Path | None = None) -> dict[str, object]:
    """Verify patched events.js exact hash, single-line diff, and optional pack file preservation."""
    target = _resolve_events_path(pack)
    ref_bytes = _load_reference_bytes()
    ref_sha256 = _sha256_bytes(ref_bytes)
    expected_bytes, guard = _build_patched_bytes(ref_bytes)
    expected_sha256 = _sha256_bytes(expected_bytes)

    actual_bytes = target.read_bytes()
    actual_sha256 = _sha256_bytes(actual_bytes)
    if actual_sha256 != expected_sha256:
        raise ValueError(f"Patched sha256 mismatch for {target}: expected {expected_sha256}, got {actual_sha256}")
    if actual_bytes.count(GUARD_LINE) != 1 or actual_bytes.replace(guard, b"", 1) != ref_bytes:
        raise ValueError(f"Unexpected diff outside single guard line in {target}")

    unchanged_count = 0
    if baseline_pack is not None:
        base_dir = Path(baseline_pack)
        if not base_dir.is_dir():
            raise FileNotFoundError(f"Baseline BP root does not exist: {base_dir}")
        pack_dir = Path(pack)
        base_files = {
            p.relative_to(base_dir): _sha256_bytes(p.read_bytes())
            for p in sorted(base_dir.rglob("*"))
            if p.is_file()
        }
        pack_files = {
            p.relative_to(pack_dir): _sha256_bytes(p.read_bytes())
            for p in sorted(pack_dir.rglob("*"))
            if p.is_file()
        }
        if base_files.keys() != pack_files.keys():
            raise ValueError("Pack file set changed during advancement guard application")
        for rel, base_hash in base_files.items():
            if rel == EVENTS_REL_PATH:
                if base_hash != ref_sha256:
                    raise ValueError(f"Baseline {rel} sha256 mismatch: {base_hash} != {ref_sha256}")
                continue
            if pack_files[rel] != base_hash:
                raise ValueError(f"Unexpected modification to {rel}: {pack_files[rel]} != {base_hash}")
            unchanged_count += 1

    return {
        "target": str(target),
        "input_sha256": ref_sha256,
        "patched_sha256": actual_sha256,
        "guard_count": 1,
        "unchanged_files": unchanged_count,
        "verified": True,
    }
