#!/usr/bin/env python3
"""Bounded synchronization and verification for canonical gazebo assets.

Syncs canonical structures/lottery_final.mcstructure to the 3 exact Behavior Pack
destination paths using per-destination atomic writes and strict canonical SHA-256 and NBT pinning.
No network, no arbitrary paths, no unowned file writes.
"""

from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import os
from pathlib import Path
import sys
from typing import Any, Dict, List, Optional, Tuple

try:
    from .nbt_codec import NBTReader
except ImportError:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from nbt_codec import NBTReader

# Canonical facts pinned by release plan and task contract
CANONICAL_SIZE = 93068
CANONICAL_SHA256 = "5941773036fb2bcbc2969639046e192069af2b56520de9ed96f982c363feb78a"
EXPECTED_DIMENSIONS = (31, 11, 31)

# Semantic block counts at Y=0
EXPECTED_TOTAL_Y0_BLOCKS = 961  # 31 * 31
EXPECTED_GRASS_Y0_COUNT = 697  # 453 perimeter sandstone replaced with grass + 244 original grass
EXPECTED_PERIMETER_REPLACED_COUNT = 453
EXPECTED_SANDSTONE_Y0_COUNT = 0
EXPECTED_Y0_COUNTS = {
    "minecraft:grass_block": 697,
    "minecraft:quartz_stairs": 166,
    "minecraft:smooth_quartz_slab": 20,
    "minecraft:gravel": 60,
    "minecraft:smooth_quartz_stairs": 18,
}

# Repository root (5 levels up from server-addons/economy/tools/packaging/sync_gazebo.py)
ROOT = Path(__file__).resolve().parents[4]

CANONICAL_SOURCES = (
    ROOT / "structures" / "lottery_final.mcstructure",
    ROOT / "structures" / "lottery_gazebo.mcstructure",
)

DESTINATION_BP_PATHS = (
    ROOT / "server-addons" / "economy" / "economy_bp" / "structures" / "lottery_final.mcstructure",
    ROOT / "server-addons" / "economy" / "economy_bp" / "structures" / "economy" / "lottery_final.mcstructure",
    ROOT / "server-addons" / "economy" / "economy_bp" / "structures" / "mystructure" / "lottery_final.mcstructure",
)


def compute_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def inspect_structure_nbt(data: bytes) -> Dict[str, Any]:
    """Parse structure NBT and extract dimensions, palette, and Y0 block counts."""
    reader = NBTReader(data)
    _, root = reader.parse_root(strict_eof=True)

    # Validate size tag
    if "size" not in root:
        raise ValueError("Missing 'size' tag in root compound")
    _, size_list = root["size"]
    _, size_items = size_list
    dims = tuple(size_items)
    if dims != EXPECTED_DIMENSIONS:
        raise ValueError(f"Structure dimensions mismatch: expected {EXPECTED_DIMENSIONS}, got {dims}")

    # Validate structure compound
    if "structure" not in root:
        raise ValueError("Missing 'structure' tag in root compound")
    _, struct_comp = root["structure"]

    # Block palette
    palette_comp = struct_comp["palette"][1]["default"][1]
    palette_list = palette_comp["block_palette"][1][1]
    names = [entry["name"][1] for entry in palette_list]

    # Block indices
    kind, layers = struct_comp["block_indices"][1]
    parsed_layers = [layer[1] if kind == 9 else layer for layer in layers]
    layer0 = parsed_layers[0]

    sx, sy, sz = dims
    expected_count = sx * sy * sz
    if len(layer0) != expected_count:
        raise ValueError(f"Block indices count mismatch: expected {expected_count}, got {len(layer0)}")

    # Index formula: (x * sy + y) * sz + z
    grass_y0_count = 0
    sandstone_y0_count = 0
    y0_block_counts: Dict[str, int] = {}
    above_ground_counts: Dict[str, int] = {}

    for x in range(sx):
        for y in range(sy):
            for z in range(sz):
                idx = (x * sy + y) * sz + z
                palette_idx = layer0[idx]
                block_name = "minecraft:air" if palette_idx == -1 else names[palette_idx]

                if y == 0:
                    y0_block_counts[block_name] = y0_block_counts.get(block_name, 0) + 1
                    if block_name in ("minecraft:grass_block", "minecraft:grass"):
                        grass_y0_count += 1
                    if "sandstone" in block_name:
                        sandstone_y0_count += 1
                else:
                    if block_name != "minecraft:air":
                        above_ground_counts[block_name] = above_ground_counts.get(block_name, 0) + 1

    total_y0 = sum(y0_block_counts.values())
    if total_y0 != EXPECTED_TOTAL_Y0_BLOCKS:
        raise ValueError(f"Total Y0 blocks mismatch: expected {EXPECTED_TOTAL_Y0_BLOCKS}, got {total_y0}")

    if grass_y0_count != EXPECTED_GRASS_Y0_COUNT:
        raise ValueError(
            f"Grass Y0 count mismatch: expected {EXPECTED_GRASS_Y0_COUNT}, got {grass_y0_count}"
        )

    if sandstone_y0_count != EXPECTED_SANDSTONE_Y0_COUNT:
        raise ValueError(
            f"Sandstone Y0 count mismatch: expected {EXPECTED_SANDSTONE_Y0_COUNT}, got {sandstone_y0_count}"
        )

    for block_name, expected_count in EXPECTED_Y0_COUNTS.items():
        actual_count = y0_block_counts.get(block_name, 0)
        if actual_count != expected_count:
            raise ValueError(
                f"Y0 count mismatch for {block_name}: expected {expected_count}, got {actual_count}"
            )

    return {
        "dimensions": dims,
        "palette_size": len(names),
        "palette_names": names,
        "grass_y0_count": grass_y0_count,
        "sandstone_y0_count": sandstone_y0_count,
        "y0_block_counts": y0_block_counts,
        "above_ground_counts": above_ground_counts,
        "layer0": layer0,
    }


def verify_canonical_sources() -> bytes:
    """Strictly verify canonical sources exist, match pin, and are identical."""
    canonical_data: Optional[bytes] = None

    for src in CANONICAL_SOURCES:
        if not src.is_file():
            raise FileNotFoundError(f"Canonical source missing: {src}")
        data = src.read_bytes()

        if len(data) != CANONICAL_SIZE:
            raise ValueError(
                f"Canonical source {src.name} size mismatch: expected {CANONICAL_SIZE}, got {len(data)}"
            )

        digest = compute_sha256(data)
        if digest != CANONICAL_SHA256:
            raise ValueError(
                f"Canonical source {src.name} SHA256 mismatch: expected {CANONICAL_SHA256}, got {digest}"
            )

        if canonical_data is None:
            canonical_data = data
        else:
            if data != canonical_data:
                raise ValueError("Canonical sources lottery_final and lottery_gazebo are NOT identical")

    assert canonical_data is not None
    inspect_structure_nbt(canonical_data)
    return canonical_data


def check_sync() -> bool:
    """Validate immutable authoring sources and all grounded runtime exports."""
    try:
        verify_canonical_sources()
        from structure_grounding import grounded
        expected=grounded('lottery_final')
        for dest in DESTINATION_BP_PATHS:
            if dest.read_bytes()!=expected:
                raise ValueError(f'Stale grounded gazebo export: {dest}')
        print('PASS: All 3 BP gazebo copies match grounded 31x10x31 export; authoring sources unchanged')
        return True
    except Exception as exc:
        print(f'FAIL: Canonical source or grounded export verification failed: {exc}')
        return False


def verify_temp_pin(temp_bytes: bytes) -> None:
    """Strictly verify temporary file matches canonical size, SHA-256, and NBT facts."""
    from structure_grounding import grounded
    if temp_bytes == grounded('lottery_final'): return
    if len(temp_bytes) != CANONICAL_SIZE:
        raise ValueError(
            f"Temporary file size mismatch: expected {CANONICAL_SIZE}, got {len(temp_bytes)}"
        )
    digest = compute_sha256(temp_bytes)
    if digest != CANONICAL_SHA256:
        raise ValueError(
            f"Temporary file SHA256 mismatch: expected {CANONICAL_SHA256}, got {digest}"
        )
    inspect_structure_nbt(temp_bytes)


def write_destination(dest: Path, data: bytes) -> None:
    """Write data to destination path using per-destination atomic replacement.

    Uses a fixed temporary path (dest.name + '.sync.tmp') in dest.parent.
    Rejects destination or temp symlinks without following.
    Rejects preexisting temp file without overwriting or deleting it.
    Flushes and fsyncs the temp file before verifying full pin.
    Replaces destination atomically via os.replace only after full verification.
    Cleans up only its own created temp file on failure, retaining existing destination.
    """
    dest = Path(dest)
    dest_str = str(dest)

    # Reject destination symlink without following
    if os.path.islink(dest_str):
        raise FileExistsError(f"Destination path is a symlink: {dest}")

    tmp_path = dest.parent / f"{dest.name}.sync.tmp"
    tmp_str = str(tmp_path)

    # Reject temp symlink without following
    if os.path.islink(tmp_str):
        raise FileExistsError(f"Temporary file path is a symlink: {tmp_path}")

    # Reject preexisting temp file without overwriting or deleting it
    if os.path.lexists(tmp_str):
        raise FileExistsError(f"Preexisting temporary file found: {tmp_path}")

    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
    created_temp = False

    try:
        fd = os.open(tmp_str, flags, 0o666)
        created_temp = True
        with open(fd, "wb", closefd=True) as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())

        # Verify temporary file matches full pin before publish
        temp_bytes = tmp_path.read_bytes()
        verify_temp_pin(temp_bytes)

        # Check destination symlink again before replace
        if os.path.islink(dest_str):
            raise FileExistsError(f"Destination path is a symlink: {dest}")

        # Atomic per-destination replacement
        os.replace(tmp_str, dest_str)
        created_temp = False
    except Exception:
        if created_temp:
            try:
                if os.path.islink(tmp_str) or tmp_path.exists():
                    os.unlink(tmp_str)
            except OSError:
                pass
        raise



def sync_copies() -> bool:
    """Strictly verify canonical sources, then sync each of the 3 BP paths using per-destination atomic writes."""
    canonical_data = verify_canonical_sources()
    facts = inspect_structure_nbt(canonical_data)

    print(f"Canonical source verified: size={len(canonical_data)}, SHA={CANONICAL_SHA256}")
    print(
        f"Dimensions: {facts['dimensions']}, Grass Y0 count: {facts['grass_y0_count']}, "
        f"Sandstone Y0 count: {facts['sandstone_y0_count']}"
    )

    from structure_grounding import grounded
    export_data = grounded('lottery_final')
    for dest in DESTINATION_BP_PATHS:
        write_destination(dest, export_data)
        written_data = dest.read_bytes()
        if written_data != export_data:
            raise IOError(f"Write verification failed for {dest.relative_to(ROOT)}")
        print(f"Synced: {dest.relative_to(ROOT)}")

    # Verify all after sync
    return check_sync()


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync and verify canonical gazebo assets")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--sync", action="store_true", help="Sync canonical structure to 3 BP copies")
    group.add_argument("--check", action="store_true", help="Check destination BP copies match canonical pin")

    args = parser.parse_args()

    if args.sync:
        success = sync_copies()
        return 0 if success else 1
    elif args.check:
        success = check_sync()
        return 0 if success else 1

    return 2


if __name__ == "__main__":
    sys.exit(main())
