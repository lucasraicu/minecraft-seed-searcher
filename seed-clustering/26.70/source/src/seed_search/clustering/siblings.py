"""Explicit historical parents. Each campaign has one fixed-exposure round."""
from collections import Counter
import json
from pathlib import Path

import numpy as np

from . import policy as P, sampling as S

PERIOD = 1 << 16
TRACE_NAMES = ('skipped', 'raw_only', 'raw_failed', 'macro_failed', 'macro_only',
               'all_reached_cells_failed', 'some_cell_passed')


def parents_from_file(path):
    rows = json.loads(Path(path).read_text())
    if not isinstance(rows, list) or not rows:
        raise ValueError('Expected a nonempty JSON array of signed seed strings or parent records')
    parents = []
    for row in rows:
        seed = row.get('seed') if isinstance(row, dict) else row
        if not isinstance(seed, (int, str)) or str(int(seed)) != str(seed) or not -(1 << 63) <= int(seed) < 1 << 63:
            raise ValueError('Parents must be canonical signed 64-bit seeds')
        if isinstance(row, dict) and row.get('low32', int(seed) & S.M32) != int(seed) & S.M32:
            raise ValueError('Parent low32 differs from its full seed')
        parents.append(int(seed))
    if len(set(parents)) != len(parents):
        raise ValueError('Duplicate parent seed')
    return parents


def plan(parents, bits, count, key):
    from .campaign import family_schedule

    if bits not in (32, 48) or not 0 <= key <= S.M64 or not parents or count < 1:
        raise ValueError('Invalid sibling plan')
    groups = {}
    for parent in parents:
        family = parent & ((1 << bits) - 1)
        groups.setdefault(family, []).append(parent)
    units = []
    for family, group in groups.items():
        low = family & S.M32
        offset, stride = family_schedule(key, family)
        residues = sorted({(seed >> 32) & 65535 for seed in group})
        # Every low48 family of every supplied parent is reserved for the 48-bit pass.
        capacity = PERIOD if bits == 48 else PERIOD * (PERIOD - len(residues))
        if count > capacity:
            raise ValueError('Sibling count exceeds the disjoint domain')
        units.append(dict(kind=f'sibling{bits}', low32=low, offset=offset, stride=stride,
                          run_key=P.canonical(residues), labels=[{'parent': str(s)} for s in group]))
    source = dict(fixture=True, schedule='historical-disjoint-v1', bits=bits,
                  parents=[str(s) for s in parents], count=count)
    return units, source


def seeds(unit, start, end):
    residues = json.loads(unit['run_key'])
    h, d = unit['offset'], unit['stride']
    fixed = unit['kind'] == 'sibling48'
    width = 1 if fixed else PERIOD - len(residues)
    if not 0 <= start <= end <= PERIOD * width:
        raise ValueError('Sibling interval outside schedule')
    indices = np.arange(start, end, dtype=np.uint64)
    if fixed:
        top = (indices * d + h) & 65535
        return (top << 48) | (residues[0] << 32) | unit['low32']
    # The low 16 bits of h + d*k repeat every 65536 ordinals. Skip the
    # corresponding ordinals within each cycle, even across chunk boundaries.
    inverse = pow(d, -1, PERIOD)
    cycle, within = np.divmod(indices, width)
    for skip in sorted(((r - h) * inverse) % PERIOD for r in residues):
        within += within >= skip
    upper = ((cycle * PERIOD + within) * d + h) & S.M32
    return (upper << 32) | unit['low32']


def validate(identity, units):
    source = identity['source']
    expected, spec = plan([int(s) for s in source['parents']], source['bits'], source['count'],
                          int(identity['key']))
    if source != spec or identity['rounds'] != [[len(expected), 0, spec['count']]] or not identity['fixture']:
        raise ValueError('Inconsistent historical family identity')
    if list(units.values()) != [dict(u, pos=i) for i, u in enumerate(expected)]:
        raise ValueError('Historical family schedule or parent labels changed')


def report(conn, identity):
    parents = set(identity['source']['parents'])
    families = []
    for pos, low, labels in conn.execute('SELECT pos,low32,labels FROM units ORDER BY pos'):
        rows = conn.execute('SELECT seed,score FROM results WHERE pos=?', (pos,)).fetchall()
        scores = Counter(score for seed, score in rows if seed not in parents)
        trace = Counter()
        inputs = 0
        for n, raw in conn.execute('SELECT inputs,receipt FROM receipts WHERE pos=?', (pos,)):
            inputs += n
            trace.update(json.loads(raw).get('trial_chambers', {}))
        families.append(dict(low32=low, parents=json.loads(labels), inputs=inputs,
                             parent_hits=[s for s, _ in rows if s in parents],
                             new_sibling_hits=sum(scores.values()), sibling_scores=dict(sorted(scores.items())),
                             trial_chambers=dict(trace)))
    return families


def cli(args):
    from . import campaign as C
    from .cli import budget, heavy, root_of

    parents = parents_from_file(args.parents)
    units, source = plan(parents, args.bits, args.count, args.key)
    budget(args, full=len(units) * args.count)
    heavy(args, 'historical siblings')
    ev = C.FullEvaluator('upper-trial', args.threads)
    path = C.create(args.run, preset='historical-siblings-v1', units=units, source=source,
                    evaluator=ev, key=args.key, root=root_of(args), fixture=True,
                    rounds=[(len(units), 0, args.count)])
    if not args.create_only:
        C._drive(path, ev, args)


def add_parser(add, work, large):
    p = add('siblings', cli, 'fixed upper-half exposure for explicit signed historical seeds')
    p.add_argument('--run', required=True)
    p.add_argument('--parents', required=True)
    p.add_argument('--bits', type=int, choices=(32, 48), required=True)
    p.add_argument('--count', type=int, required=True)
    p.add_argument('--key', type=lambda s: int(s, 0), required=True)
    p.add_argument('--threads', type=int, required=True)
    p.add_argument('--create-only', action='store_true')
    work(p)
    large(p)
