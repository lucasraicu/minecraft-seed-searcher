#!/usr/bin/env python3
"""Generates the 64-Map Survey Coordinates & Quick-Teleport Guide for the 2048x2048 Realm.

Safe generator:
- Zero side-effects on import (all disk writes gated inside main() / CLI execution).
- Discloses Stage 0 qualification limitations, candidate grid assumptions, and chunk generation boundaries.
- Documents strict route manifest binding, operator positive confirmation, touchless protocol, and truthful metrics.
- Links to operator automation tool (scripts/auto_surveyor.py).
"""

import argparse
import os
import sys

RELATIVE_OFFSETS = [-896, -640, -384, -128, 128, 384, 640, 896]
DEFAULT_Y_ALT = 160
DEFAULT_OUT_PATH = "structures/SURVEY_64_MAPS.md"


def compute_candidate_grid(center_x: int = 0, center_z: int = 0):
    """Computes candidate 8x8 tile midpoint coordinates relative to center."""
    grid_x = [center_x + off for off in RELATIVE_OFFSETS]
    grid_z = [center_z + off for off in RELATIVE_OFFSETS]
    return grid_x, grid_z


def generate_guide_content(
    center_x: int = 0,
    center_z: int = 0,
    y_alt: int = DEFAULT_Y_ALT,
    qualification_status: str = "PENDING_STAGE_0_QUALIFICATION",
) -> str:
    """Generates the markdown content for the 64-map survey guide."""
    grid_x, grid_z = compute_candidate_grid(center_x, center_z)

    lines = []
    lines.append("# 64-Grid Realm Survey: Coordinates & Automation Guide")
    lines.append("")
    lines.append("## Qualification Status & Design Constraints")
    lines.append("")
    lines.append(f"- **Grid Qualification Status**: `{qualification_status}`")
    lines.append("- **Design Target**: Fixed 2048x2048 world border with an 8x8 grid of Level 1 (Zoom 1/4, 256x256 blocks) maps.")
    lines.append(f"- **World Center Reference**: (X: `{center_x}`, Z: `{center_z}`).")
    lines.append("- **Native Alignment Reality**: Bedrock maps snap to internal multiples of the map grid. Stage 0 native qualification must measure actual origin offsets and grid alignment on the target Bedrock runtime before freezing coordinates. World border coordinates must not be silently shifted or redesigned to 81 maps (9x9).")
    lines.append("- **Qualification Manifest Input Contract**: Live execution (`--execute`) requires a verified versioned Stage 0 qualification manifest that strictly binds route hash, all 64 validated centers, 2048 border size, 256 grid scale, container ID, and world ID. The manifest is an operator input contract, NOT native runtime proof; runtime BDS grid qualification remains pending.")
    lines.append("- **Operator Confirmation Gate**: Live execution strictly enforces `--step-confirm` with positive operator confirmation (`ok` ACK required; empty Enter, EOF, or uncertain inputs pause and are rejected). Subprocess STDIN delivery (exit 0) indicates pipe transport delivery only, NOT teleportation or map completion.")
    lines.append("- **Touchless Survey Protocol**: No inventory manipulation (`/give`), no player buff effects (`/effect give`), and no held gestures. Operator inventory and status remain completely untouched.")
    lines.append("- **Dry-Run Isolation**: Dry-run mode NEVER reads, writes, resets, or advances live progress files. Live progress is immutable during dry runs.")
    lines.append("- **Truthful Metrics & Chunk Limitations**: Teleporting through candidate waypoints triggers chunk loading only within the operator's active simulation distance. It does NOT verify map item completion (maps verified = 0 until certified) or guarantee generation of all 16,384 chunks across the 2048x2048 realm.")
    lines.append("- **Automation Tool**: Operator CLI is available at `scripts/auto_surveyor.py`. It operates in dry-run mode by default, requires explicit container/player targets, rejects selector injections, touches no player inventory, and fails closed until native grid qualification is verified.")
    lines.append("")
    lines.append("## Candidate Midpoint Coordinates (8x8 Grid)")
    lines.append("")
    lines.append("Each map in the 8x8 grid represents a Level 1 Map (Zoom 1/4, 256x256 blocks).")
    lines.append("The 64 coordinates below represent nominal candidate centers relative to the reference center.")
    lines.append("")
    lines.append("| Tile (Row, Col) | World X | World Z | Direct Teleport Command |")
    lines.append("| :---: | :---: | :---: | :--- |")

    for r_idx, z in enumerate(grid_z):
        for c_idx, x in enumerate(grid_x):
            tile_name = f"Row {r_idx + 1}, Col {c_idx + 1}"
            cmd = f"`/tp @s {x} {y_alt} {z}`"
            lines.append(f"| **{tile_name}** | `{x}` | `{z}` | {cmd} |")

    lines.append("")
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Generate 64-Map Survey Guide and candidate waypoint manifest"
    )
    parser.add_argument("--cx", type=int, default=0, help="World Center X coordinate (default: 0)")
    parser.add_argument("--cz", type=int, default=0, help="World Center Z coordinate (default: 0)")
    parser.add_argument("--y-alt", type=int, default=DEFAULT_Y_ALT, help="Survey altitude (default: 160)")
    parser.add_argument(
        "-o", "--output",
        default=DEFAULT_OUT_PATH,
        help=f"Output markdown file path (default: {DEFAULT_OUT_PATH})"
    )
    parser.add_argument(
        "--qualification",
        default="PENDING_STAGE_0_QUALIFICATION",
        help="Qualification status label (default: PENDING_STAGE_0_QUALIFICATION)"
    )

    args = parser.parse_args(argv)
    content = generate_guide_content(
        center_x=args.cx,
        center_z=args.cz,
        y_alt=args.y_alt,
        qualification_status=args.qualification,
    )

    out_dir = os.path.dirname(args.output)
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)

    with open(args.output, "w", encoding="utf-8") as f:
        f.write(content)

    print(f"Generated {args.output} successfully.")


if __name__ == "__main__":
    main()
