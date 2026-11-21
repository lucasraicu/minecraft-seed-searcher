// Standalone disposable BDS native world day & clock qualification probe.
// Target API: @minecraft/server 2.11.0-beta.
// Runs strictly in isolated, disposable qualification test worlds; never execute in production/live worlds.
// Uses only headless server APIs; no API that requires a connected player.

import { world, system } from "@minecraft/server";

export const RECEIPT_PREFIX = "[ECONOMY_RECEIPT]";
export const waitTicks = (ticks, sys = (typeof system !== "undefined" ? system : undefined)) =>
  new Promise((resolve) => {
    if (sys && typeof sys.runTimeout === "function") {
      sys.runTimeout(resolve, ticks);
    } else {
      setTimeout(resolve, Math.max(1, ticks * 50));
    }
  });

/**
 * Computes one-based display day from 0-based world age day.
 * Conforms to approved DAILY_WEALTH_ANNOUNCEMENT.md: displayDay = world.getDay() + 1.
 */
export function computeDisplayDay(rawDay) {
  if (typeof rawDay !== "number" || !Number.isSafeInteger(rawDay) || rawDay < 0) {
    throw new TypeError(`Invalid rawDay: must be non-negative safe integer, got ${rawDay}`);
  }
  return rawDay + 1;
}

/**
 * Validates clock qualification receipt invariants strictly.
 * Pure JS validation helper export for test runners and host verification.
 */
export function validateWorldClockInvariants(receipt) {
  const errors = [];
  if (!receipt || typeof receipt !== "object") {
    return { valid: false, errors: ["missing_or_invalid_receipt"] };
  }
  if (receipt.protocol !== "stage0_world_day_clock_qualification") {
    errors.push(`protocol_mismatch: got ${receipt.protocol}`);
  }
  if (receipt.clock_only !== true) {
    errors.push("clock_only_must_be_true");
  }
  if (receipt.sleep_verified !== false) {
    errors.push("sleep_verified_must_be_false_cannot_fake_player_sleep");
  }
  if (receipt.client_sleep_required !== true) {
    errors.push("client_sleep_required_must_be_true");
  }
  if (receipt.day_41_to_display_42_verified !== true) {
    errors.push("day_41_to_display_42_not_verified");
  }
  if (receipt.natural_transition_verified !== true) {
    errors.push("natural_transition_not_verified");
  }
  if (receipt.frozen_daylight_verified !== true) {
    errors.push("frozen_daylight_not_verified");
  }
  if (receipt.admin_time_probes_verified !== true) {
    errors.push("admin_time_probes_not_verified");
  }
  if (!Array.isArray(receipt.errors) || receipt.errors.length > 0) {
    errors.push(`receipt_has_errors: ${JSON.stringify(receipt.errors)}`);
  }
  if (receipt.passed !== true) {
    errors.push("receipt_passed_not_true");
  }
  if (receipt.api_availability && receipt.api_availability.doDayLightCycle !== true) {
    errors.push("api_availability_doDayLightCycle_not_true");
  }
  const ev = receipt.evidence;
  if (!ev) {
    errors.push("missing_evidence");
  } else {
    if (ev.day_41_check?.observed_day !== 41 || ev.day_41_check?.display_day !== 42) {
      errors.push("evidence_day_41_mismatch");
    }
    if (ev.natural_transition?.post_transition?.day !== 42) {
      errors.push("evidence_natural_transition_post_day_mismatch");
    }
    if (ev.natural_transition?.natural_dawn_window !== true) {
      errors.push("evidence_natural_dawn_window_mismatch");
    }
    if (ev.frozen_daylight?.frozen_held !== true) {
      errors.push("evidence_frozen_daylight_not_held");
    }
    if (ev.admin_time_forward?.is_sleep_skip === true || ev.admin_time_backward?.is_sleep_skip === true) {
      errors.push("admin_time_falsely_labeled_as_sleep");
    }
    if (ev.initial_state && typeof ev.initial_state.doDayLightCycle !== "boolean") {
      errors.push("evidence_initial_state_missing_doDayLightCycle");
    }
    if (ev.final_restored_state && typeof (ev.final_restored_state.restored_doDayLightCycle ?? ev.final_restored_state.restored_daylight_cycle) !== "boolean") {
      errors.push("evidence_final_restored_state_missing_doDayLightCycle");
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Runs the headless Stage 0 world-day clock qualification probe.
 * Returns the structured receipt.
 */
export async function runWorldDayProbe(
  worldInstance = (typeof world !== "undefined" ? world : undefined),
  systemInstance = (typeof system !== "undefined" ? system : undefined)
) {
  const receipt = {
    probe: "native-world-day-probe-v1",
    protocol: "stage0_world_day_clock_qualification",
    probe_version: "1.0.0",
    timestamp: new Date().toISOString(),
    target_api: "@minecraft/server 2.11.0-beta",
    clock_only: true,
    sleep_verified: false,
    sleep_status: "CLIENT_REQUIRED",
    client_sleep_required: true,
    api_availability: {
      getDay: false,
      getTimeOfDay: false,
      getAbsoluteTime: false,
      setAbsoluteTime: false,
      setTimeOfDay: false,
      gameRules: false,
      doDayLightCycle: false,
    },
    day_41_to_display_42_verified: false,
    natural_transition_verified: false,
    frozen_daylight_verified: false,
    admin_time_probes_verified: false,
    evidence: {
      initial_state: null,
      day_41_check: null,
      natural_transition: null,
      frozen_daylight: null,
      admin_time_forward: null,
      admin_time_backward: null,
      admin_set_time_of_day: null,
      final_restored_state: null,
    },
    disclosures: [
      "Stage 0 clock-only qualification: verifies getDay(), getTimeOfDay(), getAbsoluteTime(), natural dawn boundary, and frozen daylight cycle.",
      "Sleep-based day skip qualification requires connected client player(s) and 25% multiplayer sleep rule verification; headless BDS cannot simulate player bed sleep.",
      "Administrative time changes (setAbsoluteTime / setTimeOfDay) are verified as manual clock mutations and are NEVER labeled or certified as sleep skips.",
      "Daily wealth announcements must use high-water mark deduplication to prevent announcement flood on forward jumps and replay on backward time changes.",
    ],
    passed: false,
    errors: [],
    executionStatus: "DISPOSABLE_PROBE_STANDALONE_READY",
  };

  const w = worldInstance;
  const s = systemInstance;
  let origAbsoluteTime = null;
  let origTimeOfDay = null;
  let origDay = null;
  let origDoDayLightCycle = null;

  try {
    // 1. Verify API availability (fail closed on missing methods/properties)
    if (!w || typeof w !== "object") {
      receipt.errors.push("world instance is missing or not an object");
      return receipt;
    }
    if (typeof w.getDay !== "function") receipt.errors.push("world.getDay is not a function");
    else receipt.api_availability.getDay = true;

    if (typeof w.getTimeOfDay !== "function") receipt.errors.push("world.getTimeOfDay is not a function");
    else receipt.api_availability.getTimeOfDay = true;

    if (typeof w.getAbsoluteTime !== "function") receipt.errors.push("world.getAbsoluteTime is not a function");
    else receipt.api_availability.getAbsoluteTime = true;

    if (typeof w.setAbsoluteTime !== "function") receipt.errors.push("world.setAbsoluteTime is not a function");
    else receipt.api_availability.setAbsoluteTime = true;

    if (typeof w.setTimeOfDay !== "function") receipt.errors.push("world.setTimeOfDay is not a function");
    else receipt.api_availability.setTimeOfDay = true;

    if (!w.gameRules || typeof w.gameRules !== "object") {
      receipt.errors.push("world.gameRules is missing or not an object");
    } else {
      receipt.api_availability.gameRules = true;
      if (typeof w.gameRules.doDayLightCycle !== "boolean") {
        receipt.errors.push("world.gameRules.doDayLightCycle is missing or not a boolean");
      } else {
        receipt.api_availability.doDayLightCycle = true;
      }
    }

    if (receipt.errors.length > 0) {
      receipt.passed = false;
      return receipt;
    }

    // Roundtrip toggle validation: verify property setter actually modifies gamerule
    // and setting is not dropped (e.g. readback failure or read-only property) BEFORE any clock mutations.
    // Unsupported property fails closed before writes and never creates property.
    const initialCycle = w.gameRules.doDayLightCycle;
    w.gameRules.doDayLightCycle = !initialCycle;
    if (w.gameRules.doDayLightCycle !== !initialCycle) {
      receipt.errors.push("world.gameRules.doDayLightCycle failed roundtrip toggle: setting was dropped or readback failed");
    }
    w.gameRules.doDayLightCycle = initialCycle;
    if (w.gameRules.doDayLightCycle !== initialCycle) {
      receipt.errors.push("world.gameRules.doDayLightCycle failed roundtrip restore toggle: setting was dropped or readback failed");
    }

    if (receipt.errors.length > 0) {
      receipt.passed = false;
      return receipt;
    }

    // 2. Capture baseline state
    origAbsoluteTime = w.getAbsoluteTime();
    origTimeOfDay = w.getTimeOfDay();
    origDay = w.getDay();
    origDoDayLightCycle = w.gameRules.doDayLightCycle;

    receipt.evidence.initial_state = {
      absoluteTime: origAbsoluteTime,
      timeOfDay: origTimeOfDay,
      day: origDay,
      doDayLightCycle: origDoDayLightCycle,
    };

    if (!Number.isSafeInteger(origAbsoluteTime) || origAbsoluteTime < 0) {
      receipt.errors.push(`Invalid initial absoluteTime: ${origAbsoluteTime}`);
    }
    if (!Number.isSafeInteger(origTimeOfDay) || origTimeOfDay < 0 || origTimeOfDay >= 24000) {
      receipt.errors.push(`Invalid initial timeOfDay: ${origTimeOfDay}`);
    }
    if (!Number.isSafeInteger(origDay) || origDay < 0) {
      receipt.errors.push(`Invalid initial day: ${origDay}`);
    }
    if (typeof origDoDayLightCycle !== "boolean") {
      receipt.errors.push(`Invalid initial doDayLightCycle: ${origDoDayLightCycle}`);
    }
    if (receipt.errors.length > 0) {
      receipt.passed = false;
      return receipt;
    }

    // Stage 1: Day 41 -> Display Day 42 verification
    const day41Ticks = 41 * 24000; // 984000 ticks
    w.setAbsoluteTime(day41Ticks);

    const d41Observed = w.getDay();
    const d41Time = w.getTimeOfDay();
    const d41Abs = w.getAbsoluteTime();
    const d41Display = computeDisplayDay(d41Observed);

    receipt.evidence.day_41_check = {
      set_absolute_ticks: day41Ticks,
      observed_absolute_ticks: d41Abs,
      observed_day: d41Observed,
      display_day: d41Display,
      observed_time_of_day: d41Time,
    };

    if (d41Observed !== 41) {
      receipt.errors.push(`Day 41 verification failed: expected world.getDay() === 41, got ${d41Observed}`);
    }
    if (d41Display !== 42) {
      receipt.errors.push(`Display day verification failed: expected displayDay === 42, got ${d41Display}`);
    }
    if (d41Time !== 0) {
      receipt.errors.push(`Time of day at tick 0 of Day 41 expected 0, got ${d41Time}`);
    }
    if (d41Abs !== day41Ticks) {
      receipt.errors.push(`Absolute time expected ${day41Ticks}, got ${d41Abs}`);
    }

    receipt.day_41_to_display_42_verified = (
      d41Observed === 41 && d41Display === 42 && d41Time === 0 && d41Abs === day41Ticks
    );

    // Stage 2: Actual natural day transition over 23999 -> 24000
    // Set absolute time to 23999 of day 41 (1007999 ticks)
    const preDawnTicks = day41Ticks + 23999;
    w.setAbsoluteTime(preDawnTicks);
    w.gameRules.doDayLightCycle = true;
    if (w.gameRules.doDayLightCycle !== true) {
      receipt.errors.push("Failed to enable world.gameRules.doDayLightCycle for natural transition");
    }

    const preDay = w.getDay();
    const preTime = w.getTimeOfDay();
    const preAbs = w.getAbsoluteTime();

    if (preDay !== 41) {
      receipt.errors.push(`Pre-dawn day mismatch: expected 41, got ${preDay}`);
    }
    if (preTime !== 23999) {
      receipt.errors.push(`Pre-dawn timeOfDay mismatch: expected 23999, got ${preTime}`);
    }

    // Allow ticks across boundary naturally (< 15 sec, near boundary natural crossing few ticks)
    await waitTicks(3, s);

    const postDay = w.getDay();
    const postTime = w.getTimeOfDay();
    const postAbs = w.getAbsoluteTime();
    const inDawnWindow = postTime >= 0 && postTime < 1000;

    receipt.evidence.natural_transition = {
      pre_transition: { abs: preAbs, day: preDay, time: preTime },
      post_transition: { abs: postAbs, day: postDay, time: postTime },
      ticks_advanced: postAbs - preAbs,
      natural_dawn_window: inDawnWindow,
    };

    if (postDay !== 42) {
      receipt.errors.push(`Natural day transition failed: expected day to advance to 42, got ${postDay}`);
    }
    if (postDay !== preDay + 1) {
      receipt.errors.push(`Natural day increment failed: postDay (${postDay}) !== preDay (${preDay}) + 1`);
    }
    if (postAbs <= preAbs) {
      receipt.errors.push(`Absolute time did not advance naturally: pre=${preAbs}, post=${postAbs}`);
    }
    if (!inDawnWindow) {
      receipt.errors.push(`Natural dawn time of day expected in dawn window [0, 1000), got ${postTime}`);
    }

    receipt.natural_transition_verified = (
      preDay === 41 && preTime === 23999 && postDay === 42 && postAbs > preAbs && inDawnWindow
    );

    // Stage 3: Frozen daylight cycle verification (no advance)
    w.gameRules.doDayLightCycle = false;
    if (w.gameRules.doDayLightCycle !== false) {
      receipt.errors.push("Failed to disable world.gameRules.doDayLightCycle for freeze check");
    }

    const freezeStartAbs = w.getAbsoluteTime();
    const freezeStartTime = w.getTimeOfDay();
    const freezeStartDay = w.getDay();

    await waitTicks(5, s);

    const freezeEndAbs = w.getAbsoluteTime();
    const freezeEndTime = w.getTimeOfDay();
    const freezeEndDay = w.getDay();
    const frozenHeld = (
      freezeEndAbs === freezeStartAbs &&
      freezeEndTime === freezeStartTime &&
      freezeEndDay === freezeStartDay
    );

    receipt.evidence.frozen_daylight = {
      freeze_start: { abs: freezeStartAbs, time: freezeStartTime, day: freezeStartDay },
      freeze_end: { abs: freezeEndAbs, time: freezeEndTime, day: freezeEndDay },
      ticks_advanced: freezeEndAbs - freezeStartAbs,
      frozen_held: frozenHeld,
    };

    if (freezeEndAbs !== freezeStartAbs) {
      receipt.errors.push(`Frozen daylight failed: absolute time advanced from ${freezeStartAbs} to ${freezeEndAbs}`);
    }
    if (freezeEndTime !== freezeStartTime) {
      receipt.errors.push(`Frozen daylight failed: time of day advanced from ${freezeStartTime} to ${freezeEndTime}`);
    }
    if (freezeEndDay !== freezeStartDay) {
      receipt.errors.push(`Frozen daylight failed: day changed from ${freezeStartDay} to ${freezeEndDay}`);
    }

    receipt.frozen_daylight_verified = frozenHeld;

    // Restore daylight cycle
    w.gameRules.doDayLightCycle = true;
    if (w.gameRules.doDayLightCycle !== true) {
      receipt.errors.push("Failed to re-enable world.gameRules.doDayLightCycle");
    }

    // Stage 4: Forward and backward admin-time probes
    // Forward admin jump: skip forward 2 days (+48000 ticks)
    const curAbsBeforeForward = w.getAbsoluteTime();
    const targetForwardAbs = curAbsBeforeForward + 48000;
    w.setAbsoluteTime(targetForwardAbs);

    const afterForwardAbs = w.getAbsoluteTime();
    const afterForwardDay = w.getDay();
    const afterForwardTime = w.getTimeOfDay();
    const expectedForwardDay = Math.floor(targetForwardAbs / 24000);

    receipt.evidence.admin_time_forward = {
      operation: "ADMIN_TIME_JUMP_FORWARD",
      is_sleep_skip: false,
      from_abs: curAbsBeforeForward,
      target_abs: targetForwardAbs,
      result_abs: afterForwardAbs,
      result_day: afterForwardDay,
      result_time: afterForwardTime,
    };

    if (afterForwardAbs !== targetForwardAbs) {
      receipt.errors.push(`Forward admin jump absolute time mismatch: expected ${targetForwardAbs}, got ${afterForwardAbs}`);
    }
    if (afterForwardDay !== expectedForwardDay) {
      receipt.errors.push(`Forward admin jump day mismatch: expected ${expectedForwardDay}, got ${afterForwardDay}`);
    }

    // Backward admin jump: step backward 1 day (-24000 ticks)
    const curAbsBeforeBackward = w.getAbsoluteTime();
    const targetBackwardAbs = Math.max(0, curAbsBeforeBackward - 24000);
    w.setAbsoluteTime(targetBackwardAbs);

    const afterBackwardAbs = w.getAbsoluteTime();
    const afterBackwardDay = w.getDay();
    const afterBackwardTime = w.getTimeOfDay();
    const expectedBackwardDay = Math.floor(targetBackwardAbs / 24000);

    receipt.evidence.admin_time_backward = {
      operation: "ADMIN_TIME_JUMP_BACKWARD",
      is_sleep_skip: false,
      from_abs: curAbsBeforeBackward,
      target_abs: targetBackwardAbs,
      result_abs: afterBackwardAbs,
      result_day: afterBackwardDay,
      result_time: afterBackwardTime,
    };

    if (afterBackwardAbs !== targetBackwardAbs) {
      receipt.errors.push(`Backward admin jump absolute time mismatch: expected ${targetBackwardAbs}, got ${afterBackwardAbs}`);
    }
    if (afterBackwardDay !== expectedBackwardDay) {
      receipt.errors.push(`Backward admin jump day mismatch: expected ${expectedBackwardDay}, got ${afterBackwardDay}`);
    }

    // Set time of day probe: set to noon (6000)
    w.setTimeOfDay(6000);

    const noonTime = w.getTimeOfDay();
    const noonDay = w.getDay();

    receipt.evidence.admin_set_time_of_day = {
      operation: "ADMIN_SET_TIME_OF_DAY_NOON",
      set_time: 6000,
      observed_time: noonTime,
      observed_day: noonDay,
    };

    if (noonTime !== 6000) {
      receipt.errors.push(`setTimeOfDay(6000) mismatch: expected 6000, got ${noonTime}`);
    }

    receipt.admin_time_probes_verified = (
      afterForwardAbs === targetForwardAbs &&
      afterForwardDay === expectedForwardDay &&
      afterBackwardAbs === targetBackwardAbs &&
      afterBackwardDay === expectedBackwardDay &&
      noonTime === 6000
    );

  } catch (err) {
    receipt.errors.push(`probe_fatal_error: ${err instanceof Error ? err.stack || err.message : String(err)}`);
  } finally {
    // Stage 5: Save/restore original absoluteTime and doDayLightCycle on disposable world
    try {
      if (origAbsoluteTime !== null && typeof w?.setAbsoluteTime === "function") {
        w.setAbsoluteTime(origAbsoluteTime);
      }
      if (typeof origDoDayLightCycle === "boolean" && w?.gameRules) {
        w.gameRules.doDayLightCycle = origDoDayLightCycle;
        if (w.gameRules.doDayLightCycle !== origDoDayLightCycle) {
          receipt.errors.push(`failed_to_restore_initial_doDayLightCycle: expected ${origDoDayLightCycle}, got ${w.gameRules.doDayLightCycle}`);
        }
      }
      if (typeof w?.getAbsoluteTime === "function" && typeof w?.getDay === "function" && typeof w?.getTimeOfDay === "function") {
        receipt.evidence.final_restored_state = {
          restored_abs: w.getAbsoluteTime(),
          restored_day: w.getDay(),
          restored_time: w.getTimeOfDay(),
          restored_doDayLightCycle: w.gameRules?.doDayLightCycle,
          restored_daylight_cycle: w.gameRules?.doDayLightCycle,
        };
      }
    } catch (restoreErr) {
      receipt.errors.push(`failed_to_restore_initial_clock_state: ${restoreErr}`);
    }

    receipt.passed = (
      receipt.api_availability.getDay &&
      receipt.api_availability.getTimeOfDay &&
      receipt.api_availability.getAbsoluteTime &&
      receipt.api_availability.setAbsoluteTime &&
      receipt.api_availability.setTimeOfDay &&
      receipt.api_availability.gameRules &&
      receipt.api_availability.doDayLightCycle &&
      receipt.day_41_to_display_42_verified &&
      receipt.natural_transition_verified &&
      receipt.frozen_daylight_verified &&
      receipt.admin_time_probes_verified &&
      receipt.sleep_verified === false &&
      receipt.client_sleep_required === true &&
      receipt.clock_only === true &&
      receipt.errors.length === 0
    );

    console.warn(`${RECEIPT_PREFIX} ${JSON.stringify(receipt)}`);
    return receipt;
  }
}

let probeStarted = false;
function launchWorldDayProbe() {
  if (probeStarted) return;
  probeStarted = true;
  if (typeof system !== "undefined" && system && typeof system.runTimeout === "function") {
    system.runTimeout(() => {
      runWorldDayProbe();
    }, 10);
  }
}

if (
  typeof world !== "undefined" &&
  world &&
  world.afterEvents &&
  world.afterEvents.worldLoad &&
  typeof world.afterEvents.worldLoad.subscribe === "function"
) {
  try {
    world.afterEvents.worldLoad.subscribe(() => {
      launchWorldDayProbe();
    });
  } catch (_) {
    launchWorldDayProbe();
  }
} else if (typeof system !== "undefined" && system && typeof system.runTimeout === "function") {
  system.runTimeout(launchWorldDayProbe, 20);
  system.runTimeout(launchWorldDayProbe, 100);
}
