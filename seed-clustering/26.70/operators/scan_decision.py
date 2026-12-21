"""Phase 6 economics. This command cannot create an inventory or a campaign."""
import math
from pathlib import Path
import random
import shutil
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import trial as t
import audit_bands as audit
import pilot as p
from seed_search.clustering import rank_analysis as stats
from seed_search.clustering.release import require

HORIZON = 42949672960


def distribution(stage, available):
    # Cost and hits per sampled 65,536 prefix, one observation per 30-family stratum per pair.
    totals = np.zeros((32, 5, 2))
    for r in stage['groups']:
        j = 0 if r['stratum'] == 'control' else int(r['stratum'].split('_')[1])
        totals[r['block'], j] = [sum(x>=550 for x in r['scores'])/30, r['cpu_seconds']/30]
    require((totals[:,:,1] > 0).all(), 'Missing costs')
    best = 1 + int(np.argmax(totals[:,1:,0].sum(0) / totals[:,1:,1].sum(0)))
    # At 16,384 both alternatives can choose from the best supported band.
    require(available[best-1] >= 16384, 'Insufficient unused support for capped comparison')
    # Sensitivity only. Fill the full planning horizon at prefix depth, in rank order.
    def fill(capacities):
        remaining = HORIZON//t.DEPTH
        weights = [0]
        for cap in capacities:
            qty = min(remaining, cap)
            weights.append(qty)
            remaining -= qty
        require(remaining == 0, 'Unsupported breadth')
        return np.asarray(weights)
    full = fill([838*512, (8388-838)*512, (83886-8388)*512, (419430-83886)*512])
    pilot = fill(available)

    def compare(samples):
        def rate(a):
            return np.divide(a[...,0], a[...,1], out=np.zeros_like(a[...,0]), where=a[...,1]>0)
        def ratio(a,b):
            return np.divide(a, b, out=np.zeros_like(a), where=b>0)
        r = rate(samples)
        test = rate(np.einsum('bik,i->bk',samples,full))
        alternative = rate(np.einsum('bik,i->bk',samples,pilot))
        return np.column_stack((ratio(r[:,best],r[:,0]),ratio(r[:,best], r[:,best]),
                                ratio(test,r[:,0]),ratio(test,alternative)))
    rng = random.Random(267003)
    draws = []
    for _ in range(100):
        idx = np.array([rng.choices(range(32), k=32) for _ in range(1000)])
        draws.append(compare(totals[idx].sum(axis=1)))
    quantiles = np.sort(np.concatenate(draws),axis=0)
    return dict(best_band=stats.BAND_NAMES[best-1], full_prefix_counts=full.tolist()[1:],
                pilot_prefix_counts=pilot.tolist()[1:], point=compare(totals.sum(0,keepdims=True))[0].tolist(),
                lower=quantiles[2499].tolist(), upper=quantiles[97499].tolist(),
                order=['capped_vs_uniform','capped_vs_unused','prefix_vs_uniform','prefix_vs_unused'])


def decide(base, build):
    plan, pilot = t.prerequisites(base, build)
    bands = p.opened(base/'bands/decision.json')
    outcome = audit.read_outcome(base/'bands/outcome.json')
    require(bands['evidence']['outcome'] == outcome['digest'] and bands['pilot'] == pilot['digest']
            and not bands['ledger']['record_review'], 'Unresolved 7A evidence')
    excluded, _ = p.batch.exclusions(p.runs.RUNS_ROOT)
    available = [0]*4
    for i in range(32):
        rows = p.rs.read_array(p.rs.group_dir(base/'pilot',i)/'survivors.bin', p.rs.SURVIVOR_DTYPE)
        for j,(lo,hi) in enumerate(t.rc.DEFAULT_PILOT_BANDS):
            available[j] += sum(x not in excluded for x in rows['low32'][lo-1:hi].tolist())
    dist = distribution(outcome, available)
    uniform = pilot['summary']['arms']['control']
    budget = HORIZON*uniform['cpu_hours']/uniform['evaluated']
    ctrl = bands['summary']['uniform_control']
    alternate = HORIZON*ctrl['cpu_hours']/ctrl['evaluated']
    # Cost the one-time audit from the two measured, unfiltered four-model passes.
    ref = [p.load(base/f'bench/reference-{b}-0.json') for b in (1,2)]
    estimate = 100000 * sum(x['cpu_seconds'] for x in ref) / (2*p.N*3600)
    scan = 16*pilot['costs']['cpu']['inventory']/3600 + estimate
    result = stats.evaluate_scan_economics(pilot_result=pilot['summary'], band_result=bands['summary'],
        qualification_gates=dict(linux_qualification=True, two_pass_speed_ge_100k=True,
            two_pass_recall_ge_244_of_256=True, storage_recovery=True), budget_b_cpu_hours=budget,
        scan_cost_r_cpu_hours=scan, lower_lift_vs_uniform=dist['lower'][0], lower_lift_vs_inventory=dist['lower'][1],
        capped_band_yield_ratio=dist['point'][0], break_even_gains=[g for g in dist['lower'] if g>1],
        storage_capacity_ok=shutil.disk_usage(base).free > 100 * 2**30)
    return p.seal(base / 'bands/economics.json', dict(horizon=HORIZON, available=available,
        sensitivity=dist, alternative_budget=alternate, estimated_audit_cpu_hours=estimate,
        decision=result, pilot=pilot['digest'], bands=bands['digest']))


if __name__ == '__main__':
    base = Path(sys.argv[1])
    build, _, _ = p.preflight(base)
    with p.runs.writer_lock(p.runs.RUNS_ROOT):
        print(decide(base, build))
