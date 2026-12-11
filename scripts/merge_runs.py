"""Build a read-only aggregate leaderboard; original Realm runs remain authoritative."""
from __future__ import annotations

import argparse
from contextlib import ExitStack, closing
import hashlib
from itertools import chain, groupby
import json
import re
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'src'))
from seed_search.realm.config import dynamic_v3_policy, two_group_policy
from seed_search.realm.reserve import selection_policy
from seed_search.realm.leaderboard import install, order_for
from seed_search.realm.native_identity import portable_native_identity
from seed_search.realm.runner import _seed
from seed_search.realm.store import LIMIT, canonical, index_key, semantic_identity

CONTRACT = 'aggregate-leaderboard-v1'
SHA256 = re.compile(r'[0-9a-f]{64}')
SCHEMA_SCRIPT = '''
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS candidates(id TEXT PRIMARY KEY, idx TEXT NOT NULL,
    seed TEXT NOT NULL, qualification TEXT NOT NULL, result TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS variants(candidate_id TEXT NOT NULL, variant TEXT NOT NULL,
    center TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY(candidate_id,variant,center));
CREATE TABLE IF NOT EXISTS observations(id TEXT PRIMARY KEY, candidate_id TEXT, result TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS merged_source_runs(source_id TEXT PRIMARY KEY, identity TEXT NOT NULL, source_path TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ranges(source_id TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL,
    PRIMARY KEY(source_id,start));
CREATE TABLE IF NOT EXISTS provenance(table_name TEXT NOT NULL, record_key TEXT NOT NULL,
    source_id TEXT NOT NULL, PRIMARY KEY(table_name,record_key,source_id));
'''


def union_intervals(intervals):
    merged = []
    for start, end in sorted(intervals):
        if type(start) is not int or type(end) is not int or not 0 <= start < end <= LIMIT:
            raise ValueError('Invalid completed interval')
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(end, merged[-1][1]))
        else:
            merged.append((start, end))
    return merged


def compute_interval_coverage(intervals):
    return sum(end - start for start, end in union_intervals(intervals))


def compatibility(identity):
    cfg = identity.get('config', identity.get('cfg'))
    policy = semantic_identity({'config': cfg})['config_sha256'] if cfg is not None else identity.get('config_sha256')
    if not policy:
        raise ValueError('Source policy identity is required')
    native = identity.get('native', identity.get('prototype'))
    game_version = (cfg or {}).get('game', {}).get('target_version')
    recorded = native.get('bedrock_profile') if isinstance(native, dict) else None
    profile = recorded or ('bedrock-' + game_version if game_version else 'bedrock-26.52')
    if game_version and profile != 'bedrock-' + game_version:
        raise ValueError('Native profile differs from source game identity')
    if profile == 'bedrock-26.70' and not isinstance(native, dict):
        raise ValueError('Native Ice Caves veto identity is required')
    native_id = (portable_native_identity(native, profile) if isinstance(native, dict)
                 else identity.get('native_build', identity.get('backend')))
    return {'profile': profile, 'policy': policy, 'native': native_id,
            'sequence': (cfg or {}).get('search', {}).get('sequence', 'permutation'),
            'run_key': str((cfg or {}).get('search', {}).get('run_key', '0')),
            'low32': (cfg or {}).get('search', {}).get('low32', 0)}


def _equal_rows(existing, incoming):
    if len(existing) != len(incoming):
        return False
    for a, b in zip(existing, incoming):
        if a == b:
            continue
        try:
            if canonical(json.loads(a)) == canonical(json.loads(b)):
                continue
        except (ValueError, TypeError):
            pass
        return False
    return True


def _sha256(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def _is_sha256(value):
    return isinstance(value, str) and SHA256.fullmatch(value) is not None


def _meta(meta, key):
    return json.loads(meta.get(key, 'null'))


def _score_revision(meta, cfg):
    revision = _meta(meta, 'rescore_revision')
    policy = _meta(meta, 'score_policy')
    if revision is None and policy is None:
        return None, None
    if not isinstance(revision, dict) or revision.get('status') != 'complete' or revision.get('phase') != 'complete':
        raise ValueError('Incomplete score revision')
    if (not isinstance(policy, dict) or not isinstance(policy.get('scoring'), dict) or
            policy != revision.get('policy') or _sha256(policy) != revision.get('policy_sha256') or
            not isinstance(revision.get('id'), str) or not revision['id']):
        raise ValueError('Invalid completed score revision identity')
    # Compare frozen generation fields without requiring a local build of the same profile.
    revised = {**policy, 'scoring': cfg['scoring']}
    for section, field in (('structures', 'optional_bonuses'), ('biomes', 'family_bonuses'),
                           ('biomes', 'variant_bonuses')):
        if not isinstance(revised.get(section), dict):
            raise ValueError('Invalid completed score revision policy')
        revised[section] = dict(revised[section])
        if field in cfg[section]:
            revised[section][field] = cfg[section][field]
        else:
            revised[section].pop(field, None)
    if revised != cfg:
        raise ValueError('Completed score revision changed the frozen campaign policy')
    return revision['id'], policy


def _retained_evidence(conn, search, revision):
    """Yield index and anchor count after matching each seed to its candidate rows."""
    orphan = conn.execute('''SELECT 1 FROM candidates c LEFT JOIN seeds s ON s.idx=c.idx
                             WHERE s.idx IS NULL LIMIT 1''').fetchone()
    if orphan:
        raise ValueError('Candidate evidence has no retained seed')
    rows = conn.execute('''SELECT s.idx,s.seed,s.result,c.id,c.seed,c.qualification,c.result
                          FROM seeds s LEFT JOIN candidates c ON c.idx=s.idx ORDER BY s.idx''')
    for key, group in groupby(rows, key=lambda row: row[0]):
        first = next(group)
        idx = int(key)
        seed = first[1]
        summary = json.loads(first[2])
        if (not isinstance(summary, dict) or index_key(idx) != key or seed != str(_seed(idx, search)) or
                type(summary.get('index')) is not int or summary['index'] != idx or summary.get('seed') != seed):
            raise ValueError('Invalid retained seed index or identity')
        saved = summary.get('anchor_ids')
        if not isinstance(saved, list) or not saved or any(not isinstance(cid, str) for cid in saved):
            raise ValueError('Missing retained anchor references')
        seen = set()
        for row in chain((first,), group):
            cid, candidate_seed, qualification, payload = row[3:]
            if cid is None:
                raise ValueError('Missing retained candidate evidence')
            candidate = json.loads(payload)
            if (not isinstance(candidate, dict) or candidate_seed != seed or candidate.get('id') != cid or candidate.get('seed') != seed or
                    type(candidate.get('index')) is not int or candidate['index'] != idx or
                    candidate.get('qualification') != qualification):
                raise ValueError('Invalid retained candidate index or identity')
            tag = candidate.get('score_revision')
            scored = any(candidate.get(field) is not None for field in ('baseline_score', 'baseline_score_observed'))
            if tag != revision and (tag is not None or scored):
                raise ValueError('Mixed candidate score revisions')
            seen.add(cid)
        if len(saved) != len(seen) or set(saved) != seen:
            raise ValueError('Missing or unexpected retained candidate evidence')
        yield idx, len(seen)


def _verify_scan_digest(conn, start, end, retained, anchors, receipt, expected):
    # Reproduce the store's length-prefixed UTF-8 row encoding from SQLite bytes.
    hasher = hashlib.sha256(b'realm-range-digest-v2')
    for count, query in (
            (retained, 'SELECT idx,seed,result FROM seeds WHERE idx>=? AND idx<? ORDER BY idx'),
            (anchors, 'SELECT id,idx,seed,qualification,result FROM candidates WHERE idx>=? AND idx<? ORDER BY id')):
        hasher.update(count.to_bytes(8, 'big'))
        if count:
            for row in conn.execute(query, (start, end)):
                for field in row:
                    data = field.encode()
                    hasher.update(len(data).to_bytes(8, 'big'))
                    hasher.update(data)
    if _sha256(['realm-retained-range-v1', hasher.hexdigest(), receipt]) != expected:
        raise ValueError('Saved rows or receipt differ from the original scan digest')


def _validate_campaign_evidence(conn, meta, identity, shard, verify_scan_digests):
    cfg = identity['config']
    max_misses = cfg['search']['max_misses'] if two_group_policy(cfg) else 1 if cfg.get('screening_revision') else 2
    retention = identity.get('retention')
    if (not isinstance(retention, dict) or retention.get('mode') != 'survivors' or
            type(retention.get('max_misses')) is not int or retention['max_misses'] != max_misses or
            _meta(meta, 'range_digest_version') != 2):
        raise ValueError('Campaign requires a matching compact retention checkpoint')
    selection = selection_policy(cfg['search'].get('top_k', 0))
    if identity.get('top_selection') != selection or _meta(meta, 'top_selection') != selection:
        raise ValueError('Campaign candidate selection differs from the frozen policy')
    if dynamic_v3_policy(cfg) and identity.get('center_refinement') != 'native-grid-16-local-8-v1':
        raise ValueError('Campaign center refinement differs from the frozen policy')
    pipeline = _meta(meta, 'native_pipeline')
    worker = _meta(meta, 'worker_statistics') or {}
    if (not isinstance(pipeline, dict) or pipeline.get('error') is not None or pipeline.get('interrupted')
            or worker.get('error') is not None or worker.get('interrupted')):
        raise ValueError('Campaign shard has no successful final pipeline state')
    encoded_retention = canonical(retention)
    required = {'seeds', 'candidates', 'retention_receipts'}
    present = {name for name, in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('seeds','candidates','retention_receipts')"
    )}
    if required != present:
        raise ValueError(f'Missing campaign evidence tables: {", ".join(sorted(required - present))}')
    revision, policy = _score_revision(meta, cfg)
    evidence = _retained_evidence(conn, cfg['search'], revision)
    current = next(evidence, None)
    counts = dict.fromkeys(('scanned_inputs', 'retained_inputs', 'retained_anchors',
                            'discarded_inputs', 'discovered_anchors'), 0)
    unexpected = conn.execute('''SELECT 1 FROM retention_receipts rr LEFT JOIN ranges r ON r.start=rr.start
                                 WHERE r.start IS NULL OR r.status!='complete' LIMIT 1''').fetchone()
    if unexpected:
        raise ValueError('Unexpected retention receipt for an incomplete or missing range')
    proofs = hashlib.sha256()
    for start, end, digest, recorded_end, raw, recorded_digest in conn.execute('''
            SELECT r.start,r.end,r.digest,rr.end,rr.receipt,rr.digest
            FROM ranges r LEFT JOIN retention_receipts rr ON r.start=rr.start
            WHERE r.status='complete' ORDER BY r.start'''):
        if raw is None:
            raise ValueError('Missing retention receipt for a completed range')
        first, stop = int(start), int(end)
        receipt = json.loads(raw)
        if (not isinstance(receipt, dict) or index_key(first) != start or index_key(stop) != end or recorded_end != end or
                not _is_sha256(digest) or digest != recorded_digest or
                receipt.get('version') != 'native-retention-receipt-v1' or
                type(receipt.get('start')) is not int or receipt['start'] != first or
                type(receipt.get('end')) is not int or receipt['end'] != stop or
                canonical(receipt.get('retention')) != encoded_retention or
                not _is_sha256(receipt.get('input_decisions_sha256'))):
            raise ValueError('Invalid retention receipt for a completed range')
        inputs, retained, anchors, discovered = (receipt.get(k) for k in (
            'inputs', 'retained_inputs', 'retained_anchors', 'discovered_anchors'))
        if (any(type(n) is not int or n < 0 for n in (inputs, retained, anchors, discovered)) or
                inputs != stop - first or not retained <= min(anchors, inputs) or anchors > discovered):
            raise ValueError('Invalid retention receipt counts')
        actual_seeds = actual_anchors = 0
        while current is not None and current[0] < stop:
            if current[0] < first:
                raise ValueError('Retained evidence falls outside completed range coverage')
            actual_seeds += 1
            actual_anchors += current[1]
            current = next(evidence, None)
        if (actual_seeds, actual_anchors) != (retained, anchors):
            raise ValueError('Retained evidence counts differ from the range receipt')
        if verify_scan_digests or retained == 0:
            _verify_scan_digest(conn, start, end, retained, anchors, raw, digest)
        for key, value in zip(counts, (inputs, retained, anchors, inputs - retained, discovered)):
            counts[key] += value
        proofs.update(bytes.fromhex(_sha256([start, end, digest, receipt])))
    if current is not None:
        raise ValueError('Retained evidence falls outside completed range coverage')
    saved = _meta(meta, 'counts')
    completed = _meta(meta, 'completed_seeds')
    if (type(completed) is not int or completed != shard[1] - shard[0] or
            not isinstance(saved, dict) or any(type(saved.get(k)) is not int or saved[k] != v for k, v in counts.items())):
        raise ValueError('Checkpoint totals differ from completed ranges and retention receipts')
    return revision, (policy or cfg).get('scoring'), _sha256(policy) if policy is not None else None, proofs


def _validate_variant(wrapper, key, revision, scoring):
    cid, variant, center = key
    result = wrapper.get('result') if isinstance(wrapper, dict) else None
    if (not isinstance(result, dict) or wrapper.get('candidate_id') != cid or wrapper.get('variant') != variant or
            canonical(wrapper.get('center')) != center):
        raise ValueError('Invalid retained variant identity')
    for payload in (result, result.get('actual_evaluation') or {}):
        if not isinstance(payload, dict):
            raise ValueError('Invalid retained variant score')
        tag = payload.get('score_revision')
        policy = payload.get('score_policy')
        if (tag is not None and tag != revision or
                policy is not None and policy != scoring or
                payload.get('rescore_policy', scoring) != scoring or
                revision is not None and payload.get('score') is not None and tag is None and policy != scoring):
            raise ValueError('Mixed variant score revisions')


def merge_runs(sources, destination, *, strict=True, manifest=None, verify_scan_digests=False):
    if verify_scan_digests and manifest is None:
        raise ValueError('Scan digest verification requires a campaign manifest')
    campaign = None
    if manifest is not None:
        campaign = json.loads(Path(manifest).read_text())
        if not isinstance(campaign, dict) or type(campaign.get('version')) is not int or campaign['version'] != 1:
            raise ValueError('Unsupported campaign manifest')
        campaign_id = _sha256(campaign)
        assignments = campaign.get('partition')
        if (not isinstance(assignments, list) or not assignments or
                any(not isinstance(r, list) or len(r) != 2 or any(type(x) is not int for x in r)
                    or not 0 <= r[0] <= r[1] <= LIMIT for r in assignments) or
                any(left[1] != right[0] for left, right in zip(assignments, assignments[1:]))):
            raise ValueError('Noncontiguous campaign partition')
        remaining = {i for i, (a,b) in enumerate(assignments) if a < b}
    destination = Path(destination).resolve()
    target = destination if destination.suffix == '.sqlite' else destination / 'realm.sqlite'
    target.parent.mkdir(parents=True, exist_ok=True)
    conflicts = []
    with ExitStack() as stack:
        snapshots = []
        expected = None
        expected_score_policy = None
        for src in sources:
            src = Path(src).resolve()
            db = src / 'realm.sqlite' if src.is_dir() else src
            if not db.is_file() or db.resolve() == target.resolve():
                raise ValueError(f'Missing source or source equals destination: {db}')
            conn = stack.enter_context(closing(sqlite3.connect(db.as_uri() + '?mode=ro', uri=True)))
            conn.execute('BEGIN')  # One consistent read snapshot, including WAL records.
            meta = dict(conn.execute('SELECT key,value FROM meta'))
            identity = json.loads(meta.get('identity', 'null'))
            if not isinstance(identity, dict) or meta.get('aggregate_contract'):
                raise ValueError(f'Original Realm source identity is required: {db}')
            signature = compatibility(identity)
            if signature['profile'] != 'bedrock-26.52' and campaign is None:
                raise ValueError('A campaign manifest is required for this profile')
            if expected is None:
                expected = signature
            if (signature['policy'] != expected['policy'] or signature['run_key'] != expected['run_key'] or
                signature['sequence'] != expected['sequence'] or signature.get('low32') != expected.get('low32')):
                raise ValueError(f'Policy hash mismatch or seed-domain mismatch: {db}')
            if signature['native'] != expected['native'] or signature['profile'] != expected['profile']:
                raise ValueError(f'Native build identity mismatch: {db}')
            if signature['sequence'] not in ('permutation', 'strided'):
                raise ValueError(f"Aggregate coverage requires permutation or strided index domain, got '{signature['sequence']}'")
            intervals = [(int(a), int(b)) for a, b in conn.execute("SELECT start,end FROM ranges WHERE status='complete'")]
            union_intervals(intervals)
            from seed_search.seeds import validate_sequence_range
            for first, end in intervals:
                validate_sequence_range(first, end-first, signature['sequence'])
            # Durable identity + configured interval distinguishes shards, even if their directory names match.
            shard = _meta(meta, 'range')
            audit = None
            if campaign is not None:
                receipt_path = db.parent / 'campaign-launch.json'
                if not receipt_path.is_file():
                    raise ValueError(f'Missing campaign launch receipt: {receipt_path}')
                receipt = json.loads(receipt_path.read_text())
                node = receipt.get('node') if isinstance(receipt, dict) else None
                if (type(node) is not int or receipt.get('campaign') != campaign_id or
                        node not in remaining or canonical(shard) != canonical(assignments[node])):
                    raise ValueError('Wrong campaign or duplicate assignment')
                if (campaign['profile'] != signature['profile'] or campaign['expected_native'] != signature['native']
                        or campaign['config'] != identity.get('config')):
                    raise ValueError('Source differs from frozen campaign identity')
                if (union_intervals(intervals) != [tuple(shard)] or sum(b-a for a,b in intervals) != shard[1]-shard[0] or
                        conn.execute("SELECT 1 FROM ranges WHERE status!='complete' LIMIT 1").fetchone()):
                    raise ValueError('Incomplete or overlapping shard coverage')
                audit = _validate_campaign_evidence(conn, meta, identity, shard, verify_scan_digests)
                if snapshots and audit[2] != expected_score_policy:
                    raise ValueError('Mixed score revisions or effective score policies across campaign shards')
                expected_score_policy = audit[2]
                remaining.remove(node)
            source_id = _sha256({'identity': semantic_identity(identity), 'range': shard})
            snapshots.append((conn, db, source_id, identity, intervals, audit))
        if campaign is not None and remaining:
            raise ValueError('Missing shard assignments')
        if not snapshots:
            raise ValueError('At least one original source is required')
        if expected_score_policy is not None:
            expected = {**expected, 'score_revision_policy': expected_score_policy}
        dest = stack.enter_context(closing(sqlite3.connect(target)))
        prior_digests = None
        if dest.execute("SELECT 1 FROM sqlite_master WHERE name='meta'").fetchone():
            saved = dict(dest.execute('SELECT key,value FROM meta'))
            if saved.get('aggregate_contract') != canonical(CONTRACT):
                raise ValueError('Destination is not a read-only aggregate; original runs must never be modified')
            previous = json.loads(saved['compatibility'])
            previous.setdefault('profile', 'bedrock-26.52')
            previous.setdefault('low32', 0)
            if saved.get('campaign') != (campaign_id if campaign is not None else None):
                raise ValueError('Existing aggregate belongs to another campaign')
            if campaign is not None:
                prior_ids = {r[0] for r in dest.execute('SELECT source_id FROM merged_source_runs')}
                if prior_ids and prior_ids != {r[2] for r in snapshots}:
                    raise ValueError('Existing aggregate contains different shard runs')
                prior_digests = _meta(saved, 'campaign_source_digests')
            if previous != expected:
                raise ValueError('Policy hash mismatch or native identity mismatch with existing aggregate')
        dest.executescript(SCHEMA_SCRIPT)
        with dest:
            dest.execute("INSERT OR IGNORE INTO meta VALUES ('aggregate_contract',?)", (canonical(CONTRACT),))
            if campaign is not None:
                dest.execute("INSERT OR IGNORE INTO meta VALUES ('campaign',?)", (campaign_id,))
            dest.execute("INSERT OR IGNORE INTO meta VALUES ('compatibility',?)", (canonical(expected),))
        # This contract must survive a conflicting merge transaction so a
        # corrected source can be retried safely against the same destination.
        with dest:
            campaign_digests = {}
            for conn, db, source_id, identity, intervals, audit in snapshots:
                if audit is not None:
                    revision, scoring, _, proofs = audit
                dest.execute('INSERT OR REPLACE INTO merged_source_runs VALUES (?,?,?)', (source_id, canonical(identity), str(db)))
                for table, columns, keys in (
                    ('candidates', ('id','idx','seed','qualification','result'), ('id',)),
                    ('variants', ('candidate_id','variant','center','result'), ('candidate_id','variant','center')),
                    ('observations', ('id','candidate_id','result'), ('id',)),
                ):
                    if not conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone():
                        raise ValueError(f'Missing evidence table {table}: {db}')
                    sql = f"SELECT {','.join(columns)} FROM {table}"
                    if audit is not None:
                        if table in ('variants', 'observations') and conn.execute(
                            f'SELECT 1 FROM {table} e LEFT JOIN candidates c ON c.id=e.candidate_id '
                            'WHERE e.candidate_id IS NOT NULL AND c.id IS NULL LIMIT 1'
                        ).fetchone():
                            raise ValueError(f'{table} evidence refers to an unknown candidate: {db}')
                        proofs.update(table.encode())
                    order = f' ORDER BY {",".join(keys)}' if audit is not None else ''
                    for row in conn.execute(sql + order):
                        key = tuple(row[columns.index(k)] for k in keys)
                        if audit is not None:
                            if table == 'variants':
                                _validate_variant(json.loads(row[-1]), key, revision, scoring)
                            proofs.update(bytes.fromhex(_sha256(row)))
                        terms = ' AND '.join(f'{k}=?' for k in keys)
                        previous = dest.execute(f'{sql} WHERE {terms}', key).fetchone()
                        if previous is not None and not _equal_rows(previous, row):
                            conflicts.append({'table': table, 'id': ':'.join(map(str,key)), 'source': str(db), 'reason': 'Record payload/identity conflict'})
                            if strict or campaign is not None:
                                raise ValueError(f'Found incompatible records: {conflicts[-1]}')
                            continue
                        dest.execute(f"INSERT OR IGNORE INTO {table} VALUES ({','.join('?' for _ in columns)})", row)
                        dest.execute('INSERT OR IGNORE INTO provenance VALUES (?,?,?)', (table, canonical(key), source_id))
                for start, end in intervals:
                    dest.execute('INSERT OR IGNORE INTO ranges VALUES (?,?,?)', (source_id, str(start), str(end)))
                if audit is not None:
                    campaign_digests[source_id] = proofs.hexdigest()
            if expected_score_policy is not None:
                effective = snapshots[0][0].execute("SELECT value FROM meta WHERE key='score_policy'").fetchone()[0]
                dest.execute("INSERT OR REPLACE INTO meta VALUES ('score_policy',?)", (effective,))
            if campaign is not None:
                if prior_digests is not None and prior_digests != campaign_digests:
                    raise ValueError('Existing aggregate contains different campaign evidence')
                dest.execute("INSERT OR REPLACE INTO meta VALUES ('campaign_source_digests',?)",
                             (canonical(campaign_digests),))
            all_intervals = [(int(a),int(b)) for a,b in dest.execute('SELECT start,end FROM ranges')]
            coverage = compute_interval_coverage(all_intervals)
            dest.execute("INSERT OR REPLACE INTO meta VALUES ('completed_seeds',?)", (str(coverage),))
        install(dest)
        top = dest.execute(f'SELECT seed,smart_score,ranking_tier,unmet_requirements FROM candidate_leaderboard_view ORDER BY {order_for(dest)} LIMIT 5').fetchall()
        return {'destination': str(target), 'contract': CONTRACT, 'resumable': False,
                'merged_sources': len({r[2] for r in snapshots}), 'total_seeds_scanned': coverage,
                'total_candidates': dest.execute('SELECT count(*) FROM candidates').fetchone()[0],
                'incompatible_records': conflicts,
                'top_candidates': [{'seed':r[0],'smart_score':r[1],'tier':r[2],'unmet':r[3]} for r in top]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--inputs','-i', nargs='+', required=True, type=Path)
    parser.add_argument('--output','-o', required=True, type=Path)
    parser.add_argument('--manifest', type=Path)
    parser.add_argument('--verify-scan-digests', action='store_true',
                        help='Compare every source row to its original scan receipt before enrichment or rescore')
    parser.add_argument('--strict', action='store_true', help='Compatibility option; conflict rejection is already the default')
    args = parser.parse_args()
    print(json.dumps(merge_runs(args.inputs,args.output,manifest=args.manifest,verify_scan_digests=args.verify_scan_digests),indent=2))


if __name__ == '__main__':
    main()
