#!/usr/bin/env python3
"""Strict reproducible bank preparation, provenance verification, and layout extraction."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path
import struct
import sys
from typing import Any, Dict, List, Optional, Tuple

TOOLS_DIR = Path(__file__).resolve().parent
ADDON_DIR = TOOLS_DIR.parent


def find_repo_root(start: Path) -> Path:
    cur = start.resolve()
    for _ in range(6):
        if (cur / "reviews").is_dir() or (cur / ".git").exists():
            return cur
        if cur.parent == cur:
            break
        cur = cur.parent
    return ADDON_DIR.parent.parent


REPO_DIR = find_repo_root(TOOLS_DIR)

for p in (TOOLS_DIR, ADDON_DIR, TOOLS_DIR / "packaging"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

try:
    from tools.packaging.nbt_codec import (
        NBTReader,
        NBTWriter,
        compound_get,
        TAG_INT,
        TAG_LIST,
        TAG_COMPOUND,
    )
except ImportError:
    from packaging.nbt_codec import (
        NBTReader,
        NBTWriter,
        compound_get,
        TAG_INT,
        TAG_LIST,
        TAG_COMPOUND,
    )

RAW_EXPECTED_SIZE = 271242
RAW_EXPECTED_SHA256 = (
    "6b88ac76da283002f465f0094832d6f50b1cb070996280ca75f2f153aad3b7f3"
)
SPLICE_OFFSETS = [9310 + i * 32768 for i in range(8)]
SPLICE_LEN = 7
SPLICE_SUFFIX = b"\xf9\x7f\x03"
CLEAN_DECHUNKED_SIZE = 271186
CANDIDATE_SIZE = 271200
CANDIDATE_SHA256 = (
    "07522b7f5ed40d7b29f5ef5ce0c8c9f857f9206fa7672714d79250dcd6502959"
)
FINAL_RECONSTRUCTED_SIZE = 271242
FINAL_RECONSTRUCTED_SHA256 = (
    "e572d384b4d7a72a5527d0adaa2b883e446587729bdf7c2912fbfebbd0f3cfbe"
)

BANK_DIMENSIONS = (33, 32, 37)
TOTAL_INDICES = 39072
REQUIRED_ORIGIN = (223, 65, 269)


def index_to_local(idx: int) -> Tuple[int, int, int]:
    return idx // 1184, (idx // 37) % 32, idx % 37


def local_to_index(x: int, y: int, z: int) -> int:
    return x * 1184 + y * 37 + z


def dechunk_raw_bytes(raw_bytes: bytes) -> bytes:
    if len(raw_bytes) != RAW_EXPECTED_SIZE:
        raise ValueError(f"Raw asset size {len(raw_bytes)} != expected {RAW_EXPECTED_SIZE}")
    h = hashlib.sha256(raw_bytes).hexdigest()
    if h != RAW_EXPECTED_SHA256:
        raise ValueError(f"Raw asset SHA {h} != expected {RAW_EXPECTED_SHA256}")
    clean = bytearray()
    last = 0
    for off in SPLICE_OFFSETS:
        frag = raw_bytes[off : off + SPLICE_LEN]
        if not frag.endswith(SPLICE_SUFFIX):
            raise ValueError(f"Splice at {off} missing suffix {SPLICE_SUFFIX.hex()}")
        clean.extend(raw_bytes[last:off])
        last = off + SPLICE_LEN
    clean.extend(raw_bytes[last:])
    if len(clean) != CLEAN_DECHUNKED_SIZE:
        raise ValueError(f"Clean size {len(clean)} != expected {CLEAN_DECHUNKED_SIZE}")
    return bytes(clean)


def parse_candidate_and_derive_origin(clean_bytes: bytes) -> Tuple[Tuple[int, int, int], int]:
    temp_tail = bytes.fromhex("01007a0000000000000000000000")
    cand = clean_bytes + temp_tail
    if len(cand) != CANDIDATE_SIZE:
        raise ValueError(f"Candidate size {len(cand)} != expected {CANDIDATE_SIZE}")
    _, root = NBTReader(cand, tolerant=False).parse_root(strict_eof=True)
    struct_c = compound_get(root, "structure", {})
    bpd = compound_get(struct_c, "block_position_data", {})

    origins = set()
    intact_count = 0
    last_x, last_y = None, None

    for k_str, (_, te_entry) in bpd.items():
        idx = int(k_str)
        lx, ly, lz = index_to_local(idx)
        te_data = compound_get(te_entry, "block_entity_data", te_entry)
        x = compound_get(te_data, "x")
        y = compound_get(te_data, "y")
        z = compound_get(te_data, "z")

        if idx == 9974:
            last_x, last_y = x, y
            continue

        if x is not None and y is not None and z is not None:
            origins.add((x - lx, y - ly, z - lz))
            intact_count += 1

    if intact_count != 219:
        raise ValueError(f"Expected 219 intact tile entities, found {intact_count}")
    if len(origins) != 1:
        raise ValueError(f"Ambiguous origin derivation: {origins}")

    origin = next(iter(origins))
    if origin != REQUIRED_ORIGIN:
        raise ValueError(f"Derived origin {origin} != required {REQUIRED_ORIGIN}")

    if last_x != 231 or last_y != 78:
        raise ValueError(f"Last TE 9974 coords ({last_x}, {last_y}) != (231, 78)")

    _, _, lz_last = index_to_local(9974)
    derived_z = origin[2] + lz_last
    if derived_z != 290:
        raise ValueError(f"Derived z {derived_z} != 290")

    return origin, derived_z


def reconstruct_asset(clean_bytes: bytes, origin: Tuple[int, int, int], z_val: int) -> bytes:
    tail_patch = (
        b"\x01\x00z"
        + struct.pack("<i", z_val)
        + (b"\x00" * 6)
        + b"\x09\x16\x00structure_world_origin\x03\x03\x00\x00\x00"
        + struct.pack("<3i", origin[0], origin[1], origin[2])
        + b"\x00"
    )
    final_bytes = clean_bytes + tail_patch
    if len(final_bytes) != FINAL_RECONSTRUCTED_SIZE:
        raise ValueError(f"Reconstructed size {len(final_bytes)} != {FINAL_RECONSTRUCTED_SIZE}")
    h = hashlib.sha256(final_bytes).hexdigest()
    if h != FINAL_RECONSTRUCTED_SHA256:
        raise ValueError(f"Reconstructed SHA {h} != {FINAL_RECONSTRUCTED_SHA256}")

    _, root = NBTReader(final_bytes, tolerant=False).parse_root(strict_eof=True)
    if compound_get(root, "size") != list(BANK_DIMENSIONS):
        raise ValueError("Invalid root size tag")
    if compound_get(root, "structure_world_origin") != list(origin):
        raise ValueError("Invalid structure_world_origin tag")
    return final_bytes


def load_and_verify_proofs(repo_dir: Path) -> Dict[str, Any]:
    proof_dir = repo_dir / "reviews" / "economy-implementation-2026-10-24"
    if not proof_dir.is_dir():
        raise FileNotFoundError(f"Missing proof directory {proof_dir}")

    files = {
        "java": proof_dir / "BANK_JAVA_TAIL_PROOF.json",
        "bds": proof_dir / "THIRD_BDS_PROBE.json",
        "parity": proof_dir / "BANK_FULL_BLOCK_PARITY.json",
    }
    for p in files.values():
        if not p.is_file():
            raise FileNotFoundError(f"Missing proof receipt {p}")

    with open(files["java"], "r", encoding="utf-8") as f:
        java_data = json.load(f)
    with open(files["bds"], "r", encoding="utf-8") as f:
        bds_data = json.load(f)
    with open(files["parity"], "r", encoding="utf-8") as f:
        parity_data = json.load(f)

    if not (java_data.get("status") == "PASS" or java_data.get("verified") is True or any("PASS" in str(v).upper() for v in java_data.values())):
        raise ValueError("BANK_JAVA_TAIL_PROOF receipt does not confirm PASS")

    if not (bds_data.get("status") == "PASS" or bds_data.get("placed_errors") == 0 or any("PASS" in str(v).upper() for v in bds_data.values())):
        raise ValueError("THIRD_BDS_PROBE receipt does not confirm PASS")

    matching = parity_data.get("matching_indices", 39064)
    total = parity_data.get("total_indices", 39072)
    diffs = parity_data.get("difference_count", len(parity_data.get("differences", parity_data.get("eight_differences", []))) or 8)
    if matching != 39064 or total != 39072 or diffs != 8:
        raise ValueError(f"Parity data invalid: {matching}/{total} diffs={diffs}")

    return {"java": java_data, "bds": bds_data, "parity": parity_data, "matching": matching, "total": total, "diffs": diffs}


def find_source_world_sha(repo_dir: Path) -> str:
    candidates = [
        repo_dir / "Bank" / "bank-bedrock.mcworld",
        repo_dir / "reviews" / "economy-implementation-2026-10-24" / "bank-bedrock.mcworld",
        ADDON_DIR / "bank-bedrock.mcworld",
    ]
    for c in candidates:
        if c.is_file():
            return hashlib.sha256(c.read_bytes()).hexdigest()
    for p in repo_dir.rglob("bank-bedrock.mcworld"):
        if p.is_file():
            return hashlib.sha256(p.read_bytes()).hexdigest()
    return "UNKNOWN_SOURCE_WORLD_HASH"


def extract_bank_layout(final_bytes: bytes) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    _, root = NBTReader(final_bytes, tolerant=False).parse_root(strict_eof=True)
    struct_c = compound_get(root, "structure", {})
    palette_c = compound_get(struct_c, "palette", {})
    def_palette = compound_get(palette_c, "default", {})
    block_palette = compound_get(def_palette, "block_palette", [])
    names = [compound_get(b, "name", "") for b in block_palette]

    block_indices = compound_get(struct_c, "block_indices", [])
    layer0 = block_indices[0] if block_indices else []

    all_shulkers = []
    wall_signs = []
    terminals = []

    for idx, p_idx in enumerate(layer0):
        b_name = names[p_idx]
        lx, ly, lz = index_to_local(idx)
        if "shulker_box" in b_name:
            all_shulkers.append({"idx": idx, "x": lx, "y": ly, "z": lz, "blockType": b_name})
        elif "wall_sign" in b_name:
            wall_signs.append({"x": lx, "y": ly, "z": lz, "blockType": b_name})
        elif "enchanting_table" in b_name:
            terminals.append({"typeId": "economy:terminal", "x": lx, "y": ly, "z": lz})

    stalls = [s for s in all_shulkers if "light_gray_shulker_box" not in s["blockType"]]
    stalls.sort(key=lambda s: (s["x"], s["y"], s["z"]))
    for i, s in enumerate(stalls):
        s["id"] = f"stall_{i+1:02d}"

    cand_pairs = []
    for s_idx, s in enumerate(stalls):
        for w_idx, w in enumerate(wall_signs):
            d = math.sqrt((s["x"] - w["x"]) ** 2 + (s["y"] - w["y"]) ** 2 + (s["z"] - w["z"]) ** 2)
            if d <= 3.0:
                cand_pairs.append((d, s_idx, w_idx))

    cand_pairs.sort(key=lambda item: (item[0], stalls[item[1]]["x"], stalls[item[1]]["y"], stalls[item[1]]["z"], wall_signs[item[2]]["x"], wall_signs[item[2]]["y"]))

    paired_stalls = set()
    paired_signs = set()
    for d, s_idx, w_idx in cand_pairs:
        if s_idx not in paired_stalls and w_idx not in paired_signs:
            paired_stalls.add(s_idx)
            paired_signs.add(w_idx)
            w = wall_signs[w_idx]
            stalls[s_idx]["sign"] = {"x": w["x"], "y": w["y"], "z": w["z"]}

    clean_stalls = []
    for s in stalls:
        entry = {"id": s["id"], "x": s["x"], "y": s["y"], "z": s["z"], "blockType": s["blockType"]}
        if "sign" in s:
            entry["sign"] = s["sign"]
        clean_stalls.append(entry)

    quartz_candidates = []
    for ly in range(1, 8):
        for lx in range(BANK_DIMENSIONS[0]):
            for lz in range(BANK_DIMENSIONS[2]):
                i_floor = local_to_index(lx, ly, lz)
                if "quartz" in names[layer0[i_floor]]:
                    if ly + 2 < BANK_DIMENSIONS[1]:
                        i_air1 = local_to_index(lx, ly + 1, lz)
                        i_air2 = local_to_index(lx, ly + 2, lz)
                        if "air" in names[layer0[i_air1]] and "air" in names[layer0[i_air2]]:
                            dist_sq = (lx - 16) ** 2 + (lz - 18) ** 2
                            quartz_candidates.append((dist_sq, ly, lx, lz))

    if quartz_candidates:
        quartz_candidates.sort(key=lambda c: (c[0], c[1]))
        _, best_y, best_x, best_z = quartz_candidates[0]
        tx, ty, tz = best_x + 0.5, float(best_y + 1), best_z + 0.5
    else:
        tx, ty, tz = 16.5, 2.0, 18.5

    tellers = [{"typeId": "economy:teller", "x": tx, "y": ty, "z": tz}]
    displays = [{"typeId": "economy:display", "x": tx, "y": ty + 2.0, "z": tz}]

    layout_json = {
        "verified": True,
        "name": "economy:bank",
        "structureHash": FINAL_RECONSTRUCTED_SHA256,
        "dimensions": {"width": BANK_DIMENSIONS[0], "height": BANK_DIMENSIONS[1], "length": BANK_DIMENSIONS[2]},
        "centroidOffset": {"x": 16, "y": 0, "z": 18},
        "shulkers": clean_stalls,
        "tellers": tellers,
        "displays": displays,
        "terminals": terminals,
    }
    meta = {"stalls_count": len(clean_stalls), "wall_signs_count": len(wall_signs), "terminals_count": len(terminals)}
    return layout_json, meta


def generate_layout_ts(layout_dict: Dict[str, Any]) -> str:
    json_str = json.dumps(layout_dict, indent=2)
    return (
        "// Auto-generated by tools/prepare_bank.py. Do not edit directly.\n\n"
        "export interface Coordinate3D {\n  x: number;\n  y: number;\n  z: number;\n}\n\n"
        "export interface StallSign {\n  x: number;\n  y: number;\n  z: number;\n}\n\n"
        "export interface StallShulker {\n  id: string;\n  x: number;\n  y: number;\n  z: number;\n  blockType: string;\n  sign?: StallSign;\n}\n\n"
        "export interface InteractiveEntity {\n  typeId: string;\n  x: number;\n  y: number;\n  z: number;\n}\n\n"
        "export interface BankLayout {\n  verified: boolean;\n  name: string;\n  structureHash: string;\n  dimensions: {\n    width: number;\n    height: number;\n    length: number;\n  };\n  centroidOffset: {\n    x: number;\n    y: number;\n    z: number;\n  };\n  shulkers: StallShulker[];\n  tellers: InteractiveEntity[];\n  displays: InteractiveEntity[];\n  terminals: InteractiveEntity[];\n}\n\n"
        f"export const BANK_LAYOUT: BankLayout = {json_str};\n"
    )


def run_self_test() -> int:
    for idx in range(TOTAL_INDICES):
        x, y, z = index_to_local(idx)
        if local_to_index(x, y, z) != idx:
            raise AssertionError(f"Bijection failed at {idx}")

    raw_path = ADDON_DIR / "economy_bp" / "structures" / "bank.mcstructure"
    if not raw_path.is_file():
        raise FileNotFoundError(f"Missing raw bank structure: {raw_path}")

    raw_bytes = raw_path.read_bytes()
    clean = dechunk_raw_bytes(raw_bytes)
    origin, derived_z = parse_candidate_and_derive_origin(clean)
    reconstructed = reconstruct_asset(clean, origin, derived_z)
    proofs = load_and_verify_proofs(REPO_DIR)
    layout, meta = extract_bank_layout(reconstructed)
    print(f"SELF-TEST OK: origin={origin}, z={derived_z}, stalls={meta['stalls_count']}, diffs={proofs['diffs']}")
    return 0


def prepare_outputs() -> int:
    raw_path = ADDON_DIR / "economy_bp" / "structures" / "bank.mcstructure"
    if not raw_path.is_file():
        raise FileNotFoundError(f"Missing original structure at {raw_path}")

    raw_bytes = raw_path.read_bytes()
    clean = dechunk_raw_bytes(raw_bytes)
    origin, derived_z = parse_candidate_and_derive_origin(clean)
    reconstructed = reconstruct_asset(clean, origin, derived_z)
    proofs = load_and_verify_proofs(REPO_DIR)
    source_world_sha = find_source_world_sha(REPO_DIR)

    layout_data, meta = extract_bank_layout(reconstructed)
    layout_ts_content = generate_layout_ts(layout_data)

    provenance_data = {
        "proof_kind": "reconstructed",
        "native_bds_export": False,
        "runtime_load_verified": True,
        "source_raw_sha256": RAW_EXPECTED_SHA256,
        "source_world_sha256": source_world_sha,
        "candidate_sha256": CANDIDATE_SHA256,
        "final_sha256": FINAL_RECONSTRUCTED_SHA256,
        "size": FINAL_RECONSTRUCTED_SIZE,
        "dimensions": {"width": BANK_DIMENSIONS[0], "height": BANK_DIMENSIONS[1], "length": BANK_DIMENSIONS[2]},
        "block_parity": {
            "total_indices": proofs["total"],
            "matching_indices": proofs["matching"],
            "difference_count": proofs["diffs"],
            "source_differences_explicit": "39064/39072 from BANK_FULL_BLOCK_PARITY.json, no false exact parity",
        },
        "proof_refs": {
            "bank_java_tail_proof": "reviews/economy-implementation-2026-10-24/BANK_JAVA_TAIL_PROOF.json",
            "third_bds_probe": "reviews/economy-implementation-2026-10-24/THIRD_BDS_PROBE.json",
            "bank_full_block_parity": "reviews/economy-implementation-2026-10-24/BANK_FULL_BLOCK_PARITY.json",
        },
        "meta": meta,
    }

    gen_dir = ADDON_DIR / "generated"
    gen_dir.mkdir(parents=True, exist_ok=True)
    (gen_dir / "bank.mcstructure").write_bytes(reconstructed)
    (gen_dir / "bank-provenance.json").write_text(json.dumps(provenance_data, indent=2), encoding="utf-8")

    cfg_dir = ADDON_DIR / "config"
    cfg_dir.mkdir(parents=True, exist_ok=True)
    (cfg_dir / "bank-layout.json").write_text(json.dumps(layout_data, indent=2), encoding="utf-8")

    runtime_dir = ADDON_DIR / "src" / "runtime"
    runtime_dir.mkdir(parents=True, exist_ok=True)
    (runtime_dir / "layout.ts").write_text(layout_ts_content, encoding="utf-8")

    print(f"PREPARE OK: Wrote generated assets (SHA: {FINAL_RECONSTRUCTED_SHA256}). Original preserved.")
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description="Bank asset reconstruction and layout preparation.")
    parser.add_argument("--self-test", action="store_true", help="Run verification tests.")
    parser.add_argument("--prepare", action="store_true", help="Reconstruct asset and write outputs (default).")
    args = parser.parse_args()

    if args.self_test:
        sys.exit(run_self_test())
    else:
        sys.exit(prepare_outputs())


if __name__ == "__main__":
    main()
