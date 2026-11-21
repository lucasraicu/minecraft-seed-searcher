I'm partway through reading the combined plan (about line 520 of 600), and next I'll check its claims against the actual economy and landclaim source.

I'm reading the economy engine source (commit path, audit pruning, withdraw/buy flows) to test the plan's persistence and custody claims, then ledger, inventory, and landclaim.

Still reviewing: I've covered the plan, storage, engine, and ledger, and next I'm checking registered storage, layout/config geometry, and the landclaim bank-bridge claims.

Still working: I've verified the geometry claims and the storage/engine/protection code; now I'm checking the inventory adapter and the chat/command layer, then I'll write up the findings.

I'm nearly done investigating: one last look at how stock fingerprints are computed, then I'll write up the findings.

# Review of COMBINED_IMPLEMENTATION_PLAN.md (commit 1e317c7)

**Verdict: not ready for implementation approval.** Three P1 blockers need plan changes first (B1–B3 below). The plan contradicts none of the eight confirmed choices, and all eight are preserved. The product direction is sound. The problems are in custody evidence, the ownership map, and the persistence cost model.

I could not run any code. The archive has no `node_modules` and there is no BDS here, so there was no typecheck, no tests and no SDK-declaration check. Everything below comes from reading source, parsing the structure files read-only, and running `tools/survey_bank_storage.py`, which prints to stdout and writes nothing.

## Blockers (P1)

**B1. Job and delivery reconciliation has no mechanism and no owner.**
- **Plan:** §3 "Native effects and recovery", §4.4 and §4.5 promise that evidence-backed reconciliation can finish a proven delivery, prove no effect and restore OPEN, or hold for review.
- **Source:**
  - `engine.ts:273-305` (`reconcileFencedOperation`) only flips an op to COMMITTED or FAILED. `ADMIN_RECOVERY.md` ("Investigation tools") says neither action "calculates a refund or moves items".
  - `engine.ts:221-243` turns every PENDING op into QUARANTINED at startup and fences `affectedAccounts`.
  - `ledger.ts:152-168` keeps only 100 resolved ops (`types.ts:28`).
  - `admin_recovery_tools.ts` and `blocked_recovery_review.ts` are in no wave's owned paths.
- **Failure:** The server crashes after DELIVERY_INTENT is committed. Poster and fulfiller are fenced. The operator's only tools are DISMISS (op FAILED) and RESOLVE (op COMMITTED). Neither touches the job, so it stays DELIVERY_INTENT and FUNDED. Cancel and expiry act only on OPEN, so J is stuck. The plan §4.4 step 2 also puts slot evidence in `econ_op`, where it becomes prunable once resolved.
- **Fix:**
  - Keep custody evidence on the job record, not in op `details`.
  - Add a job-reconcile gateway with three outcomes: proven-delivered, proven-none, hold.
  - Make DISMISS/RESOLVE refuse ops that reference jobs.
  - Add the two recovery files and `engine.ts` to an owning wave.
  - The admin-recovery precondition "all 60 loaded units" must include the job chests.

**B2. "Ordinary item" matching cannot be implemented as written.**
- **Plan:** §4.3.1, §5.2 and §3 "validated canonical matching template".
- **Source:**
  - `ItemStack.isStackableWith` needs a live ItemStack, and the core persists only `ItemPreview` or a fingerprint.
  - `itemFingerprint` (`bank_storage.ts:161-168`) includes `amount`. It omits opaque NBT such as potion effect, firework and banner patterns.
  - `isSupportedItem` (`inventory.ts`) rejects shulkers and bundles for listings, but the plan never extends that to jobs.
- **Failure:** A job for `minecraft:potion` has no template after a restart. The engine either rejects everything or accepts by typeId. The fingerprint cannot detect a swapped potion in a buffer slot.
- **Fix:** Define the ordinary class as stacks where `isStackableWith(new ItemStack(typeId, 1))` is true, and persist only `typeId`. Everything else is special, meaning explicit criteria or individual approval, or it is rejected with `UNSUPPORTED_ITEM_CRITERIA`. State that nested containers are excluded for jobs and restock, as they are for listings.

**B3. The wave ownership map cannot be dispatched.**
- **Plan:** §11 versus the wave lists.
- **Evidence:**
  - Stage 0 says the core owner takes `engine.ts` and `core/index.ts` early. The wave lists give `engine.ts` only to Wave 5 and never mention `core/index.ts`.
  - Wave 1's scope (tax, fees, caps) lives in `engine.ts`: `deposit` 602, `withdraw` 686, `buyLot` 1515, `adminGive` 1999.
  - Fifteen existing source files are in no wave: `core/index.ts`, `core/locks.ts`, `gameplay/{admin_recovery_tools, blocked_recovery_review, leaderboard_ui, wealth_hud, types, validation, portable_items, advancements, vendor_milestone_bridges}.ts`, `runtime/{escrow, storage, bank_protection_bridge}.ts`, `bedrock_globals.d.ts`.
  - `leaderboard_ui.ts` and `wealth_hud.ts` must change for the held-reward wealth formula.
  - `tools/*.mjs` is unowned. `check.mjs test` runs a fixed runner list, `tsconfig.core.json` includes only `tests/core/**`, and `core_check.mjs` discovers `_test.js` only under `tests/core`. The proposed `tests/storage/` would never run.
  - Wave 1 (`ledger.ts`) needs the v3 `LoadedLedgerData` and validators from Wave 2 (`storage.ts`).
- **Failure:** A Wave 1 worker cannot meet its acceptance command within its owned paths.
- **Fix:** Assign `engine.ts`, `core/index.ts` and the types and validators to one core owner in Wave 1. Move `storage.ts` v3 validators into Wave 1 or merge Waves 1 and 2. Own `tools/check.mjs` and `tsconfig.core.json` explicitly. List the 15 files with an owner each.

## P2

**S1. Withdrawal fee on partial or ambiguous delivery is undefined (§3.1, §2.2 table).**
- **Source:** In `engine.ts:739-780` an ambiguous dispense creates a BLOCKED recovery with `escrowSlotKey ''`. `reviewRecoveryIncident` (≈1945) refuses APPROVE without an escrow item, so the only exit is write-off.
- **Failure:** A 64-diamond withdrawal delivers 40. The player has paid 704 coins, B_w is +64 and R is −64, with no way to make the player whole. The plan's conservation row assumes full delivery.
- **Fix:** Define whether B_w and R move only for proven-delivered diamonds, or state explicitly that the existing write-off semantics apply. That is a product question (see below).

**S2. Commit write amplification is unmeasured.**
- **Source:** Every `commit()` (`engine.ts:314-347`) rewrites all shards of all categories. Each mutation commits twice (`createAndPersistIntent` at 405, then the final commit). `storage.ts:393` re-stringifies the growing chunk per item.
- **Plan:** It adds four categories, up to 20 receipts of ≤1,024 bytes embedded per account (about 21 KB, roughly one account per shard), and slot journals in ops. The 10,000-sale test (§10.2.1) uses a mock port.
- **Failure:** Each sale writes hundreds of KB twice on BDS. Tick and watchdog impact is unknown.
- **Fix:** Add a BDS commit-latency gate at worst-case state before the Wave 2 freeze, and keep op `details` small. Resolutions §5 rejects separate receipt shards for overflow reasons, and that is right. My concern is write cost, not overflow.

**S3. The migration "preimage" does not exist (§3 Versioning).**
- **Source:** `storage.ts:311` prunes generations ≤ G−2, so the v2 generation is gone after the first mutation (two commits). `engine.ts:211` publishes a migration commit only for schema 1, not for 2.
- **Failure:** A v3 bug found after the first sale leaves only a world backup to roll back to.
- **Fix:** Make a stopped-server paired backup with recorded hashes a hard precondition of first v3 boot, and stop describing N−1 retention as a preimage.

**S4. The 80-pair fit is not demonstrated, and 60/20 are hard-coded.**
- **Evidence:** The repo's own survey returns 77 pairs (heuristic lower bound, not an upper bound).
  - `registered_storage.ts:18` and `bank_storage.ts` `validateUnits` hard-code 60 units across 20 stalls.
  - The plan hard-codes "80" and a "20-owner cap" in §3, §7.2 and §10.1.
- **Failure:** If the fit proves 17, the 18th player never gets a chest.
- **Fix:** Derive the owner-chest count N from Stage 0, and word "any player may post" as bounded by N.

**S5. Protection claims in §7.1 overstate the code.**
- **Evidence:**
  - "Hopper/piston/rail extraction completely blocked within 12 blocks": `bank.ts:602-610` is a commissioning preflight, and ~976 and 1009 cancel player placement. Nothing intercepts extraction, and `COMPATIBILITY.md` says the Script API cannot.
  - "Explosions unconditionally neutralized": `bank.ts:~988-994` cancels only when an impacted block lies inside the bounds.
  - "All other interactions cancelled": the current handler cancels stall, terminal and inventory blocks plus the y-level zones. A blanket rule could break the entrance doors.
- **Fix:** Reword to what is implemented plus what is qualified. Name the entrance mechanism and test it.

**S6. Board assets are scheduled after their consumers.**
- **Evidence:** Waves 3 and 4 need a board block or entity for the whitelist and click routing, but `economy_bp/` and `economy_rp/` are Wave 5. Only `market_stall`, `display` and `teller` exist today.
- **Fix:** Move the asset definitions earlier, or reuse the `economy:display` lineage for boards.

**S7. Caps can collide.** `createAndPersistIntent` blocks new intents when 1,000 ops are unresolved (`engine.ts:349-405`, `maxTotalRecoveries`). The plan's 1,000 lifecycle cap says it must never block resolution of admitted work. State that these are separate counters, and exempt resolution intents.

## P3

- §2.2 says J includes "HELD quarantine states". §3 says collection-HELD never counts. Say "delivery-HELD only".
- §2.3 says `adminTake` never touches held escrow. In source it draws on available, then pending (`engine.ts` ≈2095), and its wealth check should exclude funded J.
- Tax edge: P=1 with remainder 19 gives tax 1 and net 0. Define the receipt and pending credit for net 0.
- §8.5 and §9.2 say "barrel stalls". The actual block is `economy:market_stall` (`bank.ts:463`), placed by the layout overlay. Clarify what the Stall Linker does against that.
- Wave 3 edits vendored LandClaim, but `compatibility-lock.json` and `build.py` provenance are not in its acceptance. `vendor/landclaim/tests/` is outside the owned paths.
- The Wave 5 acceptance runs `verify:dist` without `package`. I did not read `verifier.mjs`, so check this.
- Wands with `ItemLockMode.inventory` persist after a crash, so add a cleanup scan on join.
- Set a numeric maximum job bundle (stacks ≤ min(54, usable player slots)).

## Verified correct

- **Geometry:** The three extra removals match the structure bytes: dropper (4,2,13), redstone torch (4,1,13), wall sign (9,3,11). Groups 1–3 match exactly: 24 stairs, 16 signs, 10 freestanding blocks, 8 ATM blocks. Customer chairs sit at (11,16), (19,16), (27,16), (15,17), (23,17). Teller spots (x,1,12) are air.
- **Tellers:** The plan's world coordinates equal origin + local.
- **Layout config:** `config/bank-layout.json` lists 1 teller, so the 5-teller layout is genuinely new.
- **Tax carry:** The carry algorithm gives cumulative tax of exactly ⌊G/20⌋.
- **Conservation:** The conservation table is arithmetically correct for the fully delivered cases.
- **Barrel-lock claim:** The suffix check is at `protection-manager.js:207-209`, so `economy:market_stall` is not matched.

## Prior reviews

I agree with the FRESH_PLAN_REVIEW P1 items. I verified `storage.ts:19/239`, the `validateOperationRecord` allowlist at 601, and `inventory.ts` `removeItem` taking a single slot. Resolutions §1 says money "commits atomically in `econ_meta`", which is true only as a generation pointer; native effects stay outside it, as the plan itself states.

## Open question

One product question remains: on a partial or ambiguous withdrawal, is the 1-coin-per-diamond fee refunded for the undelivered diamonds (S1)?

## Not inspected

I did not read AGENTS.md, CODEX_HANDOFF.md, IMPLEMENTATION_PLAN.md, COMBINED_GEMINI_CRITIQUE.json or the two GEOMETRY_REVIEW files. I only grepped REVISED_FEATURE_SPECIFICATION.md, and the plan defers its withdrawal, transfer, directory and announcement contracts to that file, so those are unverified. I read most of the economy `core/` and `runtime/` source plus selected parts of `bank.ts`, `inventory.ts` and the landclaim scripts. I read no UI files and none of `tests/`, `tools/packaging/` or `prepare_bank.py`. I did not check the MANIFEST hashes. SDK behavior for 2.11.0-beta is unchecked.