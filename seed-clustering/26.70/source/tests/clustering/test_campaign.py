"""Step 6: full-seed scheduling, promotions, recovery, arms and the real evaluator smoke."""
import json
import zlib
import sqlite3

import numpy as np
import pytest

from seed_search.clustering import arms, campaign as C, policy as P, runs, sampling as S

KNOWN_SEED = -3336796033057908633          # qualifies under the unchanged 26.70 predictor (score 402)


def test_production_preset_arithmetic():
    t = C.totals(C.PRESETS['primary-50-20-5']['rounds'])
    assert t['per_round'] == [500_000_000, 1_800_000_000, 20_974_836_480]
    assert t['total'] == 23_274_836_480
    k, a, b = C.PRESETS['primary-50-20-5']['rounds'][-1]
    assert (k, b - 1) == (5, (1 << 32) - 1)
    assert not C.PRESETS['primary-50-20-5']['fixture'] and C.PRESETS['fixture-6-3-2']['fixture']


def test_upper_half_schedule_edges():
    low = 0x89abcdef
    for h, d in ((0, 1), (0xffffffff, 0xffffffff), (0x7fffffff, 1), (123, 0x9E3779B9 | 1)):
        last = S.upper_half(h, d, (1 << 32) - 1)
        assert last == (h + ((1 << 32) - 1) * d) % (1 << 32)
        seeds = S.full_seeds(low, h, d, (1 << 32) - 3, 1 << 32)
        assert [int(s) & S.M32 for s in seeds] == [low] * 3
        assert int(seeds[-1]) >> 32 == last
        # adding k * (d << 32) to the starting 64-bit value mod 2^64
        start = (h << 32) | low
        assert int(seeds[0]) == (start + ((1 << 32) - 3) * (d << 32)) % (1 << 64)
    assert S.signed(0x7fffffff_ffffffff) == (1 << 63) - 1 and S.signed(1 << 63) == -(1 << 63)
    with pytest.raises(ValueError):
        S.upper_half(0, 2, 0)
    with pytest.raises(ValueError):
        S.upper_half(0, 1, 1 << 32)
    with pytest.raises(ValueError):
        S.uppers(0, 1, 0, (1 << 32) + 1)
    # an odd stride visits every upper half exactly once (checked on a 2^16 analogue)
    k = np.arange(1 << 16, dtype=np.uint64)
    assert len(np.unique((7 + k * np.uint64(0x2b3d)) & np.uint64(0xffff))) == 1 << 16
    h1, d1 = C.family_schedule(5, low)
    assert d1 % 2 == 1 and (h1, d1) == C.family_schedule(5, low) != C.family_schedule(6, low)


def source(reference_scan):
    sel, src = C.selection_source(reference_scan[0], fixture_ok=True)
    return C.families_from_selection(sel, 6), src


def snapshot(path):
    conn = sqlite3.connect(path / 'campaign.sqlite')
    try:
        return (conn.execute('SELECT seed, pos, ordinal, round, score, ranking FROM results ORDER BY seed').fetchall(),
                conn.execute('SELECT round, start, end, cohort, decision FROM rounds ORDER BY round').fetchall(),
                conn.execute('SELECT round, pos, cursor FROM coverage ORDER BY round, pos').fetchall(),
                conn.execute('SELECT rank, seed, baseline, record FROM polished ORDER BY rank').fetchall())
    finally:
        conn.close()


def make(runs_root, run_id, reference_scan, ev):
    units, src = source(reference_scan)
    return C.create(run_id, preset='fixture-6-3-2', units=units, source=src, evaluator=ev, key=11, root=runs_root)


@pytest.fixture(scope='module')
def empty_low(reference_scan):
    return source(reference_scan)[0][2]['low32']


@pytest.fixture(scope='module')
def baseline(runs_root, reference_scan, empty_low):
    ev = C.SyntheticEvaluator(empty={empty_low})
    path = make(runs_root, 'camp-base', reference_scan, ev)
    with C.Campaign(path, ev) as c:
        assert c.run(workers=1) == 'complete'
        assert c.polish() == 'polished'
    return path, snapshot(path)


def test_fixture_campaign_end_to_end(baseline, reference_scan, empty_low):
    path, (results, rounds, coverage, polished) = baseline
    st = C.status(path)
    assert st['status'] == 'complete' and st['fixture'] and st['evaluated_full_seeds'] == 328
    assert [len(json.loads(r[3])) for r in rounds] == [6, 3, 2]
    first = json.loads(rounds[0][4])
    ranked = first['ranked']
    keys = [C.promotion_key(x['metrics']) for x in ranked]
    assert keys == sorted(keys)
    empty = next(x for x in ranked if x['low32'] == empty_low)
    assert empty['metrics']['best_score'] == C.NO_SCORE and empty['metrics']['total'] == 0 and not empty['promoted']
    eliminated = [x['pos'] for x in ranked if not x['promoted'] and x['metrics']['total']]
    assert eliminated and all(any(r[1] == pos for r in results) for pos in eliminated)   # results kept
    # ties: equal best scores are separated by the next fields in order
    assert any(a['metrics']['best_score'] == b['metrics']['best_score'] for a, b in zip(ranked, ranked[1:]))
    # labels of overlapping specialist entries survive
    sel = json.loads((reference_scan[0] / 'raw-selection.json').read_text())
    conn = sqlite3.connect(path / 'campaign.sqlite')
    labels = {l: json.loads(lb) for l, lb in conn.execute('SELECT low32, labels FROM units')}
    conn.close()
    for board in P.CATEGORY_NAMES:
        for e in sel['boards'][board]:
            if e['low32'] in labels:
                assert {'board': board, 'rank': e['rank']} in labels[e['low32']]
    assert len(polished) == min(100, len(results)) and st['polish'] == 'complete'
    board = C.leaderboard(sqlite3.connect(path / 'campaign.sqlite'))
    assert [b['seed'] for b in board] == [p[1] for p in polished]


def test_worker_count_determinism(runs_root, reference_scan, empty_low, baseline):
    ev = C.SyntheticEvaluator(empty={empty_low})
    path = make(runs_root, 'camp-w4', reference_scan, ev)
    with C.Campaign(path, ev) as c:
        c.run(workers=4)
        c.polish()
    assert snapshot(path) == baseline[1]


class Crash(Exception):
    pass


class ProductionStub:
    identity = {'synthetic': False, 'kind': 'stub'}


@pytest.mark.parametrize('where,nth', [('before_commit', 2), ('inside_commit', 2), ('after_commit', 1),
                                       ('before_promotion_commit', 1), ('inside_promotion_commit', 1),
                                       ('after_promotion_commit', 1), ('inside_promotion_commit', 2),
                                       ('after_promotion_commit', 3)])   # final decision committed, status not yet
def test_interrupt_and_resume(runs_root, reference_scan, empty_low, baseline, monkeypatch, where, nth):
    monkeypatch.setattr(C, 'COMMIT_SECONDS', 0.0)
    monkeypatch.setattr(C, 'CHUNK', 8)
    ev = C.SyntheticEvaluator(empty={empty_low})
    path = make(runs_root, f'camp-{where.replace("_", "-")}-{nth}', reference_scan, ev)
    seen = {'n': 0}

    def hook(name):
        if name == where:
            seen['n'] += 1
            if seen['n'] == nth:
                raise Crash(name)
    with pytest.raises(Crash):
        with C.Campaign(path, ev, hook=hook) as c:
            c.run(workers=2)
    assert C.status(path)['status'] == 'failed'
    with C.Campaign(path, ev) as c:
        assert c.run(workers=3) == 'complete'
        c.polish()
    assert snapshot(path) == baseline[1]


def test_pause_and_limit(runs_root, reference_scan, empty_low, baseline):
    ev = C.SyntheticEvaluator(empty={empty_low})
    path = make(runs_root, 'camp-paused', reference_scan, ev)
    with C.Campaign(path, ev) as c:
        assert c.run(workers=2, limit=100) == 'paused'
    st = C.status(path)
    assert st['status'] == 'paused' and st['evaluated_full_seeds'] == 100 and st['round'] == 1
    runs.request_pause(path)
    with C.Campaign(path, ev) as c:
        assert c.run(workers=2, stop=lambda: True) == 'paused'
        assert c.run(workers=2) == 'complete'
        c.polish()
    assert snapshot(path) == baseline[1]


def test_refusals(runs_root, reference_scan, empty_low, baseline):
    units, src = source(reference_scan)
    ev = C.SyntheticEvaluator(empty={empty_low})
    with pytest.raises(C.CampaignError, match='needs 50'):
        C.create('camp-prod', preset='primary-50-20-5', units=units, source=src, evaluator=ev, key=1, root=runs_root)
    with pytest.raises(C.CampaignError, match='Evaluator identity'):
        with C.Campaign(baseline[0], C.SyntheticEvaluator()):
            pass
    path = make(runs_root, 'camp-gap', reference_scan, ev)
    with C.Campaign(path, ev) as c:
        c.run(workers=1, limit=30)
    conn = sqlite3.connect(path / 'campaign.sqlite')
    conn.execute('UPDATE coverage SET cursor = 2 WHERE pos = 0')        # a coverage gap behind saved results
    conn.commit()
    conn.close()
    with pytest.raises(C.CampaignError, match='receipts do not tile'):
        with C.Campaign(path, ev):
            pass
    with pytest.raises(C.CampaignError, match='contiguous'):
        C.create('camp-bad-rounds', preset='x', units=units, source=src, evaluator=ev, key=1, root=runs_root,
                 rounds=[(6, 0, 10), (3, 12, 20)], fixture=True)
    with pytest.raises(C.CampaignError, match='test-only'):
        C.create('camp-explicit', preset='x', units=[{'kind': 'family', 'low32': 1, 'offset': 0, 'stride': 1}],
                 source={'fixture': False}, evaluator=ProductionStub(), key=1, root=runs_root, rounds=[(1, 0, 4)])


def test_arm_builders(ext, contexts):
    a = {'boards': {b: [{'low32': 10 * i + j, 'rank': j + 1} for j in range(3)] for i, b in enumerate(P.BOARDS)}}
    a['boards']['rare'][0]['low32'] = 0           # duplicate of overall rank 1
    units = arms.d_union([a])
    order = [u['low32'] for u in units]
    assert order[:6] == [0, 20, 30, 40, 50, 1] and len(order) == len(set(order)) == 17
    assert {'selection': 0, 'board': 'rare', 'rank': 1} in units[0]['labels']
    fam = arms.random_families(99, 500)
    assert len(set(fam)) == 500
    ctx = contexts['initial']
    lows, info = arms.discover_reduced(ctx, order='ascending', key=None, start=0, count=256, fraction=0.05, hash_key=3,
                                       threads=2)
    rows, _ = ctx.batch(np.arange(256, dtype=np.uint32), mode='reduced')
    h = S.control_hashes(3, rows['low32'])
    want = sorted(zip(rows['keys'][:, 0].tolist(), (-h.astype(object)).tolist(), (-rows['low32'].astype(np.int64)).tolist()),
                  reverse=True)[:13]
    assert lows == [-l for _, _, l in want] and info['kept'] == 13


def test_real_evaluator_through_scheduler(runs_root):
    """Real unchanged 26.70 predictor: 2 families x 8 + 1 x 8 = 24 distinct full seeds, the known
    qualifier at ordinal 0 of the first family (test-only explicit schedule)."""
    seed = KNOWN_SEED & S.M64
    ev = C.FullEvaluator()
    units = [{'kind': 'family', 'low32': seed & S.M32, 'offset': seed >> 32, 'stride': 1, 'labels': []},
             {'kind': 'family', 'low32': 0x00012345, 'offset': 7, 'stride': 0xffffffff, 'labels': []}]
    path = C.create('camp-real', preset='fixture-real', units=units, source={'fixture': True}, evaluator=ev, key=0,
                    root=runs_root, rounds=[(2, 0, 8), (1, 8, 16)], fixture=True)
    with C.Campaign(path, ev) as c:
        assert c.run(workers=2) == 'complete'
        assert c.polish() == 'polished'
    st = C.status(path)
    assert st['evaluated_full_seeds'] == 24
    conn = sqlite3.connect(path / 'campaign.sqlite')
    rows = conn.execute('SELECT seed, pos, ordinal, score FROM results').fetchall()
    receipts = conn.execute('SELECT SUM(inputs) FROM receipts').fetchone()[0]
    conn.close()
    assert (str(KNOWN_SEED), 0, 0, 402) in rows and receipts == 24
    out = json.loads((path / 'polished.json').read_text())
    assert out['baseline'][0]['seed'] == str(KNOWN_SEED)
    assert out['polished_ranked'][0]['anchors'][0]['evaluation_center'] == [-624, -832]


# ---- biome tiebreaker (distinct sampled IDs, both dimensions) ----------------------------------
def _anchor(ow_ids, ne_ids, complete=True, ne_count=None):
    return {'biomes': {'sampling': {'complete_defined_lattice': complete,
                                    'samples': [{'id': i, 'biome': f'b{i}'} for i in ow_ids]}},
            'nether_biomes': {'sample_count': len(ne_ids) if ne_count is None else ne_count,
                              'sampling': {'samples': [{'id': i} for i in ne_ids]}}}


def test_biome_evidence_counts_distinct_ids_in_both_dimensions():
    e = C.biome_evidence(_anchor([1, 1, 4, 7, 7, 7], [8, 170, 171, 8, 172, 173]))
    assert e == {'biome_ids': 8, 'overworld_biome_ids': 3, 'nether_biome_ids': 5, 'biome_evidence_complete': True}
    # an ID present in both dimensions counts once
    assert C.biome_evidence(_anchor([1, 8], [8]))['biome_ids'] == 2
    # missing or partial evidence is flagged, never invented
    assert C.biome_evidence({}) == {'biome_ids': 0, 'overworld_biome_ids': 0, 'nether_biome_ids': 0,
                                    'biome_evidence_complete': False}
    assert not C.biome_evidence(_anchor([1], [8], complete=False))['biome_evidence_complete']
    assert not C.biome_evidence(_anchor([1], [8, 170], ne_count=256))['biome_evidence_complete']


def test_biome_ids_break_ties_and_match_the_stored_ranking(baseline):
    ms = [{'pos': p, 'low32': p, 'total': 3, 'best_score': 700, 'n750': 0, 'n700': 1, 'n650': 3, 'viable_types': 11,
           'biome_ids': b} for p, b in ((0, 30), (1, 34), (2, 34))]
    ranked = sorted(ms, key=C.promotion_key)
    assert [m['pos'] for m in ranked] == [1, 2, 0]
    assert [r['boundary_field'] for r in C._decide(ranked, 1)] == ['low32', 'low32', 'biome_ids']
    # every stored ranking is reproduced from its stored record
    conn = sqlite3.connect(baseline[0] / 'campaign.sqlite')
    for ranking, blob in conn.execute('SELECT ranking, record FROM results'):
        assert P.canonical(C._unpack(blob)) == ranking
    conn.close()


def test_real_record_biome_evidence(runs_root):
    """The known qualifier: OW IDs and the five mandatory Nether biomes, evidence complete, and the
    stored ranking equals ranking_record of the stored full record."""
    ev = C.FullEvaluator('upper')
    seed = KNOWN_SEED & S.M64
    out, receipt = ev.evaluate(np.array([seed], dtype=np.uint64), 0)
    (_, rank, record), = out
    a = rank['anchors'][0]
    assert a['nether_biome_ids'] == 5 and a['biome_evidence_complete']
    ow = {s['id'] for s in record['anchors'][0]['biomes']['sampling']['samples']}
    assert a['overworld_biome_ids'] == len(ow) and a['biome_ids'] == len(ow | {s['id'] for s in
                                                                            record['anchors'][0]['nether_biomes']['sampling']['samples']})
    assert P.canonical(C.ranking_record(json.loads(json.dumps(record, default=str)))) == P.canonical(rank)


# ---- integrity: corruption of disposable copies of a valid campaign ----------------------------
def _copy(baseline, runs_root, tag):
    import shutil
    dst = runs_root / f'corrupt-{tag}'
    dst.mkdir()
    shutil.copytree(baseline[0], dst / baseline[0].name)
    return dst / baseline[0].name


def _sql(path, *stmts):
    conn = sqlite3.connect(path / 'campaign.sqlite')
    for s, args in stmts:
        conn.execute(s, args)
    conn.commit()
    conn.close()


def _redigest(path):
    """Recompute every receipt digest, as a consistent tamperer would."""
    conn = sqlite3.connect(path / 'campaign.sqlite')
    for seq, r, pos, a, b in conn.execute('SELECT seq, round, pos, start, end FROM receipts').fetchall():
        rows = conn.execute('SELECT seed, ordinal, score, ranking, record FROM results WHERE round = ? AND pos = ? '
                            'AND ordinal >= ? AND ordinal < ? ORDER BY ordinal', (r, pos, a, b)).fetchall()
        conn.execute('UPDATE receipts SET results_digest = ?, qualifying = ? WHERE seq = ?',
                     (C.results_digest(rows), len(rows), seq))
    _rerow(conn)
    conn.commit()
    conn.close()


def _rerow(conn):
    for row in conn.execute('SELECT seq, round, pos, start, end, inputs, retained, qualifying, digest, results_digest, '
                            'receipt, verdicts FROM receipts').fetchall():
        conn.execute('UPDATE receipts SET row_digest = ? WHERE seq = ?', (C.row_digest(row[1:]), row[0]))


def _sql_rerow(path, *stmts):
    """Apply statements and recompute the row digests, as a consistent tamperer would."""
    conn = sqlite3.connect(path / 'campaign.sqlite')
    for q, args in stmts:
        conn.execute(q, args)
    _rerow(conn)
    conn.commit()
    conn.close()


def _one(path):
    conn = sqlite3.connect(path / 'campaign.sqlite')
    row = conn.execute('SELECT seed, pos, ordinal, round, ranking, record FROM results ORDER BY ordinal DESC, seed LIMIT 1'
                       ).fetchone()
    conn.close()
    return row


def test_verify_accepts_the_valid_campaign(baseline):
    out = C.verify(baseline[0])
    assert out['database'] == 'verified' and out['results'] == len(baseline[1][0])


@pytest.mark.parametrize('case,message,on_open', [
    ('missing', 'qualifying counts', True),
    ('duplicate', 'qualifying counts', True),
    ('receipt-inputs', 'interval or counts are invalid', True),
    ('receipt-retained', 'interval or counts are invalid', True),
    ('commit-stats', 'Commit statistics', True),
    ('moved-ordinal', 'differ from those committed', False),
    ('moved-unit', 'saved results differ', False),
    ('corrupt-record', 'differ from those committed', False),
])
def test_corruption_is_refused(baseline, runs_root, empty_low, case, message, on_open):
    """Aggregate damage is refused on every open; record-level damage to already verified receipts
    by full verification, and on open once the receipts are unverified (e.g. a crash before the
    marker advanced)."""
    path = _copy(baseline, runs_root, case)
    seed, pos, ordinal, rnd, ranking, record = _one(path)
    stmt = {
        'missing': ('DELETE FROM results WHERE seed = ?', (seed,)),
        'duplicate': ('INSERT INTO results SELECT ?, pos, ordinal, round, score, ranking, record FROM results WHERE seed = ?',
                      ('123', seed)),
        'moved-ordinal': ('UPDATE results SET ordinal = ordinal - 1 WHERE seed = ?', (seed,)),
        'moved-unit': ('UPDATE results SET pos = 99 WHERE seed = ?', (seed,)),
        'receipt-inputs': ('UPDATE receipts SET inputs = inputs + 1 WHERE seq = 1', ()),
        'receipt-retained': ('UPDATE receipts SET retained = -1 WHERE qualifying > 0', ()),
        'commit-stats': ('UPDATE commits SET seeds = seeds + 1 WHERE seq = 1', ()),
        'corrupt-record': ('UPDATE results SET record = ? WHERE seed = ?', (b'not zlib', seed)),
    }[case]
    _sql(path, stmt)
    ev = C.SyntheticEvaluator(empty={empty_low})
    if on_open:
        with pytest.raises(C.CampaignError, match=message):
            C.Campaign(path, ev).__enter__()
    else:
        with C.Campaign(path, ev):
            pass
    with pytest.raises(C.CampaignError, match=message):
        C.verify(path)
    _sql(path, ("UPDATE meta SET value = '0' WHERE key = 'verified_seq'", ()))
    with pytest.raises(C.CampaignError, match=message):
        C.Campaign(path, ev).__enter__()


@pytest.mark.parametrize('case,message', [
    ('ranking', 'ranking or score'),
    ('score', 'ranking or score'),
    ('seed', 'not scheduled at ordinal'),
    ('unreadable', 'unreadable record'),
    ('decision', 'promotion decision differs'),
])
def test_consistent_tampering_is_caught_by_full_verification(baseline, runs_root, case, message):
    """A tamperer who also rewrites the receipt digests passes the incremental open check of
    already verified receipts, but not full verification (run at every promotion, completion and
    `verify`)."""
    path = _copy(baseline, runs_root, 'full-' + case)
    seed, pos, ordinal, rnd, ranking, record = _one(path)
    rk = json.loads(ranking)
    if case == 'ranking':
        rk['anchors'][0]['biome_ids'] += 1
        stmts = [('UPDATE results SET ranking = ? WHERE seed = ?', (P.canonical(rk), seed))]
    elif case == 'score':
        stmts = [('UPDATE results SET score = score + 1 WHERE seed = ?', (seed,))]
    elif case == 'seed':
        rec = C._unpack(record)
        rec['seed'] = rk['seed'] = rec['anchors'][0]['id'] = rk['anchors'][0]['id'] = '77'
        stmts = [('UPDATE results SET seed = ?, ranking = ?, record = ? WHERE seed = ?',
                  ('77', P.canonical(rk), C._pack(rec), seed))]
    elif case == 'unreadable':
        stmts = [('UPDATE results SET record = ? WHERE seed = ?', (b'\x00garbage', seed))]
    else:
        conn = sqlite3.connect(path / 'campaign.sqlite')
        d = json.loads(conn.execute('SELECT decision FROM rounds WHERE round = 1').fetchone()[0])
        conn.close()
        d['ranked'][0]['metrics']['n650'] += 1
        stmts = [('UPDATE rounds SET decision = ? WHERE round = 1', (P.canonical(d),))]
    _sql(path, *stmts)
    _redigest(path)
    with C.Campaign(path, None):
        pass                                    # already verified receipts are not rescanned on open
    with pytest.raises(C.CampaignError, match=message):
        C.verify(path)


def test_tampered_promotion_and_identity_are_refused(baseline, runs_root, empty_low):
    path = _copy(baseline, runs_root, 'cohort')
    conn = sqlite3.connect(path / 'campaign.sqlite')
    d = json.loads(conn.execute('SELECT decision FROM rounds WHERE round = 1').fetchone()[0])
    conn.close()
    d['promoted'] = d['promoted'][::-1][:2] + [d['ranked'][-1]['pos']]
    _sql(path, ('UPDATE rounds SET decision = ? WHERE round = 1', (P.canonical(d),)))
    with pytest.raises(C.CampaignError, match='cohort differs'):
        C.verify(path)
    with pytest.raises(C.CampaignError, match='Evaluator identity differs'):
        C.Campaign(baseline[0], C.SyntheticEvaluator(rate=7, empty={empty_low})).__enter__()


def test_promotion_metrics_count_only_rounds_through_the_decision(baseline):
    conn = sqlite3.connect(baseline[0] / 'campaign.sqlite')
    pos = json.loads(conn.execute('SELECT cohort FROM rounds WHERE round = 3').fetchone()[0])[0]
    per_round = [C.metrics(conn, pos, None, r)['total'] for r in (1, 2, 3)]
    by_round = [conn.execute('SELECT COUNT(*) FROM results WHERE pos = ? AND round <= ?', (pos, r)).fetchone()[0]
                for r in (1, 2, 3)]
    conn.close()
    assert per_round == by_round and per_round[0] < per_round[2]


TELEMETRY = C.TELEMETRY   # runtime only


def test_evaluators_workers_and_threads_agree(runs_root):
    """Same scheduled seeds through every private build and execution shape (serial reference in
    spawned processes, OpenMP reference, upper-half accelerator with 1 and 4 native threads and
    concurrent sweeps): identical results, receipts and decisions. Batches of 96 homogeneous
    low32s exercise the upper-half cache (n >= 64)."""
    seed = KNOWN_SEED & S.M64
    units = [{'kind': 'family', 'low32': seed & S.M32, 'offset': seed >> 32, 'stride': 1, 'labels': []},
             {'kind': 'family', 'low32': 0x00012345, 'offset': 7, 'stride': 0xffffffff, 'labels': []}]
    shapes = [('reference', 1, 2), ('reference-omp', 2, 1), ('upper', 1, 1), ('upper', 4, 3), ('upper', 4, 3)]
    out = []
    for i, (name, threads, workers) in enumerate(shapes):
        ev = C.FullEvaluator(name, threads)
        path = C.create(f'camp-eq-{i}', preset='fixture-real', units=[dict(u) for u in units], source={'fixture': True},
                        evaluator=ev, key=0, root=runs_root, rounds=[(2, 0, 96), (1, 96, 160)], fixture=True)
        with C.Campaign(path, ev) as c:
            assert c.run(workers=workers) == 'complete'
        conn = sqlite3.connect(path / 'campaign.sqlite')
        records = [{k: v for k, v in C._unpack(b).items() if k not in TELEMETRY}
                   for b, in conn.execute('SELECT record FROM results ORDER BY seed')]
        out.append((conn.execute('SELECT seed, pos, ordinal, round, score, ranking FROM results ORDER BY seed').fetchall(),
                    records,
                    conn.execute('SELECT round, pos, start, end, inputs, retained, qualifying, digest, receipt, verdicts '
                                 'FROM receipts ORDER BY round, pos, start').fetchall(),
                    conn.execute('SELECT round, cohort, decision FROM rounds ORDER BY round').fetchall()))
        mode = conn.execute('SELECT workers, threads, mode FROM commits ORDER BY seq DESC LIMIT 1').fetchone()
        conn.close()
        assert mode == (workers, threads, 'processes' if name == 'reference' and workers > 1 else 'threads')
        assert C.verify(path, reevaluate=3, threads=threads)['reevaluated_receipts'] == 3
    assert out[0][0] and all(o == out[0] for o in out[1:])
    assert any(json.loads(r[8])['discovered_anchors'] for r in out[0][2])    # anchors are part of the parity
    assert (str(KNOWN_SEED), 0, 0, 1) in [r[:4] for r in out[0][0]]


def test_evaluator_settings_are_checked(runs_root):
    with pytest.raises(C.CampaignError, match='Native threads'):
        C.FullEvaluator('reference', 2)
    with pytest.raises(C.CampaignError, match='Unknown evaluator'):
        C.FullEvaluator('full')
    ev = C.FullEvaluator('upper', 18)
    path = C.create('camp-oversub', preset='fixture-real', units=[{'kind': 'family', 'low32': 5, 'offset': 1,
                                                                    'stride': 1, 'labels': []}],
                    source={'fixture': True}, evaluator=ev, key=0, root=runs_root, rounds=[(1, 0, 4)], fixture=True)
    with C.Campaign(path, ev) as c:
        with pytest.raises(C.CampaignError, match='exceeds'):
            c.run(workers=3)
    # resume with a different build of the same predictor is refused
    with pytest.raises(C.CampaignError, match='Evaluator identity differs'):
        C.Campaign(path, C.FullEvaluator('reference-omp')).__enter__()
    assert json.loads((path / 'run.json').read_text())['evaluator'] == 'upper'


def test_arm_b_refuses_a_different_evaluator(runs_root, reference_scan):
    from seed_search.clustering import cli
    src = reference_scan[0].name
    cli.main(['--root', str(runs_root), 'arms', '--run', 'arm-d-x', '--arm', 'D', '--key', '21', '--source', src,
              '--budget', '60', '--evaluator', 'synthetic', '--workers', '1', '--create-only'])
    with pytest.raises(SystemExit, match='same evaluator'):
        cli.main(['--root', str(runs_root), 'arms', '--run', 'arm-b-x', '--arm', 'B', '--key', '22', '--match', 'arm-d-x',
                  '--evaluator', 'upper', '--workers', '1', '--create-only'])
    cli.main(['--root', str(runs_root), 'arms', '--run', 'arm-b-y', '--arm', 'B', '--key', '22', '--match', 'arm-d-x',
              '--evaluator', 'synthetic', '--workers', '1', '--create-only'])


# ---- native receipts, completion and re-evaluation ---------------------------------------------
def _receipt(path, qualifying):
    conn = sqlite3.connect(path / 'campaign.sqlite')
    row = conn.execute('SELECT seq, receipt, verdicts FROM receipts WHERE qualifying {} 0 ORDER BY seq LIMIT 1'
                       .format('>' if qualifying else '=')).fetchone()
    conn.close()
    return row[0], json.loads(row[1]), json.loads(zlib.decompress(row[2]))


def _forge_verdicts(path, seq, receipt, verdicts):
    """Store new verdicts with a recomputed native digest, receipt and row digest: internally consistent."""
    conn = sqlite3.connect(path / 'campaign.sqlite')
    pos, a, b = conn.execute('SELECT pos, start, end FROM receipts WHERE seq = ?', (seq,)).fetchone()
    lo, off, d = conn.execute('SELECT low32, offset, stride FROM units WHERE pos = ?', (pos,)).fetchone()
    receipt = dict(receipt, input_decisions_sha256=C.verdict_digest(S.full_seeds(lo, off, d, a, b), verdicts))
    conn.execute('UPDATE receipts SET digest = ?, receipt = ?, verdicts = ? WHERE seq = ?',
                 (receipt['input_decisions_sha256'], P.canonical(receipt),
                  zlib.compress(P.canonical(verdicts).encode()), seq))
    _rerow(conn)
    conn.commit()
    conn.close()


@pytest.mark.parametrize('qualifying', [False, True])
def test_native_decision_digest_is_verified(baseline, runs_root, qualifying):
    path = _copy(baseline, runs_root, f'digest-{qualifying}')
    seq, receipt, _ = _receipt(path, qualifying)
    _sql(path, ('UPDATE receipts SET digest = ? WHERE seq = ?', ('0' * 64, seq)))      # the column alone
    with pytest.raises(C.CampaignError, match='stored columns differ'):
        C.verify(path)
    path = _copy(baseline, runs_root, f'digest-forged-{qualifying}')
    seq, receipt, _ = _receipt(path, qualifying)
    forged = dict(receipt, input_decisions_sha256='0' * 64)
    _sql_rerow(path, ('UPDATE receipts SET digest = ?, receipt = ? WHERE seq = ?', ('0' * 64, P.canonical(forged), seq)))
    with pytest.raises(C.CampaignError, match='native decision digest differs'):
        C.verify(path)


@pytest.mark.parametrize('change,message', [
    (lambda r, v: (r, v + [[3, 1, 0]]), 'anchor and retained counts'),
    (lambda r, v: (dict(r, discovered_anchors=r['discovered_anchors'] + 1), v + [[3, 1, 0]]), 'decision digest'),
    (lambda r, v: (r, v[1:]), 'counts'),
])
def test_forged_verdicts_are_refused(baseline, runs_root, change, message):
    path = _copy(baseline, runs_root, f'verdicts-{message.split()[0]}-{len(message)}')
    seq, receipt, verdicts = _receipt(path, True)
    receipt2, verdicts2 = change(receipt, verdicts)
    conn = sqlite3.connect(path / 'campaign.sqlite')
    conn.execute('UPDATE receipts SET receipt = ?, verdicts = ? WHERE seq = ?',
                 (P.canonical(receipt2), zlib.compress(P.canonical(sorted(verdicts2)).encode()), seq))
    _rerow(conn)
    conn.commit()
    conn.close()
    with pytest.raises(C.CampaignError, match=message):
        C.verify(path)


def test_reevaluation_catches_a_consistently_forged_rejection(baseline, runs_root, empty_low):
    """One rejected seed's verdict changed (qualifying counts unchanged) with every digest recomputed:
    structural verification passes, only re-evaluation can refuse it."""
    ev = C.SyntheticEvaluator(empty={empty_low})
    path = _copy(baseline, runs_root, 'reeval')
    with C.Campaign(path, ev) as c:
        assert c.reevaluate(1000)['reevaluated_receipts'] == c.conn.execute('SELECT COUNT(*) FROM receipts').fetchone()[0]
    seq, receipt, verdicts = _receipt(path, False)
    _forge_verdicts(path, seq, dict(receipt, discovered_anchors=1), [[0, 1, 0]])
    assert C.verify(path)['database'] == 'verified'
    with C.Campaign(path, ev) as c:
        with pytest.raises(C.CampaignError, match='re-evaluation differs'):
            c.reevaluate(1000)


@pytest.mark.parametrize('case,message', [
    ('zero-width', 'interval or counts are invalid'),
    ('premature-decision', 'never opened'),
    ('false-complete', 'final round is not decided'),
    ('decided-uncovered', 'decided without complete coverage'),
    ('cohort', 'cohort differs'),
])
def test_completion_and_promotion_integrity(baseline, runs_root, reference_scan, empty_low, case, message):
    ev = C.SyntheticEvaluator(empty={empty_low})
    if case in ('premature-decision', 'false-complete'):
        path = make(runs_root, f'camp-{case}', reference_scan, ev)
        with C.Campaign(path, ev) as c:
            assert c.run(workers=2, limit=100) == 'paused'
        stmt = {'premature-decision': ("UPDATE rounds SET decision = '{\"promoted\": [0, 1, 2]}' WHERE round = 1", ()),
                'false-complete': ("UPDATE meta SET value = 'complete' WHERE key = 'status'", ())}[case]
    else:
        path = _copy(baseline, runs_root, f'completion-{case}')
        stmt = {'zero-width': ('INSERT INTO receipts (round, pos, start, end, inputs, retained, qualifying, digest, '
                               'results_digest, receipt, verdicts, row_digest) SELECT round, pos, end, end, 0, 0, 0, '
                               'digest, results_digest, receipt, verdicts, row_digest FROM receipts WHERE seq = 1', ()),
                'decided-uncovered': ('UPDATE coverage SET cursor = cursor - 1 WHERE round = 1 AND pos = 0', ()),
                'cohort': ("UPDATE rounds SET cohort = '[0, 1, 3, 2, 4, 5]' WHERE round = 1", ())}[case]
    _sql(path, stmt)
    with pytest.raises(C.CampaignError, match=message):
        with C.Campaign(path, ev):
            pass


def test_one_changed_rejection_fails_parity_with_qualifying_counts_unchanged():
    """A candidate that differs from the reference only in one non-qualifying seed's decision (an
    anchor discovered but not retained) must not compare equal: qualifying records and counts agree."""
    ev = C.SyntheticEvaluator(rate=3)
    seeds = S.full_seeds(77, 5, 1, 1, 200).astype(np.uint64)
    out, ref = ev.evaluate(seeds, 0)
    hits = {off for off, _, _ in out}
    off = next(i for i in range(len(seeds)) if i not in hits)
    verdicts = sorted(ref['verdicts'] + [[off, 1, 0]])
    cand = {**ref, 'verdicts': verdicts, 'discovered_anchors': ref['discovered_anchors'] + 1,
            'input_decisions_sha256': C.verdict_digest(seeds, verdicts)}
    a, b = C.evaluation_view(seeds, out, ref), C.evaluation_view(seeds, out, cand)
    assert a['records'] == b['records'] and a['receipt']['retained_inputs'] == b['receipt']['retained_inputs']
    assert a != b and a['receipt']['input_decisions_sha256'] != b['receipt']['input_decisions_sha256']
    stored = {k: cand[k] for k in C.RECEIPT_FIELDS}                                   # internally consistent forgery
    assert C.receipt_problem(stored, verdicts, 0, len(seeds), sorted(hits)) is None
