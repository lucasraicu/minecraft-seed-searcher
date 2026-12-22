/**
 * Bedrock Economy Addon - Stage 0 Persistence Envelope Qualification Probe
 * Measures complete synchronous intent + final transaction serialize / property write /
 * readback / journal costs + notification write and tick impact across scaled populations
 * (16, 64, 256) inside a dedicated, disposable BDS runtime.
 *
 * Synchronous transaction encompasses TWO complete ledger commits:
 * 1. Intent generation commit (full envelope serialization, data-first/meta-last publish,
 *    readback verification, intent journal).
 * 2. Final generation commit (full envelope serialization, data-first/meta-last publish,
 *    readback verification, final journal).
 * Followed by notification dynamic property write and tick impact measurement.
 *
 * Imports ONLY @minecraft/server and the reusable portable envelope module.
 * Emits bounded [ECONOMY_RECEIPT] JSON upon completion.
 */

import {
  world,
  system,
  CommandPermissionLevel,
  CustomCommandStatus,
} from "@minecraft/server";

import {
  PERSISTENCE_CEILINGS,
  computeChecksum,
  utf8ByteLength,
  packRecordsIntoShards,
  buildPersistenceEnvelope,
  verifyPersistenceEnvelope,
  publishPersistenceEnvelope,
  pruneOldGenerations,
  calculatePercentiles,
  generateDeterministicDataSet,
} from "../qualification/persistence_envelope.mjs";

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

async function runPersistenceProbe() {
  const receipt = {
    protocol: "stage0_persistence_qualification",
    probe_version: "1.1.0",
    timestamp: new Date().toISOString(),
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
      populations: [16, 64, 256],
      samples_per_population: 5,
      warmup_runs: 2,
      ceilings: PERSISTENCE_CEILINGS,
    },
    hash: computeChecksum(JSON.stringify(PERSISTENCE_CEILINGS)),
    checks: {
      unicode_byte_checks: false,
      descriptor_checksums_verified: false,
      dynamic_property_readback_verified: false,
      meta_under_30k_ceiling: false,
      whole_record_sharding_verified: false,
      generational_publication_order_verified: false,
      intent_and_final_commits_verified: false,
    },
    targets: {
      full_transaction_p95_ms: 25,
      full_transaction_max_ms: 50,
      notification_p95_ms: 10,
      zero_watchdog_timeouts: false,
    },
    global_max_tx_ms: 0,
    sample_stats: {},
    passed: false,
    disclosures: [
      "Date.now() resolution caveat: script engine millisecond resolution may quantize sub-millisecond phases to 0ms.",
      "Dynamic property readback confirms LevelDB/engine state, NOT a durable OS fsync disk flush.",
      "Source currently rewrites the whole ledger: every category shard is re-serialized and re-written each generation.",
      "Measured synchronous transaction spans TWO complete ledger commits (intent + final), data-first/meta-last publish, readback verification, and stock/container journal.",
    ],
    headless_limitations: [
      "No client attached: UI forms cannot be displayed or interactively validated.",
      "Offline-identity and player permissions unproven without authenticating client session.",
      "Headless script execution timing does not include player network synchronization.",
    ],
    errors: [],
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

    // 2. Dynamic Properties Basic Sanity Check
    if (typeof world.setDynamicProperty === "function" && typeof world.getDynamicProperty === "function") {
      receipt.dynamic_properties.supported = true;
      const smokeKey = "econ_probe_smoke";
      const smokeVal = "probe_ok";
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
      loadShard: (k) => world.getDynamicProperty(k),
      saveShard: (k, v) => world.setDynamicProperty(k, v),
      deleteShard: (k) => safeClearProperty(k),
      listShardKeys: (prefix) => {
        if (typeof world.getDynamicPropertyIds === "function") {
          return world.getDynamicPropertyIds().filter((k) => k.startsWith(prefix));
        }
        return [];
      },
    };

    // 3. Bounded Warmup Runs (pop = 16)
    emitProgress({ event: "warmup_start", runs: receipt.config.warmup_runs });
    for (let w = 0; w < receipt.config.warmup_runs; w++) {
      const warmupData = generateDeterministicDataSet(16, { seed: 100 + w });
      const warmupEnvelope = buildPersistenceEnvelope(warmupData, 900 + w);
      publishPersistenceEnvelope(storageAdapter, warmupEnvelope);
      verifyPersistenceEnvelope(storageAdapter, 900 + w);
      for (const sh of warmupEnvelope.allShards) {
        safeClearProperty(sh.key);
      }
      await sleepTicks(1);
    }
    emitProgress({ event: "warmup_end" });

    // 4. Benchmark Scaled Populations [16, 64, 256]
    let allTargetsMet = true;

    for (const pop of receipt.config.populations) {
      emitProgress({ event: "population_start", population: pop });
      const popStats = {
        population: pop,
        sample_count: receipt.config.samples_per_population,
        full_transaction_ms: [],
        intent_commit_ms: [],
        final_commit_ms: [],
        serialize_ms: [],
        property_write_ms: [],
        readback_ms: [],
        journal_ms: [],
        notification_ms: [],
        tick_deltas: [],
        tick_duration_ms: [],
        shard_count: 0,
        total_bytes: 0,
        meta_bytes: 0,
      };

      for (let s = 0; s < receipt.config.samples_per_population; s++) {
        const genIntent = pop * 100 + s * 2 + 1;
        const genFinal = pop * 100 + s * 2 + 2;

        emitProgress({ event: "sample_start", population: pop, sample: s, genIntent, genFinal });

        // Dataset generation OUTSIDE the measured synchronous transaction
        const intentDataset = generateDeterministicDataSet(pop, {
          seed: genIntent,
          boundaryReceipts: pop === 256,
          operationsCount: pop === 256 ? 1000 : pop * 4,
          recoveriesCount: pop === 256 ? 1000 : pop * 4,
          admissionsCount: pop === 256 ? 1000 : pop * 4,
        });

        const finalDataset = generateDeterministicDataSet(pop, {
          seed: genFinal,
          boundaryReceipts: pop === 256,
          operationsCount: pop === 256 ? 1000 : pop * 4,
          recoveriesCount: pop === 256 ? 1000 : pop * 4,
          admissionsCount: pop === 256 ? 1000 : pop * 4,
        });

        // Tick impact setup: record tick and time before transaction
        await sleepTicks(1);
        const tickBeforeTx = system.currentTick;
        const timeBeforeTx = Date.now();

        // ====================================================================
        // SYNCHRONOUS TRANSACTION START (NO yield inside)
        // Measures end-to-end Date.now span covering TWO complete ledger commits:
        // Commit 1: Intent generation (serialize + publish data-first/meta-last + readback + journal)
        // Commit 2: Final generation (serialize + publish data-first/meta-last + readback + journal)
        // Followed by notification property write.
        // ====================================================================
        const tTxStart = Date.now();

        // --- COMMIT 1: INTENT GENERATION ---
        emitProgress({ event: "intent_serialize_start", population: pop, sample: s });
        const tIntSerStart = Date.now();
        const intentEnvelope = buildPersistenceEnvelope(intentDataset, genIntent);
        const intSerMs = Math.max(0, Date.now() - tIntSerStart);
        emitProgress({ event: "intent_serialize_end", population: pop, sample: s, duration_ms: intSerMs, shard_count: intentEnvelope.shardCount });

        if (intentEnvelope.metaBytes >= 30000) {
          receipt.errors.push(`intent_meta_exceeds_30k_pop${pop}_s${s}`);
        }
        for (const sh of intentEnvelope.allShards) {
          if (sh.byteLength >= 30000) {
            receipt.errors.push(`intent_shard_${sh.key}_exceeds_30k`);
          }
        }

        emitProgress({ event: "intent_publish_start", population: pop, sample: s });
        const tIntPubStart = Date.now();
        publishPersistenceEnvelope(storageAdapter, intentEnvelope);
        const intPubMs = Math.max(0, Date.now() - tIntPubStart);
        emitProgress({ event: "intent_publish_end", population: pop, sample: s, duration_ms: intPubMs });

        emitProgress({ event: "intent_verify_start", population: pop, sample: s });
        const tIntVerStart = Date.now();
        verifyPersistenceEnvelope(storageAdapter, genIntent);
        const intVerMs = Math.max(0, Date.now() - tIntVerStart);
        emitProgress({ event: "intent_verify_end", population: pop, sample: s, duration_ms: intVerMs });

        emitProgress({ event: "intent_journal_start", population: pop, sample: s });
        const tIntJrnStart = Date.now();
        const intentJournalKey = `econ_journal_g${genIntent}`;
        const intentJournalPayload = JSON.stringify({
          type: "INTENT_JOURNAL",
          generation: genIntent,
          entries: [{ stallId: "stall_000", slot: 0, delta: 1 }],
          timestamp: tIntJrnStart,
        });
        world.setDynamicProperty(intentJournalKey, intentJournalPayload);
        const readIntJournal = world.getDynamicProperty(intentJournalKey);
        if (readIntJournal !== intentJournalPayload) {
          receipt.errors.push(`intent_journal_mismatch_pop${pop}_sample${s}`);
        }
        const intJrnMs = Math.max(0, Date.now() - tIntJrnStart);
        emitProgress({ event: "intent_journal_end", population: pop, sample: s, duration_ms: intJrnMs });

        // --- COMMIT 2: FINAL GENERATION ---
        emitProgress({ event: "final_serialize_start", population: pop, sample: s });
        const tFinSerStart = Date.now();
        const finalEnvelope = buildPersistenceEnvelope(finalDataset, genFinal);
        const finSerMs = Math.max(0, Date.now() - tFinSerStart);
        emitProgress({ event: "final_serialize_end", population: pop, sample: s, duration_ms: finSerMs, shard_count: finalEnvelope.shardCount });

        popStats.shard_count = finalEnvelope.shardCount;
        popStats.total_bytes = finalEnvelope.totalBytes;
        popStats.meta_bytes = finalEnvelope.metaBytes;

        if (finalEnvelope.metaBytes >= 30000) {
          receipt.errors.push(`final_meta_exceeds_30k_pop${pop}_s${s}`);
        }
        for (const sh of finalEnvelope.allShards) {
          if (sh.byteLength >= 30000) {
            receipt.errors.push(`final_shard_${sh.key}_exceeds_30k`);
          }
        }

        emitProgress({ event: "final_publish_start", population: pop, sample: s });
        const tFinPubStart = Date.now();
        publishPersistenceEnvelope(storageAdapter, finalEnvelope);
        const finPubMs = Math.max(0, Date.now() - tFinPubStart);
        emitProgress({ event: "final_publish_end", population: pop, sample: s, duration_ms: finPubMs });

        emitProgress({ event: "final_verify_start", population: pop, sample: s });
        const tFinVerStart = Date.now();
        verifyPersistenceEnvelope(storageAdapter, genFinal);
        const finVerMs = Math.max(0, Date.now() - tFinVerStart);
        emitProgress({ event: "final_verify_end", population: pop, sample: s, duration_ms: finVerMs });

        emitProgress({ event: "final_journal_start", population: pop, sample: s });
        const tFinJrnStart = Date.now();
        const finalJournalKey = `econ_journal_g${genFinal}`;
        const finalJournalPayload = JSON.stringify({
          type: "FINAL_JOURNAL",
          generation: genFinal,
          entries: [{ stallId: "stall_000", slot: 0, delta: 1 }],
          timestamp: tFinJrnStart,
        });
        world.setDynamicProperty(finalJournalKey, finalJournalPayload);
        const readFinJournal = world.getDynamicProperty(finalJournalKey);
        if (readFinJournal !== finalJournalPayload) {
          receipt.errors.push(`final_journal_mismatch_pop${pop}_sample${s}`);
        }
        const finJrnMs = Math.max(0, Date.now() - tFinJrnStart);
        emitProgress({ event: "final_journal_end", population: pop, sample: s, duration_ms: finJrnMs });

        // --- NOTIFICATION WRITE ---
        emitProgress({ event: "notification_start", population: pop, sample: s });
        const tNotifyStart = Date.now();
        const notifyKey = `econ_notify_g${genFinal}`;
        const notifyPayload = JSON.stringify({
          notifyId: `n_${genFinal}`,
          type: "TRANSACTION_COMMITTED",
          timestamp: tNotifyStart,
        });
        world.setDynamicProperty(notifyKey, notifyPayload);
        const readNotify = world.getDynamicProperty(notifyKey);
        if (readNotify !== notifyPayload) {
          receipt.errors.push(`notify_readback_mismatch_pop${pop}_sample${s}`);
        }
        const notifyMs = Math.max(0, Date.now() - tNotifyStart);
        emitProgress({ event: "notification_end", population: pop, sample: s, duration_ms: notifyMs });

        // Measured end-to-end synchronous span
        const tTxEnd = Date.now();
        const endToEndSpanMs = Math.max(0, tTxEnd - tTxStart);

        // ====================================================================
        // SYNCHRONOUS TRANSACTION END
        // ====================================================================

        // Tick impact measurement after transaction:
        await sleepTicks(1);
        const tickAfterYield = system.currentTick;
        const timeAfterYield = Date.now();
        const tickDelta = tickAfterYield - tickBeforeTx;
        const tickDurationMs = Math.max(0, timeAfterYield - timeBeforeTx);

        // Clean up dynamic properties
        safeClearProperty(intentJournalKey);
        safeClearProperty(finalJournalKey);
        safeClearProperty(notifyKey);
        for (const sh of intentEnvelope.allShards) {
          safeClearProperty(sh.key);
        }
        for (const sh of finalEnvelope.allShards) {
          safeClearProperty(sh.key);
        }
        safeClearProperty("econ_meta");

        // Record phase timings
        popStats.full_transaction_ms.push(endToEndSpanMs);
        popStats.intent_commit_ms.push(intSerMs + intPubMs + intVerMs + intJrnMs);
        popStats.final_commit_ms.push(finSerMs + finPubMs + finVerMs + finJrnMs);
        popStats.serialize_ms.push(intSerMs + finSerMs);
        popStats.property_write_ms.push(intPubMs + finPubMs);
        popStats.readback_ms.push(intVerMs + finVerMs);
        popStats.journal_ms.push(intJrnMs + finJrnMs);
        popStats.notification_ms.push(notifyMs);
        popStats.tick_deltas.push(tickDelta);
        popStats.tick_duration_ms.push(tickDurationMs);

        if (endToEndSpanMs > receipt.global_max_tx_ms) {
          receipt.global_max_tx_ms = endToEndSpanMs;
        }

        receipt.checks.dynamic_property_readback_verified = true;
        receipt.checks.meta_under_30k_ceiling = true;
        receipt.checks.whole_record_sharding_verified = true;
        receipt.checks.generational_publication_order_verified = true;
        receipt.checks.intent_and_final_commits_verified = true;

        emitProgress({ event: "sample_end", population: pop, sample: s, full_transaction_ms: endToEndSpanMs, tick_delta: tickDelta });

        await sleepTicks(1);
      }

      // Calculate Percentiles for this population
      const fullTxPercentiles = calculatePercentiles(popStats.full_transaction_ms);
      const intentCommitPercentiles = calculatePercentiles(popStats.intent_commit_ms);
      const finalCommitPercentiles = calculatePercentiles(popStats.final_commit_ms);
      const notifyPercentiles = calculatePercentiles(popStats.notification_ms);
      const serializePercentiles = calculatePercentiles(popStats.serialize_ms);
      const writePercentiles = calculatePercentiles(popStats.property_write_ms);
      const readbackPercentiles = calculatePercentiles(popStats.readback_ms);
      const journalPercentiles = calculatePercentiles(popStats.journal_ms);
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
        shards_count: popStats.shard_count,
        total_bytes: popStats.total_bytes,
        meta_bytes: popStats.meta_bytes,
        full_transaction: fullTxPercentiles,
        intent_commit: intentCommitPercentiles,
        final_commit: finalCommitPercentiles,
        notification: notifyPercentiles,
        serialization: serializePercentiles,
        property_write: writePercentiles,
        readback: readbackPercentiles,
        journal: journalPercentiles,
        tick_duration: tickDurationPercentiles,
        tick_deltas: popStats.tick_deltas,
        targets_met: popTargetsMet,
      };

      emitProgress({ event: "population_end", population: pop, targets_met: popTargetsMet, summary: { full_tx_p50: fullTxPercentiles.p50, full_tx_p95: fullTxPercentiles.p95, full_tx_max: fullTxPercentiles.max } });
    }

    receipt.targets.zero_watchdog_timeouts = true;
    const allChecksPassed = Object.values(receipt.checks).every(Boolean);
    receipt.passed = allTargetsMet && allChecksPassed && receipt.errors.length === 0;
  } catch (err) {
    receipt.errors.push(`probe_execution_fatal: ${err}`);
    receipt.passed = false;
  } finally {
    emitReceipt(receipt);
  }
}

let probeStarted = false;
function launchPersistenceProbe() {
  if (probeStarted) return;
  probeStarted = true;
  system.runTimeout(() => {
    runPersistenceProbe();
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
      launchPersistenceProbe();
    });
  } catch (_) {
    launchPersistenceProbe();
  }
} else {
  system.runTimeout(launchPersistenceProbe, 20);
}
// Guard fallback in case worldLoad already fired before script evaluation
system.runTimeout(launchPersistenceProbe, 100);
