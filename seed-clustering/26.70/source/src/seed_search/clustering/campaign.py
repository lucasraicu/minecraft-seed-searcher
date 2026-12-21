"""Full-seed phase: sibling scheduler, 50 -> 20 -> 5 promotions, fixed-exposure arms and polish.

A campaign run holds units (a low32 family with frozen offset h and odd stride d, or the
conventional 64-bit permutation for arm A), rounds (cohort, ordinal range, decision), per-unit
coverage cursors, every qualifying full seed, retention receipts and, after completion, the
polished finalists. Each commit is atomic; promotion is one transaction. Nothing here moves a
retention cutoff: every sweep uses survivors retention, max_misses 0, cutoff 0, v3 refinement.
"""
import ctypes
import hashlib
import json
import multiprocessing
import os
import time
import zlib
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

import numpy as np

from . import guard, policy as P, runs, sampling as S, siblings

SCHEMA = 'clustering-campaign-v3'            # v3: native receipts with sparse verdicts, row digests
COMPARATOR = 'clustering-promotion-v2'          # v2: distinct sampled biome IDs in both dimensions
RANKING = 'clustering-ranking-v2'
BUILD_ROOT = runs.ROOT / 'build' / 'clustering'
# Private builds of the unchanged 26.70 predictor. 'reference' is the stock serial build; 'upper'
# adds Codex's upper-half accelerator (native/clustering/upper) on the same stock sources.
EVALUATORS = {
    'reference': {'build': 'evaluator-2670-serial', 'upper': False, 'openmp': False},
    'reference-omp': {'build': 'evaluator-2670-omp', 'upper': False, 'openmp': True},
    'upper': {'build': 'evaluator-2670-upper-omp', 'upper': True, 'openmp': True},
    'upper-trial': {'build': 'evaluator-2670-upper-trial-omp', 'upper': True, 'openmp': True},
    'upper-serial': {'build': 'evaluator-2670-upper-serial', 'upper': True, 'openmp': False},
}
CHUNK = 16384
VERDICT = np.dtype([('seed', '<u8'), ('anchors', '<u4'), ('retained', '<u4')])   # native NBVerdict (x86-64)
RECEIPT_FIELDS = ('version', 'inputs', 'input_decisions_sha256', 'retained_inputs', 'retained_anchors',
                  'discovered_anchors')
RECEIPT_VERSIONS = ('native-retention-receipt-v1', 'synthetic-receipt-v2')
COMMIT_SECONDS = 2.0
PRESETS = {
    'primary-50-20-5': {'rounds': [(50, 0, 10_000_000), (20, 10_000_000, 100_000_000), (5, 100_000_000, 1 << 32)],
                        'fixture': False},
    # test-only reduced domain with the same scheduler
    'fixture-6-3-2': {'rounds': [(6, 0, 24), (3, 24, 64), (2, 64, 96)], 'fixture': True},
}
POLISH_CAPACITY, POLISH_GRID = 100, 8
NO_SCORE = -1                      # below every valid score


class CampaignError(RuntimeError):
    pass


def totals(rounds):
    """New full seeds per round and in total, from the rounds' cohort sizes and ordinal ranges."""
    per = [k * (end - start) for k, start, end in rounds]
    return {'per_round': per, 'total': sum(per)}


def family_schedule(key, low32):
    """Frozen per-family offset h and odd stride d within 32 bits."""
    h = S.mix64((key ^ (low32 * 0x9E3779B97F4A7C15)) & S.M64) & S.M32
    d = (S.mix64((key ^ 0x5851F42D4C957F2D ^ (low32 * 0xC2B2AE3D27D4EB4F)) & S.M64) & S.M32) | 1
    return h, d


def _strip_paths(value):
    if isinstance(value, dict):
        return {k: _strip_paths(v) for k, v in value.items() if not (isinstance(v, str) and v.startswith('/'))}
    if isinstance(value, list):
        return [_strip_paths(v) for v in value]
    return value


def _pack(record):
    return zlib.compress(json.dumps(record, default=str, sort_keys=True).encode())


def _unpack(blob):
    return json.loads(zlib.decompress(blob))


# ---- evaluators ------------------------------------------------------------------------------
def biome_evidence(anchor):
    """Distinct sampled biome IDs at the selected center: the Overworld four-plane lattice and the
    Nether 64-block lattice, by numeric ID. complete is False when either sample is partial."""
    ow = anchor.get('biomes') or {}
    ne = anchor.get('nether_biomes') or {}
    ow_rows = (ow.get('sampling') or {}).get('samples') or []
    ne_rows = (ne.get('sampling') or {}).get('samples') or []
    ow_ids = {int(r['id']) for r in ow_rows}
    ne_ids = {int(r['id']) for r in ne_rows}
    complete = (bool(ow_rows) and bool((ow.get('sampling') or {}).get('complete_defined_lattice')) and
                bool(ne_rows) and ne.get('sample_count') == len(ne_rows))
    return {'biome_ids': len(ow_ids | ne_ids), 'overworld_biome_ids': len(ow_ids), 'nether_biome_ids': len(ne_ids),
            'biome_evidence_complete': complete}


def ranking_record(record):
    """Compact record the conventional comparator (Top50Tracker) ranks, plus tiebreak fields."""
    a = record['anchors'][0]
    viable = sum(bool(v.get('predicted_viable')) for group in ('required_structures', 'optional_structures',
                                                                'required_nether_structures')
                 for v in (a.get(group) or {}).values())
    keep = ('qualification', 'baseline_score_observed', 'deficit_categories', 'radial_key', 'origin_distance_squared',
            'evaluation_center', 'id')
    return {'seed': str(record['seed']), 'index': record['index'],
            'anchors': [{**{k: a.get(k) for k in keep}, 'viable_types': viable, **biome_evidence(a)}]}


class FullEvaluator:
    """One private build of the unchanged 26.70 dynamic-v3 predictor. threads is the native OpenMP
    team per sweep (runtime only; results do not depend on it)."""

    def __init__(self, name='upper', threads=1):
        from seed_search.realm.config import dynamic_v3_blueprint_config
        from seed_search.realm.native_batch import Prototype
        if name not in EVALUATORS:
            raise CampaignError(f'Unknown evaluator {name}; choose from {sorted(EVALUATORS)}')
        spec = EVALUATORS[name]
        build = BUILD_ROOT / spec['build']
        if build.is_symlink() or not build.is_dir():
            raise CampaignError(f'Evaluator build {build} is missing; see the README build commands')
        self.cfg = dynamic_v3_blueprint_config()
        self.proto = Prototype(str(build), self.cfg)
        ident = self.proto.identity
        self.trace = None
        if name == 'upper-trial':
            if ident.get('trial_trace_version') != 1:
                raise CampaignError('Missing Trial Chamber trace identity')
            self.trace = ctypes.CDLL(ident['extension']).nb_trial_trace
            self.trace.argtypes = [ctypes.c_void_p]
            self.trace.restype = ctypes.POINTER(ctypes.c_ubyte)
        if bool(ident.get('openmp')) != spec['openmp'] or ('upper_half_version' in ident) != spec['upper']:
            raise CampaignError(f'{build.name} does not match the {name} evaluator specification')
        if spec['upper']:
            base = json.loads((BUILD_ROOT / EVALUATORS['reference']['build'] / 'identity.json').read_text())
            if ident.get('upper_half_version') != 1 or ident.get('base_source_digest') != base['source_digest']:
                raise CampaignError('Upper-half build was made from different stock sources than the reference')
        if type(threads) is not int or not 1 <= threads <= 36 or (threads > 1 and not spec['openmp']):
            raise CampaignError('Native threads must be 1 for serial builds and 1-36 for OpenMP builds')
        self.name, self.threads, self.openmp = name, threads, spec['openmp']
        self.identity = {'kind': 'bedrock-26.70-full-predictor', 'evaluator': name, 'synthetic': False,
                         'prototype': _strip_paths(ident), 'config_digest': P.digest(self.cfg),
                         'ranking': RANKING,
                         'settings': {'retention': 'survivors', 'max_misses': 0, 'cutoff_score': 0,
                                      'refine_centers': True}}

    def evaluate(self, seeds, start):
        ffi = self.proto.ffi
        if ffi.sizeof('NBVerdict') != VERDICT.itemsize:
            raise CampaignError('Native verdict layout differs from the one receipts are verified with')
        with self.proto.sweep(seeds, threads=self.threads, retention='survivors', max_misses=0, cutoff_score=0,
                              refine_centers=True) as batch:
            records = batch.retained_records(start)
            receipt = batch.retention_receipt()
            if self.trace is not None:
                data = self.trace(int(ffi.cast('uintptr_t', batch.pointer)))
                stages = np.ctypeslib.as_array(data, shape=(len(seeds),))
                counts = np.bincount(stages, minlength=len(siblings.TRACE_NAMES))
                if len(counts) != len(siblings.TRACE_NAMES):
                    raise CampaignError('Unknown chamber diagnostic stage')
                receipt['trial_chambers'] = dict(zip(siblings.TRACE_NAMES, counts.tolist()))
            v = np.frombuffer(ffi.buffer(batch.pointer.verdicts, batch.pointer.count * VERDICT.itemsize), VERDICT)
            if not np.array_equal(v['seed'], seeds):
                raise CampaignError('Native verdicts are not in schedule order')
            receipt['verdicts'] = sparse_verdicts(v)
        if receipt['inputs'] != len(seeds) or receipt['retained_inputs'] != len(records) \
                or verdict_digest(seeds, receipt['verdicts']) != receipt['input_decisions_sha256']:
            raise CampaignError('Retention receipt disagrees with the scheduled inputs or its verdicts')
        out = []
        for r in records:
            off = r['index'] - start
            if not 0 <= off < len(seeds) or int(r['seed']) & S.M64 != int(seeds[off]):
                raise CampaignError('Returned seed/index association differs from the schedule')
            if r['anchors'] and r['anchors'][0].get('qualification') == 'PREDICTED':
                out.append((off, ranking_record(r), r))
        return out, receipt

    def polish(self, index, seed):
        from seed_search.realm.blueprint import evaluate_dynamic_seed
        return evaluate_dynamic_seed(index, int(seed), self.cfg, short_circuit=False, center_grid_step=POLISH_GRID)


class SyntheticEvaluator:
    """Test-only deterministic stand-in with coarse scores (ties) and empty families."""
    name, threads, openmp = 'synthetic', 1, True

    def __init__(self, rate=5, empty=()):
        self.rate, self.empty = rate, frozenset(empty)
        self.identity = {'kind': 'synthetic-test-only', 'evaluator': 'synthetic', 'rate': rate,
                         'empty': sorted(self.empty), 'synthetic': True, 'ranking': RANKING}

    def _record(self, index, seed, h):
        return {'seed': str(S.signed(seed)), 'index': index, 'anchors': [{
            'qualification': 'PREDICTED', 'baseline_score_observed': 650 + 25 * (h >> 8 & 7),
            'deficit_categories': [], 'radial_key': h >> 40 & 0xffff, 'origin_distance_squared': h >> 20 & 0xfffff,
            'evaluation_center': [0, 0], 'id': str(S.signed(seed)), 'viable_types': 10 + (h >> 4 & 3),
            'biome_ids': 30 + (h >> 12 & 7), 'overworld_biome_ids': 25 + (h >> 12 & 7), 'nether_biome_ids': 5,
            'biome_evidence_complete': True}]}

    def evaluate(self, seeds, start):
        out = []
        for off, seed in enumerate(int(s) for s in seeds):
            h = S.mix64(seed)
            if (seed & S.M32) not in self.empty and h % self.rate == 0:
                rec = self._record(start + off, seed, h)
                out.append((off, rec, rec))
        verdicts = [[off, 1, 1] for off, _, _ in out]
        return out, {'version': 'synthetic-receipt-v2', 'inputs': len(seeds), 'retained_inputs': len(out),
                     'retained_anchors': len(out), 'discovered_anchors': len(out), 'verdicts': verdicts,
                     'input_decisions_sha256': verdict_digest(np.asarray(seeds, dtype=np.uint64), verdicts)}

    def polish(self, index, seed):
        rec = self._record(index, int(seed) & S.M64, S.mix64(int(seed) & S.M64))
        rec['anchors'][0]['baseline_score_observed'] += 1
        rec['polished'] = 'synthetic'
        return rec


def rank_of(evaluator_identity, record):
    """The ranking record a stored full record must reproduce."""
    return record if evaluator_identity.get('synthetic') else ranking_record(record)


_PROCESS_EVALUATOR = None


def _process_init(name):
    global _PROCESS_EVALUATOR
    _PROCESS_EVALUATOR = FullEvaluator(name, 1)


def _process_evaluate(unit, task):
    pos, a, b = task
    return task, _PROCESS_EVALUATOR.evaluate(unit_seeds(unit, a, b), a)


# ---- schema ---------------------------------------------------------------------------------
DDL = '''
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE units (pos INTEGER PRIMARY KEY, kind TEXT NOT NULL, low32 INTEGER, offset INTEGER, stride INTEGER,
                    run_key TEXT, labels TEXT NOT NULL);
CREATE TABLE rounds (round INTEGER PRIMARY KEY, start INTEGER NOT NULL, end INTEGER NOT NULL, cohort TEXT NOT NULL,
                     decision TEXT);
CREATE TABLE coverage (round INTEGER NOT NULL, pos INTEGER NOT NULL, cursor INTEGER NOT NULL, PRIMARY KEY (round, pos));
CREATE TABLE results (seed TEXT PRIMARY KEY, pos INTEGER NOT NULL, ordinal INTEGER NOT NULL, round INTEGER NOT NULL,
                      score INTEGER NOT NULL, ranking TEXT NOT NULL, record BLOB NOT NULL);
CREATE INDEX results_family ON results (pos, round);
CREATE INDEX results_chunk ON results (round, pos, ordinal);
CREATE TABLE receipts (seq INTEGER PRIMARY KEY, round INTEGER NOT NULL, pos INTEGER NOT NULL, start INTEGER NOT NULL,
                       end INTEGER NOT NULL, inputs INTEGER NOT NULL, retained INTEGER NOT NULL, qualifying INTEGER NOT NULL,
                       digest TEXT NOT NULL, results_digest TEXT NOT NULL, receipt TEXT NOT NULL, verdicts BLOB NOT NULL,
                       row_digest TEXT NOT NULL);
CREATE INDEX receipts_unit ON receipts (round, pos, start);
CREATE TABLE commits (seq INTEGER PRIMARY KEY, at TEXT, chunks INTEGER, seeds INTEGER, lag_seconds REAL, workers INTEGER,
                      threads INTEGER, mode TEXT);
CREATE TABLE polished (rank INTEGER PRIMARY KEY, seed TEXT NOT NULL, baseline TEXT NOT NULL, record BLOB NOT NULL);
'''


def connect(path, readonly=False):
    from .store import connect as c
    return c(path, readonly)


def meta(conn):
    return {k: v for k, v in conn.execute('SELECT key, value FROM meta')}


def unit_seeds(unit, a, b):
    if unit['kind'] in ('sibling32', 'sibling48'):
        return siblings.seeds(unit, a, b)
    if unit['kind'] == 'family':
        return S.full_seeds(unit['low32'], unit['offset'], unit['stride'], a, b)
    from seed_search.realm.native_batch import seeds_np
    return np.ascontiguousarray(seeds_np(a, b, int(unit['run_key'])).view(np.uint64))


def create(run_id, *, preset, units, source, evaluator, key, root=runs.RUNS_ROOT, fixture=None, rounds=None,
           explicit_ok=False):
    """units: list of dicts (kind family: low32 and labels; kind permutation: run_key). Families get
    their frozen (h, d) from key unless given explicitly (fixture only)."""
    spec = PRESETS.get(preset) if rounds is None else {'rounds': rounds, 'fixture': fixture}
    if spec is None:
        raise CampaignError(f'Unknown preset {preset}')
    rounds = [tuple(r) for r in spec['rounds']]
    fixture = bool(spec['fixture'] or fixture or evaluator.identity.get('synthetic') or source.get('fixture'))
    prev_end, prev_k = rounds[0][1], None
    for k, a, b in rounds:
        if a != prev_end or not a < b <= 1 << 32 or k < 1 or (prev_k is not None and k > prev_k):
            raise CampaignError('Rounds must be contiguous, shrinking and within [0, 2^32)')
        prev_end, prev_k = b, k
    if len(units) < rounds[0][0]:
        raise CampaignError(f'Preset needs {rounds[0][0]} units; the source provides {len(units)}')
    units = units[:rounds[0][0]]
    seen = set()
    for u in units:
        if u['kind'] == 'family':
            if u['low32'] in seen:
                raise CampaignError('Duplicate low32 in the unit list')
            seen.add(u['low32'])
            if 'offset' not in u:
                u['offset'], u['stride'] = family_schedule(key, u['low32'])
            elif not (fixture or explicit_ok):
                raise CampaignError('Explicit family schedules are test-only (or paired copies for arm B)')
            S.upper_half(u['offset'], u['stride'], 0)
    ident = {'schema': SCHEMA, 'preset': preset, 'rounds': [list(r) for r in rounds],
             'comparator': COMPARATOR if len(rounds) > 1 else None, 'source': source, 'key': str(key),
             'units': {'count': len(units), 'digest': P.digest([[u['kind'], u.get('low32'), u.get('offset'), u.get('stride'),
                                                                 u.get('run_key')] for u in units])},
             'evaluator': evaluator.identity, 'polish': {'capacity': POLISH_CAPACITY, 'grid_step': POLISH_GRID},
             'fixture': fixture, 'production_eligible': not fixture}
    path = runs.create(run_id, 'campaign', fixture=fixture, root=root,
                       extra={'preset': preset, 'identity_digest': P.digest(ident),
                              'totals': totals(rounds), 'evaluator': evaluator.name})
    conn = connect(path / 'campaign.sqlite')
    conn.executescript(DDL)
    conn.execute('BEGIN IMMEDIATE')
    conn.executemany('INSERT INTO meta VALUES (?, ?)', [
        ('schema', SCHEMA), ('identity', P.canonical(ident)), ('identity_digest', P.digest(ident)),
        ('status', 'incomplete'), ('status_reason', 'created'), ('round', '1'), ('polish', 'pending')])
    conn.executemany('INSERT INTO units VALUES (?, ?, ?, ?, ?, ?, ?)', [
        (pos, u['kind'], u.get('low32'), u.get('offset'), u.get('stride'), u.get('run_key'),
         json.dumps(u.get('labels', []))) for pos, u in enumerate(units)])
    k, a, b = rounds[0]
    conn.execute('INSERT INTO rounds VALUES (1, ?, ?, ?, NULL)', (a, b, json.dumps(list(range(k)))))
    conn.executemany('INSERT INTO coverage VALUES (1, ?, ?)', [(pos, a) for pos in range(k)])
    conn.execute('COMMIT')
    conn.close()
    return path


def results_digest(rows):
    """rows: (seed, ordinal, score, ranking, record blob) of one receipt, in ordinal order."""
    import hashlib
    return P.digest([[seed, ordinal, score, ranking, hashlib.sha256(blob).hexdigest()]
                     for seed, ordinal, score, ranking, blob in rows])


def sparse_verdicts(v):
    """[[offset, anchors, retained], ...] for the verdicts that are not (seed, 0, 0)."""
    nz = np.flatnonzero((v['anchors'] != 0) | (v['retained'] != 0))
    return [[int(o), int(v['anchors'][o]), int(v['retained'][o])] for o in nz]


def verdict_digest(seeds, verdicts):
    """SHA-256 of the native verdict buffer (VERDICT records: seed, then anchors and retained as one
    little-endian 64-bit word) rebuilt from the scheduled seeds and the sparse verdicts."""
    buf = np.zeros(2 * len(seeds), dtype='<u8')
    buf[0::2] = seeds
    if verdicts:
        o = np.asarray(verdicts, dtype=np.uint64)
        buf[2 * o[:, 0] + 1] = o[:, 1] | (o[:, 2] << np.uint64(32))
    return hashlib.sha256(buf.view(np.uint8)).hexdigest()


TELEMETRY = ('stage_seconds', 'total_seconds', 'worker_cpu_seconds', 'worker_peak_rss_bytes', 'worker_pid')


def evaluation_view(seeds, out, receipt):
    """What two evaluations of the same inputs must agree on: input identity and order, the whole
    native receipt (decision digest, retained and discovered anchors), the sparse verdicts and every
    qualifying record (centers, scores, biome evidence), runtime telemetry excluded."""
    return {'inputs_sha256': hashlib.sha256(np.ascontiguousarray(seeds, dtype='<u8').view(np.uint8)).hexdigest(),
            'receipt': {k: receipt[k] for k in RECEIPT_FIELDS}, 'verdicts': receipt['verdicts'],
            'records': [[off, json.loads(json.dumps({k: v for k, v in rec.items() if k not in TELEMETRY}, default=str))]
                        for off, _, rec in out]}


def row_digest(row):
    """Commitment to every stored column of a receipt (seq excluded)."""
    return P.digest([*row[:-1], hashlib.sha256(row[-1]).hexdigest()])


def receipt_problem(receipt, verdicts, a, b, qualifying_offsets, *, trace=False):
    """Why a stored native receipt is inconsistent with its interval, verdicts and results (or None).
    Reconstructible: the inputs (schedule), the verdict buffer (schedule + sparse verdicts) and so
    the native digest, the counts. Not reconstructible: whether a rejected seed's verdict is what
    the predictor would return; only re-evaluation (verify --reevaluate) checks that."""
    fields = set(RECEIPT_FIELDS)
    if trace:
        fields.add('trial_chambers')
        counts = receipt.get('trial_chambers')
        if (not isinstance(counts, dict) or set(counts) != set(siblings.TRACE_NAMES)
                or any(type(n) is not int or n < 0 for n in counts.values())
                or sum(counts.values()) != b - a or counts['some_cell_passed'] < len(qualifying_offsets)):
            return 'inconsistent Trial Chamber diagnostics'
    if set(receipt) != fields or receipt['version'] not in RECEIPT_VERSIONS or receipt['inputs'] != b - a:
        return 'fields, version or input count'
    offs = [o for o, _, _ in verdicts]
    if offs != sorted(set(offs)) or any(not 0 <= o < b - a or (n, k) == (0, 0) or min(n, k) < 0 for o, n, k in verdicts):
        return 'sparse verdicts are not ordered distinct nonzero offsets of the interval'
    if sum(n for _, n, _ in verdicts) != receipt['discovered_anchors'] or \
            sum(k for _, _, k in verdicts) != receipt['retained_anchors'] or \
            sum(k > 0 for _, _, k in verdicts) != receipt['retained_inputs']:
        return 'anchor and retained counts disagree with the verdicts'
    retained = {o for o, _, k in verdicts if k > 0}
    if not set(qualifying_offsets) <= retained:
        return 'a qualifying result was not retained by its verdict'
    return None


def promotion_key(m):
    return (-m['best_score'], -m['n750'], -m['n700'], -m['n650'], -m['total'], -m['viable_types'], -m['biome_ids'],
            m['low32'] if m['low32'] is not None else m['pos'])


PROMOTION_FIELDS = ('best_score', 'n750', 'n700', 'n650', 'total', 'viable_types', 'biome_ids', 'low32')


def metrics(conn, pos, low32, through):
    """Cumulative family metrics over rounds 1..through."""
    from seed_search.realm.top_tracker import Top50Tracker
    rows = conn.execute('SELECT score, ranking FROM results WHERE pos = ? AND round <= ?', (pos, through)).fetchall()
    m = {'pos': pos, 'low32': low32, 'total': len(rows), 'best_score': NO_SCORE, 'n750': 0, 'n700': 0, 'n650': 0,
         'viable_types': 0, 'biome_ids': 0, 'best_seed': None}
    if rows:
        tracker = Top50Tracker(capacity=1)
        for score, ranking in rows:
            tracker.observe(json.loads(ranking))
        best = tracker.top_records()[0]
        a = best['anchors'][0]
        scores = [s for s, _ in rows]
        m.update(best_score=max(scores), n750=sum(s >= 750 for s in scores), n700=sum(s >= 700 for s in scores),
                 n650=sum(s >= 650 for s in scores), viable_types=a['viable_types'], biome_ids=a['biome_ids'],
                 best_seed=best['seed'])
    return m


def _decide(ranked, k):
    reasons = []
    for i, m in enumerate(ranked):
        other = ranked[k] if i < k and k < len(ranked) else ranked[k - 1] if i >= k else None
        field = None
        if other is not None:
            field = next((f for f, x, y in zip(PROMOTION_FIELDS, promotion_key(m), promotion_key(other)) if x != y), None)
        reasons.append({'pos': m['pos'], 'low32': m['low32'], 'rank': i + 1, 'promoted': i < k,
                        'boundary_field': field, 'metrics': m})
    return reasons


class Campaign:
    """evaluator None opens for verification only (no evaluation, no polish)."""

    def __init__(self, path, evaluator, *, hook=None):
        self.path, self.ev, self.hook = path, evaluator, hook or (lambda name: None)
        self._lock = runs.writer_lock(path)

    def __enter__(self):
        self._lock.__enter__()
        try:
            self.conn = connect(self.path / 'campaign.sqlite')
            m = meta(self.conn)
            self.identity = json.loads(m['identity'])
            if m.get('schema') != SCHEMA:
                raise CampaignError(f"Campaign schema {m.get('schema')} is not {SCHEMA}; recreate the campaign "
                                    'with this version (older campaigns are kept read-only, never upgraded)')
            if P.digest(self.identity) != m['identity_digest']:
                raise CampaignError('Campaign identity is corrupt')
            if self.ev is not None and P.canonical(self.identity['evaluator']) != P.canonical(self.ev.identity):
                raise CampaignError('Evaluator identity differs from the one this campaign was started with')
            _, info = runs.open_run(self.path.name, 'campaign', root=self.path.parent)
            if info.get('identity_digest') != m['identity_digest']:
                raise CampaignError('run.json and campaign.sqlite disagree on identity')
            self.units = {pos: {'pos': pos, 'kind': k, 'low32': l, 'offset': o, 'stride': d, 'run_key': rk,
                                'labels': json.loads(lb)}
                          for pos, k, l, o, d, rk, lb in self.conn.execute('SELECT * FROM units ORDER BY pos')}
            listed = [[u['kind'], u['low32'], u['offset'], u['stride'], u['run_key']] for u in self.units.values()]
            if self.identity['units'] != {'count': len(listed), 'digest': P.digest(listed)}:
                raise CampaignError('Unit schedule differs from the campaign identity')
            if self.identity['preset'] == 'historical-siblings-v1':
                siblings.validate(self.identity, self.units)
            self.traced = self.identity['evaluator'].get('evaluator') == 'upper-trial'
            self.receipt_fields = RECEIPT_FIELDS + (('trial_chambers',) if self.traced else ())
            self.check()
        except BaseException:
            if getattr(self, 'conn', None):
                self.conn.close()
            self._lock.__exit__(None, None, None)
            raise
        return self

    def __exit__(self, *exc):
        self.conn.close()
        self._lock.__exit__(*exc)

    def check(self, full=False):
        """Structure, counts and completion on every open; record-level verification of receipts not
        verified yet (of all of them, and every promotion decision recomputed, when full)."""
        rounds, conn = self.identity['rounds'], self.conn
        m = meta(conn)
        cur, last = int(m['round']), len(rounds)
        stored = conn.execute('SELECT round, start, end, cohort, decision FROM rounds ORDER BY round').fetchall()
        if [row[0] for row in stored] != list(range(1, cur + 1)) or not 1 <= cur <= last:
            raise CampaignError('Round records are not contiguous or exceed the preset')
        if json.loads(stored[0][3]) != list(range(rounds[0][0])) or sorted(self.units) != list(range(rounds[0][0])):
            raise CampaignError('Round 1 cohort differs from the frozen unit schedule')
        for r, a, b, cohort, decision in stored:
            cohort = json.loads(cohort)
            k, a0, b0 = rounds[r - 1]
            if (a, b) != (a0, b0) or len(cohort) != k or len(set(cohort)) != k or not set(cohort) <= set(self.units):
                raise CampaignError(f'Round {r} differs from the preset')
            if r < cur and (decision is None or json.loads(decision)['promoted'] != json.loads(stored[r][3])):
                raise CampaignError(f'Round {r + 1} cohort differs from the recorded promotion')
            if decision is not None and r == cur and r != last:
                raise CampaignError(f'Round {r} is decided but the next round was never opened')
            cov = dict(conn.execute('SELECT pos, cursor FROM coverage WHERE round = ?', (r,)).fetchall())
            if sorted(cov) != sorted(cohort) or any(not a <= c <= b for c in cov.values()):
                raise CampaignError(f'Round {r} coverage is inconsistent')
            if decision is not None and any(c != b for c in cov.values()):
                raise CampaignError(f'Round {r} was decided without complete coverage')
        final = stored[-1][4] is not None and cur == last
        if m['status'] == 'complete' and not final:
            raise CampaignError('Status says complete but the final round is not decided')
        if conn.execute('SELECT COUNT(*) FROM receipts WHERE end <= start OR inputs != end - start OR qualifying < 0 '
                        'OR qualifying > retained OR retained > inputs').fetchone()[0]:
            raise CampaignError('A receipt\'s interval or counts are invalid')
        cov = {(r, pos): c for r, pos, c in conn.execute('SELECT round, pos, cursor FROM coverage')}
        bounds = {r: (a, b) for r, a, b, _, _ in stored}
        unit, edge = None, None
        for r, pos, a, b in conn.execute('SELECT round, pos, start, end FROM receipts ORDER BY round, pos, start'):
            if (r, pos) != unit:
                if unit is not None and edge != cov[unit]:
                    raise CampaignError(f'Round {unit[0]} unit {unit[1]}: receipts do not tile [start, cursor)')
                if (r, pos) not in cov:
                    raise CampaignError('A receipt belongs to no scheduled unit')
                unit, edge = (r, pos), bounds[r][0]
            if a != edge:
                raise CampaignError(f'Round {r} unit {pos}: receipts do not tile [start, cursor)')
            edge = b
        tiled = {u for u in cov if conn.execute('SELECT 1 FROM receipts WHERE round = ? AND pos = ? LIMIT 1', u).fetchone()}
        if (unit is not None and edge != cov[unit]) or any(cov[u] != bounds[u[0]][0] for u in set(cov) - tiled):
            raise CampaignError('Receipts do not tile every unit\'s [start, cursor)')
        n_receipts, seeds, qualifying = conn.execute(
            'SELECT COUNT(*), COALESCE(SUM(end - start), 0), COALESCE(SUM(qualifying), 0) FROM receipts').fetchone()
        if conn.execute('SELECT COUNT(*) FROM results').fetchone()[0] != qualifying:
            raise CampaignError('Saved results disagree with the receipts\' qualifying counts')
        if conn.execute('SELECT COALESCE(SUM(chunks), 0), COALESCE(SUM(seeds), 0) FROM commits').fetchone() != (n_receipts, seeds):
            raise CampaignError('Commit statistics disagree with the receipts')
        if final and seeds != totals(rounds)['total']:
            raise CampaignError('Evaluated seed count differs from the preset arithmetic')
        done = 0 if full else int(m.get('verified_seq', 0))
        last_seq = self._verify_receipts(done)
        if full:
            for r, *_rest, decision in stored:
                if decision is not None and P.canonical(json.loads(decision)) != P.canonical(self.decision(r)):
                    raise CampaignError(f'Round {r} promotion decision differs from the saved evidence')
        if last_seq is not None and last_seq != int(m.get('verified_seq', 0)):
            conn.execute('BEGIN IMMEDIATE')
            conn.execute("INSERT OR REPLACE INTO meta VALUES ('verified_seq', ?)", (str(last_seq),))
            conn.execute('COMMIT')

    def _verify_receipts(self, after, batch=512):
        """Record-level verification of receipts with seq > after, streamed in batches; the verdict
        digests (most of the cost) run on a thread pool (hashlib releases the GIL)."""
        q = ('SELECT seq, round, pos, start, end, inputs, retained, qualifying, digest, results_digest, receipt, '
             'verdicts, row_digest FROM receipts WHERE seq > ? ORDER BY seq')
        last, rows = None, self.conn.execute(q, (after,))

        def native(w):
            seq, pos, a, b, verdicts, digest = w
            return verdict_digest(unit_seeds(self.units[pos], a, b), verdicts) == digest
        with ThreadPoolExecutor(max_workers=min(16, os.cpu_count() or 1)) as pool:
            while chunk := rows.fetchmany(batch):
                work = [self._receipt_work(row) for row in chunk]
                for w, ok in zip(work, pool.map(native, work)):
                    if not ok:
                        raise CampaignError(f'Receipt {w[0]}: native decision digest differs from its verdicts')
                last = chunk[-1][0]
        return last

    def _receipt_work(self, row):
        seq, r, pos, a, b, inputs, retained, qualifying, digest, res_digest, receipt, blob, rd = row
        if row_digest(row[1:-1]) != rd:
            raise CampaignError(f'Receipt {seq}: stored columns differ from those committed')
        try:
            native, verdicts = json.loads(receipt), json.loads(zlib.decompress(blob))
        except (zlib.error, ValueError) as exc:
            raise CampaignError(f'Receipt {seq}: unreadable receipt or verdicts') from exc
        if (native.get('inputs'), native.get('retained_inputs'), native.get('input_decisions_sha256')) != \
                (inputs, retained, digest):
            raise CampaignError(f'Receipt {seq}: native receipt differs from its columns')
        offsets = self._verify_results(seq, r, pos, a, b, qualifying, res_digest)
        problem = receipt_problem(native, verdicts, a, b, offsets, trace=self.traced)
        if problem:
            raise CampaignError(f'Receipt {seq}: {problem}')
        return seq, pos, a, b, verdicts, digest

    def _verify_results(self, seq, r, pos, a, b, qualifying, digest):
        # No query for a receipt without results: a row moved into its interval leaves its own
        # receipt short (that receipt fails), and the global count catches an added one.
        rows = [] if qualifying == 0 else self.conn.execute(
            'SELECT seed, ordinal, score, ranking, record FROM results '
            'WHERE round = ? AND pos = ? AND ordinal >= ? AND ordinal < ? ORDER BY ordinal', (r, pos, a, b)).fetchall()
        if len(rows) != qualifying or results_digest(rows) != digest:
            raise CampaignError(f'Receipt {seq}: saved results differ from those committed')
        expected = unit_seeds(self.units[pos], a, b) if rows else None
        for seed, ordinal, score, ranking, blob in rows:
            try:
                record = _unpack(blob)
            except (zlib.error, ValueError) as exc:
                raise CampaignError(f'Receipt {seq}: an unreadable record') from exc
            if seed != str(S.signed(int(expected[ordinal - a]))) or str(record.get('seed')) != seed \
                    or record.get('index') != ordinal:
                raise CampaignError(f'Receipt {seq}: seed {seed} is not scheduled at ordinal {ordinal}')
            rank = rank_of(self.identity['evaluator'], record)
            a0 = rank['anchors'][0]
            if P.canonical(rank) != ranking or score != int(a0['baseline_score_observed']) \
                    or a0.get('qualification') != 'PREDICTED':
                raise CampaignError(f'Receipt {seq}: ranking or score of {seed} differs from its record')
        return [o - a for _, o, _, _, _ in rows]

    def reevaluate(self, count):
        """Re-run the recorded evaluator on `count` evenly spaced receipts and require identical native
        receipts, verdicts and qualifying records: the only check that covers rejected seeds."""
        if self.ev is None:
            raise CampaignError('Re-evaluation needs the campaign\'s evaluator')
        seqs = [s for s, in self.conn.execute('SELECT seq FROM receipts ORDER BY seq')]
        n = min(count, len(seqs))
        picked = sorted({seqs[(i * len(seqs)) // n] for i in range(n)}) if n else []
        for seq in picked:
            r, pos, a, b, receipt, blob = self.conn.execute(
                'SELECT round, pos, start, end, receipt, verdicts FROM receipts WHERE seq = ?', (seq,)).fetchone()
            results, fresh = self.ev.evaluate(unit_seeds(self.units[pos], a, b), a)
            stored = self.conn.execute('SELECT ordinal, ranking FROM results WHERE round = ? AND pos = ? AND ordinal >= ? '
                                       'AND ordinal < ? ORDER BY ordinal', (r, pos, a, b)).fetchall()
            if P.canonical({k: fresh[k] for k in self.receipt_fields}) != receipt \
                    or fresh['verdicts'] != json.loads(zlib.decompress(blob)) \
                    or [(a + off, P.canonical(rk)) for off, rk, _ in results] != stored:
                raise CampaignError(f'Receipt {seq}: re-evaluation differs from the stored receipt or results')
        return {'reevaluated_receipts': len(picked), 'reevaluated_seeds': sum(
            self.conn.execute('SELECT end - start FROM receipts WHERE seq = ?', (q,)).fetchone()[0] for q in picked)}

    def decision(self, r):
        rounds = self.identity['rounds']
        cohort = json.loads(self.conn.execute('SELECT cohort FROM rounds WHERE round = ?', (r,)).fetchone()[0])
        ranked = sorted((metrics(self.conn, pos, self.units[pos]['low32'], r) for pos in cohort), key=promotion_key)
        last = r == len(rounds)
        k = len(cohort) if last else rounds[r][0]
        return {'comparator': COMPARATOR, 'round': r, 'ranked': _decide(ranked, k),
                'promoted': [m['pos'] for m in ranked[:k]] if not last else None}

    def set_status(self, status, reason):
        self.conn.execute('BEGIN IMMEDIATE')
        self.conn.executemany('INSERT OR REPLACE INTO meta VALUES (?, ?)', [('status', status), ('status_reason', reason)])
        self.conn.execute('COMMIT')

    def tasks(self, r):
        a, b = self.identity['rounds'][r - 1][1:]
        cohort = json.loads(self.conn.execute('SELECT cohort FROM rounds WHERE round = ?', (r,)).fetchone()[0])
        cov = dict(self.conn.execute('SELECT pos, cursor FROM coverage WHERE round = ?', (r,)).fetchall())
        for pos in cohort:
            for s in range(cov[pos], b, CHUNK):
                yield pos, s, min(s + CHUNK, b)

    def _evaluate(self, task):
        pos, a, b = task
        seeds = unit_seeds(self.units[pos], a, b)
        return task, self.ev.evaluate(seeds, a)

    def _commit(self, r, done, mode, since):
        self.hook('before_commit')
        conn = self.conn
        conn.execute('BEGIN IMMEDIATE')
        try:
            seeds = 0
            for (pos, a, b), (results, receipt) in done:
                cur = conn.execute('SELECT cursor FROM coverage WHERE round = ? AND pos = ?', (r, pos)).fetchone()[0]
                if cur != a:
                    raise CampaignError(f'Non-contiguous commit for unit {pos}: cursor {cur}, chunk {a}')
                if receipt['inputs'] != b - a:
                    raise CampaignError(f'Unit {pos} chunk {a}: receipt covers {receipt["inputs"]} inputs, not {b - a}')
                rows = sorted(((ranking['seed'], a + off, int(ranking['anchors'][0]['baseline_score_observed']),
                                P.canonical(ranking), _pack(record)) for off, ranking, record in results),
                              key=lambda row: row[1])
                conn.executemany('INSERT INTO results VALUES (?, ?, ?, ?, ?, ?, ?)',
                                 [(seed, pos, o, r, sc, rk, blob) for seed, o, sc, rk, blob in rows])
                conn.execute('UPDATE coverage SET cursor = ? WHERE round = ? AND pos = ?', (b, r, pos))
                native = {k: receipt[k] for k in self.receipt_fields}
                problem = receipt_problem(native, receipt['verdicts'], a, b, [o - a for _, o, _, _, _ in rows],
                                          trace=self.traced)
                if problem:
                    raise CampaignError(f'Unit {pos} chunk {a}: receipt {problem}')
                row = (r, pos, a, b, receipt['inputs'], receipt['retained_inputs'], len(rows),
                       receipt['input_decisions_sha256'], results_digest(rows), P.canonical(native),
                       zlib.compress(P.canonical(receipt['verdicts']).encode()))
                conn.execute('INSERT INTO receipts (round, pos, start, end, inputs, retained, qualifying, digest, '
                             'results_digest, receipt, verdicts, row_digest) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                             (*row, row_digest(row)))
                seeds += b - a
            conn.execute('INSERT INTO commits (at, chunks, seeds, lag_seconds, workers, threads, mode) '
                         'VALUES (?, ?, ?, ?, ?, ?, ?)',
                         (time.strftime('%Y-%m-%dT%H:%M:%S%z'), len(done), seeds, time.monotonic() - since,
                          mode['workers'], mode['threads'], mode['pool']))
            self.hook('inside_commit')
            conn.execute('COMMIT')
        except BaseException:
            conn.execute('ROLLBACK')
            raise
        self.hook('after_commit')

    def promote(self, r):
        """One transaction: rank the cohort on all results of rounds 1..r, record the decision and
        open the next round (or finish)."""
        rounds = self.identity['rounds']
        decision = self.decision(r)
        last = r == len(rounds)
        self.hook('before_promotion_commit')
        conn = self.conn
        conn.execute('BEGIN IMMEDIATE')
        try:
            conn.execute('UPDATE rounds SET decision = ? WHERE round = ?', (P.canonical(decision), r))
            if not last:
                a, b = rounds[r][1:]
                nxt = decision['promoted']
                conn.execute('INSERT INTO rounds VALUES (?, ?, ?, ?, NULL)', (r + 1, a, b, json.dumps(nxt)))
                conn.executemany('INSERT INTO coverage VALUES (?, ?, ?)', [(r + 1, pos, a) for pos in nxt])
                conn.execute("INSERT OR REPLACE INTO meta VALUES ('round', ?)", (str(r + 1),))
            self.hook('inside_promotion_commit')
            conn.execute('COMMIT')
        except BaseException:
            conn.execute('ROLLBACK')
            raise
        self.hook('after_promotion_commit')

    def _pool(self, workers):
        """Concurrent sweeps: threads for OpenMP builds (their shared state is atomic and the call
        releases the GIL), spawned processes for serial builds (whose diagnostic counters are plain
        statics), and no pool for one worker."""
        threads = self.ev.threads
        if workers * threads > (os.cpu_count() or 1):
            raise CampaignError(f'{workers} workers x {threads} native threads exceeds {os.cpu_count()} logical CPUs')
        if workers == 1 or self.ev.openmp:
            return {'workers': workers, 'threads': threads, 'pool': 'threads'}, ThreadPoolExecutor(max_workers=workers)
        return ({'workers': workers, 'threads': 1, 'pool': 'processes'},
                ProcessPoolExecutor(max_workers=workers, mp_context=multiprocessing.get_context('spawn'),
                                    initializer=_process_init, initargs=(self.ev.name,)))

    def _submit(self, pool, mode, task):
        if mode['pool'] == 'processes':
            return pool.submit(_process_evaluate, self.units[task[0]], task)
        return pool.submit(self._evaluate, task)

    def run(self, *, workers, stop=lambda: False, limit=None):
        if self.ev is None:
            raise CampaignError('Opened for verification only')
        if type(workers) is not int or not 1 <= workers <= 64:
            raise CampaignError('Workers must be in [1, 64]')
        mode, executor = self._pool(workers)
        runs.clear_pause(self.path)
        self.set_status('incomplete', f'evaluating with {workers} workers x {mode["threads"]} native threads '
                                      f'({self.ev.name}, {mode["pool"]})')
        budget, reason, verified = limit, None, False
        last_guard = time.monotonic()
        try:
            with executor as pool:
                while reason is None:
                    r = int(meta(self.conn)['round'])
                    decided = self.conn.execute('SELECT decision FROM rounds WHERE round = ?', (r,)).fetchone()[0]
                    if decided is not None:
                        if r != len(self.identity['rounds']):
                            raise CampaignError(f'Round {r} is decided but the next round was never opened')
                        break                           # final round decided (status may lag): complete
                    inflight, done, since = [], [], time.monotonic()
                    tasks = self.tasks(r)
                    exhausted = False
                    while True:
                        while not exhausted and len(inflight) < 2 * workers and reason is None:
                            if runs.pause_requested(self.path):
                                reason = 'pause requested'
                            elif stop():
                                reason = 'stopped by signal'
                            elif budget is not None and budget <= 0:
                                reason = 'seed limit for this invocation reached'
                            elif time.monotonic() - last_guard >= 30:
                                last_guard = time.monotonic()
                                if guard.original_activity()['state'] != 'idle':
                                    reason = 'yielded: original search is active'
                            if reason:
                                break
                            task = next(tasks, None)
                            if task is None:
                                exhausted = True
                                break
                            if budget is not None:
                                task = (task[0], task[1], min(task[2], task[1] + budget))
                                budget -= task[2] - task[1]
                            inflight.append(self._submit(pool, mode, task))
                        if not inflight:
                            break
                        done.append(inflight.pop(0).result())     # ordered coordinator
                        if time.monotonic() - since >= COMMIT_SECONDS:
                            self._commit(r, done, mode, since)
                            done, since = [], time.monotonic()
                    if done:
                        self._commit(r, done, mode, since)
                    if reason is None:
                        self.check(full=True)
                        self.promote(r)
                        verified = r == len(self.identity['rounds'])   # nothing but the decision changed since
        except BaseException as exc:
            try:
                self.set_status('failed', f'{type(exc).__name__}: {exc}'[:500])
            except Exception:
                pass
            raise
        if reason:
            self.set_status('paused', reason)
            return 'paused'
        if not verified:                                # e.g. resumed after the final decision was committed
            self.check(full=True)
        self.set_status('complete', 'verified coverage, results and decisions of every round')
        return 'complete'

    # ---- leaderboard and polish -------------------------------------------------------------
    def leaderboard(self, capacity=POLISH_CAPACITY):
        return leaderboard(self.conn, capacity)

    def polish(self, stop=lambda: False):
        if self.ev is None:
            raise CampaignError('Opened for verification only')
        if meta(self.conn)['status'] != 'complete':
            raise CampaignError('Polish runs once after coverage completes')
        if meta(self.conn)['polish'] == 'complete':
            self._export_polish()
            return 'already polished'
        finalists = self.leaderboard()
        rows = []
        for rank, base in enumerate(finalists, 1):
            if stop():
                raise CampaignError('Stopped before polish commit')
            refined = self.ev.polish(base['index'], base['seed'])
            if not refined.get('anchors'):
                raise CampaignError(f'Finalist {base["seed"]} has no eligible refined center')
            refined['raw_rank'] = rank
            refined['baseline'] = base['anchors'][0]
            rows.append((rank, base['seed'], P.canonical(base), _pack(refined)))
        self.conn.execute('BEGIN IMMEDIATE')
        self.conn.execute('DELETE FROM polished')
        self.conn.executemany('INSERT INTO polished VALUES (?, ?, ?, ?)', rows)
        self.conn.execute("INSERT OR REPLACE INTO meta VALUES ('polish', 'complete')")
        self.conn.execute('COMMIT')
        self._export_polish()
        return 'polished'

    def _export_polish(self):
        # A crash may leave the transaction committed before the JSON rename.
        from seed_search.realm.top_tracker import Top50Tracker
        tracker = Top50Tracker(capacity=POLISH_CAPACITY)
        finalists = []
        for rank, seed, base, record in self.conn.execute('SELECT rank, seed, baseline, record FROM polished ORDER BY rank'):
            finalists.append(json.loads(base))
            refined = _unpack(record)
            if (rank != len(finalists) or rank != refined['raw_rank'] or seed != str(refined['seed'])
                    or seed != str(finalists[-1]['seed']) or refined['baseline'] != finalists[-1]['anchors'][0]):
                raise CampaignError('Polish export identity mismatch')
            tracker.observe(ranking_record(refined) if 'viable_types' not in refined['anchors'][0] else refined)
        if finalists != self.leaderboard():
            raise CampaignError('Committed polish does not match the finalists')
        out = {'population': f'first {POLISH_CAPACITY} distinct seeds of the combined campaign population by the '
                             'conventional comparator', 'grid_step': POLISH_GRID,
               'identity_digest': meta(self.conn)['identity_digest'], 'fixture': self.identity['fixture'],
               'baseline': finalists, 'polished_ranked': tracker.top_records()}
        runs.atomic_write(self.path / 'polished.json', json.dumps(out, default=str, sort_keys=True) + '\n')



def leaderboard(conn, capacity=POLISH_CAPACITY):
    from seed_search.realm.top_tracker import Top50Tracker
    tracker = Top50Tracker(capacity=capacity)
    for (ranking,) in conn.execute('SELECT ranking FROM results ORDER BY seed'):
        tracker.observe(json.loads(ranking))
    return tracker.top_records()


def verify(path, reevaluate=0, threads=1):
    """Full record-level verification of every receipt, result and promotion decision; optionally
    re-evaluate a sample of receipts with the recorded evaluator."""
    ev = None
    if reevaluate:
        _, info = runs.open_run(path.name, 'campaign', root=path.parent)
        ev = evaluator_for(info['evaluator'], threads)
    with Campaign(path, ev) as c:
        c.check(full=True)
        n = c.conn.execute('SELECT COUNT(*), (SELECT COUNT(*) FROM results) FROM receipts').fetchone()
        out = {'run': path.name, 'database': 'verified', 'receipts': n[0], 'results': n[1],
               'identity_digest': meta(c.conn)['identity_digest'],
               'rejected_seed_decisions': 'consistent with the stored verdicts (not re-derived)'}
        if reevaluate:
            out.update(c.reevaluate(reevaluate))
            k = out['reevaluated_receipts']
            out['rejected_seed_decisions'] = (f're-derived by re-evaluation in {k} of {n[0]} receipts; the others '
                                              'consistent with the stored verdicts (not re-derived)'
                                              if k < n[0] else 're-derived by re-evaluation in every receipt')
        if c.identity['preset'] == 'historical-siblings-v1':
            out['families'] = siblings.report(c.conn, c.identity)
        return out


def status(path):
    _, info = runs.open_run(path.name, 'campaign', root=path.parent)
    conn = connect(path / 'campaign.sqlite', readonly=True)
    try:
        m = meta(conn)
        ident = json.loads(m['identity'])
        units = {pos: (low32, json.loads(lb)) for pos, low32, lb in conn.execute('SELECT pos, low32, labels FROM units')}
        rounds = []
        for r, a, b, cohort, decision in conn.execute('SELECT * FROM rounds ORDER BY round'):
            cov = dict(conn.execute('SELECT pos, cursor FROM coverage WHERE round = ?', (r,)).fetchall())
            per = [{'pos': pos, 'low32': units[pos][0], 'labels': units[pos][1], 'cursor': cov[pos],
                    'covered': cov[pos] - a, 'of': b - a,
                    'qualifying_all_rounds': conn.execute('SELECT COUNT(*) FROM results WHERE pos = ?',
                                                          (pos,)).fetchone()[0]}
                   for pos in json.loads(cohort)]
            rounds.append({'round': r, 'range': [a, b], 'units': per, 'decision': json.loads(decision) if decision else None,
                           'next_cohort_size': ident['rounds'][r][0] if r < len(ident['rounds']) else None})
        n_results = conn.execute('SELECT COUNT(*) FROM results').fetchone()[0]
        evaluated = conn.execute('SELECT COALESCE(SUM(inputs), 0) FROM receipts').fetchone()[0]
        last = conn.execute('SELECT workers, threads, mode FROM commits ORDER BY seq DESC LIMIT 1').fetchone()
        board = leaderboard(conn, 20)
        polished = conn.execute('SELECT COUNT(*) FROM polished').fetchone()[0]
    finally:
        conn.close()
    t = totals(ident['rounds'])
    return {'run': path.name, 'kind': 'campaign', 'preset': ident['preset'], 'status': m['status'],
            'reason': m.get('status_reason'), 'writer_active': runs.lock_held(path),
            'pause_requested': runs.pause_requested(path), 'fixture': ident['fixture'],
            'evaluator': ident['evaluator'].get('evaluator'), 'round': int(m['round']), 'rounds': rounds,
            'planned_full_seeds': t, 'evaluated_full_seeds': evaluated, 'progress': evaluated / t['total'],
            'qualifying_results': n_results, 'leaderboard_top20': board, 'polish': m['polish'], 'polished': polished,
            'identity_digest': m['identity_digest'],
            'last_execution': dict(zip(('workers', 'threads', 'pool'), last)) if last else None,
            'verified_receipts_through': int(m.get('verified_seq', 0))}


# ---- sources --------------------------------------------------------------------------------
def families_from_selection(selection, n):
    """First n distinct low32s of the overall board in weighted order, with every board label."""
    labels = {}
    for board in P.BOARDS:
        for e in selection['boards'][board]:
            labels.setdefault(e['low32'], []).append({'board': board, 'rank': e['rank']})
    overall = [e['low32'] for e in selection['boards']['overall']]
    if len(overall) < n:
        raise CampaignError(f'The selection has {len(overall)} eligible overall layouts; the preset needs {n}')
    return [{'kind': 'family', 'low32': l, 'labels': labels[l]} for l in overall[:n]]


def selection_source(raw_path, *, fixture_ok):
    from .store import read_export
    sel = read_export(raw_path, require_complete=True, allow_fixture=fixture_ok)
    return sel, {'raw_run': raw_path.name, 'selection_digest': sel['selection_digest'],
                 'identity_digest': sel['identity_digest'], 'fixture': sel['fixture']}


# ---- CLI ------------------------------------------------------------------------------------
def evaluator_for(name, threads=1):
    if name == 'synthetic':
        return SyntheticEvaluator()
    return FullEvaluator(name, threads)


EVALUATOR_CHOICES = (*EVALUATORS, 'synthetic')


def _threads(p):
    p.add_argument('--threads', type=int, default=1,
                   help='native OpenMP threads per sweep (OpenMP builds only; workers x threads <= logical CPUs)')


def add_parser(sub, add, work, large):
    p = add('campaign', cli, 'full-seed sibling campaign (50 -> 20 -> 5 or the test-only fixture preset)')
    p.add_argument('--run', required=True)
    p.add_argument('--preset', choices=sorted(PRESETS), required=True)
    p.add_argument('--source', required=True, help='complete raw-scan run whose overall board supplies the families')
    p.add_argument('--key', type=lambda s: int(s, 0), required=True, help='frozen key for family offsets and strides')
    p.add_argument('--evaluator', choices=EVALUATOR_CHOICES, default='upper',
                   help='private predictor build; recorded in the identity and required again on resume')
    p.add_argument('--create-only', action='store_true')
    work(p)
    _threads(p)
    large(p)
    p = add('polish', cli_polish, 'polish the first 100 distinct finalists of a completed campaign')
    p.add_argument('--run', required=True)
    large(p)


def _drive(path, ev, args):
    from .cli import emit, stop_flag
    with Campaign(path, ev) as c:
        result = c.run(workers=args.workers, stop=stop_flag(), limit=args.limit)
        if result == 'complete':
            c.polish()
    emit({k: v for k, v in status(path).items() if k != 'leaderboard_top20'})


def cli(args):
    from .cli import budget, heavy, root_of
    spec = PRESETS[args.preset]
    plan = totals(spec['rounds'])
    budget(args, full=plan['total'])
    heavy(args, 'campaign')
    root = root_of(args)
    raw_path, _ = runs.open_run(args.source, 'raw-scan', root=root)
    sel, source = selection_source(raw_path, fixture_ok=spec['fixture'])
    if not spec['fixture'] and not sel['production_eligible']:
        raise CampaignError('The production preset needs a production-eligible selection')
    ev = evaluator_for(args.evaluator, args.threads)
    units = families_from_selection(sel, spec['rounds'][0][0])
    path = create(args.run, preset=args.preset, units=units, source=source, evaluator=ev, key=args.key, root=root)
    if args.create_only:
        from .cli import emit
        return emit(status(path))
    _drive(path, ev, args)


RANKED_PRESETS = frozenset({
    'ranked-pilot-2670-v1',
    'ranked-7a-2670-v1',
    'ranked-7b-prefix-2670-v1',
    'ranked-7b-ext-2670-v1',
})


def _reject_dedicated_preset(preset, action):
    if preset in ('random-family-2670-v1', 'archived-benchmark'):
        raise CampaignError('Use the dedicated batch launcher' if action == 'resume'
                            else 'Use batch finish with independent stock checks')
    if preset in RANKED_PRESETS:
        raise CampaignError(f'Use the dedicated ranked stage launcher for {preset}; generic {action} is refused')


def cli_resume(args, path):
    from .cli import budget, heavy
    _, info = runs.open_run(path.name, 'campaign', root=path.parent)
    _reject_dedicated_preset(info.get('preset'), 'resume')
    budget(args, full=info['totals']['total'])
    heavy(args, 'campaign resume')
    _drive(path, evaluator_for(info['evaluator'], getattr(args, 'threads', 1)), args)


def cli_polish(args):
    from .cli import emit, heavy, root_of
    heavy(args, 'polish')
    path, info = runs.open_run(args.run, 'campaign', root=root_of(args))
    _reject_dedicated_preset(info.get('preset'), 'polish')
    with Campaign(path, evaluator_for(info['evaluator'])) as c:
        emit({'run': args.run, 'polish': c.polish()})
