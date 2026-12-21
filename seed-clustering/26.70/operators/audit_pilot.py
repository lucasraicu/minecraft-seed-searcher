"""Read committed coverage only after both finishes. Output stays on the experiment SSD."""
import argparse
from collections import Counter
from contextlib import closing
import json
import math
from pathlib import Path
import random
import sqlite3
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pilot as p
from seed_search.clustering import (campaign as C, policy as P, rank_analysis as stats,
    rank_discovery as discovery, rank_learning as learning, runs)
from seed_search.clustering.release import require, sha


def structure(anchor):
    from seed_search.realm.blueprint import dynamic_v3_score
    counts = {name: len(v['predicted_viable'])
              for group in ('required_structures', 'optional_structures', 'required_nether_structures')
              for name, v in anchor[group].items()}
    _, terms, _ = dynamic_v3_score(counts)
    return terms['core_surplus'] + terms['optional_bonus']


def audit_arm(root, plan, arm, upper, windows, *, fixture=False):
    path = runs.run_path(p.IDS[arm])
    final = p.load(path / 'finished.json')
    require(final['export_sha256'] == sha(path / 'polished.json'), 'Polish export drift')
    costs = {int(w['stratum'].removeprefix('block_')): w for w in windows if w['campaign_id'] == path.name}
    rows, metadata, polished = [], {}, []
    with C.Campaign(path, upper) as c:
        c.check(full=True)
        meta = C.meta(c.conn)
        require(c.conn.execute('PRAGMA integrity_check').fetchall() == [('ok',)] and
                meta['identity_digest'] == final['identity'] and meta['status'] == meta['polish'] == 'complete'
                and c.identity['source']['plan_digest'] == plan['digest'] and
                c.identity['source']['arm'] == arm and c.identity['rounds'] == [[p.K*p.COUNT, 0, p.DEPTH]]
                and final['scheduled'] == p.K*p.COUNT*p.DEPTH and
                final['polish'] == len(c.leaderboard()) <= 100, 'Coverage or identity mismatch')
        count = c.conn.execute('SELECT COUNT(*) FROM results').fetchone()[0]
        require(final['stock'] == dict(evaluations=24*p.DEPTH+count, qualifiers=count, receipts=24)
                and 24*p.DEPTH+count <= 210000, 'Unexpected verification cost')
        require(c.conn.execute('SELECT COUNT(*) FROM receipts WHERE start=0 AND end=? AND inputs=?',
                   (p.DEPTH, p.DEPTH)).fetchone()[0] == p.K*p.COUNT, 'Incomplete receipt sequence')
        require(c.conn.execute('SELECT COUNT(*) FROM coverage WHERE cursor=?',
                               (p.DEPTH,)).fetchone()[0] == p.K*p.COUNT, 'Coverage cursor drift')
        for b, block in enumerate(plan['blocks']):
            start, stop = b*p.K, (b+1)*p.K
            for pos, proposed in enumerate(block['units'][arm], start):
                u = c.units[pos]
                require(all(u[k] == proposed[k] for k in ('low32', 'offset', 'stride', 'labels'))
                        and C.family_schedule(p.SLOT ^ b, u['low32']) == (u['offset'], u['stride']),
                        'Schedule or assignment drift')
                label = u['labels'][0]
                metadata[pos] = dict(assignment=f'{arm}_b{b}', rank=label.get('block_rank'),
                                     rank_scope='block' if arm == 'ranked' else 'control')
                if arm == 'ranked':
                    metadata[pos]['score_components'] = dict(detailed_key=label['detailed_key'])
            scores, hits, points, top = [], Counter(), 0, 0
            for pos, score, blob in c.conn.execute(
                    'SELECT pos,score,record FROM results WHERE pos>=? AND pos<?', (start, stop)):
                a = C._unpack(blob)['anchors'][0]
                require(a['baseline_score_observed'] == score, 'Raw score differs from anchor')
                scores.append(score)
                if not fixture:
                    points += structure(a)
                if score >= 550:
                    hits[c.units[pos]['low32']] += 1
                    top += int(pos-start < 32)
            rows.append(dict(block=b, scores=scores, family_hits_550=dict(hits), top32_ge550=top,
                             structure_sum=points, evaluated=p.K*p.DEPTH,
                             cpu_seconds=costs[b]['cpu_seconds'], wall_seconds=costs[b]['wall_seconds']))
        for seed, blob in c.conn.execute('SELECT seed,record FROM polished ORDER BY rank'):
            record = C._unpack(blob)
            require(str(record['seed']) == seed, 'Polished seed identity drift')
            polished.append(record['anchors'][0]['baseline_score_observed'])
        require(len(polished) == final['polish'] and sum(len(r['scores']) for r in rows) == count,
                'Outcome count differs from finish')
    if arm == 'ranked':
        top = p.rs.read_array(root / 'top1pct.bin', p.rs.TOP_RECORD_DTYPE)
        which = np.flatnonzero(np.isin(top['low32'], np.array([u['low32'] for block in plan['blocks']
                            for u in block['units'][arm]], dtype='u4')))
        by_id = {int(r['low32']): p.rs.unpack_top_record(r) for r in top[which]}
        for pos in metadata:
            u = plan['blocks'][pos//p.K]['units'][arm][pos%p.K]
            if u['low32'] in by_id:
                rec = by_id[u['low32']]
                require(rec['detailed_key'] == u['detailed_key'], 'Compact key drift')
                metadata[pos].update(score_components=rec, counts_at_center=rec['center_counts'])
    db = root / 'learning.sqlite'
    result = learning.reconcile_campaign(db, path, phase='phase5', arm=arm, stage='phase5',
        model_version='ranked-v1', scan_manifest_digest=plan['digest'], unit_metadata=metadata,
        timing_log=root / 'windows.jsonl')
    require(not result['missing_timing_windows'], 'Missing timing')
    with closing(learning.open_learning_db(db, scan_manifest_digest=plan['digest'])) as con:
        with con:
            for b, w in costs.items():
                changed = con.execute('UPDATE receipt_reconciliations SET cpu_window_id=? WHERE campaign_id=? '
                    'AND unit_pos>=? AND unit_pos<?', (w['window_id'], path.name, b*p.K, (b+1)*p.K))
                require(changed.rowcount == p.K, 'Unattributed receipt')
            con.execute('UPDATE family_units SET dropped=0 WHERE campaign_id=? AND stage=?', (path.name, 'phase5'))
        totals = con.execute('SELECT count(*),sum(committed_end-committed_start),sum(qualifiers),'
            'sum(n500),sum(n550),sum(n600),sum(n650),sum(n700),sum(n766) FROM family_units WHERE '
            'campaign_id=? AND stage=?', (path.name, 'phase5')).fetchone()
        require(totals == (p.COUNT*p.K, final['scheduled'], count,
            *(sum(s >= t for r in rows for s in r['scores']) for t in stats.THRESHOLDS)), 'Learning drift')
    return rows, dict(verified=final['stock'], polished=len(polished), best_polished=max(polished, default=None),
        polished_counts={str(t): sum(x >= t for x in polished) for t in stats.THRESHOLDS},
        committed_identity=final['identity'], export=final['export_sha256'])


def costs(root, arms, windows, resource_files):
    """Charge once. The outer process totals include Python startup, checks, guard children and exit."""
    charges = p.charges(root)
    ranking = p.opened(root / 'ranking.json')
    details = {}
    for metric, col in [('cpu_seconds', 'cpu'), ('wall_seconds', 'wall')]:
        totals = {}
        for stage, file in resource_files.items():
            wall, user, system, _ = map(float, file.read_text().split())
            totals[stage] = user+system if col == 'cpu' else wall
        require(totals['inventory'] + .05 >= ranking[col], 'Inconsistent inventory timing')
        selections = [w for w in charges if w['stage'] == 'selection']
        inventory = totals['inventory'] - sum(w[col] for w in selections)
        require(inventory > 0 and len(selections) == 2*p.COUNT, 'Missing selection charges')
        sweep = sum(w[metric] for w in windows)
        shared = totals['sweep'] - sweep
        finishes = [w for w in charges if w['stage'] == 'finish']
        shared += totals['finish'] - sum(w[col] for w in finishes)
        require(shared >= 0 and len(finishes) == 2, 'Inconsistent finish or process costs')
        for arm in p.ARMS:
            finish = next(w[col] for w in finishes if w['arm'] == arm)
            for b, row in enumerate(arms[arm]):
                draw = next(w[col] for w in selections if w['arm'] == arm and w['block'] == b)
                row[metric] += draw + (finish + shared/2)/p.COUNT
        require(math.isclose(inventory + sum(r[metric] for rows in arms.values() for r in rows),
                             sum(totals.values()), rel_tol=1e-10), 'Double-counted process time')
        details[col] = dict(totals=totals, inventory=inventory, shared=shared, sweep=sweep,
            finish={c['arm']: c[col] for c in finishes},
            selection={a: sum(c[col] for c in selections if c['arm'] == a) for a in p.ARMS})
    return details


def independent_gate(arms, report, draws):
    # Independent implementation using a fixed draw matrix in bounded batches.
    rng = random.Random(267003)
    ordered = [arms[a] for a in p.ARMS]
    hits = np.asarray([[sum(s >= 550 for s in r['scores']) for r in rows] for rows in ordered])
    cpu = np.asarray([[r['cpu_seconds'] for r in rows] for rows in ordered])
    trials = []
    for first in range(0, draws, 1000):
        ix = np.array([rng.choices(range(p.COUNT), k=p.COUNT) for _ in range(min(draws-first, 1000))])
        rates = hits[:, ix].sum(axis=2) / cpu[:, ix].sum(axis=2)
        trials.extend(np.divide(rates[0], rates[1], where=rates[1] > 0, out=np.zeros(ix.shape[0])))
    value = report['cost_questions']['does_selection_work']
    require(sum(1 for _ in trials) == draws and
            math.isclose(sorted(trials)[math.ceil(draws*.025)-1], value['lower_bound'], abs_tol=1e-12),
            'Independent confidence bound differs')
    if hits[1].sum():
        require(math.isclose(value['ratio'], (hits[0].sum()/cpu[0].sum())/(hits[1].sum()/cpu[1].sum())),
                'Independent point estimate differs')
    else:
        require(not report['pilot_screen_passed'], 'Empty denominator advanced')


def analyze(root, build, upper, resource_files, *, fixture=False):
    plan = p.read_plan(root, build)
    paths = {a: runs.run_path(p.IDS[a]) for a in p.ARMS}
    require(all((path / 'finished.json').is_file() for path in paths.values()), 'Both finishes required')
    excluded, perms = p.batch.exclusions(runs.RUNS_ROOT, skip_run_ids=p.IDS.values())
    p.rc.validate_pilot_plan(plan, excluded=excluded, permutations=perms)
    windows = [json.loads(x) for x in (root / 'windows.jsonl').read_text().splitlines()]
    require(len(windows) == 2*p.COUNT and [w['campaign_id'] for w in windows] ==
            [p.IDS[a] for b in plan['blocks'] for a in b['order']], 'Incomplete or reordered windows')
    learning._check_non_overlapping_windows(windows)
    arms, finishes = {}, {}
    for arm in p.ARMS:
        arms[arm], finishes[arm] = audit_arm(root, plan, arm, upper, windows, fixture=fixture)
    spending = costs(root, arms, windows, resource_files)
    draws = 1000 if fixture else 100000
    summary = stats.analyze_pilot(arms['ranked'], arms['control'], expected_pairs=p.COUNT, draws=draws,
                                  ranking_cpu_hours=spending['cpu']['inventory']/3600)
    independent_gate(arms, summary, draws)
    # Every raw result already received its independent stock singleton. Do not spend twice.
    entries = [dict(path=path, phase='phase5', arm=arm) for arm, path in paths.items()]
    ledger = discovery.rebuild_experimental_best(entries, root / 'experimental-best.json', allow_fixture=fixture)
    require(ledger['distinct_qualifiers_seen'] == sum(f['verified']['qualifiers'] for f in finishes.values()),
            'Lost or duplicated findings')
    for row in ledger['records']:
        row['verification_status'] = 'verified' if (row['polished_score'] or 0) < 766 else 'pending'
        row['verification_notes'] = 'Stock singleton verified raw score. Refined score is separate.'
    ledger['verified_ge_766_count'] = sum(r['raw_score'] >= 766 and r['verification_status'] == 'verified'
                                        for r in ledger['records'])
    ledger['pending_ge_766_count'] = sum(r['verification_status'] == 'pending' for r in ledger['records'])
    ledger['digest'] = P.digest({k: v for k, v in ledger.items() if k != 'digest'})
    p.batch.write(root / 'experimental-best.json', ledger)
    with closing(sqlite3.connect(root / 'learning.sqlite')) as db:
        require(db.execute('PRAGMA integrity_check').fetchall() == [('ok',)], 'Learning database corrupt')
    p.batch.write(root / 'pairs.json', arms)
    if ledger['pending_ge_766_count'] or ledger['verified_ge_766_count']:
        summary['pilot_screen_passed'] = False
        summary['screen_failure_reasons'].append('Review record evidence before more exposure')
    return p.seal(root / 'decision.json', dict(plan=plan['digest'], costs=spending, summary=summary,
        finishes=finishes, pairs=sha(root / 'pairs.json'), discoveries=ledger['digest']))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base', type=Path)
    base = parser.parse_args().base
    build, _, upper = p.preflight(base)
    with runs.writer_lock(runs.RUNS_ROOT):
        result = analyze(base / 'pilot', build, upper,
                         {s: base / 'logs' / f'pilot-{s}.resources' for s in ('inventory', 'sweep', 'finish')})
    print(json.dumps(result['summary'], sort_keys=True))
