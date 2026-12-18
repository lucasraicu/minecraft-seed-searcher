"""Independent stock (reference-omp) shadow verification of a completed campaign.

No writes to the campaign SQLite database; fails closed on incomplete status, budget overrun,
wrong evaluator, stop signal, receipt/verdict mismatch or singleton qualifier mismatch.
"""
import json
import sqlite3
import zlib

import numpy as np

from . import campaign as C, policy as P, sampling as S


def _check_stop(stop):
    if stop():
        raise C.CampaignError('Stock verification stopped by signal')


def _strip_telemetry(record):
    return json.loads(json.dumps({k: v for k, v in record.items() if k not in C.TELEMETRY}, default=str))


def _validate_args(receipts, budget, stop):
    if type(receipts) is not int or receipts <= 0:
        raise C.CampaignError(f'Requested rejection receipts must be a positive integer, got {receipts!r}')
    if type(budget) is not int or budget < 0:
        raise C.CampaignError(f'Replay budget must be a nonnegative integer, got {budget!r}')
    if not callable(stop):
        raise C.CampaignError('Stop signal must be callable')


def _validate_stock(stock, camp_identity):
    if stock is None or not callable(getattr(stock, 'evaluate', None)):
        raise C.CampaignError('Stock evaluator must provide evaluate(seeds, start)')
    if getattr(stock, 'name', None) != 'reference-omp':
        raise C.CampaignError(f'Stock verification requires reference-omp, got {getattr(stock, "name", None)!r}')
    if getattr(stock, 'openmp', True) is not True:
        raise C.CampaignError('Stock evaluator reference-omp must have openmp enabled')
    ident = getattr(stock, 'identity', None)
    if not isinstance(ident, dict) or ident.get('evaluator') != 'reference-omp' or ident.get('synthetic'):
        raise C.CampaignError('Stock evaluator identity must be non-synthetic reference-omp')
    if 'prototype' in ident:
        proto = ident['prototype']
        if not isinstance(proto, dict) or 'upper_half_version' in proto or proto.get('openmp') is not True:
            raise C.CampaignError('Stock evaluator prototype does not match reference-omp')
    camp_ev = camp_identity.get('evaluator') or {}
    if 'config_digest' in camp_ev and 'config_digest' in ident and ident['config_digest'] != camp_ev['config_digest']:
        raise C.CampaignError('Stock evaluator config digest differs from the campaign')
    if 'settings' in camp_ev and 'settings' in ident and P.canonical(ident['settings']) != P.canonical(camp_ev['settings']):
        raise C.CampaignError('Stock evaluator settings differ from the campaign')
    if 'ranking' in camp_ev and 'ranking' in ident and ident['ranking'] != camp_ev['ranking']:
        raise C.CampaignError('Stock evaluator ranking version differs from the campaign')


def _validate_complete_campaign(conn):
    if conn is None:
        raise C.CampaignError('SQLite connection is required')
    try:
        m = C.meta(conn)
        if m.get('schema') != C.SCHEMA:
            raise C.CampaignError(f"Campaign schema {m.get('schema')!r} is not {C.SCHEMA}")
        if m.get('status') != 'complete':
            raise C.CampaignError(f"Campaign status must be 'complete', got {m.get('status')!r}")
        identity = json.loads(m['identity'])
        if P.digest(identity) != m.get('identity_digest'):
            raise C.CampaignError('Campaign identity digest is corrupt')
        rounds_spec = identity.get('rounds') or []
        cur = int(m['round'])
        stored = conn.execute('SELECT round, start, end, cohort, decision FROM rounds ORDER BY round').fetchall()
        if not rounds_spec or cur != len(rounds_spec) or [r[0] for r in stored] != list(range(1, cur + 1)):
            raise C.CampaignError('Campaign rounds are incomplete or inconsistent')
        if stored[-1][4] is None:
            raise C.CampaignError('Campaign final round is not decided')
        units = {
            pos: {'pos': pos, 'kind': k, 'low32': l, 'offset': o, 'stride': d, 'run_key': rk,
                  'labels': json.loads(lb)}
            for pos, k, l, o, d, rk, lb in conn.execute(
                'SELECT pos, kind, low32, offset, stride, run_key, labels FROM units ORDER BY pos'
            )
        }
        listed = [[u['kind'], u['low32'], u['offset'], u['stride'], u['run_key']] for u in units.values()]
        if identity.get('units') != {'count': len(listed), 'digest': P.digest(listed)}:
            raise C.CampaignError('Unit schedule differs from the campaign identity')
    except (KeyError, TypeError, ValueError, sqlite3.Error) as exc:
        raise C.CampaignError(f'Invalid campaign state for stock verification: {exc}') from exc
    return identity, units


def _select_rejection_receipts(conn, count, units):
    available, = conn.execute('SELECT COUNT(*) FROM receipts WHERE qualifying = 0').fetchone()
    if available < count:
        raise C.CampaignError(f'Requested {count} zero-qualifier receipts, but only {available} available')
    selected = {(i * available) // count for i in range(count)}
    seqs = conn.execute('SELECT seq FROM receipts WHERE qualifying = 0 ORDER BY seq')
    picked = [conn.execute(
        'SELECT seq, round, pos, start, end, inputs, retained, qualifying, digest, results_digest, receipt, verdicts '
        'FROM receipts WHERE seq = ?', (seq,)).fetchone()
        for i, (seq,) in enumerate(seqs) if i in selected]
    for seq, _rnd, pos, a, b, inputs, _ret, qual, *_rest in picked:
        if pos not in units or b <= a or inputs != b - a or qual != 0:
            raise C.CampaignError(f'Receipt {seq}: invalid unit or interval')
    return picked


def _verify_receipt(row, unit, stock, stop):
    seq, _rnd, pos, a, b, inputs, retained, _qual, digest, _res_digest, receipt_raw, verdicts_blob = row
    try:
        saved_receipt = json.loads(receipt_raw)
        saved_verdicts = json.loads(zlib.decompress(verdicts_blob))
    except (zlib.error, ValueError, TypeError) as exc:
        raise C.CampaignError(f'Receipt {seq}: unreadable receipt or verdicts') from exc
    if not isinstance(saved_receipt, dict) or not set(C.RECEIPT_FIELDS) <= set(saved_receipt):
        raise C.CampaignError(f'Receipt {seq}: missing required receipt fields')
    if (saved_receipt.get('inputs'), saved_receipt.get('retained_inputs'),
            saved_receipt.get('input_decisions_sha256')) != (inputs, retained, digest):
        raise C.CampaignError(f'Receipt {seq}: saved receipt disagrees with its stored columns')
    seeds = np.ascontiguousarray(C.unit_seeds(unit, a, b), dtype=np.uint64)
    if len(seeds) != b - a:
        raise C.CampaignError(f'Receipt {seq}: unit {pos} schedule length mismatch')
    _check_stop(stop)
    out, fresh = stock.evaluate(seeds, a)
    _check_stop(stop)
    if out:
        raise C.CampaignError(f'Receipt {seq}: stock evaluator found {len(out)} qualifiers in zero-qualifier receipt')
    if not isinstance(fresh, dict) or not set(C.RECEIPT_FIELDS) <= set(fresh) or not isinstance(fresh.get('verdicts'), list):
        raise C.CampaignError(f'Receipt {seq}: stock evaluator returned an invalid receipt')
    fresh_fields = {k: fresh[k] for k in C.RECEIPT_FIELDS}
    if C.verdict_digest(seeds, fresh['verdicts']) != fresh_fields['input_decisions_sha256']:
        raise C.CampaignError(f'Receipt {seq}: stock verdict digest disagrees with its verdicts')
    problem = C.receipt_problem(fresh_fields, fresh['verdicts'], a, b, [])
    if problem:
        raise C.CampaignError(f'Receipt {seq}: stock receipt {problem}')
    saved_fields = {k: saved_receipt[k] for k in C.RECEIPT_FIELDS}
    if P.canonical(fresh_fields) != P.canonical(saved_fields):
        raise C.CampaignError(f'Receipt {seq}: stock receipt fields differ from saved receipt')
    if P.canonical(fresh['verdicts']) != P.canonical(saved_verdicts):
        raise C.CampaignError(f'Receipt {seq}: stock sparse verdicts differ from saved verdicts')
    return b - a


def _verify_qualifier(row, unit, stock, stop):
    seed_str, pos, ordinal, _rnd, _score, _ranking_raw, record_blob = row
    if type(ordinal) is not int or not 0 <= ordinal < (1 << 32):
        raise C.CampaignError(f'Result {seed_str!r}: invalid ordinal {ordinal!r}')
    seeds = np.ascontiguousarray(C.unit_seeds(unit, ordinal, ordinal + 1), dtype=np.uint64)
    expected_seed_str = str(S.signed(int(seeds[0])))
    if seed_str != expected_seed_str:
        raise C.CampaignError(f'Result {seed_str!r}: disagrees with scheduled seed {expected_seed_str!r} at ordinal {ordinal}')
    try:
        saved_record = C._unpack(record_blob)
    except (zlib.error, ValueError, TypeError) as exc:
        raise C.CampaignError(f'Result {seed_str}: unreadable saved record') from exc
    if not isinstance(saved_record, dict) or str(saved_record.get('seed')) != expected_seed_str \
            or type(saved_record.get('index')) is not int or saved_record.get('index') != ordinal:
        raise C.CampaignError(f'Result {seed_str}: saved record seed/index disagrees with ordinal {ordinal}')
    _check_stop(stop)
    out, fresh = stock.evaluate(seeds, ordinal)
    _check_stop(stop)
    if not isinstance(fresh, dict) or not set(C.RECEIPT_FIELDS) <= set(fresh) or not isinstance(fresh.get('verdicts'), list):
        raise C.CampaignError(f'Result {seed_str}: stock evaluator returned an invalid receipt')
    fresh_fields = {k: fresh[k] for k in C.RECEIPT_FIELDS}
    if C.verdict_digest(seeds, fresh['verdicts']) != fresh_fields['input_decisions_sha256']:
        raise C.CampaignError(f'Result {seed_str}: stock verdict digest disagrees with its verdicts')
    problem = C.receipt_problem(fresh_fields, fresh['verdicts'], ordinal, ordinal + 1, [0])
    if problem:
        raise C.CampaignError(f'Result {seed_str}: stock singleton receipt {problem}')
    if len(out) != 1:
        raise C.CampaignError(f'Result {seed_str}: stock replay returned {len(out)} qualifiers, expected 1')
    off, fresh_ranking, fresh_record = out[0]
    if type(off) is not int or off != 0:
        raise C.CampaignError(f'Result {seed_str}: stock singleton offset {off!r} is not 0')
    if not isinstance(fresh_record, dict) or str(fresh_record.get('seed')) != expected_seed_str \
            or type(fresh_record.get('index')) is not int or fresh_record.get('index') != ordinal:
        raise C.CampaignError(f'Result {seed_str}: stock record seed/index mismatch at ordinal {ordinal}')
    if not isinstance(fresh_ranking, dict) or str(fresh_ranking.get('seed')) != expected_seed_str \
            or type(fresh_ranking.get('index')) is not int or fresh_ranking.get('index') != ordinal:
        raise C.CampaignError(f'Result {seed_str}: stock ranking seed/index mismatch at ordinal {ordinal}')
    if P.canonical(_strip_telemetry(fresh_record)) != P.canonical(_strip_telemetry(saved_record)):
        raise C.CampaignError(f'Result {seed_str}: stock record differs from saved record')
    return 1


def verify_stock(conn, stock, receipts, budget, stop=lambda: False):
    """Independently verify `receipts` evenly spaced zero-qualifier receipts and ALL saved
    qualifying results as singletons on the `reference-omp` `stock` evaluator without DB writes.
    """
    _validate_args(receipts, budget, stop)
    identity, units = _validate_complete_campaign(conn)
    _validate_stock(stock, identity)

    picked = _select_rejection_receipts(conn, receipts, units)
    n_results, = conn.execute('SELECT COUNT(*) FROM results').fetchone()
    results = conn.execute(
        'SELECT seed, pos, ordinal, round, score, ranking, record FROM results ORDER BY round, pos, ordinal'
    )
    for seed_str, pos, ordinal in conn.execute('SELECT seed, pos, ordinal FROM results'):
        if pos not in units or type(ordinal) is not int or not 0 <= ordinal < (1 << 32):
            raise C.CampaignError(f'Result {seed_str!r}: invalid unit {pos!r} or ordinal {ordinal!r}')

    receipt_evals = sum(row[4] - row[3] for row in picked)
    total_evals = receipt_evals + n_results
    if total_evals > budget:
        raise C.CampaignError(f'Stock verification requires {total_evals} evaluations, exceeding budget {budget}')
    _check_stop(stop)

    evaluations = 0
    for row in picked:
        evaluations += _verify_receipt(row, units[row[2]], stock, stop)
    for row in results:
        evaluations += _verify_qualifier(row, units[row[1]], stock, stop)
    return {'evaluations': evaluations, 'qualifiers': n_results, 'receipts': len(picked)}
