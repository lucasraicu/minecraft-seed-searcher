"""Phase A only. The ranked prefix API supplies reservations, commits, stock replay and polish."""
import csv
from datetime import datetime
import os
from pathlib import Path
import shutil
import sys
import time

import numpy as np
from seed_search.clustering import campaign as C, rank_campaign as rc, runs, sampling as S, shadow
from seed_search.clustering.release import require, sha

BUNDLE = Path(__file__).resolve().parent
sys.path.insert(0, str(BUNDLE.parent/'operators'))
import pilot as p

BASE = Path(os.environ['CLUSTERING_DATA']) / 'seed-clustering-26.70'
CSV = '85f552ac88337c78ba980fb2131f4e439f238aa354fba13cc0400f59a31ffb53'
KEY = 26701221
END = datetime.fromisoformat('2026-12-23T08:00:00+00:00').timestamp()
BUDGET = (400000000, 600000000, 500000000, 500000000)
EDGES = (32, 128, 512, 4096)
CUTS = (550, 600, 650, 700, 750, 766)
WINDOWS = 20


def inventory():
    path = BASE/'lower10-v1'
    ok = p.load(path/'SUCCESS.json')
    require(ok['stage'] == 'complete' and not ok['review_required'] and ok['ids'] == 2**32
            and ok['hashes'] == sha(path/'hashes.json'), 'Inventory not verified')
    hashes = p.load(path/'hashes.json')
    for name in ('top4096.csv', 'top4096.json', 'identity.json'):
        require(sha(path/name) == hashes[name], 'Changed ' + name)
    require(hashes['top4096.csv'] == CSV, 'Wrong inventory')
    with (path/'top4096.csv').open() as f:
        rows = list(csv.DictReader(f))
    lows = [int(r['low32']) for r in rows]
    require(len(rows) == len(set(lows)) == 4096 and
            all(int(r['rank']) == i and 0 <= low <= S.M32
                for i, (low, r) in enumerate(zip(lows, rows), 1)), 'Invalid ranks')
    return lows


def roster(lows, excluded, perms, stop):
    compiled = p.fresh.compile_permutations(perms)
    groups, dropped = [], {}
    for tier, budget in enumerate(BUDGET):
        units = []
        for rank in range(1 if not tier else EDGES[tier-1]+1, EDGES[tier]+1):
            low = lows[rank-1]
            if low in excluded:
                dropped[rank] = 'reserved'
                continue
            offset, stride = C.family_schedule(KEY, low)
            units.append(dict(kind='family', low32=low, offset=offset, stride=stride,
                              labels=['upper-ab-v1', tier, rank]))
        units.sort(key=lambda u: (S.control_hash(KEY+1, u['low32']), u['low32']))
        while True:
            require(bool(units) and not stop(), 'No eligible tier or stopped')
            q, r = divmod(budget, len(units))
            require(0 < q <= q+bool(r) <= 2**32, 'Invalid depth')
            keep = []
            for i, u in enumerate(units):
                require(not stop(), 'Stopped during range audit')
                if p.fresh.interval_hits_permutations(u['low32'], u['offset'], u['stride'],
                                                       0, q+int(i < r), compiled=compiled):
                    dropped[u['labels'][2]] = 'permutation'
                else:
                    keep.append(u)
            if len(keep) == len(units):
                break
            units = keep
        for depth, members in ((q+1, units[:r]), (q, units[r:])):
            if members:
                g = dict(tier=tier, depth=depth, units=members, count=depth*len(members),
                         run=f'upper-ab-v1-a{tier+1}-{depth}', key=KEY, inventory=CSV)
                groups.append(dict(**g, digest=p.P.digest(g)))
    return groups, {str(k): v for k, v in dropped.items()}


def check_groups(groups, lows):
    seen, totals = set(), [0]*4
    for g in groups:
        t = g['tier']
        require(g['count'] == g['depth']*len(g['units']) and
                g['digest'] == p.P.digest({k:v for k,v in g.items() if k != 'digest'}), 'Roster drift')
        for u in g['units']:
            rank, low = u['labels'][2], u['low32']
            require((EDGES[t-1] if t else 0) < rank <= EDGES[t] and low == lows[rank-1]
                    and low not in seen and (u['offset'], u['stride']) == C.family_schedule(KEY, low),
                    'Duplicate or incorrect family')
            seen.add(low)
        totals[t] += g['count']
    require(tuple(totals) == BUDGET, 'Wrong totals')


def windows(groups):
    for i in range(WINDOWS):
        for j in range(4):
            t = (i+j) % 4
            target = BUDGET[t]*(i+1)//WINDOWS
            for g in groups:
                if g['tier'] == t and target > 0:
                    yield g, min(target, g['count'])
                    target -= g['count']


def inspect_campaign(c, g):
    start = g.get('start', 0)
    source = c.identity['source']
    if start:
        require(source['pick_manifest_digest'] == g['digest'] and
                source['parent_run_id'] == g['parent'] and
                source['parent_identity_digest'] == g['parent_identity'], 'Continuation identity mismatch')
    else:
        require(source['roster_digest'] == g['digest'], 'Prefix identity mismatch')
    require(c.identity['rounds'] == [[len(g['units']), start, start+g['depth']]] and
            all(all(c.units[i][k] == v for k, v in u.items() if k != 'parent_pos') for i,u in enumerate(g['units'])),
            'Campaign identity mismatch')
    return c.conn.execute('SELECT coalesce(sum(inputs),0) FROM receipts').fetchone()[0]


def priority(root, c, stock, stop):
    for row in c.conn.execute('SELECT * FROM results WHERE score>=766'):
        path = root/f"candidate-{row[0]}.json"
        if path.exists():
            continue
        unit = c.units[row[1]]
        shadow._verify_qualifier(row, unit, stock, stop)
        record = stock.polish(row[2], row[0])
        require(record.get('anchors'), 'Lost candidate at polish')
        p.seal(path, dict(seed=row[0], raw=row[4], rank=unit['labels'][2], run=c.path.name,
                          baseline=p.json.loads(row[5]), polished=record, bedrock='pending'))
        print('Bedrock review queued', path.name, flush=True)


def sweep(root, g, target, upper, stock, stop):
    path = runs.RUNS_ROOT/g['run']
    with runs.writer_lock(runs.RUNS_ROOT):
        require(not runs.pause_requested(path) and not stop(), 'Paused')
        with C.Campaign(path, upper) as c:
            before = inspect_campaign(c, g)
            if before >= target and (before < g['count'] or (path/'finished.json').exists()):
                return before
            require(not (path/'finished.json').exists(), 'Unexpected finish')
            final = target == g['count']
            state = c.run(workers=8, limit=None if final else target-before, stop=stop)
            done = inspect_campaign(c, g)
            require(done == target and state == ('complete' if final else 'paused'),
                    f'Interrupted at {done} of {target}')
            priority(root, c, stock, stop)
        return done


def finish(g, upper, stock, stop):
    path = runs.RUNS_ROOT/g['run']
    with runs.writer_lock(runs.RUNS_ROOT):
        require(not list(path.glob('final-*.json')) and not (path/'finished.json').exists(),
                'Prior verification attempt needs reconciliation')
        with C.Campaign(path, upper) as c:
            require(inspect_campaign(c, g) == g['count'], 'Incomplete')
            n = c.conn.execute('SELECT count(*) FROM results').fetchone()[0]
        cap = n+24*C.CHUNK
        receipt = rc.finish_ranked(path, stock, receipts=24, replay_cap=cap, polish_cap=100,
                                   replay_allowance=cap, evaluator=upper, stop=stop)
        require(receipt['scheduled'] == g['count'] and receipt['stock']['qualifiers'] == n
                and receipt['stock']['receipts'] == 24, 'Verification mismatch')


def decision(bounds, high, cpu):
    lo, hi = bounds
    if np.isfinite([lo, hi, high, cpu]).all():
        if lo > 1 and high >= 1 and cpu >= 1:
            return 'top'
        if hi < 1 and high <= 1 and cpu <= 1:
            return 'lower'
    return 'inconclusive'


def summarize(root, groups, cpu):
    import verify_closeout as backups
    rows = [[] for _ in BUDGET]
    leaders, receipts = [], {}
    for g in groups:
        path = runs.RUNS_ROOT/g['run']
        receipt = p.load(path/'finished.json')
        with C.Campaign(path, None) as c:
            require(inspect_campaign(c, g) == g['count'] == receipt['scheduled'] and
                    receipt['identity'] == C.meta(c.conn)['identity_digest'] and
                    receipt['export_sha256'] == sha(path/'polished.json'), 'Finish drift')
            scores = [[] for _ in g['units']]
            for pos, ordinal, score in c.conn.execute('SELECT pos,ordinal,score FROM results'):
                scores[pos].append((ordinal, score))
            require(sum(map(len, scores)) == receipt['stock']['qualifiers'], 'Stock count drift')
            for unit, values in zip(g['units'], scores):
                rows[g['tier']].append([g['depth'], sum(v >= 600 for _,v in values),
                     sum(v >= 650 for _,v in values), unit['labels'][2],
                     sum(i*2 < g['depth'] and v >= 600 for i,v in values),
                     *[sum(v >= k for _,v in values) for k in CUTS]])
            leaders.extend(c.leaderboard())
        receipts[g['run']] = backups.copy_verify(path/'campaign.sqlite', root/(g['run']+'.sqlite'), False)
    p.seal(root/'families.json', dict(fields=['depth','n600','n650','rank','first_half600',*CUTS], tiers=rows))
    p.seal(root/'leaderboard.json', dict(raw=sorted(leaders,
           key=lambda r: -r['anchors'][0]['baseline_score_observed'])[:100]))
    totals, boot = [], np.zeros((2,10000,2))
    rng = np.random.default_rng(KEY+2)
    for t, data in enumerate(rows):
        a = np.asarray(data, dtype=np.int64)
        s = a.sum(axis=0)
        require(s[0] == BUDGET[t], 'Incorrect tier exposure')
        totals.append(dict(inputs=int(s[0]), families=len(data), hits=dict(zip(map(str,CUTS),s[5:].tolist())),
                           cpu_s=cpu[t], ge600_per_million=float(s[1]*1e6/s[0]),
                           ge600_per_cpu_hour=float(s[1]*3600/cpu[t])))
        for start in range(0,10000,100):
            draws = a[rng.integers(len(a),size=(100,len(a))),:3].sum(axis=1)
            boot[t//2,start:start+100] += s[0]*draws[:,1:]/draws[:,:1]
    hits = np.array([list(t['hits'].values())[1:3] for t in totals]).reshape(2,2,2).sum(axis=1)
    with np.errstate(divide='ignore', invalid='ignore'):
        ratio = boot[0]/boot[1]
        high = hits[0,1]/hits[1,1]
        rate = (hits[0,0]*sum(cpu[2:]))/(hits[1,0]*sum(cpu[:2]))
    ci = [np.percentile(ratio[:,i],[2.5,97.5]).tolist() if np.isfinite(ratio[:,i]).all()
          else [None,None] for i in range(2)]
    outcome = decision(ci[0],high,rate) if None not in ci[0]+ci[1] else 'inconclusive'
    return dict(tiers=totals, intervals=ci, recommendation=outcome, phase_b_started=False, backups=receipts)


def execute(root, groups, upper, stock, stop, started, fixture=False):
    totals, cpu = {}, [0.]*4
    charged = set()
    def status(stage, **extra):
        elapsed = p.elapsed(started)
        state = dict(stage=stage, pid=os.getpid(), committed=sum(totals.values()),
                     by_run=totals, wall_s=elapsed['wall'], cpu_s=elapsed['cpu'], utc=time.time(), **extra)
        p.batch.write(root/'status.json', state)
        print(stage, state['committed'], extra, flush=True)
    for g in groups:
        require(not stop(), 'Stopped')
        path = runs.RUNS_ROOT/g['run']
        if not path.exists():
            status('checking ranges', run=g['run'])
            rc.create_7b_prefix_campaign(g, run_id=g['run'], evaluator=upper, key=KEY, fixture=fixture)
        with C.Campaign(path, upper) as c:
            require(bool(c.identity['fixture']) == fixture, 'Fixture mismatch')
            totals[g['run']] = inspect_campaign(c, g)
    for g, target in windows(groups):
        name, t = g['run'], g['tier']
        path = runs.RUNS_ROOT/name
        saved = root/f'{name}-{target}.json'
        if saved.exists():
            require(totals[name] >= target, 'Window ahead of database')
            if saved not in charged:
                cpu[t] += p.opened(saved)['cost']['cpu']
                charged.add(saved)
            continue
        if totals[name] >= target and (target < g['count'] or (path/'finished.json').exists()):
            continue
        require(shutil.disk_usage(root).free > 10*2**30, 'Disk reserve')
        before = p.now()
        old = totals[name]
        status('sweep', run=name, tier=t+1, target=target)
        totals[name] = sweep(root, g, target, upper, stock, stop)
        work = p.elapsed(before)
        status('committed', run=name, seeds_s=(totals[name]-old)/work['wall'])
        if target == g['count']:
            status('stock and polish', run=name)
            finish(g, upper, stock, stop)
        cost = p.elapsed(before)
        cpu[t] += cost['cpu']
        p.seal(saved, dict(previous=old, target=target, work=work, cost=cost))
        charged.add(saved)
    require(sum(totals.values()) == sum(BUDGET), 'Incomplete')
    status('reconciling')
    common = max(0, p.elapsed(started)['cpu']-sum(cpu))
    return [x+common*n/sum(BUDGET) for x,n in zip(cpu,BUDGET)]


def main(mode, root):
    require(mode in ('start','probe','resume') and root == BASE/(
        'upper-ab-probe' if mode == 'probe' else 'upper-ab-v1'), 'Invalid command')
    started = p.now()
    with runs.writer_lock(root):
        require(not (root/'SUCCESS.json').exists(), 'Already complete')
        signal = p.cli.stop_flag()
        def stop():
            return signal() or time.time() >= END or (root/'pause.request').exists()
        require(not stop() and shutil.disk_usage(root).free > 50*2**30, 'Time or space limit')
        p.batch.write(root/'status.json', dict(stage='preflight', pid=os.getpid()))
        build, stock, upper = p.preflight(BASE/'ranked-20261220')
        lows = inventory()
        if mode == 'probe':
            for i in range(4):
                p.batch.write(root/'status.json', dict(stage='probe', tick=i, pid=os.getpid()))
                time.sleep(5)
            p.seal(root/'SUCCESS.json',dict(build=build))
            return
        ident = root/'identity.json'
        require(ident.exists() == (mode == 'resume'), 'Wrong launch mode')
        prior = p.opened(ident)['groups'] if ident.exists() else []
        with runs.writer_lock(runs.RUNS_ROOT):
            excluded, perms = rc.collect_exclusions(runs.RUNS_ROOT, skip_run_ids=[g['run'] for g in prior])
            p.batch.write(root/'status.json', dict(stage='auditing full ranges', pid=os.getpid()))
            groups, dropped = roster(lows, excluded, perms, stop)
            check_groups(groups, lows)
            require(prior or all(not (runs.RUNS_ROOT/g['run']).exists() for g in groups), 'Duplicate')
            p.seal(ident,dict(build=build, groups=groups, dropped=dropped, deadline=END,
                              operator=sha(BUNDLE/'SHA256SUMS'), inventory=CSV))
        cpu = execute(root, groups, upper, stock, stop, started)
        summary = summarize(root, groups, cpu)
        p.seal(root/'SUCCESS.json', dict(**summary, total=sum(BUDGET), **p.elapsed(started)))
        p.batch.write(root/'status.json', dict(stage='Phase A complete', committed=sum(BUDGET),
                                               phase_b_started=False))


if __name__ == '__main__':
    main(sys.argv[1], Path(sys.argv[2]))
