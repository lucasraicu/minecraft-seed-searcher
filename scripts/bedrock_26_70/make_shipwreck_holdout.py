#!/usr/bin/env python3
"""Freeze a held-out shipwreck check of the 26.70 Ice Caves rule before any world runs.

The shipwreck rule in native/bridge.c (Ice Caves at Y >= 4 within 20 blocks vetoes a
shipwreck) was chosen on the calibration and verification sites. This batch tests it on a
fresh seed, at the sites where it is most likely to be wrong:

  risk     shipwrecks the rule keeps although Ice Caves lie within 32 blocks, in this order:
           1. vetoed by the alternative floor rule (Ice Caves within 32 blocks reaching
              36 blocks below the estimated sea floor), which also had no false keeps
           2. Ice Caves within 20 blocks just below the threshold (Y 0 or -4)
           3. Ice Caves at Y >= 4 just beyond the radius (within 28 blocks)
           4. any other Ice Caves within 32 blocks
  vetoed   shipwrecks 1.26.52.3 has that the rule vetoes, those the floor rule keeps first

Seeds are the SHA-256 labels 'bedrock-26.70-shipwreck-holdout-<i>' with the most risk
sites inside +-HALF (score: 3 per floor-rule site, 2 per near-threshold site, 1 per risk
site). Each is run in BDS 1.26.70.3. If any risk site is missing there, the seed with the
most missing risk sites is also run in 1.26.52.3, so that a missing site counts against
the rule only when 1.26.52.3 has it; with none missing that attempt is not spent.

Pre-registered reading: a risk site present in 1.26.52.3 and absent in 1.26.70.3 is a
false keep. Any false keep means the rule is too narrow; the union with the floor rule
is then evaluated on these same sites before anything changes.

  make_shipwreck_holdout.py --legacy-src <26.52 checkout>/src --work <scratch dir>
"""
import argparse
import hashlib
import json
import os
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
OUT = ROOT / 'fixtures/bedrock-26.70/shipwreck-holdout/cases.json'
HALF = 6000
RULE = dict(radius=20, min_y=4)            # native/bridge.c SS_ICE_SHIPWRECK_*; checked against the build
FLOOR_RULE = dict(radius=32, below_floor=36)
MATCH_DISTANCE = {'shipwreck': 4}          # as in the verification batch
MAX_RISK, MAX_LOCATES = 150, 200
NONE = -(1 << 31)
RISK_ORDER = ('risk: floor rule vetoes', 'risk: Ice Caves within 20 at Y 0 or -4',
              'risk: Ice Caves at Y>=4 within 28', 'risk: Ice Caves within 32')
VETO_ORDER = ('vetoed: floor rule keeps', 'vetoed: floor rule vetoes too', 'vetoed: no Ice Caves (table flip)')


def label_seed(i):
    return str(int.from_bytes(hashlib.sha256(f'bedrock-26.70-shipwreck-holdout-{i}'.encode()).digest()[:8],
                              'big', signed=True))


def ice(seed, pts):
    """Ice Caves tops (Y <= 63) within 20/28/32 blocks and the estimated floor, per site."""
    from seed_search.backend import Backend
    from seed_search._native import lib
    rows = {}
    with Backend(seed) as b:
        h = b._handle()
        for x, z in pts:
            def top(r):
                v = lib.ss_ice_caves_top(h, x, z, r, -64, 63)
                return None if v == NONE else int(v)
            t32 = top(32)
            row = dict(top20=None, top28=None, top32=t32, floor=None)
            if t32 is not None:
                row.update(top20=top(20), top28=top(28),
                           floor=int(b.heights(np.array([[x, z]], dtype=np.int64))[0][0]))
            rows[(x, z)] = row
    return rows


def rule(r):
    return r['top20'] is not None and r['top20'] >= RULE['min_y']


def floor_rule(r):
    return r['top32'] is not None and r['top32'] >= r['floor'] - FLOOR_RULE['below_floor']


def risk_kind(r):
    if floor_rule(r):
        return RISK_ORDER[0]
    if r['top20'] is not None and r['top20'] >= RULE['min_y'] - 8:
        return RISK_ORDER[1]
    if r['top28'] is not None and r['top28'] >= RULE['min_y']:
        return RISK_ORDER[2]
    return RISK_ORDER[3]


def candidate(seed):
    from seed_search.backend import Backend
    with Backend(seed) as b:
        kept = b.structures('shipwreck', (-HALF, -HALF, HALF - 1, HALF - 1), viable=True)
    rows = ice(seed, kept)
    risk = [k for k, r in rows.items() if r['top32'] is not None]
    if any(rule(rows[k]) for k in risk):
        raise SystemExit('the loaded build keeps a shipwreck this rule vetoes: rebuild or fix RULE')
    kinds = [risk_kind(rows[k]) for k in risk]
    score = 3 * kinds.count(RISK_ORDER[0]) + 2 * (kinds.count(RISK_ORDER[1]) + kinds.count(RISK_ORDER[2])) + len(kinds)
    return seed, score, {k: kinds.count(k) for k in RISK_ORDER}


def dump(src, inp, out):
    env = dict(os.environ, PYTHONPATH=str(src))
    subprocess.run([sys.executable, str(HERE / 'predict_dump.py'), 'shipwrecks', str(inp), str(out), str(HALF)],
                   env=env, check=True, capture_output=True, text=True)


def spread_key(seed, p):
    return hashlib.sha256(f'{seed}:holdout:{p}'.encode()).digest()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--legacy-src', type=Path, required=True)
    ap.add_argument('--work', type=Path, required=True)
    ap.add_argument('--labels', type=int, default=160)
    ap.add_argument('--jobs', type=int, default=12)
    ap.add_argument('--worlds', type=int, default=2)
    args = ap.parse_args()
    from seed_search.profile import active_profile
    if active_profile() != 'bedrock-26.70':
        sys.exit('run under the 26.70 build')
    work = args.work.resolve()
    work.mkdir(parents=True, exist_ok=True)
    labels = [label_seed(i) for i in range(args.labels)]
    ranking_file = work / 'ranking.json'
    if ranking_file.exists():
        ranking = json.loads(ranking_file.read_text())
    else:
        with ProcessPoolExecutor(args.jobs) as pool:
            ranking = sorted(pool.map(candidate, labels), key=lambda t: (-t[1], t[0]))
        ranking_file.write_text(json.dumps(ranking))
    chosen = [s for s, _, _ in ranking[:args.worlds]]
    seeds_file = work / 'chosen.json'
    if seeds_file.exists() and json.loads(seeds_file.read_text()) != chosen:
        sys.exit('work dir holds dumps for other seeds; clear it')
    seeds_file.write_text(json.dumps(chosen))
    files = {}
    for name, src in (('ship_2652.json', args.legacy_src), ('ship_2670.json', ROOT / 'src')):
        files[name] = work / name
        if not files[name].exists():
            dump(src, seeds_file, files[name])
    d52, d70 = (json.loads(files[n].read_text()) for n in ('ship_2652.json', 'ship_2670.json'))
    if (d52['provenance']['profile'], d70['provenance']['profile']) != ('bedrock-26.52', 'bedrock-26.70'):
        sys.exit('dumps are not 26.52 then 26.70')
    cases = [build_case(seed, labels, d52, d70) for seed in chosen]
    inputs = {n: hashlib.sha256(f.read_bytes()).hexdigest() for n, f in files.items()}
    inputs['ranking.json'] = hashlib.sha256(ranking_file.read_bytes()).hexdigest()
    data = json.dumps(dict(
        purpose='Held-out check of the 26.70 shipwreck Ice Caves rule (BDS 1.26.70.3, paired 1.26.52.3 if needed)',
        world_settings=dict(level_type='DEFAULT', experiments='none'),
        predictors=dict(legacy=d52['provenance'], current=d70['provenance']),
        rule_tested=dict(RULE, text='shipwreck vetoed when Ice Caves reach Y >= 4 within 20 blocks'),
        alternative=dict(FLOOR_RULE, text='Ice Caves within 32 blocks reaching 36 blocks below the estimated floor'),
        method=dict(locate='from each exact predicted site; an answer within match_distance of the site means it exists',
                    match_distance=MATCH_DISTANCE, window=[-HALF, HALF]),
        reading=('every seed runs in 1.26.70.3; if risk sites are missing, the seed with the most runs in 1.26.52.3. '
                 'A risk site present in 1.26.52.3 and absent in 1.26.70.3 is a false keep of the rule; any false keep: '
                 'the rule is too narrow and the union with the floor rule is evaluated on these sites first'),
        selection=dict(labels=f'bedrock-26.70-shipwreck-holdout-0..{args.labels - 1}',
                       top=[dict(seed=s, score=sc, kinds=k) for s, sc, k in ranking[:5]]),
        inputs=inputs, seeds=cases), indent=1) + '\n'
    OUT.parent.mkdir(parents=True, exist_ok=True)
    if OUT.exists() and OUT.read_text() != data:
        sys.exit('shipwreck holdout already frozen with different content')
    OUT.write_text(data)
    for c in cases:
        count = {}
        for q in c['locates']:
            count[q['role']] = count.get(q['role'], 0) + 1
        print(c['seed'], c['label'], len(c['locates']), 'locates')
        for k in RISK_ORDER + VETO_ORDER:
            print(f'  {k:45s} {count.get(k, 0)}')
    print('sha256', hashlib.sha256(data.encode()).hexdigest())


def build_case(seed, labels, d52, d70):
    raw52, via52 = ({tuple(p) for p in d52['seeds'][seed][k]} for k in ('raw', 'viable'))
    raw70, via70 = ({tuple(p) for p in d70['seeds'][seed][k]} for k in ('raw', 'viable'))
    rows = ice(seed, sorted(via52 | via70))
    for p in via52 - via70:
        if not rule(rows[p]) and rows[p]['top20'] is not None:
            sys.exit(f'{p}: dropped by the build but not by RULE')
    if any(rule(rows[p]) for p in via70):
        sys.exit('the build keeps a shipwreck this rule vetoes')

    def state(p, raw, via):
        return 'viable' if p in via else 'raw' if p in raw else 'absent'

    def entry(p, role):
        r = rows[p]
        return dict(dimension='overworld', structure='shipwreck', origin=list(p), type='shipwreck', role=role,
                    predicted_2652=state(p, raw52, via52), predicted_2670=state(p, raw70, via70),
                    ice=r, floor_rule='veto' if r['top32'] is not None and floor_rule(r) else 'keep')
    risk = sorted((p for p in via70 if rows[p]['top32'] is not None),
                  key=lambda p: (RISK_ORDER.index(risk_kind(rows[p])), spread_key(seed, p)))
    risk = risk[:MAX_RISK]
    def veto_kind(p):
        r = rows[p]
        if r['top20'] is None or not rule(r):
            return VETO_ORDER[2]
        return VETO_ORDER[1] if floor_rule(r) else VETO_ORDER[0]
    vetoed = sorted(via52 - via70, key=lambda p: (VETO_ORDER.index(veto_kind(p)), spread_key(seed, p)))
    locates = [entry(p, risk_kind(rows[p])) for p in risk]
    locates += [entry(p, veto_kind(p)) for p in vetoed[:MAX_LOCATES - len(locates)]]
    return dict(seed=seed, label=f'bedrock-26.70-shipwreck-holdout-{labels.index(seed)}',
                role='kept shipwrecks with Ice Caves nearby', locates=locates,
                point_kinds=[], points=[], points_predicted_2652=[], points_predicted_2670=[])


if __name__ == '__main__':
    main()
