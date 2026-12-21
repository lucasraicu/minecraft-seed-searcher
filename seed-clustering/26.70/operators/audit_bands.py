"""Audit verified campaign groups, reconcile disjoint CPU windows and freeze the 7A fit."""
from collections import Counter, defaultdict
from contextlib import closing
import json
import math
from pathlib import Path
import sqlite3
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import trial as t
import pilot as p
from seed_search.clustering import (campaign as C, policy as P, rank_analysis as stats,
    rank_discovery as discovery, rank_learning as learning, rank_learning_model as model, runs)
from seed_search.clustering.release import require, sha


def read_outcome(path):
    """Restore the uint32 family keys before checking the original numerical sort order."""
    doc = p.load(path)
    for group in doc['groups']:
        data = group['family_hits_550']
        require(all(str(int(k)) == k and 0 <= int(k) <= p.S.M32 for k in data), 'Invalid family key')
        group['family_hits_550'] = {int(k):v for k,v in data.items()}
    require(P.digest({k:v for k,v in doc.items() if k != 'digest'}) == doc['digest'], 'Outcome drift')
    return doc


def resources(base, name):
    data = (base / 'logs' / (name + '.resources')).read_text().splitlines()[-1]
    wall, user, system, mem = map(float, data.split())
    return dict(cpu=user+system, wall=wall, peak_kib=int(mem))


def reconcile(base, stage, upper):
    root = base / stage
    roster = p.opened(root / 'roster.json')
    units = roster['units']
    path = runs.run_path(t.RUN[stage])
    final = p.load(path / 'finished.json')
    verification = p.opened(root / 'verification.json')
    require(verification['receipt'] == final and verification['roster'] == roster['digest']
            and final['scheduled'] == t.CAP[stage] and final['export_sha256'] == sha(path / 'polished.json'),
            'Changed finish')
    low, high = (t.DEPTH, t.END) if stage == 'extension' else (0, t.DEPTH)
    scores = [[] for _ in units]
    with C.Campaign(path, upper) as c:
        c.check(full=True)
        t.verify_units(c, roster, stage)
        require(c.conn.execute('PRAGMA integrity_check').fetchall() == [('ok',)] and
                C.meta(c.conn)['identity_digest'] == final['identity'] and
                C.meta(c.conn)['status'] == C.meta(c.conn)['polish'] == 'complete', 'Bad campaign')
        require(c.conn.execute('SELECT COUNT(*) FROM coverage WHERE cursor=?', (high,)).fetchone()[0]
                == len(units), 'Cursor drift')
        require(c.conn.execute('SELECT COUNT(*) FROM receipts WHERE start>=? AND end<=? AND inputs=16384',
                (low, high)).fetchone()[0] * 16384 == t.CAP[stage], 'Receipt coverage drift')
        for pos, ordinal, score, seed, blob in c.conn.execute(
                'SELECT pos,ordinal,score,seed,record FROM results ORDER BY pos,ordinal'):
            rec = C._unpack(blob)
            require(low <= ordinal < high and str(rec['seed']) == seed and
                    score == rec['anchors'][0]['baseline_score_observed'], 'Record drift')
            scores[pos].append(score)
        polished = [C._unpack(r[0])['anchors'][0]['baseline_score_observed']
                    for r in c.conn.execute('SELECT record FROM polished')]
        n = sum(map(len, scores))
        require(len(polished) == final['polish'] == min(100, n) and
                final['stock'] == dict(evaluations=393216+n, qualifiers=n, receipts=24)
                and n <= 26784, 'Stock or polish drift')
    windows = [json.loads(x) for x in (root / 'windows.jsonl').read_text().splitlines()]
    learning._check_non_overlapping_windows(windows)
    direct = defaultdict(float)
    calls = Counter()
    for r in verification['rows']:
        require(0 <= r['pos'] < len(units) and r['n'] in (1, 16384) and r['cpu'] > 0, 'Bad replay window')
        direct[r['pos']] += r['cpu']
        if r['n'] == 1:
            calls[r['pos']] += 1
    require(len(verification['rows']) == n+24 and all(calls[i] == len(s) for i, s in enumerate(scores)),
            'Singleton charges differ from verified counts')
    names = [stage+'-'+mode for mode in ('plan', 'sweep', 'finish')]
    if stage == 'bands':
        names.insert(1, 'bands-plan2')
    times = {k: resources(base, k) for k in names}
    total = sum(v['cpu'] for v in times.values())
    shared = total - sum(direct.values()) - sum(w['cpu_seconds'] for w in windows)
    require(shared >= 0, 'Overlapping CPU charges')
    result, metadata = [], {}
    for w, (a, z, block, stratum, policies) in zip(windows, t.groups(units), strict=True):
        require(w['notes'] == f'{a}-{z}' and w['stratum'] == f'{block}/{stratum}'
                and w['policy_member'] == policies and w['cpu_seconds'] > 0 and
                p.opened(root / f'boundary-{z}.json')['committed'] == z*(high-low), 'Group drift')
        replay = sum(direct[i] for i in range(a,z))
        cpu = w['cpu_seconds'] + replay + shared*(z-a)/len(units)
        group_scores = [s for xs in scores[a:z] for s in xs]
        result.append(dict(block=block, stratum=stratum, start=a, end=z, policies=policies,
            evaluated=(z-a)*(high-low), cpu_seconds=cpu, replay_cpu=replay, sweep_cpu=w['cpu_seconds'],
            scores=group_scores, family_hits_550={units[i]['low32']: sum(s>=550 for s in scores[i])
                                                for i in range(a,z) if any(s>=550 for s in scores[i])}))
        for pos in range(a,z):
            lb = units[pos]['labels'][0]
            metadata[pos] = dict(assignment=stratum, rank_scope=('control' if stratum == 'control' else
                'band' if stage == 'bands' else 'residual'), rank=lb.get('orig_rank'),
                score_components=lb, inclusion_prob=lb.get('inclusion_prob'), joint_prob=lb.get('joint_prob'))
    require(math.isclose(sum(g['cpu_seconds'] for g in result), total, rel_tol=1e-10), 'Missing CPU cost')
    db_path = base / 'pilot/learning.sqlite'
    recon = learning.reconcile_campaign(db_path, path, phase=stage, arm='mixed', stage=stage,
        model_version='ranked-v1', scan_manifest_digest=p.opened(base / 'pilot/plan.json')['digest'],
        unit_metadata=metadata, timing_log=root / 'windows.jsonl')
    require(not recon['missing_timing_windows'], 'Missing reconciliation windows')
    with closing(sqlite3.connect(db_path)) as db:
        with db:
            for w, g in zip(windows, result, strict=True):
                changed = db.execute('UPDATE receipt_reconciliations SET cpu_window_id=? WHERE campaign_id=? '
                    'AND unit_pos>=? AND unit_pos<?', (w['window_id'], path.name, g['start'], g['end']))
                require(changed.rowcount == (g['end']-g['start'])*(high-low)//16384, 'Receipt linkage drift')
            db.execute('UPDATE family_units SET dropped=0 WHERE campaign_id=?', (path.name,))
            if stage == 'extension':
                db.execute('UPDATE family_units SET dropped=1 WHERE campaign_id=? AND low32 NOT IN '
                           '(SELECT low32 FROM family_units WHERE campaign_id=?)', (t.RUN['prefix'], path.name))
        actual = db.execute('SELECT COUNT(*),sum(committed_end-committed_start),sum(qualifiers),sum(n500),'
            'sum(n550),sum(n600),sum(n650),sum(n700),sum(n766) FROM family_units WHERE campaign_id=?',
            (path.name,)).fetchone()
        require(actual == (len(units), t.CAP[stage], n, *(sum(x>=k for xs in scores for x in xs)
                 for k in stats.THRESHOLDS)) and db.execute('PRAGMA integrity_check').fetchall() == [('ok',)],
                 'Derived learning data differs from campaign')
    outcome = p.seal(root / 'outcome.json', dict(scores=scores, groups=result, roster=roster['digest']))
    evidence = dict(times=times, cpu=total, shared=shared, replay=sum(direct.values()), finish=final,
        counts={str(k):sum(s>=k for xs in scores for s in xs) for k in stats.THRESHOLDS},
        best=max((x for xs in scores for x in xs), default=None), best_polished=max(polished, default=None),
        polished_counts={str(k):sum(s>=k for s in polished) for k in stats.THRESHOLDS}, outcome=outcome['digest'])
    return roster, outcome, evidence


def leaderboard(base, stages):
    entries = [dict(path=runs.run_path(p.IDS[a]), phase='phase5', arm=a) for a in p.ARMS]
    for stage in stages:
        entry = dict(path=runs.run_path(t.RUN[stage]), phase=stage, arm='mixed')
        if stage == 'prefix' and 'extension' in stages:
            picks = p.opened(base / 'extension/roster.json')['units']
            entry['dropped_positions'] = set(range(3392)) - {u['parent_pos'] for u in picks}
        entries.append(entry)
    total = 0
    for e in entries:
        path = e['path']
        final = p.load(path / 'finished.json')
        require(sha(path / 'polished.json') == final['export_sha256'], 'Prior export changed')
        total += final['stock']['qualifiers']
    file = base / stages[-1] / 'experimental-best.json'
    ledger = discovery.rebuild_experimental_best(entries, file)
    require(ledger['distinct_qualifiers_seen'] == total, 'Discovery coverage drift')
    for row in ledger['records']:
        row['verification_status'] = 'pending' if (row['polished_score'] or 0) >= 766 else 'verified'
        row['verification_notes'] = 'Stock singleton verified raw score. Refined score is separate.'
    ledger['verified_ge_766_count'] = sum(r['raw_score'] >= 766 and r['verification_status']=='verified'
                                        for r in ledger['records'])
    ledger['pending_ge_766_count'] = sum(r['verification_status']=='pending' for r in ledger['records'])
    ledger['digest'] = P.digest({k:v for k,v in ledger.items() if k!='digest'})
    p.batch.write(file, ledger)
    return dict(digest=ledger['digest'], total=total, record_review=bool(ledger['pending_ge_766_count']
                or ledger['verified_ge_766_count']))


def analyze(base, build, upper):
    plan, pilot = t.prerequisites(base, build)
    roster, out, evidence = reconcile(base, 'bands', upper)
    require(roster['decision'] == pilot['digest'] and roster['build'] == build, 'Wrong development cohort')
    bands = {name: [] for name in stats.BAND_NAMES}
    controls, train, support = [], [], defaultdict(list)
    floor = min(u['labels'][0]['detailed_key'] for u in roster['units']
                if u['labels'][0].get('detailed_key', p.rs.INT32_MIN) > p.rs.INT32_MIN)
    ranked_cpu = 0
    for g in out['groups']:
        require(g['end']-g['start'] == 30, 'Unbalanced draw')
        if g['stratum'] == 'control':
            controls.append(g)
            continue
        name = stats.BAND_NAMES[int(g['stratum'].split('_')[1])-1]
        bands[name].append(g)
        ranked_cpu += g['sweep_cpu'] + g['replay_cpu']
        for pos in range(g['start'], g['end']):
            u = roster['units'][pos]
            lb, scores = u['labels'][0], out['scores'][pos]
            row = dict(low32=u['low32'], detailed_key=max(lb['detailed_key'], floor),
                zero_mass=lb['zero_modeled_mass'], structural_rank=lb['orig_rank'], n_uppers=t.DEPTH,
                hits_500=sum(x>=500 for x in scores), hits_550=sum(x>=550 for x in scores),
                inclusion_prob=lb['joint_prob'], stage='7A')
            train.append(row)
            support[name].append(row)
    require(len(train) == 3840 and len(controls) == 32, 'Wrong training set')
    fit = model.fit_poisson_challenger(train, unit_cpu_per_upper=ranked_cpu/3600/(len(train)*t.DEPTH))
    summary = stats.analyze_band_direction(bands, control_rows=controls)
    frozen = p.seal(base/'bands/model.json', dict(model=fit.to_dict(), zero_mass=sum(r['zero_mass'] for r in train),
        floor=floor, outcome=out['digest'], calibration={k:model.calibration_550(fit,v) for k,v in support.items()},
        supported_population=model.population_rate_estimate(train)))
    ledger = leaderboard(base, ['bands'])
    return p.seal(base / 'bands/decision.json', dict(evidence=evidence, summary=summary,
        model=frozen['digest'], ledger=ledger, pilot=pilot['digest']))


if __name__ == '__main__':
    base = Path(sys.argv[1])
    build, _, upper = p.preflight(base)
    with runs.writer_lock(runs.RUNS_ROOT):
        result = analyze(base, build, upper)
    print(result['digest'])
