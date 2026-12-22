"""Detached Phase A handoff and Phase B continuation on the qualified evaluator."""
import math
from pathlib import Path
import shutil
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
import upper_ab as a
from upper_ab import C, p, rc, require, runs
from verify_closeout import copy_verify

CAP = 24_000_000_000
WINDOW = 25_000_000
COHORT = 500_000_000


def wait_for_a(a_root, stop):
    while not stop():
        if not runs.lock_held(a_root):
            attempts = sorted(a_root.glob('attempt-*.log'))
            if attempts and attempts[-1].with_suffix('.rc').is_file():
                require(attempts[-1].with_suffix('.rc').read_text().strip() == '0', 'Phase A failed')
                require(p.load(a_root/'status.json')['stage'] == 'Phase A complete', 'Phase A incomplete')
                return p.opened(a_root/'SUCCESS.json')
        time.sleep(5)
    raise ValueError('Stopped while waiting for Phase A')


def allocation(outcome, tiers, counts):
    rates = [t['hits']['600']/t['inputs'] for t in tiers]
    if outcome == 'top':
        require(sum(rates[:2]) > 0, 'No top-tier hits')
        return [0.9*rates[0]/sum(rates[:2]), 0.9*rates[1]/sum(rates[:2]), .05, .05]
    if outcome == 'lower':
        second = [t['hits']['650']/t['inputs'] for t in tiers]
        best = max((2, 3), key=lambda t: (rates[t], second[t], -t))
        return [0., 0., .9 if best == 2 else .1, .9 if best == 3 else .1]
    require(outcome == 'inconclusive' and sum(counts[:3]) > 0, 'Unknown decision or empty allocation')
    return [n/sum(counts[:3]) for n in counts[:3]] + [0.]


def verified_parents(a_root, summary, groups, upper):
    parents, totals, seconds = [], [0]*4, [0.]*4
    reserve = 0.
    for g in groups:
        name, tier = g['run'], g['tier']
        path = runs.RUNS_ROOT/name
        receipt = p.load(path/'finished.json')
        backup = summary['backups'][name]
        require(a.sha(a_root/(name+'.sqlite')) == backup['sha256'], 'Phase A backup drift')
        with C.Campaign(path, upper) as c:
            n = c.conn.execute('SELECT count(*) FROM results').fetchone()[0]
            require(a.inspect_campaign(c, g) == g['count'] == receipt['scheduled'] and
                    C.meta(c.conn)['status'] == C.meta(c.conn)['polish'] == 'complete' and
                    receipt['identity'] == backup['identity'] == C.meta(c.conn)['identity_digest'] and
                    receipt['stock']['qualifiers'] == n and receipt['stock']['receipts'] == 24 and
                    receipt['export_sha256'] == a.sha(path/'polished.json'), 'Unverified Phase A parent')
        parents.append(dict(group=g, identity=receipt['identity'],
                            remaining=[dict(u, parent_pos=i) for i,u in enumerate(g['units'])]))
        totals[tier] += g['count']
        windows = [p.opened(f) for f in a_root.glob(name+'-*.json')]
        require(sum(w['target']-w['previous'] for w in windows) == g['count'], 'Phase A timing gap')
        seconds[tier] += sum(w['cost']['wall'] for w in windows)
        reserve = max(reserve, *(w['cost']['wall']-w['work']['wall'] for w in windows))
    require(tuple(totals) == a.BUDGET and summary['total'] == sum(totals) and
            [t['inputs'] for t in summary['tiers']] == totals and reserve > 0 and all(seconds),
            'Phase A totals differ')
    return parents, [s/n for s,n in zip(seconds,totals)], reserve


def next_cohort(parents, weights, used, costs, reserve, seconds_left, cap=CAP):
    available = [sum(len(x['remaining']) for x in parents if x['group']['tier'] == t) for t in range(4)]
    active = [t for t in range(4) if weights[t] > 0]
    if any(not available[t] and not used[t] for t in active):
        return None
    seconds = 0.8*seconds_left - reserve
    remaining_cap = cap-sum(used)
    if seconds <= 0 or remaining_cap <= 0:
        return None
    budget = sum(used) + min(remaining_cap, int(seconds/sum(weights[t]*costs[t] for t in active)))
    for t in sorted(active, key=lambda t: (used[t]/weights[t],t)):
        if not available[t]:
            continue
        goal = int(budget*weights[t])-used[t]
        limit = min(COHORT, remaining_cap, goal, int(seconds/costs[t]))
        if limit < 32*C.CHUNK:
            continue
        # Retain each parent's frozen order and choose across the whole tier before increasing depth.
        candidates = [x for x in parents if x['group']['tier'] == t and x['remaining']]
        parent = min(candidates, key=lambda x: (1-len(x['remaining'])/len(x['group']['units']),x['group']['run']))
        start = parent['group']['depth']
        depth = min(2**32-start, limit, max(1,goal//available[t]))
        count = min(len(parent['remaining']),limit//depth)
        if count*depth < 32*C.CHUNK:
            depth = min(2**32-start,limit//count)
        if count*depth >= 32*C.CHUNK:
            return parent, depth, count
    return None


def continuation(root, parent, units, depth, upper, stock, stop, fixture=False, prefix="upper-ab-v1-b"):
    g = parent['group']
    name = prefix+str(len(list(root.glob('cohort-*.json')))+1).zfill(3)
    start = g['depth']
    pick = dict(parent_run_id=g['run'], parent_identity_digest=parent['identity'], units=units)
    pick['digest'] = p.P.digest(pick)
    count = len(units)*depth
    job = dict(run=name, tier=g['tier'], units=units, start=start, depth=depth, count=count, parent=g['run'],
               parent_identity=parent['identity'], digest=pick['digest'])
    p.seal(root/f'cohort-{name}.json', dict(job=job))
    began = p.now()
    require(not stop(), 'Stopped before continuation creation')
    path = rc.create_parent_bound_continuation(
        runs.RUNS_ROOT/g['run'],pick,run_id=name,cont_start=start,cont_end=start+depth,
        evaluator=upper,stage_budget=count,fixture=fixture,include_fixtures=fixture)
    for boundary in range(WINDOW,count+WINDOW,WINDOW):
        done = a.sweep(root, job, min(boundary,count), upper, stock, stop)
        status(root, 'sweep', run=name, committed=done, scheduled=count, tier=g['tier']+1)
    status(root, 'stock and polish', run=name, committed=count, tier=g['tier']+1)
    finish_start = p.now()
    a.finish(job,upper,stock,stop)
    backup = copy_verify(path/'campaign.sqlite', root/(name+'.sqlite'), False)
    finish_wall = p.elapsed(finish_start)['wall']
    receipt = p.opened(root/f'cohort-{name}.json')
    p.seal(root/f'finished-{name}.json', dict(schedule=receipt['digest'], backup=backup,
           timing=p.elapsed(began), finish_wall=finish_wall, stock=p.load(path/'finished.json')))
    return p.elapsed(began)['wall'], finish_wall


def status(root, stage, **data):
    p.batch.write(root/'status.json', dict(stage=stage,pid=a.os.getpid(),utc=time.time(),**data))


def run_groups(root, parents, weights, costs, reserve, upper, stock, stop, *, cap=CAP, prefix="upper-ab-v1-b"):
    used = [0]*4
    reason = 'time or exposure limit'
    while not stop():
        require(shutil.disk_usage(root).free > 10*2**30, 'Disk reserve')
        choice = next_cohort(parents,weights,used,costs,reserve,a.END-time.time(),cap=cap)
        if choice is None:
            break
        parent,depth,count = choice
        group = parent['group']
        start,tier = group['depth'],group['tier']
        # Includes the author's initial overlap screen. The parent API checks again under lock.
        precheck = time.monotonic()
        with runs.writer_lock(runs.RUNS_ROOT):
            exclude,perms = rc.collect_exclusions(runs.RUNS_ROOT,skip_run_ids=[group['run']])
        compiled = p.fresh.compile_permutations(perms)
        units, rejected = [], []
        for u in parent['remaining'][:count]:
            if stop():
                raise ValueError('Stopped during range audit')
            if u['low32'] in exclude:
                raise ValueError('A continuation family was externally reserved')
            if p.fresh.interval_hits_permutations(u['low32'],u['offset'],u['stride'],start,
                                                   start+depth,compiled=compiled):
                rejected.append(u['low32'])
            else:
                units.append(u)
        if rejected:
            p.seal(root/f'excluded-{rejected[0]}.json',dict(parent=group['run'],families=rejected))
            parent['remaining'] = [u for u in parent['remaining'] if u['low32'] not in rejected]
            continue
        if not units or costs[tier]*len(units)*depth+reserve > .8*(a.END-time.time()):
            reason = 'insufficient time for next verified cohort'
            break
        status(root,'starting continuation',parent=group['run'],tier=tier+1,verified=used)
        elapsed,finish = continuation(root,parent,units,depth,upper,stock,stop,prefix=prefix)
        parent['remaining'] = parent['remaining'][count:]
        used[tier] += count*depth
        measured = (time.monotonic()-precheck-finish)/(count*depth)
        costs[tier] = max(measured, .9*costs[tier])
        reserve = max(reserve, finish)
        status(root,'cohort verified',verified=used,wall_s=elapsed)
    if stop():
        reason = 'deadline or pause between cohorts'
    return used, reason


def main(root, probe=False):
    expected = 'upper-b-probe-r3' if probe else 'upper-b-v1'
    require(root == a.BASE/expected and root == root.resolve(), 'Invalid B root')
    a_root = a.BASE/'upper-ab-v1'
    signal = p.cli.stop_flag()
    def stop():
        return signal() or time.time() >= a.END or (root/'pause.request').exists() or (a_root/'pause.request').exists()
    with runs.writer_lock(root):
        require(not list(root.glob('cohort-*.json')) and not (root/'SUCCESS.json').exists(),
                'Existing Phase B requires explicit recovery')
        if probe:
            for tick in range(3):
                status(root,'probe',tick=tick)
                time.sleep(5)
            p.seal(root/'SUCCESS.json',dict(probe=True))
            return
        try:
            status(root,'waiting for verified Phase A')
            summary = wait_for_a(a_root,stop)
            if stop():
                raise ValueError('Search window closed before handoff')
            identity = p.opened(a_root/'identity.json')
            build,stock,upper = p.preflight(a.BASE/'ranked-20261220')
            require(identity['build'] == build and identity['deadline'] == a.END, 'Phase A build or deadline drift')
            groups = identity['groups']
            a.check_groups(groups,a.inventory())
            parents,costs,reserve = verified_parents(a_root,summary,groups,upper)
            counts = [sum(len(x['remaining']) for x in parents if x['group']['tier'] == t) for t in range(4)]
            weights = allocation(summary['recommendation'],summary['tiers'],counts)
            p.seal(root/'allocation.json',dict(phase_a=summary['digest'],decision=summary['recommendation'],
                   weights=weights,counts=counts,cap=CAP,deadline=a.END,intervals=summary['intervals']))
            used, reason = run_groups(root, parents, weights, costs, reserve, upper, stock, stop)
            p.seal(root/'SUCCESS.json',dict(verified=used,total=sum(used),reason=reason,
                   allocation=p.opened(root/'allocation.json')['digest']))
            status(root,'Phase B complete',verified=used,reason=reason)
        except (ValueError,RuntimeError,OSError) as e:
            status(root,'stopped',reason=str(e))
            raise


if __name__ == '__main__':
    main(Path(sys.argv[1]), probe=sys.argv[2]=='probe')
