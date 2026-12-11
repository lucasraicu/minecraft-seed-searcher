"""Offline exhaustive center selection for the saved dynamic-v3 shortlist."""
from contextlib import closing
import hashlib
import json
from pathlib import Path
import sqlite3
import tempfile

from .blueprint import evaluate_dynamic_seed
from .capabilities import identity as computation_identity
from .config import dynamic_v3_policy, require_supported_policy, validate_config
from .leaderboard import order_for
from .reserve import selection_policy
from .store import LIMIT, canonical, semantic_identity
from .top_tracker import Top50Tracker, replay_committed


def _standalone_records(conn, meta, identity):
    pipeline = meta.get('native_pipeline') or {}
    if pipeline.get('error') is not None:
        raise ValueError('Native pipeline recorded an error. Resume the run before polishing finalists.')
    worker = meta.get('worker_statistics') or {}
    if pipeline.get('interrupted') or worker.get('interrupted') or worker.get('error') is not None:
        raise ValueError('Scan was interrupted or failed. Resume the run before polishing finalists.')
    if not identity:
        raise ValueError('Missing Realm checkpoint identity')

    bounds = meta.get('range')
    completed = meta.get('completed_seeds')
    incomplete = 'Incomplete scan coverage. Resume the run before polishing finalists.'
    if (not isinstance(bounds, list) or len(bounds) != 2 or any(type(i) is not int for i in bounds)
            or not 0 <= bounds[0] <= bounds[1] <= LIMIT
            or type(completed) is not int or completed != bounds[1] - bounds[0]):
        raise ValueError(incomplete)
    position, end = bounds
    if (identity.get('start_index', position) != position or
            identity.get('count', end - position) != end - position):
        raise ValueError(incomplete)
    for first, stop, status in conn.execute('SELECT start,end,status FROM ranges ORDER BY start'):
        stop = int(stop)
        if status != 'complete' or int(first) != position or not position < stop <= end:
            raise ValueError(incomplete)
        position = stop
    if position != end:
        raise ValueError(incomplete)

    saved = identity.get('top_selection')
    checkpoint_selection = meta.get('top_selection')
    if saved is not None and checkpoint_selection is not None and saved != checkpoint_selection:
        raise ValueError('Inconsistent saved candidate selection policy')
    if saved is None:
        saved = checkpoint_selection
    native = (identity.get('execution') == 'native' or identity.get('adapter') == 'owned-native-pipeline-v1'
              or saved is not None)
    if not native and 'top_k' not in pipeline:
        raise ValueError('Standalone polish requires a native scan with a saved leaderboard policy')
    if not pipeline:
        raise ValueError('Native pipeline completion was not recorded. Resume the run before polishing finalists.')
    if saved is not None:
        top_k = pipeline.get('top_k', saved.get('top_k'))
        selection = selection_policy(top_k, saved=saved)
    else:
        # Before reserves, a historical run retained one slot per winner.
        top_k = pipeline.get('top_k', identity['config']['search'].get('top_k', 50))
        selection = selection_policy(top_k, historical=True)
    capacity = min(100, selection['candidate_capacity'])
    if capacity == 0:
        return []
    tracker = Top50Tracker(capacity=capacity)
    replay_committed(tracker, conn)
    return tracker.top_records()


def _read_population(db, uri_options):
    with closing(sqlite3.connect(db.as_uri() + uri_options, uri=True)) as conn:
        conn.execute('BEGIN')
        rows = dict(conn.execute('SELECT key,value FROM meta'))
        revision = json.loads(rows.get('rescore_revision', 'null'))
        if revision and (revision.get('status') != 'complete' or revision.get('phase') != 'complete'):
            raise ValueError('Incomplete score revision. Resume rescore before polishing finalists.')
        if 'aggregate_contract' in rows:
            identities = [json.loads(row[0]) for row in conn.execute(
                'SELECT identity FROM merged_source_runs ORDER BY source_id')]
            if not identities:
                raise ValueError('Aggregate contains no source runs')
            policy = identities[0]['config']
            selection = identities[0].get('top_selection')
            signature = semantic_identity({'config': policy})
            if selection is None or any(semantic_identity({'config': i['config']}) != signature or
                                        i.get('top_selection') != selection for i in identities):
                raise ValueError('Aggregate selection policies differ')
            selection = selection_policy(selection['top_k'], saved=selection)
            capacity = min(100, selection['candidate_capacity'])
            effective = json.loads(rows.get('score_policy', 'null'))
            recorded_hash = json.loads(rows.get('compatibility', '{}')).get('score_revision_policy')
            if recorded_hash and (not effective or hashlib.sha256(canonical(effective).encode()).hexdigest() != recorded_hash):
                raise ValueError('Missing or inconsistent aggregate score policy')
            if effective:
                policy = effective
            if capacity == 0:
                return policy, identities, []
            records = []
            seen = set()
            for idx, seed, raw in conn.execute(
                    f'SELECT idx,seed,result FROM candidate_leaderboard_view ORDER BY {order_for(conn)}'):
                if len(records) >= capacity:
                    break
                if seed not in seen:
                    records.append(dict(index=int(idx), seed=seed, anchors=[json.loads(raw)]))
                    seen.add(seed)
        else:
            meta = {key: json.loads(value) for key, value in rows.items()}
            identity = meta.get('identity')
            records = _standalone_records(conn, meta, identity)
            identities = [identity]
            policy = identity['config']
            if revision or meta.get('score_policy') is not None:
                effective = meta.get('score_policy')
                if (not revision or not isinstance(effective, dict) or effective != revision.get('policy') or
                        not revision.get('id') or hashlib.sha256(canonical(effective).encode()).hexdigest() != revision.get('policy_sha256')):
                    raise ValueError('Inconsistent completed score revision')
                mixed = conn.execute('''SELECT 1 FROM candidates WHERE coalesce(json_extract(result,'$.baseline_score'),
                                json_extract(result,'$.baseline_score_observed')) IS NOT NULL
                                AND json_extract(result,'$.score_revision') IS NOT ? LIMIT 1''', (revision['id'],)).fetchone()
                if mixed:
                    raise ValueError('Mixed candidate score revisions. Rescore before polishing finalists.')
                policy = effective
        if len({str(r['seed']) for r in records}) != len(records):
            raise ValueError('Duplicate published seed')
        return policy, identities, records


def _file_version(db):
    stat = db.stat()
    return stat.st_dev, stat.st_ino, stat.st_mtime_ns, stat.st_ctime_ns, stat.st_size


def population(source):
    path = Path(source).resolve()
    db = path / 'realm.sqlite' if path.is_dir() else path
    wal = db.with_name(db.name + '-wal')
    version = _file_version(db)
    if not wal.exists():
        # Avoid creating SQLite sidecars for a closed checkpoint. If a writer
        # opened a WAL or checkpointed while we read, retry with SQLite locking.
        try:
            snapshot = _read_population(db, '?mode=ro&immutable=1')
        except (sqlite3.DatabaseError, ValueError):
            if not wal.exists() and _file_version(db) == version:
                raise
        else:
            if not wal.exists() and _file_version(db) == version:
                return snapshot
    return _read_population(db, '?mode=ro')


def polish(source, output):
    output = Path(output)
    if output.name != 'polished.json':
        raise ValueError('Output filename must be polished.json')
    cfg, identities, records = population(source)
    validate_config(cfg)
    if not dynamic_v3_policy(cfg):
        raise ValueError('Exhaustive polish requires dynamic v3')
    require_supported_policy(cfg, 'Exhaustive polish')
    tracker = Top50Tracker(capacity=100)
    for rank, raw in enumerate(records, 1):
        refined = evaluate_dynamic_seed(raw['index'], raw['seed'], cfg, short_circuit=False, center_grid_step=8)
        if not refined['anchors']:
            raise ValueError(f"Published seed {raw['seed']} has no eligible refined center")
        refined['raw_rank'] = rank
        original = raw['anchors'][0]
        refined['raw_center'] = original['evaluation_center']
        refined['raw_score'] = original['baseline_score_observed']
        refined['raw_radial_key'] = original['radial_key']
        tracker.observe(refined)
    result = dict(population='Winners plus reserves under the saved selection policy, limited to the first 100 distinct seeds',
                  source_identity=identities, computation_identity=computation_identity(), policy=cfg,
                  grid_step=8, records=tracker.top_records())
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile('w', dir=output.parent, delete=False) as temp:
        try:
            json.dump(result, temp)
            temp.close()
            Path(temp.name).replace(output)
        finally:
            Path(temp.name).unlink(missing_ok=True)
    return result
