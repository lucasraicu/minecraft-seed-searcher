# Worker A: Runtime Engine Implementation Report

## Summary

Worker A has resolved findings **F2**, **F4**, **F5**, and **F3** in the runtime engine according to the shared contracts defined in `PLAN.md` and the independent critique resolution. All changes are strictly bounded within Worker A's owned paths:
- `server-addons/economy/src/runtime/combat_runtime.ts`
- `server-addons/economy/tests/runtime/combat_runtime_test.ts`
- `reviews/colosseum-fix-implementation-2026-10-26/worker-output/runtime/REPORT.md`

All unit test suites (`runtime.test.mjs`, `combat_runtime_test.mjs`, `tracker_compass_test.mjs`) pass cleanly (118 tests total, 56 combat runtime tests, 0 failures), and TypeScript strict typechecking completes with 0 errors.

---

## Detailed Corrections

### 1. F2 Correction: Elimination of Synchronous Native Health Writes from Pre-Hurt Callbacks
- **Root Cause in Baseline**: `setPlayerHealth(playerId, hp)` synchronously invoked `this.env.setPlayerHealth` or directly mutated live health inside `handleEntityHurtBefore`. In Bedrock's restricted `BeforeEvent` execution context, this triggered prohibited world mutation errors. Furthermore, for non-lethal hits, pre-subtracting health while leaving `event.cancel = false` caused double-damage degradation.
- **Resolution**:
  - `setPlayerHealth(playerId, hp)` is now **internal simulation/cache tracking only** (`this.playerHealthMap.set(playerId, clamped)`). It never invokes `this.env.setPlayerHealth`.
  - A separated `setNativePlayerHealth(playerId, hp)` method is provided for external non-restricted contexts and test setup.
  - Zero synchronous native health calls occur during `handleEntityHurtBefore`. All restorations (`RESTORE_HEALTH_SATURATION`) are enqueued into `deferredMutations` and flushed exclusively during `processDeferredMutations()` in the writable server tick phase.
  - For non-lethal hits, health is tracked internally while native Bedrock applies the uncancelled event damage without pre-hurt double subtraction.

### 2. F4 Correction: Bounded Tick-Bound Match Outcome Resolution & GG Phase Hardening
- **Root Cause in Baseline**: A 50ms wall-clock window was used to override match outcomes to `DRAW` if *any* opposing participant had been knocked out recently. In 2v2 scenarios, this converted valid 2v2 survivor wins (e.g. B2 surviving after A1, A2, B1 eliminated) into an improper `DRAW`. Additionally, the 50ms window permitted non-lethal hits from eliminated fighters during the protected GG celebration phase (`cancelled: false`), and `recentKnockouts` was never pruned.
- **Resolution**:
  - Extended `CombatPreHurtEvent` with optional `resolutionTick?: number`. When provided (e.g., from Bedrock `system.currentTick`), resolution operates strictly on discrete tick boundaries without 50ms wall-clock jitter.
  - Pruned `recentKnockouts` to only retain records for the current match and current tick, bounded to a maximum buffer of 32 items and cleared upon match settlement/cancellation.
  - **Preserved 2v2 Survivor Wins**: When a knockout occurs, the runtime evaluates active survivors on both teams (`teamASurvivors` and `teamBSurvivors`). A match resolves to `DRAW` **only if both teams have zero eligible survivors**. If one team retains surviving fighters (e.g. B2), that team is declared the decisive winner.
  - **Protected GG Celebration Phase**: All non-lethal damage during GG is strictly cancelled (`event.cancel = true`, `action: 'ARENA_GG_PHASE_CANCELLED'`). An eligible simultaneous lethal blow during GG can only trigger `DRAW` if both teams have zero surviving fighters.

### 3. F5 Correction: Mandatory Qualified Read+Write Custody Admission Gate
- **Root Cause in Baseline**: `startStagingMatch` and `startCombatMatch` ignored snapshot return values and never enforced `validateArenaEquipment`. Matches entered `ACTIVE` even when the environment port was absent or incapable of armor restoration.
- **Resolution**:
  - Extended `CombatEnvironmentPort` with optional `isArenaCustodyQualified?(playerId: string): boolean`.
  - `validateArenaEquipment(playerId)` requires:
    1. Environment port must be present (`ENVIRONMENT_PORT_UNAVAILABLE`).
    2. Both `getArmorDurability` and `setArmorDurability` must be implemented (`ARMOR_CUSTODY_PORT_UNAVAILABLE`).
    3. `isArenaCustodyQualified` must be a function returning `true` (`ARENA_CUSTODY_NOT_QUALIFIED`).
    4. An initial durability snapshot must be successfully captured (`ARMOR_SNAPSHOT_FAILED`).
  - Both `startStagingMatch` and `startCombatMatch` fail closed: if any participant fails custody validation, they throw `CombatRuntimeError('CUSTODY_ADMISSION_FAILED', ...)` and the match remains `QUEUED`.
  - Tests use an explicit qualified mock fixture (`MockCombatEnvironment` with `arenaCustodyQualified = true`), while negative tests verify strict rejection for unqualified ports.

### 4. F3 Correction: Durable Session Recovery & Consequence Acknowledgment Contract
- **Root Cause in Baseline**: Reconnect and combat-log evidence relied on module globals (`globalPlazaRestorations`, `globalCombatLoggingKillEvidence`), which were lost on process restarts. Reconnecting players had pending combat-log evidence deleted immediately upon lookup and reported `combatLogExecuted: true` before grave generation or financial payout occurred.
- **Resolution**:
  - Removed all module globals from `CombatRuntime`. Fresh instances have zero recovery state unless explicitly loaded, ensuring complete process isolation.
  - Added typed, versioned snapshot export/import:
    - `exportRecoveryState(): CombatRecoveryStateSnapshot`
    - `importRecoveryState(state: unknown): void`
    - Strict validation fails closed with `CombatRuntimeError('MALFORMED_RECOVERY_STATE', ...)` on corrupted or unsupported state.
  - Tagged wilderness disconnects generate evidence with a stable, unique identifier: `settlementId: clog_${playerId}_${timestamp}`.
  - `handlePlayerReconnect(playerId)` **does not delete evidence on lookup**; `combatLogExecuted` is `false` as long as `pendingGrave` or `pendingSettlement` remain true.
  - Added explicit typed acknowledgment:
    `acknowledgeCombatLogConsequence(victimId: string, settlementId: string, completed: { grave?: boolean; settlement?: boolean })`
    - Supports partial acknowledgment (e.g. grave created, but financial settlement pending) and retains the record.
    - Rejects mismatched `settlementId` calls.
    - Only removes the evidence record once both `pendingGrave` and `pendingSettlement` are verified complete.

---

## Final Interface & Shape (for Worker B / Integration Consumer)

Worker B (`combat_integration.ts`) and recovery store implementations must consume the following exact interfaces:

```typescript
export interface CombatPreHurtEvent {
  readonly hurtEntityId: string;
  readonly damage: number;
  readonly damageSource: CombatDamageSource;
  readonly hurtLocation: Coordinate3D;
  readonly hurtDimension: string;
  readonly resolutionTick?: number; // Pass system.currentTick from Bedrock BeforeEvent
  cancel: boolean;
}

export interface CombatEnvironmentPort {
  teleportPlayer(playerId: string, location: Coordinate3D, dimension?: string): void;
  restoreHealthAndSaturation(playerId: string, health?: number, saturation?: number): void;
  applyEffect(playerId: string, effect: string, durationTicks: number, amplifier: number): void;
  removeEffect(playerId: string, effect: string): void;
  setOnFire(playerId: string, durationSeconds: number): void;
  applyKnockback(targetId: string, sourceLocation: Coordinate3D, blocks: number): void;
  broadcastMessage(message: string): void;
  sendMessage(playerId: string, message: string): void;
  playSound(playerId: string, sound: string): void;
  getPlayerHealth(playerId: string): { currentValue: number; effectiveMax: number } | undefined;
  setPlayerHealth?(playerId: string, hp: number): void;
  getArmorDurability?(playerId: string): ArmorDurabilitySnapshot | undefined;
  setArmorDurability?(playerId: string, snapshot: ArmorDurabilitySnapshot): void;
  isArenaCustodyQualified?(playerId: string): boolean; // Required true for arena staging
}

export interface CombatLoggingKillEvidence {
  readonly settlementId: string; // Stable settlement identifier (clog_<victimId>_<timestamp>)
  readonly victimAccountId: string;
  readonly victimDisplayName?: string;
  readonly attackerAccountId?: string;
  readonly attackerDisplayName?: string;
  readonly timestamp: number;
  readonly streakReset: StreakResetResult;
  readonly pendingGrave: boolean;
  readonly pendingSettlement: boolean;
  readonly bountyAwarded?: number;
  readonly sessionIdentity?: string;
}

export interface CombatRecoveryStateSnapshot {
  readonly version: number;
  readonly plazaRestorations: readonly string[];
  readonly combatLogEvidences: readonly CombatLoggingKillEvidence[];
}

// Key CombatRuntime Methods:
class CombatRuntime {
  public setPlayerHealth(playerId: string, hp: number): void; // Internal cache tracking
  public setNativePlayerHealth(playerId: string, hp: number): void; // Direct native setter
  public getPlayerHealth(playerId: string): { currentValue: number; effectiveMax: number };
  public validateArenaEquipment(playerId: string): { qualified: boolean; reason?: string };
  public exportRecoveryState(): CombatRecoveryStateSnapshot;
  public importRecoveryState(state: unknown): void;
  public acknowledgeCombatLogConsequence(
    victimId: string,
    settlementId: string,
    completed: { grave?: boolean; settlement?: boolean }
  ): { acknowledged: boolean; remainingPendingGrave: boolean; remainingPendingSettlement: boolean };
}
```

---

## Verification Evidence

1. **Strict Typecheck**: Command 5 (`typecheck`) passed with 0 compilation errors across `server-addons/economy`.
2. **Runtime Test Suite**: Command 4 (`runtime`) passed all 3 suites:
   - `tests/runtime/runtime.test.mjs`: 16/16 pass
   - `tests/runtime/.generated/tests/combat_runtime_test.mjs`: 56/56 pass
   - `tests/runtime/.generated/tests/tracker_compass_test.mjs`: 46/46 pass
   - Total: 118 tests passed, 0 failures.
3. **Specific Suites Verified**:
   - `Restricted Port Setter & No Synchronous Native Health Writes (F2)`: verifies zero synchronous writes during lethal and non-lethal pre-hurt events.
   - `Arena Equipment Custody Gate & Admission Failures (F5)`: verifies failure closed on missing env, missing qualification boolean, missing writeback setter, and failing snapshots.
   - `Tick-Bound Resolution, 2v2 Trade Wins & Protected GG Phase (F4)`: verifies 2v2 survivor win, GG non-lethal hit cancellation, true DRAW only on mutual elimination, and tick isolation.
   - `Durable Recovery & Partial Consequence Acknowledgment (F3)`: verifies no deletion on lookup, partial acknowledgment retention, stable settlementId binding, versioned validation, and process isolation.
