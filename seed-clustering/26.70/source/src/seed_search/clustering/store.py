"""Raw scan: versioned raw.sqlite, ordered replay, atomic prefix commits, resume and export.

The database is authoritative. Each commit atomically stores a contiguous prefix: evidence for
actual insertions, ordered events, current membership, the 100 lowest control hashes, counters
and the cursor. Physical batch and timing metadata live in `commits` and never enter digests.
"""
import json
from concurrent.futures import ThreadPoolExecutor
import math
import shutil
import sqlite3
from pathlib import Path
import time

import numpy as np

from . import boards as B, calibrate, guard, native as N, policy as P, runs, sampling as S

SCHEMA = 'clustering-raw-v1'
EXPORT_VERSION = 'clustering-raw-selection-v1'
COMMIT_SECONDS, COMMIT_BYTES, COMMIT_INPUTS = 2.0, 64 << 20, 65536
MAX_BATCH = 8192
GUARD_SECONDS = 30.0
EVIDENCE_BYTES = 4096

DDL = '''
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE evidence (ref INTEGER PRIMARY KEY, board TEXT NOT NULL, idx INTEGER NOT NULL, low32 INTEGER NOT NULL,
                       entry TEXT NOT NULL, data TEXT NOT NULL);
CREATE TABLE membership (board TEXT NOT NULL, ref INTEGER NOT NULL REFERENCES evidence(ref), PRIMARY KEY (board, ref));
CREATE TABLE events (seq INTEGER PRIMARY KEY, board TEXT NOT NULL, kind TEXT NOT NULL, idx INTEGER NOT NULL,
                     low32 INTEGER NOT NULL, old_ref INTEGER, new_ref INTEGER, deciding TEXT NOT NULL);
CREATE TABLE controls (hash TEXT PRIMARY KEY, low32 INTEGER NOT NULL, idx INTEGER NOT NULL);
CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
CREATE TABLE commits (seq INTEGER PRIMARY KEY, cursor_from INTEGER, cursor_to INTEGER, inputs INTEGER, evidence INTEGER,
                      events INTEGER, pending_bytes INTEGER, lag_seconds REAL, workers INTEGER, batch INTEGER, at TEXT);
'''
COUNTERS = ('inputs', 'proposals', 'insertions', 'families', 'regions', 'exact_centers', 'distance_centers')


class StoreError(RuntimeError):
    pass


def identity(ext, table, settings):
    fixture = bool(table.identity.get('test_only')) or settings['capacity'] != P.CAPACITY
    perm = settings['order'] == 'permutation'
    return {'schema': SCHEMA, 'policy': P.policy_identity(settings['profile']),
            'table': {'digest': table.digest, 'n': table.n, 'identity': table.identity},
            'sampling': {'order': settings['order'], 'permutation': S.PERMUTATION if perm else None,
                         'key': str(settings['key']) if perm else None,
                         'start': settings['start'], 'end': settings['end']},
            'control': {'algorithm': S.CONTROL_HASH, 'key': str(settings['control_key']),
                        'capacity': P.CONTROL_CAPACITY},
            'capacity': settings['capacity'], 'execution': {'mode': settings['mode'], 'flags': sorted(settings['flags'])},
            'native': ext.identity, 'fixture': fixture, 'production_eligible': not fixture}


AUTO_FLAGS = ('avx2', 'expl_first')      # fastest verified set here: stage1 LEDGER flag matrix (2026-12-17)


def resolve_flags(ext, mode, flags):
    """Effective native flags, recorded at creation and never changed afterwards. 'auto' (the CLI
    default) is AUTO_FLAGS without avx2 on CPUs or builds lacking it, and without the pruning flags
    in exhaustive mode; 'scalar' is the portable empty set. Explicit flags are taken as given."""
    flags = set(flags)
    if flags & {'auto', 'scalar'} and len(flags) > 1:
        raise StoreError('auto and scalar cannot be combined with other flags')
    if flags == {'auto'}:
        flags = set(AUTO_FLAGS) - ({'avx2'} if not ext.avx2_usable else set())
        if mode == 'exhaustive':
            flags -= {'region_skip', 'expl_first'}
    elif flags == {'scalar'}:
        flags = set()
    unknown = flags - set(N.FLAG_BITS)
    if unknown:
        raise StoreError(f'Unknown flag {sorted(unknown)[0]}')
    if mode == 'exhaustive' and flags & {'region_skip', 'expl_first'}:
        raise StoreError('Exhaustive mode refuses pruning flags')
    if 'avx2' in flags and not ext.avx2_usable:
        raise StoreError('avx2 was requested but this CPU or build cannot run it; use --flag scalar')
    return sorted(flags)


def disk_estimate(capacity, inputs):
    """Bytes for the expected number of record insertions into bounded top lists of random order."""
    ins = sum(c * (1 + math.log(inputs / c)) if inputs > c else inputs for c in capacity.values())
    return int(ins * 2 * EVIDENCE_BYTES + (16 << 20))


def connect(path, readonly=False):
    if readonly:
        conn = sqlite3.connect(Path(path).resolve().as_uri()+'?mode=ro', uri=True, isolation_level=None, timeout=10)
    else:
        conn = sqlite3.connect(path, isolation_level=None, timeout=10)
        conn.execute('PRAGMA journal_mode=WAL')
        conn.execute('PRAGMA synchronous=FULL')
    conn.execute('PRAGMA foreign_keys=ON')
    return conn


def meta(conn):
    return {k: v for k, v in conn.execute('SELECT key, value FROM meta')}


def load_settings(path):
    """Scan settings as recorded in run.json (capacity keys restored to board order)."""
    _, info = runs.open_run(path.name, 'raw-scan', root=path.parent)
    s = dict(info['settings'])
    s['capacity'] = {b: int(s['capacity'][b]) for b in P.BOARDS}
    s['key'] = None if s['key'] is None else int(s['key'])
    s['control_key'] = int(s['control_key'])
    return s


def table_for(table_run, root=runs.RUNS_ROOT, expect=None):
    path, info = runs.open_run(table_run, 'calibration', root=root)
    table = calibrate.load(path, expect_digest=expect)
    try:
        calibrate.check_provenance(table, info)
    except ValueError as exc:
        raise StoreError(f'{table_run}: {exc}') from None
    return table


# ------------------------------------------------------------------------------------------
def create(run_id, *, ext, table_run, profile, order, key, start, end, mode, flags=(), control_key,
           capacity=None, root=runs.RUNS_ROOT):
    if mode not in ('local', 'adaptive', 'exhaustive'):
        raise StoreError('Raw scans use local, adaptive or (explicitly) exhaustive mode')
    if not 0 <= start < end <= 1 << 32:
        raise StoreError('Scan range must satisfy 0 <= start < end <= 2^32')
    S.low32_range(order, start, start, key)
    table = table_for(table_run, root)
    if table.identity.get('profile') != profile:
        raise StoreError(f'Table {table_run} was calibrated for {table.identity.get("profile")}, not {profile}')
    capacity = dict(capacity or P.CAPACITY)
    if set(capacity) != set(P.BOARDS) or any(type(v) is not int or v < 1 for v in capacity.values()):
        raise StoreError('Capacity needs a positive integer for each of the six boards')
    if capacity != P.CAPACITY and not table.identity.get('test_only'):
        raise StoreError('Reduced capacities are allowed only with a test-only table')
    requested = sorted(flags)
    flags = resolve_flags(ext, mode, flags)
    settings = {'profile': profile, 'order': order, 'key': None if key is None else str(key), 'start': start, 'end': end,
                'mode': mode, 'flags': flags, 'requested_flags': requested, 'control_key': str(control_key),
                'capacity': capacity, 'table_run': table_run}
    need = disk_estimate(capacity, end - start)
    where = runs.check_root(root)
    free = shutil.disk_usage(where if where.exists() else where.parent).free
    if free < 2 * need:
        raise StoreError(f'Insufficient disk: need about {need} bytes (x2 margin), {free} free')
    ident = identity(ext, table, {**settings, 'key': key, 'control_key': control_key})
    path = runs.create(run_id, 'raw-scan', fixture=ident['fixture'], root=root,
                       extra={'settings': settings, 'identity_digest': P.digest(ident)})
    conn = connect(path / 'raw.sqlite')
    with conn:
        conn.executescript(DDL)
    conn.execute('BEGIN IMMEDIATE')
    conn.executemany('INSERT INTO meta VALUES (?, ?)', [
        ('schema', SCHEMA), ('identity', P.canonical(ident)), ('identity_digest', P.digest(ident)),
        ('status', 'incomplete'), ('status_reason', 'created'), ('cursor', str(start)), ('max_commit_lag', '0')])
    conn.executemany('INSERT INTO counters VALUES (?, 0)', [(c,) for c in COUNTERS])
    conn.execute('COMMIT')
    conn.close()
    return path


class Scan:
    """One writer over one raw-scan run. Use as a context manager (holds the writer lock)."""

    def __init__(self, path, ext, *, hook=None):
        self.path, self.ext, self.hook = path, ext, hook or (lambda name: None)
        self.settings = load_settings(path)
        self.table = table_for(self.settings['table_run'], path.parent)
        self.identity = identity(ext, self.table, self.settings)
        self.conn, self.broken = None, False
        self._lock = runs.writer_lock(path)

    def __enter__(self):
        self._lock.__enter__()
        try:
            self.conn = connect(self.path / 'raw.sqlite')
            m = meta(self.conn)
            if m.get('schema') != SCHEMA:
                raise StoreError(f'{self.path.name}: unsupported schema {m.get("schema")}')
            if m.get('identity_digest') != P.digest(self.identity) or m['identity'] != P.canonical(self.identity):
                stored = json.loads(m.get('identity', '{}'))
                diff = sorted(k for k in set(stored) | set(self.identity)
                              if P.canonical(stored.get(k)) != P.canonical(self.identity.get(k)))
                raise StoreError(f'{self.path.name}: incompatible identity (differs in {", ".join(diff)}); '
                                 'a policy, table, build or sampling change needs a new run')
            if 'avx2' in self.settings['flags'] and not self.ext.avx2_usable:
                raise StoreError(f'{self.path.name} was created with avx2, which this CPU or build cannot run; '
                                 'its execution identity is fixed, so continue it on an AVX2 machine')
            self.ctx = self.ext.context(self.settings['profile'], self.table)
            self.evidence = B.Evidence(self.ctx)
            self._load()
        except BaseException:
            if self.conn:
                self.conn.close()
            self._lock.__exit__(None, None, None)
            raise
        return self

    def __exit__(self, *exc):
        self.conn.close()
        self._lock.__exit__(*exc)

    # -- state ------------------------------------------------------------------------------
    def _load(self):
        state = verify(self.conn, self.settings, self.table)
        self.cursor = state['cursor']
        self.boards = state['boards']
        self.controls = state['controls']
        self.counters = state['counters']
        self.replay = B.Replay(self.boards, state['next_ref'], state['next_seq'], self.evidence)
        self.committed_snapshot = B.snapshot(self.boards)
        self._pending()

    def _pending(self):
        self.p_evidence, self.p_events = [], []
        self.p_from, self.p_inputs, self.p_bytes, self.p_since = self.cursor, 0, 0, None

    def set_status(self, status, reason):
        self.conn.execute('BEGIN IMMEDIATE')
        self.conn.executemany('INSERT OR REPLACE INTO meta VALUES (?, ?)', [('status', status), ('status_reason', reason)])
        self.conn.execute('COMMIT')

    # -- processing ---------------------------------------------------------------------------
    def native(self, a, b, workers, snap):
        """Native proposals for [a, b). snap: any committed snapshot at or before the replay of [a, b)
        (cutoffs only rise, so an older one prunes less but never wrongly)."""
        s = self.settings
        low = S.low32_range(s['order'], a, b, s['key'])
        idx = np.arange(a, b, dtype=np.uint64)
        rows, status = self.ctx.batch(low, idx, mode=s['mode'], flags=s['flags'],
                                      snapshot=snap if s['mode'] == 'adaptive' else None, threads=workers)
        return a, b, low, idx, rows, status

    def process(self, a, b, workers, done=None):
        if self.p_since is None:
            self.p_since = time.monotonic()
        if done is None:
            done = self.native(a, b, workers, self.committed_snapshot)
        if done[:2] != (a, b):
            raise StoreError('Prefetched batch does not match the cursor')
        s = self.settings
        _, _, low, idx, rows, status = done
        inserted, events = self.replay.offer(rows)
        for ref, entry, ev in inserted:
            ev_json = P.canonical(ev)
            self.p_evidence.append((ref, entry['board'], entry['index'], entry['low32'], P.canonical(entry), ev_json))
            self.p_bytes += len(ev_json) + 256
        self.p_events.extend(events)
        self.counters['insertions'] += len(inserted)
        h = S.control_hashes(s['control_key'], low)
        best = np.argsort(h, kind='stable')[:P.CONTROL_CAPACITY]
        merged = list(self.controls) + [(int(h[q]), int(low[q]), int(idx[q])) for q in best]
        self.controls = sorted(merged)[:P.CONTROL_CAPACITY]
        c = self.counters
        c['inputs'] += b - a
        c['proposals'] += len(rows)
        for name in ('families', 'regions', 'exact_centers', 'distance_centers'):
            c[name] += int(status[name].astype(np.uint64).sum())
        self.cursor = b
        self.p_inputs += b - a

    def due(self):
        return self.p_inputs and (self.p_inputs >= COMMIT_INPUTS or self.p_bytes >= COMMIT_BYTES or
                                  time.monotonic() - self.p_since >= COMMIT_SECONDS)

    def commit(self, workers, batch):
        if not self.p_inputs:
            return
        lag = time.monotonic() - self.p_since
        self.hook('before_commit')
        conn = self.conn
        conn.execute('BEGIN IMMEDIATE')
        try:
            conn.executemany('INSERT INTO evidence VALUES (?, ?, ?, ?, ?, ?)', self.p_evidence)
            conn.executemany('INSERT INTO events VALUES (?, ?, ?, ?, ?, ?, ?, ?)', self.p_events)
            conn.execute('DELETE FROM membership')
            conn.executemany('INSERT INTO membership VALUES (?, ?)',
                             [(name, r) for name, bd in self.boards.items() for r in bd.refs])
            conn.execute('DELETE FROM controls')
            conn.executemany('INSERT INTO controls VALUES (?, ?, ?)', [(f'{h:016x}', l, i) for h, l, i in self.controls])
            conn.executemany('UPDATE counters SET value = ? WHERE name = ?', [(v, k) for k, v in self.counters.items()])
            prev = float(meta(conn).get('max_commit_lag', 0))
            conn.executemany('INSERT OR REPLACE INTO meta VALUES (?, ?)', [
                ('cursor', str(self.cursor)), ('max_commit_lag', f'{max(prev, lag):.3f}')])
            conn.execute('INSERT INTO commits (cursor_from, cursor_to, inputs, evidence, events, pending_bytes, '
                         'lag_seconds, workers, batch, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                         (self.p_from, self.cursor, self.p_inputs, len(self.p_evidence), len(self.p_events), self.p_bytes,
                          lag, workers, batch, time.strftime('%Y-%m-%dT%H:%M:%S%z')))
            self.hook('inside_commit')
            conn.execute('COMMIT')
        except BaseException:
            conn.execute('ROLLBACK')
            raise
        self.committed_snapshot = B.snapshot(self.boards)
        self._pending()
        self.hook('after_commit')

    def run(self, *, workers, batch=MAX_BATCH, stop=lambda: False, limit=None):
        """Scan until the end, a pause request, stop() or the original job becoming active.
        Returns the final status. limit bounds the inputs processed in this call. After a failure
        the in-memory state is discarded: reopen the run to resume from the last commit."""
        if self.broken:
            raise StoreError('This scan failed; reopen the run to resume from its last commit')
        if not 1 <= batch <= MAX_BATCH:
            raise StoreError(f'Batch must be in [1, {MAX_BATCH}]')
        if not 1 <= workers <= 64:
            raise StoreError('Workers must be in [1, 64]')
        end = self.settings['end']
        runs.clear_pause(self.path)
        self.set_status('incomplete', f'scanning with {workers} workers')
        stop_at = end if limit is None else min(end, self.cursor + limit)
        last_guard, reason = time.monotonic(), None
        ahead = ThreadPoolExecutor(max_workers=1)   # the next native batch runs during this batch's replay
        pending = None
        try:
            while self.cursor < stop_at:
                if runs.pause_requested(self.path):
                    reason = 'pause requested'
                elif stop():
                    reason = 'stopped by signal'
                elif time.monotonic() - last_guard >= GUARD_SECONDS:
                    last_guard = time.monotonic()
                    if guard.original_activity()['state'] != 'idle':
                        reason = 'yielded: original search is active'
                if reason:
                    break
                a, b = self.cursor, min(self.cursor + batch, stop_at)
                done = pending.result() if pending is not None else self.native(a, b, workers, self.committed_snapshot)
                pending = ahead.submit(self.native, b, min(b + batch, stop_at), workers,
                                       self.committed_snapshot) if b < stop_at else None
                self.process(a, b, workers, done)
                if self.due():
                    self.commit(workers, batch)
            self.commit(workers, batch)
        except BaseException as exc:
            self.broken = True
            try:
                self.set_status('failed', f'{type(exc).__name__}: {exc}'[:500])
            except sqlite3.Error:
                pass
            raise
        finally:
            ahead.shutdown(wait=True, cancel_futures=True)   # a prefetched batch past a stop is discarded
        if self.cursor == end:
            verify(self.conn, self.settings, self.table)
            self.set_status('complete', 'verified end coverage')
            return 'complete'
        self.set_status('paused', reason or 'input limit for this invocation reached')
        return 'paused'


def verify(conn, settings, table, *, deep=None):
    """Rebuild the boards from evidence and replay the ordered events; check every evidence record
    against its entry, scheduled index, the policy and the table (from the stored witness), every
    event's index/low32 against the entry it inserts, membership, leaders, cutoffs, controls,
    counters, commits and cursor. deep: an Evidence builder; each record is then regenerated from
    vendor positions and the oracle and must equal the stored record. Raises StoreError."""
    m = meta(conn)
    cursor = int(m['cursor'])
    start, end = settings['start'], settings['end']
    counters = {k: v for k, v in conn.execute('SELECT name, value FROM counters')}
    if not start <= cursor <= end or counters.get('inputs') != cursor - start:
        raise StoreError('Cursor and input counter disagree with the scan range')
    spans = conn.execute('SELECT cursor_from, cursor_to, inputs FROM commits ORDER BY seq').fetchall()
    edges = [start] + [b for _, b, _ in spans]
    if [a for a, _, _ in spans] != edges[:-1] or edges[-1] != cursor or any(b - a != n or n <= 0 for a, b, n in spans):
        raise StoreError('Commit records do not tile the committed prefix')
    tgt = P.targets(settings['profile'])
    entries, rows = {}, []
    for ref, board, idx, low32, e, d in conn.execute('SELECT ref, board, idx, low32, entry, data FROM evidence ORDER BY ref'):
        e, d = _entry(e), json.loads(d)
        if not start <= e['index'] < cursor or (e['board'], e['index'], e['low32']) != (board, idx, low32):
            raise StoreError(f'Evidence {ref} lies outside the committed prefix or disagrees with its columns')
        try:
            B.check_record(e, d, table, tgt)
        except (ValueError, KeyError, TypeError) as exc:
            raise StoreError(f'Evidence {ref}: {exc}') from None
        entries[ref] = (board, e)
        rows.append((ref, e, d))
    if entries:
        idx = [e['index'] for _, e in entries.values()]
        lows = S.low32_at(settings['order'], idx, settings['key'])
        bad = [ref for ref, l in zip(entries, lows.tolist()) if l != entries[ref][1]['low32']]
        if bad:
            raise StoreError(f'Evidence {bad[0]}: low32 is not the one scheduled at its index')
    if counters.get('insertions') != len(entries):
        raise StoreError('Insertion counter disagrees with the stored evidence')
    boards = B.new_boards(settings['capacity'])
    seq_expected, pending, current, inserted = 1, [], None, set()
    for seq, board, kind, idx, low32, old, new, why in conn.execute('SELECT * FROM events ORDER BY seq'):
        if seq != seq_expected:
            raise StoreError(f'Event sequence gap at {seq}')
        seq_expected += 1
        if kind == 'insert':
            if pending:
                raise StoreError(f'Event {seq}: insertion starts before the previous one ends')
            if new not in entries or entries[new][0] != board or new in inserted:
                raise StoreError(f'Event {seq} inserts unknown, misplaced or repeated evidence {new}')
            inserted.add(new)
            current = entries[new][1]
            replay = boards[board].insert(current, new)
            if replay[0]['old_ref'] != old:
                raise StoreError(f'Event {seq}: replay evicts {replay[0]["old_ref"]}, history says {old}')
            pending = [(r['kind'], r['old_ref'], r['new_ref'], r['deciding']) for r in replay]
        if not pending or pending[0] != (kind, old, new, why) or current is None or board != current['board'] \
                or (idx, low32) != (current['index'], current['low32']):
            raise StoreError(f'Event {seq} ({kind}) disagrees with ordered replay or its inserted entry')
        pending.pop(0)
    if pending:
        raise StoreError('Event history ends inside an insertion')
    if inserted != set(entries):
        raise StoreError('Stored evidence that no event inserts')
    stored = {}
    for board, ref in conn.execute('SELECT board, ref FROM membership'):
        stored.setdefault(board, set()).add(ref)
    for name, bd in boards.items():
        if set(bd.refs) != stored.get(name, set()):
            raise StoreError(f'Membership of {name} disagrees with its event history')
    controls = [(int(h, 16), l, i) for h, l, i in conn.execute('SELECT hash, low32, idx FROM controls ORDER BY hash')]
    if len(controls) != min(P.CONTROL_CAPACITY, cursor - start) or any(not start <= i < cursor for _, _, i in controls):
        raise StoreError('Control sample disagrees with the committed prefix')
    key = settings['control_key']
    for h, l, i in controls:
        if S.control_hash(key, l) != h or int(S.low32_at(settings['order'], [i], settings['key'])[0]) != l:
            raise StoreError(f'Control hash for low32 {l} does not verify')
    if deep is not None:
        for ref, e, d in rows:
            try:
                rebuilt = deep.build(e['board'], e)
            except RuntimeError as exc:
                raise StoreError(f'Evidence {ref}: {exc}') from None
            rebuilt = json.loads(P.canonical(rebuilt))
            if rebuilt != d:
                fields = sorted(k for k in set(rebuilt) | set(d) if rebuilt.get(k) != d.get(k))
                raise StoreError(f'Evidence {ref} differs from its regeneration in {", ".join(fields)}')
    next_ref = 1 + max(entries, default=0)
    return {'cursor': cursor, 'boards': boards, 'controls': controls, 'counters': counters,
            'next_ref': next_ref, 'next_seq': seq_expected, 'evidence': len(entries)}


# ------------------------------------------------------------------------------------------
def status(path):
    _, info = runs.open_run(path.name, 'raw-scan', root=path.parent)
    conn = connect(path / 'raw.sqlite', readonly=True)
    try:
        m = meta(conn)
        counters = {k: v for k, v in conn.execute('SELECT name, value FROM counters')}
        last = conn.execute('SELECT cursor_to, workers, batch, at FROM commits ORDER BY seq DESC LIMIT 1').fetchone()
        rate = conn.execute('SELECT COUNT(*), MIN(at), MAX(at), SUM(inputs) FROM commits').fetchone()
        sizes = dict(conn.execute('SELECT board, COUNT(*) FROM membership GROUP BY board').fetchall())
    finally:
        conn.close()
    s = info['settings']
    writer = runs.lock_held(path)
    note = m['status']
    if note == 'incomplete' and not writer:
        note = 'incomplete (no writer: interrupted; resume to continue)'
    return {'run': path.name, 'kind': 'raw-scan', 'status': m['status'], 'status_note': note, 'reason': m.get('status_reason'),
            'writer_active': writer, 'pause_requested': runs.pause_requested(path),
            'fixture': info['fixture'], 'production_eligible': info['production_eligible'],
            'identity_digest': m['identity_digest'], 'profile': s['profile'], 'mode': s['mode'],
            'execution': {'requested_flags': s.get('requested_flags', s['flags']), 'effective_flags': s['flags']},
            'range': [s['start'], s['end']], 'cursor': int(m['cursor']),
            'coverage': (int(m['cursor']) - s['start']) / (s['end'] - s['start']), 'counters': counters,
            'board_sizes': {b: sizes.get(b, 0) for b in P.BOARDS}, 'capacity': s['capacity'],
            'max_commit_lag_seconds': float(m.get('max_commit_lag', 0)),
            'last_commit': None if last is None else {'cursor': last[0], 'workers': last[1], 'batch': last[2], 'at': last[3]},
            'commits': rate[0]}


def history(path, board=None, kinds=None, limit=200):
    conn = connect(path / 'raw.sqlite', readonly=True)
    try:
        q = 'SELECT seq, board, kind, idx, low32, old_ref, new_ref, deciding FROM events'
        cond, args = [], []
        if board:
            cond.append('board = ?')
            args.append(board)
        if kinds:
            cond.append(f'kind IN ({",".join("?" * len(kinds))})')
            args.extend(kinds)
        if cond:
            q += ' WHERE ' + ' AND '.join(cond)
        q += ' ORDER BY seq DESC LIMIT ?'
        rows = conn.execute(q, args + [limit]).fetchall()
    finally:
        conn.close()
    names = ('seq', 'board', 'kind', 'index', 'low32', 'old_ref', 'new_ref', 'deciding')
    return [dict(zip(names, r)) for r in reversed(rows)]


def export(path, ext):
    """Publish raw-selection.json by atomic replacement, rebuilt from SQLite; controls are
    resolved here in control mode and verified against the oracle."""
    settings = load_settings(path)
    table = table_for(settings['table_run'], path.parent)
    ident = identity(ext, table, settings)
    conn = connect(path / 'raw.sqlite', readonly=True)
    try:
        conn.execute('BEGIN')
        m = meta(conn)
        if m['identity_digest'] != P.digest(ident):
            raise StoreError('Run identity differs from the current build, table or settings; refusing export')
        state = verify(conn, settings, table)
        data = {ref: json.loads(d) for ref, d in conn.execute('SELECT ref, data FROM evidence')}
        conn.execute('COMMIT')
    finally:
        conn.close()
    boards = {}
    for name, bd in state['boards'].items():
        boards[name] = [dict(data[ref], rank=rank + 1, ref=ref) for rank, ref in enumerate(bd.refs)]
    ctx = ext.context(settings['profile'], table)
    evidence = B.Evidence(ctx)
    controls = []
    if state['controls']:
        lows = [l for _, l, _ in state['controls']]
        rows, _ = ctx.batch(lows, [i for _, _, i in state['controls']], mode='control')
        by_low = {int(r['low32']): N.proposal_entry(r) for r in rows}
        if set(by_low) != set(lows):
            raise StoreError('Control resolution did not return one entry per control layout')
        for h, l, i in state['controls']:
            controls.append({'hash': f'{h:016x}', **evidence.build('control', by_low[l])})
    complete = m['status'] == 'complete' and state['cursor'] == settings['end']
    diversity = diversity_report(boards)
    coverage = {'start': settings['start'], 'end': settings['end'], 'cursor': state['cursor'],
                'complete': complete}
    semantic = {'version': EXPORT_VERSION, 'policy': ident['policy'], 'table': table.digest,
                'sampling': ident['sampling'], 'control': ident['control'], 'capacity': settings['capacity'],
                'coverage': coverage, 'boards': boards, 'controls': controls}
    out = {'version': EXPORT_VERSION, 'run': path.name, 'status': m['status'], 'complete': complete,
           'fixture': ident['fixture'], 'production_eligible': ident['production_eligible'] and complete,
           'identity': ident, 'identity_digest': m['identity_digest'], 'coverage': coverage,
           'counters': state['counters'], 'boards': boards, 'controls': controls, 'diversity': diversity,
           'selection_digest': P.digest(semantic)}
    runs.atomic_write(path / 'raw-selection.json', json.dumps(out, sort_keys=True, indent=1) + '\n')
    return out


def diversity_report(boards):
    """Translated city groups (normalised in-window city patterns at the selected center), distinct
    low32s, group sizes and overlap across lists. A shared pattern says nothing about terrain."""
    out = {'boards': {}, 'overlap': {}}
    members = {b: {e['low32'] for e in entries} for b, entries in boards.items()}
    for b, entries in boards.items():
        groups = {}
        for e in entries:
            if e['city_pattern_size']:
                groups.setdefault(e['city_pattern'], []).append(e['low32'])
        sizes = sorted((len(v) for v in groups.values()), reverse=True)
        out['boards'][b] = {'entries': len(entries), 'distinct_low32': len(members[b]), 'city_groups': len(groups),
                            'largest_group': sizes[0] if sizes else 0, 'repeated_groups': sum(s > 1 for s in sizes)}
    names = list(boards)
    for i, a in enumerate(names):
        for b in names[i + 1:]:
            out['overlap'][f'{a}/{b}'] = len(members[a] & members[b])
    return out


def _entry(text):
    e = json.loads(text)
    e['alloc'] = tuple(e['alloc'])
    if 'keys' in e:
        e['keys'], e['twice'] = tuple(e['keys']), tuple(e['twice'])
    return e


def _semantic(out):
    return {'version': out.get('version'), 'policy': out['identity']['policy'], 'table': out['identity']['table']['digest'],
            'sampling': out['identity']['sampling'], 'control': out['identity']['control'],
            'capacity': out['identity']['capacity'], 'coverage': out['coverage'], 'boards': out['boards'],
            'controls': out['controls']}


def read_export(path, *, require_complete=False, allow_fixture=True):
    """Load raw-selection.json and accept it only as the canonical selection of this run's database.
    Completion, fixture status and eligibility are derived from the database, run.json and the
    calibration run, never taken from the export; boards are compared with the stored membership
    (no history replay: the scan verified its history when it committed and completed)."""
    name = path.name

    def refuse(why):
        raise StoreError(f'{name}: raw-selection.json refused: {why}; rebuild with export')
    try:
        out = json.loads((path / 'raw-selection.json').read_text())
        semantic = _semantic(out)
    except (FileNotFoundError, json.JSONDecodeError, KeyError, TypeError) as exc:
        raise StoreError(f'{name}: no valid raw-selection.json ({exc.__class__.__name__}); run export') from None
    if out.get('version') != EXPORT_VERSION or P.digest(semantic) != out.get('selection_digest'):
        refuse('selection digest')
    _, info = runs.open_run(name, 'raw-scan', root=path.parent)
    settings = load_settings(path)
    conn = connect(path / 'raw.sqlite', readonly=True)
    try:
        conn.execute('BEGIN')
        m = meta(conn)
        counters = {k: v for k, v in conn.execute('SELECT name, value FROM counters')}
        members = {}
        for board, ref, e, d in conn.execute('SELECT m.board, m.ref, e.entry, e.data FROM membership m '
                                             'JOIN evidence e ON e.ref = m.ref'):
            members.setdefault(board, []).append((ref, _entry(e), json.loads(d)))
        controls = conn.execute('SELECT hash, low32, idx FROM controls ORDER BY hash').fetchall()
        conn.execute('COMMIT')
    finally:
        conn.close()
    ident = json.loads(m['identity'])
    digest = P.digest(ident)
    if m.get('schema') != SCHEMA or digest != m['identity_digest'] or info.get('identity_digest') != digest:
        refuse('database identity, its digest and run.json disagree')
    if P.canonical(out.get('identity')) != m['identity'] or out.get('identity_digest') != digest or out.get('run') != name:
        refuse('identity or run differs from the database')
    sampling = ident['sampling']
    if (sampling['start'], sampling['end'], sampling['order']) != (settings['start'], settings['end'], settings['order']) \
            or ident['capacity'] != settings['capacity'] or ident['execution']['mode'] != settings['mode'] \
            or ident['execution']['flags'] != sorted(settings['flags']) or ident['control']['key'] != str(settings['control_key']):
        refuse('run settings differ from the identity')
    try:
        table = table_for(settings['table_run'], path.parent, expect=ident['table']['digest'])
    except (StoreError, ValueError, runs.RunError, FileNotFoundError) as exc:
        refuse(f'calibration provenance ({exc})')
    if P.canonical(table.identity) != P.canonical(ident['table']['identity']) or table.n != ident['table']['n']:
        refuse('calibration metadata disagrees with the table the scan was built on')
    fixture = bool(table.identity.get('test_only')) or settings['capacity'] != P.CAPACITY
    if (ident['fixture'], ident['production_eligible'], info.get('fixture'), info.get('production_eligible')) != \
            (fixture, not fixture, fixture, not fixture):
        refuse('fixture classification differs from its derivation')
    cursor = int(m['cursor'])
    complete = m['status'] == 'complete' and cursor == settings['end']
    coverage = {'start': settings['start'], 'end': settings['end'], 'cursor': cursor, 'complete': complete}
    if out.get('coverage') != coverage or out.get('complete') is not complete or out.get('status') != m['status']:
        refuse('coverage or completion differs from the database')
    if out.get('fixture') is not fixture or out.get('production_eligible') is not (not fixture and complete):
        refuse('fixture or production eligibility differs from its derivation')
    if out.get('counters') != counters:
        refuse('counters differ from the database')
    boards = {b: [dict(d, rank=rank + 1, ref=ref) for rank, (ref, _, d) in
                  enumerate(sorted(members.get(b, []), key=lambda t: B.order(b, t[1])))] for b in P.BOARDS}
    if P.canonical(boards) != P.canonical(out['boards']):
        refuse('board membership differs from the database')
    if [(c['hash'], c['low32'], c['index']) for c in out['controls']] != [tuple(c) for c in controls]:
        refuse('control sample differs from the database')
    if require_complete and not complete:
        raise StoreError(f'{name}: selection is incomplete')
    if not allow_fixture and fixture:
        raise StoreError(f'{name}: fixture selections are not production-eligible')
    return out
