"""Frozen 7B analysis. Use only held-out extension ordinals for the promotion screen."""
from collections import Counter
import math
from pathlib import Path
import random
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import audit_bands as audit
import pilot as p
import pools
import trial as t
from seed_search.clustering import (rank_analysis as stats, rank_discovery as ledger, runs)
from seed_search.clustering.release import require, sha

POLICY = dict(structural='structural_rank',challenger='challenger',best_score='best_score')


def thresholds(scores):
    return {str(k):sum(v>=k for v in scores) for k in stats.THRESHOLDS}


def summarize(pre, extension, picks):
    rows = []
    total_groups = {k:[] for k in (*POLICY, 'passed_over', 'control', 'union')}
    for i in range(32):
        parents = [g for g in pre['groups'] if g['block']==i and g['stratum']!='control']
        groups = [g for g in extension['groups'] if g['block']==i]
        union = [g for g in groups if g['stratum']=='union']
        require(sum(g['end']-g['start'] for g in parents)==96 and
                sum(g['end']-g['start'] for g in groups)==16, 'Unbalanced pool')
        prefix_scores = [s for g in parents for s in g['scores']]
        prefix_cost = sum(g['cpu_seconds'] for g in parents)/3600
        info = dict(pool=i, ordinals_start=t.DEPTH, ordinals_end=t.END, policies={}, passed_over=[],
                    shared_unique_cpu_hours=sum(g['cpu_seconds'] for g in groups)/3600,
                    shared_unique_evaluations=16*(t.END-t.DEPTH))
        for code, name in POLICY.items():
            selected = [g for g in union if code in g['policies'].split('+')]
            indices = [j for g in selected for j in range(g['start'],g['end'])]
            positions = [picks['units'][j]['parent_pos'] for j in indices]
            require(len(set(positions))==4 and set(positions)==set(picks['pools'][i]['policies'][code]),
                    'Membership drift')
            scores = [s for g in selected for s in g['scores']]
            # Every counterfactual policy pays for every group it needs. The experiment pays once.
            info['policies'][name] = dict(picks=positions, incremental_hits_550=sum(x>=550 for x in scores),
                incremental_hits_600=sum(x>=600 for x in scores),
                incremental_cpu_hours=sum(g['cpu_seconds'] for g in selected)/3600,
                prefix_hits_550=sum(x>=550 for x in prefix_scores),prefix_hits_600=sum(x>=600 for x in prefix_scores),
                prefix_cpu_hours=prefix_cost)
            total_groups[code].extend(selected)
        for label, key, other in [('challenger','challenger','structural'),('rank','structural','challenger')]:
            subset = [g for g in union if key in g['policies'].split('+') and other not in g['policies'].split('+')]
            info['disagreement_'+label+'_only_550'] = sum(s>=550 for g in subset for s in g['scores'])
            info['disagreement_'+label+'_only_cpu'] = sum(g['cpu_seconds'] for g in subset)/3600
        for g in groups:
            total_groups[g['stratum']].append(g)
            if g['stratum']=='passed_over':
                for j in range(g['start'],g['end']):
                    pi = picks['units'][j]['labels'][0]['inclusion_prob']
                    u = picks['pools'][i]['union_size']
                    require(pi==(14-u)/(96-u), 'Passed-over probability drift')
                    info['passed_over'].append(dict(hits_550=sum(s>=550 for s in extension['scores'][j]),
                                                    evaluated=t.END-t.DEPTH, inclusion_prob=pi))
        require(len(info['passed_over'])>=2, 'Insufficient passed-over coverage')
        rows.append(info)
    by_group = {}
    for key, groups in total_groups.items():
        scores = [s for g in groups for s in g['scores']]
        by_group[key] = dict(counts=thresholds(scores), qualifiers=len(scores), best=max(scores,default=None),
            cpu_hours=sum(g['cpu_seconds'] for g in groups)/3600,
            evaluated=sum(g['evaluated'] for g in groups), families=sum(g['end']-g['start'] for g in groups))
    return rows, by_group


def crosscheck(rows, summary, draws=100000):
    rng = random.Random(267003)
    for a,b in [('challenger','structural_rank'),('best_score','structural_rank'),('challenger','best_score')]:
        rng.seed(267003)
        x = np.array([[[r['policies'][q]['incremental_hits_550'],r['policies'][q]['incremental_cpu_hours']]
                        for q in (a,b)] for r in rows])
        result = []
        for start in range(0,draws,1000):
            indices = [rng.choices(range(32),k=32) for _ in range(min(1000,draws-start))]
            samples = x[indices].sum(axis=1)
            rates = samples[:,:,0]/samples[:,:,1]
            result.extend(np.divide(rates[:,0], rates[:,1], where=rates[:,1]>0, out=np.zeros(len(samples))))
        reported = summary['comparisons'][a+'_vs_'+b]['incremental']
        require(math.isclose(sorted(result)[math.ceil(.025*draws)-1], reported['lower_bound'],abs_tol=1e-12),
                'Independent held-out lower bound differs')


def analyze(base, build, upper):
    _, econ, fit = pools.eligible(base, build)
    stage = base/'extension'
    picks = p.opened(stage/'roster.json')
    prev = p.opened(base/'prefix/decision.json')
    pre = audit.read_outcome(base/'prefix/outcome.json')
    require(picks['analysis']==sha(Path(__file__)) and picks['frozen_fit']==fit['digest'] and
            picks['economics']==econ['digest'] and picks['prefix']==prev['digest'] and
            prev['evidence']['outcome']==pre['digest'] and picks['parent_roster']==prev['roster'] and
            picks['parent_identity_digest']==prev['evidence']['finish']['identity'], 'Blind freeze changed')
    path = runs.run_path(t.RUN['extension'])
    require(p.load(path/'finished.json')==p.opened(stage/'verification.json')['receipt'], 'Verify before opening')
    vault = stage/'holdout.json'
    if not vault.exists():
        ledger.seal_holdout(vault, campaign_entries=[dict(path=path, phase='extension', arm='mixed')])
    ledger.freeze_and_unseal_holdout(vault, model_digest=fit['digest'], choices_digest=picks['digest'],
                                     analysis_digest=picks['analysis'])
    require(len(ledger.read_holdout_outcomes(vault)) == p.load(path/'finished.json')['stock']['qualifiers'],
            'Blind outcome count drift')
    _, outcome, evidence = audit.reconcile(base, 'extension', upper)
    rows, by_group = summarize(pre, outcome, picks)
    summary = stats.analyze_heldout_pools(rows)
    crosscheck(rows,summary)
    require(summary['experiment_unique_evaluations']==t.CAP['extension'] and math.isclose(
            summary['experiment_unique_cpu_hours'], evidence['cpu']/3600), 'Unique work drift')
    return p.seal(stage/'decision.json', dict(evidence=evidence, summary=summary, groups=by_group,
        membership=sorted(Counter(x['union_size'] for x in picks['pools']).items()),
        ledger=audit.leaderboard(base,['bands','prefix','extension']), roster=picks['digest']))


if __name__ == '__main__':
    base = Path(sys.argv[1])
    build, _, upper = p.preflight(base)
    with runs.writer_lock(runs.RUNS_ROOT):
        print(analyze(base,build,upper)['digest'])
