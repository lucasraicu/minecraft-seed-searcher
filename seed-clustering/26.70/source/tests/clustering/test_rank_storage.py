"""Tests for ranked storage, inventory, campaign adapters, learning.sqlite, discoveries and recovery."""
import copy
import json
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import numpy as np

from seed_search.clustering import (
    batch,
    campaign as C,
    fresh,
    policy as P,
    rank_campaign as RC,
    rank_discovery as RD,
    rank_inventory as RI,
    rank_learning as RL,
    rank_recovery as RR,
    rank_stages as RSG,
    rank_storage as RS,
    runs,
    sampling as S,
    shadow,
)


def _synthetic_score_fn(ids, *, detailed, threads=1, origin=-976, variant='base', diagnostics=False):
    """Deterministic test score_fn returning signed int32 keys (with INT32_MIN infeasibles & ties)."""
    arr = np.asarray(ids, dtype=np.uint32)
    keys = np.empty(len(arr), dtype=np.int32)
    diag_list = []
    shift = {'base': 0, 'A': 5000, 'B': -5000, 'C': 12000}.get(variant, 0)
    for i, low in enumerate(arr.tolist()):
        h = S.mix64(low ^ (0x1111 if detailed else 0x2222))
        if low % 17 == 0:
            k = RS.INT32_MIN
        elif low % 13 == 0:
            # Force negative & tied keys across different variants.
            k = -250_000 + shift
        else:
            raw = int((h % 8_000_000)) - 2_000_000 + shift
            if detailed:
                raw += int((S.mix64(low ^ 0x99) % 20_000)) - 10_000
            k = max(RS.INT32_MIN + 1, min(RS.INT32_MAX, raw))
        keys[i] = k
        if diagnostics:
            diag_list.append({
                'peak_log_q': None if k == RS.INT32_MIN else k + 100,
                'stronghold_term_q': None if not detailed else 125_000,
                'stronghold_term': None if not detailed else 0.125,
                'nether_term_q': 250_000,
                'nether_term': 0.25,
                'village_sim_term_q': None if not detailed else 50_000,
                'center_x': -976 + 64 * int(h % 31),
                'center_z': -976 + 64 * int((h >> 8) % 31),
                'feasible_centers': 0 if k == RS.INT32_MIN else 1 + int(h % 960),
                'effective_centers': None if k == RS.INT32_MIN else 12.5,
                'center_counts': [1, 2, 3, 4, 1, 2, 3, 4, 2, 1],
                'basement_eligible': 1,
                'stronghold_count': 2,
                'weighted_counts': [0.5, 1.0, 2.25, 0.75, 0.5, 1.25, 2.0, 1.5, 1.0, 0.5],
            })
    if diagnostics:
        return keys, diag_list
    return keys


class _StockFake:
    """Test-only stock evaluator matching shadow.verify_stock and campaign.ranking_record contracts."""
    threads, openmp = 1, True

    def __init__(self, rate=3, empty=(), score_boost=0):
        self.rate, self.empty = rate, frozenset(empty)
        self.name = 'reference-omp'
        self.score_boost = score_boost
        self.polish_calls = 0
        self.identity = {
            'kind': 'synthetic-stock-test',
            'evaluator': 'reference-omp',
            'rate': rate,
            'empty': sorted(self.empty),
            'synthetic': False,
            'prototype': {'openmp': True},
            'ranking': C.RANKING,
        }

    def _record(self, index, seed, h):
        signed_str = str(S.signed(seed))
        return {
            'seed': signed_str,
            'index': index,
            'anchors': [{
                'qualification': 'PREDICTED',
                'baseline_score_observed': 650 + 25 * int((h >> 8) & 7) + self.score_boost,
                'deficit_categories': [],
                'radial_key': int((h >> 40) & 0xffff),
                'origin_distance_squared': int((h >> 20) & 0xfffff),
                'evaluation_center': [0, 0],
                'id': signed_str,
                'required_structures': {'mansion': {'predicted_viable': True}},
                'optional_structures': {},
                'required_nether_structures': {},
                'biomes': {'sampling': {'complete_defined_lattice': True, 'samples': [{'id': 1}, {'id': 4}]}},
                'nether_biomes': {'sample_count': 2, 'sampling': {'samples': [{'id': 8}, {'id': 170}]}},
            }],
        }

    def evaluate(self, seeds, start):
        out = []
        verdicts = []
        for off, seed in enumerate(int(s) for s in seeds):
            h = S.mix64(seed)
            if (seed & S.M32) not in self.empty and h % self.rate == 0:
                rec = self._record(start + off, seed, h)
                out.append((off, C.ranking_record(rec), rec))
                verdicts.append([off, 1, 1])
        arr = np.asarray(seeds, dtype=np.uint64)
        return out, {
            'version': 'synthetic-receipt-v2',
            'inputs': len(seeds),
            'retained_inputs': len(out),
            'retained_anchors': len(out),
            'discovered_anchors': len(out),
            'verdicts': verdicts,
            'input_decisions_sha256': C.verdict_digest(arr, verdicts),
        }

    def polish(self, index, seed):
        self.polish_calls += 1
        rec = self._record(index, int(seed) & S.M64, S.mix64(int(seed) & S.M64))
        rec['anchors'][0]['baseline_score_observed'] += 1
        rec['polished'] = 'synthetic'
        return rec


class _UpperFake(_StockFake):
    """Matched upper-half test evaluator paired with _StockFake."""

    def __init__(self, rate=3, empty=(), score_boost=0):
        super().__init__(rate=rate, empty=empty, score_boost=score_boost)
        self.name = 'upper'
        self.identity['evaluator'] = 'upper'
        self.identity['prototype'] = {'openmp': True, 'upper_half_version': 1}


class _Crash(RuntimeError):
    pass


class TestRankedStorageAndStages(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.base = Path(self._tmp.name).resolve()
        self.data_dir = self.base / 'clustering-data'
        self.runs_root = self.data_dir / 'seed-clustering-26.70' / 'runs'
        self.ranked_root = self.data_dir / 'seed-clustering-26.70' / 'ranked'
        self.runs_root.mkdir(parents=True, exist_ok=True)
        self.ranked_root.mkdir(parents=True, exist_ok=True)

        self._p_data = mock.patch.object(runs, 'DATA', self.data_dir)
        self._p_runs = mock.patch.object(runs, 'RUNS_ROOT', self.runs_root)
        self._p_data.start()
        self._p_runs.start()

    def tearDown(self):
        self._p_runs.stop()
        self._p_data.stop()
        self._tmp.cleanup()

    def test_storage_64b_and_16b_roundtrip_and_missing_sentinels(self):
        rec = RS.pack_top_record(
            low32=0xDEADBEEF,
            detailed_key=-123456,
            prelim_key=-200000,
            peak_log_q=-100000,
            stronghold_term_q=None,
            nether_term_q=45000,
            village_sim_term_q=None,
            center_x=-976,
            center_z=944,
            feasible_centers=42,
            effective_centers=18.25,
            center_counts=[1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
            basement_eligible=3,
            stronghold_count=None,
            weighted_counts=[0.25, 1.5, None, 2.0, 0.0, 1.25, 3.0, 4.0, 1.0, 0.5],
            scan_index=99999,
        )
        self.assertEqual(rec.nbytes, 64)
        out = RS.unpack_top_record(rec)
        self.assertEqual(out['low32'], 0xDEADBEEF)
        self.assertEqual(out['detailed_key'], -123456)
        self.assertEqual(out['center'], [-976, 944])
        self.assertEqual(out['basement_eligible'], 3)
        self.assertIsNone(out['stronghold_term_q'])
        self.assertIsNone(out['village_sim_term_q'])
        self.assertIsNone(out['stronghold_count'])
        self.assertIsNone(out['weighted_counts'][2])
        self.assertEqual(out['weighted_counts'][0], 0.25)
        self.assertTrue(out['flags'] & RS.FLAG_MISSING_STRONGHOLD)
        self.assertTrue(out['flags'] & RS.FLAG_MISSING_VILLAGE_SIM)

        feat = RS.pack_feature_record(
            weighted_counts=[1.0, None, 2.5, 0.0, 0.25, 1.0, 2.0, 3.0, 4.0, 0.5],
            stronghold_term=None,
            nether_term=0.5,
            feasible_centers=961,
            effective_centers=20.0,
        )
        self.assertEqual(feat.nbytes, 16)
        f_out = RS.unpack_feature_record(feat)
        self.assertIsNone(f_out['stronghold_term'])
        self.assertIsNone(f_out['weighted_counts'][1])
        self.assertEqual(f_out['nether_term'], 0.5)
        self.assertEqual(f_out['feasible_centers'], 961)
        self.assertEqual(f_out['effective_centers'], 20.0)
        self.assertTrue(f_out['flags'] & RS.FLAG_MISSING_STRONGHOLD)

    def test_monotone_quantizer_original_keys_and_cutoff_bin_regeneration(self):
        q = RS.MonotoneQuantizer(-1_000_000, 1_000_000)
        # Include INT32_MIN, negative values, clamped extremes, and high-bit uint32 low32s.
        ids = np.array([0x90000001, 0x80000002, 5, 3, 10, 20, 30, 40], dtype=np.uint32)
        raw_keys = np.array([RS.INT32_MIN, -500_000, -500_000, -100, 0, 500_000, 500_001, 2_000_000], dtype=np.int32)
        codes = q.encode(raw_keys)
        self.assertEqual(int(codes[0]), RS.PRELIM_UNAVAILABLE)
        self.assertTrue(np.all(codes[1:] >= 1))
        # Monotonicity: sorted raw keys yield non-decreasing codes.
        self.assertTrue(np.all(codes[1:-1] <= codes[2:]))

        # Original key selection orders signed negative keys properly and ties by ascending uint32 ID.
        idx, info = RS.select_original_keys(ids, raw_keys, 5)
        self.assertEqual(ids[idx].tolist(), [40, 30, 20, 10, 3])
        self.assertEqual(info['feasible_count'], 7)

        # Cutoff bin regeneration: quantize synthetic scores on 512 IDs, select exact top 40.
        test_ids = S.low32_range('permutation', 0, 512, 12345)
        exact_keys = _synthetic_score_fn(test_ids, detailed=True)
        q2 = RS.MonotoneQuantizer(-3_000_000, 7_000_000)
        q_codes = q2.encode(exact_keys)

        exact_idx, _ = RS.select_original_keys(test_ids, exact_keys, 40)
        regen_idx, regen_info = RS.select_from_quantized_bin(
            test_ids, q_codes, 40, _synthetic_score_fn, detailed=True
        )
        self.assertGreater(regen_info['regenerated'], 0)
        # Set of top-40 IDs must match uncompressed original-key selection identically.
        self.assertEqual(set(test_ids[regen_idx].tolist()), set(test_ids[exact_idx].tolist()))

    def test_concentrated_top_and_resume(self):
        path = self.ranked_root / 'all-in-first'
        ids = S.low32_range('permutation', 0, 400, RI.DEFAULT_KEY)
        lookup = {int(low): 400 - j for j, low in enumerate(ids)}

        def ordered(lows, **kwargs):
            return np.array([lookup[int(low)] for low in lows], dtype=np.int32)

        for attempt in range(2):
            result = RI.build_inventory(path, ordered, count=400, block_size=100, group_size=100)
            self.assertEqual(len(result['rebuilt_groups']), 0 if attempt else 4)
            self.assertTrue(RI.verify_inventory(path)['verified'])
            np.testing.assert_array_equal(RI.load_top_records(path)['low32'], ids[:4])
            self.assertFalse(list(path.rglob('top_candidates.bin')))

    def test_streamed_inventory_corrupt_partial_restart_and_bounded_topk(self):
        # Verify root guards refuse runs/ and source tree.
        with self.assertRaises(RI.InventoryError):
            RI.check_ranked_root(self.runs_root / 'bad')
        with self.assertRaises(RI.InventoryError):
            RI.check_ranked_root(runs.ROOT)

        scan_dir = self.ranked_root / 'scan-test-1'
        res = RSG.stage_build_inventory(
            scan_dir,
            _synthetic_score_fn,
            scan_id='scan-test-1',
            start=0,
            count=384,
            key=RI.DEFAULT_KEY,
            block_size=64,
            group_size=128,
            pass_fraction=0.10,
            top_fraction=0.05,
            include_features=True,
        )
        self.assertEqual(res['build']['groups'], 3)
        self.assertEqual(res['build']['rebuilt_groups'], [0, 1, 2])
        self.assertTrue(res['verify']['verified'])

        # Check reconstructed block IDs and global top1pct against brute-force uncompressed reference.
        blk0_ids = RI.reconstruct_block_ids(scan_dir, 0)
        self.assertEqual(len(blk0_ids), 64)
        all_surv = RI.load_all_survivors(scan_dir)
        top_k = len(RI.load_top_records(scan_dir))
        ref_idx, _ = RS.select_original_keys(all_surv['low32'], all_surv['detailed_key'], top_k)
        self.assertEqual(RI.load_top_records(scan_dir)['low32'].tolist(), all_surv['low32'][ref_idx].tolist())
        expected_top_bytes = (scan_dir / 'top1pct.bin').read_bytes()

        # Corrupt group 0 survivors.bin and create partial write in group 1 (missing manifest).
        (RS.group_dir(scan_dir, 0) / 'survivors.bin').write_bytes(b'\x00' * 16)
        (RS.group_dir(scan_dir, 1) / 'group_manifest.json').unlink()
        with self.assertRaises(RI.InventoryError):
            RI.verify_inventory(scan_dir)

        # Restart skips verified group 2 and rebuilds only groups 0 and 1.
        restarted = RSG.stage_build_inventory(
            scan_dir,
            _synthetic_score_fn,
            scan_id='scan-test-1',
            start=0,
            count=384,
            key=RI.DEFAULT_KEY,
            block_size=64,
            group_size=128,
            pass_fraction=0.10,
            top_fraction=0.05,
            include_features=True,
        )
        self.assertEqual(restarted['build']['skipped_verified_groups'], [2])
        self.assertEqual(restarted['build']['rebuilt_groups'], [0, 1])
        self.assertEqual((scan_dir / 'top1pct.bin').read_bytes(), expected_top_bytes)

        # Reject audit and reranking strategies under variant='A'.
        audit = RI.audit_rejects(scan_dir, _synthetic_score_fn, sample_count=50, threshold_key=5_500_000)
        self.assertEqual(audit['sampled'], 50)
        unchanged_ids, _ = RI.rerank_from_inventory(scan_dir, _synthetic_score_fn, keep_count=10, strategy='unchanged')
        rescore_ids, rinfo = RI.rerank_from_inventory(
            scan_dir, _synthetic_score_fn, keep_count=10, rescore_budget=20, strategy='top1pct_rescore', variant='A'
        )
        bin_ids, binfo = RI.rerank_from_inventory(
            scan_dir, _synthetic_score_fn, keep_count=10, rescore_budget=20, strategy='quantized_bin_rescore', variant='A'
        )
        self.assertEqual(len(unchanged_ids), 10)
        self.assertEqual(len(rescore_ids), 10)
        self.assertEqual(len(bin_ids), 10)
        self.assertGreater(rinfo['regenerated'], 0)
        self.assertGreater(binfo['bin_regenerated'], 0)

    def test_phase5_disjoint_pilot_interrupted_pair_boundary_and_finish(self):
        # Refuse pilot starting inside reference range unless explicitly overridden.
        with self.assertRaises(RC.RankedScheduleError):
            RC.plan_pilot_blocks(_synthetic_score_fn, start=0, n_blocks=2, block_size=64, picks_per_block=4, depth=8)

        # Include a prior permutation hit to force refill on control/ranked picks.
        cand0 = int(S.low32_range('permutation', RI.PILOT_SCAN_START, RI.PILOT_SCAN_START + 1, RI.DEFAULT_KEY)[0])
        h0, d0 = C.family_schedule(267051, cand0)
        s0 = int(S.full_seeds(cand0, h0, d0, 0, 1)[0])
        x0 = int(fresh.invert_permutation(np.array([s0], dtype=np.uint64))[0])
        perms = [[(x0 - 1) & S.M64, 1, 2]]

        pilot_plan = RSG.stage_phase5_plan(
            _synthetic_score_fn,
            root=self.runs_root,
            include_fixtures=True,
            start=RI.PILOT_SCAN_START,
            n_blocks=4,
            block_size=128,
            picks_per_block=4,
            depth=16,
            pass_fraction=0.25,
            permutations=perms,
        )
        self.assertEqual([b['order'] for b in pilot_plan['blocks']],
                         [['ranked', 'control'], ['control', 'ranked'], ['ranked', 'control'], ['control', 'ranked']])

        ev = _UpperFake(rate=25)
        stock = _StockFake(rate=25)

        tampered = json.loads(json.dumps(pilot_plan))
        tampered['blocks'][0]['units']['ranked'][0]['offset'] ^= 1
        tampered['digest'] = RC.P.digest({k: v for k, v in tampered.items() if k != 'digest'})
        with self.assertRaisesRegex(RC.RankedScheduleError, 'schedule drift'):
            RC.validate_pilot_plan(tampered, excluded=tampered['excluded'], permutations=perms)
        # Simulate crash after creating ranked arm before control arm.
        def crash_after_ranked(name):
            if name == 'after_create_ranked':
                raise _Crash(name)

        with self.assertRaises(_Crash):
            RSG.stage_phase5_create(
                pilot_plan, ranked_run_id='p5-ranked', control_run_id='p5-control',
                evaluator=ev, root=self.runs_root, include_fixtures=True, hook=crash_after_ranked,
            )
        self.assertTrue((self.runs_root / 'p5-ranked').exists())
        self.assertFalse((self.runs_root / 'p5-control').exists())

        # Recover missing counterpart without recreating ranked.
        rec = RR.recover_pilot_pair(
            pilot_plan, ranked_run_id='p5-ranked', control_run_id='p5-control',
            evaluator=ev, root=self.runs_root, include_fixtures=True,
        )
        self.assertEqual(len(rec['created']), 1)
        ranked_path, control_path = rec['ranked_path'], rec['control_path']

        timing_log = self.ranked_root / 'timing.jsonl'
        learning_db = self.ranked_root / 'learning.sqlite'
        for b in range(4):
            step = RSG.stage_phase5_run_block(
                pilot_plan, b, ranked_path=ranked_path, control_path=control_path,
                evaluator=ev, timing_log_path=timing_log, learning_db_path=learning_db,
                scan_manifest_digest='manifest-p5',
            )
            want_state = 'complete' if b == 3 else 'paused'
            self.assertEqual(step['run']['ranked'], want_state)
            self.assertEqual(step['run']['control'], want_state)

        # Interrupted finish #1: stop() aborts during stock verification, consuming replay_cap=64.
        with self.assertRaises(C.CampaignError):
            RC.finish_ranked(
                ranked_path, stock, receipts=1, replay_cap=64, polish_cap=100,
                replay_allowance=100, evaluator=ev, stop=lambda: True,
            )
        # Retry with remaining allowance 36 < replay_cap 64 must halt.
        with self.assertRaises(ValueError):
            RC.finish_ranked(
                ranked_path, stock, receipts=1, replay_cap=64, polish_cap=100,
                replay_allowance=100, evaluator=ev,
            )

        # On control_path: verify polish re-export without repeating polish after crash before finished.json.
        with C.Campaign(control_path, ev) as c:
            args = SimpleNamespace(receipts=1, replay_cap=64, polish_cap=100, replay_allowance=200)
            batch.finish(c, stock, args, lambda: False)
        polish_before = ev.polish_calls
        self.assertGreater(polish_before, 0)
        (control_path / 'polished.json').unlink()
        # Recover finish: must re-export polished.json without repeating polish or verify_stock!
        fin_ctrl = RR.recover_interrupted_finish(
            control_path, stock, receipts=1, replay_cap=64, polish_cap=100,
            replay_allowance=200, evaluator=ev,
        )
        self.assertEqual(ev.polish_calls, polish_before)
        self.assertTrue((control_path / 'polished.json').is_file())
        self.assertTrue((control_path / 'finished.json').is_file())
        self.assertEqual(fin_ctrl['scheduled'], 16 * 16)

        # Repeated finish guard refuses duplicate finish once finished.json exists.
        with self.assertRaises(ValueError):
            RC.finish_ranked(
                control_path, stock, receipts=1, replay_cap=64, polish_cap=100,
                replay_allowance=200, evaluator=ev,
            )

    def test_phase7a_7b_parent_bound_continuation_guards_and_blinding(self):
        ev = _UpperFake(rate=25)
        stock = _StockFake(rate=25)
        pilot_plan = RSG.stage_phase5_plan(
            _synthetic_score_fn, root=self.runs_root, include_fixtures=True,
            start=RI.PILOT_SCAN_START, n_blocks=2, block_size=512, picks_per_block=4,
            depth=16, pass_fraction=0.5,
        )
        created = RSG.stage_phase5_create(
            pilot_plan, ranked_run_id='p5-r', control_run_id='p5-c',
            evaluator=ev, root=self.runs_root, include_fixtures=True,
        )
        for b in range(2):
            RSG.stage_phase5_run_block(pilot_plan, b, ranked_path=created['ranked_path'],
                                      control_path=created['control_path'], evaluator=ev)

        # 7A band bounds exceeding 5% retention must fail.
        with self.assertRaises(RC.RankedScheduleError):
            RSG.stage_phase7a_plan(
                pilot_plan, root=self.runs_root, include_fixtures=True,
                per_group=2, bands=((5, 8), (9, 12), (13, 16), (17, 200)), depth=16,
            )

        roster_7a = RSG.stage_phase7a_plan(
            pilot_plan, root=self.runs_root, include_fixtures=True,
            per_group=2, bands=((5, 8), (9, 12), (13, 16), (17, 20)), depth=16,
        )
        self.assertTrue(all(b['control_eligible'] == 504 for b in roster_7a['blocks']))
        p7a = RSG.stage_phase7a_create(roster_7a, run_id='p7a-run', evaluator=ev,
                                       root=self.runs_root, include_fixtures=True)
        self.assertEqual(RSG.stage_phase7a_run(p7a, evaluator=ev), 'complete')

        learning_db = self.ranked_root / 'learning.sqlite'
        timing_log = self.ranked_root / 'timing.jsonl'
        RSG.stage_phase7a_finish(
            p7a, stock, receipts=1, replay_cap=128, polish_cap=100, replay_allowance=128,
            evaluator=ev, learning_db_path=learning_db, timing_log_path=timing_log,
            scan_manifest_digest='m1',
        )

        # Fit injected model_fn strictly on 7A training rows and freeze challenger artifact.
        freeze_path = self.ranked_root / 'challenger.json'
        frozen = RSG.stage_phase7a_fit_challenger(
            learning_db,
            model_fn=lambda rows: {'slope': 0.15, 'n_train': len(rows)},
            freeze_out_path=freeze_path,
        )
        self.assertEqual(frozen['model']['n_train'], 16)  # 2 blocks * 4 bands * 2

        # Phase 7B prefixes.
        ctrl_pool = S.low32_range('permutation', 50_000, 50_200, RI.DEFAULT_KEY).tolist()
        rank_cands = S.low32_range('permutation', 60_000, 60_200, RI.DEFAULT_KEY)
        rank_keys = _synthetic_score_fn(rank_cands, detailed=True)
        ranked_pool = [(int(l), int(k)) for l, k in zip(rank_cands.tolist(), rank_keys.tolist()) if k > RS.INT32_MIN]

        roster_7b = RSG.stage_phase7b_plan_prefixes(
            ranked_pool, control_pool=ctrl_pool, root=self.runs_root, include_fixtures=True,
            n_pools=2, controls_per_pool=3, top_per_pool=4, mid_per_pool=6,
            top_pool_size=20, mid_end=100, depth=16,
        )
        p7b_pre = RSG.stage_phase7b_create_prefixes(
            roster_7b, run_id='p7b-prefix', evaluator=ev, root=self.runs_root, include_fixtures=True
        )
        self.assertEqual(RSG.stage_phase7b_run_prefixes(p7b_pre, evaluator=ev, timing_log_path=timing_log), 'complete')

        vault_path = self.ranked_root / 'holdout_vault.json'
        RSG.stage_phase7b_finish_prefixes(
            p7b_pre, stock, receipts=1, replay_cap=128, polish_cap=100, replay_allowance=128,
            evaluator=ev, holdout_vault_path=vault_path, allow_fixture=True,
        )
        # Holdout vault refuses aggregate read while sealed.
        with self.assertRaises(RD.DiscoveryError):
            RD.read_holdout_outcomes(vault_path)
        RD.freeze_and_unseal_holdout(vault_path, model_digest=frozen['digest'],
                                     choices_digest='c1', analysis_digest='a1')
        self.assertGreater(len(RD.read_holdout_outcomes(vault_path)), 0)

        # Pick & create parent-bound continuation over [16, 48).
        challenger_fn = lambda items: {it['pos']: float(it['detailed_key']) + 10.0 * it['metrics']['total']
                                       for it in items}
        cont_res = RSG.stage_phase7b_pick_and_create_continuations(
            p7b_pre, challenger_fn=challenger_fn, run_id='p7b-ext',
            cont_start=16, cont_end=48, evaluator=ev, stage_budget=10_000,
            root=self.runs_root, include_fixtures=True, k_per_policy=2, target_ranked_ext=6, controls_ext=1,
        )
        p7b_ext = cont_res['continuation_path']
        pick_manifest = cont_res['pick_manifest']

        # Guard checks on parent-bound continuation:
        # 1) Duplicate continuation for same parent + pick_manifest refused.
        with self.assertRaises(RC.RankedScheduleError):
            RC.create_parent_bound_continuation(
                p7b_pre, pick_manifest, run_id='p7b-ext-dup', cont_start=16, cont_end=48,
                evaluator=ev, stage_budget=10_000, root=self.runs_root, include_fixtures=True,
            )
        # 2) Mismatched start cursor != parent committed cursor (16) refused.
        with self.assertRaises(RC.RankedScheduleError):
            RC.create_parent_bound_continuation(
                p7b_pre, pick_manifest, run_id='p7b-ext-badcur', cont_start=15, cont_end=48,
                evaluator=ev, stage_budget=10_000, root=self.runs_root, include_fixtures=True,
            )
        # 3) Budget overrun refused.
        with self.assertRaises(RC.RankedScheduleError):
            RC.create_parent_bound_continuation(
                p7b_pre, pick_manifest, run_id='p7b-ext-budget', cont_start=16, cont_end=48,
                evaluator=ev, stage_budget=1, root=self.runs_root, include_fixtures=True,
            )
        # 4) Permutation overlap in [16, 48) refused.
        u0 = pick_manifest['units'][0]
        s_ext = int(S.full_seeds(u0['low32'], u0['offset'], u0['stride'], 20, 21)[0])
        x_ext = int(fresh.invert_permutation(np.array([s_ext], dtype=np.uint64))[0])
        with mock.patch.object(RC, 'collect_exclusions', return_value=(set(), [[x_ext, 0, 1]])):
            with self.assertRaises(RC.RankedScheduleError):
                RC.create_parent_bound_continuation(
                    p7b_pre, pick_manifest, run_id='p7b-ext-perm', cont_start=16, cont_end=48,
                    evaluator=ev, stage_budget=10_000, root=self.runs_root, include_fixtures=True,
                )

        # Execute & finish the valid continuation campaign through campaign.py.
        self.assertEqual(RSG.stage_phase7b_run_continuations(p7b_ext, evaluator=ev, timing_log_path=timing_log),
                         'complete')
        fin_ext = RSG.stage_phase7b_finish_continuations(
            p7b_ext, stock, receipts=1, replay_cap=256, polish_cap=100, replay_allowance=256,
            evaluator=ev, learning_db_path=learning_db, timing_log_path=timing_log,
            scan_manifest_digest='m1', allow_fixture=True,
        )
        self.assertEqual(fin_ext['finish']['scheduled'], len(pick_manifest['units']) * 32)

    def test_learning_sqlite_reconciliation_crash_and_timing(self):
        ev = _UpperFake(rate=2)
        units = [{'kind': 'family', 'low32': 101 + i, 'labels': []} for i in range(4)]
        cpath = C.create(
            'learn-camp', preset=RC.PRESET_PILOT, units=units,
            source={'phase': 'phase5', 'fixture': True}, evaluator=ev, key=7,
            root=self.runs_root, fixture=True, rounds=[(4, 0, 8)], explicit_ok=True,
        )
        timing_log = self.ranked_root / 'timing_learn.jsonl'
        recorder = RC.TimingRecorder(timing_log)
        with C.Campaign(cpath, ev) as camp:
            with recorder.window(cpath.name, 'phase5', 'block_0', 'ranked', is_shared=True):
                self.assertEqual(camp.run(workers=2), 'complete')

        # Overlapping timing windows must be refused.
        with self.assertRaises(RC.RankedScheduleError):
            with recorder.window(cpath.name, 'phase5', 'b0', 'ranked'):
                with recorder.window(cpath.name, 'phase5', 'b0', 'control'):
                    pass

        learning_db = self.ranked_root / 'learning_crash.sqlite'

        def crash_hook(name):
            if name == 'inside_learning_commit':
                raise _Crash('simulated crash between DBs')

        with self.assertRaises(_Crash):
            RL.reconcile_campaign(
                learning_db, cpath, phase='phase5', arm='ranked', stage='phase5_b0',
                model_version='v1', scan_manifest_digest='scan-d', timing_log=timing_log, hook=crash_hook,
            )

        # Recover cleanly and verify counts + NULL unattributable CPU under shared OpenMP window.
        rep = RR.reconcile_after_crash(
            learning_db, cpath, phase='phase5', arm='ranked', stage='phase5_b0',
            model_version='v1', scan_manifest_digest='scan-d', timing_log=timing_log,
        )
        self.assertGreater(rep['verified_receipts'], 0)
        # Re-reconcile idempotently (no duplicate counts).
        rep2 = RL.reconcile_campaign(
            learning_db, cpath, phase='phase5', arm='ranked', stage='phase5_b0',
            model_version='v1', scan_manifest_digest='scan-d', timing_log=timing_log,
        )
        self.assertEqual(rep2['reconciled_new_receipts'], 0)

        conn = RL.open_learning_db(learning_db, scan_manifest_digest='scan-d')
        rows = conn.execute('SELECT cpu_seconds, cpu_attributable, qualifiers FROM family_units').fetchall()
        conn.close()
        self.assertEqual(len(rows), 4)
        self.assertTrue(all(r[0] is None and r[1] == 0 for r in rows))

        # Mismatched scan_manifest_digest refused.
        with self.assertRaises(RL.LearningError):
            RL.open_learning_db(learning_db, scan_manifest_digest='wrong-digest')

        # Archive import checks & footprint/space forecast.
        with self.assertRaises(RL.LearningError):
            RL.import_archive_summary(learning_db, archive_id='bad', source_digest='x',
                                      coverage_known=False, results_known=True, families=1, scheduled_seeds=1)
        RL.import_archive_summary(learning_db, archive_id='ok', source_digest='x',
                                  coverage_known=True, results_known=True, families=24, scheduled_seeds=1000,
                                  threshold_counts={550: 3}, scan_manifest_digest='scan-d')
        fp = RL.measure_footprint(learning_db)
        self.assertGreater(fp['total_bytes'], 0)
        fc = RL.forecast_space(self.ranked_root, 100)
        self.assertTrue(fc['fits'])

        # Reconstruct rejected inputs from campaign schedule.
        rej = RR.reconstruct_rejected_inputs(cpath)
        self.assertEqual(len(rej['rejected']) + rep['verified_qualifiers'], 32)

    def test_discovery_ledger_766_and_legacy_fallback_guards(self):
        # 1. Discovery ledger with >=766 verification, failed check preservation, and historical exclusion.
        ev_hi = _UpperFake(rate=2, score_boost=120)   # 650+120 >= 766
        ev_lo = _UpperFake(rate=2, empty={202})
        c1 = C.create('disc-1', preset=RC.PRESET_PILOT, units=[{'kind': 'family', 'low32': 201, 'labels': []}],
                      source={'phase': 'phase5', 'fixture': True}, evaluator=ev_hi, key=1,
                      root=self.runs_root, fixture=True, rounds=[(1, 0, 8)], explicit_ok=True)
        c2 = C.create('disc-2', preset=RC.PRESET_7A, units=[{'kind': 'family', 'low32': 202, 'labels': []},
                                                            {'kind': 'family', 'low32': 203, 'labels': []}],
                      source={'phase': 'phase7A', 'fixture': True}, evaluator=ev_lo, key=2,
                      root=self.runs_root, fixture=True, rounds=[(2, 0, 8)], explicit_ok=True)
        from seed_search.clustering import siblings
        sib_units, sib_src = siblings.plan([204], 32, 8, 3)
        c_hist = C.create('hist-1', preset='historical-siblings-v1',
                          units=sib_units, source=sib_src, evaluator=ev_hi, key=3,
                          root=self.runs_root, fixture=True, rounds=[(1, 0, 8)])
        for p, e in ((c1, ev_hi), (c2, ev_lo), (c_hist, ev_hi)):
            with C.Campaign(p, e) as camp:
                camp.run(workers=1)
                camp.polish()

        out_path = self.ranked_root / 'experimental-best.json'
        seen_checks = []

        def verify_766(seed_int, entry):
            seen_checks.append(seed_int)
            # Mark first >=766 candidate failed, second verified.
            return {'verified': len(seen_checks) > 1, 'note': 'check'}

        disc = RD.rebuild_experimental_best(
            [{'path': c1, 'phase': 'phase5', 'arm': 'ranked'},
             {'path': c2, 'phase': 'phase7A', 'arm': 'control', 'dropped_positions': {1}},
             {'path': c_hist, 'phase': 'historical', 'arm': 'hist'}],
            out_path,
            verify_fn=verify_766,
            verify_budget=2,
            allow_fixture=True,
        )
        # Historical replay excluded; >=766 failed stays in audit trail without counting as verified.
        self.assertTrue(all(all(o['campaign_id'] != 'hist-1' for o in r['occurrences']) for r in disc['records']))
        self.assertGreaterEqual(disc['failed_ge_766_count'], 1)
        self.assertGreaterEqual(disc['verified_ge_766_count'], 1)
        # Rebuild after restart preserves discoveries without duplicating occurrences.
        disc2 = RD.rebuild_experimental_best(
            [{'path': c1, 'phase': 'phase5', 'arm': 'ranked'},
             {'path': c2, 'phase': 'phase7A', 'arm': 'control', 'dropped_positions': {1}}],
            out_path, prior_ledger_path=out_path, verify_fn=verify_766, verify_budget=0, allow_fixture=True,
        )
        self.assertEqual(disc2['distinct_qualifiers_seen'], disc['distinct_qualifiers_seen'])
        self.assertEqual(disc2['verified_ge_766_count'], disc['verified_ge_766_count'])

        # 2. Legacy fallback & CLI bypass guards across planned, paused, and finished ranked states.
        # Add an unknown preset run in a separate root to verify rejection.
        bad_root = self.data_dir / 'seed-clustering-26.70' / 'runs' / 'bad-sub'
        # Use a fresh runs root via mock for isolated fallback test.
        fb_root = self.data_dir / 'seed-clustering-26.70' / 'runs' / 'fb-root'
        fb_root.mkdir(parents=True, exist_ok=True)
        with mock.patch.object(runs, 'RUNS_ROOT', fb_root):
            # Planned ranked campaign (0 commits)
            C.create('rk-planned', preset=RC.PRESET_PILOT, units=[{'kind': 'family', 'low32': 301, 'labels': []}],
                     source={'fixture': True}, evaluator=ev_lo, key=10, root=fb_root, fixture=True,
                     rounds=[(1, 0, 8)], explicit_ok=True)
            # Paused ranked campaign
            rk_paused = C.create('rk-paused', preset=RC.PRESET_7A,
                                 units=[{'kind': 'family', 'low32': 302, 'labels': []}],
                                 source={'fixture': True}, evaluator=ev_lo, key=11, root=fb_root, fixture=True,
                                 rounds=[(1, 0, 16)], explicit_ok=True)
            with C.Campaign(rk_paused, ev_lo) as camp:
                self.assertEqual(camp.run(workers=1, limit=4), 'paused')
            # Finished ranked campaign (2 units so at least one zero-qualifier receipt exists for stock check)
            ev_fb = _UpperFake(rate=2, empty={303})
            stock_fb = _StockFake(rate=2, empty={303})
            rk_done = C.create('rk-done', preset=RC.PRESET_7B_PREFIX,
                               units=[{'kind': 'family', 'low32': 303, 'labels': []},
                                      {'kind': 'family', 'low32': 304, 'labels': []}],
                               source={'fixture': True}, evaluator=ev_fb, key=12, root=fb_root, fixture=True,
                               rounds=[(2, 0, 8)], explicit_ok=True)
            with C.Campaign(rk_done, ev_fb) as camp:
                self.assertEqual(camp.run(workers=1), 'complete')
            RC.finish_ranked(rk_done, stock_fb, receipts=1, replay_cap=64, polish_cap=100,
                             replay_allowance=64, evaluator=ev_fb)

            # Verify batch.exclusions sees all three states and excludes 301, 302, 303, 304.
            leg = RR.verify_legacy_exclusions_against_ranked(fb_root, include_fixtures=True)
            self.assertEqual(leg['reserved_families'], 4)
            args = SimpleNamespace(run='fallback-rand', key=77, families=4, depth=8, budget=32, include_fixtures=True)
            # Guarantee a negative receipt while keeping deterministic positive records.
            blank = int(S.low32_range('permutation', 0, 1, args.key)[0])
            ev_fb, stock_fb = _UpperFake(rate=2, empty={blank}), _StockFake(rate=2, empty={blank})
            with runs.writer_lock(fb_root):
                random_path = batch.create(args, ev_fb, fb_root, 'manifest-x')
                with C.Campaign(random_path, ev_fb) as fallback:
                    chosen_lows = {u['low32'] for u in fallback.units.values()}
                    self.assertTrue(chosen_lows.isdisjoint({301, 302, 303, 304}))
                    self.assertEqual(fallback.run(workers=1, limit=4), 'paused')
                with C.Campaign(random_path, ev_fb) as fallback:
                    self.assertEqual(fallback.run(workers=1), 'complete')
                    receipt = batch.finish(fallback, stock_fb, SimpleNamespace(
                        replay_cap=64, polish_cap=100, receipts=1), lambda: False)
                    self.assertEqual(receipt['scheduled'], 32)
                    batch.write(random_path / 'finished.json', receipt)
            after = RSG.stage_phase5_plan(_synthetic_score_fn, root=fb_root, include_fixtures=True,
                n_blocks=2, block_size=128, picks_per_block=4, depth=8, pass_fraction=.25)
            self.assertTrue(chosen_lows.issubset(set(after['excluded'])))
            RSG.stage_phase5_create(after, ranked_run_id='reverse-r', control_run_id='reverse-c',
                evaluator=ev_fb, root=fb_root, include_fixtures=True)

            # Generic campaign CLI resume and polish refuse ranked presets.
            with mock.patch('seed_search.clustering.cli.heavy'):
                with self.assertRaises(C.CampaignError):
                    C.cli_resume(SimpleNamespace(allow_large=True, threads=1), rk_paused)
                with self.assertRaises(C.CampaignError):
                    C.cli_polish(SimpleNamespace(root=str(fb_root), run='rk-done', allow_large=True))

            # Unknown preset refused by batch.exclusions.
            C.create('unk-run', preset='unknown-future-preset-v99',
                     units=[{'kind': 'family', 'low32': 399, 'labels': []}],
                     source={'fixture': True}, evaluator=ev_lo, key=13, root=fb_root, fixture=True,
                     rounds=[(1, 0, 8)], explicit_ok=True)
            with self.assertRaises(ValueError):
                batch.exclusions(fb_root, include_fixtures=True)

        # 3. Phase 6 economic gate and Phase 8 mandatory hard stop.
        gate_fail = RSG.stage_phase6_decision(
            pilot_gate_ok=True, band_gate_ok=True, storage_ok=True, technical_gates_ok=True, budget_cpu_hours=2944.0, scan_cpu_hours=573.0,
            lower_yield_vs_uniform=1.20, lower_yield_vs_pilot=1.50, pilot_point_yield_ratio=2.5,
        )
        self.assertFalse(gate_fail['authorize_full_scan'])
        gate_pass = RSG.stage_phase6_decision(
            pilot_gate_ok=True, band_gate_ok=True, storage_ok=True, technical_gates_ok=True, budget_cpu_hours=2944.0, scan_cpu_hours=573.0,
            lower_yield_vs_uniform=1.35, lower_yield_vs_pilot=1.30, pilot_point_yield_ratio=2.1,
        )
        self.assertTrue(gate_pass['authorize_full_scan'])

        p8 = RSG.stage_phase8_report(
            completed_phases=['phase5', 'phase7A', 'phase7B'],
            skipped_phases=['phase6_full_scan'],
            strategy_recommendation='strategy_0_or_hold',
            discovery_path=out_path,
            report_out_path=self.ranked_root / 'phase8-report.json',
        )
        self.assertFalse(p8['production_authorized'])
        self.assertTrue(p8['auto_launch_blocked'])


if __name__ == '__main__':
    unittest.main()
