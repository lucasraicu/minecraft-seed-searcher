"""Derived learning.sqlite store, idempotent campaign reconciliation, timing windows and space forecast."""
from contextlib import closing
import json
import os
import shutil
import sqlite3
import time
from pathlib import Path

from . import campaign as C, policy as P, rank_inventory as RI, store

LEARNING_SCHEMA = 'clustering-learning-v1'
SPACE_TARGET_BYTES_PER_FAMILY = 1024

LEARNING_DDL = '''
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE campaigns (
    campaign_id TEXT PRIMARY KEY,
    run_path TEXT NOT NULL,
    identity_digest TEXT NOT NULL,
    phase TEXT NOT NULL,
    arm TEXT NOT NULL,
    model_version TEXT NOT NULL,
    last_reconciled_seq INTEGER NOT NULL,
    status TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE family_units (
    campaign_id TEXT NOT NULL,
    unit_pos INTEGER NOT NULL,
    stage TEXT NOT NULL,
    low32 INTEGER,
    assignment TEXT NOT NULL,
    model_version TEXT NOT NULL,
    rank INTEGER,
    rank_scope TEXT NOT NULL,
    score_components TEXT,
    counts_at_center TEXT,
    depth INTEGER NOT NULL,
    committed_start INTEGER NOT NULL,
    committed_end INTEGER NOT NULL,
    cpu_seconds REAL,
    cpu_attributable INTEGER NOT NULL,
    qualifiers INTEGER NOT NULL,
    best_seed TEXT,
    best_score INTEGER,
    coordinates TEXT,
    n500 INTEGER NOT NULL,
    n550 INTEGER NOT NULL,
    n600 INTEGER NOT NULL,
    n650 INTEGER NOT NULL,
    n700 INTEGER NOT NULL,
    n766 INTEGER NOT NULL,
    dropped INTEGER NOT NULL,
    eligibility INTEGER NOT NULL,
    inclusion_prob REAL,
    joint_prob REAL,
    status TEXT NOT NULL,
    PRIMARY KEY (campaign_id, unit_pos, stage)
);
CREATE TABLE receipt_reconciliations (
    campaign_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    stage TEXT NOT NULL,
    unit_pos INTEGER NOT NULL,
    start_ord INTEGER NOT NULL,
    end_ord INTEGER NOT NULL,
    digest TEXT NOT NULL,
    cpu_window_id TEXT,
    PRIMARY KEY (campaign_id, seq)
);
CREATE TABLE timing_windows (
    window_id TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL,
    stage TEXT NOT NULL,
    stratum TEXT NOT NULL,
    policy_member TEXT NOT NULL,
    unit_pos INTEGER,
    start_ts REAL NOT NULL,
    end_ts REAL NOT NULL,
    wall_seconds REAL NOT NULL,
    cpu_seconds REAL NOT NULL,
    is_shared INTEGER NOT NULL,
    notes TEXT
);
CREATE TABLE archive_imports (
    archive_id TEXT PRIMARY KEY,
    source_digest TEXT NOT NULL,
    coverage_known INTEGER NOT NULL,
    results_known INTEGER NOT NULL,
    families INTEGER NOT NULL,
    scheduled_seeds INTEGER NOT NULL,
    cpu_seconds REAL,
    n500 INTEGER,
    n550 INTEGER,
    n600 INTEGER,
    n650 INTEGER,
    n700 INTEGER,
    n766 INTEGER,
    imported_at TEXT NOT NULL
);
'''


class LearningError(RuntimeError):
    pass


def open_learning_db(db_path, *, scan_manifest_digest=None):
    """Open or initialize learning.sqlite outside runs/ and verify schema and scan_manifest_digest."""
    db_path = Path(db_path)
    RI.check_ranked_root(db_path.parent)
    exists = db_path.exists()
    conn = store.connect(db_path)
    if not exists or conn.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='meta'").fetchone()[0] == 0:
        conn.executescript(LEARNING_DDL)
        conn.execute('BEGIN IMMEDIATE')
        conn.executemany('INSERT INTO meta VALUES (?, ?)', [
            ('schema', LEARNING_SCHEMA),
            ('scan_manifest_digest', scan_manifest_digest or ''),
        ])
        conn.execute('COMMIT')
        return conn
    m = {k: v for k, v in conn.execute('SELECT key, value FROM meta')}
    if m.get('schema') != LEARNING_SCHEMA:
        conn.close()
        raise LearningError(f'Unsupported learning schema {m.get("schema")!r}')
    if scan_manifest_digest is not None and m.get('scan_manifest_digest') != scan_manifest_digest:
        conn.close()
        raise LearningError('scan_manifest_digest mismatch in learning.sqlite')
    return conn


def _timing_records(timing_log):
    """Load timing records from a JSONL path or an iterable of dicts."""
    if timing_log is None:
        return []
    if isinstance(timing_log, (str, Path)):
        p = Path(timing_log)
        if not p.is_file():
            return []
        return [json.loads(line) for line in p.read_text().splitlines() if line.strip()]
    return list(timing_log)


def _check_non_overlapping_windows(windows):
    """Verify CPU timing windows do not overlap in wall time within the same process/session."""
    by_pid = {}
    for w in windows:
        pid = w.get('pid', 0)
        by_pid.setdefault(pid, []).append(w)
    for pid, grp in by_pid.items():
        ordered = sorted(grp, key=lambda x: (float(x['start_ts']), float(x['end_ts'])))
        prev_end = None
        for w in ordered:
            s, e = float(w['start_ts']), float(w['end_ts'])
            if e < s or float(w['cpu_seconds']) < 0.0:
                raise LearningError(f'Invalid timing window {w.get("window_id")}')
            if prev_end is not None and s < prev_end - 1e-6:
                raise LearningError(f'Overlapping CPU timing windows detected for pid {pid}: {w.get("window_id")}')
            prev_end = e


def reconcile_campaign(
    learning_db_path,
    campaign_path,
    *,
    phase,
    arm,
    stage,
    model_version,
    scan_manifest_digest,
    unit_metadata=None,
    timing_log=None,
    hook=None,
):
    """Idempotently reconcile committed receipts and timing windows from authoritative campaign.sqlite
    into derived learning.sqlite.

    Leaves unattributable per-family CPU as SQL NULL when shared OpenMP windows cover multiple units.
    Rejects mismatched campaign identities and flags missing timing samples.
    """
    campaign_path = Path(campaign_path)
    unit_metadata = unit_metadata or {}
    hook = hook or (lambda name: None)

    with closing(C.connect(campaign_path / 'campaign.sqlite', readonly=True)) as camp:
        m = C.meta(camp)
        ident = json.loads(m['identity'])
        if P.digest(ident) != m.get('identity_digest'):
            raise LearningError(f'{campaign_path.name}: campaign identity digest corrupt')
        ident_digest = m['identity_digest']
        camp_status = m['status']

        units = {
            pos: {'low32': low32, 'offset': offset, 'stride': stride, 'labels': json.loads(labels)}
            for pos, _kind, low32, offset, stride, _rk, labels in camp.execute(
                'SELECT pos, kind, low32, offset, stride, run_key, labels FROM units ORDER BY pos'
            )
        }
        rounds = camp.execute('SELECT round, start, end, cohort, decision FROM rounds ORDER BY round').fetchall()
        round_bounds = {r: (a, b) for r, a, b, _, _ in rounds}
        dropped_positions = set()
        for r, _a, _b, cohort_json, decision_json in rounds:
            if decision_json is not None:
                dec = json.loads(decision_json)
                if dec.get('promoted') is not None:
                    promoted = set(dec['promoted'])
                    dropped_positions.update(set(json.loads(cohort_json)) - promoted)

        receipts = camp.execute(
            'SELECT seq, round, pos, start, end, digest FROM receipts ORDER BY seq'
        ).fetchall()

        results_by_pos = {}
        for seed_str, pos, ordinal, rnd, score, _rk_json, rec_blob in camp.execute(
            'SELECT seed, pos, ordinal, round, score, ranking, record FROM results ORDER BY score DESC, seed'
        ):
            rec = C._unpack(rec_blob)
            a0 = (rec.get('anchors') or [{}])[0]
            results_by_pos.setdefault(pos, []).append({
                'seed': seed_str,
                'score': int(score),
                'center': a0.get('evaluation_center'),
            })

    windows = [w for w in _timing_records(timing_log) if w.get('campaign_id') in (None, campaign_path.name)]
    _check_non_overlapping_windows(windows)

    conn = open_learning_db(learning_db_path, scan_manifest_digest=scan_manifest_digest)
    try:
        conn.execute('BEGIN IMMEDIATE')
        try:
            existing = conn.execute(
                'SELECT identity_digest, last_reconciled_seq FROM campaigns WHERE campaign_id = ?',
                (campaign_path.name,),
            ).fetchone()
            if existing is not None:
                if existing[0] != ident_digest:
                    raise LearningError(f'{campaign_path.name}: identity mismatch on restart ({existing[0]} != {ident_digest})')
                last_seq = int(existing[1])
            else:
                last_seq = 0

            new_receipts = [row for row in receipts if row[0] > last_seq]

            # Record timing windows idempotently (once per window_id).
            attr_cpu_by_pos = {}
            missing_timing_windows = 0
            window_ids_by_stage = {}
            for w in windows:
                wid = str(w['window_id'])
                conn.execute(
                    'INSERT OR IGNORE INTO timing_windows VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    (
                        wid,
                        campaign_path.name,
                        w.get('stage', stage),
                        w.get('stratum', arm),
                        w.get('policy_member', arm),
                        w.get('unit_pos'),
                        float(w['start_ts']),
                        float(w['end_ts']),
                        float(w['wall_seconds']),
                        float(w['cpu_seconds']),
                        1 if w.get('is_shared', True) else 0,
                        w.get('notes'),
                    ),
                )
                window_ids_by_stage.setdefault(w.get('stage', stage), []).append(wid)
                if not w.get('is_shared', True) and w.get('unit_pos') is not None:
                    pos_k = int(w['unit_pos'])
                    attr_cpu_by_pos[pos_k] = attr_cpu_by_pos.get(pos_k, 0.0) + float(w['cpu_seconds'])

            for seq, rnd, pos, a, b, digest in new_receipts:
                wids = window_ids_by_stage.get(stage, [])
                wid = wids[-1] if wids else None
                if wid is None:
                    missing_timing_windows += 1
                conn.execute(
                    'INSERT OR IGNORE INTO receipt_reconciliations VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                    (campaign_path.name, seq, stage, pos, a, b, digest, wid),
                )

            # Recompute derived unit summary rows idempotently from authoritative committed receipts/results.
            unit_ranges = {}
            for _seq, rnd, pos, a, b, _digest in receipts:
                cur_s, cur_e = unit_ranges.get(pos, (a, a))
                unit_ranges[pos] = (min(cur_s, a), max(cur_e, b))

            total_planned_depth = sum(b - a for a, b in round_bounds.values())
            for pos, u in units.items():
                um = unit_metadata.get(pos) or unit_metadata.get(str(pos)) or {}
                lb = u['labels'][0] if u['labels'] and isinstance(u['labels'][0], dict) else {}
                assignment = um.get('assignment') or lb.get('stratum') or lb.get('arm') or arm
                if 'rank_scope' in um:
                    rank_scope = um['rank_scope']
                elif lb.get('stratum') == 'control' or lb.get('arm') == 'control':
                    rank_scope = 'control'
                elif str(lb.get('stratum', '')).startswith('band_'):
                    rank_scope = 'band'
                elif 'block_rank' in lb:
                    rank_scope = 'block'
                else:
                    rank_scope = 'unknown'
                rank_val = um['rank'] if 'rank' in um else lb.get('orig_rank', lb.get('block_rank', lb.get('rank')))
                inc_prob = um['inclusion_prob'] if 'inclusion_prob' in um else lb.get('inclusion_prob')
                jnt_prob = um['joint_prob'] if 'joint_prob' in um else lb.get('joint_prob')
                c_start, c_end = unit_ranges.get(pos, (0, 0))
                res_list = results_by_pos.get(pos, [])
                scores = [r['score'] for r in res_list]
                best = res_list[0] if res_list else None
                cpu_val = attr_cpu_by_pos.get(pos)
                cpu_attr = 1 if cpu_val is not None else 0
                conn.execute(
                    'INSERT OR REPLACE INTO family_units VALUES '
                    '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    (
                        campaign_path.name,
                        pos,
                        stage,
                        u['low32'],
                        assignment,
                        model_version,
                        rank_val,
                        rank_scope,
                        json.dumps(um['score_components']) if 'score_components' in um else None,
                        json.dumps(um['counts_at_center']) if 'counts_at_center' in um else None,
                        total_planned_depth,
                        c_start,
                        c_end,
                        cpu_val,
                        cpu_attr,
                        len(res_list),
                        None if best is None else best['seed'],
                        None if best is None else best['score'],
                        None if best is None or best['center'] is None else json.dumps(best['center']),
                        sum(s >= 500 for s in scores),
                        sum(s >= 550 for s in scores),
                        sum(s >= 600 for s in scores),
                        sum(s >= 650 for s in scores),
                        sum(s >= 700 for s in scores),
                        sum(s >= 766 for s in scores),
                        1 if pos in dropped_positions else 0,
                        int(um.get('eligibility', 1)),
                        inc_prob,
                        jnt_prob,
                        camp_status,
                    ),
                )

            max_seq = receipts[-1][0] if receipts else last_seq
            conn.execute(
                'INSERT OR REPLACE INTO campaigns VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                (
                    campaign_path.name,
                    str(campaign_path),
                    ident_digest,
                    phase,
                    arm,
                    model_version,
                    max_seq,
                    camp_status,
                    time.strftime('%Y-%m-%dT%H:%M:%S%z'),
                ),
            )
            hook('inside_learning_commit')
            conn.execute('COMMIT')
        except BaseException:
            conn.execute('ROLLBACK')
            raise
    finally:
        conn.close()

    return {
        'campaign_id': campaign_path.name,
        'reconciled_new_receipts': len(new_receipts),
        'last_reconciled_seq': max_seq,
        'units_updated': len(units),
        'missing_timing_windows': missing_timing_windows,
    }


def import_archive_summary(learning_db_path, *, archive_id, source_digest, coverage_known, results_known,
                           families, scheduled_seeds, cpu_seconds=None, threshold_counts=None,
                           scan_manifest_digest=None):
    """Import archived summary only when coverage and results are known; keep missing fields NULL."""
    if not coverage_known or not results_known:
        raise LearningError('Archive import refused: coverage and results must both be known')
    tc = threshold_counts or {}
    conn = open_learning_db(learning_db_path, scan_manifest_digest=scan_manifest_digest)
    try:
        conn.execute('BEGIN IMMEDIATE')
        conn.execute(
            'INSERT OR REPLACE INTO archive_imports VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            (
                archive_id,
                source_digest,
                1,
                1,
                int(families),
                int(scheduled_seeds),
                None if cpu_seconds is None else float(cpu_seconds),
                tc.get(500),
                tc.get(550),
                tc.get(600),
                tc.get(650),
                tc.get(700),
                tc.get(766),
                time.strftime('%Y-%m-%dT%H:%M:%S%z'),
            ),
        )
        conn.execute('COMMIT')
    finally:
        conn.close()
    return {'archive_id': archive_id, 'imported': True}


def measure_footprint(learning_db_path):
    """Measure SQLite main DB + WAL + SHM footprint and rows."""
    p = Path(learning_db_path)
    total = 0
    files = {}
    for suffix in ('', '-wal', '-shm'):
        fp = Path(str(p) + suffix)
        sz = fp.stat().st_size if fp.is_file() else 0
        files[fp.name] = sz
        total += sz
    conn = open_learning_db(p)
    try:
        n_units = conn.execute('SELECT COUNT(*) FROM family_units').fetchone()[0]
    finally:
        conn.close()
    return {
        'total_bytes': total,
        'files': files,
        'family_unit_rows': n_units,
        'bytes_per_family_unit': (total / n_units) if n_units else None,
    }


def forecast_space(target_dir, families, *, bytes_per_family=SPACE_TARGET_BYTES_PER_FAMILY,
                   extra_payload_bytes=0, margin_factor=2.0):
    """Forecast stage SQLite + payload space before launching and refuse if free space is insufficient."""
    target_dir = Path(target_dir)
    probe = target_dir
    while not probe.exists():
        if probe.parent == probe:
            break
        probe = probe.parent
    free = shutil.disk_usage(probe).free
    db_est = int(families) * int(bytes_per_family) + (1 << 20)
    needed = int((db_est + int(extra_payload_bytes)) * margin_factor)
    if free < needed:
        raise LearningError(f'Insufficient disk space at {probe}: forecast {needed} bytes, {free} free')
    return {'free_bytes': free, 'estimated_db_bytes': db_est, 'needed_with_margin': needed, 'fits': True}
