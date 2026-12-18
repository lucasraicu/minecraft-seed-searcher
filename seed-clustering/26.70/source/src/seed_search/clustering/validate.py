"""Step 5: bounded correctness suite and timed matched mode comparison (pilot).

Both commands write machine-readable reports. Neither touches a run database; the pilot's
durable-write stage (step 3 of the validation sequence) is the ordinary `scan` command.
"""
import json
import time
from pathlib import Path

import numpy as np

from . import boards as B, calibrate, cli, guard, native as N, policy as P, runs, sampling as S
from .oracle import Oracle

EDGES = (0, 1, 0x7fffffff, 0x80000000, 0xfffffffe, 0xffffffff)
FIXTURE_TABLE = dict(method='random-window', order='ascending', sample_key=0, center_key=0x5eed, start=16384,
                     count=2048, test_only=True)
SMALL = {'overall': 40, **{c: 8 for c in P.CATEGORY_NAMES}}


def _write(report, path):
    if path:
        path = Path(path).resolve()
        if not path.is_relative_to(runs.check_root(runs.RUNS_ROOT)):
            raise SystemExit('Reports go under the clustering runs root')
        path.parent.mkdir(parents=True, exist_ok=True)
        runs.atomic_write(path, json.dumps(report, indent=2, sort_keys=True, default=str) + '\n')
    return report


def _tables(args, ext, profiles):
    given = dict(t.split('=', 1) for t in (args.table or []))
    out = {}
    for p in profiles:
        if p in given:
            from .store import table_for
            out[p] = table_for(given[p], cli.root_of(args))
        else:
            out[p] = calibrate.build(ext, p, threads=args.workers, **FIXTURE_TABLE)
    return out


def _fields(e):
    keep = ('numerator', 'passed', 'votes', 'keys', 'twice', 'eligible', 'key', 'grid', 'distance', 'alloc')
    return {k: e[k] for k in keep if k in e}


def replay(ctx, low, *, mode, flags=(), capacity=SMALL, batch=512, threads=1, evidence=None):
    """In-memory ordered replay with the snapshot of the previous batch (a committed prefix)."""
    boards = B.new_boards(capacity)
    rp = B.Replay(boards, evidence=evidence)
    events, work = [], {'regions': 0, 'exact_centers': 0, 'proposals': 0}
    for a in range(0, len(low), batch):
        snap = B.snapshot(boards) if mode == 'adaptive' else None
        rows, status = ctx.batch(low[a:a + batch], np.arange(a, min(a + batch, len(low))), mode=mode, flags=flags,
                                 snapshot=snap, threads=threads)
        events += rp.offer(rows)[1]
        work['regions'] += int(status['regions'].astype(np.uint64).sum())
        work['exact_centers'] += int(status['exact_centers'].astype(np.uint64).sum())
        work['proposals'] += len(rows)
    result = {b: [(boards[b].entries[r]['low32'], boards[b].entries[r]['grid']) for r in boards[b].refs] for b in P.BOARDS}
    return {'events': events, 'boards': result, 'digest': P.digest({'events': events, 'boards': result}), 'work': work}


class Checks:
    def __init__(self):
        self.items = []

    def record(self, cid, ok, **detail):
        self.items.append({'id': cid, 'pass': bool(ok), **detail})
        return ok


def run_suite(args):
    profiles = args.profile or ['initial', 'trial']
    cli.budget(args, raw=args.count + len(EDGES) + FIXTURE_TABLE['count'] * (0 if args.table else 1))
    guard.environment()
    guard.require_idle('validation suite')
    ext = N.Extension()
    t0 = time.monotonic()
    checks = Checks()
    low = S.low32_range('ascending', args.start, args.start + args.count)
    # placement: scalar optimized vs vendor reference vs AVX2, plus upper-half invariance
    ctx0 = ext.context('initial', calibrate.dummy_table())
    bad = []
    for l in list(EDGES) + [int(x) for x in low[:64]]:
        ref = ctx0.positions(l, reference=True)
        if ctx0.positions(l) != ref or ctx0.positions(l, 0x9E3779B9, reference=True) != ref or \
                (ext.avx2_usable and ctx0.positions(l, flags=('avx2',)) != ref):
            bad.append(l)
    checks.record('placement-parity', not bad, layouts=len(EDGES) + 64, mismatches=bad, avx2=ext.avx2_usable)
    thr = [(d, ext.float_basement(d)) for d in (0x7fffffbf, 0x7fffffc0, 0x7fffffff, 0x80000000)]
    checks.record('basement-float-threshold', [b for _, b in thr] == [False, True, True, True], draws=thr)
    tables = _tables(args, ext, profiles)
    for p in profiles:
        ctx = ext.context(p, tables[p])
        oracle = Oracle(p, tables[p])
        # oracle vs native exhaustive / control on a fixed subset
        sub = [int(x) for x in low[:args.oracle_count]] + [0xffffffff]
        mism = []
        for l in sub:
            layout = N.layout_from_positions(l, ctx.positions(l, reference=True))
            want = oracle.evaluate(layout, control=True)
            got = {}
            for mode in ('exhaustive', 'control'):
                rows, _ = ctx.batch([l], mode=mode)
                got.update({N.BOARD_NAMES[int(r['board'])]: _fields(N.proposal_entry(r)) for r in rows})
            want = {b: _fields(e) for b, e in want.items() if e is not None}
            if got != want:
                mism.append(l)
        checks.record(f'{p}:oracle-vs-exhaustive', not mism, layouts=len(sub), mismatches=mism)
        # proposal-level parity: exhaustive vs local variants vs adaptive with a fixed full snapshot
        ex, s_ex = ctx.batch(low, mode='exhaustive', threads=args.workers)
        ref = {(int(r['index']), int(r['board'])): _fields(N.proposal_entry(r)) for r in ex}
        variants = [('local', ()), ('local', ('region_skip',)), ('local', ('expl_first',))]
        if ext.avx2_usable:
            variants.append(('local', ('avx2', 'region_skip', 'expl_first')))
        for mode, flags in variants:
            for threads in sorted({1, args.workers}):
                rows, _ = ctx.batch(low, mode=mode, flags=flags, threads=threads)
                got = {(int(r['index']), int(r['board'])): _fields(N.proposal_entry(r)) for r in rows}
                checks.record(f'{p}:exhaustive-vs-{mode}{"+" + "+".join(flags) if flags else ""}-t{threads}',
                              got == ref, layouts=len(low), proposals=len(rows))
        cut = []
        for b in range(6):
            vals = sorted((e.get('numerator', e.get('key')) for (i, bb), e in ref.items() if bb == b), reverse=True)
            cut.append(vals[min(len(vals) - 1, 40)] if vals else 0)
        snap = {'full': [1] * 6, 'cut': cut}
        want = {k: e for k, e in ref.items() if e.get('numerator', e.get('key')) >= cut[k[1]]}
        rows, s_ad = ctx.batch(low, mode='adaptive', snapshot=snap, threads=args.workers)
        got = {(int(r['index']), int(r['board'])): _fields(N.proposal_entry(r)) for r in rows}
        checks.record(f'{p}:adaptive-fixed-snapshot', got == want, expected=len(want), returned=len(got),
                      regions_exhaustive=int(s_ex['regions'].sum()), regions_adaptive=int(s_ad['regions'].sum()))
        # ordered selection: full replay with small heaps, diverse batch sizes and threads
        base = replay(ctx, low, mode='exhaustive', batch=4096, threads=args.workers)
        for mode, batch, threads in (('local', 512, 1), ('adaptive', 64, args.workers), ('adaptive', 1000, 1),
                                     ('adaptive', 4096, args.workers)):
            r = replay(ctx, low, mode=mode, batch=batch, threads=threads)
            checks.record(f'{p}:replay-{mode}-b{batch}-t{threads}', r['digest'] == base['digest'],
                          events=len(r['events']), digest=r['digest'], work=r['work'])
        ev = B.Evidence(ctx)
        try:
            r = replay(ctx, low[:512], mode='adaptive', batch=128, threads=args.workers, evidence=ev)
            checks.record(f'{p}:evidence-reconstruction', True, insertions=sum(e[2] == 'insert' for e in r['events']))
        except RuntimeError as exc:
            checks.record(f'{p}:evidence-reconstruction', False, error=str(exc))
    # refusals
    ctx = ext.context('initial', calibrate.dummy_table())
    refusals = {}
    for name, call in (('threads-0', lambda: ctx.batch([1], threads=0)),
                       ('threads-65', lambda: ctx.batch([1], threads=65)),
                       ('flags-exhaustive', lambda: ctx.batch([1], mode='exhaustive', flags=('region_skip',)))):
        try:
            call()
            refusals[name] = None
        except N.NativeError as exc:
            refusals[name] = exc.code
    checks.record('native-refusals', all(v is not None for v in refusals.values()), codes=refusals)
    report = {'version': 'clustering-validate-v1', 'profiles': profiles, 'inputs': {'order': 'ascending',
              'start': args.start, 'count': args.count, 'edges': list(EDGES)},
              'tables': {p: {'digest': t.digest, 'test_only': bool(t.identity.get('test_only'))} for p, t in tables.items()},
              'native': ext.identity, 'checks': checks.items, 'passed': all(c['pass'] for c in checks.items),
              'counts': {'total': len(checks.items), 'passed': sum(c['pass'] for c in checks.items)},
              'seconds': time.monotonic() - t0}
    return _write(report, args.report)


def compare(args):
    """Matched timed comparison on identical inputs, alternating mode order across pairs."""
    modes = args.modes.split(',')
    if 'exhaustive' in modes and args.count > cli.RAW_FIXTURE_CAP and not args.allow_large:
        raise SystemExit('Exhaustive comparisons beyond the fixture budget need --allow-large')
    cli.budget(args, raw=args.count)
    guard.environment()
    guard.require_idle('mode comparison')
    from .store import table_for
    ext = N.Extension()
    table = table_for(args.table, cli.root_of(args))
    if table.identity.get('profile') != args.profile:
        raise SystemExit('Table profile differs from --profile')
    ctx = ext.context(args.profile, table)
    low = S.low32_range(args.order, args.start, args.start + args.count, args.key)
    flag_sets = [tuple(f for f in fs.split(',') if f) for fs in (args.flags or [''])]
    arms = [(m, f) for m in modes for f in (flag_sets if m != 'exhaustive' else [()])]
    timings, digests = [], {}
    for workers in args.workers:
        for pair in range(args.pairs):
            order = arms if pair % 2 == 0 else arms[::-1]
            for mode, flags in order:
                if guard.original_activity()['state'] != 'idle':
                    raise SystemExit('Yielding: original search became active')
                t0, c0 = time.monotonic(), time.process_time()
                r = replay(ctx, low, mode=mode, flags=flags, capacity=P.CAPACITY, batch=args.batch, threads=workers)
                wall = time.monotonic() - t0
                label = f'{mode}{"+" + "+".join(flags) if flags else ""}'
                digests.setdefault(label, set()).add(r['digest'])
                timings.append({'arm': label, 'workers': workers, 'pair': pair, 'wall_seconds': wall,
                                'process_cpu_seconds': time.process_time() - c0, 'layouts_per_second': len(low) / wall,
                                'work': r['work']})
    all_digests = set().union(*digests.values())
    report = {'version': 'clustering-compare-v1', 'profile': args.profile, 'table': table.digest,
              'test_only_table': bool(table.identity.get('test_only')),
              'inputs': {'order': args.order, 'key': args.key, 'start': args.start, 'count': args.count},
              'semantic_match': len(all_digests) == 1, 'digests': {k: sorted(v) for k, v in digests.items()},
              'timings': timings, 'note': 'Timings are for this input set and machine only; not a production ETA.'}
    return _write(report, args.report)
