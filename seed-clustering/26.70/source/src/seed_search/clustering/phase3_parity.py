"""Stock versus accelerated evaluator parity for Phase 3 checkpoint 1. Offline parts only here.

replay_manifest reads saved campaign databases immutably and freezes what to replay: every
family receipt holding a qualifier, the first entirely negative family receipt of each campaign,
and every conventional qualifier as a homogeneous same-low32 batch (the positive at position 0 plus
repeated copies, so the cache path can engage). run_manifest evaluates each entry on both paths
through caller-supplied evaluators (FullEvaluator('reference-omp') and FullEvaluator('upper') live,
fakes in tests), checks cache-activation preconditions, compares the two results with each other
and with the saved evidence, and stops at the first mismatch with a structured diagnosis.

Cache activation: the native cache exports no runtime counter. activation() replicates every
condition nb_upper_prepare (native/clustering/upper/cache.inc) can check before it engages, from
the build identity, sweep settings, policy and batch. A silent runtime fallback (raw overflow above
160 starts, more than 64 Mansions, setup failure) still returns stock results and cannot be seen
from Python; see notes/INTEGRATION.md.
"""
from collections import Counter
from contextlib import closing
import ctypes
import hashlib
import json
import sqlite3
import time
import zlib
from pathlib import Path

import numpy as np

from . import campaign as C, policy as P, sampling as S

SCHEMA = 'phase3-replay-v1'
MIN_CACHE_BATCH = 64
UPPER_EVALUATORS = ('upper', 'upper-trial', 'upper-serial')
STOCK_EVALUATORS = ('reference', 'reference-omp')
# Runtime metadata: native_batch.METRICS plus campaign.TELEMETRY. Excluded at every depth.
RUNTIME = frozenset({'biome_cache_hits', 'stage_seconds', 'native_work', 'worker_cpu_seconds', 'total_seconds',
                     'worker_pid', 'worker_peak_rss_bytes', 'prototype'}) | frozenset(C.TELEMETRY)
POSITION = frozenset({'index'})        # batch position; normalised to the offset in the batch
CATEGORIES = (
    ('decision', ('receipt', 'verdicts', 'qualifying')),
    ('score', ('baseline_score', 'baseline_score_observed', 'baseline_score_complete', 'baseline_score_status',
               'baseline_score_uncertainty', 'bonus_total', 'deficit_budget', 'deficit_categories',
               'deficit_penalty', 'density_score', 'hub_bonus', 'nether_core_bonus', 'scenic_bonus',
               'treasure_bastion', 'village_spread_bonus', 'ranking', 'baseline_qualification', 'qualification')),
    ('center', ('evaluation_center', 'refined_center', 'center_selection', 'center_kind', 'sweep_centroid',
                'centroid_unrefined', 'bounds', 'grid_step', 'refinement_gain', 'origin_distance',
                'origin_distance_squared', 'radial_key', 'weighted_radial_dist', 'suggested_spawn')),
    ('structure', ('required_structures', 'optional_structures', 'required_nether_structures', 'inventory',
                   'stronghold', 'predicted_strongholds', 'village_triple', 'starter_hub_village',
                   'bastion_variants', 'initial_fortress', 'final_nether_prediction', 'marine_stage')),
    ('biome', ('biomes', 'nether_biomes', 'biome_failures', 'river_witness', 'scenic_witness')),
)


class ParityError(RuntimeError):
    def __init__(self, message, diagnosis=None):
        super().__init__(message)
        self.diagnosis = diagnosis


def _sha(seeds):
    return hashlib.sha256(np.ascontiguousarray(seeds, dtype='<u8').view(np.uint8)).hexdigest()


def clean(value):
    """Drop runtime metadata at every depth (the same rule as native/clustering/upper/verify.py)."""
    if isinstance(value, dict):
        return {k: clean(v) for k, v in value.items() if k not in RUNTIME}
    if isinstance(value, list):
        return [clean(v) for v in value]
    return value


def _position_free(value, base):
    """Record with its batch position removed: index fields become offsets from base."""
    if isinstance(value, dict):
        return {k: (v - base if k in POSITION and type(v) is int else _position_free(v, base)) for k, v in value.items()}
    if isinstance(value, list):
        return [_position_free(v, base) for v in value]
    return value


def record_view(record, start):
    return json.loads(json.dumps(_position_free(clean(record), start), default=str, sort_keys=True))


def record_digest(record, start):
    return P.digest(record_view(record, start))


def _immutable(db):
    """Read-only SQLite connection that never writes WAL/SHM files or takes locks."""
    from urllib.parse import quote
    db = Path(db).resolve()
    if not db.is_file():
        raise FileNotFoundError(f'No campaign database at {db}')
    return sqlite3.connect(f'file:{quote(str(db))}?immutable=1', uri=True)


# ---- manifest -----------------------------------------------------------------------------------
def _campaign(path):
    conn = _immutable(Path(path) / 'campaign.sqlite')
    meta = dict(conn.execute('SELECT key, value FROM meta'))
    return conn, json.loads(meta['identity']), meta['identity_digest']


def replay_manifest(campaigns, *, family_negatives=1, batch=MIN_CACHE_BATCH, label=None):
    """campaigns: {name: campaign directory}. Family campaigns (all units of kind family) contribute
    positive receipts and their first `family_negatives` receipts without qualifiers; conventional
    campaigns (one permutation unit) contribute one same-low32 batch per qualifier."""
    if batch < MIN_CACHE_BATCH:
        raise ParityError(f'Batches below {MIN_CACHE_BATCH} seeds never engage the cache')
    entries, seen_positive = [], Counter()
    for name in sorted(campaigns):
        conn, ident, digest = _campaign(campaigns[name])
        with closing(conn):
            units = {pos: {'pos': pos, 'kind': k, 'low32': l, 'offset': o, 'stride': d, 'run_key': rk}
                     for pos, k, l, o, d, rk, _ in conn.execute('SELECT * FROM units')}
            kinds = {u['kind'] for u in units.values()}
            source = {'campaign': name, 'identity_digest': digest, 'evaluator': ident['evaluator'].get('evaluator')}
            if kinds == {'family'}:
                negatives = 0
                for seq, r, pos, a, b, inputs, retained, qualifying, receipt, blob in conn.execute(
                        'SELECT seq, round, pos, start, end, inputs, retained, qualifying, receipt, verdicts '
                        'FROM receipts ORDER BY seq'):
                    role = 'positive' if qualifying else 'negative'
                    if role == 'negative' and negatives >= family_negatives:
                        continue
                    negatives += role == 'negative'
                    u = units[pos]
                    seeds = C.unit_seeds(u, a, b)
                    rows = conn.execute('SELECT seed, ordinal, score, record FROM results WHERE round = ? AND pos = ? '
                                        'AND ordinal >= ? AND ordinal < ? ORDER BY ordinal', (r, pos, a, b)).fetchall()
                    qual = [[seed, o - a, score, record_digest(C._unpack(rec), a)] for seed, o, score, rec in rows]
                    seen_positive.update(seed for seed, *_ in qual)
                    entries.append({**source, 'kind': 'receipt', 'role': role, 'seq': seq, 'round': r, 'start': a,
                                    'end': b, 'unit': {k: u[k] for k in ('kind', 'low32', 'offset', 'stride')},
                                    'inputs': inputs, 'seeds_sha256': _sha(seeds), 'expected': {
                                        'receipt': json.loads(receipt), 'verdicts': json.loads(zlib.decompress(blob)),
                                        'retained': retained, 'qualifying': qual}})
            elif kinds == {'permutation'} and len(units) == 1:
                for seed, ordinal, score, rec in conn.execute('SELECT seed, ordinal, score, record FROM results '
                                                              'ORDER BY ordinal'):
                    unsigned = int(seed) & S.M64
                    seen_positive[seed] += 1
                    entries.append({**source, 'kind': 'positive-batch', 'role': 'positive', 'start': ordinal,
                                    'seed': seed, 'low32': unsigned & S.M32, 'inputs': batch,
                                    'seeds_sha256': _sha(np.full(batch, unsigned, dtype=np.uint64)),
                                    'expected': {'qualifying': [[seed, 0, score, record_digest(C._unpack(rec), ordinal)]]}})
            else:
                raise ParityError(f'{name}: unsupported unit kinds {sorted(kinds)} for replay')
    for i, e in enumerate(entries):
        e['id'] = i
    roles = Counter((e['kind'], e['role']) for e in entries)
    per_path = sum(e['inputs'] for e in entries)
    summary = {'entries': len(entries), 'by_kind': {f'{k}/{r}': v for (k, r), v in sorted(roles.items())},
               'evaluations_per_path': per_path, 'evaluations_both_paths': 2 * per_path,
               'positive_records': sum(seen_positive.values()), 'unique_positive_seeds': len(seen_positive),
               'repeated_positive_seeds': sorted(s for s, c in seen_positive.items() if c > 1)}
    manifest = {'schema': SCHEMA, 'label': label, 'batch': batch, 'family_negatives': family_negatives,
                'summary': summary, 'entries': entries}
    manifest['digest'] = P.digest({k: v for k, v in manifest.items() if k != 'digest'})
    return manifest


def entry_seeds(entry):
    """The exact inputs of an entry, regenerated from its schedule and checked against the manifest."""
    if entry['kind'] == 'receipt':
        u = dict(entry['unit'], run_key=None)
        seeds = C.unit_seeds(u, entry['start'], entry['end'])
    else:
        seeds = np.full(entry['inputs'], int(entry['seed']) & S.M64, dtype=np.uint64)
    if len(seeds) != entry['inputs'] or _sha(seeds) != entry['seeds_sha256']:
        raise ParityError(f'Entry {entry["id"]}: regenerated inputs differ from the manifest')
    return np.ascontiguousarray(seeds, dtype=np.uint64)


# ---- cache activation ---------------------------------------------------------------------------
def policy_fields(evaluator):
    """The NBPolicy fields nb_upper_prepare reads, from a live FullEvaluator's prototype."""
    p = evaluator.proto.policy
    return {'dynamic': int(p.dynamic), 'dynamic_v2': int(p.dynamic_v2), 'overworld_half': int(p.overworld_half),
            'nether_half': int(p.nether_half), 'mansion_rule': int(p.mansion_rule), 'goal_mansion': int(p.goals[0]),
            'flexible_mask': int(getattr(p, 'flexible_mask', 0))}


def activation(identity, seeds, *, policy, fixtures=None):
    """Whether nb_upper_prepare can engage for this batch: (eligible, reasons it cannot)."""
    reasons = []
    proto = identity.get('prototype', {})
    if identity.get('evaluator') not in UPPER_EVALUATORS or proto.get('upper_half_version') != 1:
        reasons.append('build is not the upper-half accelerator (upper_half_version 1)')
    if proto.get('bedrock_profile') != 'bedrock-26.70' or proto.get('dynamic_preflight') is not True:
        reasons.append('not a Bedrock 26.70 build with the dynamic preflight compiled in')
    if identity.get('settings') != {'retention': 'survivors', 'max_misses': 0, 'cutoff_score': 0,
                                    'refine_centers': True}:
        reasons.append('sweep settings differ from survivors retention, cutoff 0 and refinement')
    want = {'dynamic': 1, 'dynamic_v2': 1, 'overworld_half': 1024, 'nether_half': 512, 'mansion_rule': 1,
            'goal_mansion': 1, 'flexible_mask': 0}
    for k, v in want.items():
        if policy.get(k) != v:
            reasons.append(f'policy {k}={policy.get(k)!r}, cache needs {v}')
    seeds = np.asarray(seeds, dtype=np.uint64)
    if fixtures is not None:
        reasons.append('fixture inputs follow the stock path')
    if len(seeds) < MIN_CACHE_BATCH:
        reasons.append(f'batch of {len(seeds)} is below {MIN_CACHE_BATCH}')
    if len(seeds) and np.any((seeds & np.uint64(S.M32)) != (seeds[0] & np.uint64(S.M32))):
        reasons.append('batch mixes low32 layouts')
    return not reasons, reasons


def stock_identity_problems(stock, accel):
    """Stock must be a plain build from the same stock sources the accelerator patches."""
    problems = []
    sp, ap = stock.get('prototype', {}), accel.get('prototype', {})
    if stock.get('evaluator') not in STOCK_EVALUATORS or 'upper_half_version' in sp:
        problems.append('stock evaluator is not a reference build')
    if ap.get('base_source_digest') is None or ap.get('base_source_digest') != sp.get('source_digest'):
        problems.append('accelerator base_source_digest differs from the stock source_digest')
    if stock.get('config_digest') != accel.get('config_digest') or stock.get('settings') != accel.get('settings'):
        problems.append('configuration or sweep settings differ between paths')
    return problems


def probe_extension(path, *, expect_upper):
    """Load a built extension (no evaluation) and confirm the upper build marker is (not) exported."""
    lib = ctypes.CDLL(str(path))
    has = hasattr(lib, 'nb_upper_version')
    if has:
        lib.nb_upper_version.restype = ctypes.c_int
    ok = (has and lib.nb_upper_version() == 1) if expect_upper else not has
    return {'extension': str(path), 'exports_upper_marker': has, 'ok': ok}


# ---- comparison ---------------------------------------------------------------------------------
def view(seeds, out, receipt, start):
    """Comparable evidence of one evaluation: inputs, receipt, verdicts and qualifying records."""
    return {'inputs_sha256': _sha(seeds), 'receipt': {k: receipt[k] for k in C.RECEIPT_FIELDS},
            'verdicts': receipt['verdicts'],
            'qualifying': [[int(off), record_view(rec, start)] for off, _, rec in out]}


def category(path):
    head = path[0] if path else ''
    if head in ('receipt', 'verdicts', 'inputs_sha256'):
        return 'decision'
    if head == 'qualifying':
        if len(path) < 3:
            return 'decision'
        key = next((p for p in path[3:] if isinstance(p, str) and p != 'anchors'), '')
        for name, keys in CATEGORIES:
            if key in keys:
                return name
        return 'other'
    return 'other'


def diff(a, b, path=(), limit=40, out=None):
    out = [] if out is None else out
    if len(out) >= limit:
        return out
    if isinstance(a, dict) and isinstance(b, dict):
        for k in sorted(set(a) | set(b), key=str):
            if k not in a or k not in b:
                out.append({'path': list(path) + [k], 'stock': a.get(k, '<missing>'), 'accelerated': b.get(k, '<missing>')})
            else:
                diff(a[k], b[k], path + (k,), limit, out)
    elif isinstance(a, list) and isinstance(b, list) and len(a) == len(b):
        for i, (x, y) in enumerate(zip(a, b)):
            diff(x, y, path + (i,), limit, out)
    elif a != b:
        out.append({'path': list(path), 'stock': _short(a), 'accelerated': _short(b)})
    return out


def _short(v):
    text = json.dumps(v, default=str)
    return v if len(text) <= 200 else text[:200] + '...'


def _summary(rec):
    """Headline evidence of a qualifying record view: score, center, structure counts, biomes."""
    a = (rec.get('anchors') or [{}])[0]
    structures = {}
    for group in ('required_structures', 'optional_structures', 'required_nether_structures'):
        for name, v in (a.get(group) or {}).items():
            structures[name] = [v.get('predicted_count'), bool(v.get('predicted_viable'))]
    try:
        biomes = C.biome_evidence(a)
    except (KeyError, TypeError, ValueError):
        biomes = None
    return {'score': a.get('baseline_score_observed'), 'center': a.get('evaluation_center'),
            'structures': structures, 'biomes': biomes}


def diagnose(entry, stock, accel, seeds):
    """Actionable description of how two views differ."""
    diffs = diff(stock, accel)
    cats = Counter(category(tuple(d['path'])) for d in diffs)
    so = {off for off, _ in stock['qualifying']}
    ao = {off for off, _ in accel['qualifying']}
    sv = {o: (n, k) for o, n, k in stock['verdicts']}
    av = {o: (n, k) for o, n, k in accel['verdicts']}
    verdict_offsets = sorted(o for o in set(sv) | set(av) if sv.get(o) != av.get(o))
    records = []
    for (off, s), (_, x) in zip(stock['qualifying'], accel['qualifying']):
        if s != x:
            ss, xs = _summary(s), _summary(x)
            records.append({'offset': off, 'seed': str(S.signed(int(seeds[off]))),
                            'differs': [k for k in ss if ss[k] != xs[k]] or ['detail'], 'stock': ss, 'accelerated': xs})
    first = verdict_offsets[0] if verdict_offsets else (records[0]['offset'] if records else None)
    return {'entry': entry['id'], 'campaign': entry['campaign'], 'kind': entry['kind'], 'role': entry['role'],
            'categories': dict(cats), 'only_stock_qualifies': sorted(so - ao), 'only_accelerated_qualifies': sorted(ao - so),
            'verdict_offsets': verdict_offsets[:50], 'records': records[:10], 'paths': diffs,
            'first_seed': None if first is None else str(S.signed(int(seeds[first]))),
            'repro': {'seeds_sha256': entry['seeds_sha256'], 'start': entry['start'], 'inputs': entry['inputs'],
                      **({'unit': entry['unit'], 'end': entry['end']} if entry['kind'] == 'receipt'
                         else {'seed': entry['seed'], 'copies': entry['inputs']})},
            'next_step': 'Re-run this exact batch on both builds at one thread; if it persists, bisect the batch '
                         'by halves keeping >= 64 same-low32 seeds, then compare nb_diag counters at the first seed.'}


def expected_problems(entry, v):
    """Differences between a fresh view and the saved campaign evidence."""
    exp, problems = entry['expected'], []
    seeds = entry_seeds(entry)
    got = [[str(S.signed(int(seeds[off]))), off, rec['anchors'][0]['baseline_score_observed'], P.digest(rec)]
           for off, rec in v['qualifying']]
    want = exp['qualifying']
    if entry['kind'] == 'positive-batch':
        if not got or got[0] != want[0]:
            problems.append('position-0 record differs from the saved qualifier')
        if [off for off, _ in v['qualifying']] != list(range(entry['inputs'])):
            problems.append('repeated copies do not all qualify')
        base = v['qualifying'][0][1] if v['qualifying'] else None
        if base is not None and any(record_view(rec, off) != record_view(base, 0) for off, rec in v['qualifying']):
            problems.append('repeated copies differ from the first beyond their position')
        return problems
    if got != want:
        problems.append('qualifying seeds, offsets, scores or records differ from the saved campaign')
    if v['receipt'] != exp['receipt'] or v['verdicts'] != exp['verdicts']:
        problems.append('receipt or verdicts differ from the saved campaign')
    return problems


def run_entry(entry, stock_ev, accel_ev, *, policy):
    seeds = entry_seeds(entry)
    eligible, reasons = activation(accel_ev.identity, seeds, policy=policy)
    if not eligible:
        raise ParityError(f'Entry {entry["id"]}: cache would not engage: {"; ".join(reasons)}')
    views, cpu = {}, {}
    for name, ev in (('stock', stock_ev), ('accelerated', accel_ev)):
        before = time.process_time()
        out, receipt = ev.evaluate(seeds, entry['start'])
        cpu[name] = time.process_time() - before
        views[name] = view(seeds, out, receipt, entry['start'])
    result = {'entry': entry['id'], 'campaign': entry['campaign'], 'kind': entry['kind'], 'role': entry['role'],
              'inputs': len(seeds), 'qualifying': len(views['stock']['qualifying']), 'cpu_seconds': cpu,
              'parity': views['stock'] == views['accelerated']}
    if not result['parity']:
        result['diagnosis'] = diagnose(entry, views['stock'], views['accelerated'], seeds)
    result['saved'] = {name: expected_problems(entry, v) for name, v in views.items()}
    result['ok'] = result['parity'] and not any(result['saved'].values())
    return result


def run_manifest(manifest, stock_ev, accel_ev, *, policy, budget_per_path, done=(), on_result=None):
    """Evaluate entries in order, skipping ids in `done` (restart). Stops at the first failure and
    refuses to start when the remaining inputs exceed budget_per_path."""
    if manifest.get('schema') != SCHEMA or manifest['digest'] != P.digest(
            {k: v for k, v in manifest.items() if k != 'digest'}):
        raise ParityError('Manifest schema or digest is invalid')
    problems = stock_identity_problems(stock_ev.identity, accel_ev.identity)
    if problems:
        raise ParityError('; '.join(problems))
    todo = [e for e in manifest['entries'] if e['id'] not in set(done)]
    needed = sum(e['inputs'] for e in todo)
    if needed > budget_per_path:
        raise ParityError(f'{needed:,} evaluations per path exceed the budget of {budget_per_path:,}')
    covered, results = Counter(), []
    for entry in todo:
        r = run_entry(entry, stock_ev, accel_ev, policy=policy)
        results.append(r)
        if on_result:
            on_result(r)
        if not r['ok']:
            raise ParityError(f'Entry {entry["id"]} ({entry["campaign"]}) failed parity', r)
        covered.update(q[0] for q in entry['expected']['qualifying'])
    return {'manifest': manifest['digest'], 'entries': len(results), 'evaluations_per_path': needed,
            'positive_seeds_covered': len(covered), 'all_ok': True}
