#!/usr/bin/env python3
"""C1: Lush vs. Dripstone gate (read-only analysis of saved worlds; no world runs).

Mojang's 26.60 notes say very humid caves now favour Lush over Dripstone or Sulfur. The
dynamic2048 search requires both a Lush and a Dripstone witness, so this checks the saved
game data and models the search impact. Rules were declared in PLAN-CLAUDE.md (C1) before
any outcome was read; they are repeated in RULES below and in the result file.

Sources:
  * every observed world in the seed-check budget ledger (1.26.52.3 and 1.26.70.3); the
    LevelDB write-ahead log of each saved world (read_saved_world.py's reader), Overworld
    Data3D records only;
  * the Script API points of each report, used to map the game's numeric biome IDs to names
    and to check negative sections and axis order.

Each saved block in Y -64..0 is attributed to the 8-block lattice cell that Bedrock's block
selector picks for it (a Python port of vendor getBedrockBiomeQuart, checked here against the
C lookups: every block of one cell must get the same C prediction). The cell's humidity,
continentalness and depth come from the C climate sampler at that cell (only depth depends
on Y: depth = depth(Y=0) - cell_y/16). Predictions use both biome tables: MC_26_50 from a
26.52 build, MC_26_60 from a 26.70 build, each in its own process.

  cave_gate.py run --old-checkout DIR --new-checkout DIR [--windows FILE] [--sample N] [--out DIR]
  cave_gate.py predict REQUEST RESPONSE      (internal: run with one checkout's PYTHONPATH)
"""
import argparse
import ast
import hashlib
import json
import os
import struct
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
LEDGER = Path(os.environ.get('SEEDCHECK_RUNTIME', Path.home() / 'Downloads/minecraft-bedrock-26.70-seedcheck')) / 'budget-ledger.json'
OUT = ROOT / 'fixtures/bedrock-26.70/cave-gate'
DATA3D = 43
CAVE_Y = (-64, 0)

RULES = {
    'declared_in': 'reviews/bedrock-26.70-upgrade-2026-12-10/PLAN-CLAUDE.md, C1 (before outcomes were read)',
    'humidity_units': 'C climate sampler, x10000 (np[1])',
    'bands': {'very_humid': '>= 3000', 'control': '< 1000', 'sensitivity': ['>= 2000', '>= 5000']},
    'competing_cell': ('a very humid cell where any of old game, new game, MC_26_50 or MC_26_60 gives '
                       'dripstone_caves or sulfur_caves (the biomes the change says lose to Lush)'),
    'pass': ['paired very humid competing cells on at least 3 distinct seeds',
             'no unexplained game/prediction error that would change whether a seed qualifies',
             'no systematic Dripstone->Lush disagreement (predicted dripstone or sulfur, game lush) '
             'in 1.26.70.3 worlds: 3 or more cells, or cells on 2 or more seeds'],
    'otherwise': 'inconclusive or failed: the user decides; nothing else waits on this gate',
}
FAMILY = {'lush_caves': 'lush', 'dripstone_caves': 'dripstone', 'sulfur_caves': 'sulfur',
          'deep_dark': 'deep_dark', 'ice_caves': 'ice_caves'}


# ---------------------------------------------------------------------------------- reading

def _reader():
    sys.path.insert(0, str(HERE))
    from read_saved_world import batch_entries, log_records
    return log_records, batch_entries


def wal_store(db):
    if list(db.glob('*.ldb')) or list(db.glob('*.sst')):
        raise SystemExit(f'{db} has table files; only write-ahead logs are read')
    log_records, batch_entries = _reader()
    store = {}
    for path in sorted(db.glob('*.log')):
        for record in log_records(path.read_bytes()):
            for key, value in batch_entries(record):
                store[key] = value
    return store


def aliases():
    tree = ast.parse((ROOT / 'src/seed_search/realm/biomes.py').read_text())
    for node in tree.body:
        if isinstance(node, ast.Assign) and getattr(node.targets[0], 'id', None) == 'ALIASES':
            return ast.literal_eval(node.value)
    raise SystemExit('ALIASES not found')


def worlds():
    """Observed worlds with a saved database, keyed by (version, seed, token)."""
    out = []
    for attempt in json.loads(LEDGER.read_text())['attempts']:
        if attempt['status'] != 'observed':
            continue
        report = Path(attempt['report'])
        db = report.parent / 'worlds/check/db'
        out.append(dict(version=attempt['version'], seed=int(attempt['seed']), token=attempt['token'],
                        report=report, db=db if db.is_dir() else None))
    return out


def decode_world(world):
    sys.path.insert(0, str(ROOT / 'src'))
    from seed_search.realm.bedrock_biome_storage import decode_data3d
    chunks, skipped = {}, []
    if world['db'] is None:
        return chunks, ['no database']
    for key, value in wal_store(world['db']).items():
        if value is None or len(key) != 9 or key[8] != DATA3D:
            continue  # Overworld Data3D keys are x, z, tag (9 bytes); other dimensions add an int
        x, z = struct.unpack_from('<ii', key)
        try:
            chunks[(x, z)] = decode_data3d(value)
        except ValueError as exc:
            skipped.append(f'chunk {x},{z}: {exc}')
    return chunks, skipped


# ----------------------------------------------------------------------- block selector port

def selected_cells(seed, xyz):
    """Port of vendor getBedrockBiomeQuart: the 8-block lattice cell (cx, cy, cz) each block uses.

    Integer hashing wraps exactly as in C; the distance test uses float32 with the C operation
    order (no contraction), and ties keep the first corner in dx, dz, dy order (strict <).
    """
    import numpy as np
    f = np.float32
    xyz = np.asarray(xyz, dtype=np.int64)
    base = xyz // 8
    t = (xyz & 7).astype(f) * f(0.125)
    best = np.full(len(xyz), np.inf, dtype=f)
    out = np.zeros_like(base)
    low = np.uint64(seed & 0xffffffff) ^ np.uint64(0x5deece66d)
    with np.errstate(over='ignore'):
        for dx in (0, 1):
            for dz in (0, 1):
                for dy in (0, 1):
                    c = base + np.array([dx, dy, dz])
                    a = ((c[:, 0].astype(np.uint64) * np.uint64(3129871)) & np.uint64(0xffffffff)) ^ \
                        (c[:, 1].astype(np.uint64) & np.uint64(0xffffffff))
                    sx = np.where(a & np.uint64(0x80000000), a.astype(np.int64) - (1 << 32), a.astype(np.int64))
                    n = sx.astype(np.uint64) ^ (c[:, 2].astype(np.int64).astype(np.uint64) * np.uint64(116129781))
                    n = n * (n * np.uint64(42317861) + np.uint64(11))
                    state = (n >> np.uint64(16)) ^ low
                    jitter = []
                    for _ in range(3):
                        state = state * np.uint64(0x5deece66d) + np.uint64(11)
                        unit = ((state >> np.uint64(24)) & np.uint64(0xffffff)).astype(f) * f(2.0 ** -24)
                        jitter.append((unit - f(0.5)) * f(0.9))
                    vx = (t[:, 0] - f(dx)) + jitter[0]
                    vy = (t[:, 1] - f(dy)) + jitter[1]
                    vz = (t[:, 2] - f(dz)) + jitter[2]
                    distance = (vx * vx + vy * vy) + vz * vz
                    better = distance < best
                    best = np.where(better, distance, best)
                    out[better] = c[better]
    return out


# ------------------------------------------------------------------------- prediction child

def predict(request_path, response_path):
    """Run inside one checkout: biome names per block and climate per cell column."""
    import numpy as np
    from seed_search.backend import Backend, biome_name
    from seed_search.profile import loaded_profile
    from seed_search.realm.biomes import canonical
    request = json.loads(Path(request_path).read_text())
    response = {'profile': loaded_profile(), 'seeds': {}}
    for seed, job in request['seeds'].items():
        with Backend(int(seed)) as backend:
            names = []
            points = np.asarray(job['blocks'], dtype=np.int64).reshape(-1, 3)
            for i in range(0, len(points), 100000):
                names += [canonical(biome_name(int(v))) for v in backend.biome_points(points[i:i + 100000])]
            columns = {}
            for cx, cz in job.get('columns', []):
                grid = backend.grid(8 * cx, 8 * cz, 1, 1, step=8, y=0)
                climate = [int(round(v * 10000)) for v in grid['climate'][0, 0]]
                columns[f'{cx},{cz}'] = climate  # temperature, humidity, continentalness, erosion, depth(Y=0), weirdness
            lattices = {}
            for key, pts in job.get('lattices', {}).items():
                arr = np.asarray(pts, dtype=np.int64).reshape(-1, 3)
                lattices[key] = [canonical(biome_name(int(v))) for v in backend.biome_points(arr)]
        response['seeds'][seed] = {'names': names, 'columns': columns, 'lattices': lattices}
    Path(response_path).write_text(json.dumps(response))


def run_child(checkout, request, tag, scratch):
    req = scratch / f'request-{tag}.json'
    res = scratch / f'response-{tag}.json'
    req.write_text(json.dumps(request))
    env = dict(os.environ, PYTHONPATH=str(Path(checkout) / 'src'), PYTHONDONTWRITEBYTECODE='1')
    env.pop('SEED_SEARCH_BEDROCK_PROFILE', None)
    subprocess.run([sys.executable, str(Path(__file__).resolve()), 'predict', str(req), str(res)],
                   cwd=checkout, env=env, check=True)
    return json.loads(res.read_text())


# ------------------------------------------------------------------------------- analysis

def band(h):
    return 'very_humid' if h >= 3000 else 'control' if h < 1000 else 'middle'


def family(name):
    return FAMILY.get(name, 'other') if name else 'unknown'


def run(args):
    import numpy as np
    alias = aliases()
    scratch = Path(args.scratch)
    scratch.mkdir(parents=True, exist_ok=True)
    listed = worlds()
    decoded = {}
    inventory = []
    idmap = defaultdict(Counter)
    point_checks = Counter()
    for w in listed:
        chunks, skipped = decode_world(w)
        decoded[(w['version'], w['seed'], w['token'])] = chunks
        report = json.loads(w['report'].read_text())
        cave_sections = sum(1 for c in chunks.values() for s in c.sections if s.section_y < 1)
        unknown_cave = sum(1 for c in chunks.values() for s in c.sections if s.section_y < 1 and s.kind == 'unknown')
        inventory.append(dict(version=w['version'], seed=str(w['seed']), token=w['token'],
                              overworld_data3d_chunks=sorted(chunks), cave_sections=cave_sections,
                              unknown_cave_sections=unknown_cave, skipped=skipped,
                              points=len(report.get('points') or [])))
        for p in report.get('points') or []:
            if p['dimension'] != 'overworld':
                continue
            chunk = chunks.get((p['x'] // 16, p['z'] // 16))
            if chunk is None:
                continue
            game = p['biome'].removeprefix('minecraft:')
            stored = chunk.sample(p['x'] % 16, p['y'], p['z'] % 16)
            swapped = chunk.sample(p['z'] % 16, p['y'], p['x'] % 16)
            idmap[stored][game] += 1
            point_checks[('negative' if p['y'] < 0 else 'non-negative', 'stored')] += 1
            point_checks[('transposed axes would give', 'same id' if swapped == stored else 'other id')] += 1
    ids = {}
    for value, names in idmap.items():
        if value is None:
            continue
        if len(names) != 1:
            raise SystemExit(f'biome id {value} maps to several names: {dict(names)}')
        game = next(iter(names))
        ids[value] = alias.get(game, game)
    if len(set(ids.values())) != len(ids):
        raise SystemExit('two biome ids share a name')
    unmapped_points = sum(idmap[None].values()) if None in idmap else 0
    # Point consistency with the mapping, after it is fixed.
    point_agreement = Counter()
    for w in listed:
        chunks = decoded[(w['version'], w['seed'], w['token'])]
        for p in json.loads(w['report'].read_text()).get('points') or []:
            chunk = chunks.get((p['x'] // 16, p['z'] // 16)) if p['dimension'] == 'overworld' else None
            if chunk is None:
                continue
            stored = chunk.sample(p['x'] % 16, p['y'], p['z'] % 16)
            game = p['biome'].removeprefix('minecraft:')
            point_agreement['agree' if stored is not None and ids.get(stored) == alias.get(game, game)
                            else 'no stored value' if stored is None else 'disagree'] += 1

    # Cave blocks of every saved chunk; one world per (version, seed, chunk).
    blocks = defaultdict(dict)   # (version, seed) -> {(x,y,z): game name}
    transposed = defaultdict(dict)  # the same blocks read with X and Z swapped (axis-order control)
    unknown_blocks = Counter()
    for (version, seed, token), chunks in sorted(decoded.items()):
        for (cx, cz), chunk in chunks.items():
            for y in range(CAVE_Y[0], CAVE_Y[1] + 1):
                for lx in range(16):
                    for lz in range(16):
                        value = chunk.sample(lx, y, lz)
                        key = (cx * 16 + lx, y, cz * 16 + lz)
                        if value is None:
                            unknown_blocks[version] += 1
                            continue
                        name = ids.get(value, f'unmapped:{value}')
                        swapped = chunk.sample(lz, y, lx)
                        transposed[(version, seed)][key] = ids.get(swapped, f'unmapped:{swapped}')
                        previous = blocks[(version, seed)].get(key)
                        if previous is not None and previous != name:
                            raise SystemExit(f'two {version} worlds of seed {seed} disagree at {key}')
                        blocks[(version, seed)][key] = name
    seeds = sorted({s for _, s in blocks})
    request = {'seeds': {}}
    cells_of = {}
    for seed in seeds:
        keys = sorted(set(blocks.get(('1.26.52.3', seed), {})) | set(blocks.get(('1.26.70.3', seed), {})))
        cells = selected_cells(seed, keys)
        cells_of[seed] = (keys, cells)
        columns = sorted({(int(c[0]), int(c[2])) for c in cells})
        request['seeds'][str(seed)] = {'blocks': [list(k) for k in keys], 'columns': [list(c) for c in columns]}

    windows = json.loads(Path(args.windows).read_text()) if args.windows else []
    sample = natural_windows(args.sample)
    lattice_jobs = defaultdict(dict)
    lattice_cells = {}
    for i, w in enumerate(windows + sample):
        points = window_lattice(w['center'])
        lattice_jobs[str(w['seed'])][str(i)] = points
        lattice_cells[i] = [(int(c[0]), int(c[2])) for c in selected_cells(int(w['seed']), points)]
    for i, w in enumerate(windows + sample):
        job = request['seeds'].setdefault(str(w['seed']), {'blocks': [], 'columns': []})
        job['lattices'] = lattice_jobs[str(w['seed'])]
        job['columns'] = sorted({tuple(c) for c in job['columns']} | set(lattice_cells[i]))
    old = run_child(args.old_checkout, request, 'old', scratch)
    new = run_child(args.new_checkout, request, 'new', scratch)
    if old['profile'] != 'bedrock-26.52' or new['profile'] != 'bedrock-26.70':
        raise SystemExit(f"checkouts run {old['profile']} and {new['profile']}; need 26.52 then 26.70")

    # Cells.
    cell_rows = []
    selector = Counter()
    for seed in seeds:
        keys, cells = cells_of[seed]
        old_names = old['seeds'][str(seed)]['names']
        new_names = new['seeds'][str(seed)]['names']
        columns = new['seeds'][str(seed)]['columns']
        group = defaultdict(lambda: {'old_pred': Counter(), 'new_pred': Counter(), 'blocks': 0,
                                     '1.26.52.3': Counter(), '1.26.70.3': Counter()})
        for i, key in enumerate(keys):
            cell = tuple(int(v) for v in cells[i])
            g = group[cell]
            g['blocks'] += 1
            g['old_pred'][old_names[i]] += 1
            g['new_pred'][new_names[i]] += 1
            for version in ('1.26.52.3', '1.26.70.3'):
                name = blocks.get((version, seed), {}).get(key)
                if name is not None:
                    g[version][name] += 1
        for cell, g in sorted(group.items()):
            selector['cells'] += 1
            selector['cells with one C prediction per table'] += int(len(g['old_pred']) == 1 and len(g['new_pred']) == 1)
            for version in ('1.26.52.3', '1.26.70.3'):
                if g[version]:
                    selector[f'{version} cells with one game biome'] += int(len(g[version]) == 1)
                    selector[f'{version} cells observed'] += 1
            t, h, c, e, d0, wv = columns[f'{cell[0]},{cell[2]}']
            depth = d0 - round(10000 * cell[1] / 16)
            cell_rows.append(dict(
                seed=str(seed), cell=list(cell), block_origin=[8 * cell[0], 8 * cell[1], 8 * cell[2]], blocks=g['blocks'],
                humidity=h, continentalness=c, erosion=e, temperature=t, weirdness=wv, depth=depth, band=band(h),
                old_pred=g['old_pred'].most_common(1)[0][0], new_pred=g['new_pred'].most_common(1)[0][0],
                old_game=g['1.26.52.3'].most_common(1)[0][0] if g['1.26.52.3'] else None,
                new_game=g['1.26.70.3'].most_common(1)[0][0] if g['1.26.70.3'] else None,
                mixed=[v for v in ('old_pred', 'new_pred', '1.26.52.3', '1.26.70.3') if len(g[v]) > 1]))
    axis = Counter()
    for seed in seeds:
        keys, _ = cells_of[seed]
        for version, names in (('1.26.52.3', old['seeds'][str(seed)]['names']), ('1.26.70.3', new['seeds'][str(seed)]['names'])):
            game, swapped = blocks.get((version, seed), {}), transposed.get((version, seed), {})
            for i, key in enumerate(keys):
                if key in game:
                    axis[f'{version} blocks'] += 1
                    axis[f'{version} stored order agrees with its table'] += int(game[key] == names[i])
                    axis[f'{version} transposed order agrees with its table'] += int(swapped[key] == names[i])
    selector.update(axis)
    analysis = analyse(cell_rows)
    impact = window_impact(windows, sample, old, new, lattice_cells)
    decision = decide(analysis)
    result = dict(
        rules=RULES,
        sources=dict(ledger=str(LEDGER), ledger_sha256=hashlib.sha256(LEDGER.read_bytes()).hexdigest(),
                     old_checkout=str(args.old_checkout), new_checkout=str(args.new_checkout),
                     old_profile=old['profile'], new_profile=new['profile']),
        inventory=dict(worlds=inventory, distinct_seeds_with_cave_data=len(seeds),
                       saved_overworld_chunks={v: sum(len(i['overworld_data3d_chunks']) for i in inventory if i['version'] == v)
                                               for v in ('1.26.52.3', '1.26.70.3')},
                       unknown_cave_blocks=dict(unknown_blocks),
                       note='Several 1.26.70.3 worlds share a seed (the calibration seed was reused); their '
                            'blocks are merged per seed and must agree, so each location counts once.'),
        id_map={str(k): v for k, v in sorted(ids.items())}, unmapped_point_reads=unmapped_points,
        point_checks={' / '.join(k): v for k, v in sorted(point_checks.items())},
        point_agreement=dict(point_agreement), selector_check=dict(selector),
        analysis=analysis, impact=impact, decision=decision)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / 'result.json').write_text(json.dumps(result, indent=1, sort_keys=True) + '\n')
    (out / 'cells.json').write_text(json.dumps(cell_rows, indent=0) + '\n')
    print(json.dumps({'decision': decision, 'selector': dict(selector), 'point_agreement': dict(point_agreement),
                      'paired': analysis['paired_summary'], 'impact': impact.get('summary')}, indent=1))


def analyse(rows):
    out = {}
    for version, label, pred in (('1.26.52.3', 'old_game', 'old_pred'), ('1.26.70.3', 'new_game', 'new_pred')):
        confusion = Counter()
        for r in rows:
            if r[label] is None:
                continue
            for b in ('all', r['band']) + tuple(f'>= {s}' for s in (2000, 5000) if r['humidity'] >= s):
                confusion[(b, family(r[pred]), family(r[label]))] += 1
        out[f'{version} game vs its own table'] = {f'{b}: predicted {p} / game {g}': n for (b, p, g), n in sorted(confusion.items())}
    paired = [r for r in rows if r['old_game'] is not None and r['new_game'] is not None]
    trans = Counter()
    for r in paired:
        trans[(r['band'], family(r['old_game']), family(r['new_game']), family(r['old_pred']), family(r['new_pred']))] += 1
    out['paired transitions (band: old game -> new game | MC_26_50, MC_26_60)'] = {
        f'{b}: {og} -> {ng} | {op}, {np_}': n for (b, og, ng, op, np_), n in sorted(trans.items())}
    competing = [r for r in paired if r['humidity'] >= 3000 and
                 {family(r[k]) for k in ('old_game', 'new_game', 'old_pred', 'new_pred')} & {'dripstone', 'sulfur'}]
    out['competing_paired_cells'] = competing
    new_only = [r for r in rows if r['new_game'] is not None and r['old_game'] is None]
    out['new_game_only_cells'] = {'cells': len(new_only), 'seeds': len({r['seed'] for r in new_only}),
                                  'agree_with_MC_26_60': sum(r['new_game'] == r['new_pred'] for r in new_only)}
    relevant = {'lush', 'dripstone'}
    errors = []
    for r in rows:
        for label, pred, version in (('old_game', 'old_pred', '1.26.52.3'), ('new_game', 'new_pred', '1.26.70.3')):
            if r[label] is None or r[label] == r[pred]:
                continue
            if {family(r[label]), family(r[pred])} & relevant:
                errors.append(dict(version=version, seed=r['seed'], cell=r['cell'], game=r[label], predicted=r[pred],
                                   humidity=r['humidity'], continentalness=r['continentalness'], depth=r['depth'],
                                   mixed=r['mixed']))
    out['lush_or_dripstone_errors'] = errors
    d2l = [e for e in errors if e['version'] == '1.26.70.3' and family(e['predicted']) in ('dripstone', 'sulfur')
           and family(e['game']) == 'lush']
    out['dripstone_to_lush_in_1.26.70.3'] = d2l
    out['paired_summary'] = dict(
        paired_cells=len(paired), paired_seeds=len({r['seed'] for r in paired}),
        paired_very_humid=sum(r['humidity'] >= 3000 for r in paired),
        competing_cells=len(competing), competing_seeds=len({r['seed'] for r in competing}),
        any_game_change=sum(r['old_game'] != r['new_game'] for r in paired),
        game_changes={f'{a} -> {b}': n for (a, b), n in Counter((r['old_game'], r['new_game']) for r in paired
                                                                if r['old_game'] != r['new_game']).items()})
    out['humidity_range_observed'] = [min((r['humidity'] for r in rows), default=None),
                                      max((r['humidity'] for r in rows), default=None)]
    out['cells_by_band'] = dict(Counter(r['band'] for r in rows))
    return out


def decide(analysis):
    s = analysis['paired_summary']
    d2l = analysis['dripstone_to_lush_in_1.26.70.3']
    systematic = len(d2l) >= 3 or len({e['seed'] for e in d2l}) >= 2
    # Only the 26.70 search's own table can change whether a seed qualifies in it: errors of
    # MC_26_50 against 1.26.52.3 are listed for context, not counted.
    errors = [e for e in analysis['lush_or_dripstone_errors'] if e['version'] == '1.26.70.3']
    checks = {'paired competing cells on >= 3 seeds': s['competing_seeds'] >= 3,
              'no lush/dripstone errors of MC_26_60 against 1.26.70.3': not errors,
              'no systematic Dripstone->Lush disagreement': not systematic}
    if all(checks.values()):
        verdict = 'pass'
    elif systematic:
        verdict = 'failed'
    else:
        verdict = 'inconclusive'
    return dict(verdict=verdict, checks=checks, competing_seeds=s['competing_seeds'], errors=len(errors),
                dripstone_to_lush=len(d2l))


# ------------------------------------------------------------------------ modelled impact

def window_lattice(center):
    """The search's world-aligned 64-block lattice inside a 2048 window, at the cave planes."""
    x, z = center
    xs = [v for v in range(-1984, 1985, 64) if x - 1024 <= v < x + 1024]
    zs = [v for v in range(-1984, 1985, 64) if z - 1024 <= v < z + 1024]
    return [[a, y, b] for y in (0, -48) for a in xs for b in zs]


def natural_windows(n):
    """Reproducible windows: n seeds of the permutation sequence (run key 0), centre (0, 0)."""
    if not n:
        return []
    sys.path.insert(0, str(ROOT / 'src'))
    from seed_search.seeds import seed_from_index
    return [dict(seed=int(seed_from_index(i, 0)), center=[0, 0], kind='natural') for i in range(n)]


def window_impact(windows, sample, old, new, lattice_cells):
    """Both witnesses per window under each table, and how humid the Dripstone witnesses are.

    A Dripstone witness in a very humid cell is the one the 26.60 change could turn into Lush;
    a window whose every MC_26_60 Dripstone witness is very humid is exposed to that change.
    """
    rows = []
    for i, w in enumerate(windows + sample):
        o = old['seeds'][str(w['seed'])]['lattices'][str(i)]
        n = new['seeds'][str(w['seed'])]['lattices'][str(i)]
        columns = new['seeds'][str(w['seed'])]['columns']
        humid = [columns[f'{cx},{cz}'][1] for cx, cz in lattice_cells[i]]
        has = lambda names, fam: any(family(v) == fam for v in names)
        both_old = has(o, 'lush') and has(o, 'dripstone')
        both_new = has(n, 'lush') and has(n, 'dripstone')
        drip = sorted(h for v, h in zip(n, humid) if family(v) == 'dripstone')
        changed = Counter((family(a), family(b)) for a, b in zip(o, n) if a != b)
        rows.append(dict(seed=str(w['seed']), center=w['center'], kind=w.get('kind', 'structure-qualified'),
                         both_old=both_old, both_new=both_new, dripstone_witnesses=len(drip),
                         dripstone_humidity_min=drip[0] if drip else None,
                         dripstone_humidity_max=drip[-1] if drip else None,
                         points_changed={f'{a}->{b}': c for (a, b), c in changed.items()}))
    summary = {}
    for kind in sorted({r['kind'] for r in rows}):
        group = [r for r in rows if r['kind'] == kind]
        summary[kind] = dict(windows=len(group),
                             both_witnesses_old=sum(r['both_old'] for r in group),
                             both_witnesses_new=sum(r['both_new'] for r in group),
                             lost_with_new_table=sum(r['both_old'] and not r['both_new'] for r in group),
                             gained_with_new_table=sum(r['both_new'] and not r['both_old'] for r in group),
                             dripstone_witness_humidity_max=max((r['dripstone_humidity_max'] for r in group
                                                                 if r['dripstone_humidity_max'] is not None), default=None),
                             **{f'passing_windows_all_dripstone_witnesses_humidity_{t}': sum(
                                 r['both_new'] and r['dripstone_humidity_min'] >= int(t[3:]) for r in group)
                                for t in ('>= 2000', '>= 3000', '>= 5000')},
                             point_changes=dict(sum((Counter(r['points_changed']) for r in group), Counter())))
    return {'summary': summary, 'windows': [r for r in rows if r['both_old'] != r['both_new']]}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='command', required=True)
    p = sub.add_parser('run')
    p.add_argument('--old-checkout', required=True, help='a checkout whose native modules are built for 26.52')
    p.add_argument('--new-checkout', required=True, help='a checkout whose native modules are built for 26.70')
    p.add_argument('--windows', help='JSON list of {seed, center, kind} structure-qualified windows')
    p.add_argument('--sample', type=int, default=0, help='also model N natural windows')
    p.add_argument('--scratch', required=True)
    p.add_argument('--out', default=str(OUT))
    p = sub.add_parser('predict')
    p.add_argument('request')
    p.add_argument('response')
    args = ap.parse_args()
    if args.command == 'predict':
        predict(args.request, args.response)
    else:
        run(args)


if __name__ == '__main__':
    main()
