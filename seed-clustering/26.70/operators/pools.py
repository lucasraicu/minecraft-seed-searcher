"""Phase 7B on residual pilot inventory only. Each invocation has a single stage boundary."""
import argparse
from collections import Counter
import json
from pathlib import Path
import random
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pilot as p
import trial as t
import audit_bands as audit
from seed_search.clustering import (campaign as C, policy as P, rank_campaign as rc,
    rank_learning_model as model, runs)
from seed_search.clustering.release import require, sha

SLOT = 267073


def eligible(base, build):
    plan, pilot = t.prerequisites(base, build)
    bands = p.opened(base / 'bands/decision.json')
    econ = p.opened(base / 'bands/economics.json')
    fit = p.opened(base / 'bands/model.json')
    require(econ['bands'] == bands['digest'] and bands['model'] == fit['digest']
            and bands['pilot'] == pilot['digest'] and not bands['ledger']['record_review']
            and econ['decision']['authorize_full_scan'] is False, 'Invalid residual inventory choice')
    return plan, econ, fit


def freeze(base, stage, roster, build, econ, fit):
    roster.pop('digest', None)
    roster.update(inventory='unused pilot, after pilot and bands', build=build,
        operator=sha(Path(t.__file__)), selector=sha(Path(__file__)), analysis=sha(Path(__file__).with_name('audit_extension.py')),
        reconciliation=sha(Path(__file__).with_name('audit_bands.py')), economics=econ['digest'],
        frozen_fit=fit['digest'], budget=t.CAP[stage], replay=420000, polish=100)
    require(len({u['low32'] for u in roster['units']}) == len(roster['units']), 'Duplicate exposure')
    return p.seal(base / stage / 'roster.json', roster)


def residual(plan, base, excluded):
    # Uniform rejection sampling over the raw permutation interval, before loading any ranks.
    rng = random.Random(267072)
    samples = rng.sample(range(plan['start'], plan['end']), 640)
    raw = p.S.permute(p.KEY, np.array(samples, dtype=np.uint64))
    controls = [int(x) for x in raw if int(x) not in excluded][:320]
    require(len(set(controls)) == 320, 'Control shortfall')
    control = set(controls)
    rejected = set(controls)
    pool = []
    for b, block in enumerate(plan['blocks']):
        values = p.rs.read_array(p.rs.group_dir(base/'pilot', b)/'survivors.bin', p.rs.SURVIVOR_DTYPE)
        require(p.hashlib.sha256(values.tobytes()).hexdigest() == block['shortlist_digest'], 'Survivor drift')
        rejected -= set(map(int, values['low32'][np.isin(values['low32'], controls, kind='sort')]))
        # No block can supply more than 16,384 of the first 16,384 eligible ranks.
        kept = 0
        for low, key in zip(values['low32'].tolist(), values['detailed_key'].tolist()):
            if low not in excluded and low not in control and key > p.rs.INT32_MIN:
                pool.append((low,key))
                kept += 1
                if kept == 16384:
                    break
    pool.sort(key=lambda x: (-x[1],x[0]))
    return controls, rejected, pool[:16384]


def prefixes(base, build):
    plan, econ, fit = eligible(base, build)
    excluded, perms = p.batch.exclusions(runs.RUNS_ROOT)
    bands = p.opened(base / 'bands/roster.json')
    require(excluded == set(plan['excluded']) | {u['low32'] for b in plan['blocks'] for arm in p.ARMS
              for u in b['units'][arm]} | {u['low32'] for u in bands['units']}, 'External reservations changed')
    controls, rejected, ranked = residual(plan, base, excluded)
    # Precommit all chosen intervals and refuse any archival collision before prefix creation.
    roster = rc.plan_7b_prefixes(ranked, control_pool=controls, excluded=excluded,
                                pass1_reject_set=rejected, permutations=perms)
    ranks = {low:i for i,(low,key) in enumerate(ranked,1)}
    population = p.N*p.COUNT - 2*p.K*p.COUNT - len(bands['units'])
    for u in roster['units']:
        label = u['labels'][0]
        stratum = label['stratum']
        code = {'control':0,'top':1,'mid':2}[stratum]
        require((u['offset'],u['stride']) == C.family_schedule(SLOT ^ code, u['low32']), 'Prefix key drift')
        label['orig_rank'] = ranks.get(u['low32'])
        label['pool_probability'] = {'control':10/population,'top':16/512,'mid':80/15872}[stratum]
        label['inclusion_prob'] = 32*label['pool_probability']
        label['joint_prob'] = label['inclusion_prob'] * (1 if code == 0 else 1-320/population)
    require(len(roster['units']) == 3392 and len(ranked) == 16384 and
            all(Counter(u['labels'][0]['stratum'] for u in roster['units'] if u['labels'][0]['pool']==i)
                == dict(control=10,top=16,mid=80) for i in range(32)), 'Prefix allocation drift')
    roster.update(control_population=population, control_rejects=len(rejected), ranked_digest=P.digest(ranked))
    return freeze(base,'prefix',roster,build,econ,fit)


def picks(base, build):
    _, econ, fit = eligible(base, build)
    frozen = model.FrozenPoissonChallenger(**fit['model'])
    parent = runs.run_path(t.RUN['prefix'])
    prefix = p.opened(base / 'prefix/roster.json')
    audited = p.opened(base / 'prefix/decision.json')
    require(audited['roster'] == prefix['digest'] and not audited['ledger']['record_review']
            and audited['evidence']['finish'] == p.load(parent / 'finished.json'), 'Unverified parent')
    outcome = audit.read_outcome(base / 'prefix/outcome.json')
    require(audited['evidence']['outcome'] == outcome['digest'], 'Prefix evidence changed')
    labels = [u['labels'][0] for u in prefix['units']]
    def challenger(items):
        scored = {}
        for item in items:
            pos = item['pos']
            row = frozen.score_family(low32=item['low32'], detailed_key=item['detailed_key'],
                hits_500=sum(s>=500 for s in outcome['scores'][pos]), n_uppers=t.DEPTH,
                structural_rank=labels[pos]['orig_rank'])
            scored[pos] = row['sort_key']
        # Preserve the model's exact key, structural-rank and unsigned-ID tiebreaks.
        return {pos:-rank for rank,pos in enumerate(sorted(scored,key=scored.get))}
    manifest = rc.pick_7b_continuations(parent, challenger_fn=challenger)
    for g in manifest['pools']:
        union = set().union(*g['policies'].values())
        require(all(len(set(x))==4 for x in g['policies'].values()) and len(union) == g['union_size']
                and g['passed_over_sampled'] == 14-len(union) >= 2 and g['controls_sampled']==2,
                'Continuation allocation drift')
    require(len(manifest['units'])==512 and len(manifest['pools'])==32, 'Extension budget drift')
    for u in manifest['units']:
        lb = u['labels'][0]
        prior = labels[u['parent_pos']]
        lb.update(orig_rank=prior['orig_rank'], detailed_key=prior.get('detailed_key'),
                  joint_prob=prior['joint_prob']*lb['inclusion_prob'])
    # One disjoint timing window per pool and identical policy membership.
    manifest['units'].sort(key=t.group_label)
    manifest.update(prefix=audited['digest'], parent_roster=prefix['digest'])
    return freeze(base, 'extension', manifest, build, econ, fit)


def create(roster, run_id, upper):
    if run_id == t.RUN['prefix']:
        rc.create_7b_prefix_campaign(roster, run_id=run_id, evaluator=upper)
    else:
        require(run_id == t.RUN['extension'], 'Unrecognized stage')
        rc.create_parent_bound_continuation(runs.run_path(t.RUN['prefix']), roster, run_id=run_id,
            cont_start=t.DEPTH, cont_end=t.END, evaluator=upper, stage_budget=t.CAP['extension'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base', type=Path)
    parser.add_argument('stage', choices=('prefix','extension'))
    parser.add_argument('action', choices=('plan','sweep','finish'))
    args = parser.parse_args()
    base, stage = args.base, args.stage
    build, stock, upper = p.preflight(base)
    root = base / stage
    root.mkdir(exist_ok=True)
    if args.action == 'plan':
        with runs.writer_lock(root):
            require(not (root / 'roster.json').exists(), 'Frozen roster exists')
            chosen = (prefixes if stage == 'prefix' else picks)(base, build)
            print(stage, chosen['digest'])
    else:
        _, econ, fit = eligible(base, build)
        roster = p.opened(root / 'roster.json')
        require(roster['frozen_fit'] == fit['digest'] and roster['economics'] == econ['digest'] and
                roster['selector'] == sha(Path(__file__)) and
                roster['analysis'] == sha(Path(__file__).with_name('audit_extension.py')) and
                roster['reconciliation'] == sha(Path(__file__).with_name('audit_bands.py')), 'Freeze drift')
        t.run(base, stage, args.action, build, stock, upper, p.cli.stop_flag(), create=create)
