"""Production B and bounded, archived-only qualification for the 26.70 package."""
import argparse
from contextlib import closing
import gzip
import json
from pathlib import Path
import resource
import time
import zlib

from . import campaign as C, cli, fresh, guard, policy as P, release as R, runs, shadow
from .release import require

PRESET = 'random-family-2670-v1'
LIVE_PRESETS = frozenset({PRESET}) | C.RANKED_PRESETS


def write(path, value):
    runs.atomic_write(path, P.canonical(value) + '\n')


def exclusions(root, *, include_fixtures=False, skip_run_ids=()):
    """Reserve entire families, including those of paused and planned campaigns."""
    with gzip.open(R.EVIDENCE / 'exposure.json.gz') as f:
        archive = json.load(f)
    excluded = set(archive['excluded'])
    permutations = archive['permutations']
    if not Path(root).exists():
        return excluded, permutations
    skip = set(skip_run_ids)
    for p in sorted(root.iterdir()):
        if p.is_symlink():
            raise ValueError(f'Unexpected symlink {p}')
        if not p.is_dir() or p.name.startswith('.') or p.name in skip:
            continue
        _, info = runs.open_run(p.name, root=root)
        if info['kind'] != 'campaign' or (info['fixture'] and not include_fixtures):
            continue
        require(info.get('preset') in LIVE_PRESETS, f'Unrecognized prior campaign {p.name}')
        with closing(C.connect(p / 'campaign.sqlite', readonly=True)) as db:
            ident = json.loads(C.meta(db)['identity'])
            require(P.digest(ident) == info['identity_digest'], f'Identity drift {p.name}')
            rows = [list(r) for r in db.execute('SELECT kind,low32,offset,stride,run_key FROM units ORDER BY pos')]
            require(P.digest(rows) == ident['units']['digest'] and all(r[0] == 'family' and r[1] is not None for r in rows),
                    f'Schedule drift {p.name}')
            excluded.update(row[1] for row in rows)
    return excluded, permutations


def create(args, ev, root, manifest):
    require(not runs.run_path(args.run, root).exists(), 'Run already exists')
    excluded, perms = exclusions(root, include_fixtures=bool(getattr(args, 'include_fixtures', False)))
    units = fresh.plan(args.key, args.families, args.depth, args.budget, excluded, perms)
    source = dict(release=manifest, excluded_count=len(excluded), exclusions=P.digest([sorted(excluded), perms]),
                  order='keyed-mix32-v1', depth=args.depth, budget=args.budget)
    return C.create(args.run, preset=PRESET, units=units, source=source, evaluator=ev, key=args.key,
                    root=root, fixture=False, rounds=[(args.families, 0, args.depth)])


def benchmark(args, ev, root, stop):
    cases = [c for c in R.cases('routine') if c['campaign'].startswith(args.arm+'-')]
    require(0 < args.batches <= len(cases) and args.budget == args.batches * 8192, 'Benchmark budget')
    cases = cases[:args.batches]
    start, cpu = time.monotonic(), time.process_time()
    path = C.create(args.run, preset='archived-benchmark', units=[c['unit'] for c in cases],
                    source=dict(arm=args.arm, fixture=True), evaluator=ev, key=0, root=root,
                    fixture=True, rounds=[(len(cases), 0, 8192)])
    with C.Campaign(path, ev) as c:
        require(c.run(workers=args.workers, stop=stop) == 'complete', 'Benchmark paused')
        evaluated = time.monotonic()
        c.check(full=True)
        for i, case in enumerate(cases):
            raw, vv = c.conn.execute('SELECT receipt,verdicts FROM receipts WHERE pos=?', (i,)).fetchone()
            actual = json.loads(raw)
            require(all(actual[k] == v for k, v in case['receipt'].items()) and
                    json.loads(zlib.decompress(vv)) == case['verdicts'], f'Receipt drift at {i}')
            records = {str(o): R.semantic(C._unpack(b)) for o, b in c.conn.execute(
                'SELECT ordinal,record FROM results WHERE pos=?', (i,))}
            require(records == case['records'], f'Qualifier drift at {i}')
    wall = time.monotonic() - start
    return path, dict(wall=wall, evaluation_and_commit=evaluated-start, verification=wall-(evaluated-start),
                      cpu_seconds=time.process_time()-cpu, workers=args.workers, threads=args.threads,
                      peak_rss_native_units=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
                      arm=args.arm, inputs=args.budget, seeds_per_second=args.budget/wall)


def finish(c, stock, args, stop):
    c.check(full=True)
    require(C.meta(c.conn)['status'] == 'complete', 'Incomplete coverage')
    require(len(c.leaderboard()) <= args.polish_cap <= C.POLISH_CAPACITY, 'Polish cap')
    require(not (c.path / 'finished.json').exists(), 'Already finalized')
    ident_digest = C.meta(c.conn)['identity_digest']
    allowance = getattr(args, 'replay_allowance', None)
    prior = [] if allowance is None else [
        json.loads(p.read_text()) for p in sorted(c.path.glob('final-*.json'))]
    verified_prior = next((r for r in reversed(prior)
                           if r.get('stock_verified') and r.get('identity_digest') == ident_digest
                           and r.get('receipts') == args.receipts), None)
    if verified_prior is not None:
        checked = verified_prior['stock']
    else:
        prior_debit = sum(int(r.get('debited', r.get('replay_cap', 0))) for r in prior)
        if allowance is not None:
            remaining = int(allowance) - prior_debit
            require(remaining > 0 and remaining >= args.replay_cap,
                    f'Remaining replay allowance {remaining} cannot cover replay_cap {args.replay_cap}')
        # A partial attempt remains visible. Repeating any unfinished checks consumes a new budget.
        attempt = c.path / f'final-{time.time_ns()}.json'
        write(attempt, dict(replay_cap=args.replay_cap, polish_cap=args.polish_cap, receipts=args.receipts,
                            identity_digest=ident_digest, debited=args.replay_cap, stock_verified=False))
        cap = min(args.replay_cap, int(allowance) - prior_debit) if allowance is not None else args.replay_cap
        checked = shadow.verify_stock(c.conn, stock, args.receipts, cap, stop)
        write(attempt, dict(replay_cap=args.replay_cap, polish_cap=args.polish_cap, receipts=args.receipts,
                            identity_digest=ident_digest, debited=checked['evaluations'],
                            stock_verified=True, stock=checked))
    require(not stop(), 'Interrupted before polish')
    c.polish(stop=stop)
    return dict(stock=checked, polish=len(c.leaderboard()), scheduled=C.totals(c.identity['rounds'])['total'],
                identity=ident_digest, export_sha256=R.sha(c.path / 'polished.json'))


def parser():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest='mode', required=True)
    sub.add_parser('check')
    for name in ('create','resume','finish','qualify','bench','pause','status'):
        q = sub.add_parser(name)
        q.add_argument('run')
        if name in ('pause','status'):
            continue
        q.add_argument('--threads', type=int, required=True)
        if name in ('resume','bench'):
            q.add_argument('--workers', type=int, required=True)
        if name in ('resume','bench','create'):
            q.add_argument('--budget', type=int, required=True)
        if name == 'create':
            q.add_argument('--key', type=cli.int_auto, required=True)
            q.add_argument('--families', type=int, required=True)
            q.add_argument('--depth', type=int, required=True)
        elif name == 'finish':
            for flag in ('receipts','replay-cap','polish-cap'):
                q.add_argument('--'+flag, type=int, required=True)
        elif name == 'qualify':
            q.add_argument('--suite', choices=R.CAPS, required=True)
            q.add_argument('--evaluations', type=int, required=True)
            q.add_argument('--polish', type=int, required=True)
        elif name == 'bench':
            q.add_argument('--arm', choices=('b','r10','w10'), required=True)
            q.add_argument('--batches', type=int, required=True)
    return p


def main():
    args = parser().parse_args()
    root = runs.check_root(runs.RUNS_ROOT)
    guard.environment()
    if args.mode in ('pause','status'):
        path, info = runs.open_run(args.run, root=root)
        if args.mode == 'pause':
            runs.request_pause(path)
        elif info['kind'] == 'campaign':
            with closing(C.connect(path / 'campaign.sqlite', readonly=True)) as db:
                cli.emit(dict(state=C.meta(db)['status'], committed=db.execute('SELECT SUM(seeds) FROM commits').fetchone()[0] or 0))
        else:
            cli.emit(info)
        return
    manifest = R.check_files()
    stock, upper = R.engines(getattr(args,'threads',1))
    build = dict(manifest=manifest, stock=P.digest(stock.identity), upper=P.digest(upper.identity),
                 predictor=R.sha(Path(guard.evaluator_profile()['path'])))
    if args.mode == 'check':
        cli.emit(dict(build=build, data=str(root), suites=R.CAPS))
        return
    guard.require_idle(args.mode)
    root.mkdir(parents=True, exist_ok=True)
    with runs.writer_lock(root):
        if args.mode == 'create':
            path = create(args, upper, root, manifest)
            cli.emit(dict(created=str(path), scheduled=args.budget))
            return
        stop = cli.stop_flag()
        if args.mode == 'qualify':
            require((args.evaluations,args.polish) == R.CAPS[args.suite][1:], 'Exact suite caps required')
            path = runs.create(args.run, 'comparison', fixture=True, root=root, extra=dict(suite=args.suite))
            result = R.qualify(path, args.suite, stock, upper, stop)
        elif args.mode == 'bench':
            path, result = benchmark(args, upper, root, stop)
        else:
            path, info = runs.open_run(args.run, 'campaign', root=root)
            require(info['preset'] == PRESET and not info['fixture'], 'Wrong campaign type')
            with C.Campaign(path, upper) as c:
                require(c.identity['source']['release'] == manifest, 'Release drift')
                if args.mode == 'resume':
                    require(C.totals(c.identity['rounds'])['total'] == args.budget, 'Frozen budget mismatch')
                    require(C.meta(c.conn)['status'] != 'complete', 'Already complete')
                    state = c.run(workers=args.workers, stop=stop)
                    cli.emit(dict(state=state, path=str(path)))
                    return
                result = finish(c, stock, args, lambda: stop() or runs.pause_requested(path))
        result.update(build=build)
        write(path / 'finished.json', result)
        cli.emit(result)


if __name__ == '__main__':
    main()
