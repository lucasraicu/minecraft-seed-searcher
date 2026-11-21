# Bedrock Stage 0 World-Day Clock Qualification Report

- **Probe Target**: `@minecraft/server 2.11.0-beta` standalone headless qualification probe (`world_day_probe.js`).
- **Runner Branch**: `run_native_probe.py day` with isolated disposable root `scratch/day-1`, GlobalBDSLock, 120s max timeout.
- **Protocol**: `stage0_world_day_clock_qualification` (`clock_only: true`, `sleep_verified: false`).
- **Zero Live World Mutation**: No player inventory, container scans, packs, money mutations, or map structures installed.

## SDK GameRule Alignment & Native Diagnostic Fix
- **Source Evidence**: Pinned archive `@minecraft/server/index.d.ts` line 14603 declares exact SDK name `doDayLightCycle: boolean;` (capital `L`).
- **Native Diagnostic Root Cause**: In initial native run (`day_native_result.json`), probe checked/wrote incorrect `doDaylightCycle` (lowercase `l`). The property evaluated to `undefined`, `api_availability.doDaylightCycle` was `false` without failing closed, and setting `w.gameRules.doDaylightCycle = true` created a non-functional expando property without enabling engine daylight. Consequently, 0 ticks advanced across day 41 dawn (`ticks_advanced: 0`, failing natural dawn transition).
- **Hardened Probe Semantics**:
  1. **Strict Type Requirement**: Requires `typeof world.gameRules.doDayLightCycle === "boolean"` BEFORE any clock mutations or writes.
  2. **Fail-Closed Before Writes**: Unsupported property (including wrong-case typos like `doDaylightCycle`) fails closed immediately and NEVER creates the property.
  3. **Roundtrip Toggle Validation**: Toggles `doDayLightCycle` before clock mutation and verifies readback to detect dropped settings or no-op setters.
  4. **State Restoration**: Saves original initial boolean (`evidence.initial_state.doDayLightCycle`) and restores it in `finally` block (`evidence.final_restored_state.restored_doDayLightCycle`), supporting both initially-active and initially-frozen test worlds.

## Verified Semantics (Node.js VM & Mock Invariants)
1. **One-Based Display Day**: `world.getDay() === 41` computes `displayDay === 42` via `computeDisplayDay()`.
2. **Natural Dawn Transition**: Time `23999` ticks across boundary `24000` naturally increments day `41 -> 42` in dawn window `[0, 1000)`.
3. **Frozen Daylight Cycle**: `world.gameRules.doDayLightCycle = false` holds absolute time and day completely stationary across ticks.
4. **Administrative Clock Jumps**: Forward (+48000 ticks) and backward (-24000 ticks) jumps record actual clock mutations; NEVER labeled as sleep.
5. **State Restoration**: Original `absoluteTime` and `doDayLightCycle` restored in `finally` block on test world.
6. **Fail-Closed Guarantees**: Missing APIs, invalid/negative/NaN return values, or broken gamerules fail closed (`passed: false`).

## Client-Sleep Qualification Boundary & Disclosures
- **Sleep Status**: `CLIENT_REQUIRED`. Native 25% multiplayer sleep rule requires connected player client(s); headless BDS cannot simulate player bed sleep.
- **No Feature Certification**: Clock semantics verified on VM mocks; native BDS execution pending Codex coordinator run on marked disposable world.
- **Deduplication Invariant**: Daily wealth announcement scheduler must use high-water mark deduplication to prevent forward jump flood and backward jump replay.

## Test Execution Summary
- `worker_check.py smoke`: PASS (node v20.20.2, ts 5.9.3, esbuild 0.25.12).
- `worker_check.py sdk-protection-inspect`: PASS (verified `doDayLightCycle: boolean;` at line 14603).
- `worker_check.py qualification-js`: PASS (108/108 tests pass, including 12 probe suite tests).
