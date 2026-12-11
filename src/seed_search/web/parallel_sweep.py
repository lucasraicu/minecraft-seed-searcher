"""Durable partition and local process supervisor for the web sweep."""
import argparse
from contextlib import ExitStack, closing, contextmanager
import fcntl
import hashlib
import json
import os
from pathlib import Path
import signal
import sqlite3
import subprocess
import sys
import time
from tempfile import NamedTemporaryFile
from uuid import uuid4

from seed_search.realm.leaderboard import ORDER_V2
from seed_search.realm.reserve import selection_policy
from seed_search.realm.resources import disk_policy, disk_status

MANIFEST = 'parallel-sweep.json'
LAUNCH_RECEIPT = 'parallel-launch.json'
WORKERS = 17
MODES = ('single', 'parallel')


def open_checkpoint(directory):
    path = directory / 'realm.sqlite'
    if directory.is_symlink() or path.is_symlink():
        raise ValueError('Sweep checkpoint must be owned by this run directory')
    return sqlite3.connect(path.as_uri() + '?mode=ro', uri=True, timeout=1)


def _checkpoint(db):
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='meta'").fetchone():
        return {}
    state = dict(db.execute(
        "SELECT key,value FROM meta WHERE key IN ('identity','completed_seeds','top_selection')"))
    return {k: json.loads(v) for k, v in state.items()}


def partition(first, end, batch):
    if end - first == 1:
        return [[first, end]]
    midpoint = first + ((end - first) // 2 // batch) * batch
    if midpoint == first:
        midpoint = first + (end - first) // 2
    return [[first, midpoint], [midpoint, end]]


def load(directory):
    path = directory / MANIFEST
    if path.is_symlink():
        raise ValueError('Invalid parallel sweep manifest path')
    if not path.exists():
        return None
    plan = json.loads(path.read_text())
    first, end, done, batch = (plan[k] for k in ('start', 'end', 'prefix', 'batch'))
    if (plan.get('version') != 1 or not all(type(x) is int for x in (first, end, done, batch))
            or not 0 <= first <= done < end <= 2**64 or not 1 <= batch <= 16384
            or (not plan['original'] and done != first)
            or plan['ranges'] != partition(done, end, batch)
            or type(plan['original']) is not bool):
        raise ValueError('Invalid saved parallel sweep partition')
    return plan


def _verify_ranges(db, first, end, completed, continuous):
    cursor = first
    total = 0
    for lo, hi in db.execute("SELECT start,end FROM ranges WHERE status='complete' ORDER BY start"):
        lo, hi = int(lo), int(hi)
        if not cursor <= lo < hi <= end or (continuous and lo != cursor):
            raise ValueError('Committed seed ranges overlap, extend beyond the assignment, or have a gap')
        total += hi-lo
        cursor = hi
    if total != completed:
        raise ValueError('Checkpoint coverage does not match its completed count')


def create(directory, *, first, count, completed, batch, cfg, build, original, native):
    """Freeze the untouched range only after checking the original commit boundary."""
    end = first + count
    boundary = first + completed
    if original:
        with closing(open_checkpoint(directory)) as db:
            db.execute('BEGIN')
            state = _checkpoint(db)
            if state.get('completed_seeds') != completed:
                raise ValueError('Original checkpoint advanced while preparing the split')
            _verify_ranges(db, first, boundary, completed, continuous=True)
            expected = selection_policy(cfg['search']['top_k'])
            if state.get('top_selection') != expected:
                raise ValueError('Parallel continuation requires the current complete reserve policy')
    plan = dict(version=1, start=first, end=end, prefix=boundary, original=original,
                batch=batch, config=cfg, build=str(build), ranges=partition(boundary, end, batch),
                extension_sha256=native['extension_sha256'], runtime_sha256=native.get('runtime_sha256'))
    with NamedTemporaryFile('w', dir=directory, delete=False) as stream:
        temporary = Path(stream.name)
        try:
            json.dump(plan, stream)
            stream.flush()
            os.fsync(stream.fileno())
            # Publish once. A concurrent dashboard cannot replace the partition.
            os.link(temporary, directory / MANIFEST)
        finally:
            temporary.unlink()
    return plan


def sources(directory, plan):
    if plan['original']:
        yield directory, (plan['start'], plan['end']), plan['prefix'] - plan['start']
    for i, span in enumerate(plan['ranges']):
        yield directory / f'half-{i+1}', span, None


def _validate_checkpoint(state, plan, span, prefix):
    identity = state.get('identity') or {}
    first, end = span
    completed = state.get('completed_seeds', 0)
    native = identity.get('native') or {}
    if (identity.get('start_index') != first or identity.get('count') != end-first
            or identity.get('config') != plan['config']
            or identity.get('native_build') != plan['build']
            or native.get('extension_sha256') != plan['extension_sha256']
            or native.get('runtime_sha256') != plan['runtime_sha256']
            or identity.get('retention', {}).get('mode') != 'survivors'
            or type(completed) is not int or not 0 <= completed <= end-first
            or (prefix is not None and completed != prefix)):
        raise ValueError('Checkpoints differ from the saved parallel sweep plan')
    return completed


def progress(directory, plan, *, verify_coverage=False):
    completed = count = 0
    for path, span, prefix in sources(directory, plan):
        if prefix is None and not (path / 'realm.sqlite').is_file():
            continue
        with closing(open_checkpoint(path)) as db:
            db.execute('BEGIN')
            state = _checkpoint(db)
            if not state and prefix is None:
                continue  # fresh SQLite file, before the initial transaction
            part = _validate_checkpoint(state, plan, span, prefix)
            if verify_coverage:
                end = span[0] + prefix if prefix is not None else span[1]
                _verify_ranges(db, span[0], end, part, continuous=prefix is not None or part == end-span[0])
            completed += part
            count += db.execute('SELECT count(*) FROM candidates').fetchone()[0]
    return completed, count


def leaderboard(directory, plan, *, view='primary', offset=0, limit=50):
    """Merge rank keys first and load detailed evidence for the requested page."""
    policy = selection_policy(plan['config']['search']['top_k'])
    capacity = policy['candidate_capacity']
    keyed = []
    with ExitStack() as opened:
        for path, span, prefix in sources(directory, plan):
            if prefix is None and not (path / 'realm.sqlite').is_file():
                continue
            db = opened.enter_context(closing(open_checkpoint(path)))
            db.execute('BEGIN')
            state = _checkpoint(db)
            if not state and prefix is None:
                continue
            _validate_checkpoint(state, plan, span, prefix)
            # This is the same total order as the v3 dashboard. At most one
            # record per seed can occupy a slot. Scan ranges are disjoint.
            seen = set()
            for seed, tier, score, misses, radial, origin, x, z, cid in db.execute(
                    'SELECT seed,ranking_tier,smart_score,unmet_requirements,radial_key,'
                    f'origin_distance_squared,eval_cx,eval_cz,id FROM candidate_leaderboard_view ORDER BY {ORDER_V2}'):
                if seed in seen:
                    continue
                seen.add(seed)
                keyed.append(((tier, -score, misses, radial, origin, x, z, cid), seed, db))
                if len(seen) == capacity:
                    break

        # The native permutation assigns every seed to exactly one of the ranges.
        # Defend against conflicting copies from externally modified checkpoints.
        ranked = []
        seen = set()
        for key, seed, db in sorted(keyed, key=lambda entry: entry[0]):
            if seed in seen:
                continue
            seen.add(seed)
            ranked.append((key, seed, db))
            if len(ranked) == capacity:
                break
        primary_count = min(policy['top_k'], len(ranked))
        reserve_count = len(ranked) - primary_count
        selected = ranked[:primary_count] if view == 'primary' else ranked[primary_count:]
        records = []
        for key, seed, db in selected[offset:offset+limit]:
            tier, negative_score, misses, _, _, _, _, cid = key
            (result,) = db.execute('SELECT result FROM candidates WHERE id=?', (cid,)).fetchone()
            records.append((seed, -negative_score, result, tier, misses))
    return policy, records, primary_count, reserve_count


def candidate_source(directory, plan, candidate_id):
    for path, span, prefix in sources(directory, plan):
        if prefix is None and not (path / 'realm.sqlite').is_file():
            continue
        with closing(open_checkpoint(path)) as db:
            db.execute('BEGIN')
            state = _checkpoint(db)
            if not state and prefix is None:
                continue
            _validate_checkpoint(state, plan, span, prefix)
            row = db.execute('SELECT result FROM candidates WHERE id=?', (candidate_id,)).fetchone()
            if row:
                return path, row[0]
    return None, None


@contextmanager
def ownership(directory, plan):
    # Share the original scanner's lock so the frozen prefix can't advance
    # while any child is scanning, even if the dashboard process restarts.
    with (directory / '.realm-scan.lock').open('a+') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise ValueError('Another scan owns the saved sweep') from exc
        progress(directory, plan, verify_coverage=True)
        yield lock


def _archive_uninitialized_half(path):
    # A stop can land after SQLite creates the file but before it commits the
    # initial identity. Resume requires that identity. Preserve the files and
    # retry the fresh assignment only if the abandoned database contains no rows.
    with (path / '.realm-scan.lock').open('a+') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise ValueError('Another process owns the unfinished scan half') from exc
        with closing(open_checkpoint(path)) as db:
            tables = [name for (name,) in db.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")]
            for name in tables:
                quoted = '"' + name.replace('"', '""') + '"'
                if db.execute(f'SELECT 1 FROM {quoted} LIMIT 1').fetchone():
                    raise ValueError('Scan half has checkpoint data but no valid identity')
        path.rename(path.with_name(f'.uninitialized-{path.name}-{uuid4().hex}'))


def _command(path, span, plan, policy, workers):
    start, end = span
    cmd = [sys.executable, '-m', 'seed_search']
    if (path / 'realm.sqlite').is_file():
        with closing(open_checkpoint(path)) as db:
            state = _checkpoint(db)
            if state and _validate_checkpoint(state, plan, span, None) == end-start:
                return None
        if state:
            cmd += ['resume', '--run', str(path)]
        else:
            _archive_uninitialized_half(path)
    if len(cmd) == 3:
        cfg = plan['config']
        cmd += ['--config', str(policy), 'scan', '--output', str(path),
                '--start-index', str(start), '--count', str(end-start),
                '--executor', 'native', '--retention', 'survivors',
                '--max-misses', str(cfg['search']['max_misses'])]
    return cmd + ['--native-build', plan['build'], '--native-threads', str(workers),
                  '--native-batch-size', str(plan['batch']), '--prediction-scale']


def supervise(directory, mode):
    plan = load(directory)
    if plan is None:
        raise ValueError('Parallel sweep plan is missing')
    parent = os.getppid()
    stopping = False

    def request_stop(*_):
        nonlocal stopping
        stopping = True

    signal.signal(signal.SIGINT, request_stop)
    signal.signal(signal.SIGTERM, request_stop)
    with ownership(directory, plan) as lock:
        limits = disk_policy(plan['config']['search'], retention='survivors')
        policy = directory / 'parallel-policy.json'
        # The immutable manifest is the authority for all fresh halves.
        policy.write_text(json.dumps(plan['config']))
        commands = [_command(path, span, plan, policy, WORKERS if mode == 'parallel' else 34)
                    for path, span, prefix in sources(directory, plan) if prefix is None]
        pending = [cmd for cmd in commands if cmd is not None]
        active = []
        next_disk_check = 0
        awake = None
        try:
            if sys.platform == 'darwin' and Path('/usr/bin/caffeinate').is_file():
                awake = subprocess.Popen(['/usr/bin/caffeinate', '-i', '-w', str(os.getpid())])
            while pending or active:
                if stopping or os.getppid() != parent:
                    return 130
                while pending and len(active) < (2 if mode == 'parallel' else 1):
                    active.append(subprocess.Popen(pending.pop(0), pass_fds=(lock.fileno(),)))
                for proc in active[:]:
                    code = proc.poll()
                    if code is not None:
                        active.remove(proc)
                        if code:
                            raise ValueError(f'Sweep half exited with status {code}')
                now = time.monotonic()
                if now >= next_disk_check:
                    disk_status(directory, limits)
                    next_disk_check = now + 5
                time.sleep(0.25)
        finally:
            for proc in active:
                if proc.poll() is None:
                    proc.send_signal(signal.SIGINT)
            deadline = time.monotonic() + 4
            for proc in active:
                try:
                    proc.wait(timeout=max(0, deadline-time.monotonic()))
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()
            if awake is not None and awake.poll() is None:
                awake.terminate()
                awake.wait()
        if progress(directory, plan, verify_coverage=True)[0] != plan['end']-plan['start']:
            raise ValueError('A sweep half exited before committing its assigned range')
    return 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--run', type=Path, required=True)
    parser.add_argument('--mode', choices=MODES, required=True)
    args = parser.parse_args()
    try:
        sys.exit(supervise(args.run.resolve(), args.mode))
    except (ValueError, OSError, sqlite3.Error, RuntimeError) as exc:
        sys.exit(str(exc))
