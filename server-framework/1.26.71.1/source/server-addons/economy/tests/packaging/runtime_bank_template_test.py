"""Strict qualification test suite for remodeled runtime candidate bank template.

Reconstructs in-memory from raw LevelDB fragment stream without relying on
untracked or pre-existing generated files.
Tests:
- Deterministic raw source -> empty -> remodel pipeline
- Bit-for-bit repeatability and source byte immutability
- Unknown hash rejection and fail-closed security
- Preserved staff chairs (5 chairs = 15 blocks), customer chairs (5 chairs = 15 blocks),
  counter bays (5 bays), and quartz backing walls (140 blocks)
- Exact allowlist changes: 61 modified (57 air, 4 quartz), 31 metadata deleted
- Secondary layer overlay clearing (-1, never quartz solid)
- Candidate companion manifest schema and native-unqualified status
- Verification that --prepare-remodeled writes ONLY candidate assets without flipping active layout
- Inspection of structures/world_map_monument.mcstructure (64 frame positions/monument)
- Invariant: manual 20-column upstairs registration preserved, no false 80-column certification
"""
from copy import deepcopy
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

BASE = Path(__file__).resolve().parents[2]
REPO_DIR = BASE.parent.parent
sys.path.insert(0, str(BASE / 'tools'))
sys.path.insert(0, str(BASE / 'tools/packaging'))

import prepare_bank
import bank_template as bt
import nbt_codec
import lobby_remodel


class TestRuntimeBankTemplate(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        raw_path = BASE / 'economy_bp' / 'structures' / 'bank.mcstructure'
        assert raw_path.is_file(), f"Raw bank structure missing at {raw_path}"
        cls.raw_bytes = raw_path.read_bytes()
        clean = prepare_bank.dechunk_raw_bytes(cls.raw_bytes)
        cand, origin, derived_z = prepare_bank.parse_candidate_and_derive_origin(clean)
        cls.reconstructed = prepare_bank.reconstruct_asset(cand, origin)
        cls.reconstructed_sha = bt.sha(cls.reconstructed)
        assert cls.reconstructed_sha == bt.SOURCE_SHA256

        cls.empty_bytes, cls.sanitization = bt.build_empty_template(cls.reconstructed)
        cls.empty_sha = bt.sha(cls.empty_bytes)
        assert cls.empty_sha == lobby_remodel.EMPTY_TEMPLATE_SHA256

    def test_pipeline_determinism_and_hash(self):
        """Pipeline raw -> empty -> remodel produces deterministic REMODELED_TEMPLATE_SHA256."""
        candidate_bytes1, receipt1 = bt.build_remodeled_candidate(self.reconstructed)
        candidate_bytes2, receipt2 = bt.build_remodeled_candidate(self.reconstructed)

        self.assertEqual(candidate_bytes1, candidate_bytes2)
        self.assertEqual(bt.sha(candidate_bytes1), lobby_remodel.REMODELED_TEMPLATE_SHA256)
        self.assertEqual(receipt1['candidateSha256'], lobby_remodel.REMODELED_TEMPLATE_SHA256)
        self.assertEqual(receipt1['sourceStructureSha256'], bt.SOURCE_SHA256)
        self.assertEqual(receipt1['emptyTemplateSha256'], lobby_remodel.EMPTY_TEMPLATE_SHA256)
        self.assertFalse(receipt1['nativeQualified'])
        self.assertFalse(receipt1['runtimeLoadVerified'])

    def test_source_bytes_immutability(self):
        """Canonical reconstructed bytes and empty template bytes remain unmutated."""
        recon_copy = bytes(self.reconstructed)
        empty_copy = bytes(self.empty_bytes)

        cand, _ = bt.build_remodeled_candidate(self.reconstructed)
        self.assertEqual(self.reconstructed, recon_copy, "Reconstructed source mutated in-place")
        self.assertEqual(self.empty_bytes, empty_copy, "Empty template bytes mutated in-place")

    def test_unknown_hash_rejection_fails_closed(self):
        """Passing tampered canonical structure or wrong hash fails closed with ValueError."""
        # 1. Tampered canonical structure
        bad_canonical = bytearray(self.reconstructed)
        bad_canonical[-1] ^= 0xFF
        with self.assertRaisesRegex(ValueError, r"Unreviewed canonical structure"):
            bt.build_remodeled_candidate(bytes(bad_canonical))

        # 2. Tampered candidate validation
        cand_bytes, _ = bt.build_remodeled_candidate(self.reconstructed)
        bad_cand = bytearray(cand_bytes)
        bad_cand[-1] ^= 0xFF
        with self.assertRaisesRegex(ValueError, r"Remodeled candidate SHA-256 mismatch"):
            bt.validate_remodeled_candidate(bytes(bad_cand))

        # 3. Explicit expected hash mismatch
        with self.assertRaisesRegex(ValueError, r"Remodeled candidate SHA-256 mismatch"):
            bt.validate_remodeled_candidate(cand_bytes, expected_sha="0" * 64)

    def test_candidate_validation_and_invariants(self):
        """Candidate NBT passes strict emptiness, 61 removals, and preserved fixtures."""
        cand_bytes, receipt = bt.build_remodeled_candidate(self.reconstructed)
        val = bt.validate_remodeled_candidate(cand_bytes)

        self.assertEqual(val['candidateSha256'], lobby_remodel.REMODELED_TEMPLATE_SHA256)
        self.assertEqual(val['modifiedCellsVerified'], 61)
        self.assertFalse(val['nativeQualified'])

        ev = val['emptyValidation']
        self.assertEqual(ev['entities'], 0)
        self.assertEqual(ev['occupiedInventories'], 0)
        self.assertEqual(ev['itemPayloads'], 0)
        self.assertEqual(ev['itemMovingBlocks'], 0)

        fx = val['fixtures']
        self.assertEqual(fx['staffChairsCount'], 15)
        self.assertEqual(fx['customerChairsCount'], 15)
        self.assertEqual(fx['counterBaysCount'], 5)
        self.assertEqual(fx['quartzWallBlocksCount'], 140)
        self.assertTrue(fx['wallsVerified'])

    def test_companion_manifest_schema_and_unqualified_status(self):
        """Companion candidate manifest adheres to schema and explicitly states native-unqualified."""
        cand_bytes, receipt = bt.build_remodeled_candidate(self.reconstructed)
        manifest = bt.companion_remodeled_manifest(
            cand_bytes,
            empty_template=self.empty_bytes,
            canonical=self.reconstructed,
            remodel_receipt=receipt['remodel'],
        )

        self.assertEqual(manifest['schemaVersion'], 1)
        self.assertEqual(manifest['kind'], 'remodeled-bank-candidate-manifest')
        self.assertEqual(manifest['status'], 'native-unqualified')

        prov = manifest['provenance']
        self.assertEqual(prov['canonicalSourceSha256'], bt.SOURCE_SHA256)
        self.assertEqual(prov['emptyInputSha256'], lobby_remodel.EMPTY_TEMPLATE_SHA256)
        self.assertEqual(prov['candidateSha256'], lobby_remodel.REMODELED_TEMPLATE_SHA256)
        self.assertEqual(prov['approvedChangesCount'], 61)
        self.assertEqual(prov['metadataDeletionsCount'], 31)
        self.assertEqual(prov['preservedStaffChairsCount'], 15)
        self.assertEqual(prov['preservedCustomerChairsCount'], 15)
        self.assertEqual(prov['preservedQuartzBackingBlocks'], 140)

        qual = manifest['qualification']
        self.assertFalse(qual['nativeBdsVerified'])
        self.assertFalse(qual['mapGridCoverageQualified'])
        self.assertFalse(qual['runtimePipelineWired'])
        self.assertFalse(qual['activeConfigPromoted'])

    def test_prepare_bank_remodeled_isolated_output(self):
        """prepare_bank.py --prepare-remodeled writes ONLY candidate assets without flipping active layout."""
        with tempfile.TemporaryDirectory(prefix="test-prepare-remodeled-") as tmp:
            tmp_path = Path(tmp)
            # Create mock addon structure
            tmp_addon = tmp_path / "server-addons" / "economy"
            tmp_bp_struct = tmp_addon / "economy_bp" / "structures"
            tmp_bp_struct.mkdir(parents=True)
            shutil.copyfile(
                BASE / 'economy_bp' / 'structures' / 'bank.mcstructure',
                tmp_bp_struct / 'bank.mcstructure'
            )
            # Copy reviews directory for proofs
            shutil.copytree(
                REPO_DIR / 'reviews' / 'economy-implementation-2026-10-24',
                tmp_path / 'reviews' / 'economy-implementation-2026-10-24'
            )
            (tmp_path / 'Bank').mkdir(parents=True, exist_ok=True)
            shutil.copyfile(
                REPO_DIR / 'Bank' / 'bank-bedrock.mcworld',
                tmp_path / 'Bank' / 'bank-bedrock.mcworld'
            )

            # Copy tools
            shutil.copytree(BASE / 'tools', tmp_addon / 'tools')

            script = tmp_addon / 'tools' / 'prepare_bank.py'
            res = subprocess.run(
                [sys.executable, str(script), '--prepare-remodeled'],
                cwd=str(tmp_path),
                capture_output=True,
                text=True,
            )
            self.assertEqual(res.returncode, 0, f"prepare_bank failed: {res.stderr}")
            self.assertIn("PREPARE-REMODELED OK", res.stdout)
            self.assertIn("Status: native-unqualified", res.stdout)

            # Verify ONLY generated candidate files exist
            gen_dir = tmp_addon / 'generated'
            self.assertTrue((gen_dir / 'bank-runtime-remodeled.mcstructure').is_file())
            self.assertTrue((gen_dir / 'bank-runtime-remodeled-manifest.json').is_file())

            # Legacy empty template and layout MUST NOT be generated by --prepare-remodeled
            self.assertFalse((gen_dir / 'bank-empty.mcstructure').exists())
            self.assertFalse((gen_dir / 'bank-empty-manifest.json').exists())
            self.assertFalse((tmp_addon / 'config' / 'bank-layout.json').exists())
            self.assertFalse((tmp_addon / 'src' / 'runtime' / 'layout.ts').exists())

    def test_world_map_monument_asset_structure(self):
        """world_map_monument.mcstructure is valid NBT containing exactly 64 item frame positions."""
        monument_path = REPO_DIR / 'structures' / 'world_map_monument.mcstructure'
        self.assertTrue(monument_path.is_file(), f"Missing monument at {monument_path}")
        raw_bytes = monument_path.read_bytes()
        monument_sha = bt.sha(raw_bytes)
        self.assertTrue(len(monument_sha) == 64)

        _, root = nbt_codec.NBTReader(raw_bytes, tolerant=False).parse_root(strict_eof=True)
        size = root['size'][1][1]
        self.assertEqual(len(size), 3)

        struct = root['structure'][1]
        palette_default = struct['palette'][1]['default'][1]
        names = [e['name'][1] for e in palette_default['block_palette'][1][1]]
        indices = struct['block_indices'][1][1][0]
        if isinstance(indices, tuple):
            indices = indices[1]

        # Let's verify frame palette and locations
        bpd = palette_default.get('block_position_data', (10, {}))[1]
        frame_indices = [i for i, name in enumerate(names) if 'frame' in name]
        frame_coords = []
        dx, dy, dz = size[0], size[1], size[2]
        for idx, p_idx in enumerate(indices):
            if p_idx in frame_indices:
                lx = idx // (dy * dz)
                ly = (idx // dz) % dy
                lz = idx % dz
                frame_coords.append((lx, ly, lz, names[p_idx]))

        self.assertEqual(len(frame_coords), 64, f"Monument frame coords count: {len(frame_coords)}, size={size}, names={names}")
        # Validate monument properties:
        # Probe monument size and frame details
        self.assertEqual(size, [12, 13, 5])
        self.assertEqual(len(frame_coords), 64)
        # Check palette entries for frame states
        frame_entries = [e for e in palette_default['block_palette'][1][1] if 'frame' in e['name'][1]]
        xs = [c[0] for c in frame_coords]
        ys = [c[1] for c in frame_coords]
        zs = [c[2] for c in frame_coords]
        self.assertEqual((min(xs), max(xs), min(ys), max(ys), min(zs), max(zs)), (2, 9, 2, 9, 2, 2))
        # Check backing behind the 64 frames at z=1
        backing_names = set()
        for x in range(2, 10):
            for y in range(2, 10):
                b_idx = x * (dy * dz) + y * dz + 1
                backing_names.add(names[indices[b_idx]])
        self.assertEqual(backing_names, {'minecraft:polished_deepslate'})

    def test_manual_20_columns_not_falsely_certified(self):
        """Invariants protect user layout: 60 market pairs are not certified as 80 columns."""
        # Active bank config must retain 60 pairs / 20 stalls (3 per stall), not 80
        storage_config = BASE / 'config' / 'bank-storage-layout.json'
        if storage_config.is_file():
            data = json.loads(storage_config.read_text())
            self.assertEqual(len(data['pairs']), 60, "Config pairs modified prematurely")
        # Remodeled candidate manifest does NOT certify 80 columns
        cand_bytes, receipt = bt.build_remodeled_candidate(self.reconstructed)
        manifest = bt.companion_remodeled_manifest(cand_bytes)
        self.assertNotIn('eightyColumnsCertified', manifest)
        self.assertFalse(manifest['qualification']['activeConfigPromoted'])

    def test_probe_script_structural_contract_and_empty_expectation(self):
        """remodeled_bank_probe.js enforces strict boolean empty frame assertion and receipt contract."""
        probe_path = BASE / 'tools' / 'bedrock' / 'remodeled_bank_probe.js'
        self.assertTrue(probe_path.is_file(), f"Probe script missing at {probe_path}")
        probe_text = probe_path.read_text()

        # 1. Structural function definition for boolean normalization
        self.assertIn('function normalizeBooleanState', probe_text)
        self.assertIn('typeof val === "boolean"', probe_text)
        self.assertIn('val === 0', probe_text)
        self.assertIn('val === 1', probe_text)

        # 2. Receipt initialization fields
        receipt_tokens = [
            'probe: "native-remodeled-bank-and-map-probe-v1"',
            'candidate_structure: "economy:bank_runtime_remodeled"',
            'monument_structure: "economy:world_map_monument"',
            'removals_verified: 0',
            'staff_chairs_verified: 0',
            'customer_chairs_verified: 0',
            'counter_bays_verified: 0',
            'quartz_wall_backing_verified: 0',
            'monument_frames_verified: 0',
            'empty_frames_verified: 0',
            'geometry_passed: false',
            'clean_removal_verified: false',
            'map_data_qualified: false',
            'map_data_status: "UNQUALIFIED"',
            'headless_limitations:',
        ]
        for token in receipt_tokens:
            self.assertIn(token, probe_text, f"Missing receipt token: {token}")

        # 3. Geometry passed assert requires all fixture counts and 0 errors
        geometry_requirements = [
            'receipt.candidate_placed',
            'receipt.monument_placed',
            'receipt.removals_verified === 61',
            'receipt.staff_chairs_verified === 15',
            'receipt.customer_chairs_verified === 15',
            'receipt.counter_bays_verified === 5',
            'receipt.quartz_wall_backing_verified === 140',
            'receipt.monument_frames_verified === 64',
            'receipt.empty_frames_verified === 64',
            'receipt.errors.length === 0',
        ]
        for req in geometry_requirements:
            self.assertIn(req, probe_text, f"Missing geometry_passed requirement: {req}")

        # 4. Map data qualified remains false; no blanket acceptance
        self.assertIn('map_data_qualified: false', probe_text)
        self.assertNotIn('map_data_qualified: true', probe_text)
        self.assertIn('map_data_status: "UNQUALIFIED"', probe_text)

        # 5. Empty frame expectations: facing 3 required, map_bit expects empty false/0, never claims filled map
        self.assertIn('facing !== 3', probe_text)
        self.assertIn('normalizeBooleanState(mapBit)', probe_text)
        self.assertIn('normMapBit === true', probe_text, "Missing proof that item map is not claimed")
        self.assertIn('normMapBit !== false', probe_text, "Missing proof that frame is strictly expected empty")
        # Ensure probe does NOT assert mapBit == 1 or true
        self.assertNotIn('mapBit !== 1 && mapBit !== true', probe_text)
        self.assertNotIn('mapBit === 1', probe_text)

    def test_initial_native_fail_receipt_and_asset_nbt_source_facts(self):
        """Initial native run failed honestly ONLY on empty-frame assertion; asset NBT facts verified.

        Binds immutable remodeled_native_initial_empty_frame_failure.json archived by Codex so
        historical failure evidence remains intact when Codex reruns native verification.
        """
        native_result_path = REPO_DIR / 'reviews' / 'all-systems-execution-2026-10-25' / 'remodeled_native_initial_empty_frame_failure.json'
        self.assertTrue(native_result_path.is_file(), f"Missing native result archive at {native_result_path}")
        result = json.loads(native_result_path.read_text())

        # Initial native status was FAIL
        self.assertEqual(result['status'], 'FAIL')
        self.assertEqual(result['headlessGeometryStatus'], 'FAIL')
        self.assertFalse(result['mapDataQualified'])
        self.assertEqual(result['mapDataStatus'], 'UNQUALIFIED')

        # Candidate bank geometry passed completely in initial native run
        receipt = result['receipt']
        self.assertTrue(receipt['candidate_placed'])
        self.assertTrue(receipt['monument_placed'])
        self.assertEqual(receipt['removals_verified'], 61)
        self.assertEqual(receipt['staff_chairs_verified'], 15)
        self.assertEqual(receipt['customer_chairs_verified'], 15)
        self.assertEqual(receipt['counter_bays_verified'], 5)
        self.assertEqual(receipt['quartz_wall_backing_verified'], 140)
        self.assertEqual(receipt['monument_frames_verified'], 64)
        self.assertTrue(receipt['clean_removal_verified'])
        self.assertFalse(receipt['map_data_qualified'])
        self.assertEqual(receipt['map_data_status'], 'UNQUALIFIED')

        # The initial failure errors were SOLELY the 64 frame mismatches where runtime returned false
        frame_errors = [e for e in receipt['errors'] if 'item_frame_map_bit false != 1' in e]
        self.assertEqual(len(frame_errors), 64, f"Expected 64 frame false != 1 errors, got {len(frame_errors)}")
        self.assertEqual(len(receipt['errors']), 64)

        # Verify source NBT facts of structures/world_map_monument.mcstructure
        monument_path = REPO_DIR / 'structures' / 'world_map_monument.mcstructure'
        _, root = nbt_codec.NBTReader(monument_path.read_bytes(), tolerant=False).parse_root(strict_eof=True)
        palette = root['structure'][1]['palette'][1]['default'][1]['block_palette'][1][1]
        frame_entries = [e for e in palette if 'frame' in e['name'][1]]
        self.assertTrue(len(frame_entries) > 0)
        # NBT palette authored with item_frame_map_bit: 1
        frame_states = frame_entries[0]['states'][1]
        self.assertEqual(frame_states['facing_direction'][1], 3)
        self.assertEqual(frame_states['item_frame_map_bit'][1], 1)
        self.assertEqual(frame_states['item_frame_photo_bit'][1], 0)

        # NBT block position data confirms empty frames: ItemFrame block entities have no 'Item' tag
        bpd = root['structure'][1]['palette'][1]['default'][1]['block_position_data'][1]
        self.assertEqual(len(bpd), 64)
        for idx_str, entry in bpd.items():
            be_data = entry[1]['block_entity_data'][1]
            self.assertEqual(be_data['id'][1], 'ItemFrame')
            self.assertNotIn('Item', be_data, "Monument asset unexpectedly has Item payload in empty frame")

    def test_portable_boolean_normalization_and_assert_helpers(self):
        """Test portable boolean state normalization, actual source structural failclosed invariants."""
        def normalize_boolean_state(val):
            if isinstance(val, bool):
                return val
            if val == 0:
                return False
            if val == 1:
                return True
            return None

        # 1. Normalization tests
        self.assertIs(normalize_boolean_state(False), False)
        self.assertIs(normalize_boolean_state(0), False)
        self.assertIs(normalize_boolean_state(True), True)
        self.assertIs(normalize_boolean_state(1), True)
        self.assertIsNone(normalize_boolean_state(2))
        self.assertIsNone(normalize_boolean_state(-1))
        self.assertIsNone(normalize_boolean_state("false"))
        self.assertIsNone(normalize_boolean_state("true"))
        self.assertIsNone(normalize_boolean_state(None))

        # 2. Two-part proof logic:
        # Part A (prove no item map): rejects filled map (true/1)
        # Part B (prove expected empty): requires false/0
        def evaluate_frame_map_state(raw_val):
            norm = normalize_boolean_state(raw_val)
            errors = []
            if norm is True:
                errors.append("unexpected item_frame_map_bit true: empty frame must not claim filled map")
            if norm is not False:
                errors.append(f"item_frame_map_bit {raw_val} != false (expected empty frame)")
            return len(errors) == 0, errors

        # Valid empty frame states
        ok_false, errs = evaluate_frame_map_state(False)
        self.assertTrue(ok_false)
        self.assertEqual(errs, [])

        ok_zero, errs = evaluate_frame_map_state(0)
        self.assertTrue(ok_zero)
        self.assertEqual(errs, [])

        # Invalid: filled map claimed
        ok_true, errs = evaluate_frame_map_state(True)
        self.assertFalse(ok_true)
        self.assertEqual(len(errs), 2)
        self.assertIn("must not claim filled map", errs[0])

        ok_one, errs = evaluate_frame_map_state(1)
        self.assertFalse(ok_one)
        self.assertEqual(len(errs), 2)
        self.assertIn("must not claim filled map", errs[0])

        # Invalid: non-boolean input
        ok_invalid, errs = evaluate_frame_map_state("invalid")
        self.assertFalse(ok_invalid)
        self.assertEqual(len(errs), 1)

        # 3. Structural inspection of actual probe source file (mandatory structural, no pseudo JS success)
        probe_path = BASE / 'tools' / 'bedrock' / 'remodeled_bank_probe.js'
        self.assertTrue(probe_path.is_file(), f"Probe script missing at {probe_path}")
        probe_text = probe_path.read_text()

        self.assertIn('export function normalizeBooleanState', probe_text)
        self.assertIn('export function validateMonumentFrame', probe_text)
        self.assertIn('export async function runRemodeledBankProbe', probe_text)
        self.assertIn('facing !== 3', probe_text)
        self.assertIn('normMapBit === true', probe_text)
        self.assertIn('normMapBit !== false', probe_text)
        self.assertIn('permutation getState threw qualification error', probe_text)

        # Failclosed assertions: no silent bypass of facing and no increment on catch
        self.assertNotIn('facing !== undefined && facing !== 3', probe_text)
        self.assertNotIn('emptyFramesOk++;\n            } catch', probe_text)
        self.assertNotIn('// Graceful if permutation state query is unavailable headless\n              emptyFramesOk++;', probe_text)

    def test_actual_js_validator_and_probe_integration_failclosed(self):
        """Test actual production JS validation and probe integration with controlled fake frames under Node.

        Tests missing state, throw, true/1, false/0, wrong facing via actual validator AND
        probe integration controlled fake frames.
        Node runtime is pinned from worker-runtime-manifest.json with exact sha256 verification (no host path guessing).
        """
        manifest_path = REPO_DIR / 'reviews' / 'all-systems-execution-2026-10-25' / 'worker-runtime-manifest.json'
        self.assertTrue(manifest_path.is_file(), f"Missing manifest at {manifest_path}")
        manifest = json.loads(manifest_path.read_text())
        pinned_node_path = Path(manifest['node_runtime_path'])
        pinned_node_sha = manifest['node_runtime_sha256']

        if not pinned_node_path.is_file() or not os.access(str(pinned_node_path), os.X_OK):
            self.skipTest(f"Pinned Node runtime not available at {pinned_node_path}")
            return

        actual_sha = hashlib.sha256(pinned_node_path.read_bytes()).hexdigest()
        self.assertEqual(actual_sha, pinned_node_sha, "Pinned Node runtime SHA-256 mismatch")
        node_bin = str(pinned_node_path)

        probe_path = BASE / 'tools' / 'bedrock' / 'remodeled_bank_probe.js'
        self.assertTrue(probe_path.is_file(), f"Missing probe at {probe_path}")
        probe_source = probe_path.read_text()

        with tempfile.TemporaryDirectory(prefix="test-probe-node-") as tmp:
            tmp_path = Path(tmp)

            # Mock @minecraft/server module for Node runtime evaluation
            mock_server_code = (
                "export const world = {\n"
                "  getDimension: () => ({ getBlock: () => null }),\n"
                "  tickingAreaManager: {\n"
                "    createTickingArea: async () => {},\n"
                "    removeTickingArea: async () => {},\n"
                "  },\n"
                "  structureManager: {\n"
                "    get: (id) => ({ id }),\n"
                "    place: () => {},\n"
                "  },\n"
                "};\n"
                "export const system = {\n"
                "  runTimeout: (fn) => { fn(); return 0; },\n"
                "};\n"
                "export const BlockPermutation = {};\n"
            )
            (tmp_path / 'mock_server.mjs').write_text(mock_server_code)

            # Adapt probe to import from local mock_server.mjs while preserving ALL actual production logic
            adapted_probe = probe_source.replace(
                'import { world, system, BlockPermutation } from "@minecraft/server";',
                'import { world, system, BlockPermutation } from "./mock_server.mjs";'
            )
            (tmp_path / 'probe_tested.mjs').write_text(adapted_probe)

            runner_code = r'''
import {
  normalizeBooleanState,
  validateMonumentFrame,
  runRemodeledBankProbe
} from "./probe_tested.mjs";

function assert(cond, msg) {
  if (!cond) {
    console.error("ASSERTION FAILED:", msg);
    process.exit(1);
  }
}

// 1. normalizeBooleanState unit checks
assert(normalizeBooleanState(false) === false, "norm false");
assert(normalizeBooleanState(0) === false, "norm 0");
assert(normalizeBooleanState(true) === true, "norm true");
assert(normalizeBooleanState(1) === true, "norm 1");
assert(normalizeBooleanState(2) === undefined, "norm 2");
assert(normalizeBooleanState(-1) === undefined, "norm -1");
assert(normalizeBooleanState("false") === undefined, "norm str false");
assert(normalizeBooleanState("true") === undefined, "norm str true");
assert(normalizeBooleanState(null) === undefined, "norm null");
assert(normalizeBooleanState(undefined) === undefined, "norm undefined");

// 2. Controlled Fake Frame Helper
function makeFakeFrame(states = {}, shouldThrow = false, typeId = "minecraft:frame") {
  return {
    typeId,
    permutation: shouldThrow ? {
      getState() { throw new Error("getState thrown qualification error"); }
    } : {
      getState(name) { return states[name]; }
    }
  };
}
function makeFakeBacking(typeId = "minecraft:polished_deepslate") {
  return { typeId };
}

// 3. Unit tests on validateMonumentFrame
// Case 3.1: Valid empty frame false
{
  const res = validateMonumentFrame(makeFakeFrame({ facing_direction: 3, item_frame_map_bit: false }), makeFakeBacking(), 2, 2);
  assert(res.frameOk === true, "3.1 frameOk");
  assert(res.emptyOk === true, "3.1 emptyOk");
  assert(res.errors.length === 0, "3.1 no errors");
}

// Case 3.2: Valid empty frame 0
{
  const res = validateMonumentFrame(makeFakeFrame({ facing_direction: 3, item_frame_map_bit: 0 }), makeFakeBacking(), 2, 2);
  assert(res.frameOk === true, "3.2 frameOk");
  assert(res.emptyOk === true, "3.2 emptyOk");
  assert(res.errors.length === 0, "3.2 no errors");
}

// Case 3.3: Missing state - mapBit undefined fails closed
{
  const res = validateMonumentFrame(makeFakeFrame({ facing_direction: 3 }), makeFakeBacking(), 2, 2);
  assert(res.frameOk === true, "3.3 frameOk");
  assert(res.emptyOk === false, "3.3 emptyOk must be false on missing mapBit");
  assert(res.errors.some(e => e.includes("item_frame_map_bit undefined != false")), "3.3 error text");
}

// Case 3.4: Missing state - facing undefined fails closed
{
  const res = validateMonumentFrame(makeFakeFrame({ item_frame_map_bit: false }), makeFakeBacking(), 2, 2);
  assert(res.frameOk === true, "3.4 frameOk");
  assert(res.emptyOk === false, "3.4 emptyOk must be false on missing facing");
  assert(res.errors.some(e => e.includes("facing_direction undefined != 3")), "3.4 error text");
}

// Case 3.5: Throw in getState fails closed and records qualification error
{
  const res = validateMonumentFrame(makeFakeFrame({}, true), makeFakeBacking(), 2, 2);
  assert(res.frameOk === true, "3.5 frameOk");
  assert(res.emptyOk === false, "3.5 emptyOk must be false on throw");
  assert(res.errors.some(e => e.includes("permutation getState threw qualification error")), "3.5 error text");
}

// Case 3.6: Missing permutation object fails closed
{
  const res = validateMonumentFrame({ typeId: "minecraft:frame" }, makeFakeBacking(), 2, 2);
  assert(res.frameOk === true, "3.6 frameOk");
  assert(res.emptyOk === false, "3.6 emptyOk false on missing permutation");
  assert(res.errors.some(e => e.includes("permutation getState threw qualification error")), "3.6 error text");
}

// Case 3.7: True filled map claim rejected
{
  const res = validateMonumentFrame(makeFakeFrame({ facing_direction: 3, item_frame_map_bit: true }), makeFakeBacking(), 2, 2);
  assert(res.emptyOk === false, "3.7 emptyOk false on true");
  assert(res.errors.some(e => e.includes("empty frame must not claim filled map")), "3.7 filled map error text");
}

// Case 3.8: 1 filled map claim rejected
{
  const res = validateMonumentFrame(makeFakeFrame({ facing_direction: 3, item_frame_map_bit: 1 }), makeFakeBacking(), 2, 2);
  assert(res.emptyOk === false, "3.8 emptyOk false on 1");
  assert(res.errors.some(e => e.includes("empty frame must not claim filled map")), "3.8 filled map error text");
}

// Case 3.9: Wrong facing 2 rejected
{
  const res = validateMonumentFrame(makeFakeFrame({ facing_direction: 2, item_frame_map_bit: false }), makeFakeBacking(), 2, 2);
  assert(res.emptyOk === false, "3.9 emptyOk false on facing 2");
  assert(res.errors.some(e => e.includes("facing_direction 2 != 3")), "3.9 error text");
}

// Case 3.10: Wrong facing 4 rejected
{
  const res = validateMonumentFrame(makeFakeFrame({ facing_direction: 4, item_frame_map_bit: false }), makeFakeBacking(), 2, 2);
  assert(res.emptyOk === false, "3.10 emptyOk false on facing 4");
  assert(res.errors.some(e => e.includes("facing_direction 4 != 3")), "3.10 error text");
}

// Case 3.11: photoBit optional when undefined, false when 0/false, error when 1/true
{
  const resUndef = validateMonumentFrame(makeFakeFrame({ facing_direction: 3, item_frame_map_bit: false, item_frame_photo_bit: undefined }), makeFakeBacking(), 2, 2);
  assert(resUndef.emptyOk === true, "3.11 photoBit undefined allowed");

  const resFalse = validateMonumentFrame(makeFakeFrame({ facing_direction: 3, item_frame_map_bit: false, item_frame_photo_bit: false }), makeFakeBacking(), 2, 2);
  assert(resFalse.emptyOk === true, "3.11 photoBit false allowed");

  const resZero = validateMonumentFrame(makeFakeFrame({ facing_direction: 3, item_frame_map_bit: false, item_frame_photo_bit: 0 }), makeFakeBacking(), 2, 2);
  assert(resZero.emptyOk === true, "3.11 photoBit 0 allowed");

  const resTrue = validateMonumentFrame(makeFakeFrame({ facing_direction: 3, item_frame_map_bit: false, item_frame_photo_bit: true }), makeFakeBacking(), 2, 2);
  assert(resTrue.emptyOk === false, "3.11 photoBit true rejected");

  const resOne = validateMonumentFrame(makeFakeFrame({ facing_direction: 3, item_frame_map_bit: false, item_frame_photo_bit: 1 }), makeFakeBacking(), 2, 2);
  assert(resOne.emptyOk === false, "3.11 photoBit 1 rejected");
}

// Case 3.12: Invalid backing block (stone instead of polished deepslate)
{
  const res = validateMonumentFrame(makeFakeFrame({ facing_direction: 3, item_frame_map_bit: false }), makeFakeBacking("minecraft:stone"), 2, 2);
  assert(res.frameOk === false, "3.12 frameOk false on stone backing");
  assert(res.emptyOk === false, "3.12 emptyOk false on stone backing");
  assert(res.errors.length > 0, "3.12 error text on backing failure");
}

// Case 3.13: Null frame block
{
  const res = validateMonumentFrame(null, makeFakeBacking(), 2, 2);
  assert(res.frameOk === false, "3.13 frameOk false on null frame");
  assert(res.emptyOk === false, "3.13 emptyOk false on null frame");
  assert(res.errors.length > 0, "3.13 error text on null frame");
}

// 4. Probe integration with controlled fake frames
const GROUP1_STAIR_XS = [5, 6, 7, 10, 11, 12, 22, 23, 24, 27, 28, 29];
const GROUP1_SIGN_XS = [4, 8, 9, 13, 21, 25, 26, 30];
const ALL_REMOVALS = [];
for (const z of [21, 24]) {
  for (const x of GROUP1_STAIR_XS) ALL_REMOVALS.push({ pos: { x, y: 1, z }, expected: "minecraft:air" });
  for (const x of GROUP1_SIGN_XS) ALL_REMOVALS.push({ pos: { x, y: 1, z }, expected: "minecraft:air" });
}
const FREESTANDING = [
  { pos: { x: 3, y: 1, z: 19 }, expected: "minecraft:air" }, { pos: { x: 3, y: 2, z: 19 }, expected: "minecraft:air" },
  { pos: { x: 3, y: 3, z: 19 }, expected: "minecraft:air" }, { pos: { x: 31, y: 1, z: 19 }, expected: "minecraft:air" },
  { pos: { x: 31, y: 2, z: 19 }, expected: "minecraft:air" }, { pos: { x: 31, y: 3, z: 19 }, expected: "minecraft:air" },
  { pos: { x: 4, y: 2, z: 19 }, expected: "minecraft:air" }, { pos: { x: 4, y: 3, z: 19 }, expected: "minecraft:air" },
  { pos: { x: 30, y: 2, z: 19 }, expected: "minecraft:air" }, { pos: { x: 30, y: 3, z: 19 }, expected: "minecraft:air" },
];
ALL_REMOVALS.push(...FREESTANDING);
const RECESSED_ATM = [
  { pos: { x: 4, y: 3, z: 15 }, expected: "minecraft:air" }, { pos: { x: 7, y: 3, z: 15 }, expected: "minecraft:air" },
  { pos: { x: 4, y: 1, z: 15 }, expected: "minecraft:air" }, { pos: { x: 7, y: 1, z: 15 }, expected: "minecraft:air" },
  { pos: { x: 4, y: 1, z: 14 }, expected: "minecraft:quartz_block" }, { pos: { x: 4, y: 2, z: 14 }, expected: "minecraft:quartz_block" },
  { pos: { x: 7, y: 1, z: 14 }, expected: "minecraft:quartz_block" }, { pos: { x: 7, y: 2, z: 14 }, expected: "minecraft:quartz_block" },
];
ALL_REMOVALS.push(...RECESSED_ATM);
const EXTRA = [
  { pos: { x: 4, y: 2, z: 13 }, expected: "minecraft:air" }, { pos: { x: 4, y: 1, z: 13 }, expected: "minecraft:air" },
  { pos: { x: 9, y: 3, z: 11 }, expected: "minecraft:air" },
];
ALL_REMOVALS.push(...EXTRA);

const STAFF_CHAIR_XS = [11, 15, 19, 23, 27];
const CUSTOMER_CHAIRS = [
  { x: 11, y: 1, z: 16 }, { x: 15, y: 1, z: 17 }, { x: 19, y: 1, z: 16 },
  { x: 23, y: 1, z: 17 }, { x: 27, y: 1, z: 16 },
];
const COUNTER_BAY_XS = [11, 15, 19, 23, 27];

function createMockWorld(monumentFrameCallback) {
  const map = new Map();
  const k = (p) => `${p.x},${p.y},${p.z}`;
  const bankOrigin = { x: 5000, y: 150, z: 5000 };
  for (const item of ALL_REMOVALS) {
    map.set(k({ x: bankOrigin.x + item.pos.x, y: bankOrigin.y + item.pos.y, z: bankOrigin.z + item.pos.z }), {
      typeId: item.expected, setType: () => {}
    });
  }
  for (const x of STAFF_CHAIR_XS) {
    map.set(k({ x: bankOrigin.x + x, y: bankOrigin.y + 1, z: bankOrigin.z + 11 }), { typeId: "minecraft:birch_stairs" });
    map.set(k({ x: bankOrigin.x + x - 1, y: bankOrigin.y + 1, z: bankOrigin.z + 11 }), { typeId: "minecraft:wall_sign" });
    map.set(k({ x: bankOrigin.x + x + 1, y: bankOrigin.y + 1, z: bankOrigin.z + 11 }), { typeId: "minecraft:wall_sign" });
  }
  for (const c of CUSTOMER_CHAIRS) {
    map.set(k({ x: bankOrigin.x + c.x, y: bankOrigin.y + c.y, z: bankOrigin.z + c.z }), { typeId: "minecraft:birch_stairs" });
    map.set(k({ x: bankOrigin.x + c.x - 1, y: bankOrigin.y + c.y, z: bankOrigin.z + c.z }), { typeId: "minecraft:wall_sign" });
    map.set(k({ x: bankOrigin.x + c.x + 1, y: bankOrigin.y + c.y, z: bankOrigin.z + c.z }), { typeId: "minecraft:wall_sign" });
  }
  for (const x of COUNTER_BAY_XS) {
    map.set(k({ x: bankOrigin.x + x, y: bankOrigin.y + 1, z: bankOrigin.z + 14 }), { typeId: "minecraft:quartz_block" });
    map.set(k({ x: bankOrigin.x + x, y: bankOrigin.y + 1, z: bankOrigin.z + 15 }), { typeId: "minecraft:quartz_stairs" });
    map.set(k({ x: bankOrigin.x + x, y: bankOrigin.y + 2, z: bankOrigin.z + 14 }), { typeId: "minecraft:air" });
    map.set(k({ x: bankOrigin.x + x, y: bankOrigin.y + 3, z: bankOrigin.z + 14 }), { typeId: "minecraft:white_stained_glass_pane" });
  }
  for (const x of [2, 32]) {
    for (let y = 1; y <= 7; y++) {
      for (let z = 16; z <= 25; z++) {
        map.set(k({ x: bankOrigin.x + x, y: bankOrigin.y + y, z: bankOrigin.z + z }), { typeId: "minecraft:quartz_block" });
      }
    }
  }

  const monumentOrigin = { x: 5050, y: 150, z: 5000 };
  for (let x = 2; x <= 9; x++) {
    for (let y = 2; y <= 9; y++) {
      const framePos = { x: monumentOrigin.x + x, y: monumentOrigin.y + y, z: monumentOrigin.z + 2 };
      const backingPos = { x: monumentOrigin.x + x, y: monumentOrigin.y + y, z: monumentOrigin.z + 1 };
      map.set(k(backingPos), { typeId: "minecraft:polished_deepslate", setType: () => {} });
      map.set(k(framePos), monumentFrameCallback(x, y));
    }
  }

  return {
    getDimension: () => ({
      getBlock: (p) => {
        const blk = map.get(k(p)) || { typeId: "minecraft:air", setType: () => {} };
        if (typeof blk.setType !== "function") blk.setType = () => {};
        return blk;
      }
    }),
    tickingAreaManager: {
      createTickingArea: async () => {},
      removeTickingArea: async () => {},
    },
    structureManager: {
      get: (id) => ({ id }),
      place: () => {},
    }
  };
}

const mockSystem = {
  runTimeout: (fn) => { fn(); return 0; }
};

// Probe Integration 1: Clean pass
{
  const world1 = createMockWorld((x, y) => makeFakeFrame({ facing_direction: 3, item_frame_map_bit: false }));
  const receipt1 = await runRemodeledBankProbe(world1, mockSystem);
  assert(receipt1.candidate_placed === true, "PI1 candidate_placed");
  assert(receipt1.monument_placed === true, "PI1 monument_placed");
  assert(receipt1.removals_verified === 61, "PI1 removals");
  assert(receipt1.staff_chairs_verified === 15, "PI1 staff chairs");
  assert(receipt1.customer_chairs_verified === 15, "PI1 customer chairs");
  assert(receipt1.counter_bays_verified === 5, "PI1 bays");
  assert(receipt1.quartz_wall_backing_verified === 140, "PI1 walls");
  assert(receipt1.monument_frames_verified === 64, "PI1 monument frames");
  assert(receipt1.empty_frames_verified === 64, "PI1 empty frames");
  assert(receipt1.geometry_passed === true, "PI1 geometry_passed");
  assert(receipt1.clean_removal_verified === true, "PI1 clean removal");
  assert(receipt1.passed === true, "PI1 passed");
  assert(receipt1.map_data_qualified === false, "PI1 map data unqualified");
  assert(receipt1.map_data_status === "UNQUALIFIED", "PI1 map status");
  assert(receipt1.errors.length === 0, "PI1 errors 0");
  assert(receipt1.observed_frame_states.length === 64, "PI1 observed 64");
  assert(receipt1.frame_state_counts.facing_3_verified === 64, "PI1 facing 64");
  assert(receipt1.frame_state_counts.map_bit_empty_verified === 64, "PI1 mapBit 64");
}

// Probe Integration 2: Failclosed missing state at (2, 2)
{
  const world2 = createMockWorld((x, y) => (x === 2 && y === 2)
    ? makeFakeFrame({ facing_direction: 3 })
    : makeFakeFrame({ facing_direction: 3, item_frame_map_bit: false }));
  const receipt2 = await runRemodeledBankProbe(world2, mockSystem);
  assert(receipt2.empty_frames_verified === 63, "PI2 empty frames 63");
  assert(receipt2.geometry_passed === false, "PI2 geometry_passed false");
  assert(receipt2.passed === false, "PI2 passed false");
  assert(receipt2.errors.some(e => e.includes("item_frame_map_bit undefined != false")), "PI2 error text");
}

// Probe Integration 3: Failclosed throw at (3, 3)
{
  const world3 = createMockWorld((x, y) => (x === 3 && y === 3)
    ? makeFakeFrame({}, true)
    : makeFakeFrame({ facing_direction: 3, item_frame_map_bit: false }));
  const receipt3 = await runRemodeledBankProbe(world3, mockSystem);
  assert(receipt3.empty_frames_verified === 63, "PI3 empty frames 63");
  assert(receipt3.geometry_passed === false, "PI3 geometry_passed false");
  assert(receipt3.passed === false, "PI3 passed false");
  assert(receipt3.errors.some(e => e.includes("permutation getState threw qualification error")), "PI3 error text");
}

// Probe Integration 4: Failclosed wrong facing at (4, 4)
{
  const world4 = createMockWorld((x, y) => (x === 4 && y === 4)
    ? makeFakeFrame({ facing_direction: 2, item_frame_map_bit: false })
    : makeFakeFrame({ facing_direction: 3, item_frame_map_bit: false }));
  const receipt4 = await runRemodeledBankProbe(world4, mockSystem);
  assert(receipt4.empty_frames_verified === 63, "PI4 empty frames 63");
  assert(receipt4.geometry_passed === false, "PI4 geometry_passed false");
  assert(receipt4.passed === false, "PI4 passed false");
  assert(receipt4.errors.some(e => e.includes("facing_direction 2 != 3")), "PI4 error text");
}

// Probe Integration 5: Failclosed filled map claim at (5, 5)
{
  const world5 = createMockWorld((x, y) => (x === 5 && y === 5)
    ? makeFakeFrame({ facing_direction: 3, item_frame_map_bit: 1 })
    : makeFakeFrame({ facing_direction: 3, item_frame_map_bit: false }));
  const receipt5 = await runRemodeledBankProbe(world5, mockSystem);
  assert(receipt5.empty_frames_verified === 63, "PI5 empty frames 63");
  assert(receipt5.geometry_passed === false, "PI5 geometry_passed false");
  assert(receipt5.passed === false, "PI5 passed false");
  assert(receipt5.errors.some(e => e.includes("empty frame must not claim filled map")), "PI5 error text");
}

console.log("ACTUAL_PROBE_VALIDATOR_AND_INTEGRATION_TESTS_PASS");
'''
            (tmp_path / 'runner.mjs').write_text(runner_code)

            res = subprocess.run([node_bin, str(tmp_path / 'runner.mjs')], capture_output=True, text=True)
            self.assertEqual(res.returncode, 0, f"Node probe test failed:\nstdout: {res.stdout}\nstderr: {res.stderr}")
            self.assertIn("ACTUAL_PROBE_VALIDATOR_AND_INTEGRATION_TESTS_PASS", res.stdout)


if __name__ == '__main__':
    unittest.main()
