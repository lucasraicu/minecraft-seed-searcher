"""Cross-check native ranking on frozen development inputs, without scheduling sweeps."""
import argparse
from concurrent.futures import ProcessPoolExecutor
import json
import multiprocessing
import os
from pathlib import Path
import sys

import numpy as np

from seed_search.clustering import calibrate, guard, native, rank_native as rn, rank_reference as rr, release, runs

sys.path.insert(0, str(runs.ROOT / 'scripts'))
from rank_evidence import capture, fixtures, PARITY

KINDS = ('man', 'out', 'mon', 'vil', 'city', 'bast_raw', 'fort', 'port', 'ship', None, 'pool')


def require(ok, message):
    if not ok:
        raise ValueError(message)


def unpack(raw):
    pts = {k: [tuple(row) for row in a.tolist()] for k, a in raw['positions'].items()}
    return rr.FamilyInputs(low32=raw['low32'], positions=pts,
        slots=[(*p, bool(b)) for p, b in zip(pts['pool'], raw['pool_basement'], strict=True)],
        sh_static=pts['sh_static'], nether_raw_bastions=pts['bast_raw'],
        nether_treasures=pts['bast_treasure'], nether_palette=raw['palette'])


def check_points(raw, points):
    p = raw['positions']
    for kind, name in enumerate(KINDS):
        if name is None:
            continue
        frozen = sorted((x, z, b) for k, x, z, b in points if k == kind)
        basement = raw['pool_basement'] if name == 'pool' else [0] * len(p[name])
        actual = sorted((x, z, int(b)) for (x, z), b in zip(p[name].tolist(), basement, strict=True))
        require(frozen == actual, f'Placement drift {name} at {raw["low32"]}')


def check_family(item):
    index, low = item
    ext = rn.default_extension()
    raw = ext.extract_family(low)
    inputs = unpack(raw)
    if not hasattr(check_family, 'stock'):
        check_family.stock = native.Extension().context('initial', calibrate.dummy_table())
    stock = check_family.stock
    check_points(raw, stock.positions(low, reference=True))
    sims = rr.simulate_village_strongholds(low, inputs.positions['vil'])
    require(sims == [[tuple(p) for p in row.tolist()] for row in raw['simulations']],
            f'Village simulation drift at {index}')
    result = []
    ids = np.array([low], dtype=np.uint32)
    for origin in (-976, -960):
        if origin != -976:
            raw = ext.extract_family(low, origin=origin)
            inputs = unpack(raw)
        for full in (False, True):
            expected, diag = rr.score_family(inputs, detailed=full, origin=origin, diagnostics=True)
            keys, data = ext.score(ids, detailed=full, origin=origin, diagnostics=True)
            require(keys[0] == expected, f'Key drift at {index} {origin} {full}: {keys[0]} vs {expected}')
            for name, ref_name in [('log_scores', 'log_score'), ('feasible_centers', 'feasible_centers'),
                                   ('effective_centers', 'effective_centers')]:
                require(np.isclose(data[name][0], diag[ref_name], rtol=1e-10, atol=1e-10),
                        f'{name} drift at {index} {origin} {full}')
            if diag['feasible_centers']:
                for name, ref_name in [('weighted_counts', 'weighted_mean_counts'),
                                       ('weighted_basement', 'weighted_mean_basement_slots'),
                                       ('weighted_lsh', 'weighted_mean_sh_term')]:
                    require(np.allclose(data[name][0], diag[ref_name], rtol=1e-9, atol=1e-9),
                            f'{name} drift at {index} {origin} {full}')
                if full:
                    require(np.isclose(data['weighted_nether_bonus'][0], diag['weighted_mean_nether_bonus'],
                                       rtol=1e-10, atol=1e-10), f'Nether drift at {index}')
                require(data['best_center'][0] == diag['best_center_index'], f'Center drift at {index}')
            result.append(int(expected))
    return result


def main(root, workers):
    guard.environment()
    guard.require_idle('rank parity')
    release.check_files()
    require(0 < workers <= 48 and os.sched_getaffinity(0) <= set(range(48)), 'Affinity')
    ids, archive, mask, sample = fixtures(root)
    ext = rn.default_extension()
    reference = json.loads((runs.ROOT / 'tests/clustering/phase3_rank_reference.json').read_bytes())
    require(len(reference) == 12, 'Missing placement cases')
    for key, (points, _) in reference.items():
        check_points(ext.extract_family(int(key)), points)
    for variant in ('base', 'A', 'B', 'C'):
        group, slots = ext.tables(variant)
        expected, pool = rr.tables(variant)
        rows = [i for i in range(10) if i != 5]
        np.testing.assert_allclose(group[rows], expected[rows], rtol=1e-11, atol=1e-11)
        np.testing.assert_allclose(slots[np.tril_indices(65)], pool[np.tril_indices(65)],
                                   rtol=1e-11, atol=1e-11)
    print(json.dumps(dict(placements=len(reference), tables=4, archived=capture(archive, mask))), flush=True)
    with ProcessPoolExecutor(max_workers=workers, mp_context=multiprocessing.get_context('spawn')) as pool:
        rows = np.asarray(list(pool.map(check_family, enumerate(sample.tolist()), chunksize=16)), dtype='i4')
    for i, origin in enumerate((-976, -960)):
        for j, full in enumerate((False, True)):
            expected = rows[:, 2*i+j]
            actual = ext.score(sample, detailed=full, origin=origin, threads=workers)
            np.testing.assert_array_equal(actual, expected)
            slow = ext.score(sample, detailed=full, origin=origin, threads=workers, _disable_pruning=True)
            np.testing.assert_array_equal(slow, expected)
    require('RANK_FORCE_SCALAR' not in os.environ, 'Unexpected scalar override')
    os.environ['RANK_FORCE_SCALAR'] = '1'
    try:
        for j, full in enumerate((False, True)):
            scalar = np.concatenate([ext.score(block, detailed=full, threads=workers)
                                     for block in np.array_split(sample, 5)])
            np.testing.assert_array_equal(scalar, rows[:, j])
    finally:
        del os.environ['RANK_FORCE_SCALAR']
    # Historical capture uses all repeated seed rows. Compare grids on unique families.
    positives = len(set(ids[100000:][mask]))
    captures = []
    for column in (1, 3):
        cutoff = np.quantile(rows[positives:, column], .9)
        captures.append(rows[:positives, column] >= cutoff)
    delta = captures[1].astype(int) - captures[0]
    import random
    rng = random.Random(267003)
    differences = sorted(sum(rng.choices(delta.tolist(), k=positives)) for _ in range(100000))
    print(json.dumps(dict(parity=PARITY, families=len(rows), positive_families=positives,
                          original=int(captures[0].sum()), shifted=int(captures[1].sum()),
                          capture_lower=differences[2499], avx2=bool(ext.avx2_usable))), flush=True)
    _, diag = ext.score(ids, detailed=True, threads=workers, diagnostics=True, variant='prototype')
    observed = np.where(np.isfinite(diag['log_scores']), diag['log_scores'], -999.).astype('f4')
    different = np.flatnonzero(observed != archive[:, 0])
    print(json.dumps(dict(prototype_rows=len(ids), differences=len(different),
                          first_indices=different[:10].tolist())), flush=True)
    require(len(different) == 0, 'Prototype output drift')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('fixtures', type=Path)
    parser.add_argument('--workers', type=int, default=48)
    args = parser.parse_args()
    main(args.fixtures, args.workers)
