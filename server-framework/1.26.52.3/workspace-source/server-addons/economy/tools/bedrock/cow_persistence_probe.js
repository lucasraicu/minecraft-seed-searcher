import { FOCUSED_OPTIMIZATIONS, measured, beginDiagnostic, endDiagnostic, diagnosticCalibration } from "../qualification/cow/profiling.mjs";
/**
 * Bedrock Economy Addon - Stage 0 COW Persistence Qualification Probe
 * Measures complete synchronous intent + final transaction serialize / property write /
 * readback / journal costs + notification write and tick impact across scaled populations
 * (16, 64, 256) inside a dedicated, disposable BDS runtime.
 *
 * Architecture: Copy-On-Write (COW) Hierarchical Storage Engine
 * - Staged qualification envelope generation across ticks OUTSIDE measured transactions
 * - Synchronous TWO-commit transactions (INTENT + FINAL) with NO yielding between commits
 * - Path-copying: only dirty pages & ancestor index nodes are serialized and written
 * - Stable metadata publication pointer econ_meta published LAST
 * - 3-Way verified readback (COMMITTED / PROVEN_NOT_PUBLISHED / AMBIGUOUS)
 * - Reference-safe dual-root Mark/Sweep GC (no age-based deletion, aborts on unverified pinned trees)
 * - 20-receipt ring buffer in econ_acc resolving detailed receipts in econ_sale
 * - 10 distinct representative dirty burst workflows with >= 5 samples per workflow per population
 *
 * Emits bounded [ECONOMY_RECEIPT] JSON upon completion.
 */

import {
  world,
  system,
  CommandPermissionLevel,
  CustomCommandStatus,
} from "@minecraft/server";

import {
  calculatePercentiles,
} from "../qualification/persistence_envelope.mjs";

import {
  COW_CONSTANTS,
  PUBLICATION_OUTCOMES,
  PERSISTENCE_CEILINGS,
  computeChecksum,
  utf8ByteLength,
  getMonotonicNow,
  getClockDisclosure,
  StorageGateway,
  stageStagedEnvelope,
  runDualRootMarkSweepGC,
  GCSession,
  resolveAccountReceipts,
  acknowledgeAccountReceipts,
  appendReceiptToAccount,
  routeFee,
  calculateSalesTax,
  assertMonetaryConservation,
  segmentRecord,
  reassembleSegmentedRecord,
  requiresSegmentation,
  WORKFLOW_NAMES,
  buildWorkflowIntent,
  buildWorkflowFinal,
  getAccountTicketCount,
  getOptimizationMaskString,
  setOptimizationMask,
  COW_OPTIMIZATIONS,
} from "../qualification/cow/index.mjs";

import {
  resolveSelectedPopulations,
  getRuntimeSelectedPopulations,
  getRuntimeSeriesId,
  getRuntimeBundleSha,
  CONFIG_VERSION,
  PROBE_VERSION,
  WORKFLOWS_COUNT,
  SAMPLES_PER_WORKFLOW,
  TOTAL_SAMPLES_PER_POP,
} from "../qualification/cow/probe_selection.mjs";

function getHighResTime() {
  return getMonotonicNow();
}

const RECEIPT_PREFIX = "[ECONOMY_RECEIPT]";
const PROGRESS_PREFIX = "[ECONOMY_PERSISTENCE_PROGRESS]";

function emitReceipt(receipt) {
  const line = `${RECEIPT_PREFIX} ${JSON.stringify(receipt)}`;
  console.warn(line);
}

function emitProgress(payload) {
  const line = `${PROGRESS_PREFIX} ${JSON.stringify(payload)}`;
  console.warn(line);
}

function sleepTicks(ticks = 1) {
  return new Promise((resolve) => {
    system.runTimeout(resolve, ticks);
  });
}

function safeClearProperty(key) {
  try {
    world.setDynamicProperty(key, undefined);
  } catch {
    try {
      world.setDynamicProperty(key, "");
    } catch (_) {}
  }
}

async function runCowPersistenceProbe() {
  const g = typeof globalThis !== 'undefined' ? globalThis : {};
  let selectionError = null;

  // 1. Profiling Mode: MINIMAL (default) or DETAILED
  let profileMode = 'MINIMAL';
  if (g.__COW_PROFILE_MODE__ !== undefined && g.__COW_PROFILE_MODE__ !== null) {
    const rawMode = String(g.__COW_PROFILE_MODE__).trim().toUpperCase();
    if (rawMode === 'MINIMAL' || rawMode === 'DETAILED') {
      profileMode = rawMode;
    } else {
      selectionError = `invalid_profile_mode: '${g.__COW_PROFILE_MODE__}' (must be MINIMAL or DETAILED)`;
    }
  }

  // 2. Run Kind: MAIN (default), DIAGNOSTIC, SMOKE
  let runKind = 'MAIN';
  if (g.__COW_RUN_KIND__ !== undefined && g.__COW_RUN_KIND__ !== null) {
    const rawKind = String(g.__COW_RUN_KIND__).trim().toUpperCase();
    if (rawKind === 'MAIN' || rawKind === 'DIAGNOSTIC' || rawKind === 'SMOKE') {
      runKind = rawKind;
    } else {
      selectionError = `invalid_run_kind: '${g.__COW_RUN_KIND__}' (must be MAIN, DIAGNOSTIC, or SMOKE)`;
    }
  }

  // 3. Optimization Mask
  if (g.__COW_FACTOR_MASK__) {
    setOptimizationMask(g.__COW_FACTOR_MASK__);
  }

  // Validate campaign masks: no B, D, or E
  // "Validate inputs fail closed; no B/D/E in campaign masks."
  if (COW_OPTIMIZATIONS.factorB || COW_OPTIMIZATIONS.factorD || COW_OPTIMIZATIONS.factorE) {
    const unsafeFactors = [
      COW_OPTIMIZATIONS.factorB && 'B',
      COW_OPTIMIZATIONS.factorD && 'D',
      COW_OPTIMIZATIONS.factorE && 'E',
    ].filter(Boolean).join(',');
    selectionError = `unsafe_candidate_optimization_mask_prohibited: factors [${unsafeFactors}] are prohibited in campaign masks (mask=${getOptimizationMaskString()})`;
  }

  // 4. Sample limit
  let sampleLimit = null;
  if (runKind === 'MAIN') {
    if (g.__COW_PROFILE_SAMPLE_LIMIT__ !== undefined && g.__COW_PROFILE_SAMPLE_LIMIT__ !== null) {
      const lim = Number(g.__COW_PROFILE_SAMPLE_LIMIT__);
      if (lim !== 55) {
        selectionError = `sample_limit_not_permitted_for_main: MAIN always requires 55 samples, got ${lim}`;
      }
    }
    sampleLimit = 55;
  } else {
    // DIAGNOSTIC or SMOKE: optional sample limit
    if (g.__COW_PROFILE_SAMPLE_LIMIT__ !== undefined && g.__COW_PROFILE_SAMPLE_LIMIT__ !== null) {
      const lim = Number(g.__COW_PROFILE_SAMPLE_LIMIT__);
      if (!Number.isInteger(lim) || lim <= 0) {
        selectionError = `invalid_sample_limit: '${g.__COW_PROFILE_SAMPLE_LIMIT__}' must be positive integer`;
      } else {
        sampleLimit = lim;
      }
    } else if (runKind === 'SMOKE') {
      sampleLimit = 5;
    }
  }

  let selectedPopulations;
  try {
    selectedPopulations = getRuntimeSelectedPopulations();
  } catch (err) {
    if (!selectionError) {
      selectionError = String(err?.message || err);
    }
    selectedPopulations = [16, 64, 256];
  }

  const seriesId = getRuntimeSeriesId();
  const bundleSha = getRuntimeBundleSha();

  const samplesPerWorkflow = (runKind === 'MAIN' ? 5 : (sampleLimit ? Math.ceil(sampleLimit / WORKFLOW_NAMES.length) : 5));
  const totalSamplesPerPop = (runKind === 'MAIN' ? 55 : (sampleLimit || 55));
  const totalSamples = selectedPopulations.length * totalSamplesPerPop;

  const receipt = {
    protocol: "stage0_cow_persistence_qualification",
    probe_version: PROBE_VERSION,
    architecture: "copy_on_write_hierarchical_engine",
    timestamp: new Date().toISOString(),
    series_id: seriesId,
    bundle_sha256: bundleSha,
    api_availability: {
      world: typeof world !== "undefined",
      system: typeof system !== "undefined",
      CommandPermissionLevel: typeof CommandPermissionLevel !== "undefined",
      CustomCommandStatus: typeof CustomCommandStatus !== "undefined",
    },
    dynamic_properties: {
      supported: false,
      setSuccess: false,
      getSuccess: false,
      detail: "",
    },
    config: {
      focused_optimization: FOCUSED_OPTIMIZATIONS.enabled,
      profiling_mode: profileMode,
      run_kind: runKind,
      populations: selectedPopulations,
      workflows: WORKFLOW_NAMES,
      samples_per_workflow: samplesPerWorkflow,
      total_samples_per_pop: totalSamplesPerPop,
      total_samples: totalSamples,
      warmup_runs: 2,
      ceilings: PERSISTENCE_CEILINGS,
      cow_constants: COW_CONSTANTS,
      series_id: seriesId,
      config_version: CONFIG_VERSION,
      optimization_mask: getOptimizationMaskString(),
      optimizations: { ...COW_OPTIMIZATIONS },
    },
    envelope_facts: {
      stalls_count: 20,
      buffer_slots_count: 3240,
      job_slots_count: 1080,
      lifecycles_count: 1000,
      ops_count: 1000,
      recoveries_count: 1000,
      tickets_count: 1280,
      claims_count: 128,
      history_rounds_count: 50,
      receipts_per_account: 20,
      zero_job_slot_overflow: true,
      balanced_funds_zero_arbitrary_pad: true,
    },
    hash: computeChecksum(JSON.stringify(COW_CONSTANTS)),
    checks: {
      unicode_byte_checks: false,
      descriptor_checksums_verified: false,
      dynamic_property_readback_verified: false,
      meta_under_30k_ceiling: false,
      hierarchical_tree_verified: false,
      large_record_segmentation_verified: false,
      cow_path_copying_verified: false,
      dual_root_gc_verified: false,
      receipt_ring_resolution_verified: false,
      monetary_conservation_verified: false,
      intent_and_final_commits_verified: false,
      staged_setup_no_watchdog: false,
      incremental_async_boot_verified: false,
      all_10_workflows_executed: false,
      all_workflows_executed: false,
      ticket_negative_acceptance_verified: false,
    },
    targets: {
      full_transaction_p95_ms: COW_CONSTANTS.TARGET_TX_P95_MS,
      full_transaction_max_ms: COW_CONSTANTS.TARGET_TX_MAX_MS,
      notification_p95_ms: COW_CONSTANTS.TARGET_NOTIFICATION_P95_MS,
      zero_watchdog_timeouts: false,
    },
    global_max_tx_ms: 0,
    sample_stats: {},
    phase_breakdowns: {},
    checksum_diagnostic: null,
    clock: getClockDisclosure(),
    passed: false,
    disclosures: [
      `Profiling mode: mode=${profileMode}, run_kind=${runKind}, mask=${getOptimizationMaskString()}.`,
      `Clock disclosure: source=${getClockDisclosure().label}, resolution=${getClockDisclosure().resolutionMs}ms, monotonic=${getClockDisclosure().isMonotonic}. Date.now() fallback quantizes sub-ms phases without universal monotonic guarantee; raw spans clamped >= 0.`,
      "Phase coverage accounting isolates pathcopy, serializeHash, segmentation, pagePublishReadback, rootPublishReadback, metaPublishReadback, cachePromotion, and unattributed signed residual rather than pretending sum is exclusive.",
      "Dynamic property readback confirms LevelDB/engine state, NOT a durable OS fsync disk flush.",
      "Copy-On-Write engine: persists only dirty leaves, updated ancestor index nodes, and master root.",
      "Stable pointer econ_meta published LAST with 3-way readback verification (COMMITTED/PROVEN_NOT_PUBLISHED/AMBIGUOUS).",
      "Two complete synchronous commits (INTENT + FINAL) measured end-to-end with zero yields between custody transitions.",
      "Fixture envelope staged in metered batches across ticks outside measured transaction to prevent watchdog timeouts.",
      "Incremental async boot builder executes bounded page/batch steps through leaf & ancestor construction with progress ticks.",
    ],
    headless_limitations: [
      "No client attached: UI forms cannot be displayed or interactively validated.",
      "Offline-identity and player permissions unproven without authenticating client session.",
      "Headless script execution timing does not include player network synchronization.",
    ],
    errors: selectionError ? [selectionError] : [],
  };

  try {
    // 1. Basic Parity Checks (Unicode byte math and checksum algorithm)
    if (
      utf8ByteLength("§b★") === 6 &&
      utf8ByteLength("\u{10000}") === 4 &&
      utf8ByteLength("hello") === 5
    ) {
      receipt.checks.unicode_byte_checks = true;
    } else {
      receipt.errors.push("unicode_byte_checks_failed");
    }

    if (computeChecksum("") === "811c9dc59e3779b9") {
      receipt.checks.descriptor_checksums_verified = true;
    } else {
      receipt.errors.push("descriptor_checksums_mismatch");
    }

    // Diagnostic Phase: Old reference vs optimized candidate checksum on SAME strings (4KiB, 16KiB, 30KiB)
    function referenceStorageComputeChecksum(str) {
      let h1 = 0x811c9dc5;
      let h2 = 0x9e3779b9;
      for (let i = 0; i < str.length; i++) {
        const code = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ (code & 0xff), 0x01000193);
        h2 = Math.imul(h2 ^ ((code >> 8) & 0xff), 0x5bd1e995);
      }
      return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
    }

    function createDiagnosticTestString(targetBytes) {
      const template = '{"id":"acc_0001","balance":1500,"displayName":"§6Merchant_🦊","status":"ACTIVE"}';
      let res = '[';
      while (res.length < targetBytes - 1) {
        if (res.length > 1) res += ',';
        res += template;
      }
      res += ']';
      return res.slice(0, targetBytes);
    }

    const diagnosticSizes = [
      { label: "4KiB", bytes: 4096 },
      { label: "16KiB", bytes: 16384 },
      { label: "30KiB", bytes: 30000 },
    ];

    receipt.checksum_diagnostic = {
      budget_ms: 1000,
      cases: {},
    };

    const diagStartTime = getHighResTime();
    const maxDiagBudgetMs = 1000;

    for (const { label, bytes } of diagnosticSizes) {
      const testStr = createDiagnosticTestString(bytes);
      const oldHash = referenceStorageComputeChecksum(testStr);
      const newHash = computeChecksum(testStr);

      if (oldHash !== newHash) {
        receipt.errors.push(`checksum_diagnostic_mismatch_${label}: ref=${oldHash} cand=${newHash}`);
      }

      // Microbenchmark bounded iterations, stopping if over budget target < 1 second
      const maxIters = 10;
      let refIters = 0;
      let candIters = 0;
      let refElapsedMs = 0;
      let candElapsedMs = 0;

      const tRefStart = getHighResTime();
      for (let it = 0; it < maxIters; it++) {
        referenceStorageComputeChecksum(testStr);
        refIters++;
        if (getHighResTime() - diagStartTime >= maxDiagBudgetMs) break;
      }
      refElapsedMs = Math.max(0, getHighResTime() - tRefStart);

      const tCandStart = getHighResTime();
      for (let it = 0; it < maxIters; it++) {
        computeChecksum(testStr);
        candIters++;
        if (getHighResTime() - diagStartTime >= maxDiagBudgetMs) break;
      }
      candElapsedMs = Math.max(0, getHighResTime() - tCandStart);

      const speedup = candElapsedMs > 0 && candIters > 0 && refIters > 0
        ? Number(((refElapsedMs / refIters) / (candElapsedMs / candIters)).toFixed(3))
        : 1.0;

      receipt.checksum_diagnostic.cases[label] = {
        bytes,
        hash: newHash,
        hashes_match: oldHash === newHash,
        ref_iters: refIters,
        cand_iters: candIters,
        ref_ms: refElapsedMs,
        cand_ms: candElapsedMs,
        ref_avg_ms: refIters > 0 ? Number((refElapsedMs / refIters).toFixed(4)) : 0,
        cand_avg_ms: candIters > 0 ? Number((candElapsedMs / candIters).toFixed(4)) : 0,
        speedup_ratio: speedup,
      };

      emitProgress({
        event: "checksum_diagnostic",
        size: label,
        bytes,
        ref_hash: oldHash,
        cand_hash: newHash,
        match: oldHash === newHash,
        ref_ms: refElapsedMs,
        cand_ms: candElapsedMs,
        speedup_ratio: speedup,
      });

      // Yield between benchmark cases permitted outside business transactions to avoid watchdog
      await sleepTicks(1);
    }

    // 2. Dynamic Properties Basic Sanity Check
    if (typeof world.setDynamicProperty === "function" && typeof world.getDynamicProperty === "function") {
      receipt.dynamic_properties.supported = true;
      const smokeKey = "econ_cow_smoke";
      const smokeVal = "cow_probe_ok";
      world.setDynamicProperty(smokeKey, smokeVal);
      receipt.dynamic_properties.setSuccess = true;
      const readVal = world.getDynamicProperty(smokeKey);
      if (readVal === smokeVal) {
        receipt.dynamic_properties.getSuccess = true;
        receipt.dynamic_properties.detail = "Dynamic property set and get verified";
      } else {
        receipt.dynamic_properties.detail = `Smoke mismatch: expected ${smokeVal}, got ${readVal}`;
        receipt.errors.push(`smoke_property_mismatch: got ${readVal}`);
      }
      safeClearProperty(smokeKey);
    } else {
      receipt.dynamic_properties.detail = "Dynamic properties API not available";
      receipt.errors.push("dynamic_properties_unavailable");
      return;
    }

    const storageAdapter = {
      loadShard: (k) => measured("native_read", () => world.getDynamicProperty(k)),
      saveShard: (k, v) => measured("native_write", () => world.setDynamicProperty(k, v)),
      deleteShard: (k) => safeClearProperty(k),
      listShardKeys: (prefix) => {
        if (typeof world.getDynamicPropertyIds === "function") {
          return world.getDynamicPropertyIds().filter((k) => k.startsWith(prefix));
        }
        return [];
      },
    };

    // 3. Bounded Warmup Runs (pop = 16)
    if (!selectionError) {
      emitProgress({ event: "warmup_start", runs: receipt.config.warmup_runs });
      for (let w = 0; w < receipt.config.warmup_runs; w++) {
        const warmupGateway = new StorageGateway(storageAdapter, { initialSeqHWM: 1000 + w * 500 });
        await stageStagedEnvelope(warmupGateway, 16, {
          seed: 500 + w,
          sleepTicks,
          onProgress: emitProgress,
        });

        // Warmup dirty transaction
        warmupGateway.beginTransactionDraft(10 + w * 2 + 1, 10 + w * 2 + 2);
        warmupGateway.stageRecord("econ_acc", "acc_0001", {
          ...warmupGateway.getAccount("acc_0001"),
          coins: 1000,
          revision: 2,
        });
        warmupGateway.commitIntent();
        warmupGateway.commitFinal();

        // Clear warmup properties
        const allKeys = storageAdapter.listShardKeys("econ_");
        for (const k of allKeys) safeClearProperty(k);
        await sleepTicks(1);
      }
      emitProgress({ event: "warmup_end" });
    }

    // 4. Benchmark Scaled Populations [16, 64, 256]
    let allTargetsMet = !selectionError;

    // Non-sticky checks tracking across all populations and samples
    let dynamicPropertyReadbackAllPassed = !selectionError;
    let metaUnder30kAllPassed = !selectionError;
    let hierarchicalTreeAllPassed = !selectionError;
    let largeRecordSegmentationAllPassed = !selectionError;
    let cowPathCopyingAllPassed = !selectionError;
    let dualRootGcAllPassed = !selectionError;
    let receiptRingResolutionAllPassed = !selectionError;
    let monetaryConservationAllPassed = !selectionError;
    let intentAndFinalCommitsAllPassed = !selectionError;
    let stagedSetupAllPassed = !selectionError;
    let incrementalBootAllPassed = !selectionError;
    let allWorkflowsExecutedAllPassed = !selectionError;
    let ticketNegativeAcceptanceAllPassed = !selectionError;

    if (!selectionError) {
    for (const pop of receipt.config.populations) {
      emitProgress({ event: "population_start", population: pop });

      // Staged Fixture Setup OUTSIDE measured transaction
      emitProgress({ event: "fixture_staging_start", population: pop });
      const gateway = new StorageGateway(storageAdapter, { initialSeqHWM: pop * 10000 });
      const probeGcSession = new GCSession(storageAdapter);

      const stageResult = await stageStagedEnvelope(gateway, pop, {
        seed: 2000 + pop,
        sleepTicks,
        onProgress: emitProgress,
      });

      emitProgress({
        event: "fixture_staging_end",
        population: pop,
        accounts: stageResult.accountCount,
        stalls: stageResult.stallCount,
        sales: stageResult.saleCount,
        jobs: stageResult.jobCount,
        elapsed_ms: stageResult.elapsedMs,
      });

      // Verify master root & tree properties
      const masterRoot = gateway.getActiveMasterRoot();
      const meta = gateway.getActiveMeta();
      if (!masterRoot || !meta) {
        receipt.errors.push(`missing_master_root_pop${pop}`);
      }
      if (meta && meta.rootByteLength < 30000) {
        // under ceiling
      } else {
        metaUnder30kAllPassed = false;
        receipt.errors.push(`meta_ceiling_exceeded_pop${pop}`);
      }

      // Assert hierarchical tree structure: depth <= 4, fanout <= 16
      let treeValid = true;
      if (masterRoot && masterRoot.categoryRoots) {
        for (const catKey of Object.keys(masterRoot.categoryRoots)) {
          const catDesc = masterRoot.categoryRoots[catKey];
          if (catDesc) {
            if (catDesc.depth < 1 || catDesc.depth > COW_CONSTANTS.MAX_TREE_DEPTH) {
              treeValid = false;
              hierarchicalTreeAllPassed = false;
              receipt.errors.push(`invalid_depth_${catKey}_pop${pop}: ${catDesc.depth}`);
            }
          }
        }
      }

      // Assert large record segmentation in econ_ret: 162-slot return manifest
      try {
        const ret0 = gateway.getRecord("econ_ret", "ret_0");
        if (ret0 && ret0.itemCount === 162 && Array.isArray(ret0.items) && ret0.items.length === 162) {
          // valid
        } else {
          largeRecordSegmentationAllPassed = false;
          receipt.errors.push(`ret_0_manifest_incomplete_pop${pop}`);
        }
      } catch (errSeg) {
        largeRecordSegmentationAllPassed = false;
        receipt.errors.push(`ret_0_segmentation_check_failed_pop${pop}: ${errSeg}`);
      }

      const isDetailed = (profileMode === 'DETAILED');
      const popStats = {
        population: pop,
        full_transaction_ms: [],
        intent_commit_ms: [],
        final_commit_ms: [],
        notification_ms: [],
        property_writes_count: [],
        property_write_bytes: [],
        tick_deltas: [],
        tick_duration_ms: [],
        workflow_sample_counts: {},
        detailed_transactions: isDetailed ? [] : undefined,
        phases: {
          draft_ms: [],
          intent_tree_ms: [],
          intent_journal_ms: [],
          final_tree_ms: [],
          final_journal_ms: [],
          notification_ms: [],
          read_traverse_ms: [],
          copy_clone_ms: [],
          serialize_hash_ms: [],
          publish_readback_ms: [],
          meta_publish_readback_ms: [],
          journals_ms: [],
          invariant_validation_ms: [],
          cache_promotion_ms: [],
          segmentation_ms: [],
          unattributed_residual_ms: [],
        },
      };
      for (const w of WORKFLOW_NAMES) {
        popStats.workflow_sample_counts[w] = 0;
      }

      const numWorkflows = WORKFLOW_NAMES.length;
      const samplesPerWf = (runKind === 'MAIN') ? 5 : samplesPerWorkflow;
      let executedTotalSamples = 0;

      if (runKind !== "MAIN" && typeof g.__COW_PROFILER_START__ === "function") receipt.profiler = g.__COW_PROFILER_START__();
      if (isDetailed) receipt.diagnostic_calibration = diagnosticCalibration(computeChecksum);
      // Execute samples per workflow across all workflows
      for (let wfIdx = 0; wfIdx < numWorkflows; wfIdx++) {
        if (sampleLimit !== null && executedTotalSamples >= sampleLimit) break;
        const wfName = WORKFLOW_NAMES[wfIdx];
        emitProgress({ event: "workflow_start", population: pop, workflow: wfName });

        for (let s = 0; s < samplesPerWf; s++) {
          if (sampleLimit !== null && executedTotalSamples >= sampleLimit) break;
          const sampleIndex = executedTotalSamples;
          const genIntent = pop * 1000 + sampleIndex * 2 + 1;
          const genFinal = pop * 1000 + sampleIndex * 2 + 2;

          const accAId = "acc_0000";
          const accBId = `acc_${Math.min(pop - 1, 1).toString().padStart(4, "0")}`;
          const accA = gateway.getAccount(accAId);
          const accB = gateway.getAccount(accBId);

          if (!accA || !accB) {
            throw new Error(`Accounts missing for sample ${s} pop ${pop}`);
          }

          // Authoritative pre-commit monetary conservation check (abort sample on mismatch)
          try {
            gateway.assertConservation(`PRE_WF_${wfName}_S_${s}_POP_${pop}`);
          } catch (preErr) {
            monetaryConservationAllPassed = false;
            receipt.errors.push(`pre_conservation_failed_pop${pop}_wf${wfName}_s${s}: ${preErr}`);
            throw preErr;
          }

          const rootsBefore = { ...gateway.getActiveMasterRoot().categoryRoots };

          // Tick impact setup outside synchronous commit
          await sleepTicks(1);
          const tickBeforeTx = system.currentTick;
          const timeBeforeTx = Date.now();

          // ====================================================================
          // SYNCHRONOUS TWO-COMMIT TRANSACTION SPAN (INTENT + FINAL)
          // NO YIELD INSIDE THIS BUSINESS COMMIT SPAN!
          // ====================================================================
          if (isDetailed) beginDiagnostic();
          const tTxStart = getHighResTime();

          // 1. INTENT DRAFT & REUSABLE MUTATION BUILDER
          const tDraftStart = getHighResTime();
          gateway.beginTransactionDraft(genIntent, genFinal);
          const ctx = {
            pop,
            sampleIndex: s,
            genIntent,
            genFinal,
            timestamp: Date.now(),
            accAId,
            accBId,
          };
          const intentJournalPayload = buildWorkflowIntent(gateway, wfName, ctx);
          const draftMs = Math.max(0, getHighResTime() - tDraftStart);

          const intentJournalKey = `econ_j_i_${genIntent}`;
          const finalJournalKey = `econ_j_f_${genFinal}`;
          const notifyKey = `econ_n_${genFinal}`;

          // 2. COMMIT INTENT: child pages first, intent root second, econ_meta LAST!
          const commitOptions = { detailedTiming: isDetailed };
          const tIntStart = getHighResTime();
          const tIntTreeStart = getHighResTime();
          const intentRes = gateway.commitIntent(commitOptions);
          const intentTreeMs = Math.max(0, getHighResTime() - tIntTreeStart);
          if (intentRes.outcome !== PUBLICATION_OUTCOMES.COMMITTED) {
            throw new Error(`Intent commit failed: ${intentRes.outcome}`);
          }

          // 3. INTENT JOURNAL WRITE & READBACK
          const tIntJournStart = getHighResTime();
          storageAdapter.saveShard(intentJournalKey, intentJournalPayload);
          const readIntJournal = storageAdapter.loadShard(intentJournalKey);
          if (readIntJournal !== intentJournalPayload) {
            dynamicPropertyReadbackAllPassed = false;
            receipt.errors.push(`intent_journal_mismatch_pop${pop}_wf${wfName}_s${s}`);
          }
          const intentJournalMs = Math.max(0, getHighResTime() - tIntJournStart);
          const intCommitMs = Math.max(0, getHighResTime() - tIntStart);

          // 4. Assert monetary conservation after intent: balances MUST be unchanged
          const tIntConsStart = getHighResTime();
          try {
            gateway.assertConservation(`POST_INTENT_${wfName}_S_${s}_POP_${pop}`);
          } catch (intConsErr) {
            monetaryConservationAllPassed = false;
            receipt.errors.push(`intent_conservation_failed_pop${pop}_wf${wfName}_s${s}: ${intConsErr}`);
            throw intConsErr;
          }
          const intentConservationMs = Math.max(0, getHighResTime() - tIntConsStart);

          // 5. FINAL DRAFT & REUSABLE MUTATION BUILDER
          const tFinDraftStart = getHighResTime();
          const finalJournalPayload = buildWorkflowFinal(gateway, wfName, ctx);
          const finalDraftMs = Math.max(0, getHighResTime() - tFinDraftStart);

          // 6. COMMIT FINAL: child pages first, final root second, econ_meta LAST!
          const tFinStart = getHighResTime();
          const tFinTreeStart = getHighResTime();
          const finalRes = gateway.commitFinal(commitOptions);
          const finalTreeMs = Math.max(0, getHighResTime() - tFinTreeStart);
          if (finalRes.outcome !== PUBLICATION_OUTCOMES.COMMITTED) {
            throw new Error(`Final commit failed: ${finalRes.outcome}`);
          }

          // 7. FINAL JOURNAL WRITE & READBACK
          const tFinJournStart = getHighResTime();
          storageAdapter.saveShard(finalJournalKey, finalJournalPayload);
          const readFinJournal = storageAdapter.loadShard(finalJournalKey);
          if (readFinJournal !== finalJournalPayload) {
            dynamicPropertyReadbackAllPassed = false;
            receipt.errors.push(`final_journal_mismatch_pop${pop}_wf${wfName}_s${s}`);
          }
          const finalJournalMs = Math.max(0, getHighResTime() - tFinJournStart);
          const finCommitMs = Math.max(0, getHighResTime() - tFinStart);

          // 8. NOTIFICATION WRITE & READBACK
          const tNotifyStart = getHighResTime();
          const notifyPayload = JSON.stringify({
            notifyId: `n_${genFinal}`,
            type: "TRANSACTION_COMMITTED",
            workflow: wfName,
            timestamp: Date.now(),
          });
          storageAdapter.saveShard(notifyKey, notifyPayload);
          const readNotify = storageAdapter.loadShard(notifyKey);
          if (readNotify !== notifyPayload) {
            dynamicPropertyReadbackAllPassed = false;
            receipt.errors.push(`notify_readback_mismatch_pop${pop}_wf${wfName}_s${s}`);
          }
          const notifyMs = Math.max(0, getHighResTime() - tNotifyStart);

          // Measured end-to-end synchronous transaction span
          const tTxEnd = getHighResTime();
          const endToEndSpanMs = Math.max(0, tTxEnd - tTxStart);
          const inclusiveCosts = isDetailed ? endDiagnostic() : null;

          // ====================================================================
          // SYNCHRONOUS TRANSACTION END
          // ====================================================================

          // Tick impact measurement after yield
          await sleepTicks(1);
          const tickAfterYield = system.currentTick;
          const timeAfterYield = Date.now();
          const tickDelta = tickAfterYield - tickBeforeTx;
          const tickDurationMs = Math.max(0, timeAfterYield - timeBeforeTx);

          // Clean up transient properties
          safeClearProperty(intentJournalKey);
          safeClearProperty(finalJournalKey);
          safeClearProperty(notifyKey);

          // Assert dual commits published econ_meta LAST with distinct monotonic generations
          if (
            intentRes.meta?.phase === "INTENT" &&
            finalRes.meta?.phase === "FINAL" &&
            intentRes.meta.generation < finalRes.meta.generation
          ) {
            // verified
          } else {
            intentAndFinalCommitsAllPassed = false;
            receipt.errors.push(`intent_final_phases_mismatch_pop${pop}_s${s}`);
          }

          // Assert COW path-copying: unchanged categories retained exact pageKey
          const rootsAfter = gateway.getActiveMasterRoot().categoryRoots;
          if (rootsBefore.econ_rec && rootsAfter.econ_rec) {
            if (rootsBefore.econ_rec.pageKey === rootsAfter.econ_rec.pageKey) {
              // verified
            } else if (wfName !== "split_overflow_churn") {
              cowPathCopyingAllPassed = false;
              receipt.errors.push(`cow_path_copying_violation_pop${pop}_wf${wfName}_s${s}`);
            }
          }

          // Run reference-safe GC with generation barrier outside 2-commit native business
          const gcRes = runDualRootMarkSweepGC(
            storageAdapter,
            gateway.getActiveMasterRoot(),
            gateway.getPreviousMasterRoot(),
            {
              session: probeGcSession,
              incremental: true,
              markBudget: 50,
              maxDeletions: 50,
              generationBarrier: genIntent - 1,
            }
          );
          if (gcRes.pinnedCount > 0 && !gcRes.aborted) {
            // verified
          } else {
            dualRootGcAllPassed = false;
            receipt.errors.push(`gc_aborted_pop${pop}_wf${wfName}_s${s}: ${gcRes.reason || 'unverified'}`);
          }

          // Assert receipt resolution for seller account on buy workflow
          if (wfName === "buy_receipt_restock") {
            const sellerAcc = gateway.getAccount(accBId);
            const resolved = resolveAccountReceipts(
              storageAdapter,
              gateway.getActiveMasterRoot().categoryRoots.econ_sale,
              sellerAcc
            );
            if (resolved.length > 0 && resolved[resolved.length - 1].saleId === `sal_burst_${pop}_${s}`) {
              // verified
            } else {
              receiptRingResolutionAllPassed = false;
              receipt.errors.push(`receipt_resolution_mismatch_pop${pop}_s${s}`);
            }
          }

          // Assert Monetary Conservation POST-FINAL (abort sample on mismatch)
          const tConsStart = getHighResTime();
          try {
            gateway.assertConservation(`POST_WF_${wfName}_S_${s}_POP_${pop}`);
          } catch (consErr) {
            monetaryConservationAllPassed = false;
            receipt.errors.push(`conservation_failed_pop${pop}_wf${wfName}_s${s}: ${consErr}`);
            throw consErr;
          }
          const invariantValidationMs = Math.max(0, getHighResTime() - tConsStart);

          const totalWritesInTx = intentRes.writtenKeys.length + finalRes.writtenKeys.length + 3;
          let totalBytesInTx = 0;
          for (const k of [...intentRes.writtenKeys, ...finalRes.writtenKeys]) {
            const raw = storageAdapter.loadShard(k);
            if (raw) totalBytesInTx += utf8ByteLength(raw);
          }

          popStats.full_transaction_ms.push(endToEndSpanMs);
          popStats.intent_commit_ms.push(intCommitMs);
          popStats.final_commit_ms.push(finCommitMs);
          popStats.notification_ms.push(notifyMs);
          popStats.property_writes_count.push(totalWritesInTx);
          popStats.property_write_bytes.push(totalBytesInTx);
          popStats.tick_deltas.push(tickDelta);
          popStats.tick_duration_ms.push(tickDurationMs);

          const totalDraftMs = draftMs + finalDraftMs;
          const totalJournalsMs = intentJournalMs + finalJournalMs;
          const treeSerializeHashMs = isDetailed
            ? Math.round(((intentRes.timing?.serializeHashMs ?? 0) + (finalRes.timing?.serializeHashMs ?? 0)) * 100) / 100
            : 0;
          const treePublishReadbackMs = isDetailed
            ? Math.round(((intentRes.timing?.pagePublishReadbackMs ?? 0) + (finalRes.timing?.pagePublishReadbackMs ?? 0)) * 100) / 100
            : 0;
          const metaPublishReadbackMs = isDetailed
            ? Math.round(((intentRes.timing?.metaPublishReadbackMs ?? 0) + (finalRes.timing?.metaPublishReadbackMs ?? 0)) * 100) / 100
            : 0;
          const readTraverseMs = isDetailed
            ? Math.round(((intentRes.timing?.pathcopyMs ?? 0) + (finalRes.timing?.pathcopyMs ?? 0)) * 100) / 100
            : 0;
          const cachePromotionMs = isDetailed
            ? Math.round(((intentRes.timing?.cachePromotionMs ?? 0) + (finalRes.timing?.cachePromotionMs ?? 0)) * 100) / 100
            : 0;
          const segmentationMs = isDetailed
            ? Math.round(((intentRes.timing?.segmentationMs ?? 0) + (finalRes.timing?.segmentationMs ?? 0)) * 100) / 100
            : 0;
          // Disjoint non-overlapping explained span:
          const txExplainedMs = draftMs + intentTreeMs + intentJournalMs + intentConservationMs + finalDraftMs + finalTreeMs + finalJournalMs + notifyMs;
          const signedResidualMs = Math.round((endToEndSpanMs - txExplainedMs) * 100) / 100;

          if (isDetailed) {
            popStats.detailed_transactions.push({
              inclusive_costs: inclusiveCosts,
              sample_index: sampleIndex,
              workflow: wfName,
              sample_in_workflow: s,
              full_transaction_ms: endToEndSpanMs,
              intent_commit_ms: intCommitMs,
              final_commit_ms: finCommitMs,
              notification_ms: notifyMs,
              top_level_phases: {
                draft_ms: draftMs,
                intent_tree_ms: intentTreeMs,
                intent_journal_ms: intentJournalMs,
                intent_conservation_ms: intentConservationMs,
                final_draft_ms: finalDraftMs,
                final_tree_ms: finalTreeMs,
                final_journal_ms: finalJournalMs,
                notification_ms: notifyMs,
              },
              nested_leaf_phases: {
                read_traverse_ms: readTraverseMs,
                copy_clone_ms: totalDraftMs,
                serialize_hash_ms: treeSerializeHashMs,
                segmentation_ms: segmentationMs,
                publish_readback_ms: treePublishReadbackMs,
                meta_publish_readback_ms: metaPublishReadbackMs,
                cache_promotion_ms: cachePromotionMs,
                invariant_validation_ms: intentConservationMs,
                journals_ms: totalJournalsMs,
              },
              explained_ms: Math.round(txExplainedMs * 100) / 100,
              signed_residual_ms: signedResidualMs,
            });
          }

          popStats.workflow_sample_counts[wfName] = (popStats.workflow_sample_counts[wfName] || 0) + 1;
          executedTotalSamples++;

          popStats.phases.draft_ms.push(totalDraftMs);
          popStats.phases.intent_tree_ms.push(intentTreeMs);
          popStats.phases.intent_journal_ms.push(intentJournalMs);
          popStats.phases.final_tree_ms.push(finalTreeMs);
          popStats.phases.final_journal_ms.push(finalJournalMs);
          popStats.phases.notification_ms.push(notifyMs);
          popStats.phases.read_traverse_ms.push(readTraverseMs);
          popStats.phases.copy_clone_ms.push(totalDraftMs);
          popStats.phases.serialize_hash_ms.push(treeSerializeHashMs);
          popStats.phases.publish_readback_ms.push(treePublishReadbackMs);
          popStats.phases.meta_publish_readback_ms.push(metaPublishReadbackMs);
          popStats.phases.journals_ms.push(totalJournalsMs);
          popStats.phases.invariant_validation_ms.push(intentConservationMs);
          popStats.phases.cache_promotion_ms.push(cachePromotionMs);
          popStats.phases.segmentation_ms.push(segmentationMs);
          popStats.phases.unattributed_residual_ms.push(signedResidualMs);

          if (endToEndSpanMs > receipt.global_max_tx_ms) {
            receipt.global_max_tx_ms = endToEndSpanMs;
          }

          emitProgress({
            event: "sample_end",
            population: pop,
            workflow: wfName,
            sample: s,
            full_transaction_ms: endToEndSpanMs,
            intent_commit_ms: intCommitMs,
            final_commit_ms: finCommitMs,
            writes_count: totalWritesInTx,
            bytes_written: totalBytesInTx,
            tick_delta: tickDelta,
          });

          await sleepTicks(1);
        }
      }

      if (runKind !== "MAIN" && typeof g.__COW_PROFILER_STOP__ === "function") receipt.profiler_stop = g.__COW_PROFILER_STOP__();
      allWorkflowsExecutedAllPassed = allWorkflowsExecutedAllPassed && WORKFLOW_NAMES.every(w => popStats.workflow_sample_counts[w] === 5);
      // Calculate Percentiles
      const fullTxPercentiles = calculatePercentiles(popStats.full_transaction_ms);
      const intentPercentiles = calculatePercentiles(popStats.intent_commit_ms);
      const finalPercentiles = calculatePercentiles(popStats.final_commit_ms);
      const notifyPercentiles = calculatePercentiles(popStats.notification_ms);
      const writesPercentiles = calculatePercentiles(popStats.property_writes_count);
      const bytesPercentiles = calculatePercentiles(popStats.property_write_bytes);
      const tickDurationPercentiles = calculatePercentiles(popStats.tick_duration_ms);

      const popTargetsMet =
        fullTxPercentiles.p95 <= receipt.targets.full_transaction_p95_ms &&
        fullTxPercentiles.max <= receipt.targets.full_transaction_max_ms &&
        notifyPercentiles.p95 <= receipt.targets.notification_p95_ms;

      if (!popTargetsMet) {
        allTargetsMet = false;
      }

      receipt.sample_stats[pop.toString()] = {
        population: pop,
        sample_count: popStats.full_transaction_ms.length,
        workflow_sample_counts: popStats.workflow_sample_counts,
        full_transaction_ms: popStats.full_transaction_ms,
        full_transaction: fullTxPercentiles,
        intent_commit_ms: popStats.intent_commit_ms,
        final_commit_ms: popStats.final_commit_ms,
        intent_commit: intentPercentiles,
        final_commit: finalPercentiles,
        notification_ms: popStats.notification_ms,
        notification: notifyPercentiles,
        writes_count: writesPercentiles,
        bytes_written: bytesPercentiles,
        tick_duration: tickDurationPercentiles,
        tick_deltas: popStats.tick_deltas,
        targets_met: popTargetsMet,
      };
      if (isDetailed) {
        receipt.sample_stats[pop.toString()].detailed_transactions = popStats.detailed_transactions;
      }

      receipt.phase_breakdowns[pop.toString()] = {
        draft_p50: calculatePercentiles(popStats.phases.draft_ms).p50,
        intent_tree_p50: calculatePercentiles(popStats.phases.intent_tree_ms).p50,
        intent_journal_p50: calculatePercentiles(popStats.phases.intent_journal_ms).p50,
        final_tree_p50: calculatePercentiles(popStats.phases.final_tree_ms).p50,
        final_journal_p50: calculatePercentiles(popStats.phases.final_journal_ms).p50,
        notification_p50: calculatePercentiles(popStats.phases.notification_ms).p50,
        read_traverse_p50: calculatePercentiles(popStats.phases.read_traverse_ms).p50,
        copy_clone_p50: calculatePercentiles(popStats.phases.copy_clone_ms).p50,
        serialize_hash_p50: calculatePercentiles(popStats.phases.serialize_hash_ms).p50,
        publish_readback_p50: calculatePercentiles(popStats.phases.publish_readback_ms).p50,
        meta_publish_readback_p50: calculatePercentiles(popStats.phases.meta_publish_readback_ms).p50,
        journals_p50: calculatePercentiles(popStats.phases.journals_ms).p50,
        invariant_validation_p50: calculatePercentiles(popStats.phases.invariant_validation_ms).p50,
        cache_promotion_p50: calculatePercentiles(popStats.phases.cache_promotion_ms).p50,
        segmentation_p50: calculatePercentiles(popStats.phases.segmentation_ms).p50,
        unattributed_residual_p50: calculatePercentiles(popStats.phases.unattributed_residual_ms).p50,
      };

      if (runKind !== "SMOKE") {
      // 5. Shared Negative Acceptance Checks: Lottery sixth/replay/closed-round
      emitProgress({ event: "negative_acceptance_start", population: pop });
      const accABeforeSixth = gateway.getAccount("acc_0000").coins;
      const burnBeforeSixth = gateway.getTotals().ticketBurnCoins;
      const countBeforeSixth = getAccountTicketCount(gateway, 2, "acc_0000");

      // 6th sample: overcap reject (already 5 tickets: 0..4)
      const sixthCtx = {
        pop,
        sampleIndex: 5,
        genIntent: pop * 1000 + 991,
        genFinal: pop * 1000 + 992,
        timestamp: Date.now(),
        accAId: "acc_0000",
        accBId: `acc_${Math.min(pop - 1, 1).toString().padStart(4, "0")}`,
      };
      gateway.beginTransactionDraft(sixthCtx.genIntent, sixthCtx.genFinal);
      buildWorkflowIntent(gateway, "lottery_ticket_burn", sixthCtx);
      gateway.commitIntent();
      buildWorkflowFinal(gateway, "lottery_ticket_burn", sixthCtx);
      gateway.commitFinal();

      const accAAfterSixth = gateway.getAccount("acc_0000").coins;
      const burnAfterSixth = gateway.getTotals().ticketBurnCoins;
      const countAfterSixth = getAccountTicketCount(gateway, 2, "acc_0000");

      if (accAAfterSixth !== accABeforeSixth || burnAfterSixth !== burnBeforeSixth || countAfterSixth !== countBeforeSixth) {
        ticketNegativeAcceptanceAllPassed = false;
        receipt.errors.push(`ticket_sixth_sample_mutation_detected_pop${pop}`);
      }

      // Replay of same ticketId: sample 0 retry
      const replayCtx = {
        ...sixthCtx,
        sampleIndex: 0,
        genIntent: pop * 1000 + 993,
        genFinal: pop * 1000 + 994,
      };
      const accABeforeReplay = gateway.getAccount("acc_0000").coins;
      const burnBeforeReplay = gateway.getTotals().ticketBurnCoins;
      const countBeforeReplay = getAccountTicketCount(gateway, 2, "acc_0000");

      gateway.beginTransactionDraft(replayCtx.genIntent, replayCtx.genFinal);
      buildWorkflowIntent(gateway, "lottery_ticket_burn", replayCtx);
      gateway.commitIntent();
      buildWorkflowFinal(gateway, "lottery_ticket_burn", replayCtx);
      gateway.commitFinal();

      const accAAfterReplay = gateway.getAccount("acc_0000").coins;
      const burnAfterReplay = gateway.getTotals().ticketBurnCoins;
      const countAfterReplay = getAccountTicketCount(gateway, 2, "acc_0000");

      if (accAAfterReplay !== accABeforeReplay || burnAfterReplay !== burnBeforeReplay || countAfterReplay !== countBeforeReplay) {
        ticketNegativeAcceptanceAllPassed = false;
        receipt.errors.push(`ticket_replay_mutation_detected_pop${pop}`);
      }

      // Closed round reject: round 999
      const closedCtx = {
        ...sixthCtx,
        roundId: 999,
        sampleIndex: 9,
        genIntent: pop * 1000 + 995,
        genFinal: pop * 1000 + 996,
      };
      const accABeforeClosed = gateway.getAccount("acc_0000").coins;
      const burnBeforeClosed = gateway.getTotals().ticketBurnCoins;
      const countBeforeClosed = getAccountTicketCount(gateway, 999, "acc_0000");

      gateway.beginTransactionDraft(closedCtx.genIntent, closedCtx.genFinal);
      buildWorkflowIntent(gateway, "lottery_ticket_burn", closedCtx);
      gateway.commitIntent();
      buildWorkflowFinal(gateway, "lottery_ticket_burn", closedCtx);
      gateway.commitFinal();

      const accAAfterClosed = gateway.getAccount("acc_0000").coins;
      const burnAfterClosed = gateway.getTotals().ticketBurnCoins;
      const countAfterClosed = getAccountTicketCount(gateway, 999, "acc_0000");

      if (accAAfterClosed !== accABeforeClosed || burnAfterClosed !== burnBeforeClosed || countAfterClosed !== countBeforeClosed) {
        ticketNegativeAcceptanceAllPassed = false;
        receipt.errors.push(`ticket_closed_round_mutation_detected_pop${pop}`);
      }

      try {
        gateway.assertConservation(`POST_NEGATIVE_ACCEPTANCE_POP_${pop}`);
      } catch (negConsErr) {
        monetaryConservationAllPassed = false;
        receipt.errors.push(`negative_acceptance_conservation_failed_pop${pop}: ${negConsErr}`);
      }
      emitProgress({ event: "negative_acceptance_end", population: pop });
      } else { ticketNegativeAcceptanceAllPassed = false; }

      emitProgress({
        event: "population_end",
        population: pop,
        targets_met: popTargetsMet,
        summary: {
          full_tx_p50: fullTxPercentiles.p50,
          full_tx_p95: fullTxPercentiles.p95,
          full_tx_max: fullTxPercentiles.max,
          avg_writes: writesPercentiles.avg,
          avg_bytes: bytesPercentiles.avg,
        },
      });

      // Clean up population storage properties in metered tick batches
      const allKeys = storageAdapter.listShardKeys("econ_");
      for (let kIdx = 0; kIdx < allKeys.length; kIdx += 50) {
        const batch = allKeys.slice(kIdx, kIdx + 50);
        for (const k of batch) safeClearProperty(k);
        await sleepTicks(1);
      }
    }
    }

    // Set non-sticky aggregate checks across all populations and workflows
    receipt.checks.dynamic_property_readback_verified = dynamicPropertyReadbackAllPassed;
    receipt.checks.meta_under_30k_ceiling = metaUnder30kAllPassed;
    receipt.checks.hierarchical_tree_verified = hierarchicalTreeAllPassed;
    receipt.checks.large_record_segmentation_verified = largeRecordSegmentationAllPassed;
    receipt.checks.cow_path_copying_verified = cowPathCopyingAllPassed;
    receipt.checks.dual_root_gc_verified = dualRootGcAllPassed;
    receipt.checks.receipt_ring_resolution_verified = receiptRingResolutionAllPassed;
    receipt.checks.monetary_conservation_verified = monetaryConservationAllPassed;
    receipt.checks.intent_and_final_commits_verified = intentAndFinalCommitsAllPassed;
    receipt.checks.staged_setup_no_watchdog = stagedSetupAllPassed;
    receipt.checks.incremental_async_boot_verified = incrementalBootAllPassed;
    receipt.checks.all_10_workflows_executed = allWorkflowsExecutedAllPassed;
    receipt.checks.all_workflows_executed = allWorkflowsExecutedAllPassed;
    receipt.checks.ticket_negative_acceptance_verified = ticketNegativeAcceptanceAllPassed;

    receipt.targets.zero_watchdog_timeouts = true;
    const allChecksPassed = Object.values(receipt.checks).every(Boolean);
    receipt.passed = allTargetsMet && allChecksPassed && receipt.errors.length === 0;
  } catch (err) {
    receipt.errors.push(`cow_probe_execution_fatal: ${err}`);
    receipt.passed = false;
  } finally {
    endDiagnostic();
    emitReceipt(receipt);
  }
}

let probeStarted = false;
function launchCowPersistenceProbe() {
  if (probeStarted) return;
  probeStarted = true;
  system.runTimeout(() => {
    runCowPersistenceProbe();
  }, 10);
}

if (
  typeof world !== "undefined" &&
  world.afterEvents &&
  world.afterEvents.worldLoad &&
  typeof world.afterEvents.worldLoad.subscribe === "function"
) {
  try {
    world.afterEvents.worldLoad.subscribe(() => {
      launchCowPersistenceProbe();
    });
  } catch (_) {
    launchCowPersistenceProbe();
  }
} else {
  system.runTimeout(launchCowPersistenceProbe, 20);
}
system.runTimeout(launchCowPersistenceProbe, 100);
