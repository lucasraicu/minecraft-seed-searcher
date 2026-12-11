#!/usr/bin/env python3
"""Freeze the held-out Bedrock 26.70 verification batch before any world runs.

Run under this worktree (26.70 build). The 26.52 predictions come from the 26.52
checkout given by --legacy-src (main), through predict_dump.py in a subprocess.

Seeds are SHA-256 labels 'bedrock-26.70-verification-<i>' (never used before), plus
stronghold-change seeds found by the 20k-seed regression scan. A world is spent on a
seed only where the 26.52 and 26.70 predictors disagree, so each world answers which
one the real 26.70 game follows, plus agreeing controls:

  locates  from each exact predicted site; the game answers that site only if it exists
  points   biome reads where the 26.70 table predicts Ice Caves (and next to them), and
           where the two tables disagree on a non-Ice biome (rare tree-boundary flips)

  make_verification.py --legacy-src <main>/src --work <scratch dir> [--worlds 6]
"""
import argparse
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
OUT = ROOT / 'fixtures/bedrock-26.70/verification/cases.json'
LOCATE = {'village': 'village', 'mansion': 'mansion', 'monument': 'monument', 'stronghold': 'stronghold',
          'desert_pyramid': 'temple', 'jungle_temple': 'temple', 'ancient_city': 'ancient_city',
          'trial_chamber': 'trial_chambers', 'ruined_portal': 'ruined_portal', 'shipwreck': 'shipwreck',
          'mineshaft': 'mineshaft', 'outpost': 'pillager_outpost', 'buried_treasure': 'buried_treasure',
          'fortress': 'fortress', 'bastion': 'bastion_remnant'}
NETHER = {'fortress', 'bastion'}
# Largest locate-answer distance (blocks, from the exact site) that still means "this site".
# Chosen from each type's minimum spacing and the offsets seen in the 26.52 audits, frozen here.
MATCH_DISTANCE = {'monument': 4, 'shipwreck': 4, 'buried_treasure': 12, 'mineshaft': 12, 'trial_chamber': 64,
                  'village': 48, 'outpost': 48, 'ruined_portal': 48, 'ancient_city': 48, 'desert_pyramid': 32,
                  'jungle_temple': 32, 'mansion': 64, 'stronghold': 48, 'fortress': 48, 'bastion': 48}
# Agreeing controls per seed: (viable by both, non-viable raw by both).
CONTROLS = {'trial_chamber': (4, 3), 'village': (3, 3), 'monument': (2, 2), 'shipwreck': (3, 3),
            'ancient_city': (6, 4), 'desert_pyramid': (2, 2), 'jungle_temple': (1, 1), 'mansion': (3, 1),
            'outpost': (2, 2), 'ruined_portal': (2, 0), 'mineshaft': (2, 0), 'buried_treasure': (3, 2),
            'stronghold': (8, 0), 'fortress': (2, 0), 'bastion': (2, 1)}
STRONGHOLD_SEEDS = ['-228790968121598875', '1457507799045005445', '-4864903055423391166', '1187237917949860680']
MAX_LOCATES, MAX_POINTS = 200, 64


def label_seed(i):
    return str(int.from_bytes(hashlib.sha256(f'bedrock-26.70-verification-{i}'.encode()).digest()[:8], 'big', signed=True))


def dump(src, mode, inp, out, *extra):
    env = dict(os.environ, PYTHONPATH=str(src))
    subprocess.run([sys.executable, str(HERE / 'predict_dump.py'), mode, str(inp), str(out), *map(str, extra)],
                   env=env, check=True, capture_output=True, text=True)


def cached(work, name, src, mode, inp, *extra):
    out = work / name
    if not out.exists():
        dump(src, mode, inp, out, *extra)
    return out


def sites(row, name):
    raw = {tuple(p) for p in row[name]['raw']}
    return raw, {tuple(p) for p in row[name]['viable']}


def spread(points, k, seed, salt):
    """Deterministic, position-spread choice of k items."""
    ranked = sorted(points, key=lambda p: hashlib.sha256(f'{seed}:{salt}:{p}'.encode()).digest())
    return sorted(ranked[:k])


def disagreements(a, b):
    out = {}
    for name in LOCATE:
        raw_a, via_a = sites(a, name)
        raw_b, via_b = sites(b, name)
        lost, gained = sorted(via_a - via_b), sorted(via_b - via_a)
        if name == 'stronghold':
            lost, gained = sorted(raw_a - raw_b), sorted(raw_b - raw_a)
        if lost or gained:
            out[name] = dict(lost=lost, gained=gained)
    return out


# Round-1 coverage targets (disagreement sites per category) and their weights.
TARGETS = {'trial_chamber': (24, 1.0), 'monument': (10, 2.0), 'shipwreck': (24, 1.0), 'village': (8, 3.0),
           'buried_treasure': (8, 2.0), 'outpost': (2, 3.0), 'stronghold': (2, 3.0)}


def choose_seeds(s52, s70, worlds):
    """Greedy coverage of every disagreement category, then the most monument/shipwreck sites."""
    rows = {seed: disagreements(s52[seed], s70[seed]) for seed in s70}
    def n(seed, name):
        v = rows[seed].get(name)
        return len(v['lost']) + len(v['gained']) if v else 0
    left = {k: t for k, (t, _) in TARGETS.items()}
    chosen, why = [], {}
    while len(chosen) < worlds:
        def gain(seed):
            return sum(min(left[k], n(seed, k)) * w for k, (_, w) in TARGETS.items())
        best = max((s for s in rows if s not in chosen), key=lambda s: (gain(s), s))
        if gain(best) <= 0:
            break
        covered = {k: n(best, k) for k in TARGETS if n(best, k)}
        for k in left:
            left[k] = max(0, left[k] - n(best, k))
        chosen.append(best)
        why[best] = 'disagreements: ' + ', '.join(f'{k} {v}' for k, v in covered.items())
    return chosen, why, rows


# Kept (26.70-viable) sites with Ice Caves close by: the cases where a too-narrow rule
# would predict a structure the game does not generate. (radius, lowest Ice top Y, cap)
NEAR_ICE = {'monument': (44, -16, 4), 'shipwreck': (24, -8, 6), 'trial_chamber': (32, -64, 4),
            'village': (32, 40, 3), 'buried_treasure': (16, 40, 2), 'outpost': (32, 40, 2)}


def near_ice(seed, b):
    from seed_search.backend import Backend
    from seed_search._native import lib
    out = []
    with Backend(seed) as be:
        for name, (radius, low, cap) in NEAR_ICE.items():
            hits = [p for p in sorted(sites(b, name)[1])
                    if lib.ss_ice_caves_top(be._handle(), p[0], p[1], radius, low, 120) > -(1 << 30)]
            out += [(name, p) for p in spread(hits, cap, seed, name + ':ice')]
    return out


def locates_for(seed, why, a, b):
    out = []
    def add(name, pos, role):
        dim = 'nether' if name in NETHER else 'overworld'
        p52 = 'viable' if pos in sites(a, name)[1] else 'raw' if pos in sites(a, name)[0] else 'absent'
        p70 = 'viable' if pos in sites(b, name)[1] else 'raw' if pos in sites(b, name)[0] else 'absent'
        if name == 'stronghold':  # Stronghold lists are starts; there is no separate viability.
            p52 = 'viable' if pos in sites(a, name)[0] else 'absent'
            p70 = 'viable' if pos in sites(b, name)[0] else 'absent'
        out.append(dict(dimension=dim, structure=LOCATE[name], origin=list(pos), type=name, role=role,
                        predicted_2652=p52, predicted_2670=p70))
    d = disagreements(a, b)
    for name, v in d.items():
        for pos in v['lost'] + v['gained']:
            add(name, pos, 'disagreement')
    for name, (nv, nr) in CONTROLS.items():
        raw_a, via_a = sites(a, name)
        raw_b, via_b = sites(b, name)
        agree_viable = (raw_a & raw_b) if name == 'stronghold' else (via_a & via_b)
        agree_raw = (raw_a & raw_b) - via_a - via_b
        for pos in spread(agree_viable, nv, seed, name + ':v'):
            add(name, pos, 'control: both viable')
        if name != 'stronghold':
            for pos in spread(agree_raw, nr, seed, name + ':r'):
                add(name, pos, 'control: both non-viable')
    for name, pos in near_ice(seed, b):
        add(name, pos, 'control: 26.70 viable with Ice Caves nearby')
    seen, unique = set(), []
    for q in out:
        key = (q['type'], tuple(q['origin']))
        if key not in seen:
            seen.add(key)
            unique.append(q)
    disagree = [q for q in unique if q['role'] == 'disagreement']
    return (disagree + [q for q in unique if q['role'] != 'disagreement'])[:MAX_LOCATES]


def point_candidates(seed, xs, g52, g70, names, rng_salt):
    """Ice Caves columns, Ice Caves edges and non-Ice table flips, one chunk each."""
    ice = names.index('ice_caves') if 'ice_caves' in names else -1
    planes = [63, 0, -48, 160]
    picks = []
    def key(*p):
        return hashlib.sha256(f'{seed}:{rng_salt}:{p}'.encode()).digest()
    # Non-Ice flips on any plane.
    flips = [(planes[k], i, j) for k, i, j in zip(*np.nonzero(g52 != g70)) if g70[k, i, j] != ice and g52[k, i, j] != ice]
    for y, i, j in sorted(flips, key=lambda t: key('f', *t))[:6]:
        picks.append(('flip', int(xs[i]), y, int(xs[j])))
    # Ice Caves at the cave planes; read the whole column below the surface plane.
    for k in (1, 2):
        cells = list(zip(*np.nonzero(g70[k] == ice)))
        for i, j in sorted(cells, key=lambda t: key('i', k, *t))[:2]:
            picks.append(('ice', int(xs[i]), None, int(xs[j])))
    # Edges: not Ice Caves on the 26.70 plane but Ice Caves 16 blocks away.
    for k in (1, 2):
        plane = g70[k] == ice
        edge = np.zeros_like(plane)
        edge[1:, :] |= plane[:-1, :]; edge[:-1, :] |= plane[1:, :]; edge[:, 1:] |= plane[:, :-1]; edge[:, :-1] |= plane[:, 1:]
        cells = list(zip(*np.nonzero(edge & ~plane)))
        for i, j in sorted(cells, key=lambda t: key('e', k, *t))[:1]:
            picks.append(('edge', int(xs[i]), planes[k], int(xs[j])))
    # Ice Caves reaching the Y=63 plane (mountain interiors), the only surface case.
    cells = list(zip(*np.nonzero(g70[0] == ice)))
    for i, j in sorted(cells, key=lambda t: key('s', *t))[:1]:
        picks.append(('ice63', int(xs[i]), 63, int(xs[j])))
    points = []
    for kind, x, y, z in picks:
        ys = [0, -16, -32, -48] if kind == 'ice' else [y]
        for yy in ys:
            points.append(dict(kind=kind, point=['overworld', x, yy, z]))
    return points[:MAX_POINTS]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--legacy-src', type=Path, required=True)
    ap.add_argument('--work', type=Path, required=True)
    ap.add_argument('--worlds', type=int, default=8)
    ap.add_argument('--labels', type=int, default=400)
    args = ap.parse_args()
    here_src = ROOT / 'src'
    work = args.work.resolve()
    work.mkdir(parents=True, exist_ok=True)
    seeds = [label_seed(i) for i in range(args.labels)] + STRONGHOLD_SEEDS
    seeds_file = work / 'seeds.json'
    if not seeds_file.exists():
        seeds_file.write_text(json.dumps(seeds))
    if json.loads(seeds_file.read_text()) != seeds:
        sys.exit('work dir holds a different seed list')
    f52 = cached(work, 'struct_2652.json', args.legacy_src, 'structures', seeds_file)
    f70 = cached(work, 'struct_2670.json', here_src, 'structures', seeds_file)
    d52, d70 = json.loads(f52.read_text()), json.loads(f70.read_text())
    if (d52['provenance']['profile'], d70['provenance']['profile']) != ('bedrock-26.52', 'bedrock-26.70'):
        sys.exit('dumps are not 26.52 then 26.70')
    chosen, why, rows = choose_seeds(d52['seeds'], d70['seeds'], args.worlds)
    chosen_file = work / 'chosen.json'
    chosen_file.write_text(json.dumps(chosen))
    g52 = np.load(cached(work, 'grid_2652.npz', args.legacy_src, 'biomes', chosen_file, 16))
    g70 = np.load(cached(work, 'grid_2670.npz', here_src, 'biomes', chosen_file, 16))
    if list(g52['seeds']) != chosen or list(g70['seeds']) != chosen:
        sys.exit('cached grids are for a different seed choice; clear the work dir')
    from seed_search.backend import biome_name
    names = [biome_name(i) for i in range(256)]
    cases, point_rows = [], []
    for n, seed in enumerate(chosen):
        locs = locates_for(seed, why, d52['seeds'][seed], d70['seeds'][seed])
        pts = point_candidates(seed, g70['xs'], g52['grids'][n], g70['grids'][n], names, 'v1')
        cases.append(dict(seed=seed, role=why[seed], label=next((f'bedrock-26.70-verification-{i}' for i in range(args.labels)
                                                                  if label_seed(i) == seed), 'stronghold-change seed, 20k regression scan'),
                          locates=locs, point_kinds=[p['kind'] for p in pts], points=[p['point'] for p in pts]))
        point_rows += [[seed, *p['point']] for p in pts]
    pts_file = work / 'points.json'
    pts_file.write_text(json.dumps(point_rows))
    p52 = json.loads(cached(work, 'points_2652.json', args.legacy_src, 'points', pts_file).read_text())['names']
    p70 = json.loads(cached(work, 'points_2670.json', here_src, 'points', pts_file).read_text())['names']
    k = 0
    for c in cases:
        c['points_predicted_2652'] = p52[k:k + len(c['points'])]
        c['points_predicted_2670'] = p70[k:k + len(c['points'])]
        k += len(c['points'])
    inputs = {name: hashlib.sha256((work / name).read_bytes()).hexdigest()
              for name in ('struct_2652.json', 'struct_2670.json', 'grid_2652.npz', 'grid_2670.npz',
                           'points_2652.json', 'points_2670.json')}
    data = json.dumps(dict(
        purpose='Held-out check of the Bedrock 26.70 predictor against BDS 1.26.70.3 worlds',
        world_settings=dict(level_type='DEFAULT', experiments='none'),
        predictors=dict(legacy=d52['provenance'], current=d70['provenance']),
        method=dict(locate='from each exact predicted site; an answer within match_distance of the site means it exists',
                    match_distance=MATCH_DISTANCE, points='Script API Dimension.getBiome at the block'),
        disagreement_totals={name: sum(len(rows[s].get(name, {}).get('lost', [])) + len(rows[s].get(name, {}).get('gained', []))
                                       for s in rows) for name in LOCATE},
        seeds_scanned=len(rows), inputs=inputs, seeds=cases), indent=1) + '\n'
    OUT.parent.mkdir(parents=True, exist_ok=True)
    if OUT.exists() and OUT.read_text() != data:
        sys.exit('verification cases already frozen with different content')
    OUT.write_text(data)
    for c in cases:
        roles = {}
        for q in c['locates']:
            roles[(q['type'], q['role'])] = roles.get((q['type'], q['role']), 0) + 1
        print(c['seed'], c['role'], len(c['locates']), 'locates', len(c['points']), 'points')
        print('   ', {f'{t}/{r}': v for (t, r), v in sorted(roles.items())})
    print('sha256', hashlib.sha256(data.encode()).hexdigest())


if __name__ == '__main__':
    main()
