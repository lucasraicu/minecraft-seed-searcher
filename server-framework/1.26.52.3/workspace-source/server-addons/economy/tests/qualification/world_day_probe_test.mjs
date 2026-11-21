/**
 * Qualification unit tests for Bedrock native world day & clock probe.
 * Tests:
 * - VM extraction and syntax verification of actual tools/bedrock/world_day_probe.js source
 * - Pure helper computeDisplayDay() one-based calculation invariants (Day 41 -> Display 42)
 * - Controlled mock Bedrock world: natural dawn transition 23999 -> 24000 across ticks
 * - Frozen daylight cycle (doDaylightCycle=false) verification: zero time advance
 * - Admin forward/backward time jumps recorded as clock mutations, never labeled as sleep
 * - In finally block: original absoluteTime, day, timeOfDay, and daylightCycle restored
 * - Fail-closed semantics for:
 *   - Missing getDay, getTimeOfDay, getAbsoluteTime, setAbsoluteTime, setTimeOfDay, gameRules
 *   - Unsafe/negative/NaN initial clock properties
 *   - Failed natural boundary crossing (broken tick progression)
 *   - Failed frozen daylight hold (broken daylight cycle gamerule)
 *   - Falsely claiming sleep skip or full feature certification
 *   - Malformed receipt or invariant violation in validateWorldClockInvariants()
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROBE_PATH = path.resolve(__dirname, "../../tools/bedrock/world_day_probe.js");

function loadProbeInVm(customWorld = undefined, customSystem = undefined) {
  const rawSource = fs.readFileSync(PROBE_PATH, "utf8");

  // Strip @minecraft/server import for Node vm evaluation
  let stripped = rawSource.replace(/^import\s*\{[^}]*\}\s*from\s*["']@minecraft\/server["'];?/m, "");

  // Convert ESM exports to attach to sandbox exports object
  stripped = stripped.replace(
    /export\s+async\s+function\s+([a-zA-Z0-9_]+)\s*\(/g,
    "async function $1("
  );
  stripped = stripped.replace(
    /export\s+function\s+([a-zA-Z0-9_]+)\s*\(/g,
    "function $1("
  );
  stripped = stripped.replace(
    /export\s+const\s+([a-zA-Z0-9_]+)\s*=/g,
    "const $1 ="
  );

  const exportedNames = [
    "RECEIPT_PREFIX",
    "waitTicks",
    "computeDisplayDay",
    "validateWorldClockInvariants",
    "runWorldDayProbe",
  ];

  const exportEpilogue = exportedNames
    .map((name) => `if (typeof ${name} !== "undefined") { exports.${name} = ${name}; }`)
    .join("\n");

  const fullCode = `${stripped}\n${exportEpilogue}`;

  const contextExports = {};
  const logs = [];
  const sandbox = {
    world: customWorld !== null ? customWorld : undefined,
    system: customSystem !== null ? customSystem : undefined,
    console: {
      warn: (msg) => logs.push(msg),
      log: (msg) => logs.push(msg),
      error: (msg) => logs.push(msg),
    },
    exports: contextExports,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    Number,
    JSON,
    Promise,
    TypeError,
    Error,
    Array,
    String,
    Boolean,
    Object,
  };

  const context = vm.createContext(sandbox);
  const script = new vm.Script(fullCode, { filename: "world_day_probe.vm.js" });
  script.runInContext(context);

  return {
    exports: contextExports,
    logs,
    rawSource,
    fullCode,
  };
}

class ControlledMockWorld {
  constructor(options = {}) {
    this.absoluteTime = options.absoluteTime ?? 0;
    this.timeOfDay = options.timeOfDay ?? (this.absoluteTime % 24000);
    this.day = options.day ?? Math.floor(this.absoluteTime / 24000);
    if (options.gameRules) {
      this.gameRules = { ...options.gameRules };
    } else {
      this.gameRules = {
        doDayLightCycle: options.doDayLightCycle ?? true,
      };
    }
    this.afterEvents = {
      worldLoad: {
        subscribe: (cb) => { this._onLoad = cb; },
      },
    };
    this.customOverrides = options.overrides || {};
    this.brokenNaturalTick = options.brokenNaturalTick ?? false;
    this.brokenFreeze = options.brokenFreeze ?? false;
  }

  getDay() {
    if (this.customOverrides.getDay) return this.customOverrides.getDay();
    return this.day;
  }

  getTimeOfDay() {
    if (this.customOverrides.getTimeOfDay) return this.customOverrides.getTimeOfDay();
    return this.timeOfDay;
  }

  getAbsoluteTime() {
    if (this.customOverrides.getAbsoluteTime) return this.customOverrides.getAbsoluteTime();
    return this.absoluteTime;
  }

  setAbsoluteTime(val) {
    if (this.customOverrides.setAbsoluteTime) return this.customOverrides.setAbsoluteTime(val);
    if (typeof val !== "number" || !Number.isSafeInteger(val) || val < 0) {
      throw new Error(`Invalid absoluteTime: ${val}`);
    }
    this.absoluteTime = val;
    this.day = Math.floor(val / 24000);
    this.timeOfDay = val % 24000;
  }

  setTimeOfDay(val) {
    if (this.customOverrides.setTimeOfDay) return this.customOverrides.setTimeOfDay(val);
    if (typeof val !== "number" || !Number.isSafeInteger(val) || val < 0 || val >= 24000) {
      throw new Error(`Invalid timeOfDay: ${val}`);
    }
    this.timeOfDay = val;
    this.absoluteTime = this.day * 24000 + val;
  }

  advanceTicks(ticks) {
    if (this.brokenFreeze) {
      // Daylight cycle supposed to be frozen, but advances anyway
      this.absoluteTime += ticks;
      this.day = Math.floor(this.absoluteTime / 24000);
      this.timeOfDay = this.absoluteTime % 24000;
      return;
    }

    if (this.gameRules && this.gameRules.doDayLightCycle === true) {
      if (this.brokenNaturalTick && this.day === 41) {
        // Buggy engine: advances time but fails to increment day at 24000
        this.absoluteTime += ticks;
        this.timeOfDay = this.absoluteTime % 24000;
        this.day = 41; // Day stuck!
      } else {
        this.absoluteTime += ticks;
        this.day = Math.floor(this.absoluteTime / 24000);
        this.timeOfDay = this.absoluteTime % 24000;
      }
    }
  }
}

class ControlledMockSystem {
  constructor(mockWorld) {
    this.mockWorld = mockWorld;
    this.nextId = 1;
  }

  runTimeout(callback, delayTicks = 0) {
    const id = this.nextId++;
    Promise.resolve().then(() => {
      if (this.mockWorld) {
        this.mockWorld.advanceTicks(delayTicks);
      }
      callback();
    });
    return id;
  }
}

test("World Day Probe: source compilation and Node vm extraction", () => {
  assert.ok(fs.existsSync(PROBE_PATH), "world_day_probe.js must exist on disk");
  const raw = fs.readFileSync(PROBE_PATH, "utf8");
  assert.ok(raw.length > 500, "world_day_probe.js must be non-empty");
  assert.ok(raw.includes("@minecraft/server"), "world_day_probe.js must import @minecraft/server");
  assert.ok(raw.includes("[ECONOMY_RECEIPT]"), "world_day_probe.js must use [ECONOMY_RECEIPT] prefix");

  const loaded = loadProbeInVm();
  assert.equal(typeof loaded.exports.computeDisplayDay, "function");
  assert.equal(typeof loaded.exports.validateWorldClockInvariants, "function");
  assert.equal(typeof loaded.exports.runWorldDayProbe, "function");
  assert.equal(loaded.exports.RECEIPT_PREFIX, "[ECONOMY_RECEIPT]");
});

test("World Day Probe: pure computeDisplayDay() one-based display calculations", () => {
  const { computeDisplayDay } = loadProbeInVm().exports;

  assert.equal(computeDisplayDay(0), 1, "Day 0 must display Day 1");
  assert.equal(computeDisplayDay(1), 2, "Day 1 must display Day 2");
  assert.equal(computeDisplayDay(41), 42, "Day 41 must display Day 42 as per approved spec");
  assert.equal(computeDisplayDay(100), 101, "Day 100 must display Day 101");

  assert.throws(() => computeDisplayDay(-1), TypeError, "Negative day must throw TypeError");
  assert.throws(() => computeDisplayDay(1.5), TypeError, "Fractional day must throw TypeError");
  assert.throws(() => computeDisplayDay(NaN), TypeError, "NaN day must throw TypeError");
  assert.throws(() => computeDisplayDay("41"), TypeError, "String day must throw TypeError");
});

test("World Day Probe: controlled world happy path execution and receipt verification", async () => {
  const initialWorld = new ControlledMockWorld({
    absoluteTime: 12000,
    timeOfDay: 12000,
    day: 0,
    doDayLightCycle: true,
  });
  const mockSystem = new ControlledMockSystem(initialWorld);

  const { exports, logs } = loadProbeInVm(initialWorld, mockSystem);
  const receipt = await exports.runWorldDayProbe(initialWorld, mockSystem);

  assert.equal(receipt.passed, true, "Controlled world probe must pass");
  assert.equal(receipt.protocol, "stage0_world_day_clock_qualification");
  assert.equal(receipt.clock_only, true, "Must be clock_only");
  assert.equal(receipt.sleep_verified, false, "sleep_verified must remain false");
  assert.equal(receipt.sleep_status, "CLIENT_REQUIRED");
  assert.equal(receipt.client_sleep_required, true);
  assert.equal(receipt.day_41_to_display_42_verified, true);
  assert.equal(receipt.natural_transition_verified, true);
  assert.equal(receipt.frozen_daylight_verified, true);
  assert.equal(receipt.admin_time_probes_verified, true);
  assert.equal(receipt.api_availability.doDayLightCycle, true, "api_availability.doDayLightCycle must be true");
  assert.equal(receipt.errors.length, 0, "receipt.errors must be empty on success");

  // Verify evidence details
  const ev = receipt.evidence;
  assert.ok(ev, "evidence must be present");
  assert.equal(ev.initial_state.doDayLightCycle, true, "Initial doDayLightCycle must be captured in evidence");
  assert.equal(ev.day_41_check.observed_day, 41);
  assert.equal(ev.day_41_check.display_day, 42);
  assert.equal(ev.day_41_check.observed_time_of_day, 0);

  assert.equal(ev.natural_transition.pre_transition.day, 41);
  assert.equal(ev.natural_transition.pre_transition.time, 23999);
  assert.equal(ev.natural_transition.post_transition.day, 42);
  assert.equal(ev.natural_transition.natural_dawn_window, true);

  assert.equal(ev.frozen_daylight.frozen_held, true);
  assert.equal(ev.frozen_daylight.ticks_advanced, 0);

  assert.equal(ev.admin_time_forward.operation, "ADMIN_TIME_JUMP_FORWARD");
  assert.equal(ev.admin_time_forward.is_sleep_skip, false, "Admin jump must never be labeled sleep");
  assert.equal(ev.admin_time_backward.operation, "ADMIN_TIME_JUMP_BACKWARD");
  assert.equal(ev.admin_time_backward.is_sleep_skip, false, "Admin jump must never be labeled sleep");
  assert.equal(ev.admin_set_time_of_day.observed_time, 6000);

  // Verify finally state restoration
  assert.equal(initialWorld.getAbsoluteTime(), 12000, "Initial absoluteTime must be restored in finally");
  assert.equal(initialWorld.getDay(), 0, "Initial day must be restored");
  assert.equal(initialWorld.getTimeOfDay(), 12000, "Initial timeOfDay must be restored");
  assert.equal(initialWorld.gameRules.doDayLightCycle, true, "Initial daylight cycle must be restored");
  assert.equal(ev.final_restored_state.restored_doDayLightCycle, true, "Restored doDayLightCycle must be captured in evidence");

  // Validate invariants through exported validator
  const validation = exports.validateWorldClockInvariants(receipt);
  assert.equal(validation.valid, true);
  assert.equal(validation.errors.length, 0);

  // Verify console output
  assert.ok(logs.some((l) => l.includes("[ECONOMY_RECEIPT]") && l.includes("stage0_world_day_clock_qualification")));
});

test("World Day Probe: fail-closed on missing required world APIs", async () => {
  const { runWorldDayProbe } = loadProbeInVm().exports;

  const requiredMethods = ["getDay", "getTimeOfDay", "getAbsoluteTime", "setAbsoluteTime", "setTimeOfDay"];

  for (const method of requiredMethods) {
    const brokenWorld = new ControlledMockWorld();
    brokenWorld[method] = undefined;
    const mockSys = new ControlledMockSystem(brokenWorld);

    const receipt = await runWorldDayProbe(brokenWorld, mockSys);
    assert.equal(receipt.passed, false, `Probe must fail closed when ${method} is missing`);
    assert.ok(
      receipt.errors.some((e) => e.includes(`${method} is not a function`)),
      `Error list must mention missing ${method}`
    );
  }

  // Missing gameRules
  const noGameRulesWorld = new ControlledMockWorld();
  noGameRulesWorld.gameRules = undefined;
  const mockSys = new ControlledMockSystem(noGameRulesWorld);
  const receipt = await runWorldDayProbe(noGameRulesWorld, mockSys);
  assert.equal(receipt.passed, false, "Probe must fail closed when gameRules is missing");
  assert.ok(receipt.errors.some((e) => e.includes("gameRules is missing")));

  // Missing doDayLightCycle in gameRules
  const noCycleWorld = new ControlledMockWorld({ gameRules: {} });
  const mockSysCycle = new ControlledMockSystem(noCycleWorld);
  const receiptCycle = await runWorldDayProbe(noCycleWorld, mockSysCycle);
  assert.equal(receiptCycle.passed, false, "Probe must fail closed when doDayLightCycle is missing");
  assert.ok(receiptCycle.errors.some((e) => e.includes("doDayLightCycle is missing or not a boolean")));
});

test("World Day Probe: fail-closed on unsafe/invalid initial clock values", async () => {
  const { runWorldDayProbe } = loadProbeInVm().exports;

  // Negative initial absolute time
  const negAbsWorld = new ControlledMockWorld({
    overrides: { getAbsoluteTime: () => -1 },
  });
  const rec1 = await runWorldDayProbe(negAbsWorld, new ControlledMockSystem(negAbsWorld));
  assert.equal(rec1.passed, false);
  assert.ok(rec1.errors.some((e) => e.includes("Invalid initial absoluteTime")));

  // NaN initial timeOfDay
  const nanTimeWorld = new ControlledMockWorld({
    overrides: { getTimeOfDay: () => NaN },
  });
  const rec2 = await runWorldDayProbe(nanTimeWorld, new ControlledMockSystem(nanTimeWorld));
  assert.equal(rec2.passed, false);
  assert.ok(rec2.errors.some((e) => e.includes("Invalid initial timeOfDay")));

  // Negative initial day
  const negDayWorld = new ControlledMockWorld({
    overrides: { getDay: () => -10 },
  });
  const rec3 = await runWorldDayProbe(negDayWorld, new ControlledMockSystem(negDayWorld));
  assert.equal(rec3.passed, false);
  assert.ok(rec3.errors.some((e) => e.includes("Invalid initial day")));
});

test("World Day Probe: fail-closed if natural dawn boundary crossing fails (engine day counter stuck)", async () => {
  const brokenWorld = new ControlledMockWorld({
    brokenNaturalTick: true,
  });
  const mockSys = new ControlledMockSystem(brokenWorld);

  const { runWorldDayProbe } = loadProbeInVm().exports;
  const receipt = await runWorldDayProbe(brokenWorld, mockSys);

  assert.equal(receipt.passed, false, "Must fail closed when natural transition day does not increment");
  assert.equal(receipt.natural_transition_verified, false);
  assert.ok(receipt.errors.some((e) => e.includes("Natural day transition failed")));
});

test("World Day Probe: fail-closed if frozen daylight cycle advances anyway (broken gamerule)", async () => {
  const brokenWorld = new ControlledMockWorld({
    brokenFreeze: true,
  });
  const mockSys = new ControlledMockSystem(brokenWorld);

  const { runWorldDayProbe } = loadProbeInVm().exports;
  const receipt = await runWorldDayProbe(brokenWorld, mockSys);

  assert.equal(receipt.passed, false, "Must fail closed when daylight cycle advances while doDayLightCycle=false");
  assert.equal(receipt.frozen_daylight_verified, false);
  assert.ok(receipt.errors.some((e) => e.includes("Frozen daylight failed")));
});

test("World Day Probe: explicit mock wrong-case-only property negative catches future typo", async () => {
  // Only wrong-case property present: doDaylightCycle (lowercase 'l')
  const wrongCaseWorld = new ControlledMockWorld({
    gameRules: { doDaylightCycle: true },
    absoluteTime: 5000,
  });
  const mockSys = new ControlledMockSystem(wrongCaseWorld);
  const { runWorldDayProbe } = loadProbeInVm().exports;

  const receipt = await runWorldDayProbe(wrongCaseWorld, mockSys);
  assert.equal(receipt.passed, false, "Must fail closed when only wrong-case doDaylightCycle is present");
  assert.ok(
    receipt.errors.some((e) => e.includes("world.gameRules.doDayLightCycle is missing or not a boolean")),
    "Errors must cite missing doDayLightCycle boolean"
  );
  // Invariant: probe must fail closed BEFORE any clock or gamerule mutations, and never create property
  assert.equal("doDayLightCycle" in wrongCaseWorld.gameRules, false, "Must never create doDayLightCycle on unsupported gameRules");
  assert.equal(wrongCaseWorld.getAbsoluteTime(), 5000, "Must not mutate clock before gamerule validation");
});

test("World Day Probe: readback dropping setting failure fails closed before clock mutation", async () => {
  const dropWorld = new ControlledMockWorld({
    absoluteTime: 7000,
  });
  // Define property that drops setting writes
  Object.defineProperty(dropWorld.gameRules, "doDayLightCycle", {
    get() { return true; },
    set(_val) { /* drop write */ },
    configurable: true,
    enumerable: true,
  });
  const mockSys = new ControlledMockSystem(dropWorld);
  const { runWorldDayProbe } = loadProbeInVm().exports;

  const receipt = await runWorldDayProbe(dropWorld, mockSys);
  assert.equal(receipt.passed, false, "Must fail closed if roundtrip toggle readback drops setting");
  assert.ok(
    receipt.errors.some((e) => e.includes("failed roundtrip toggle")),
    "Error must identify roundtrip toggle / readback failure"
  );
  assert.equal(dropWorld.getAbsoluteTime(), 7000, "Clock must not be mutated when gamerule readback fails");
});

test("World Day Probe: genuine change and initially-frozen restoration cases", async () => {
  // World is initially frozen: doDayLightCycle = false
  const frozenWorld = new ControlledMockWorld({
    absoluteTime: 12000,
    timeOfDay: 12000,
    day: 0,
    doDayLightCycle: false,
  });
  const mockSys = new ControlledMockSystem(frozenWorld);
  const { runWorldDayProbe } = loadProbeInVm().exports;

  const receipt = await runWorldDayProbe(frozenWorld, mockSys);
  assert.equal(receipt.passed, true, "Probe must pass on initially-frozen world");
  assert.equal(receipt.evidence.initial_state.doDayLightCycle, false, "Initial frozen state must be recorded as false");
  assert.equal(receipt.natural_transition_verified, true, "Natural transition must succeed by enabling cycle");
  assert.equal(receipt.frozen_daylight_verified, true, "Freeze check must hold");
  // Verify that in finally block, original false state was restored
  assert.equal(frozenWorld.gameRules.doDayLightCycle, false, "Finally block must restore original frozen false state");
  assert.equal(receipt.evidence.final_restored_state.restored_doDayLightCycle, false, "Restored state must record false");
});

test("World Day Probe: controlled clock advances ONLY when exact doDayLightCycle gamerule is true", () => {
  const world1 = new ControlledMockWorld({
    absoluteTime: 100,
    doDayLightCycle: true,
  });
  world1.advanceTicks(5);
  assert.equal(world1.getAbsoluteTime(), 105, "Clock must advance when doDayLightCycle is true");

  const world2 = new ControlledMockWorld({
    absoluteTime: 100,
    doDayLightCycle: false,
  });
  world2.advanceTicks(5);
  assert.equal(world2.getAbsoluteTime(), 100, "Clock must NOT advance when doDayLightCycle is false");

  // Typo case only (doDaylightCycle: true with lowercase l) does not advance clock
  const world3 = new ControlledMockWorld({
    absoluteTime: 100,
    gameRules: { doDaylightCycle: true },
  });
  world3.advanceTicks(5);
  assert.equal(world3.getAbsoluteTime(), 100, "Clock must NOT advance when only typo doDaylightCycle is present");
});

test("World Day Probe: validateWorldClockInvariants strictly rejects invalid or false receipts", () => {
  const { validateWorldClockInvariants } = loadProbeInVm().exports;

  // Null/undefined receipt
  assert.equal(validateWorldClockInvariants(null).valid, false);
  assert.equal(validateWorldClockInvariants({}).valid, false);

  const validReceiptTemplate = {
    probe: "native-world-day-probe-v1",
    protocol: "stage0_world_day_clock_qualification",
    clock_only: true,
    sleep_verified: false,
    client_sleep_required: true,
    day_41_to_display_42_verified: true,
    natural_transition_verified: true,
    frozen_daylight_verified: true,
    admin_time_probes_verified: true,
    passed: true,
    errors: [],
    evidence: {
      day_41_check: { observed_day: 41, display_day: 42 },
      natural_transition: { post_transition: { day: 42 }, natural_dawn_window: true },
      frozen_daylight: { frozen_held: true },
      admin_time_forward: { is_sleep_skip: false },
      admin_time_backward: { is_sleep_skip: false },
    },
  };

  // Valid template succeeds
  assert.equal(validateWorldClockInvariants(validReceiptTemplate).valid, true);

  // Reject falsely claiming sleep qualification
  const fakeSleepReceipt = { ...validReceiptTemplate, sleep_verified: true };
  const resSleep = validateWorldClockInvariants(fakeSleepReceipt);
  assert.equal(resSleep.valid, false);
  assert.ok(resSleep.errors.some((e) => e.includes("sleep_verified_must_be_false")));

  // Reject not clock_only
  const notClockOnly = { ...validReceiptTemplate, clock_only: false };
  assert.equal(validateWorldClockInvariants(notClockOnly).valid, false);

  // Reject missing client_sleep_required flag
  const missingClientSleep = { ...validReceiptTemplate, client_sleep_required: false };
  assert.equal(validateWorldClockInvariants(missingClientSleep).valid, false);

  // Reject admin jump falsely labeled as sleep
  const fakeAdminSleep = JSON.parse(JSON.stringify(validReceiptTemplate));
  fakeAdminSleep.evidence.admin_time_forward.is_sleep_skip = true;
  const resAdminSleep = validateWorldClockInvariants(fakeAdminSleep);
  assert.equal(resAdminSleep.valid, false);
  assert.ok(resAdminSleep.errors.some((e) => e.includes("falsely_labeled_as_sleep")));

  // Reject passed=true with errors present
  const passedWithErrors = { ...validReceiptTemplate, errors: ["some_error"] };
  assert.equal(validateWorldClockInvariants(passedWithErrors).valid, false);

  // Reject invalid api_availability doDayLightCycle
  const badApiReceipt = {
    ...validReceiptTemplate,
    api_availability: { doDayLightCycle: false },
  };
  assert.equal(validateWorldClockInvariants(badApiReceipt).valid, false);

  // Reject invalid evidence initial_state doDayLightCycle
  const badInitialReceipt = {
    ...validReceiptTemplate,
    evidence: {
      ...validReceiptTemplate.evidence,
      initial_state: { doDayLightCycle: "not-a-boolean" },
    },
  };
  assert.equal(validateWorldClockInvariants(badInitialReceipt).valid, false);
});
