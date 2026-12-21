"""Bounded, separately invoked research stages on the verified Linux release."""
from collections import Counter
from contextlib import closing
from itertools import groupby
import json
from pathlib import Path
import sys
import time

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pilot as p
from seed_search.clustering import (campaign as C, policy as P, rank_analysis as stats,
    rank_campaign as rc, rank_discovery as discovery, rank_learning as learning, runs)
from seed_search.clustering.release import require, sha

RUN = {'bands': 'rank2670-7a-v1', 'prefix': 'rank2670-7b-prefix-v1', 'extension': 'rank2670-7b-ext-v1'}
CAP = {'bands': 314572800, 'prefix': 222298112, 'extension': 503316480}
DEPTH, END = 65536, 1048576


def prerequisites(base, build):
    root = base / 'pilot'
    plan = p.read_plan(root, build)
    decision = p.opened(root / 'decision.json')
    require(decision['plan'] == plan['digest'] and decision['summary']['pilot_screen_passed']
            and decision['summary']['pairs'] == 32 and decision['pairs'] == sha(root / 'pairs.json')
            and decision['discoveries'] == p.opened(root / 'experimental-best.json')['digest'],
            'Missing or failed pilot screen')
    for arm in p.ARMS:
        path = runs.run_path(p.IDS[arm])
        require(p.load(path / 'finished.json')['export_sha256'] == sha(path / 'polished.json') ==
                decision['finishes'][arm]['export'], 'Changed pilot evidence')
    return plan, decision


def band_roster(base, build, stop):
    plan, decision = prerequisites(base, build)
    root = base / 'bands'
    excluded, perms = p.batch.exclusions(runs.RUNS_ROOT)
    require(excluded == set(plan['excluded']).union(
        u['low32'] for b in plan['blocks'] for arm in p.ARMS for u in b['units'][arm]), 'New reservations')
    units, blocks = [], []
    for i, block in enumerate(plan['blocks']):
        require(not stop(), 'Stopped during planning')
        rows = p.rs.read_array(p.rs.group_dir(base / 'pilot', i) / 'survivors.bin', p.rs.SURVIVOR_DTYPE)
        require(p.hashlib.sha256(rows.tobytes()).hexdigest() == block['shortlist_digest'], 'Shortlist drift')
        # Restore the one-block adapter only while drawing, preserving original rank numbers.
        keys = {str(low): int(key) for low, key in zip(rows['low32'].tolist(), rows['detailed_key'].tolist())}
        subset = dict(plan, blocks=[dict(block, shortlist_keys=keys, shortlist_digest=P.digest(rows['low32'].tolist()))])
        tmp = rc.plan_7a_roster(subset, excluded=excluded, permutations=perms)
        picked = tmp['units']
        require(len(picked) == 150 and tmp['blocks'][0]['control_eligible'] == p.N-2*p.K, 'Band shortfall')
        for u in picked:
            lb = u['labels'][0]
            bkey = 267071 ^ i
            if lb['stratum'] != 'control':
                band_index = int(lb['stratum'].split('_')[1])
                bkey ^= band_index << 16
                lo, hi = rc.DEFAULT_PILOT_BANDS[band_index-1]
                require(lo <= lb['orig_rank'] <= hi and int(rows[lb['orig_rank']-1]['low32']) == u['low32']
                        and lb['detailed_key'] == int(rows[lb['orig_rank']-1]['detailed_key']), 'Out-of-band draw')
                lb['zero_modeled_mass'] = lb['detailed_key'] == p.rs.INT32_MIN
            require((u['offset'], u['stride']) == C.family_schedule(bkey, u['low32']), 'Schedule drift')
        units.extend(picked)
        blocks.extend(tmp['blocks'])
        print('Band roster block', i+1, flush=True)
    require(len({u['low32'] for u in units}) == 4800, 'Duplicate band selection')
    return p.seal(root / 'roster.json', dict(schema='ranked-7a-roster-v1', preset=rc.PRESET_7A, depth=DEPTH,
        pilot_plan_digest=plan['digest'], decision=decision['digest'], build=build, operator=sha(Path(__file__)),
        zero_mass_fit='minimum finite training key, preserve originals',
        blocks=blocks, units=units, budget=CAP['bands'], replay=420000, polish=100))


def group_label(unit):
    label = unit['labels'][0]
    return (label['block'] if 'block' in label else label['pool'], label['stratum'],
            '+'.join(sorted(label.get('policies', []))) or 'none')


def groups(units):
    pos = 0
    for (block, stratum, policy), grouped in groupby(units, key=group_label):
        end = pos + len(list(grouped))
        yield pos, end, block, stratum, policy
        pos = end


def verify_units(c, roster, stage):
    lo, hi = (DEPTH, END) if stage == 'extension' else (0, DEPTH)
    require(len(roster['units'])*(hi-lo) == CAP[stage] and
            c.identity['rounds'] == [[len(roster['units']), lo, hi]] and not c.identity['fixture'],
            'Budget or interval drift')
    for pos, unit in enumerate(roster['units']):
        require(all(c.units[pos][k] == unit[k] for k in ('low32', 'offset', 'stride', 'labels')), 'Unit drift')


def sweep(root, stage, roster, path, upper, stop):
    size = END-DEPTH if stage == 'extension' else DEPTH
    log = root / 'windows.jsonl'
    recorder = rc.TimingRecorder(log)
    with runs.writer_lock(runs.RUNS_ROOT), C.Campaign(path, upper) as c:
        verify_units(c, roster, stage)
        for start, end, block, stratum, policy in groups(roster['units']):
            done = c.conn.execute('SELECT COALESCE(SUM(inputs),0) FROM receipts').fetchone()[0]
            boundary = root / f'boundary-{end}.json'
            if boundary.exists():
                require(done >= end*size and p.opened(boundary)['roster'] == roster['digest'], 'Stale boundary')
                continue
            require(done == start*size and not stop() and not runs.pause_requested(path), 'Unreconciled prefix')
            limit = None if end == len(roster['units']) else (end-start)*size
            with recorder.window(path.name, stage, f'{block}/{stratum}', policy, notes=f'{start}-{end}'):
                state = c.run(workers=8, limit=limit, stop=stop)
            done = c.conn.execute('SELECT SUM(inputs) FROM receipts').fetchone()[0]
            require(done == end*size and state == ('complete' if limit is None else 'paused'),
                    'Interrupted timing window')
            p.seal(boundary, dict(start=start, end=end, committed=done, roster=roster['digest']))
            if block % 4 == 3:
                print('Committed group ending at', end, flush=True)


class Meter:
    """Time the original stock calls without changing inputs, outputs or verifier semantics."""
    def __init__(self, stock, units):
        self._stock = stock
        self.pos = {u['low32']: i for i, u in enumerate(units)}
        self.rows = []

    def __getattr__(self, name):
        return getattr(self._stock, name)

    def evaluate(self, seeds, start):
        pos = self.pos[int(seeds[0]) & p.S.M32]
        before = p.now()
        result = self._stock.evaluate(seeds, start)
        self.rows.append(dict(pos=pos, n=len(seeds), **p.elapsed(before)))
        return result


def finish(root, stage, roster, path, upper, stock, stop):
    with runs.writer_lock(runs.RUNS_ROOT):
        require(not list(path.glob('final-*.json')) and not (path / 'finished.json').exists(),
                'Prior finish debit requires reconciliation')
        with C.Campaign(path, upper) as c:
            verify_units(c, roster, stage)
            require(C.meta(c.conn)['status'] == 'complete', 'Incomplete sweep')
            require(c.conn.execute('SELECT COUNT(*) FROM results').fetchone()[0] <= 26784,
                    'Verification allowance exhausted')
        meter = Meter(stock, roster['units'])
        receipt = rc.finish_ranked(path, meter, receipts=24, replay_cap=420000, polish_cap=100,
                                   replay_allowance=420000, evaluator=upper, stop=stop)
        require(sum(r['n'] for r in meter.rows) == receipt['stock']['evaluations'], 'Missing replay charge')
        p.seal(root / 'verification.json', dict(rows=meter.rows, receipt=receipt, roster=roster['digest']))


def run(base, stage, action, build, stock, upper, stop, *, create=None):
    root = base / stage
    root.mkdir(exist_ok=True)
    with runs.writer_lock(root):
        if action == 'plan' and stage == 'bands':
            require(not (root / 'roster.json').exists(), 'Roster already published')
            band_roster(base, build, stop)
            return
        roster = p.opened(root / 'roster.json')
        require(roster['build'] == build and roster['operator'] == sha(Path(__file__)) and
                roster['budget'] == CAP[stage] and roster['replay'] == 420000 and roster['polish'] == 100,
                'Stage identity or cap drift')
        path = runs.run_path(RUN[stage])
        if action == 'sweep':
            if not path.exists():
                if stage == 'bands':
                    _, decision = prerequisites(base, build)
                    require(roster['decision'] == decision['digest'], 'Stale pilot decision')
                    rc.create_7a_campaign(roster, run_id=path.name, evaluator=upper)
                else:
                    create(roster, path.name, upper)
            sweep(root, stage, roster, path, upper, stop)
        elif action == 'finish':
            finish(root, stage, roster, path, upper, stock, stop)
        else:
            raise ValueError('Unknown invocation')


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base', type=Path)
    parser.add_argument('action', choices=('plan', 'sweep', 'finish'))
    args = parser.parse_args()
    run(args.base, 'bands', args.action, *p.preflight(args.base), p.cli.stop_flag())
