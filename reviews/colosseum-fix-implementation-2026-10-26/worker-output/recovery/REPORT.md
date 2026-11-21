# Combat Recovery Transport Store — Worker D Hardening & Implementation Report

**Worker ID:** gemini-3 (Worker D)  
**Role:** Code / Transport Implementation & Review Hardening  
**Date:** 2026-10-26  
**Objective:** Non-monetary crash-safe durable recovery transport (`CombatRecoveryStore`) review hardening and safety verification.  
**Completion Marker:** `COMBAT_RECOVERY_HARDENING_COMPLETE`

---

## 1. Executive Summary

Worker D has implemented and hardened the durable non-monetary recovery transport layer for Colosseum combat sessions and wilderness combat-log consequences in:
1. `server-addons/economy/src/runtime/combat_recovery_store.ts`
2. `server-addons/economy/tests/runtime/combat_recovery_store_test.ts`

This transport provides an atomic, crash-safe, dual-slot + root publication protocol for persisting recovery markers across cold server restarts.

> [!IMPORTANT]
> **Resolution Scope & Phase B Wiring Boundary:**  
> `CombatRecoveryStore` provides the durable storage transport primitives and failure-fencing guarantees required to address defect **F3** (recovery state lost across processes due to volatile module globals, and pending evidence discarded without durable acknowledgment).  
> However, **defect F3 is NOT resolved by this transport in isolation before Worker B wiring**. Durable recovery only takes effect when Worker B (`combat_integration.ts`) wires this transport into the live event lifecycle, recovers pending markers on startup prior to event subscriptions, and synchronously persists state before acknowledging external payouts or grave restorations.

---

## 2. Architectural Guarantees & Hardened Safety Invariants

### 2.1 Bounded Non-Monetary Storage & Domain Codec Responsibility
- **Zero Currency / Financial Claims:** The store strictly prohibits any coin balances, account mutations, diamond claims, or financial key names.
- **Disallowed Financial Keywords:** Any namespace or storage key configuration containing financial terms (`bank`, `treasury`, `balance`, `ledger`, `coins`, `money`, `currency`, `escrow`, `payout`, `wallet`, `account`, `deposit`, `withdraw`, `transfer`, `financial`, `monetary`, `stake`, `fee`) is rejected fail-closed with `CombatRecoveryStoreError('FINANCIAL_KEY_DISALLOWED')`.
- **Payload Non-Monetary Boundary:** *The namespace keyword blacklist is a structural safeguard for storage key paths only; it cannot inspect or guarantee the non-monetary nature of arbitrary domain payload bytes.* The consumer's strict `RecoveryDomainCodec<T>` is authoritatively responsible for enforcing domain field boundaries and ensuring that no currency, financial claims, or monetary balances exist within domain payloads.
- **Bounded Envelope & Shard Sizes:** Enforces a strict byte limit on serialized envelopes (`DEFAULT_MAX_ENVELOPE_BYTES = 28000`, well within Bedrock's 30,000-byte dynamic property limit) and a dedicated root limit (`MAX_ROOT_BYTES = 2048`). Oversized payloads fail closed with `OVERSIZE_ENVELOPE` or `CORRUPT_ROOT` on both save and load.

### 2.2 Two-Slot + Root Publication & Readback Protocol
- **Alternating Slots:** Storage utilizes two payload slots (`${namespace}:slot_0` and `${namespace}:slot_1`) coordinated by an authoritative root manifest (`${namespace}:root`).
- **Six-Step Verification:**
  1. **Pre-Write Roundtrip Decode & Validation:** Before touching storage, domain data is validated, encoded, decoded, re-validated, checked for deep equality against input, and verified for canonical re-encoding.
  2. **Slot Write:** Serialize immutable envelope and write to the inactive slot.
  3. **Slot Readback:** Read back the written slot and verify exact byte match. If write or readback fails, the root descriptor is untouched.
  4. **Pre-Publication Root Identity Recheck:** Re-verify storage root identity immediately before root write to catch concurrent modifications and prevent overwriting an externally changed active slot.
  5. **Root Write:** Update the root descriptor pointing to the new active slot with SafeInteger sequence number and slot checksum.
  6. **Root Readback:** Read back root descriptor and verify exact checksum match.
- **Unpublished Slot Failure:** If slot write or readback fails, the root continues pointing to the previous slot. The store remains unfenced, and the last known valid snapshot is 100% preserved.

### 2.3 Fencing on Ambiguous Root Publication & Deleted Root Protection
- **Ambiguous Root Fencing:** If root write throws, root readback throws, or root readback mismatches, `CombatRecoveryStore` immediately enters the `FENCED` state. All subsequent `save()` and `load()` operations fail closed (`STORE_FENCED`), strictly preventing rollback to older state that could replay spent acknowledgments or duplicate consequences.
- **Deleted Root Protection:** If the storage root is deleted/missing after a previous validated published state (`hasKnownPublication`), `load()` and `save()` fail closed with `CORRUPT_ROOT` and fence the store. The store strictly refuses to reset `cachedSeq` to 0, preventing erased spent acknowledgments from resurrecting or reseeding.

### 2.4 Corrupt Storage Fails Closed & Root Identity Binding
- **Root Identity & Checksum Binding:** The store binds the exact raw root string and checksum alongside SafeInteger sequence numbers. If the storage root is altered externally—even if the sequence number is identical—`save()` detects the identity mismatch and fails closed with `CONCURRENCY_CONFLICT` before touching unpublished slots.
- **Corrupt Root / Slot:** If the root descriptor is corrupt, has an invalid checksum, or points to a non-existent slot, operations fail closed with `CORRUPT_ROOT` / `CHECKSUM_MISMATCH`. It **never** silently falls back to an older slot.
- If the active slot envelope or payload checksum fails verification, `load()` fails closed with `CHECKSUM_MISMATCH`.

### 2.5 SafeInteger, Finite Field & Option Enforcement
- Sequence numbers, schema versions, timestamps, and payload byte counts are strictly required to be non-negative SafeIntegers.
- `maxEnvelopeBytes` option is strictly validated with `Number.isSafeInteger(maxBytes) && maxBytes > 0 && maxBytes <= 30000`, rejecting `NaN`, `Infinity`, fractions, and non-numbers.
- Codec schema version is strictly checked for safe positive integer.

### 2.6 Domain Codec Decoupling & Fatal Probes
- `CombatRecoveryStore<T>` is generic over domain type `T` and requires an explicit `RecoveryDomainCodec<T>`.
- Permissive identity dummy codecs (`encode === decode` or `validate(null) === true`) are strictly rejected with `INVALID_CONFIG`.
- Constructor probes `codec.validate(null)` and `codec.validate(undefined)`. Any errors thrown during probing are treated as fatal configuration errors (no silent catches).
- Returned snapshots and metadata objects are deeply frozen (`deepFreeze`) to prevent external callers from mutating stored recovery structures.

---

## 3. Exact Export API for Worker B (`combat_integration.ts`)

Worker B consumes `CombatRecoveryStore` to persist `CombatRuntime` recovery state without importing `@minecraft/server` in the store itself.

### 3.1 Exported Types & Interfaces

```typescript
import {
  CombatRecoveryStore,
  CombatRecoveryStoreError,
  CombatRecoveryStoreErrorCode,
  RecoveryDomainCodec,
  createStrictDomainCodec,
  computeRecoveryChecksum,
  utf8ByteLength,
  deepFreeze,
  deepEqual,
  validateRecoveryNamespace,
  CURRENT_ENVELOPE_VERSION,
  CURRENT_ROOT_VERSION,
  DEFAULT_RECOVERY_NAMESPACE,
  DEFAULT_MAX_ENVELOPE_BYTES,
  MAX_ROOT_BYTES,
  RecoverySlotId,
  RecoveryEnvelope,
  RootRecord,
  StoreMetadata,
  RecoveryReadResult,
  CombatRecoveryStoreOptions,
} from '../runtime/combat_recovery_store.js';
```

### 3.2 Method Signatures

```typescript
export class CombatRecoveryStore<T> {
  public readonly namespace: string;
  public readonly maxEnvelopeBytes: number;

  constructor(
    storage: StoragePort,
    codec: RecoveryDomainCodec<T>,
    options?: CombatRecoveryStoreOptions
  );

  public isFenced(): boolean;
  public getFenceReason(): string | undefined;
  public getSequenceNumber(): number;
  public getActiveSlot(): RecoverySlotId | null;
  public getMetadata(): StoreMetadata;

  /**
   * Loads and validates the current authoritative recovery state.
   * Returns state: null if no recovery data has been published yet.
   * Fails closed if store is fenced or root/slot data is corrupt.
   * Fails closed and fences store if root was deleted after previous publication.
   */
  public load(): RecoveryReadResult<T>;

  /**
   * Saves a new recovery snapshot using the 2-slot + root protocol.
   * Validates, encodes, decodes, and canonical-checks domain data before touching storage.
   * Optional expectedSequence provides optimistic concurrency control.
   * Rechecks root identity before publication to avoid overwriting external changes.
   * Fails closed and fences store if root publication is ambiguous.
   */
  public save(domainData: T, expectedSequence?: number): StoreMetadata;
}
```

### 3.3 Illustrative Consumer Example for Worker B

> [!CAUTION]
> **Illustrative Example Only — NOT Production Qualification:**  
> The snippet below illustrates how Worker B can structure a strongly-typed, deeply-validated domain codec. Production integration in Phase B requires complete qualification against the authoritative runtime model and must ensure that no monetary claims or balances are represented.

```typescript
import { CombatRecoveryStore, createStrictDomainCodec } from '../runtime/combat_recovery_store.js';
import type { StoragePort } from '../core/ports.js';
import type { CombatLoggingKillEvidence } from './combat_runtime.js';

// 1. Define non-monetary recovery snapshot shape
export interface CombatRecoverySnapshot {
  readonly plazaRestorations: readonly string[];
  readonly combatLogEvidences: readonly CombatLoggingKillEvidence[];
}

// 2. Define strict domain codec with comprehensive field-by-field validation
export const combatRecoveryCodec = createStrictDomainCodec<CombatRecoverySnapshot>({
  schemaVersion: 1,
  encode: (snapshot) => JSON.stringify(snapshot),
  decode: (raw, _version) => JSON.parse(raw) as CombatRecoverySnapshot,
  validate: (data: unknown): data is CombatRecoverySnapshot => {
    if (!data || typeof data !== 'object') return false;
    const s = data as Record<string, unknown>;
    
    // Validate plaza restorations
    if (!Array.isArray(s.plazaRestorations)) return false;
    if (!s.plazaRestorations.every((id) => typeof id === 'string' && id.length > 0)) return false;
    
    // Validate pending combat-log consequence evidences
    if (!Array.isArray(s.combatLogEvidences)) return false;
    for (const item of s.combatLogEvidences) {
      if (!item || typeof item !== 'object') return false;
      const e = item as Record<string, unknown>;
      if (typeof e.victimId !== 'string' || e.victimId.length === 0) return false;
      if (typeof e.settlementId !== 'string' || e.settlementId.length === 0) return false;
      if (typeof e.pendingGrave !== 'boolean' || typeof e.pendingSettlement !== 'boolean') return false;
      if (typeof e.recordedAt !== 'number' || !Number.isSafeInteger(e.recordedAt) || e.recordedAt <= 0) return false;
      // Strictly verify absence of financial fields in domain payload
      if ('balance' in e || 'coins' in e || 'currency' in e || 'payout' in e) return false;
    }
    return true;
  },
});

// 3. Instantiate store with storage port (e.g. WorldStoragePort)
export function createCombatRecoveryStore(storage: StoragePort): CombatRecoveryStore<CombatRecoverySnapshot> {
  return new CombatRecoveryStore(storage, combatRecoveryCodec, {
    namespace: 'colosseum_recovery',
  });
}
```

---

## 4. Verification & Test Execution

### 4.1 Test Suites in `tests/runtime/combat_recovery_store_test.ts`

The test suite covers **44 comprehensive test cases across 21 suites**:
1. **Suite 1: Fresh Process Cold-Start Recovery**
   - Verified that `Process A` (writes initial state to disk via `FileBackedWorldStoragePort`) -> `Process B` (fresh process, loads and verifies state from disk) -> `Process C` (fresh process, appends consequence to alternating slot) operates with 100% fidelity without shared globals.
2. **Suite 2: Two-Slot Publication & Monotonic Sequencing**
   - Verified clean initial state, slot alternation (`0` -> `1` -> `0`), and monotonic sequence numbers (`1`, `2`, `3`).
3. **Suite 3: Unpublished Slot Failure**
   - Verified that simulated disk errors or readback mismatches on slot `1` leave root pointing to slot `0`, leaving store unfenced and preserving the last known valid state.
4. **Suite 4: Ambiguous Root Publication & Readback Fencing**
   - Verified that root write errors or root readback mismatches immediately fence the store.
   - Verified that subsequent `save()` and `load()` calls fail closed (`STORE_FENCED`), preventing rollback to spent acks.
5. **Suite 5: Corrupt Root Fails Closed**
   - Verified that non-JSON roots, tampered root checksums, and roots pointing to missing slots fail closed without rollback.
6. **Suite 6: Corrupt Slot Envelope & Integrity Verification**
   - Verified that slot checksum mismatch and inner envelope payload checksum mismatch fail closed.
7. **Suite 7: Version Enforcement**
   - Verified that unsupported `rootVersion` (999) and schema version mismatches fail closed with `UNSUPPORTED_VERSION`.
8. **Suite 8: Bounded Size & Oversize Enforcement**
   - Verified that payloads exceeding `maxEnvelopeBytes` throw `OVERSIZE_ENVELOPE` and preserve prior storage state.
9. **Suite 9: Domain Codec Validation**
   - Verified rejection of identity dummy codecs, rejection of permissive null-accepting codecs, and fatal handling of unknown validation errors.
10. **Suite 10: Stale Concurrency & Optimistic Concurrency Conflicts**
    - Verified that mismatched `expectedSequence` and concurrent external root modifications fail closed with `CONCURRENCY_CONFLICT`.
11. **Suite 11: Strictly Non-Monetary Storage Boundary**
    - Verified that all 18 disallowed financial terms (`bank`, `treasury`, `coins`, `money`, etc.) are rejected at configuration time.
12. **Suite 12: Pure Helpers Unit Tests**
    - Verified deterministic 16-character hex checksum computation and multi-byte UTF-8 length measurement.
13. **Suite 13: Tampered Root with Same Sequence Number Fails Closed Before Writes**
    - Verified that tampering root descriptor while retaining identical sequence number fails closed with `CONCURRENCY_CONFLICT` before any slot writes.
14. **Suite 14: Deleted Root Fails Closed and Fences After Known Publication**
    - Verified that deleting root after publication causes `load()` and `save()` to fail closed with `CORRUPT_ROOT` and fence the store, preventing reset to sequence 0.
15. **Suite 15: Codec Decode Failure & Roundtrip Verification Rejects Before Any Writes**
    - Verified that throwing decodes, invalid decodes, unequal states, and non-canonical re-encodings fail closed with `VALIDATION_FAILED` before any writes.
16. **Suite 16: SafeInteger and NaN / Finite Field Enforcement**
    - Verified rejection of `NaN`, `Infinity`, non-integers, and out-of-range values in `maxEnvelopeBytes`, `expectedSequence`, and root records.
17. **Suite 17: Load Limits & Oversize Shard Enforcement (Root & Slot)**
    - Verified that raw roots exceeding `MAX_ROOT_BYTES` and slots exceeding `maxEnvelopeBytes` fail closed on load.
18. **Suite 18: Immutability of Returned Snapshots and Metadata (Deep Freeze)**
    - Verified that loaded snapshots are deeply frozen and cannot be mutated by callers.
19. **Suite 19: Fatal Codec Validation Probe in Constructor (No Silent Catch)**
    - Verified that throwing validation probes on `null` or `undefined` throw `INVALID_CONFIG` with cause without swallowing.
20. **Suite 20: Pre-Publication Root Identity Recheck Prevents Overwriting External Change**
    - Verified that concurrent root changes during slot write trigger pre-publication abort without overwriting active root or fencing.

### 4.2 Test Execution Results

- **TypeScript Strict Compilation:** PASS (0 errors)
  ```sh
  [check] Dispatching mode: typecheck
  [typecheck] PASS: TypeScript strict compilation succeeded with 0 errors.
  ```
- **Runtime Test Suite Execution:** PASS (149 tests across 4 suites)
  ```sh
  [runtime_check] Discovered 4 runtime test suites:
    - tests/runtime/runtime.test.mjs (16 tests pass)
    - tests/runtime/.generated/tests/combat_recovery_store_test.mjs (44 tests pass)
    - tests/runtime/.generated/tests/combat_runtime_test.mjs (43 tests pass)
    - tests/runtime/.generated/tests/tracker_compass_test.mjs (46 tests pass)
  [runtime_check] All 4 runtime test suites completed successfully.
  ```

---

## 5. Scope Boundaries & Remaining Phase B Integration Gates

- **Non-Monetary Scope:** `CombatRecoveryStore` stores recovery markers only. It does not perform money transfers, diamond deductions, or Treasury settlement.
- **Production Financial Qualification Gate:** Real money settlement depends on the separately existing production financial root and remains gated as recorded in `PLAN.md`.
- **Remaining Phase B Integration Boundaries:**
  1. **Worker B Integration Wiring:** Worker B (`combat_integration.ts`) must instantiate `CombatRecoveryStore` with an authoritative storage port and wire it into the Bedrock lifecycle (`entityHurt`, `playerLeave`, `playerSpawn`).
  2. **Startup Reconnect Restoration:** Worker B must execute `load()` prior to registering event subscriptions, ensuring any pending plaza restorations or unacknowledged combat-log consequences are imported into `CombatRuntime`.
  3. **Consequence Persistence Before Acknowledgment:** When handling combat-log consequences or payouts, Worker B must persist the updated snapshot via `save()` *before* acknowledging external consequence execution, ensuring evidence is never lost across crashes.
  4. **F3 Defect Resolution Gate:** As noted in Section 1, defect F3 is only resolved when Worker B's integration wiring and end-to-end integration tests are verified.

---

COMBAT_RECOVERY_HARDENING_COMPLETE
