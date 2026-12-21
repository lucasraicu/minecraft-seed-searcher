"""Bounded callable stage APIs for Codex integration (no automatic chaining or production launch)."""
from contextlib import closing
import json
import math
from pathlib import Path

from . import (
    campaign as C,
    policy as P,
    rank_campaign as RC,
    rank_discovery as RD,
    rank_inventory as RI,
    rank_learning as RL,
    runs,
)


class StageError(RuntimeError):
    pass


def stage_build_inventory(scan_dir, score_fn, **kwargs):
    """Stage: Build or resume checksummed ranked inventory and verify its completeness."""
    summary = RI.build_inventory(scan_dir, score_fn, **kwargs)
    verified = RI.verify_inventory(scan_dir)
    return {'build': summary, 'verify': verified}


def stage_phase5_plan(score_fn, *, root=runs.RUNS_ROOT, include_fixtures=False, **kwargs):
    """Stage 5.1: Collect exclusions under `root` and build a frozen 32-block paired pilot plan."""
    excluded, perms = RC.collect_exclusions(root, include_fixtures=include_fixtures)
    if 'excluded' in kwargs:
        excluded = excluded | set(kwargs.pop('excluded'))
    if 'permutations' in kwargs:
        perms = list(perms) + list(kwargs.pop('permutations'))
    return RC.plan_pilot_blocks(score_fn, excluded=excluded, permutations=perms, **kwargs)


def stage_phase5_create(pilot_plan, *, ranked_run_id, control_run_id, evaluator,
                        root=runs.RUNS_ROOT, fixture=None, include_fixtures=False, hook=None):
    """Stage 5.2: Writer-locked creation (or interrupted-pair recovery) of ranked and control campaigns."""
    return RC.create_pilot_campaigns(
        pilot_plan,
        ranked_run_id=ranked_run_id,
        control_run_id=control_run_id,
        evaluator=evaluator,
        root=root,
        fixture=fixture,
        include_fixtures=include_fixtures,
        hook=hook,
    )


def stage_phase5_run_block(
    pilot_plan,
    block_idx,
    *,
    ranked_path,
    control_path,
    evaluator,
    workers=1,
    timing_log_path=None,
    learning_db_path=None,
    scan_manifest_digest='',
    model_version='v1',
    stop=lambda: False,
):
    """Stage 5.3: Run a single paired block cleanly to its boundary pause (or completion on last block)."""
    recorder = RC.TimingRecorder(timing_log_path) if timing_log_path is not None else None
    run_res = RC.run_pilot_block(
        pilot_plan,
        block_idx,
        ranked_path=ranked_path,
        control_path=control_path,
        evaluator=evaluator,
        workers=workers,
        timing_recorder=recorder,
        stop=stop,
    )
    reconciled = {}
    if learning_db_path is not None:
        unit_meta = _pilot_unit_metadata(pilot_plan)
        for arm, cpath in (('ranked', ranked_path), ('control', control_path)):
            reconciled[arm] = RL.reconcile_campaign(
                learning_db_path,
                cpath,
                phase='phase5',
                arm=arm,
                stage=f'phase5_block_{block_idx}',
                model_version=model_version,
                scan_manifest_digest=scan_manifest_digest,
                unit_metadata=unit_meta[arm],
                timing_log=timing_log_path,
            )
    return {'block': block_idx, 'run': run_res, 'reconciled': reconciled}


def _pilot_unit_metadata(pilot_plan):
    meta = {'ranked': {}, 'control': {}}
    pos = {'ranked': 0, 'control': 0}
    for b in pilot_plan['blocks']:
        for arm in ('ranked', 'control'):
            for idx, u in enumerate(b['units'][arm], 1):
                meta[arm][pos[arm]] = {
                    'assignment': f'{arm}_b{b["block"]}',
                    'rank': u['labels'][0].get('block_rank') if arm == 'ranked' else idx,
                    'rank_scope': 'block' if arm == 'ranked' else 'control',
                    'eligibility': 1,
                }
                pos[arm] += 1
    return meta


def stage_phase5_finish(
    ranked_path,
    control_path,
    stock,
    *,
    receipts=24,
    replay_cap=RC.PHASE5_VERIFICATION_CAP,
    polish_cap=RC.POLISH_CAP,
    replay_allowance=RC.PHASE5_VERIFICATION_CAP,
    evaluator=None,
    learning_db_path=None,
    timing_log_path=None,
    scan_manifest_digest='',
    model_version='v1',
    discovery_out_path=None,
    allow_fixture=False,
    verify_766_fn=None,
    verify_766_budget=0,
    stop=lambda: False,
):
    """Stage 5.4: Stock-verify and polish both pilot arms, reconcile learning and rebuild discoveries."""
    ranked_res = RC.finish_ranked(
        ranked_path, stock, receipts=receipts, replay_cap=replay_cap,
        polish_cap=polish_cap, replay_allowance=replay_allowance, evaluator=evaluator, stop=stop,
    )
    control_res = RC.finish_ranked(
        control_path, stock, receipts=receipts, replay_cap=replay_cap,
        polish_cap=polish_cap, replay_allowance=replay_allowance, evaluator=evaluator, stop=stop,
    )
    reconciled = {}
    if learning_db_path is not None:
        for arm, cpath in (('ranked', ranked_path), ('control', control_path)):
            reconciled[arm] = RL.reconcile_campaign(
                learning_db_path, cpath, phase='phase5', arm=arm, stage='phase5_final',
                model_version=model_version, scan_manifest_digest=scan_manifest_digest,
                timing_log=timing_log_path,
            )
    discoveries = None
    if discovery_out_path is not None:
        discoveries = RD.rebuild_experimental_best(
            [{'path': ranked_path, 'phase': 'phase5', 'arm': 'ranked'},
             {'path': control_path, 'phase': 'phase5', 'arm': 'control'}],
            discovery_out_path,
            prior_ledger_path=discovery_out_path if Path(discovery_out_path).is_file() else None,
            verify_fn=verify_766_fn,
            verify_budget=verify_766_budget,
            allow_fixture=allow_fixture,
        )
    return {'ranked': ranked_res, 'control': control_res, 'reconciled': reconciled, 'discoveries': discoveries}


def _run_single_campaign(campaign_path, *, evaluator, workers, stage, stratum, policy_member,
                         timing_log_path=None, limit=None, stop=lambda: False):
    cpath = Path(campaign_path)
    recorder = RC.TimingRecorder(timing_log_path) if timing_log_path is not None else None
    with runs.writer_lock(cpath.parent), C.Campaign(cpath, evaluator) as c:
        if recorder is not None:
            with recorder.window(cpath.name, stage, stratum, policy_member, is_shared=True):
                return c.run(workers=workers, stop=stop, limit=limit)
        return c.run(workers=workers, stop=stop, limit=limit)


def stage_phase7a_plan(pilot_plan, *, root=runs.RUNS_ROOT, include_fixtures=False, **kwargs):
    """Stage 7A.1: Plan disjoint band-learning roster from unused pilot families."""
    excluded, perms = RC.collect_exclusions(root, include_fixtures=include_fixtures)
    if 'excluded' in kwargs:
        excluded = excluded | set(kwargs.pop('excluded'))
    if 'permutations' in kwargs:
        perms = list(perms) + list(kwargs.pop('permutations'))
    return RC.plan_7a_roster(pilot_plan, excluded=excluded, permutations=perms, **kwargs)


def stage_phase7a_create(roster, *, run_id, evaluator, root=runs.RUNS_ROOT, fixture=None, include_fixtures=False):
    """Stage 7A.2: Writer-locked creation of Phase 7A band-learning campaign."""
    return RC.create_7a_campaign(roster, run_id=run_id, evaluator=evaluator, root=root,
                                 fixture=fixture, include_fixtures=include_fixtures)


def stage_phase7a_run(campaign_path, *, evaluator, workers=1, timing_log_path=None, limit=None, stop=lambda: False):
    """Stage 7A.3: Execute Phase 7A campaign with disjoint timing capture."""
    return _run_single_campaign(
        campaign_path, evaluator=evaluator, workers=workers, stage='phase7A',
        stratum='band_learning', policy_member='7A', timing_log_path=timing_log_path,
        limit=limit, stop=stop,
    )


def stage_phase7a_finish(
    campaign_path,
    stock,
    *,
    receipts=24,
    replay_cap=RC.STAGE_VERIFICATION_CAP,
    polish_cap=RC.POLISH_CAP,
    replay_allowance=RC.STAGE_VERIFICATION_CAP,
    evaluator=None,
    learning_db_path=None,
    timing_log_path=None,
    scan_manifest_digest='',
    model_version='v1',
    discovery_out_path=None,
    allow_fixture=False,
    stop=lambda: False,
):
    """Stage 7A.4: Stock-verify and polish 7A, reconcile learning.sqlite, update experimental-best.json."""
    res = RC.finish_ranked(
        campaign_path, stock, receipts=receipts, replay_cap=replay_cap,
        polish_cap=polish_cap, replay_allowance=replay_allowance, evaluator=evaluator, stop=stop,
    )
    reconciled = None
    if learning_db_path is not None:
        reconciled = RL.reconcile_campaign(
            learning_db_path, campaign_path, phase='phase7A', arm='band_learning', stage='phase7A',
            model_version=model_version, scan_manifest_digest=scan_manifest_digest,
            timing_log=timing_log_path,
        )
    discoveries = None
    if discovery_out_path is not None:
        discoveries = RD.rebuild_experimental_best(
            [{'path': campaign_path, 'phase': 'phase7A', 'arm': 'band_learning'}],
            discovery_out_path,
            prior_ledger_path=discovery_out_path if Path(discovery_out_path).is_file() else None,
            allow_fixture=allow_fixture,
        )
    return {'finish': res, 'reconciled': reconciled, 'discoveries': discoveries}


def stage_phase7a_fit_challenger(learning_db_path, *, model_fn, stage='phase7A', freeze_out_path=None):
    """Stage 7A.5: Fit injected `model_fn` strictly on verified 7A ranked training prefixes and freeze artifact."""
    if not callable(model_fn):
        raise StageError('model_fn must be callable')
    conn = RL.open_learning_db(learning_db_path)
    try:
        rows = conn.execute(
            'SELECT campaign_id, unit_pos, low32, assignment, rank, rank_scope, committed_start, committed_end, '
            'n500, n550, n600, qualifiers, inclusion_prob, joint_prob, status '
            'FROM family_units WHERE stage = ? AND rank_scope != ? ORDER BY campaign_id, unit_pos',
            (stage, 'control'),
        ).fetchall()
    finally:
        conn.close()
    if not rows:
        raise StageError(f'No training rows found for stage {stage!r}')
    if any(r[14] != 'complete' for r in rows):
        raise StageError('All 7A training units must come from completed/verified prefixes before fitting challenger')

    training_data = [
        {
            'campaign_id': r[0], 'unit_pos': r[1], 'low32': r[2], 'assignment': r[3], 'rank': r[4],
            'rank_scope': r[5], 'depth': r[7] - r[6], 'n500': r[8], 'n550': r[9], 'n600': r[10],
            'qualifiers': r[11], 'inclusion_prob': r[12], 'joint_prob': r[13],
        }
        for r in rows
    ]
    model_artifact = model_fn(training_data)
    frozen = {
        'schema': 'frozen-challenger-v1',
        'training_stage': stage,
        'training_rows': len(training_data),
        'model': model_artifact,
    }
    frozen['digest'] = P.digest({k: v for k, v in frozen.items() if k != 'digest'})
    if freeze_out_path is not None:
        out = Path(freeze_out_path)
        RI.check_ranked_root(out.parent)
        runs.atomic_write(out, P.canonical(frozen) + '\n')
    return frozen


def stage_phase6_decision(
    *,
    pilot_gate_ok,
    band_gate_ok,
    budget_cpu_hours,
    scan_cpu_hours,
    lower_yield_vs_uniform,
    lower_yield_vs_pilot,
    pilot_point_yield_ratio,
    storage_ok=False,
    technical_gates_ok=False,
    gate_fn=None,
):
    """Stage 6: Conditional full-scan economic gate check. Never launches a scan automatically."""
    if gate_fn is not None:
        raise StageError('Custom gates cannot override the frozen decision')
    if not all(isinstance(x, (int, float)) and math.isfinite(x) and x >= 0 for x in
               (budget_cpu_hours, scan_cpu_hours, lower_yield_vs_uniform,
                lower_yield_vs_pilot, pilot_point_yield_ratio)):
        raise StageError('Missing or invalid economic evidence')
    reasons = []
    if not pilot_gate_ok:
        reasons.append('pilot screen failed')
    if not band_gate_ok:
        reasons.append('7A band direction check failed')
    if not technical_gates_ok:
        reasons.append('technical/speed/recall gate failed')
    if not storage_ok:
        reasons.append('storage capacity gate failed')
    if pilot_point_yield_ratio < 2.0:
        reasons.append(f'pilot point yield ratio {pilot_point_yield_ratio:.3f} < 2.0x safeguard')
    if budget_cpu_hours <= scan_cpu_hours or scan_cpu_hours < 0:
        reasons.append('budget_cpu_hours must exceed scan_cpu_hours')
        threshold = None
    else:
        threshold = budget_cpu_hours / (budget_cpu_hours - scan_cpu_hours)
        if lower_yield_vs_uniform <= threshold:
            reasons.append(f'lower_yield_vs_uniform {lower_yield_vs_uniform:.3f} <= B/(B-R) {threshold:.3f}')
        if lower_yield_vs_pilot <= threshold:
            reasons.append(f'lower_yield_vs_pilot {lower_yield_vs_pilot:.3f} <= B/(B-R) {threshold:.3f}')
    authorized = len(reasons) == 0
    return {
        'authorize_full_scan': authorized,
        'threshold_b_over_b_minus_r': threshold,
        'recommended_action': 'full_scan_eligible_await_approval' if authorized else 'defer_full_scan_use_pilot_or_hold',
        'reasons': reasons,
    }


def stage_phase7b_plan_prefixes(ranked_pool, *, control_pool, root=runs.RUNS_ROOT, include_fixtures=False, **kwargs):
    """Stage 7B.1: Plan disjoint Phase 7B prefix pools."""
    excluded, perms = RC.collect_exclusions(root, include_fixtures=include_fixtures)
    if 'excluded' in kwargs:
        excluded = excluded | set(kwargs.pop('excluded'))
    if 'permutations' in kwargs:
        perms = list(perms) + list(kwargs.pop('permutations'))
    return RC.plan_7b_prefixes(ranked_pool, control_pool=control_pool, excluded=excluded, permutations=perms, **kwargs)


def stage_phase7b_create_prefixes(roster, *, run_id, evaluator, root=runs.RUNS_ROOT, fixture=None, include_fixtures=False):
    """Stage 7B.2: Writer-locked creation of Phase 7B prefix campaign."""
    return RC.create_7b_prefix_campaign(roster, run_id=run_id, evaluator=evaluator, root=root,
                                        fixture=fixture, include_fixtures=include_fixtures)


def stage_phase7b_run_prefixes(campaign_path, *, evaluator, workers=1, timing_log_path=None, limit=None, stop=lambda: False):
    """Stage 7B.3: Execute Phase 7B prefix campaign."""
    return _run_single_campaign(
        campaign_path, evaluator=evaluator, workers=workers, stage='phase7B-prefix',
        stratum='prefix', policy_member='7B-prefix', timing_log_path=timing_log_path,
        limit=limit, stop=stop,
    )


def stage_phase7b_finish_prefixes(
    campaign_path,
    stock,
    *,
    receipts=24,
    replay_cap=RC.STAGE_VERIFICATION_CAP,
    polish_cap=RC.POLISH_CAP,
    replay_allowance=RC.STAGE_VERIFICATION_CAP,
    evaluator=None,
    holdout_vault_path=None,
    allow_fixture=False,
    stop=lambda: False,
):
    """Stage 7B.4: Stock-verify and polish 7B prefix campaign, optionally sealing held-out outcomes."""
    res = RC.finish_ranked(
        campaign_path, stock, receipts=receipts, replay_cap=replay_cap,
        polish_cap=polish_cap, replay_allowance=replay_allowance, evaluator=evaluator, stop=stop,
    )
    if holdout_vault_path is not None:
        RD.seal_holdout(
            holdout_vault_path,
            campaign_entries=[{'path': campaign_path, 'phase': 'phase7B-prefix', 'arm': 'prefix'}],
            allow_fixture=allow_fixture,
        )
    return res


def stage_phase7b_pick_and_create_continuations(
    prefix_campaign_path,
    *,
    challenger_fn,
    run_id,
    cont_start,
    cont_end,
    evaluator,
    stage_budget,
    root=runs.RUNS_ROOT,
    fixture=None,
    include_fixtures=False,
    k_per_policy=4,
    target_ranked_ext=14,
    controls_ext=2,
):
    """Stage 7B.5: Freeze 7B continuation picks and create parent-bound continuation campaign (no run)."""
    pick_manifest = RC.pick_7b_continuations(
        prefix_campaign_path,
        challenger_fn=challenger_fn,
        k_per_policy=k_per_policy,
        target_ranked_ext=target_ranked_ext,
        controls_ext=controls_ext,
    )
    cont_path = RC.create_parent_bound_continuation(
        prefix_campaign_path,
        pick_manifest,
        run_id=run_id,
        cont_start=cont_start,
        cont_end=cont_end,
        evaluator=evaluator,
        stage_budget=stage_budget,
        root=root,
        fixture=fixture,
        include_fixtures=include_fixtures,
    )
    return {'pick_manifest': pick_manifest, 'continuation_path': cont_path}


def stage_phase7b_run_continuations(campaign_path, *, evaluator, workers=1, timing_log_path=None,
                                    limit=None, stop=lambda: False):
    """Stage 7B.6: Execute Phase 7B parent-bound continuation campaign."""
    return _run_single_campaign(
        campaign_path, evaluator=evaluator, workers=workers, stage='phase7B-ext',
        stratum='extension', policy_member='7B-ext', timing_log_path=timing_log_path,
        limit=limit, stop=stop,
    )


def stage_phase7b_finish_continuations(
    campaign_path,
    stock,
    *,
    receipts=24,
    replay_cap=RC.STAGE_VERIFICATION_CAP,
    polish_cap=RC.POLISH_CAP,
    replay_allowance=RC.STAGE_VERIFICATION_CAP,
    evaluator=None,
    learning_db_path=None,
    timing_log_path=None,
    scan_manifest_digest='',
    model_version='v1',
    discovery_out_path=None,
    allow_fixture=False,
    stop=lambda: False,
):
    """Stage 7B.7: Stock-verify and polish 7B continuation campaign."""
    res = RC.finish_ranked(
        campaign_path, stock, receipts=receipts, replay_cap=replay_cap,
        polish_cap=polish_cap, replay_allowance=replay_allowance, evaluator=evaluator, stop=stop,
    )
    reconciled = None
    if learning_db_path is not None:
        reconciled = RL.reconcile_campaign(
            learning_db_path, campaign_path, phase='phase7B', arm='extension', stage='phase7B-ext',
            model_version=model_version, scan_manifest_digest=scan_manifest_digest,
            timing_log=timing_log_path,
        )
    discoveries = None
    if discovery_out_path is not None:
        discoveries = RD.rebuild_experimental_best(
            [{'path': campaign_path, 'phase': 'phase7B', 'arm': 'extension'}],
            discovery_out_path,
            prior_ledger_path=discovery_out_path if Path(discovery_out_path).is_file() else None,
            allow_fixture=allow_fixture,
        )
    return {'finish': res, 'reconciled': reconciled, 'discoveries': discoveries}


def stage_phase8_report(
    *,
    completed_phases,
    skipped_phases,
    strategy_recommendation,
    discovery_path=None,
    learning_db_path=None,
    analysis_summary=None,
    report_out_path=None,
):
    """Stage 8: Record decision summary and enforce mandatory pause before any production launch."""
    discovery_summary = None
    if discovery_path is not None and Path(discovery_path).is_file():
        d = json.loads(Path(discovery_path).read_text())
        discovery_summary = {
            'path': str(discovery_path),
            'distinct_qualifiers_seen': d.get('distinct_qualifiers_seen'),
            'verified_ge_766_count': d.get('verified_ge_766_count'),
            'pending_ge_766_count': d.get('pending_ge_766_count'),
            'failed_ge_766_count': d.get('failed_ge_766_count'),
        }
    learning_footprint = RL.measure_footprint(learning_db_path) if learning_db_path is not None else None
    report = {
        'schema': 'phase8-decision-summary-v1',
        'completed_phases': list(completed_phases),
        'skipped_phases': list(skipped_phases),
        'strategy_recommendation': strategy_recommendation,
        'discovery_summary': discovery_summary,
        'learning_footprint': learning_footprint,
        'analysis_summary': analysis_summary,
        'production_authorized': False,
        'auto_launch_blocked': True,
        'next_step': 'await_explicit_user_approval',
    }
    if report_out_path is not None:
        out = Path(report_out_path)
        RI.check_ranked_root(out.parent)
        runs.atomic_write(out, json.dumps(report, indent=2, sort_keys=True) + '\n')
    return report
