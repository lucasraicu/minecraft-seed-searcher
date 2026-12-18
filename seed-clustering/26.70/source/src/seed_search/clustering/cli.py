"""`.venv/bin/python -I -m seed_search.clustering <command>` from source/.

Every new job needs an explicit profile, range or sample, frozen table and worker count. Jobs
larger than the fixture budget (32,768 raw layouts / 4,096 full seeds per command) need
--allow-large, and every job refuses to start while the original search is active.
"""
import argparse
import json
import signal
import sys

from . import guard, policy as P, runs

RAW_FIXTURE_CAP = 32768
FULL_FIXTURE_CAP = 4096


def emit(value):
    print(json.dumps(value, indent=2, sort_keys=True, default=str))


def budget(args, *, raw=0, full=0):
    if (raw > RAW_FIXTURE_CAP or full > FULL_FIXTURE_CAP) and not args.allow_large:
        raise SystemExit(f'Refused: {raw} raw layouts / {full} full seeds exceeds the fixture budget '
                         f'({RAW_FIXTURE_CAP} / {FULL_FIXTURE_CAP}); larger runs need --allow-large and separate approval')


def heavy(args, what):
    guard.environment()
    guard.require_idle(what)


def stop_flag():
    state = {'stop': False}

    def handler(signum, frame):
        state['stop'] = True
    signal.signal(signal.SIGINT, handler)
    signal.signal(signal.SIGTERM, handler)
    return lambda: state['stop']


def root_of(args):
    return runs.RUNS_ROOT if args.root is None else runs.check_root(args.root)


def extension():
    from .native import Extension
    return Extension()


def int_auto(text):
    return int(text, 0)


def capacity_arg(text):
    if text is None:
        return None
    if text == 'production':
        return dict(P.CAPACITY)
    overall, spec = (int(v) for v in text.split(','))
    return {'overall': overall, **{c: spec for c in P.CATEGORY_NAMES}}


# ---- commands --------------------------------------------------------------------------------
def cmd_env(args):
    report = guard.environment(strict=False)
    report['original_search'] = guard.original_activity()
    report['runs_root'] = str(root_of(args))
    try:
        ext = extension()
        report['clustering_native'] = {**ext.identity, 'avx2_usable': ext.avx2_usable}
    except Exception as exc:  # report, do not hide
        report['clustering_native'] = f'unavailable: {exc}'
    emit(report)
    return 1 if report['problems'] else 0


def cmd_calibrate(args):
    from . import calibrate
    budget(args, raw=args.count)
    heavy(args, 'calibration')
    if not args.test_only and not args.allow_large:
        raise SystemExit('Production tables need --allow-large (separately approved); use --test-only for fixtures')
    path, table = calibrate.create_run(args.run, extension(), args.profile, root=root_of(args), method=args.method,
                                       order=args.order, sample_key=args.sample_key, center_key=args.center_key,
                                       start=args.start, count=args.count, threads=args.workers, test_only=args.test_only)
    emit({'run': args.run, 'path': str(path), 'digest': table.digest, 'identity': table.identity,
          'report': calibrate.report(table)})


def run_scan(path, ext, args):
    from . import store
    stop = stop_flag()
    with store.Scan(path, ext) as scan:
        result = scan.run(workers=args.workers, batch=args.batch, stop=stop, limit=args.limit)
    out = store.status(path)
    if result == 'complete' and not args.no_export:
        out['export'] = {k: v for k, v in store.export(path, ext).items() if k in ('selection_digest', 'status', 'complete')}
    emit(out)


def cmd_scan(args):
    from . import store
    budget(args, raw=args.end - args.start)
    heavy(args, 'raw scan')
    if args.mode == 'exhaustive' and args.end - args.start > RAW_FIXTURE_CAP:
        raise SystemExit('Exhaustive mode is a bounded reference only')
    ext = extension()
    settings = dict(profile=args.profile, order=args.order, key=args.key, start=args.start, end=args.end, mode=args.mode,
                    flags=tuple(args.flag or ('auto',)), control_key=args.control_key, capacity=capacity_arg(args.capacity))
    print(json.dumps({'creating': args.run, 'table': args.table, **settings}, default=str), file=sys.stderr)
    path = store.create(args.run, ext=ext, table_run=args.table, root=root_of(args), **settings)
    run_scan(path, ext, args)


def cmd_resume(args):
    from . import store
    path, info = runs.open_run(args.run, root=root_of(args))
    if info['kind'] == 'campaign':
        from . import campaign
        return campaign.cli_resume(args, path)
    if info['kind'] != 'raw-scan':
        raise SystemExit(f'{args.run} is a {info["kind"]} run; resume applies to raw scans and campaigns')
    s = info['settings']
    budget(args, raw=s['end'] - s['start'])
    heavy(args, 'raw scan resume')
    run_scan(path, extension(), args)


def any_status(path, info):
    if info['kind'] == 'raw-scan':
        from . import store
        return store.status(path)
    if info['kind'] == 'campaign':
        from . import campaign
        return campaign.status(path)
    return {'run': info['id'], **info}


def cmd_status(args):
    root = root_of(args)
    if args.run:
        path, info = runs.open_run(args.run, root=root)
        emit(any_status(path, info))
    else:
        emit([{k: v for k, v in i.items() if k in ('id', 'kind', 'fixture', 'created')} for i in runs.list_runs(root)])


def cmd_pause(args):
    path, info = runs.open_run(args.run, root=root_of(args))
    if info['kind'] not in ('raw-scan', 'campaign'):
        raise SystemExit('Only raw scans and campaigns can be paused')
    runs.request_pause(path)
    emit({'run': args.run, 'pause_requested': True, 'writer_active': runs.lock_held(path)})


def cmd_export(args):
    from . import store
    path, _ = runs.open_run(args.run, 'raw-scan', root=root_of(args))
    out = store.export(path, extension())
    emit({k: out[k] for k in ('run', 'status', 'complete', 'fixture', 'production_eligible', 'selection_digest', 'coverage')}
         | {'path': str(path / 'raw-selection.json'), 'board_sizes': {b: len(v) for b, v in out['boards'].items()}})


def cmd_feasibility(args):
    """Diagnostic only: exact lower-32-bit Nether+Mansion feasibility of a raw selection's board
    entries or a campaign's families. Changes nothing; selection policy is unaffected."""
    from . import calibrate, feasibility as F, native as N, store
    path, info = runs.open_run(args.run, root=root_of(args))
    if info['kind'] == 'raw-scan':
        sel = store.read_export(path)
        labels = [(b, e['rank'], e['low32']) for b in P.BOARDS for e in sel['boards'][b]]
    elif info['kind'] == 'campaign':
        from . import campaign
        with campaign.Campaign(path, None) as c:
            labels = [('unit', u['pos'], u['low32']) for u in c.units.values() if u['low32'] is not None]
    else:
        raise SystemExit('feasibility applies to raw scans and campaigns')
    ext = extension()
    ctx = ext.context('initial', calibrate.dummy_table())
    cache, rows = {}, []
    for where, rank, low in labels:
        if low not in cache:
            cache[low] = F.diagnose(N.layout_from_positions(low, ctx.positions(low, reference=True)))
        rows.append({'list': where, 'rank': rank, 'low32': low, **cache[low]})
    bad = [r for r in rows if r['every_upper_half_rejected']]
    emit({'run': args.run, 'version': F.VERSION, 'entries': len(rows), 'distinct_low32': len(cache),
          'certified_every_upper_half_rejected': len({r['low32'] for r in bad}),
          'by_list': {w: sum(r['list'] == w for r in bad) for w in dict.fromkeys(r['list'] for r in rows)},
          'rejected': bad if args.all else bad[:20]})


def cmd_history(args):
    from . import store
    path, _ = runs.open_run(args.run, 'raw-scan', root=root_of(args))
    emit(store.history(path, args.board, args.kind, args.limit))


def cmd_verify(args):
    from . import store
    path, info = runs.open_run(args.run, root=root_of(args))
    if info['kind'] == 'campaign':
        from . import campaign
        return emit(campaign.verify(path, args.reevaluate, args.threads))
    if info['kind'] != 'raw-scan':
        raise SystemExit(f'{args.run} is a {info["kind"]} run; verify applies to raw scans and campaigns')
    out = store.read_export(path)
    settings = store.load_settings(path)
    table = store.table_for(settings['table_run'], path.parent)
    deep = None
    if args.deep:
        from .boards import Evidence
        deep = Evidence(extension().context(settings['profile'], table))
    conn = store.connect(path / 'raw.sqlite', readonly=True)
    try:
        conn.execute('BEGIN')
        state = store.verify(conn, settings, table, deep=deep)
        conn.execute('COMMIT')
    finally:
        conn.close()
    emit({'run': args.run, 'database': 'verified', 'export': 'verified', 'selection_digest': out['selection_digest'],
          'evidence_records': state['evidence'], 'evidence': 'regenerated' if deep else 'checked from stored witnesses'})


def cmd_validate(args):
    from . import validate
    emit(validate.run_suite(args))


def cmd_compare(args):
    from . import validate
    emit(validate.compare(args))


def cmd_campaign(args):
    from . import campaign
    return campaign.cli(args)


def cmd_arms(args):
    from . import arms
    return arms.cli(args)


def cmd_polish(args):
    from . import campaign
    return campaign.cli_polish(args)


def cmd_dashboard(args):
    from . import dashboard
    guard.environment()
    dashboard.serve(args.port, root_of(args))


# ---- parser ----------------------------------------------------------------------------------
def parser():
    ap = argparse.ArgumentParser(prog='python -I -m seed_search.clustering', description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--root', help='runs root (default: ../runs next to source/)')
    sub = ap.add_subparsers(dest='command', required=True)

    def add(name, fn, help):
        p = sub.add_parser(name, help=help)
        p.set_defaults(fn=fn)
        return p

    def large(p):
        p.add_argument('--allow-large', action='store_true', help='permit work beyond the fixture budget (needs approval)')

    def work(p):
        p.add_argument('--workers', type=int, required=True)
        p.add_argument('--batch', type=int, default=8192)
        p.add_argument('--limit', type=int, help='stop (paused) after this many inputs in this invocation')
        p.add_argument('--no-export', action='store_true')

    add('env', cmd_env, 'isolation, build and original-search report')

    p = add('calibrate', cmd_calibrate, 'freeze a reference table in a new calibration run')
    p.add_argument('--run', required=True)
    p.add_argument('--profile', choices=sorted(P.PROFILES), required=True)
    p.add_argument('--method', choices=('random-window', 'best-grid'), required=True)
    p.add_argument('--order', choices=('ascending', 'permutation'), required=True)
    p.add_argument('--sample-key', type=int_auto, default=0)
    p.add_argument('--center-key', type=int_auto, required=True)
    p.add_argument('--start', type=int, required=True)
    p.add_argument('--count', type=int, required=True)
    p.add_argument('--workers', type=int, required=True)
    p.add_argument('--test-only', action='store_true')
    large(p)

    p = add('scan', cmd_scan, 'start a new raw scan run')
    p.add_argument('--run', required=True)
    p.add_argument('--table', required=True, help='calibration run id')
    p.add_argument('--profile', choices=sorted(P.PROFILES), required=True)
    p.add_argument('--order', choices=('ascending', 'permutation'), required=True)
    p.add_argument('--key', type=int_auto, help='permutation key')
    p.add_argument('--start', type=int, required=True)
    p.add_argument('--end', type=int, required=True)
    p.add_argument('--mode', choices=('adaptive', 'local', 'exhaustive'), required=True)
    p.add_argument('--flag', action='append', choices=('auto', 'scalar', 'avx2', 'region_skip', 'expl_first'),
                   help='native execution flags (default auto: the fastest verified set this CPU supports, '
                        'resolved once and recorded; scalar: portable; explicit flags are taken as given)')
    p.add_argument('--control-key', type=int_auto, required=True)
    p.add_argument('--capacity', help="'production' (default) or OVERALL,SPECIALIST for test-only tables")
    work(p)
    large(p)

    p = add('resume', cmd_resume, 'resume a paused, interrupted or failed raw scan or campaign')
    p.add_argument('--run', required=True)
    work(p)
    p.add_argument('--threads', type=int, default=1, help='campaigns: native OpenMP threads per sweep')
    large(p)

    p = add('status', cmd_status, 'list runs, or show one run')
    p.add_argument('--run')
    p = add('pause', cmd_pause, 'request a pause at the next safe batch boundary')
    p.add_argument('--run', required=True)
    p = add('export', cmd_export, 'rebuild raw-selection.json from raw.sqlite')
    p.add_argument('--run', required=True)
    p = add('verify', cmd_verify, 'verify a raw scan (history and export) or a campaign (receipts, results, decisions)')
    p.add_argument('--run', required=True)
    p.add_argument('--deep', action='store_true',
                   help='raw scans: regenerate every stored evidence record from vendor positions and the oracle')
    p.add_argument('--reevaluate', type=int, default=0, metavar='N',
                   help='campaigns: re-run the recorded evaluator on N evenly spaced receipts and compare exactly')
    p.add_argument('--threads', type=int, default=1, help='native threads for --reevaluate')
    p = add('feasibility', cmd_feasibility, 'diagnostic: families no upper half can qualify (exact, lower-32-bit)')
    p.add_argument('--run', required=True, help='raw scan (its board entries) or campaign (its families)')
    p.add_argument('--all', action='store_true', help='list every certified family, not the first 20')
    p = add('history', cmd_history, 'ordered insert/evict/leader/cutoff events')
    p.add_argument('--run', required=True)
    p.add_argument('--board', choices=P.BOARDS)
    p.add_argument('--kind', action='append', choices=('insert', 'evict', 'leader', 'cutoff'))
    p.add_argument('--limit', type=int, default=200)

    p = add('validate', cmd_validate, 'bounded correctness suite with a machine-readable report')
    p.add_argument('--profile', choices=sorted(P.PROFILES), action='append')
    p.add_argument('--start', type=int, default=0)
    p.add_argument('--count', type=int, default=2048)
    p.add_argument('--oracle-count', type=int, default=8)
    p.add_argument('--workers', type=int, required=True)
    p.add_argument('--table', help='calibration run id per profile as PROFILE=RUN (default: in-memory test-only table)',
                   action='append')
    p.add_argument('--report')
    large(p)

    p = add('compare', cmd_compare, 'timed matched comparison of execution modes (pilot)')
    p.add_argument('--table', required=True)
    p.add_argument('--profile', choices=sorted(P.PROFILES), required=True)
    p.add_argument('--order', choices=('ascending', 'permutation'), required=True)
    p.add_argument('--key', type=int_auto)
    p.add_argument('--start', type=int, required=True)
    p.add_argument('--count', type=int, required=True)
    p.add_argument('--modes', default='local,adaptive')
    p.add_argument('--flags', action='append', default=[], help='comma-separated flag set to compare (repeatable)')
    p.add_argument('--pairs', type=int, default=3)
    p.add_argument('--workers', type=int, action='append', required=True)
    p.add_argument('--batch', type=int, default=8192)
    p.add_argument('--report')
    large(p)

    from . import arms, campaign, siblings
    siblings.add_parser(add, work, large)
    campaign.add_parser(sub, add, work, large)
    arms.add_parser(sub, add, work, large)
    p = add('dashboard', cmd_dashboard, 'loopback dashboard for clustering runs (separate port, no startup jobs)')
    p.add_argument('--port', type=int, default=3077)
    return ap


def main(argv=None):
    args = parser().parse_args(argv)
    try:
        return args.fn(args) or 0
    except (runs.RunError, guard.IsolationError, ValueError, RuntimeError) as exc:
        print(f'error: {exc}', file=sys.stderr)
        return 2
