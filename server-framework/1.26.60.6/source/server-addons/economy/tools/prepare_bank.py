#!/usr/bin/env python3
"""Strict reproducible bank preparation, provenance verification, and layout extraction."""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import sys
from typing import Any, Dict, List, Optional, Tuple

TOOLS_DIR = Path(__file__).resolve().parent


def find_repo_root(start: Path) -> Path:
    cur = start.resolve()
    for _ in range(8):
        if (cur / "reviews").is_dir() or (cur / ".git").exists() or (cur / "server-addons").is_dir():
            return cur
        if cur.parent == cur:
            break
        cur = cur.parent
    return start.resolve().parent.parent.parent


REPO_DIR = find_repo_root(TOOLS_DIR)


def find_addon_dir(tools_dir: Path, repo_dir: Path) -> Path:
    candidates = [
        tools_dir.parent,
        repo_dir / "server-addons" / "economy",
        tools_dir / "server-addons" / "economy",
    ]
    for c in candidates:
        if (c / "economy_bp").is_dir():
            return c
    return tools_dir.parent


ADDON_DIR = find_addon_dir(TOOLS_DIR, REPO_DIR)


def _load_nbt_codec() -> Any:
    candidates = [
        TOOLS_DIR / "packaging" / "nbt_codec.py",
        ADDON_DIR / "tools" / "packaging" / "nbt_codec.py",
        REPO_DIR / "server-addons" / "economy" / "tools" / "packaging" / "nbt_codec.py",
        REPO_DIR / "tools" / "packaging" / "nbt_codec.py",
    ]
    codec_path = None
    for c in candidates:
        if c.is_file():
            codec_path = c.resolve()
            break
    if codec_path is None:
        for p in REPO_DIR.rglob("nbt_codec.py"):
            if p.is_file():
                codec_path = p.resolve()
                break
    if codec_path is None:
        raise ImportError("Cannot locate nbt_codec.py")

    spec = importlib.util.spec_from_file_location("economy_nbt_codec", str(codec_path))
    if spec is None or spec.loader is None:
        raise ImportError(f"Cannot load spec from {codec_path}")
    mod = importlib.util.module_from_spec(spec)
    sys.modules["economy_nbt_codec"] = mod
    spec.loader.exec_module(mod)
    return mod


_codec = _load_nbt_codec()
NBTReader = _codec.NBTReader
NBTWriter = _codec.NBTWriter
compound_get = _codec.compound_get
TAG_INT = _codec.TAG_INT
TAG_LIST = _codec.TAG_LIST
TAG_COMPOUND = _codec.TAG_COMPOUND

RAW_EXPECTED_SIZE = 271242
RAW_EXPECTED_SHA256 = (
    "6b88ac76da283002f465f0094832d6f50b1cb070996280ca75f2f153aad3b7f3"
)
SPLICE_OFFSETS = [9310 + i * 32768 for i in range(8)]
SPLICE_LEN = 7
SPLICE_SUFFIX = bytes([0xF9, 0x7F, 0x03])
CLEAN_DECHUNKED_SIZE = 271186

PROVEN_TAIL_14 = b"\x01\x00z" + (290).to_bytes(4, "little", signed=True) + b"\x00" * 7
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


def unwrap_list_payload(val: Any) -> list:
    if isinstance(val, tuple) and len(val) == 2 and isinstance(val[1], list):
        return val[1]
    if isinstance(val, list):
        return val
    return []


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


def parse_candidate_and_derive_origin(clean_bytes: bytes) -> Tuple[bytes, Tuple[int, int, int], int]:
    cand = clean_bytes + PROVEN_TAIL_14
    if len(cand) != CANDIDATE_SIZE:
        raise ValueError(f"Candidate size {len(cand)} != expected {CANDIDATE_SIZE}")
    cand_sha = hashlib.sha256(cand).hexdigest()
    if cand_sha != CANDIDATE_SHA256:
        raise ValueError(f"Candidate SHA {cand_sha} != expected {CANDIDATE_SHA256}")

    _, root = NBTReader(cand, tolerant=False).parse_root(strict_eof=True)
    struct_c = compound_get(root, "structure", {})
    palette_c = compound_get(struct_c, "palette", {})
    def_palette = compound_get(palette_c, "default", {})
    bpd = compound_get(def_palette, "block_position_data", {})

    origins = set()
    intact_count = 0
    last_x, last_y = None, None

    for k_str, te_tag in bpd.items():
        te_entry = te_tag[1] if isinstance(te_tag, tuple) else te_tag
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

    return cand, origin, derived_z


def reconstruct_asset(cand_bytes: bytes, origin: Tuple[int, int, int]) -> bytes:
    root_name, root = NBTReader(cand_bytes, tolerant=False).parse_root(strict_eof=True)
    root["structure_world_origin"] = (TAG_LIST, (TAG_INT, [origin[0], origin[1], origin[2]]))

    final_bytes = NBTWriter().to_bytes(root_name, root)
    if len(final_bytes) != FINAL_RECONSTRUCTED_SIZE:
        raise ValueError(f"Reconstructed size {len(final_bytes)} != {FINAL_RECONSTRUCTED_SIZE}")
    h = hashlib.sha256(final_bytes).hexdigest()
    if h != FINAL_RECONSTRUCTED_SHA256:
        raise ValueError(f"Reconstructed SHA {h} != {FINAL_RECONSTRUCTED_SHA256}")

    _, verify_root = NBTReader(final_bytes, tolerant=False).parse_root(strict_eof=True)
    size_tag = compound_get(verify_root, "size")
    if unwrap_list_payload(size_tag) != list(BANK_DIMENSIONS):
        raise ValueError("Invalid root size tag")
    origin_tag = compound_get(verify_root, "structure_world_origin")
    if unwrap_list_payload(origin_tag) != list(origin):
        raise ValueError("Invalid structure_world_origin tag")

    return final_bytes


def load_and_verify_proofs(repo_dir: Path) -> Dict[str, Any]:
    proof_dir = repo_dir / "reviews" / "economy-implementation-2026-10-24"
    if not proof_dir.is_dir():
        raise FileNotFoundError(f"Missing proof directory {proof_dir}")

    proof_paths = {
        "java": proof_dir / "BANK_JAVA_TAIL_PROOF.json",
        "bds": proof_dir / "THIRD_BDS_PROBE.json",
        "parity": proof_dir / "BANK_FULL_BLOCK_PARITY.json",
    }
    for p in proof_paths.values():
        if not p.is_file():
            raise FileNotFoundError(f"Missing proof receipt {p}")

    def load_wrapper(p: Path) -> Tuple[Dict[str, Any], Dict[str, Any]]:
        with open(p, "r", encoding="utf-8") as f:
            wrapper = json.load(f)
        if wrapper.get("exit_code") != 0:
            raise ValueError(f"Proof wrapper {p.name} exit_code != 0: {wrapper.get('exit_code')}")
        stdout_raw = wrapper.get("stdout", "")
        if isinstance(stdout_raw, str):
            stdout_data = json.loads(stdout_raw)
        elif isinstance(stdout_raw, dict):
            stdout_data = stdout_raw
        else:
            raise ValueError(f"Unexpected stdout type in {p.name}: {type(stdout_raw)}")
        return wrapper, stdout_data

    # 1. Validate Java Tail Proof
    java_wrapper, java_stdout = load_wrapper(proof_paths["java"])
    if java_stdout.get("status") != "PASS":
        raise ValueError(f"Java proof status != PASS: {java_stdout.get('status')}")
    if java_stdout.get("target") != [231, 78, 290]:
        raise ValueError(f"Java proof target != [231, 78, 290]: {java_stdout.get('target')}")
    matches = java_stdout.get("matches", [])
    if not any(isinstance(m, dict) and m.get("position") == [231, 78, 290] and m.get("id") == "minecraft:shulker_box" for m in matches):
        raise ValueError("Java proof matches missing target position [231, 78, 290]")

    # 2. Validate BDS Probe
    bds_wrapper, bds_stdout = load_wrapper(proof_paths["bds"])
    if bds_stdout.get("status") != "PASS":
        raise ValueError(f"BDS probe status != PASS: {bds_stdout.get('status')}")
    if bds_stdout.get("errors") != []:
        raise ValueError(f"BDS probe errors not empty: {bds_stdout.get('errors')}")
    receipt = bds_stdout.get("receipt", {})
    if receipt.get("errors") != []:
        raise ValueError(f"BDS probe receipt errors not empty: {receipt.get('errors')}")
    sm = receipt.get("structure_manager", {})
    if sm.get("bankFound") is not True:
        raise ValueError("BDS receipt bankFound is not True")
    if sm.get("sizeVerified") is not True:
        raise ValueError("BDS receipt sizeVerified is not True")
    if sm.get("size") != {"x": 33, "y": 32, "z": 37}:
        raise ValueError(f"BDS receipt size != 33x32x37: {sm.get('size')}")
    if sm.get("placement_status") != "placed":
        raise ValueError(f"BDS receipt placement_status != placed: {sm.get('placement_status')}")

    # 3. Validate Parity Probe
    parity_wrapper, parity_stdout = load_wrapper(proof_paths["parity"])
    if parity_stdout.get("status") != "FAIL":
        raise ValueError(f"Parity probe status != FAIL (expected FAIL): {parity_stdout.get('status')}")
    checked = parity_stdout.get("checked")
    matched = parity_stdout.get("matched")
    unknown = parity_stdout.get("unknown_count")
    if checked != 39072 or matched != 39064 or unknown != 0:
        raise ValueError(f"Parity counts invalid: checked={checked}, matched={matched}, unknown={unknown}")

    mismatches = parity_stdout.get("mismatches_sample", [])
    if len(mismatches) != 8:
        raise ValueError(f"Parity mismatches_sample length {len(mismatches)} != 8")

    return {
        "java_wrapper": java_wrapper,
        "java": java_stdout,
        "bds_wrapper": bds_wrapper,
        "bds": bds_stdout,
        "parity_wrapper": parity_wrapper,
        "parity": parity_stdout,
        "total": checked,
        "matching": matched,
        "diffs": len(mismatches),
        "mismatches": mismatches,
    }


def find_source_world_sha(repo_dir: Path) -> str:
    candidates = [
        repo_dir / "Bank" / "bank-bedrock.mcworld",
        repo_dir / "reviews" / "economy-implementation-2026-10-24" / "bank-bedrock.mcworld",
        ADDON_DIR / "bank-bedrock.mcworld",
        TOOLS_DIR / "bank-bedrock.mcworld",
    ]
    for c in candidates:
        if c.is_file():
            return hashlib.sha256(c.read_bytes()).hexdigest()
    for p in repo_dir.rglob("bank-bedrock.mcworld"):
        if p.is_file():
            return hashlib.sha256(p.read_bytes()).hexdigest()
    raise FileNotFoundError("Missing bank-bedrock.mcworld: actual source world hash is mandatory")


def extract_bank_layout(final_bytes: bytes) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    _, root = NBTReader(final_bytes, tolerant=False).parse_root(strict_eof=True)
    struct_c = compound_get(root, "structure", {})
    palette_c = compound_get(struct_c, "palette", {})
    def_palette = compound_get(palette_c, "default", {})

    raw_block_palette = compound_get(def_palette, "block_palette", [])
    block_palette = unwrap_list_payload(raw_block_palette)

    names = []
    for b in block_palette:
        b_c = b[1] if isinstance(b, tuple) else b
        names.append(compound_get(b_c, "name", ""))

    raw_block_indices = compound_get(struct_c, "block_indices", [])
    block_indices = unwrap_list_payload(raw_block_indices)
    layer0_raw = block_indices[0] if block_indices else []
    layer0 = unwrap_list_payload(layer0_raw)

    if len(layer0) != TOTAL_INDICES:
        raise ValueError(f"Block indices count {len(layer0)} != expected {TOTAL_INDICES}")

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
            terminals.append({"typeId": "minecraft:enchanting_table", "x": lx, "y": ly, "z": lz})

    stalls = [s for s in all_shulkers if "light_gray_shulker_box" not in s["blockType"]]
    vault_shulkers = [s for s in all_shulkers if "light_gray_shulker_box" in s["blockType"]]

    if len(vault_shulkers) != 1:
        raise ValueError(f"Expected exactly 1 vault shulker box, found {len(vault_shulkers)}")
    if len(stalls) != 69:
        raise ValueError(f"Expected 69 shop shulkers, found {len(stalls)}")
    if len(wall_signs) != 70:
        raise ValueError(f"Expected 70 wall signs, found {len(wall_signs)}")
    if len(terminals) != 1:
        raise ValueError(f"Expected 1 enchanting table terminal, found {len(terminals)}")

    stalls.sort(key=lambda s: (s["x"], s["y"], s["z"]))
    for i, s in enumerate(stalls):
        s["id"] = f"stall_{i+1:02d}"

    cand_pairs = []
    for s_idx, s in enumerate(stalls):
        for w_idx, w in enumerate(wall_signs):
            d = math.sqrt((s["x"] - w["x"]) ** 2 + (s["y"] - w["y"]) ** 2 + (s["z"] - w["z"]) ** 2)
            if d <= 3.0:
                cand_pairs.append((d, s_idx, w_idx))

    cand_pairs.sort(
        key=lambda item: (
            round(item[0], 6),
            stalls[item[1]]["x"],
            stalls[item[1]]["y"],
            stalls[item[1]]["z"],
            wall_signs[item[2]]["x"],
            wall_signs[item[2]]["y"],
            wall_signs[item[2]]["z"],
        )
    )

    paired_stalls = set()
    paired_signs = set()
    for d, s_idx, w_idx in cand_pairs:
        if s_idx not in paired_stalls and w_idx not in paired_signs:
            paired_stalls.add(s_idx)
            paired_signs.add(w_idx)
            w = wall_signs[w_idx]
            stalls[s_idx]["sign"] = {
                "x": w["x"],
                "y": w["y"],
                "z": w["z"],
                "distance": round(d, 4),
            }

    clean_stalls = []
    for s in stalls:
        entry = {
            "id": s["id"],
            "x": s["x"],
            "y": s["y"],
            "z": s["z"],
            "blockType": s["blockType"],
        }
        if "sign" in s:
            entry["sign"] = s["sign"]
        clean_stalls.append(entry)

    unpaired_signs = [
        {"x": w["x"], "y": w["y"], "z": w["z"], "blockType": w["blockType"]}
        for w_idx, w in enumerate(wall_signs)
        if w_idx not in paired_signs
    ]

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

    if not quartz_candidates:
        raise ValueError("No valid quartz floor with 2 air blocks clear found for teller position; refusing fallback")

    quartz_candidates.sort(key=lambda c: (c[0], c[1]))
    _, best_y, best_x, best_z = quartz_candidates[0]
    tx, ty, tz = best_x + 0.5, float(best_y + 1), best_z + 0.5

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
    meta = {
        "stalls_count": len(clean_stalls),
        "paired_stalls_count": len(paired_stalls),
        "wall_signs_count": len(wall_signs),
        "unpaired_wall_signs_count": len(unpaired_signs),
        "unpaired_wall_signs": unpaired_signs,
        "vault_shulkers_count": len(vault_shulkers),
        "terminals_count": len(terminals),
        "teller_position": {"x": tx, "y": ty, "z": tz},
    }
    from layout_overlay import apply_retail_overlay
    apply_retail_overlay(layout_json, meta, root)
    return layout_json, meta


def generate_layout_ts(layout_dict: Dict[str, Any]) -> str:
    json_str = json.dumps(layout_dict, indent=2)
    return (
        "// Auto-generated by tools/prepare_bank.py. Do not edit directly.\n\n"
        "export interface Coordinate3D {\n  x: number;\n  y: number;\n  z: number;\n}\n\n"
        "export interface StallSign {\n  x: number;\n  y: number;\n  z: number;\n  distance?: number;\n}\n\n"
        "export interface StallShulker {\n  id: string;\n  x: number;\n  y: number;\n  z: number;\n  blockType: string;\n  sign?: StallSign;\n}\n\n"
        "export interface InteractiveEntity {\n  typeId: string;\n  x: number;\n  y: number;\n  z: number;\n}\n\n"
        "export interface BankLayout {\n  enforceStateBinding?: boolean;\n  sourceStructureHash?: string;\n  registrationAnchors?: { x: number; y: number; z: number; typeId: string }[];\n  layoutVersion?: number;\n  staffMinY?: number;\n  storagePairs?: import('./bank_storage.js').StoragePairSpec[];\n  verified: boolean;\n  name: string;\n  structureHash: string;\n  dimensions: {\n    width: number;\n    height: number;\n    length: number;\n  };\n  centroidOffset: {\n    x: number;\n    y: number;\n    z: number;\n  };\n  shulkers: StallShulker[];\n  tellers: InteractiveEntity[];\n  displays: InteractiveEntity[];\n  terminals: InteractiveEntity[];\n  overlay?: { x: number; y: number; z: number; typeId: string; states?: Record<string, string | number | boolean> }[];\n}\n\n"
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
    cand_bytes, origin, derived_z = parse_candidate_and_derive_origin(clean)
    reconstructed = reconstruct_asset(cand_bytes, origin)
    proofs = load_and_verify_proofs(REPO_DIR)
    source_world_sha = find_source_world_sha(REPO_DIR)
    layout, meta = extract_bank_layout(reconstructed)
    print(
        f"SELF-TEST OK: origin={origin}, z={derived_z}, stalls={meta['stalls_count']}, "
        f"signs={meta['wall_signs_count']}, diffs={proofs['diffs']}, world_sha={source_world_sha[:8]}"
    )
    return 0


def prepare_outputs() -> int:
    raw_path = ADDON_DIR / "economy_bp" / "structures" / "bank.mcstructure"
    if not raw_path.is_file():
        raise FileNotFoundError(f"Missing original structure at {raw_path}")

    raw_bytes = raw_path.read_bytes()
    clean = dechunk_raw_bytes(raw_bytes)
    cand_bytes, origin, derived_z = parse_candidate_and_derive_origin(clean)
    reconstructed = reconstruct_asset(cand_bytes, origin)
    proofs = load_and_verify_proofs(REPO_DIR)
    source_world_sha = find_source_world_sha(REPO_DIR)

    layout_data, meta = extract_bank_layout(reconstructed)
    sys.path.insert(0, str(TOOLS_DIR / "packaging"))
    from bank_template import (build_empty_template, registration_anchors,
                                         companion_manifest, json_bytes, sha)
    from runtime_bank_design import build_runtime_template, TELLERS, TERMINALS, write_screen_layout
    empty_template, sanitization = build_runtime_template(reconstructed)
    write_screen_layout(ADDON_DIR/'src/runtime/bank_screens_layout.ts')
    layout_data['tellers'] = TELLERS
    layout_data['terminals'] = TERMINALS
    layout_data['displays'] = []
    layout_data['enforceStateBinding'] = True
    empty_root = NBTReader(empty_template).parse_root()[1]
    layout_data['sourceStructureHash'] = layout_data['structureHash']
    layout_data['structureHash'] = sha(empty_template)
    layout_data['name'] = 'economy:bank_empty'
    layout_data['registrationAnchors'] = registration_anchors(empty_root)
    manifest = companion_manifest(layout_data, empty_template, sanitization, meta['storage_geometry'])
    layout_ts_content = generate_layout_ts(layout_data)

    provenance_data = {
        "proof_kind": "reconstructed",
        "native_bds_export": False,
        "runtime_load_verified": True,
        "geometry_verified": True,
        "intact_prefix_preserved": True,
        "source_raw_sha256": RAW_EXPECTED_SHA256,
        "source_world_sha256": source_world_sha,
        "candidate_sha256": FINAL_RECONSTRUCTED_SHA256,
        "intermediate_candidate_sha256": CANDIDATE_SHA256,
        "final_sha256": FINAL_RECONSTRUCTED_SHA256,
        "size": FINAL_RECONSTRUCTED_SIZE,
        "dimensions": list(BANK_DIMENSIONS),
        "block_parity": {
            "status": "FAIL",
            "total_indices": proofs["total"],
            "matching_indices": proofs["matching"],
            "difference_count": proofs["diffs"],
            "unknown_count": 0,
            "differences": proofs["mismatches"],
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
    (gen_dir / "bank-empty.mcstructure").write_bytes(empty_template)
    (gen_dir / "bank-empty-manifest.json").write_bytes(json_bytes(manifest))
    (gen_dir / "bank-provenance.json").write_text(json.dumps(provenance_data, indent=2), encoding="utf-8")

    cfg_dir = ADDON_DIR / "config"
    cfg_dir.mkdir(parents=True, exist_ok=True)
    (cfg_dir / "bank-layout.json").write_bytes(json_bytes(layout_data))

    runtime_dir = ADDON_DIR / "src" / "runtime"
    runtime_dir.mkdir(parents=True, exist_ok=True)
    (runtime_dir / "layout.ts").write_text(layout_ts_content, encoding="utf-8")

    print(f"PREPARE OK: Wrote generated assets (SHA: {FINAL_RECONSTRUCTED_SHA256}). Original preserved.")
    return 0


def prepare_remodeled_outputs() -> int:
    raw_path = ADDON_DIR / "economy_bp" / "structures" / "bank.mcstructure"
    if not raw_path.is_file():
        raise FileNotFoundError(f"Missing original structure at {raw_path}")

    raw_bytes = raw_path.read_bytes()
    clean = dechunk_raw_bytes(raw_bytes)
    cand_bytes, origin, derived_z = parse_candidate_and_derive_origin(clean)
    reconstructed = reconstruct_asset(cand_bytes, origin)
    proofs = load_and_verify_proofs(REPO_DIR)
    source_world_sha = find_source_world_sha(REPO_DIR)

    sys.path.insert(0, str(TOOLS_DIR / "packaging"))
    from bank_template import (
        build_empty_template,
        build_remodeled_candidate,
        companion_remodeled_manifest,
        json_bytes,
        sha,
    )

    empty_template, _ = build_empty_template(reconstructed)
    candidate_bytes, candidate_receipt = build_remodeled_candidate(reconstructed)
    manifest = companion_remodeled_manifest(
        candidate_bytes,
        empty_template=empty_template,
        canonical=reconstructed,
        remodel_receipt=candidate_receipt["remodel"],
    )

    gen_dir = ADDON_DIR / "generated"
    gen_dir.mkdir(parents=True, exist_ok=True)
    (gen_dir / "bank-runtime-remodeled.mcstructure").write_bytes(candidate_bytes)
    (gen_dir / "bank-runtime-remodeled-manifest.json").write_bytes(json_bytes(manifest))

    print(
        f"PREPARE-REMODELED OK: Wrote candidate assets (SHA: {candidate_receipt['candidateSha256']}). "
        f"Status: native-unqualified."
    )
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description="Bank asset reconstruction and layout preparation.")
    parser.add_argument("--self-test", action="store_true", help="Run verification tests.")
    parser.add_argument("--prepare", action="store_true", help="Reconstruct asset and write outputs (default).")
    parser.add_argument(
        "--prepare-remodeled",
        action="store_true",
        help="Reconstruct raw source, proofs, and build remodeled candidate.",
    )
    args = parser.parse_args()

    if args.self_test:
        sys.exit(run_self_test())
    elif args.prepare_remodeled:
        sys.exit(prepare_remodeled_outputs())
    else:
        sys.exit(prepare_outputs())


if __name__ == "__main__":
    main()
