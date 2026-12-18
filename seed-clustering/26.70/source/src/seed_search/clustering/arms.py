"""Section 8 fixed-exposure arms. Each arm is its own campaign run with one round, its own
identity and no promotion; results are never pooled with the primary campaign.

A  conventional 64-bit permutation on fresh indices
B  random low32 families matched to a challenger arm (same family count, paired upper schedules)
C  top fraction by the reduced lexicographic tuple over all centers (boundary ties by frozen hash)
D  union of the six boards of one or more raw selections, cycled in table order
"""
import heapq
import math

import numpy as np

from . import campaign as C, native as N, policy as P, runs, sampling as S


def discover_reduced(ctx, *, order, key, start, count, fraction, hash_key, threads=1, batch=8192):
    """Top ceil(fraction*count) layouts by the reduced tuple, descending; ties by ascending
    control hash under hash_key, then low32. Returns (low32s, boundary report)."""
    keep = max(1, math.ceil(fraction * count))
    heap = []                                  # min-heap of (tuple, -hash, -low32): root is the worst kept
    for a in range(start, start + count, batch):
        b = min(a + batch, start + count)
        low = S.low32_range(order, a, b, key)
        rows, _ = ctx.batch(low, np.arange(a, b, dtype=np.uint64), mode='reduced', threads=threads)
        if len(rows) != b - a:
            raise RuntimeError('Reduced discovery returned a different number of rows')
        hashes = S.control_hashes(hash_key, rows['low32'])
        for t, h, l in zip(rows['keys'][:, 0].tolist(), hashes.tolist(), rows['low32'].tolist()):
            item = (t, -h, -l)
            if len(heap) < keep:
                heapq.heappush(heap, item)
            elif item > heap[0]:
                heapq.heapreplace(heap, item)
    chosen = sorted(heap, reverse=True)
    boundary = chosen[-1][0] if chosen else None
    return [-l for _, _, l in chosen], {'kept': len(chosen), 'boundary_tuple': str(boundary),
                                         'tied_at_boundary_kept': sum(t == boundary for t, _, _ in chosen)}


def d_union(selections):
    """Cycle the lists in table order starting with overall, advancing by rank, skipping duplicate
    low32s and retaining every label."""
    labels, order = {}, []
    lists = [(i, board, sel['boards'][board]) for i, sel in enumerate(selections) for board in P.BOARDS]
    depth = max((len(l) for _, _, l in lists), default=0)
    for rank in range(depth):
        for i, board, entries in lists:
            if rank < len(entries):
                low = entries[rank]['low32']
                if low not in labels:
                    labels[low] = []
                    order.append(low)
                labels[low].append({'selection': i, 'board': board, 'rank': entries[rank]['rank']})
    return [{'kind': 'family', 'low32': l, 'labels': labels[l]} for l in order]


def random_families(key, n):
    """n distinct random low32s (a bijective permutation of [0, n) sampled without replacement)."""
    return [int(v) for v in S.permute(key, np.arange(n, dtype=np.uint64))]


def add_parser(sub, add, work, large):
    p = add('arms', cli, 'create and run one fixed-exposure section 8 arm')
    p.add_argument('--run', required=True)
    p.add_argument('--arm', choices=('A', 'B', 'C', 'D'), required=True)
    p.add_argument('--key', type=lambda s: int(s, 0), required=True, help='frozen schedule/sample key for this arm')
    p.add_argument('--evaluator', choices=C.EVALUATOR_CHOICES, default='upper')
    p.add_argument('--source', action='append', help='D: raw-scan run(s) (several for D-block); B: unused')
    p.add_argument('--match', help='B: the challenger arm run whose family count and upper schedule are matched')
    p.add_argument('--budget', type=int, help='D: total full evaluations; floor(budget / F) uppers per family')
    p.add_argument('--uppers', type=int, help='C: upper halves per family')
    p.add_argument('--start', type=int, help='A: first fresh index; C: first discovery index')
    p.add_argument('--count', type=int, help='A: full seeds; C: discovery layouts')
    p.add_argument('--table', help='C: calibration run (profile and targets for the discovery context)')
    p.add_argument('--order', choices=('ascending', 'permutation'), default='permutation')
    p.add_argument('--sample-key', type=lambda s: int(s, 0), help='C: discovery permutation key')
    p.add_argument('--fraction', type=float, default=0.01)
    p.add_argument('--fixture', action='store_true', help='mark the arm test-only')
    p.add_argument('--create-only', action='store_true')
    work(p)
    C._threads(p)
    large(p)


def cli(args):
    from .cli import budget, emit, heavy, root_of
    root = root_of(args)
    ev = C.evaluator_for(args.evaluator, args.threads)
    fixture = args.fixture or args.evaluator == 'synthetic'
    if args.arm == 'A':
        if args.start is None or not args.count:
            raise SystemExit('Arm A needs --start and --count')
        budget(args, full=args.count)
        units = [{'kind': 'permutation', 'run_key': str(args.key), 'labels': [{'arm': 'A'}]}]
        rounds, source = [(1, args.start, args.start + args.count)], {'arm': 'A', 'fixture': fixture}
    elif args.arm == 'D':
        if not args.source or not args.budget:
            raise SystemExit('Arm D needs --source and --budget')
        sels, srcs = [], []
        for run in args.source:
            path, _ = runs.open_run(run, 'raw-scan', root=root)
            sel, src = C.selection_source(path, fixture_ok=fixture)
            sels.append(sel)
            srcs.append(src)
        units = d_union(sels)
        if not units:
            raise SystemExit('Arm D is infeasible: no families (F = 0)')
        per = args.budget // len(units)
        if per < 1:
            raise SystemExit('Budget gives fewer than one upper half per family')
        budget(args, full=per * len(units))
        rounds, source = [(len(units), 0, per)], {'arm': 'D', 'selections': srcs, 'F': len(units),
                                                   'budget': args.budget, 'fixture': fixture}
    elif args.arm == 'C':
        if not (args.table and args.uppers and args.count and args.start is not None and args.sample_key is not None):
            raise SystemExit('Arm C needs --table, --start, --count, --sample-key and --uppers')
        from .store import table_for
        table = table_for(args.table, root)
        heavy(args, 'arm C discovery')
        budget(args, raw=args.count, full=math.ceil(args.fraction * args.count) * args.uppers)
        ctx = N.Extension().context(table.identity['profile'], table)
        lows, boundary = discover_reduced(ctx, order=args.order, key=args.sample_key, start=args.start, count=args.count,
                                          fraction=args.fraction, hash_key=args.key, threads=args.workers)
        units = [{'kind': 'family', 'low32': l, 'labels': [{'arm': 'C', 'rank': i + 1}]} for i, l in enumerate(lows)]
        rounds = [(len(units), 0, args.uppers)]
        source = {'arm': 'C', 'reduced_tuple': '(bastions>=2 and fortresses>=1, mansions, outposts, monuments)',
                  'discovery': {'order': args.order, 'key': str(args.sample_key), 'start': args.start,
                                'count': args.count, 'fraction': args.fraction, 'table': table.digest},
                  'boundary': boundary, 'selected_digest': P.digest(lows), 'fixture': fixture or table.identity.get('test_only', False)}
    else:
        if not args.match:
            raise SystemExit('Arm B needs --match')
        mpath, _ = runs.open_run(args.match, 'campaign', root=root)
        with C.Campaign(mpath, None) as matched:            # verifies the matched arm's identity and receipts
            m, ident = C.meta(matched.conn), matched.identity
            sched = [(u['offset'], u['stride']) for u in matched.units.values() if u['kind'] == 'family']
        if not sched:
            raise SystemExit('The matched arm has no families')
        if P.canonical(ident['evaluator']) != P.canonical(ev.identity):
            raise SystemExit('Arm B must use the same evaluator build as the arm it is paired with')
        lows = random_families(args.key, len(sched))
        units = [{'kind': 'family', 'low32': l, 'offset': h, 'stride': d, 'labels': [{'arm': 'B', 'pair': i}]}
                 for i, (l, (h, d)) in enumerate(zip(lows, sched))]
        rounds = [tuple(ident['rounds'][0])]
        budget(args, full=rounds[0][0] * (rounds[0][2] - rounds[0][1]))
        fixture = fixture or ident['fixture']
        source = {'arm': 'B', 'matched': args.match, 'matched_identity': m['identity_digest'], 'fixture': fixture}
    heavy(args, f'arm {args.arm}')
    path = C.create(args.run, preset=f'arm-{args.arm}', units=units, source=source, evaluator=ev, key=args.key,
                    root=root, rounds=rounds, fixture=fixture or None, explicit_ok=args.arm == 'B')
    if args.create_only:
        return emit(C.status(path))
    C._drive(path, ev, args)
