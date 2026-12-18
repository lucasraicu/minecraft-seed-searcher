"""Phase 3 parity tooling on disposable synthetic campaigns. No evaluator builds or real seeds."""
import copy
import tempfile
from pathlib import Path

import numpy as np
import pytest

from seed_search.clustering import campaign as C, phase3_parity as R, sampling as S

SETTINGS = {'retention': 'survivors', 'max_misses': 0, 'cutoff_score': 0, 'refine_centers': True}
POLICY = {'dynamic': 1, 'dynamic_v2': 1, 'overworld_half': 1024, 'nether_half': 512, 'mansion_rule': 1,
          'goal_mansion': 1, 'flexible_mask': 0}
BUILD = {'bedrock_profile': 'bedrock-26.70', 'dynamic_preflight': True}
STOCK_ID = {'evaluator': 'reference-omp', 'config_digest': 'cfg', 'settings': SETTINGS,
            'prototype': {**BUILD, 'source_digest': 'stock-src'}}
UPPER_ID = {'evaluator': 'upper', 'config_digest': 'cfg', 'settings': SETTINGS,
            'prototype': {**BUILD, 'source_digest': 'upper-src', 'base_source_digest': 'stock-src', 'upper_half_version': 1}}
FAMILIES, DEPTH, EMPTY = 8, 256, 3
A_KEY, A_COUNT = 0x534F4C2670A1, 512


def seeds_np(first, end, run_key):
    m = (1 << 64) - 1
    out = []
    for i in range(first, end):
        z = (i + run_key) & m
        z = ((z ^ (z >> 30)) * 0xBF58476D1CE4E5B9) & m
        z = ((z ^ (z >> 27)) * 0x94D049BB133111EB) & m
        out.append(z ^ (z >> 31))
    return np.array(out, dtype=np.uint64)


class Fake(C.SyntheticEvaluator):
    """Synthetic predictor posing as one build; mutate(seeds, out, receipt) injects a defect."""

    def __init__(self, identity, empty, mutate=None):
        super().__init__(empty=empty)
        self.identity, self.mutate, self.calls = identity, mutate, 0

    def evaluate(self, seeds, start):
        self.calls += 1
        out, receipt = super().evaluate(seeds, start)
        out = [(o, copy.deepcopy(r), copy.deepcopy(f)) for o, r, f in out]
        if self.mutate:
            self.mutate(seeds, out, receipt)
        return out, receipt


@pytest.fixture(scope='module')
def campaigns():
    mp = pytest.MonkeyPatch()
    original = C.unit_seeds
    mp.setattr(C, 'unit_seeds', lambda u, a, b: seeds_np(a, b, int(u['run_key'])) if u['kind'] == 'permutation'
               else original(u, a, b))
    C.runs.check_root(C.runs.RUNS_ROOT).mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=C.runs.RUNS_ROOT) as tmp:
        root = Path(tmp) / 'runs'
        lows = [int(x) for x in S.low32_range('permutation', 0, FAMILIES, 0x77)]
        empty = lows[1:1 + EMPTY]
        ev = C.SyntheticEvaluator(empty=empty)
        b = C.create('b-0', preset='t', units=[{'kind': 'family', 'low32': l, 'labels': []} for l in lows],
                     source={'fixture': True}, evaluator=ev, key=0x2670, root=root, rounds=[(FAMILIES, 0, DEPTH)])
        a = C.create('a-0', preset='t', units=[{'kind': 'permutation', 'run_key': str(A_KEY)}],
                     source={'fixture': True}, evaluator=ev, key=0, root=root, rounds=[(1, 0, A_COUNT)])
        for path in (a, b):
            with C.Campaign(path, ev) as c:
                assert c.run(workers=1) == 'complete'
        yield {'a-0': a, 'b-0': b}, empty
    mp.undo()


@pytest.fixture(scope='module')
def manifest(campaigns):
    paths, _ = campaigns
    return R.replay_manifest(paths, label='synthetic')


def paths(campaigns, mutate=None, *, stock=STOCK_ID, upper=UPPER_ID):
    _, empty = campaigns
    return Fake(stock, empty), Fake(upper, empty, mutate)


def run(manifest, campaigns, mutate=None, **kw):
    stock, upper = paths(campaigns, mutate)
    kw.setdefault('budget_per_path', 10 ** 6)
    return R.run_manifest(manifest, stock, upper, policy=POLICY, **kw)


def test_manifest_counts_and_is_reproducible(campaigns, manifest):
    s = manifest['summary']
    positives = FAMILIES - EMPTY
    a_hits = s['by_kind']['positive-batch/positive']
    assert s['by_kind']['receipt/positive'] == positives and s['by_kind']['receipt/negative'] == 1
    assert a_hits > 50
    assert s['evaluations_per_path'] == (positives + 1) * DEPTH + a_hits * R.MIN_CACHE_BATCH
    assert s['evaluations_both_paths'] == 2 * s['evaluations_per_path']
    assert s['unique_positive_seeds'] == s['positive_records'] > a_hits
    assert R.replay_manifest(campaigns[0], label='synthetic')['digest'] == manifest['digest']
    negative = next(e for e in manifest['entries'] if e['role'] == 'negative')
    assert negative['unit']['low32'] in campaigns[1] and not negative['expected']['qualifying']
    with pytest.raises(R.ParityError):
        R.replay_manifest(campaigns[0], batch=63)


def test_clean_paths_pass_with_positive_coverage(campaigns, manifest):
    report = run(manifest, campaigns)
    assert report['all_ok'] and report['entries'] == manifest['summary']['entries']
    assert report['positive_seeds_covered'] == manifest['summary']['unique_positive_seeds']


def test_restart_skips_done_entries_and_budget_is_enforced(campaigns, manifest):
    done = [e['id'] for e in manifest['entries'][:-2]]
    stock, upper = paths(campaigns)
    report = R.run_manifest(manifest, stock, upper, policy=POLICY, budget_per_path=10 ** 6, done=done)
    assert report['entries'] == 2 and stock.calls == upper.calls == 2
    with pytest.raises(R.ParityError, match='exceed the budget'):
        run(manifest, campaigns, budget_per_path=100)


def first_positive(manifest, kind='receipt'):
    return next(e for e in manifest['entries'] if e['kind'] == kind and e['expected']['qualifying'])


def test_score_mismatch_is_diagnosed(campaigns, manifest):
    target = first_positive(manifest)
    seed, off = target['expected']['qualifying'][0][:2]

    def mutate(seeds, out, receipt):
        for o, _, rec in out:
            if str(S.signed(int(seeds[o]))) == seed:
                rec['anchors'][0]['baseline_score_observed'] += 1
    with pytest.raises(R.ParityError) as err:
        run(manifest, campaigns, mutate)
    d = err.value.diagnosis['diagnosis']
    assert d['entry'] == target['id'] and d['categories'] == {'score': 1}
    assert d['records'][0]['seed'] == seed and d['records'][0]['differs'] == ['score']
    assert d['first_seed'] == seed and d['repro']['unit'] == target['unit'] and d['verdict_offsets'] == []


def test_decision_mismatch_on_a_rejected_seed_is_diagnosed(campaigns, manifest):
    target = next(e for e in manifest['entries'] if e['role'] == 'negative')

    def mutate(seeds, out, receipt):
        if int(seeds[0]) & S.M32 == target['unit']['low32'] and len(seeds) == target['inputs']:
            receipt['verdicts'] = [[17, 1, 0]]
    with pytest.raises(R.ParityError) as err:
        run(manifest, campaigns, mutate)
    d = err.value.diagnosis['diagnosis']
    assert d['role'] == 'negative' and d['verdict_offsets'] == [17] and set(d['categories']) == {'decision'}
    assert d['first_seed'] == str(S.signed(int(R.entry_seeds(target)[17])))


def test_extra_qualifier_and_center_difference(campaigns, manifest):
    target = first_positive(manifest)
    qual = {q[1] for q in target['expected']['qualifying']}
    extra = next(o for o in range(DEPTH) if o not in qual)

    def mutate(seeds, out, receipt):
        if int(seeds[0]) & S.M32 != target['unit']['low32']:
            return
        out[0][2]['anchors'][0]['evaluation_center'] = [8, -8]
        rec = copy.deepcopy(out[0][2])
        rec['index'] += extra - out[0][0]
        out.append((extra, rec, rec))
        out.sort(key=lambda t: t[0])
    with pytest.raises(R.ParityError) as err:
        run(manifest, campaigns, mutate)
    d = err.value.diagnosis['diagnosis']
    assert d['only_accelerated_qualifies'] == [extra]
    assert any(r['differs'] == ['center'] for r in d['records']) or 'center' in d['categories']


def test_conventional_batch_copies_and_saved_evidence(campaigns, manifest):
    target = first_positive(manifest, 'positive-batch')
    seeds = R.entry_seeds(target)
    assert len(seeds) == 64 and len(set(seeds.tolist())) == 1
    ok = R.run_entry(target, *paths(campaigns), policy=POLICY)
    assert ok['ok'] and ok['qualifying'] == 64

    def both(seeds, out, receipt):         # both builds agree, but not with the saved campaign
        for _, _, rec in out:
            rec['anchors'][0]['radial_key'] = -1
    stock, upper = Fake(STOCK_ID, campaigns[1], both), Fake(UPPER_ID, campaigns[1], both)
    bad = R.run_entry(target, stock, upper, policy=POLICY)
    assert bad['parity'] and not bad['ok'] and bad['saved']['stock'] == ['position-0 record differs from the saved qualifier']


def test_cache_activation_preconditions():
    low = 0xDEADBEEF
    batch = np.array([(i << 32) | low for i in range(64)], dtype=np.uint64)
    assert R.activation(UPPER_ID, batch, policy=POLICY) == (True, [])
    cases = {
        'below 64': (UPPER_ID, batch[:1], POLICY, None),
        'mixes low32': (UPPER_ID, np.append(batch[:-1], np.uint64(1 << 32 | (low ^ 1))), POLICY, None),
        'not the upper-half': (STOCK_ID, batch, POLICY, None),
        'policy mansion_rule': (UPPER_ID, batch, {**POLICY, 'mansion_rule': 0}, None),
        'policy goal_mansion': (UPPER_ID, batch, {**POLICY, 'goal_mansion': 2}, None),
        'fixture inputs': (UPPER_ID, batch, POLICY, object()),
        'sweep settings': ({**UPPER_ID, 'settings': {**SETTINGS, 'cutoff_score': 550}}, batch, POLICY, None),
        'dynamic preflight': ({**UPPER_ID, 'prototype': {**UPPER_ID['prototype'], 'dynamic_preflight': False}},
                              batch, POLICY, None),
    }
    for needle, (ident, seeds, policy, fixtures) in cases.items():
        eligible, reasons = R.activation(ident, seeds, policy=policy, fixtures=fixtures)
        assert not eligible and any(needle in r for r in reasons), (needle, reasons)


def test_ineligible_or_mismatched_builds_are_refused(campaigns, manifest):
    with pytest.raises(R.ParityError, match='cache would not engage'):
        R.run_manifest(manifest, *paths(campaigns), policy={**POLICY, 'nether_half': 256}, budget_per_path=10 ** 6)
    other = {**UPPER_ID, 'prototype': {**UPPER_ID['prototype'], 'base_source_digest': 'elsewhere'}}
    with pytest.raises(R.ParityError, match='base_source_digest'):
        R.run_manifest(manifest, *paths(campaigns, upper=other), policy=POLICY, budget_per_path=10 ** 6)
    with pytest.raises(R.ParityError, match='not a reference build'):
        R.run_manifest(manifest, *paths(campaigns, stock=UPPER_ID), policy=POLICY, budget_per_path=10 ** 6)


def test_manifest_tampering_is_refused(campaigns, manifest):
    edited = copy.deepcopy(manifest)
    receipt = next(e for e in edited['entries'] if e['kind'] == 'receipt')
    receipt['start'] += 1                   # a batch start only moves indices; a receipt start moves inputs
    with pytest.raises(R.ParityError, match='digest'):
        run(edited, campaigns)
    edited['digest'] = R.P.digest({k: v for k, v in edited.items() if k != 'digest'})
    with pytest.raises(R.ParityError, match='regenerated inputs'):
        run(edited, campaigns)


def test_runtime_metadata_and_position_are_ignored():
    rec = {'seed': '5', 'index': 107, 'stage_seconds': {'x': 1}, 'anchors': [
        {'index': 107, 'worker_pid': 9, 'biomes': {'biome_cache_hits': 4, 'sampling': {}}, 'score': 1}]}
    assert R.record_view(rec, 100) == {'seed': '5', 'index': 7, 'anchors': [
        {'index': 7, 'biomes': {'sampling': {}}, 'score': 1}]}
    assert R.category(('qualifying', 0, 1, 'anchors', 0, 'nether_biomes', 'samples')) == 'biome'
    assert R.category(('qualifying', 0, 1, 'anchors', 0, 'optional_structures', 'igloo')) == 'structure'
    assert R.category(('verdicts', 3)) == 'decision'
