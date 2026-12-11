"""Web contracts use a current private build, never an untracked historical artifact."""
import pytest


# Tests of tools and files that exist only for Bedrock 26.52. Under another profile those
# tools refuse to run by design (seed_search.profile.require_legacy_profile, and config
# validation for the checked-in 26.52 config/*.yaml files), and test_bedrock_profiles.py
# checks the refusal. They are skipped there with this reason instead of failing, and still
# run unchanged in a 26.52 checkout. A key is a test file, a file::test, or a
# file::test whose parametrized cases all count.
_BDS = 'uses the in-search BDS verification adapter (1.26.52.3 tooling)'
_HISTORICAL = 'uses a historical schema 3/4 search configuration'
_CONFIG_FILES = 'checks the checked-in 26.52 configuration files under config/'
_CATALOG = 'uses the public catalog'
# Under 26.70 only the v3 dynamic2048 policy may generate (seed_search.realm.config.require_supported_policy).
# These tests drive the scan engine, resume or terrain/verify commands with another policy; the engine is the
# same code under both profiles and they still run under 26.52. tests/test_2670_guards_core.py covers 26.70.
_PRESET = 'drives generation with a non-v3 search policy, which 26.70 refuses'
# Workstream X pins catalog refinement/enrichment and the web BDS job to Bedrock 26.52; under 26.70 they refuse.
# tests/test_2670_guards_rest.py covers those refusals.
_LEGACY_PROVIDER = 'uses the catalog or web BDS provider that is pinned to Bedrock 26.52'
_MERGE_MANIFEST = 'merges 26.70 runs without a campaign manifest, which 26.70 refuses'
_COUNT_PILOT = 'builds the count pilot, which is pinned to Bedrock 26.52'
LEGACY_ONLY = {
    'tests/catalog/test_harvest_bridge.py': _CATALOG,
    'tests/catalog/test_harvest_process_recovery.py::test_native_child_complete_checkpoint_reuses_features_and_sets_resources': _CATALOG,
    'tests/test_dynamic_integration.py::test_default_yaml_and_web_metadata_are_generated_from_policy': _CONFIG_FILES,
    'tests/test_marine_baseline.py::test_current_file_and_policy_have_strict_marine_counts': _CONFIG_FILES,
    'tests/test_realm_inclusive_terrain.py::test_default_and_explicit_active_profiles_have_same_terrain_preferences': _CONFIG_FILES,
    'tests/test_remaining_audit_fixes.py::test_generated_campaign_resolves_v2_and_historical_budget': _CONFIG_FILES,
    'tests/test_remaining_audit_fixes.py::test_real_native_launch_persists_explicit_budget_and_resume_preserves_it': _CONFIG_FILES,
    'tests/test_river_highway.py::test_river_revision_active_floors_and_old_revision_are_distinct': _CONFIG_FILES,
    'tests/test_two_group_config.py::test_current_yaml_matches_two_group_policy': _CONFIG_FILES,
    'tests/test_realm_compact_contract.py': _BDS + ' and ' + _CONFIG_FILES,
    'tests/test_realm_surface_points.py': _BDS,
    'tests/test_blueprint_coastal.py::test_actual_adapter_defers_full_coast_honestly_and_rejects_shrunken_box': _BDS,
    'tests/test_realm_cli_reports.py::test_status_compatibility_and_pending_nether': _BDS,
    'tests/test_realm_scores.py::test_actual_cli_uses_saved_policy_without_copying_prediction_biomes': _BDS,
    **{f'tests/test_realm_bds_cleanup.py::{name}': _BDS for name in (
        'test_clean_stop_confirmed_before_snapshot', 'test_cleanup_system_exit_stops_container_and_preserves_exit_code',
        'test_docker_disk_unknown_or_full_prevents_generation', 'test_failed_graceful_stop_never_snapshots_even_after_fallback',
        'test_fallback_timeouts_persist_guard_and_block_next_launch', 'test_nonzero_stopped_exit_is_not_snapshot_safe',
        'test_observation_helpers_do_not_generate_or_reserve', 'test_original_error_preserved_when_all_fallbacks_fail',
        'test_original_extraction_exception_or_interrupt_preserved',
        'test_reported_console_success_without_stopped_confirmation_is_not_clean',
        'test_snapshot_helper_refuses_live_or_unconfirmed_database', 'test_snapshot_reader_failure_persisted_after_clean_shutdown',
        'test_startup_failure_stops_existing_server_and_persists', 'test_stop_timeout_force_removes_possible_live_container',
        'test_unwritable_diagnostics_does_not_mask_primary_error')},
    **{f'tests/test_realm_bds_semantics.py::{name}': _BDS for name in (
        'test_clean_responses_with_unclean_stop_still_fail_and_persist',
        'test_exact_full_runtime_equivalence_preserves_raw_mismatches_and_deduplicates',
        'test_extract_restarts_same_container_only_after_stopped_snapshot_and_uses_one_attempt',
        'test_failed_cleanup_retains_guard_and_does_not_mask_original_fault', 'test_mixed_cases_and_unknowns_keep_unresolved_geometry',
        'test_overlay_or_primary_mismatch_cannot_be_repaired_by_state_resolution', 'test_provenance_tampering_invalidates_consistency',
        'test_raster_accepts_proven_states_only_and_retains_natural_gate', 'test_resolved_boolean_and_integer_are_not_equal_by_coercion',
        'test_restart_interrupt_consumes_no_new_reservation_and_cleans', 'test_restart_or_resolver_fault_preserves_primary_and_runs_cleanup',
        'test_semantic_batches_and_overflow_are_bounded', 'test_unsupported_or_missing_api_evidence_remains_unresolved',
        'test_unsupported_runtime_or_wrong_source_never_proven', 'test_wrong_type_wrong_state_missing_or_extra_state_never_proven')},
    **{f'tests/test_realm_verification.py::{name}': _BDS for name in (
        'test_budget_persists_in_store', 'test_calibration_saved_mask_and_stability_authoritative',
        'test_concurrent_store_connections_reserve_unique_bounded_attempts', 'test_failed_provider_persisted_and_explicit_retry_budget',
        'test_fractional_negative_nether_positive_and_unknown', 'test_guard_nested_none_dict_accesses',
        'test_in_memory_concurrent_calls_keep_local_attempt_ids', 'test_interpretation_hashes_change_observation_identity',
        'test_interrupted_reserved_attempt_stays_consumed_on_resume', 'test_interruptions_propagate',
        'test_nether_verification_hard_floor_and_policy', 'test_no_automatic_large_generation',
        'test_reservation_rejects_open_caller_transaction_without_committing',
        'test_saved_raster_only_requires_stable_evidence_and_keeps_known_mask', 'test_supplied_world_settings_and_identity',
        'test_tiled_lattice_complete_and_cache')},
    **{f'tests/test_realm_verification_plan.py::{name}': _BDS for name in (
        'test_cli_can_review_cached_failures_with_exhausted_budget', 'test_cli_retry_flag_and_full_planned_bounds_reach_adapter',
        'test_default_selection_advances_past_cached_top_without_budget_charge',
        'test_exhausted_budget_still_allows_explicit_cached_review',
        'test_failed_observation_retries_only_when_requested_and_budget_available',
        'test_missing_top_footprint_does_not_block_later_measurable_result',
        'test_random_new_and_cached_strata_keep_correct_inclusion_probabilities')},
    **{f'tests/test_realm_verification_selection.py::{name}': _BDS for name in (
        'test_categories_deduplicate_and_random_conditional_probability',
        'test_cli_persists_selection_reasons_without_generation', 'test_remaining_budget_caps_every_selection')},
    **{f'tests/test_approved_plan.py::{name}': _HISTORICAL for name in (
        'test_actual_audit_basin_lattice_counterexample_is_fixed',
        'test_atomic_reports_preserve_last_generation_after_render_failure',
        'test_basin_local_bound_uses_reference_lattice_even_for_historical_phase',
        'test_bijective_32bit_schedule_sign_and_budgets',
        'test_diversity_border_clip_variant_dedup_saturation_and_preserved_base',
        'test_new_geometry_shared_exact_corners_and_joint_centers', 'test_raw_phase_interruption_resumes_same_selection',
        'test_shadow_island_domain_includes_fallback_centers', 'test_staged_real_resume_and_worker_variation')},
    **{f'tests/test_filter_optimization.py::{name}': _HISTORICAL for name in (
        'test_basin_impossibility_bound_never_vetoes_reference_survivor',
        'test_joint_required_center_intersection_and_exact_negative_border',
        'test_missing_stronghold_fast_path_defers_before_any_terrain',
        'test_shared_raster_intermediates_preserve_negative_off_lattice_recenters')},
    **{f'tests/test_landscape_expansion.py::{name}': _HISTORICAL for name in (
        'test_candidate_renderer_reuses_its_own_maps_without_queries_or_redraw',
        'test_changed_review_invalidates_map_reuse_and_corruption_is_rejected',
        'test_dry_flat_mountain_basin_and_moat_inner_island_are_distinct',
        'test_expanded_real_checkpoint_resume_matches_worker_variation',
        'test_expansion_rejects_unverified_filters_and_unbounded_settings', 'test_finite_ring_raster_does_not_certify_unseen_mountains',
        'test_new_required_policy_and_optional_bastion', 'test_report_terrain_cache_checks_identity_hash_and_shape',
        'test_review_requires_stronghold_and_does_not_require_bastion_or_mountains_for_ocean',
        'test_score_survives_sorted_checkpoint_configuration_with_exact_floats')},
    **{f'tests/test_preflight.py::{name}': _HISTORICAL for name in (
        'test_benchmark_rejects_unbounded_seed_count_before_sampling', 'test_config_rejects_invalid_search_settings',
        'test_empty_observation_packet_does_not_certify_model', 'test_other_game_version_not_accepted_as_target_evidence')},
    'tests/test_observations.py::test_corrected_user_fixture_uses_the_observed_coordinate_and_stays_pending': _HISTORICAL,
    'tests/test_blueprint_batch_prototype.py::test_complete_realm_checkpoint_and_no_work_resume': _PRESET,
    'tests/test_blueprint_coastal.py::test_cli_default_and_all_use_blueprint_active_variants': _PRESET,
    'tests/test_master_resources.py::test_disk_failure_keeps_scan_coverage_retryable': _PRESET,
    'tests/test_master_resources.py::test_memory_target_stops_dispatch_after_drain': _PRESET,
    'tests/test_master_resources.py::test_python_scan_persists_disk_baseline_across_resume': _PRESET,
    'tests/test_native_retention.py::test_public_native_resume_export_and_policy_guard': _PRESET,
    'tests/test_native_retention.py::test_smaller_batches_split_recovered_native_leases': _PRESET,
    'tests/test_native_throughput.py::test_compact_disk_growth_uses_completed_coverage_on_resume': _PRESET,
    'tests/test_native_throughput.py::test_native_large_finite_range_requires_scale_and_resumes_without_large_run': _PRESET,
    'tests/test_native_throughput.py::test_pipeline_failures_release_owned_buffers_and_recover': _PRESET,
    'tests/test_native_throughput.py::test_pipeline_three_stages_and_exact_partial_resume': _PRESET,
    'tests/test_personal_reserve.py::test_pipeline_synthetic_resume_rebuilds_caches': _PRESET,
    'tests/test_personal_reserve.py::test_pruned_pipeline_retains_two_k_against_unpruned_fullsort': _PRESET,
    'tests/test_realm_memory_policy.py::test_monitor_loss_stops_refill_and_keeps_committed_batches': _PRESET,
    'tests/test_realm_memory_policy.py::test_monitor_unavailable_blocks_initial_dispatch_and_preserves_resume': _PRESET,
    'tests/test_realm_memory_policy.py::test_wrong_returned_seed_leaves_lease_retryable': _PRESET,
    'tests/test_realm_memory_policy.py::test_zero_docker_reserve_and_valid_default_budget': _PRESET,
    'tests/test_realm_report_recovery.py::test_cli_blocks_generation_during_incomplete_revision_but_keeps_status': _PRESET,
    'tests/test_realm_rescore_cli.py::test_baseline_resume_uses_original_compute_config_after_rescore': _PRESET,
    'tests/test_realm_surface_verification.py::test_cli_saves_separate_surface_channel_preserving_pool_scores': _PRESET,
    'tests/test_realm_terrain_work_cli.py::test_cli_explicit_pool_and_manual_expansion_flags_reach_scheduler': _PRESET,
    'tests/test_realm_workers.py::test_concurrent_scanner_lock_releases_after_exit': _PRESET,
    'tests/test_realm_workers.py::test_hard_worker_crash_and_resume': _PRESET,
    'tests/test_realm_workers.py::test_manifest_real_worker_boundary_and_resume': _PRESET,
    'tests/test_realm_workers.py::test_memory_ceiling_retains_retryable_checkpoint': _PRESET,
    'tests/test_realm_workers.py::test_progress_throttle_precedes_database_aggregation': _PRESET,
    'tests/test_realm_workers.py::test_scale_gate_and_resource_measurement': _PRESET,
    'tests/test_realm_workers.py::test_sequential_signed_end_and_graceful_cancellation': _PRESET,
    'tests/test_realm_workers.py::test_worker_reproducibility_bounds_and_resume': _PRESET,
    'tests/test_two_group_config.py::test_v2_native_default_budget_and_mismatched_override': _PRESET,
    'tests/test_seeds.py::test_config_has_new_wood_requirement_and_bounded_grid': _HISTORICAL,
    'tests/catalog/test_automation_runtime.py::test_idle_reclamation_receipt_prevents_repeated_work': _LEGACY_PROVIDER,
    'tests/catalog/test_native_execution.py::test_aggregate_cpu_exhaustion_keeps_checkpoint_and_recoverable_claim': _LEGACY_PROVIDER,
    'tests/catalog/test_native_execution.py::test_bulk_errors_keep_fenced_lease_and_recover': _LEGACY_PROVIDER,
    'tests/catalog/test_native_execution.py::test_bulk_provider_closes_inherited_native_handle': _LEGACY_PROVIDER,
    'tests/catalog/test_native_execution.py::test_expired_writer_cannot_complete_new_native_tile': _LEGACY_PROVIDER,
    'tests/catalog/test_native_execution.py::test_full_tile_scalar_bulk_exact': _LEGACY_PROVIDER,
    'tests/catalog/test_serial_costs.py::test_harvest_early_exit_closes_real_session_and_leaves_fenced_claim': _LEGACY_PROVIDER,
    'tests/catalog/test_serial_costs.py::test_new_session_revalidates_runtime_and_failed_second_provider_closes_first': _LEGACY_PROVIDER,
    'tests/catalog/test_serial_costs.py::test_session_closes_all_handles_on_all_exit_kinds': _LEGACY_PROVIDER,
    'tests/catalog/test_serial_costs.py::test_session_rejects_context_changes_and_other_thread': _LEGACY_PROVIDER,
    'tests/catalog/test_serial_costs.py::test_session_tiles_match_standalone_and_expired_claim_recovers': _LEGACY_PROVIDER,
    'tests/test_dynamic_integration.py::test_web_bds_job_owns_exact_candidate_and_never_fabricates': _LEGACY_PROVIDER,
    'tests/test_framework_fixes.py::test_merge_rejects_wrapped_strided_coverage': _MERGE_MANIFEST,
    'tests/test_remaining_audit_fixes.py::test_merge_v2_summary_uses_score_before_deficits': _MERGE_MANIFEST,
    'tests/test_count_pilot_build.py::test_fresh_count_pilot_build_preserves_positive_mineshaft_caps': _COUNT_PILOT,
}


def _legacy_only_reason(nodeid):
    for key, reason in LEGACY_ONLY.items():
        if nodeid == key or nodeid.startswith(key + '::') or nodeid.startswith(key + '['):
            return reason
    return None


def pytest_collection_modifyitems(config, items):
    from seed_search.profile import LEGACY_PROFILE, loaded_profile
    profile = loaded_profile()
    if profile == LEGACY_PROFILE:
        return
    for item in items:
        reason = _legacy_only_reason(item.nodeid)
        if reason:
            item.add_marker(pytest.mark.skip(reason=f'Bedrock 26.52 only: {reason}; this checkout runs {profile}'))


@pytest.fixture(scope='session')
def current_native_build(tmp_path_factory):
    from scripts.build_blueprint_batch import build
    from seed_search.profile import active_profile
    directory=tmp_path_factory.mktemp('current-native-contracts')
    # Same Bedrock profile as the loaded packaged build; the server refuses any other.
    build(directory,bedrock_profile=active_profile().removeprefix('bedrock-'))
    return directory


@pytest.fixture(autouse=True)
def web_native_contract(request, monkeypatch):
    if request.module.__name__.startswith('test_web_'):
        from seed_search.web import server
        monkeypatch.setattr(server, 'DEFAULT_NATIVE_BUILD', request.getfixturevalue('current_native_build'))
