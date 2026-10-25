# Bank Protection & Gravestone Compatibility Regression Report

## 1. Executive Summary & Test Results

An executable Node VM regression test suite was written to verify vendor JavaScript compatibility between the Bedrock Central Bank redesign, Land Claim (`bank-bridge.js` / `database.js`), and Gravestones (`grave.js`).

### Test Execution Commands & Exit Results

1. **Baseline Suite**:
   ```bash
   python3 run_checks.py --baseline
   ```
   - **Command Exit Code**: `0` (Success)
   - **Pass/Fail Count**: 52 passed, 0 failed (30 test suites across `grave_owner_test.mjs` and `landclaim_storage.test.js`)
   - **Execution Time**: ~247 ms

2. **Acceptance Suite** (including new bank protection regression tests):
   ```bash
   python3 run_checks.py
   ```
   - **Command Exit Code**: `1` (Non-zero exit due to 4 meaningful failing tests enforcing correct production behavior against genuine vendor defects)
   - **Pass/Fail Count**: 70 passed, 4 failed (52 test suites across `bank_protection_test.mjs`, `grave_owner_test.mjs`, and `landclaim_storage.test.js`)
   - **Execution Time**: ~244 ms

All 4 failing tests are intentional regression tests enforcing required protocol specifications and storage safety invariants, as instructed by `TASK.md`. Expectations were not weakened to mask defects.

---

## 2. Demonstrated Production Defects

### Defect 1: Land Claim Positive Acknowledgement on Repeated Heartbeat After Save Failure
- **Source File & Lines**: `server-addons/compatibility/vendor/landclaim/scripts/bank-bridge.js#L14-L18`
- **Severity**: **Critical** (Integrity & Security Bypass)
- **Failing Test**: `bank_protection_test.mjs` -> `"DEMONSTRATED DEFECT: Positive acknowledgement on repeated heartbeat after failed save"`
- **Description**:
  In `bank-bridge.js`:
  ```javascript
  ALL_DATA.claims.push(claim);
  if(!saveAllData())return;
  ```
  When `saveAllData()` fails (e.g. storage write failure, frozen storage, dynamic property quota), `claim` has already been pushed to `ALL_DATA.claims` in memory and is never rolled back. On the subsequent heartbeat (`economy:bank_protection` retry), `overlap.find(...)` at line 10 finds the unsaved claim in memory. Line 11 is skipped, line 17 passes, and line 18 dispatches `economy:bank_protection_ack` with `ready: true`.
  The bank addon is falsely informed that land protection is ready, even though persistent storage has no record of the claim. On server reboot or script restart, the claim vanishes, leaving the bank storage completely unprotected.
- **Minimal Reproduction**:
  1. Trigger claim creation with `createClaim: true`.
  2. Cause `saveAllData()` to return `false` during claim creation.
  3. Send a second heartbeat with identical payload.
  4. Observed: Positive ACK is dispatched despite zero persistence.
- **Recommended Fix**:
  Roll back memory on failure:
  ```javascript
  ALL_DATA.claims.push(claim);
  if(!saveAllData()) {
    ALL_DATA.claims.pop();
    return;
  }
  ```

---

### Defect 2: Grave Retry Placement Fails to Set `block:destructible = 1` State
- **Source File & Lines**: `server-addons/compatibility/vendor/grave/scripts/grave.js#L51`
- **Severity**: **High** (Loot Loss / Protection Failure on Chunk Boundary)
- **Failing Test**: `bank_protection_test.mjs` -> `"DEMONSTRATED DEFECT: Retried grave block fails to set block:destructible permutation state"`
- **Description**:
  In normal grave creation (`grave.js#L307`) and model repair (`grave.js#L162`), gravestone blocks are explicitly set with `["block:destructible"=1]`. This state is critical: `world.beforeEvents.playerBreakBlock` (`grave.js#L114-L116`) checks:
  ```javascript
  protectedGrave = graveInventories(event.block).length > 0 ||
      event.block.permutation.getState("block:destructible") === 1;
  ```
  In delayed retry (`grave.js#L51`):
  ```javascript
  dimension.setBlockType(target, graves[grave.getProperty('grave:model')]);
  grave.setDynamicProperty('bank_placement_pending', undefined);
  ```
  The retry sets block type but fails to set `block:destructible = 1`. If the entity is temporarily unavailable (such as during chunk load/unload or tick boundaries), `protectedGrave` evaluates to `false`. Mining is not cancelled, and `breakGrave` displays `"There are no stored items in this decorative gravestone."`, allowing unauthorized destruction.
- **Minimal Reproduction**:
  1. Have a player die with pending bank placement.
  2. Free up an exterior safe coordinate.
  3. Run the 20-tick retry callback (`system.runInterval`).
  4. Query `block.permutation.getState("block:destructible")`.
  5. Observed: State is `undefined` rather than `1`.
- **Recommended Fix**:
  ```javascript
  const placedBlock = dimension.setBlockType(target, graves[grave.getProperty('grave:model')]);
  placedBlock.setPermutation(placedBlock.permutation.withState("block:destructible", 1));
  ```

---

### Defect 3: Grave Bridge Acknowledges via Command Execution Instead of Native ScriptEvent
- **Source File & Lines**: `server-addons/compatibility/vendor/grave/scripts/grave.js#L37`
- **Severity**: **Medium** (Protocol Interoperability Failure)
- **Failing Test**: `bank_protection_test.mjs` -> `"DEMONSTRATED DEFECT: Grave Bridge uses dimension.runCommand instead of system.sendScriptEvent for ACK"`
- **Description**:
  The economy bridge (`bank_protection_bridge.ts#L10`) subscribes to `system.afterEvents.scriptEventReceive` requiring `event.sourceType === ScriptEventSource.Server`.
  `landclaim/scripts/bank-bridge.js#L18` dispatches using native `system.sendScriptEvent('economy:bank_protection_ack', ...)`.
  However, `grave.js#L37` executes:
  ```javascript
  world.getDimension('minecraft:overworld').runCommand('scriptevent economy:bank_protection_ack '+JSON.stringify({version:1,zoneId:data.zoneId,addon:'grave',ready:true}));
  ```
  In Bedrock Script API and standard VM test environments, dimension command execution is asynchronous and does not reliably route as a direct Server script event without dimension readiness. `system` is already imported in `grave.js`.
- **Minimal Reproduction**:
  1. Subscribe to `system.afterEvents.scriptEventReceive`.
  2. Fire `economy:bank_protection` to `grave.js`.
  3. Observed: `system.sendScriptEvent` is not invoked.
- **Recommended Fix**:
  Replace line 37 with:
  ```javascript
  system.sendScriptEvent('economy:bank_protection_ack', JSON.stringify({version:1, zoneId:data.zoneId, addon:'grave', ready:true}));
  ```

---

### Defect 4: Land Claim Bridge Fails to Validate Request Origin Coordinates
- **Source File & Lines**: `server-addons/compatibility/vendor/landclaim/scripts/bank-bridge.js#L8`
- **Severity**: **Medium** (Protocol Validation Asymmetry)
- **Failing Test**: `bank_protection_test.mjs` -> `"DEMONSTRATED DEFECT: Land Claim Bridge fails to validate origin coordinates"`
- **Description**:
  `economy/bank_protection_bridge.ts#L21` transmits `origin: state.origin`.
  `grave.js#L35` enforces `!data.origin || ![...data.origin.y].every(Number.isSafeInteger)`.
  However, `bank-bridge.js#L8` does not validate `data.origin` or `data.origin.y` at all. Malformed payloads missing origin coordinates are accepted, creating unanchored claims.
- **Minimal Reproduction**:
  1. Transmit `economy:bank_protection` with valid bounds but missing `origin`.
  2. Observed: Land Claim creates a claim and acknowledges instead of rejecting.
- **Recommended Fix**:
  Add `!data.origin || !Number.isSafeInteger(data.origin.y)` validation to line 8.

---

## 3. Verified Passing Behaviors

The remaining 70 tests pass without failures:
1. **Source Forgery & Tamper Resistance**:
   - Both Land Claim and Gravestones reject forged events (`sourceType !== 'Server'`, attached `sourceEntity`, attached `sourceBlock`, or mismatched event IDs).
   - Malformed JSON, future protocol versions (`version !== 1`), non-string `zoneId`, non-overworld dimensions (`minecraft:the_nether`), and wrong bounding box dimensions (`dx !== 36`, `dz !== 40`) are rejected.
2. **Land Claim Invariants**:
   - Server claim is generated only when `createClaim === true` and storage is ready (`isStorageReady() === true`).
   - Adequate preexisting Server claims are reused without generating duplicate claims.
   - Preexisting player claims overlapping the bank boundary are rejected; player claim data, flags, and members remain untouched.
   - Claims with `flags.interact !== true` or `flags.tnt !== false` refuse positive acknowledgement.
3. **Grave Exclusion & Chest Safety**:
   - Persistence failure on `economy:grave_bank_zone` halts acknowledgement and does not enable the guard.
   - Exclusion zone is retained across script/server reload via `readBankZone()`.
   - **Bank Storage Intactness**: When a player dies inside the bank right on top of a native double chest, the chest block (`minecraft:chest`) and all 54 slots of stored item stacks remain 100% intact.
   - **External Relocation**: Player items (inventory + equipment) are moved to exactly one grave entity located outside the bank at a safe location. The grave entity is tagged with `player.id`.
4. **Delayed Placement & Retry**:
   - When exterior terrain is blocked or unloaded, the grave entity is retained with `bank_placement_pending: true`. Chest blocks are not overwritten.
   - Queued `grave:model` and `grave:immovable` repair callbacks refuse execution while pending inside the bank.
   - Interrupted retries (e.g. unloaded chunk during `setBlockType`) safely retain real items in grave inventory and preserve the pending marker.
   - When safe terrain becomes available, `system.runInterval` retries placement outside the bank, clearing the pending flag without duplicating items. Multiple deceased players retry into distinct candidate coordinates without collisions.
5. **Recovery & Key Preservation**:
   - Owners can retrieve relocated graves using reusable locked keys (`effect99:key`).
   - Strangers are denied with `"You are not the owner of this gravestone."`

---

## 4. Mock Limitations & Engine Checks Requiring Real Bedrock/BDS

Passing Node VM tests verify JavaScript contract adherence but cannot replace native BDS engine qualification. The following items require validation on the actual BDS engine:
1. **Joined Native Double Chest Container API**: Verify BDS 1.26.52.3 exposes a single 54-slot container view across both native chest halves when accessed via script.
2. **Chunk Boundary Entity Ticking**: Verify `system.runInterval` properly ticks `entity:grave_inventory` entities across chunk boundaries when the bank chunks are active but external chunks are loading.
3. **Particle and Sound Effects**: Molang variable map rendering and sound events (`random.break`, `block.end_portal.spawn`) require client/server engine verification.
4. **Item Lock & Death Flags**: Verify Bedrock engine natively enforces `ItemLockMode.inventory` and `keepOnDeath` on `effect99:key` upon actual player respawn.

---

## 5. Untested Cases

1. **Extreme Vertical Relocation**: Situations where the ground floor around the entire perimeter of the bank is obstructed beyond `dy = +/-8` (all 20 perimeter check slots obstructed by non-solid/hazard blocks).
2. **Concurrent Server Crash Mid-Tick**: Exact process termination between `entity.teleport` and `dimension.setBlockType` within the same microtask.

