#!/usr/bin/env python3
"""Adversarial and behavioral qualification tests for bank, map monument, and gazebo geometry."""

from __future__ import annotations

import copy
import hashlib
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[4]
ADDON = ROOT / "server-addons" / "economy"
sys.path.insert(0, str(ADDON / "tools"))

import qualification_geometry as qg


class TestBankGeometryReconstructionAndProofs(unittest.TestCase):
    """Test in-memory bank reconstruction and exact hash matching without touching original."""

    @classmethod
    def setUpClass(cls):
        cls.reconstructed_bytes, cls.root = qg.load_reconstructed_bank_in_memory()
        cls.struct = qg.BankStructure(cls.root)
        cls.base_60 = qg.load_unchanged_60_stall_pairs()
        cls.combined_80, cls.report_80 = qg.find_80_pair_witness(
            cls.struct, cls.base_60, target_job_pairs=20, search_budget_seeds=qg.SEARCH_RANDOM_SEEDS
        )

    def test_reconstruction_hashes(self):
        reconstructed_sha = hashlib.sha256(self.reconstructed_bytes).hexdigest()
        self.assertEqual(reconstructed_sha, qg.REQUIRED_RECONSTRUCTED_SHA256)
        self.assertEqual(len(self.reconstructed_bytes), 271242)
        raw_path = ADDON / "economy_bp" / "structures" / "bank.mcstructure"
        raw_sha = hashlib.sha256(raw_path.read_bytes()).hexdigest()
        self.assertEqual(raw_sha, qg.RAW_EXPECTED_SHA256)


























































    def test_unchanged_60_stall_pairs(self):
        self.assertEqual(len(self.base_60), 60)
        res = qg.verify_storage_pairs(self.struct, self.base_60, expected_stalls=20)
        self.assertTrue(res["verified"])
        self.assertEqual(res["totalPairs"], 60)
        self.assertEqual(res["distinctUnits"], 60)
        self.assertEqual(res["distinctRetailStalls"], 20)
        self.assertEqual(res["distinctJobOwners"], 0)
        self.assertEqual(res["distinctStalls"], 20)
        self.assertTrue(res["landingReachabilityProven"])
        self.assertFalse(res["stairSlopesFractionalModeled"])
        self.assertTrue(res["nativeRoutePending"])
        # 48 on floor 13, 12 on floor 20
        self.assertEqual(res["floorCounts"], {13: 48, 20: 12})

    def test_find_80_pair_witness(self):
        self.assertTrue(self.report_80["preservesBase60"])
        self.assertEqual(self.report_80["achievedJobPairs"], 20)
        self.assertEqual(self.report_80["totalPairs"], 80)
        self.assertEqual(len(self.combined_80), 80)

        # Verify floor distribution: 48 stall + 10 job = 58 on y=13; 12 stall + 10 job = 22 on y=20
        dist = self.report_80["floorDistribution"]
        self.assertEqual(dist["combinedPairs"], {13: 58, 20: 22})
        self.assertEqual(dist["jobPairs"], {13: 10, 20: 10})

        # Independent verification of all 80 pairs
        ver = qg.verify_storage_pairs(self.struct, self.combined_80, expected_stalls=20)
        self.assertTrue(ver["verified"])
        self.assertEqual(ver["totalPairs"], 80)
        self.assertEqual(ver["distinctUnits"], 80)
        self.assertEqual(ver["distinctRetailStalls"], 20)
        self.assertEqual(ver["distinctJobOwners"], 20)
        self.assertEqual(ver["distinctStalls"], 40)
        self.assertTrue(ver["landingReachabilityProven"])
        self.assertFalse(ver["stairSlopesFractionalModeled"])
        self.assertTrue(ver["nativeRoutePending"])


class TestAdversarialGeometryBehavior(unittest.TestCase):
    """Adversarial negative behavioral tests verifying strict rejection of invalid placements."""

    @classmethod
    def setUpClass(cls):
        _, cls.root = qg.load_reconstructed_bank_in_memory()
        cls.struct = qg.BankStructure(cls.root)
        cls.base_60 = qg.load_unchanged_60_stall_pairs()
        cls.combined_80, _ = qg.find_80_pair_witness(cls.struct, cls.base_60)

    def test_adversarial_invalid_overlap(self):
        """Placing a pair overlapping an existing chest must be rejected."""
        mutated = copy.deepcopy(self.base_60)
        dup = copy.deepcopy(mutated[0])
        dup["unitId"] = "duplicate_unit"
        dup["stallId"] = "duplicate_stall"
        mutated.append(dup)

        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(self.struct, mutated)
        self.assertIn("overlaps existing unit", str(ctx.exception))

    def test_adversarial_accidental_joining(self):
        """Placing a pair touching another chest without a 1-block gap must be rejected."""
        mutated = copy.deepcopy(self.base_60)
        found = False
        for ref in self.base_60:
            ra = qg.point_from_dict(ref["a"])
            floor_y = ra[1]
            fn = self.struct.floor_nodes(floor_y)
            for n in qg.neighbours(ra):
                if n in fn and n not in [qg.point_from_dict(ref["a"]), qg.point_from_dict(ref["b"])]:
                    for n2 in qg.neighbours(n):
                        if n2 in fn and n2 != ra:
                            delta = (n2[0] - n[0], n2[1] - n[1], n2[2] - n[2])
                            for facing, front in qg.FACING_OFFSETS.items():
                                if delta[0] * front[0] + delta[2] * front[2] == 0:
                                    fronts = [
                                        (n[0] + front[0], n[1] + front[1], n[2] + front[2]),
                                        (n2[0] + front[0], n2[1] + front[1], n2[2] + front[2]),
                                    ]
                                    if all(f in fn for f in fronts):
                                        bad_pair = {
                                            "a": qg.dict_from_point(n),
                                            "b": qg.dict_from_point(n2),
                                            "facing": facing,
                                            "approach": qg.dict_from_point(fronts[0]),
                                            "stallId": "bad_stall",
                                            "unitId": "bad_unit_joining",
                                        }
                                        mutated.append(bad_pair)
                                        found = True
                                        break
                                if found:
                                    break
                        if found:
                            break
                if found:
                    break
            if found:
                break

        self.assertTrue(found, "Could not find validly supported adjacent cell touching existing pair")
        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(self.struct, mutated)
        err = str(ctx.exception)
        self.assertTrue(
            "accidentally joins adjacent unit" in err or "overlaps existing unit" in err,
            f"Unexpected error: {err}",
        )

    def test_adversarial_obstructed_lid(self):
        """Chest positioned where y+1 is not clear air must be rejected."""
        mutated = copy.deepcopy(self.base_60)
        bad_pair = {
            "a": {"x": 0, "y": 13, "z": 5},
            "b": {"x": 0, "y": 13, "z": 6},
            "facing": 5,
            "approach": {"x": 1, "y": 13, "z": 5},
            "stallId": "bad_stall",
            "unitId": "bad_unit_lid",
        }
        mutated.append(bad_pair)
        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(self.struct, mutated)
        self.assertIn("not on supported floor with clear lid", str(ctx.exception))

    def test_adversarial_unsupported_floor(self):
        """Chest placed over void/air instead of solid quartz/iron must be rejected."""
        mutated = copy.deepcopy(self.base_60)
        found_void = False
        for x in range(2, 30):
            for z in range(2, 30):
                if self.struct.at(x, 12, z) == "minecraft:air" and self.struct.at(x, 12, z + 1) == "minecraft:air":
                    bad_pair = {
                        "a": {"x": x, "y": 13, "z": z},
                        "b": {"x": x, "y": 13, "z": z + 1},
                        "facing": 5,  # East, front is (x+1, 13, z)
                        "approach": {"x": x + 1, "y": 13, "z": z},
                        "stallId": "void_stall",
                        "unitId": "void_unit",
                    }
                    mutated.append(bad_pair)
                    found_void = True
                    break
            if found_void:
                break

        self.assertTrue(found_void, "Could not find void coordinate on floor 13")
        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(self.struct, mutated)
        self.assertIn("not on supported floor with clear lid", str(ctx.exception))

    def test_adversarial_invalid_facing_and_alignment(self):
        """Chest halves parallel to facing or diagonal must be rejected."""
        mutated = copy.deepcopy(self.base_60)
        bad_pair = {
            "a": {"x": 20, "y": 13, "z": 10},
            "b": {"x": 20, "y": 13, "z": 11},  # delta is (0, 0, 1) parallel to facing 2
            "facing": 2,
            "approach": {"x": 20, "y": 13, "z": 9},
            "stallId": "bad_stall",
            "unitId": "bad_unit_parallel",
        }
        mutated.append(bad_pair)
        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(self.struct, mutated)
        self.assertIn("halves not perpendicular to facing", str(ctx.exception))

    def test_adversarial_diagonal_halves(self):
        """Chest halves placed diagonally must be rejected."""
        mutated = copy.deepcopy(self.base_60)
        bad_pair = {
            "a": {"x": 20, "y": 13, "z": 10},
            "b": {"x": 21, "y": 13, "z": 11},  # diagonal: |dx|+|dz| = 2
            "facing": 2,
            "approach": {"x": 20, "y": 13, "z": 9},
            "stallId": "bad_stall",
            "unitId": "bad_unit_diagonal",
        }
        mutated.append(bad_pair)
        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(self.struct, mutated)
        self.assertIn("halves are not orthogonally adjacent", str(ctx.exception))

    def test_adversarial_approach_obstructed(self):
        """Approach position obstructed by another chest or wall must be rejected."""
        mutated = copy.deepcopy(self.base_60)
        target = mutated[1]["a"]
        mutated[0]["approach"] = copy.deepcopy(target)
        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(self.struct, mutated)
        err = str(ctx.exception)
        self.assertTrue(
            "not in front set" in err or "obstructed by chest" in err,
            f"Unexpected error: {err}",
        )

    def test_adversarial_landing_accessibility_removal(self):
        """Pairs with approaches isolated from actual stair landing must be strictly rejected."""
        comps20 = qg.connected_components(self.struct.floor_nodes(20))
        # Component isolated from landing anchor (16, 20, 3)
        c_isolated = next(c for c in comps20 if (16, 20, 3) not in c)
        isolated_landing = min(c_isolated)

        # When an isolated landing anchor is used, floor 20 approaches become unreachable from it
        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(
                self.struct,
                self.base_60,
                landing_anchors={13: (4, 13, 6), 20: isolated_landing},
            )
        self.assertIn("unreachable from actual stair landing", str(ctx.exception))

        # Obstructing the landing anchor itself must also be rejected
        mutated2 = copy.deepcopy(self.base_60)
        bad_landing_chest = {
            "a": {"x": 4, "y": 13, "z": 6},
            "b": {"x": 5, "y": 13, "z": 6},
            "facing": 3,
            "approach": {"x": 4, "y": 13, "z": 7},
            "stallId": "job_owner_block_landing",
            "unitId": "job_block_landing",
        }
        mutated2.append(bad_landing_chest)
        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(self.struct, mutated2)
        err = str(ctx.exception)
        self.assertTrue("obstructed" in err or "unreachable" in err or "joins" in err or "overlaps" in err)

    def test_adversarial_retail_stall_omission_or_replacement(self):
        """Altering or omitting canonical 60 retail units must be rejected when expected_stalls is enforced."""
        # Mutate by swapping stall assignments between two canonical units (physically valid, but altered canonical binding)
        mutated = copy.deepcopy(self.base_60)
        mutated[0]["stallId"], mutated[3]["stallId"] = mutated[3]["stallId"], mutated[0]["stallId"]
        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(self.struct, mutated, expected_stalls=20)
        self.assertIn("was altered or replaced", str(ctx.exception))

        # Omit a retail unit
        mutated_omit = copy.deepcopy(self.base_60)[:-1]
        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(self.struct, mutated_omit, expected_stalls=20)
        err = str(ctx.exception)
        self.assertTrue(
            "Expected 60 retail units" in err
            or "Expected exactly 20 retail stalls" in err
            or "do not match canonical set" in err
            or "Missing:" in err,
            f"Unexpected error: {err}",
        )

    def test_adversarial_retail_stall_grouping_violation(self):
        """Retail stall grouping must enforce exactly 3 units per stall."""
        mutated = copy.deepcopy(self.base_60)
        # Reassign unit 0 to stall 1's stallId
        mutated[0]["stallId"] = mutated[3]["stallId"]
        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(self.struct, mutated, expected_stalls=20)
        err = str(ctx.exception)
        self.assertTrue("must have exactly 3 units" in err or "altered or replaced" in err)

    def test_adversarial_expected_stalls_count(self):
        """Mismatching expected_stalls count must reject."""
        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(self.struct, self.base_60, expected_stalls=19)
        self.assertIn("Expected exactly 19 retail stalls", str(ctx.exception))

    def test_adversarial_job_ids_separate_from_retail_stalls(self):
        """Job chest pairs must use separate IDs and not be conflated with retail stalls."""
        mutated = copy.deepcopy(self.combined_80)
        # Attempt to inject a retail prefix into an added job pair (s21A / retail_s21)
        mutated[60]["unitId"] = "s21A"
        mutated[60]["stallId"] = "retail_s21"
        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(self.struct, mutated, expected_stalls=20)
        self.assertIn("Expected exactly 20 retail stalls, found 21", str(ctx.exception))

    def test_adversarial_retail_stall_canonical_id_replacement(self):
        """Replacing a canonical retail unit ID while retaining all physical cells must be rejected."""
        # 1. Retain all physical cells (a, b, facing, approach, stallId) but replace canonical ID with non-canonical s-prefix ID
        mutated = copy.deepcopy(self.base_60)
        mutated[0]["unitId"] = "s99X"
        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(self.struct, mutated, expected_stalls=20)
        err = str(ctx.exception)
        self.assertTrue(
            "Retail unit IDs do not match canonical set" in err or "Missing: ['s01A']" in err,
            f"Unexpected error: {err}",
        )

        # 2. Retain all physical cells but replace canonical ID with non-s ID
        mutated2 = copy.deepcopy(self.base_60)
        mutated2[0]["unitId"] = "non_canonical_unit_01"
        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(self.struct, mutated2, expected_stalls=20)
        err2 = str(ctx.exception)
        self.assertTrue(
            "Retail unit IDs do not match canonical set" in err2 or "Expected 60 retail units" in err2,
            f"Unexpected error: {err2}",
        )

    def test_adversarial_retail_stall_approach_altered(self):
        """Altering approach on a canonical retail unit must be rejected."""
        mutated = copy.deepcopy(self.base_60)
        # Swap approach to the other front half of the double chest (physically valid front node, but altered from canonical)
        front = qg.FACING_OFFSETS[mutated[0]["facing"]]
        alt_approach = {
            "x": mutated[0]["b"]["x"] + front[0],
            "y": mutated[0]["b"]["y"] + front[1],
            "z": mutated[0]["b"]["z"] + front[2],
        }
        mutated[0]["approach"] = alt_approach
        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(self.struct, mutated, expected_stalls=20)
        self.assertIn("was altered or replaced", str(ctx.exception))

    def test_adversarial_fractional_and_invalid_coordinates(self):
        """Non-integer, boolean, non-finite, and missing coordinates must be rejected without truncation."""
        mutated = copy.deepcopy(self.base_60)
        # 1. Fractional coordinate that would int()-truncate back to the exact valid point (22, 13, 9)
        mutated[0]["a"] = {"x": 22.9, "y": 13, "z": 9}
        with self.assertRaises(ValueError) as ctx:
            qg.verify_storage_pairs(self.struct, mutated)
        self.assertIn("cannot be float", str(ctx.exception))

        # Direct point_from_dict check for fractional coordinate
        with self.assertRaises(ValueError) as ctx:
            qg.point_from_dict({"x": 22.9, "y": 13, "z": 9})
        self.assertIn("cannot be float", str(ctx.exception))

        # 2. Boolean coordinate
        with self.assertRaises(ValueError) as ctx:
            qg.point_from_dict({"x": True, "y": 13, "z": 9})
        self.assertIn("cannot be bool", str(ctx.exception))

        # 3. Non-finite coordinate
        with self.assertRaises(ValueError) as ctx:
            qg.point_from_dict({"x": float("nan"), "y": 13, "z": 9})
        self.assertTrue("cannot be float" in str(ctx.exception) or "finite" in str(ctx.exception))

        with self.assertRaises(ValueError) as ctx:
            qg.point_from_dict({"x": float("inf"), "y": 13, "z": 9})
        self.assertTrue("cannot be float" in str(ctx.exception) or "finite" in str(ctx.exception))

        # 4. Missing coordinate key
        with self.assertRaises(ValueError) as ctx:
            qg.point_from_dict({"x": 22, "y": 13})
        self.assertIn("Missing coordinate 'z'", str(ctx.exception))

        # 5. String coordinate
        with self.assertRaises(ValueError) as ctx:
            qg.point_from_dict({"x": "22", "y": 13, "z": 9})
        self.assertIn("must be int", str(ctx.exception))


class TestMapMonumentAndGazeboAssets(unittest.TestCase):
    """Test qualification and alignment facts for map monument and gazebo NBT assets."""

    def test_map_monument_asset(self):
        report = qg.qualify_map_monument_asset()
        self.assertEqual(report["file"], "structures/world_map_monument.mcstructure")
        self.assertEqual(report["dimensions"], {"width": 12, "height": 13, "length": 5})
        self.assertEqual(report["itemFramesCount"], 64)  # Exact 8x8 grid = 64 frames
        self.assertIn("minecraft:frame", report["blockPalette"])
        self.assertIn("minecraft:polished_deepslate", report["blockPalette"])

        # Alignment facts verification
        facts = report["alignmentFacts"]
        self.assertEqual(facts["townCenter"], {"x": 182, "z": 487})
        self.assertEqual(facts["borderSpanBlocks"], {"x": 2048, "z": 2048})
        self.assertEqual(facts["worldBorderBounds"], {"minX": -842, "maxX": 1206, "minZ": -537, "maxZ": 1511})
        self.assertEqual(facts["gridSlices"]["totalMaps"], 64)
        self.assertEqual(facts["mapSliceSpan"], {"x": 256, "z": 256})

        reality = facts["gridSnappingReality"]
        self.assertIn("Bedrock Level 1 maps snap to internal coordinate grids", reality)
        self.assertIn("Border coordinates must NOT be silently moved or expanded to 81 maps (9x9)", reality)
        self.assertTrue(len(facts["nativeVerificationPending"]) >= 3)

    def test_gazebo_asset(self):
        report = qg.qualify_gazebo_asset()
        self.assertEqual(report["file"], "structures/lottery_final.mcstructure")
        self.assertEqual(report["dimensions"], {"width": 31, "height": 11, "length": 31})

        facts = report["facts"]
        self.assertEqual(facts["sourceSave"], "ynDq7JzwyMU=")
        # In structures/lottery_final.mcstructure, perimeter sandstone was already reconciled to grass_block
        self.assertFalse(facts["paletteDefectSandstonePresent"])
        self.assertIn("minecraft:grass_block", report["paletteNames"])
        self.assertIn("reconciled", facts["reconciliationRequirement"])
        self.assertIn("minecraft:grass_block", facts["reconciliationRequirement"])

        # Siting rules
        self.assertIn("zero obstruction to bank entrance doors at z=27", facts["sitingRules"])
        self.assertIn("Pedestal is decorative; standing on it has no mechanical effect", facts["sitingRules"])


class TestStage0GeometryCertificateJson(unittest.TestCase):
    """Test generation and contents of stage0_geometry.json and all_systems_geometry_probe.js."""

    def test_generate_and_verify_json_file(self):
        out_path = qg.write_stage0_geometry_json()
        probe_path = qg.write_probe_script()
        self.assertTrue(out_path.is_file())
        self.assertTrue(probe_path.is_file())

        data = json.loads(out_path.read_text(encoding="utf-8"))
        self.assertEqual(data["schemaVersion"], "1.0.0")
        self.assertEqual(data["stage"], "Stage0_Geometry_Qualification")

        prov = data["provenance"]
        self.assertEqual(prov["sourceBankStructureRawSha256"], qg.RAW_EXPECTED_SHA256)
        self.assertEqual(prov["sourceBankFormat"], "raw_dechunked_leveldb_fragment_stream")
        self.assertEqual(prov["candidateBankStructureSha256"], qg.CANDIDATE_EXPECTED_SHA256)
        self.assertEqual(prov["reconstructedBankStructureSha256"], qg.REQUIRED_RECONSTRUCTED_SHA256)
        self.assertTrue(prov["originalBankPreservedUnmodified"])

        cap = data["storageCapacity"]
        self.assertEqual(cap["stallChestPairs"], 60)
        self.assertEqual(cap["ownerJobChestPairs"], 20)
        self.assertEqual(cap["totalChestPairs"], 80)
        self.assertEqual(cap["capacityStatus"], "80_PAIR_STATIC_WITNESS_PROVEN")
        self.assertEqual(cap["totalDoubleChests"], 80)
        self.assertEqual(cap["totalChestBlocks"], 160)
        self.assertEqual(cap["totalStorageSlots"], 4320)

        invariants = data["invariants"]
        self.assertTrue(invariants["chestHalvesAdjacent"])
        self.assertTrue(invariants["perpendicularToFacing"])
        self.assertTrue(invariants["clearLids"])
        self.assertTrue(invariants["solidFloorSupport"])
        self.assertTrue(invariants["joiningGapsEnforced"])
        self.assertTrue(invariants["walkingGraphConnected"])
        self.assertTrue(invariants["approachesReachable"])
        self.assertTrue(invariants["landingReachabilityProven"])
        self.assertFalse(invariants["stairSlopesFractionalModeled"])
        self.assertTrue(invariants["noPairAliases"])
        self.assertTrue(invariants["preservesUnchanged60Stalls"])
        self.assertEqual(invariants["distinctRetailStalls"], 20)
        self.assertEqual(invariants["distinctJobOwners"], 20)

        ver = data["verification"]
        self.assertTrue(ver["landingReachabilityProven"])
        self.assertFalse(ver["stairSlopesFractionalModeled"])
        self.assertTrue(ver["nativeRoutePending"])

        # Check candidate pairs count
        pairs = data["candidatePairs"]
        self.assertEqual(len(pairs), 80)

        # Check qualification status matrix
        status = data["qualificationStatus"]
        self.assertEqual(status["bankGeometryStaticProof"], "PASS")
        self.assertEqual(status["mapMonumentStaticProof"], "PASS")
        self.assertEqual(status["gazeboStaticProof"], "PASS")
        self.assertTrue(status["nativeBdsProbePending"])
        self.assertTrue(status["nativeTouchDeviceClientPending"])
        self.assertTrue(status["nativeGridSnappingPending"])
        self.assertTrue(status["nativeRoutePending"])

    def test_probe_script_embeds_exact_80_pairs(self):
        """Verify all_systems_geometry_probe.js embeds the exact 80 candidate pairs without drift."""
        probe_path = ADDON / "tools" / "bedrock" / "all_systems_geometry_probe.js"
        self.assertTrue(probe_path.is_file(), "Probe script not generated")
        content = probe_path.read_text(encoding="utf-8")

        self.assertIn("@minecraft/server 2.11.0-beta", content)
        self.assertIn('world.structureManager.get("economy:bank")', content)
        self.assertIn("floor13: { x: 4, y: 13, z: 6 }", content)
        self.assertIn("floor20: { x: 16, y: 20, z: 3 }", content)

        # Extract embedded PAIR_REGISTRY
        start_marker = "const PAIR_REGISTRY = "
        end_marker = ";\n\nconst LANDING_ANCHORS"
        start_idx = content.find(start_marker) + len(start_marker)
        end_idx = content.find(end_marker)
        self.assertTrue(start_idx > len(start_marker) and end_idx > start_idx)

        embedded_pairs = json.loads(content[start_idx:end_idx])
        self.assertEqual(len(embedded_pairs), 80)

        # Load authoritative candidatePairs from stage0_geometry.json
        cert_path = ROOT / "reviews" / "all-systems-execution-2026-10-25" / "stage0_geometry.json"
        self.assertTrue(cert_path.is_file())
        cert_data = json.loads(cert_path.read_text(encoding="utf-8"))
        self.assertEqual(embedded_pairs, cert_data["candidatePairs"])


if __name__ == "__main__":
    unittest.main()
