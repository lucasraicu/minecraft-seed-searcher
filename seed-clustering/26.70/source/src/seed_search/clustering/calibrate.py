"""Reference tables: one keyed random grid center per layout (default) or each category's best key
over the whole grid. Every input contributes, including failures. Tables are frozen by digest."""
import json
from pathlib import Path

import numpy as np

from . import policy as P, runs, sampling as S

METHODS = {'random-window': 'calibrate', 'best-grid': 'best_grid'}
TABLE_VERSION = 'clustering-table-v1'


def dummy_table():
    return P.ReferenceTable({c: [0] for c in P.CATEGORY_NAMES}, {'dummy': True})


def build(ext, profile, *, method, order, sample_key, center_key, start, count, threads=1, batch=8192,
          test_only=False, progress=None):
    if method not in METHODS:
        raise ValueError(f'Unknown reference method {method!r}')
    if count < 1:
        raise ValueError('Calibration needs at least one layout')
    ctx = ext.context(profile, dummy_table())
    parts = {c: [] for c in P.CATEGORY_NAMES}
    for a in range(start, start + count, batch):
        b = min(a + batch, start + count)
        low = S.low32_range(order, a, b, sample_key)
        grid = [S.center_draw(center_key, i) for i in range(a, b)] if method == 'random-window' else None
        rows, _ = ctx.batch(low, np.arange(a, b, dtype=np.uint64), mode=METHODS[method], grid=grid, threads=threads)
        if len(rows) != b - a:
            raise RuntimeError('Calibration batch returned a different number of rows')
        for q, c in enumerate(P.CATEGORY_NAMES):
            parts[c].append(rows['keys'][:, q].copy())
        if progress:
            progress(b - start, count)
    keys = {c: np.sort(np.concatenate(v)) for c, v in parts.items()}
    identity = {'version': TABLE_VERSION, 'method': method, 'profile': profile, 'targets': P.targets(profile),
                'sample': {'order': order, 'permutation': S.PERMUTATION if order == 'permutation' else None,
                           'key': str(sample_key) if order == 'permutation' else None, 'start': start, 'count': count},
                'center_draw': {'algorithm': S.CENTER_DRAW, 'key': str(center_key)} if method == 'random-window' else None,
                'native': ext.identity['source_digest'], 'test_only': bool(test_only),
                'production_eligible': not test_only}
    table = P.ReferenceTable(keys, identity)
    table.identity['digest'] = table.digest
    return table


def report(table):
    """Equal-key frequency, saturation and spread per category."""
    out = {}
    for c in P.CATEGORY_NAMES:
        a = table.keys[c]
        top = int(np.sum(a == a[-1]))
        distinct = int(len(np.unique(a)))
        out[c] = {'distinct': distinct, 'top_key': P.decode(c, int(a[-1])), 'top_share': top / len(a),
                  'pass_share': float(np.mean((a >> np.uint64(P.VOTE_SHIFT)) >= P.MAJORITY[c])),
                  'largest_plateau_share': float(np.max(np.unique(a, return_counts=True)[1]) / len(a))}
    return out


def save(table, directory):
    directory = Path(directory)
    tmp = directory / '.table.tmp.npz'
    np.savez(tmp, **{c: table.keys[c] for c in P.CATEGORY_NAMES})
    tmp.replace(directory / 'table.npz')
    runs.atomic_write(directory / 'table.json', json.dumps(table.identity, indent=2, sort_keys=True) + '\n')


def create_run(run_id, ext, profile, *, root=runs.RUNS_ROOT, **settings):
    """Build first, then publish the table in a fresh calibration run directory."""
    runs.run_path(run_id, root)
    table = build(ext, profile, **settings)
    path = runs.create(run_id, 'calibration', fixture=bool(settings.get('test_only')), root=root,
                       extra={'profile': profile, 'table_digest': table.digest,
                              'table_identity_digest': P.digest(table.identity), 'report': report(table)})
    save(table, path)
    return path, table


def load(directory, *, expect_digest=None):
    directory = Path(directory)
    identity = json.loads((directory / 'table.json').read_text())
    with np.load(directory / 'table.npz') as data:
        keys = {c: data[c] for c in P.CATEGORY_NAMES}
    table = P.ReferenceTable(keys, identity)
    if table.digest != identity.get('digest') or (expect_digest and table.digest != expect_digest):
        raise ValueError(f'Reference table digest mismatch in {directory}')
    return table


def check_provenance(table, info):
    """The calibration run's manifest must agree with its table: digest, fixture class and (for
    runs that recorded it) the whole table identity. Consistent forgery of both is not detectable."""
    test_only = table.identity.get('test_only')
    if info.get('table_digest') != table.digest or info.get('fixture') is not bool(test_only) \
            or info.get('production_eligible') is not (not test_only) or type(test_only) is not bool \
            or table.identity.get('production_eligible') is not (not test_only):
        raise ValueError('calibration run.json disagrees with its table (digest or fixture class)')
    if 'table_identity_digest' in info and info['table_identity_digest'] != P.digest(table.identity):
        raise ValueError('calibration table identity differs from the one recorded at creation')
