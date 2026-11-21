"""Strict qualification test suite for lobby remodel.

Uses in-memory reconstructed bank asset from the raw LevelDB fragment stream.
Does NOT depend on ignored or pre-existing generated files.
Verifies exact allowlist diff counts, chair preservation, determinism,
unaffected byte invariance, multi-layer overlay contracts, quartz wall proof,
and error handling for unexpected input.
"""
from copy import deepcopy
import hashlib
from pathlib import Path
import sys
import unittest

BASE = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(BASE / 'tools'))
sys.path.insert(0, str(BASE / 'tools/packaging'))

import prepare_bank
import bank_template as bt
import nbt_codec
import lobby_remodel


class TestLobbyRemodel(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # In-memory reconstruction from raw LevelDB fragment stream
        raw_path = BASE / 'economy_bp' / 'structures' / 'bank.mcstructure'
        assert raw_path.is_file(), f"Raw bank structure missing at {raw_path}"
        raw_bytes = raw_path.read_bytes()
        clean = prepare_bank.dechunk_raw_bytes(raw_bytes)
        cand, origin, derived_z = prepare_bank.parse_candidate_and_derive_origin(clean)
        cls.reconstructed = prepare_bank.reconstruct_asset(cand, origin)
        assert bt.sha(cls.reconstructed) == bt.SOURCE_SHA256

        # Baseline empty template in memory
        cls.empty_bytes, cls.sanitization = bt.build_empty_template(cls.reconstructed)
        cls.empty_sha = bt.sha(cls.empty_bytes)
        assert cls.empty_sha == lobby_remodel.EMPTY_TEMPLATE_SHA256

    def test_diff_counts_and_allowlist_receipt(self):
        """Verify exact diff counts: 61 modified, 57 air, 4 quartz, 31 metadata deleted."""
        remodeled_bytes, receipt = lobby_remodel.remodel_empty_bank(self.empty_bytes)

        self.assertEqual(bt.sha(self.empty_bytes), self.empty_sha)
        self.assertEqual(receipt['sourceSha256'], self.empty_sha)
        self.assertEqual(receipt['remodeledSha256'], bt.sha(remodeled_bytes))
        self.assertEqual(receipt['remodeledSha256'], lobby_remodel.REMODELED_TEMPLATE_SHA256)
        self.assertFalse(receipt['pipelineWired'], "Packaging pipeline must remain unwired until Wave 5 Owner E")

        diff = receipt['diffCounts']
        self.assertEqual(diff['totalModified'], 61)
        self.assertEqual(diff['replacedWithAir'], 57)
        self.assertEqual(diff['replacedWithQuartz'], 4)
        self.assertEqual(diff['obsoleteMetadataDeleted'], 31)

        groups = diff['groupCounts']
        self.assertEqual(groups['group1_front_benches'], 40)
        self.assertEqual(groups['group2_freestanding'], 10)
        self.assertEqual(groups['group3_atm_tickets'], 8)
        self.assertEqual(groups['extra_removals'], 3)

        # Layer changed counts in diffCounts
        self.assertEqual(diff['layerChangedCounts'][0], 61)

        # Exact diff report for every layer in receipt
        self.assertEqual(len(receipt['layerReports']), 1)
        self.assertEqual(receipt['layerReports'][0]['layerIndex'], 0)
        self.assertEqual(receipt['layerReports'][0]['layerName'], 'primary')
        self.assertEqual(receipt['layerReports'][0]['totalChanged'], 61)

        # Verify exact block counts within groups
        air_blocks = [b for b in receipt['replacedBlocks'] if b['to'] == 'minecraft:air']
        quartz_blocks = [b for b in receipt['replacedBlocks'] if b['to'] == 'minecraft:quartz_block']
        self.assertEqual(len(air_blocks), 57)
        self.assertEqual(len(quartz_blocks), 4)

        # Quartz replacements are exactly the 4 recessed openings at z=14
        quartz_coords = {(b['position']['x'], b['position']['y'], b['position']['z']) for b in quartz_blocks}
        self.assertEqual(quartz_coords, {(4, 1, 14), (4, 2, 14), (7, 1, 14), (7, 2, 14)})

    def test_preserved_chairs_and_fixtures(self):
        """Strictly verify all 5 staff chairs, 5 customer chairs, bays, and quartz walls."""
        remodeled_bytes, receipt = lobby_remodel.remodel_empty_bank(self.empty_bytes)
        _, root = bt.NBTReader(remodeled_bytes).parse_root()
        view = bt.Structure(root)

        # Staff chairs (z=11, y=1)
        for x in [11, 15, 19, 23, 27]:
            self.assertEqual(view.at((x, 1, 11), 0), 'minecraft:birch_stairs')
            self.assertEqual(view.at((x - 1, 1, 11), 0), 'minecraft:wall_sign')
            self.assertEqual(view.at((x + 1, 1, 11), 0), 'minecraft:wall_sign')

        # Customer chairs (y=1)
        customer_chairs = [(11, 1, 16), (15, 1, 17), (19, 1, 16), (23, 1, 17), (27, 1, 16)]
        for x, y, z in customer_chairs:
            self.assertEqual(view.at((x, y, z), 0), 'minecraft:birch_stairs')
            self.assertEqual(view.at((x - 1, y, z), 0), 'minecraft:wall_sign')
            self.assertEqual(view.at((x + 1, y, z), 0), 'minecraft:wall_sign')

        # Counter bays (z in (14, 15), x in 11, 15, 19, 23, 27)
        for x in [11, 15, 19, 23, 27]:
            self.assertEqual(view.at((x, 1, 14), 0), 'minecraft:quartz_block')
            self.assertEqual(view.at((x, 1, 15), 0), 'minecraft:quartz_stairs')
            self.assertEqual(view.at((x, 2, 14), 0), 'minecraft:air')
            self.assertEqual(view.at((x, 3, 14), 0), 'minecraft:white_stained_glass_pane')

        # Preserved fixtures receipt check
        pf = receipt['preservedFixtures']
        self.assertEqual(pf['staffChairsCount'], 15)
        self.assertEqual(pf['customerChairsCount'], 15)
        self.assertEqual(pf['counterBaysCount'], 5)
        self.assertEqual(pf['quartzWallBlocksCount'], 140)
        self.assertTrue(pf['wallsVerified'])

    def test_preserved_quartz_walls_tampering_fails(self):
        """Negative test proving truthful quartz wall integrity check detects compromised cells."""
        _, root = bt.NBTReader(self.empty_bytes).parse_root()
        view = bt.Structure(root)

        # Baseline check passes
        pf = lobby_remodel.verify_preserved_fixtures(view)
        self.assertTrue(pf['wallsVerified'])
        self.assertEqual(pf['quartzWallBlocksCount'], 140)

        # Tampering with wall at x=2 raises ValueError
        dirt_idx = view.names.index('minecraft:air')  # non-quartz block
        orig_val = view.layers[0][bt.Structure.index((2, 3, 20))]
        try:
            view.layers[0][bt.Structure.index((2, 3, 20))] = dirt_idx
            with self.assertRaisesRegex(ValueError, r"Solid quartz wall compromised at \(2, 3, 20\)"):
                lobby_remodel.verify_preserved_fixtures(view)
        finally:
            view.layers[0][bt.Structure.index((2, 3, 20))] = orig_val

        # Tampering with wall at x=32 raises ValueError
        orig_val_32 = view.layers[0][bt.Structure.index((32, 5, 24))]
        try:
            view.layers[0][bt.Structure.index((32, 5, 24))] = dirt_idx
            with self.assertRaisesRegex(ValueError, r"Solid quartz wall compromised at \(32, 5, 24\)"):
                lobby_remodel.verify_preserved_fixtures(view)
        finally:
            view.layers[0][bt.Structure.index((32, 5, 24))] = orig_val_32

    def test_all_outside_allowlist_indices_and_metadata_strictly_identical(self):
        """Every single block index and block entity outside the 61 allowlist coords must be untouched."""
        remodeled_bytes, _ = lobby_remodel.remodel_empty_bank(self.empty_bytes)

        _, orig_root = bt.NBTReader(self.empty_bytes).parse_root()
        _, remo_root = bt.NBTReader(remodeled_bytes).parse_root()

        orig_view = bt.Structure(orig_root)
        remo_view = bt.Structure(remo_root)

        allowlist_indices = {bt.Structure.index(coord) for coord in lobby_remodel.ALL_REMOVALS}
        self.assertEqual(len(allowlist_indices), 61)

        identical_blocks = 0
        modified_blocks = 0
        for idx in range(lobby_remodel.TOTAL_INDICES):
            orig_val = orig_view.layers[0][idx]
            remo_val = remo_view.layers[0][idx]
            if idx in allowlist_indices:
                modified_blocks += 1
                self.assertNotEqual(orig_val, remo_val, f"Index {idx} in allowlist was not modified")
            else:
                identical_blocks += 1
                self.assertEqual(orig_val, remo_val, f"Index {idx} outside allowlist differed: {orig_val} != {remo_val}")

        self.assertEqual(modified_blocks, 61)
        self.assertEqual(identical_blocks, 39072 - 61)

        # Check block_position_data
        orig_bpd = orig_view.default['block_position_data'][1]
        remo_bpd = remo_view.default['block_position_data'][1]

        # All remaining keys in remo_bpd must exist and be identical in orig_bpd
        for k, v in remo_bpd.items():
            self.assertNotIn(int(k), allowlist_indices, f"Obsolete TE index {k} still present in remodeled metadata")
            self.assertIn(k, orig_bpd, f"Unexpected new TE key {k} in remodeled metadata")
            self.assertEqual(v, orig_bpd[k], f"TE metadata modified at key {k}")

        # The difference in keys must be exactly the 31 deleted allowlist TE entries
        deleted_keys = set(orig_bpd.keys()) - set(remo_bpd.keys())
        self.assertEqual(len(deleted_keys), 31)
        self.assertEqual({int(k) for k in deleted_keys}, {idx for idx in allowlist_indices if str(idx) in orig_bpd})

    def test_secondary_layer_overlay_contract_and_full_array_invariance(self):
        """Prove actual secondary layer before/after full array: never copy quartz solid into overlay."""
        _, root = bt.NBTReader(self.empty_bytes).parse_root()
        # Add secondary layer (layer 1) to block_indices in root
        primary_indices = root['structure'][1]['block_indices'][1][1][0]
        # Create secondary layer initialized to -1 (absent)
        secondary_layer = [-1] * lobby_remodel.TOTAL_INDICES

        # Mark 10 non-allowlist coordinates with secondary overlay
        outside_test_coords = [(1, 1, 1), (2, 2, 2), (10, 5, 10), (15, 6, 15), (20, 7, 20),
                               (25, 8, 25), (30, 9, 30), (5, 10, 5), (6, 11, 6), (7, 12, 7)]
        for c in outside_test_coords:
            secondary_layer[bt.Structure.index(c)] = 1

        # Mark 2 allowlist air coordinates with secondary overlay to verify clearing
        cleared_test_coords = [(5, 1, 21), (3, 3, 19)]
        for c in cleared_test_coords:
            secondary_layer[bt.Structure.index(c)] = 1

        # At the 4 quartz fill coordinates, ensure secondary layer starts as -1
        quartz_coords = [(4, 1, 14), (4, 2, 14), (7, 1, 14), (7, 2, 14)]
        for c in quartz_coords:
            secondary_layer[bt.Structure.index(c)] = -1

        # Attach secondary layer
        root['structure'][1]['block_indices'][1][1].append(secondary_layer)

        two_layer_view = bt.Structure(root)
        self.assertEqual(len(two_layer_view.layers), 2)
        quartz_idx = two_layer_view.names.index('minecraft:quartz_block')

        initial_secondary = list(two_layer_view.layers[1])

        # Apply remodel
        replaced, deleted, layer_reports = lobby_remodel.apply_lobby_remodel(two_layer_view)

        # 1. Primary layer: exactly 61 modified
        self.assertEqual(layer_reports[0]['layerIndex'], 0)
        self.assertEqual(layer_reports[0]['totalChanged'], 61)

        # 2. Secondary layer: exact diff report
        self.assertEqual(layer_reports[1]['layerIndex'], 1)
        self.assertEqual(layer_reports[1]['layerName'], 'secondary_layer_1')
        # Only the 2 allowlist coordinates with initial value 1 were changed to -1
        self.assertEqual(layer_reports[1]['totalChanged'], 2)
        cleared_indices = {bt.Structure.index(c) for c in cleared_test_coords}
        self.assertEqual(set(layer_reports[1]['changedIndices']), cleared_indices)

        # 3. Full array verification of secondary layer:
        allowlist_indices = {bt.Structure.index(c) for c in lobby_remodel.ALL_REMOVALS}
        for idx in range(lobby_remodel.TOTAL_INDICES):
            sec_val = two_layer_view.layers[1][idx]
            if idx in allowlist_indices:
                # All allowlist positions must be -1 (absent) in secondary layer
                self.assertEqual(sec_val, -1, f"Secondary layer at allowlist idx {idx} not cleared to -1: {sec_val}")
                # NEVER quartz solid
                self.assertNotEqual(sec_val, quartz_idx, f"Quartz solid duplicated into secondary layer at idx {idx}")
            else:
                # Outside allowlist must be strictly identical before and after
                self.assertEqual(sec_val, initial_secondary[idx], f"Secondary layer outside allowlist modified at idx {idx}")

        # The 10 outside overlay coordinates remain intact
        for c in outside_test_coords:
            self.assertEqual(two_layer_view.layers[1][bt.Structure.index(c)], 1)

    def test_extra_overlay_cannot_bypass_source_pin(self):
        """Extra overlay case cannot bypass source pin: strictly pinned to EMPTY_TEMPLATE_SHA256."""
        _, root = bt.NBTReader(self.empty_bytes).parse_root()
        root['structure'][1]['block_indices'][1][1].append([-1] * lobby_remodel.TOTAL_INDICES)
        extra_overlay_bytes = nbt_codec.NBTWriter().to_bytes("", root)
        extra_overlay_sha = bt.sha(extra_overlay_bytes)
        self.assertNotEqual(extra_overlay_sha, lobby_remodel.EMPTY_TEMPLATE_SHA256)

        # 1. Default call fails on SHA-256 mismatch
        with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
            lobby_remodel.remodel_empty_bank(extra_overlay_bytes)

        # 2. Attempting to pass tampered hash fails pinned baseline check
        with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
            lobby_remodel.remodel_empty_bank(extra_overlay_bytes, expected_source_sha256=extra_overlay_sha)

        # 3. Explicitly passing correct hash with tampered bytes still fails input digest check
        with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
            lobby_remodel.remodel_empty_bank(extra_overlay_bytes, expected_source_sha256=lobby_remodel.EMPTY_TEMPLATE_SHA256)

    def test_source_unchanged_and_determinism(self):
        """Remodel is pure: does not mutate source bytes and produces bit-for-bit identical results."""
        copy_bytes = bytes(self.empty_bytes)
        first_remodeled, receipt1 = lobby_remodel.remodel_empty_bank(self.empty_bytes)
        self.assertEqual(self.empty_bytes, copy_bytes, "Source bytes were mutated in place")

        second_remodeled, receipt2 = lobby_remodel.remodel_empty_bank(self.empty_bytes)
        self.assertEqual(first_remodeled, second_remodeled, "Remodel output is non-deterministic")
        self.assertEqual(receipt1['remodeledSha256'], receipt2['remodeledSha256'])
        self.assertEqual(receipt1['diffCounts'], receipt2['diffCounts'])

    def test_actual_source_in_memory_reconstruction(self):
        """Ensure reconstruction from LevelDB raw fragment stream is pure and matches proven digest."""
        self.assertEqual(bt.sha(self.reconstructed), bt.SOURCE_SHA256)
        self.assertEqual(len(self.reconstructed), 271242)
        self.assertEqual(self.empty_sha, lobby_remodel.EMPTY_TEMPLATE_SHA256)
        self.assertEqual(len(self.empty_bytes), 224448)
        self.assertEqual(self.sanitization['removedEntities'], 20)
        self.assertEqual(self.sanitization['emptiedInventories'], 35)

    def test_malformed_and_unexpected_input_fails_closed(self):
        """Validation fails closed on SHA mismatch, preimage mismatch, or corrupt input."""
        # 1. SHA mismatch with explicit wrong hash
        with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
            lobby_remodel.remodel_empty_bank(self.empty_bytes, expected_source_sha256="0" * 64)

        # 2. Source mutation fails digest before block type:
        # Pinned source baseline catches tampered bytes before block type inspection
        for bad_coord in [(5, 1, 21), (3, 3, 19), (4, 1, 14), (4, 2, 13)]:
            _, root = bt.NBTReader(self.empty_bytes).parse_root()
            view = bt.Structure(root)
            idx = bt.Structure.index(bad_coord)
            quartz_idx = view.names.index('minecraft:quartz_block')
            view.layers[0][idx] = 0 if view.layers[0][idx] != 0 else quartz_idx
            tampered_bytes = nbt_codec.NBTWriter().to_bytes("", root)

            with self.subTest(bad_coord=bad_coord), self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
                lobby_remodel.remodel_empty_bank(tampered_bytes)

        # 3. Direct structure preimage mismatch catches wrong source block type
        for bad_coord in [(5, 1, 21), (3, 3, 19), (4, 1, 14), (4, 2, 13)]:
            _, root = bt.NBTReader(self.empty_bytes).parse_root()
            view = bt.Structure(root)
            idx = bt.Structure.index(bad_coord)
            quartz_idx = view.names.index('minecraft:quartz_block')
            view.layers[0][idx] = 0 if view.layers[0][idx] != 0 else quartz_idx

            with self.subTest(preimage_coord=bad_coord), self.assertRaisesRegex(ValueError, "Source block mismatch at"):
                lobby_remodel.apply_lobby_remodel(view)

        # 4. Truncated / invalid NBT bytes
        with self.assertRaises(Exception):
            lobby_remodel.remodel_empty_bank(self.empty_bytes[:500])

        # 5. Empty bytes
        with self.assertRaises(Exception):
            lobby_remodel.remodel_empty_bank(b"")

        # 6. Missing required palette entry
        _, root = bt.NBTReader(self.empty_bytes).parse_root()
        view = bt.Structure(root)
        for entry in view.palette:
            if entry['name'][1] == 'minecraft:quartz_block':
                entry['name'] = (8, 'minecraft:stone')
        view.names = [entry['name'][1] for entry in view.palette]
        with self.assertRaisesRegex(ValueError, "minecraft:quartz_block not found"):
            lobby_remodel.apply_lobby_remodel(view)


if __name__ == '__main__':
    unittest.main()
