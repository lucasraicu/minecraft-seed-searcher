"""Recovery, rejected-input reconstruction, cross-DB reconciliation and legacy fallback checks."""
from contextlib import closing
import json
from pathlib import Path

from . import (
    batch,
    campaign as C,
    rank_campaign as RC,
    rank_learning as RL,
    runs,
)


class RecoveryError(RuntimeError):
    pass


def recover_pilot_pair(
    pilot_plan,
    *,
    ranked_run_id,
    control_run_id,
    evaluator,
    root=runs.RUNS_ROOT,
    fixture=None,
    include_fixtures=False,
):
    """Recover from an interrupted pilot pair creation where one arm exists and the counterpart is missing."""
    return RC.create_pilot_campaigns(
        pilot_plan,
        ranked_run_id=ranked_run_id,
        control_run_id=control_run_id,
        evaluator=evaluator,
        root=root,
        fixture=fixture,
        include_fixtures=include_fixtures,
    )


def recover_interrupted_finish(
    campaign_path,
    stock,
    *,
    receipts,
    replay_cap,
    polish_cap,
    replay_allowance,
    evaluator=None,
    stop=lambda: False,
):
    """Recover an interrupted finish: re-export committed polish or debit remaining allowance."""
    return RC.finish_ranked(
        campaign_path,
        stock,
        receipts=receipts,
        replay_cap=replay_cap,
        polish_cap=polish_cap,
        replay_allowance=replay_allowance,
        evaluator=evaluator,
        stop=stop,
    )


def reconcile_after_crash(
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
):
    """Idempotently recover derived learning.sqlite after a crash between campaign.sqlite and learning.sqlite."""
    rep = RL.reconcile_campaign(
        learning_db_path,
        campaign_path,
        phase=phase,
        arm=arm,
        stage=stage,
        model_version=model_version,
        scan_manifest_digest=scan_manifest_digest,
        unit_metadata=unit_metadata,
        timing_log=timing_log,
    )
    with closing(C.connect(Path(campaign_path) / 'campaign.sqlite', readonly=True)) as camp:
        expected_receipts = camp.execute('SELECT COUNT(*) FROM receipts').fetchone()[0]
        expected_qual = camp.execute('SELECT COUNT(*) FROM results').fetchone()[0]
    conn = RL.open_learning_db(learning_db_path, scan_manifest_digest=scan_manifest_digest)
    try:
        got_receipts = conn.execute(
            'SELECT COUNT(*) FROM receipt_reconciliations WHERE campaign_id = ?',
            (Path(campaign_path).name,),
        ).fetchone()[0]
        got_qual = conn.execute(
            'SELECT COALESCE(SUM(qualifiers), 0) FROM family_units WHERE campaign_id = ? AND stage = ?',
            (Path(campaign_path).name, stage),
        ).fetchone()[0]
    finally:
        conn.close()
    if got_receipts != expected_receipts or got_qual != expected_qual:
        raise RecoveryError(
            f'Reconciliation mismatch for {Path(campaign_path).name}: '
            f'receipts {got_receipts}!={expected_receipts}, qualifiers {got_qual}!={expected_qual}'
        )
    return {**rep, 'verified_receipts': got_receipts, 'verified_qualifiers': got_qual}


def reconstruct_rejected_inputs(campaign_path, *, max_seeds=10_000):
    """Reconstruct rejected full seeds from frozen campaign schedules, receipts and results."""
    campaign_path = Path(campaign_path)
    with closing(C.connect(campaign_path / 'campaign.sqlite', readonly=True)) as conn:
        units = {
            pos: {'pos': pos, 'kind': k, 'low32': l, 'offset': o, 'stride': d, 'run_key': rk}
            for pos, k, l, o, d, rk, _ in conn.execute('SELECT * FROM units ORDER BY pos')
        }
        receipts = conn.execute(
            'SELECT round, pos, start, end FROM receipts ORDER BY round, pos, start'
        ).fetchall()
        qual_by_key = {}
        for pos, rnd, ord_idx in conn.execute('SELECT pos, round, ordinal FROM results'):
            qual_by_key.setdefault((rnd, pos), set()).add(int(ord_idx))

    rejected = []
    truncated = False
    for rnd, pos, a, b in receipts:
        qset = qual_by_key.get((rnd, pos), set())
        seeds = C.unit_seeds(units[pos], a, b)
        for off in range(b - a):
            ord_idx = a + off
            if ord_idx not in qset:
                rejected.append({'round': rnd, 'pos': pos, 'low32': units[pos]['low32'],
                                 'ordinal': ord_idx, 'seed': int(seeds[off])})
                if len(rejected) >= max_seeds:
                    truncated = True
                    return {'rejected': rejected, 'truncated': truncated}
    return {'rejected': rejected, 'truncated': truncated}


def verify_legacy_exclusions_against_ranked(root, *, include_fixtures=False):
    """Verify batch.exclusions recognizes all allowlisted ranked & random campaigns and returns their union."""
    root = runs.check_root(root)
    excluded, perms = batch.exclusions(root, include_fixtures=include_fixtures)
    reserved_by_runs = set()
    for p in sorted(root.iterdir()):
        if not p.is_dir() or p.name.startswith('.') or p.is_symlink():
            continue
        _, info = runs.open_run(p.name, root=root)
        if info['kind'] != 'campaign' or (info['fixture'] and not include_fixtures):
            continue
        with closing(C.connect(p / 'campaign.sqlite', readonly=True)) as db:
            reserved_by_runs.update(row[0] for row in db.execute('SELECT low32 FROM units WHERE low32 IS NOT NULL'))
    if not reserved_by_runs <= excluded:
        missing = sorted(reserved_by_runs - excluded)
        raise RecoveryError(f'batch.exclusions missed reserved families: {missing[:5]}')
    return {'reserved_families': len(reserved_by_runs), 'total_excluded': len(excluded), 'permutations': len(perms)}
