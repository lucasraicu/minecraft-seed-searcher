# Bedrock Dedicated Server Addon System Audit & Remediated Integration Report

## 1. Executive Readiness Verdict
**Verdict: NOT READY FOR PRODUCTION (BLOCKED)**

The audited addon stack and custom economy cannot be deployed to production in their current state. While the candidate Bedrock Dedicated Server (BDS 1.26.52.3) starts cleanly when a minimal two-field dependency retarget is applied to LandClaim, multiple critical functional blockers, security/griefing policy mismatches, financial UI defects, and missing client qualification gates prevent release:
- **P0 Runtime Blocker**: LandClaim 4.0 crashes stock BDS 1.26.52.3 due to unfulfilled Beta API dependencies (`@minecraft/server` 2.10.0-beta / `@minecraft/server-ui` 2.2.0-beta vs BDS-provided 2.11.0-beta / 2.3.0-beta; `C1`).
- **P1 Policy & Integrity Deficiencies**: LandClaim retains fast-travel teleport entrypoints despite server policy (`F1`) and suffers from dimension-blind claim lookups affecting Nether/End (`F2`); Stalkers enables world/door destruction by default, breaching safe-house guarantees (`F3`); Blocked Recovery forces operators to attest to false untouched-stock statements to reject claims (`F4`); Milestone vendor bridges (#2, #4, #6) are unintegrated manual gateways (`F5`); Teller and command handlers display a misleading `0` coins balance on fetch errors (`F6`).
- **P2 UI & Navigation Defects**: Teller UI closes abruptly on back-navigation (`U1`); Leaderboard buttons discard navigation (`U2`); Stall UI discards inputs on validation errors and previews negative balances (`U3`); `!admin` prefix silently drops commands without execution (`U4`).
- **Release & Client Gates**: Resource UI path overlaps across 4 packs (`C2`) and geometry/inventory acceptance gaps (`G1`) remain unvalidated on actual client runtimes.

Implementation is **not authorized** during this audit; all vendor archives remain strictly immutable. Remediation must follow an approved, phased plan.

## 2. Audit Scope & Verification Foundation
- **Audit Scope**: Nine supplied addon archives, custom TypeScript economy, Server Milestones (Signature 7 vs Embedded 8), server setup guide ([SERVER_SETUP_GUIDE.md](../../SERVER_SETUP_GUIDE.md)), and native Bedrock form interfaces.
- **Automated Verification Baseline**: 201 automated unit/integration checks pass. Candidate BDS startup succeeds with candidate digest `72f407fb6e3fa13b52369b43fda82b87d00cb4072c9358c7256e229ef02e7ad0` only under an authorized disposable two-dependency retarget. A prior 80.62s idle observation verified basic process stability, not client or load fitness.
- **Defect Reproductions**: 4 out of 4 targeted audit probes successfully reproduced defects in actual application modules using mocked Minecraft APIs (`REPRODUCTIONS.log`):
  1. `U1`: Back button from Teller maintenance/error views terminates form flow instead of routing to home.
  2. `F6`: Balance lookup rejection returns fallback `0` coins in teller and chat handlers.
  3. `U4`: Chat handler cancels `!admin` message without routing to an admin command handler.
  4. `F4`: Blocked recovery review requires untouched-stock toggle for both APPROVE and REJECT.
- **Dimension Isolation Probe**: Actual LandClaim `getClaimAt` logic evaluated in an isolated VM demonstrated identical coordinate resolution across Overworld, Nether, and The End (`LAND_DIMENSION_PROOF.json`).
- **Verification Limits**: No authenticated Minecraft clients, multi-device touch/controller inputs, or 20-player load/TPS measurements were conducted. Native Bedrock forms use internal client C++ engines and JSON UI definitions without a DOM or ARIA tree; web-based accessibility scanners are inapplicable. Source-level UI evaluations adhere strictly to Impeccable Operate interaction principles.

## 3. Addon-by-Addon Evaluation Matrix
| Pack Name | Type | Baseline Hash Status | Audit Verdict | Key Evidence & Findings | Remediation Action |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **LandClaim 4.0** | BP/RP | Matches lock | **Blocked (P0/P1)** | C1: Beta API mismatch crashes BDS ([compatibility-lock.json](../../config/compatibility-lock.json)); F1: Teleport entrypoints active ([ui-main.js:76, 449](../../addons/LandClaim/scripts/ui-main.js#L76)); F2: Dimension-blind lookup ([database.js:103-112](../../addons/LandClaim/scripts/database.js#L103-L112); [protection-manager.js:25-42](../../addons/LandClaim/scripts/protection-manager.js#L25-L42)). | Retarget manifest dependencies to 2.11.0-beta / 2.3.0-beta; remove teleport actions; add dimension keys to schema and queries; enforce Overworld creation guard. |
| **Stalkers** | BP/RP | Matches lock | **Non-compliant (P1)** | F3: `blockBreakEnabled`, `chaseBreakBlocks`, and door routines active ([config.js:30-35](../../addons/Stalkers/scripts/config.js#L30-L35); [main.js:1039, 1833](../../addons/Stalkers/scripts/main.js#L1039)); chase damage defaults to 10 vs guide 14. | Audit all encounter modes; gate destructive routines; enforce safe-house protection policy; set guide-compliant parameters. |
| **Gravestones** | BP/RP | Matches lock | **Conditional (Review)** | Additional Checks: Forces `keepInventory=true` on init. Mutates terrain (magma/End stone). | Retain keepInventory design; verify single inventory recovery across death/disconnect/full inventory; test clean gamerule restoration on disable. |
| **Dynamic Light** | BP/RP | Matches lock | **Conditional (Watch)** | Additional Checks: Continuous world lighting writes; armor/held item polling. No entity identifier collisions. | Profile 20-player server tick cost (TPS); verify chunk boundary transitions, light source cleanup, and Stalker darkness interactions. |
| **Brewing Guide** | RP | Matches lock | **Compatible** | C2: Shares `_ui_defs` with Advancements; display name 1.4 vs file 1.5 metadata drift. No functional collision. | Retain stock asset; verify client UI merge order during client coexistence phase. |
| **ClearGlass** | RP | Matches lock | **Compatible** | Resource-only pack; clean textures; zero script or identifier collisions. | Retain stock asset; verify mobile GPU rendering in multi-client stage. |
| **WorldBorder** | BP/RP | Matches lock | **Compatible** | Calculation `sizeChunks * 16` verified correct; geometry half-extents math valid; no diameter-doubling defect. | Retain stock configuration; qualify coordinate boundaries in deployment spec. |
| **VCMC (Voice Chat)** | BP/RP | Matches lock | **Usable (Config Fix)** | C3: Guide mandates `server-net`, but manifests lack it and runtime bridge methods are no-ops; C2: Shares `server_form` and `hud_screen`. | Adopt VCMC World variant in BOM; correct guide documentation; test HUD coexistence. |
| **Advancements (BA)** | BP/RP | Matches lock | **Usable (Fix Required)** | F7: Night Owl 300-tick timeout while sleeping ([advancements.ts:761-792](../../src/gameplay/advancements.ts#L761-L792)); F8: In-memory proximity ack cache cleared on disconnect; C2: Shared `hud_screen` and `server_form`. | Fix prolonged-sleep tracking; persist completion acknowledgments to eliminate redundant retry loops; test UI overlay integration. |
| **Custom Economy** | BP/RP | Matches freshness (`72f407fb...`) | **Defective (P1/P2)** | F4: Blocked recovery REJECT attestation trap ([blocked_recovery_review.ts](../../src/gameplay/blocked_recovery_review.ts)); F6: Zero-balance fallback ([teller_ui.ts:47](../../src/ui/teller_ui.ts#L47)); U1-U4: Form routing, button, input preservation, and `!admin` bugs. | Implement Worker C & D repairs: router back-navigation, input caching, pre-validation checks, explicit account error states, operator alias. |
| **Standalone Milestones** | BP | Preserved in repo | **Deprecated (P2)** | C3: Setup guide instructs installing Signature 7, whereas Economy embeds corrected 8-milestone companion. | Deprecate Signature 7 archive; remove from deployment BOM; enforce single embedded companion. |

## 4. Prioritized Confirmed Findings & Technical Evidence
### Priority 0: Confirmed Runtime Blockers
- **C1: LandClaim 4.0 Manifest Incompatibility with Pinned BDS 1.26.52.3**
  - *Evidence*: [compatibility-lock.json](../../config/compatibility-lock.json) locks BDS 1.26.52.3. Original LandClaim requires `@minecraft/server` `2.10.0-beta` and `@minecraft/server-ui` `2.2.0-beta`, causing runtime initialization failure (`FULL_STACK_BDS_2.json`). An authorized two-field patch retargeting dependencies to `2.11.0-beta` and `2.3.0-beta` achieved clean boot (`DELIVERY_BDS.json`). See official [Scripting Versioning Guide](https://learn.microsoft.com/en-us/minecraft/creator/documents/scripting/versioning?view=minecraft-bedrock-stable).
  - *Fix*: Retarget dependencies via reproducible patch; validate claim mechanics interactively.

### Priority 1: Security, Policy, & Integrity Defects
- **F1: LandClaim Teleport Fast-Travel Bypass**
  - *Evidence*: [SERVER_SETUP_GUIDE.md:322](../../SERVER_SETUP_GUIDE.md#L322) promises teleportation removal. However, [ui-main.js:76-77, 117, 449, 467](../../addons/LandClaim/scripts/ui-main.js#L76-L77) retains teleport triggers in owner and public claim views.
  - *Fix*: Remove teleport buttons and script handlers; decouple published claim directory eligibility from teleport markers.
- **F2: LandClaim Dimension-Blind Claim Protection**
  - *Evidence*: [database.js:103-112](../../addons/LandClaim/scripts/database.js#L103-L112) and [protection-manager.js:25-42](../../addons/LandClaim/scripts/protection-manager.js#L25-L42) store and query claims solely by 2D coordinates `(x, z)`. `LAND_DIMENSION_PROOF.json` proved `getClaimAt` returns the same Overworld claim when queried in Nether or The End.
  - *Fix*: Extend schema with `dimensionId`; enforce Overworld-only creation; migrate legacy data safely.
- **F3: Stalkers Safe-House Breach & Destructive Defaults**
  - *Evidence*: [SERVER_SETUP_GUIDE.md:369-386](../../SERVER_SETUP_GUIDE.md#L369-L386) promises safe-house protection. In [config.js:30-35](../../addons/Stalkers/scripts/config.js#L30-L35), `blockBreakEnabled`, `chaseBreakBlocks`, `hunterBreakBlocks`, and `knockerBreakBlocks` default to `true`. [main.js:1039, 1833, 2506](../../addons/Stalkers/scripts/main.js#L1039) execute door-opening and destructive block routines (`STALKER_BLOCK_EFFECTS.json`). Chase damage defaults to 10 vs guide 14.
  - *Fix*: Disable destructive and door-opening routines; clamp chase damage to policy specifications; verify light/dimension spawning rules.
- **F4: Blocked Recovery Review Attestation Deadlock**
  - *Evidence*: [blocked_recovery_review.ts](../../src/gameplay/blocked_recovery_review.ts) requires toggling untouched-stock and no-duplication proof to submit a REJECT action (`reproduce.ts` test 4), forcing false attestations to write off compromised stock.
  - *Fix*: Require stock attestations strictly for APPROVE. REJECT requires operator failure justification and explicit entitlement-loss acknowledgment. Maintain 80-vault loaded checks and audit invariants.
- **F5: Unverified Manual Milestone Bridges (#2, #4, #6)**
  - *Evidence*: [advancements.ts](../../src/gameplay/advancements.ts) and [admin_recovery_tools.ts](../../src/admin/admin_recovery_tools.ts) rely on manual admin attestations for voice chat usage (#2), homestead sleep (#4), and stalker repelling (#6).
  - *Fix*: Implement automated event contracts bound to player IDs; reject client-forged events; persist acknowledgments across restarts.
- **F6: Misleading Zero-Balance Fallback**
  - *Evidence*: [teller_ui.ts:47](../../src/ui/teller_ui.ts#L47) and [chat_and_commands.ts:113, 459](../../src/chat/chat_and_commands.ts#L113) substitute `0` coins when account lookup fails (`reproduce.ts` test 2).
  - *Fix*: Display an explicit "Account Service Unavailable" error state with correlation IDs; block dependent debit/credit transactions.

### Priority 2: Usability, Navigation, & Synchronization Defects
- **U1: Teller Navigation Termination**: [teller_ui.ts:110, 122, 220, 351, 368](../../src/ui/teller_ui.ts#L110) discard helper return values, closing the form when clicking "Back" from error or cooldown screens. *Fix*: Implement an explicit navigation router loop.
- **U2: Leaderboard Inactive Selection**: [leaderboard_ui.ts:151-189](../../src/ui/leaderboard_ui.ts#L151-L189) binds button actions without callbacks, exiting on click. *Fix*: Display read-only player account summaries or render ranks as non-clickable text.
- **U3: Stall UI Input Wiping & Negative Balance Preview**: [stall_ui.ts](../../src/ui/stall_ui.ts) closes forms and discards input on invalid quantity/price, and previews negative balances prior to rejection. *Fix*: Preserve raw inputs in a re-prompt flow; validate balance before rendering confirmation previews.
- **U4: Missing `!admin` Command Alias**: [chat_and_commands.ts:408, 444](../../src/chat/chat_and_commands.ts#L408) intercepts `!admin` in chat but provides no execution handler. *Fix*: Implement the operator-only alias or cease interception.
- **F7: Night Owl Prolonged Sleep Expiry**: [advancements.ts:761-792](../../src/gameplay/advancements.ts#L761-L792) tracks sleep against a fixed 300-tick window, expiring candidate eligibility even while a player legitimately waits for the 25% sleep rule. *Fix*: Maintain active candidate state while sleep status persists.
- **F8: Redundant BA Grant Retries**: [advancements.ts:699-700](../../src/gameplay/advancements.ts#L699-L700) clears proximity completion cache on player disconnect. *Fix*: Persist completion acknowledgments to storage.
- **C3: Documentation & BOM Drift**: [SERVER_SETUP_GUIDE.md:156-171, 283-305](../../SERVER_SETUP_GUIDE.md#L156-L171) references deprecated Signature 7 and non-existent `server-net` dependencies. *Fix*: Unify deployment BOM around VCMC World and embedded 8-milestone companion.

### Release & Verification Gates
- **C2: Resource UI Path Overlaps**: Shared UI files (`hud_screen.json`, `server_form.json`, `_ui_defs.json`) across VCMC, Advancements, Stalkers, and Brewing require client-side coexistence testing.
- **G1: Material Acceptance Gaps**: Shulker box and bundle support is omitted; bank schematic reconstruction diverges at 8 out of 39,072 block states; 18 supplemental stalls lack reachability tests; 20-player load soak is unexecuted.

### Reframed and Disproved Prior Claims
- *UI01 Confirmation Inversion*: Disproved. Official [MessageFormData Documentation](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server-ui/messageformdata?view=minecraft-bedrock-stable) establishes `selection: 0` corresponds to `button1` (confirmation).
- *UI02 Options Bags*: Disproved. Pinned Beta definitions confirm [ModalFormData Documentation](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server-ui/modalformdata?view=minecraft-bedrock-stable) `textField` and `slider` take options objects.
- *Wholesale UI Defs Overwrite*: Unproven. Bedrock merges JSON UI arrays defined in [_ui_defs.json](https://learn.microsoft.com/en-us/minecraft/creator/reference/content/jsonuireference/examples/jsonuicomponents/ui_defs?view=minecraft-bedrock-stable); conflicts occur only on collided namespaces.
- *Gravestones keepInventory Duplication*: Disproved. Forcing `keepInventory=true` prevents item loss; duplication requires race conditions that must be tested, not presumed.
- *WorldBorder Diameter Doubling*: Disproved. Source calculation `sizeChunks * 16` correctly establishes border width, and half-extents are accurately derived.

## 5. Native Bedrock UI & UX Analysis
Applying Impeccable Operate principles to native Bedrock client interfaces:
- **Session Continuity (U1)**: Native modal forms must run within an asynchronous routing loop. When a user reaches an error or cooldown view, "Back to Teller" must resolve back to the main menu promise rather than dropping the session.
- **State Transparency & Safety (F6, U3)**: Financial interfaces must never display misleading fallback zeroes. If balance queries fail, action buttons must disable, displaying a clear system error. In Stall purchasing, balance shortfall checks must execute prior to rendering the confirmation modal, preventing negative "Balance After" previews.
- **Input Resilience (U3)**: Bedrock forms do not retain form field state upon rejection. The UI wrapper must store user inputs across validation retries, re-populating text fields and displaying inline error labels.
- **Interactive Affordance (U2)**: Non-actionable elements (leaderboard rank listings) must be rendered as informational body text or route to detailed read-only profile modals to avoid user frustration.

## 6. Phased Remediation & Operational Plan
- **Phase 1: Deployment Specification & BOM Freeze (Codex)**
  - *Ownership*: Codex orchestrator.
  - *Deliverables*: Unified deployment BOM in [SERVER_SETUP_GUIDE.md](../../SERVER_SETUP_GUIDE.md); reconcile [compatibility-lock.json](../../config/compatibility-lock.json); specify VCMC World variant and embedded 8-milestone companion; establish frozen event contracts for Milestones #2, #4, and #6.
  - *Acceptance*: Clean manifest closure, zero duplicate pack UUIDs, explicit resolution of all policy divergences.
- **Phase 2: Isolated Vendor Policy & Protection Patches (Sequential / Staggered)**
  - *Worker A Ownership*: Isolated LandClaim patch. Retarget manifest dependencies (`2.11.0-beta` / `2.3.0-beta`); remove teleport handlers from `ui-main.js`; implement dimension-aware claim schema in `database.js` and `protection-manager.js`.
  - *Worker B Ownership*: Isolated Stalkers patch. Disable `blockBreakEnabled` and door routines in `config.js` and `main.js`; clamp chase damage to 14.
  - *Acceptance*: Zero teleport commands; identical coordinates isolated across Overworld, Nether, and End; safe houses immune to mob damage; vendor archives remain immutable.
- **Phase 3: Custom Economy & Native UI Repairs (Sequential / Staggered)**
  - *Worker C Ownership*: `blocked_recovery_review.ts` and `chat_and_commands.ts`. Remove untouched-stock requirement from REJECT; replace zero-balance fallback with explicit error states; implement operator `!admin` alias.
  - *Worker D Ownership*: `teller_ui.ts`, `stall_ui.ts`, `leaderboard_ui.ts`. Implement navigation router; preserve form inputs on invalid submissions; block negative balance previews; make leaderboard entries read-only.
  - *Acceptance*: Passing unit regression tests for all 4 reproduced bugs; no session dropouts; zero balance/stock race conditions.
- **Phase 4: Integration Hooks & Compatibility Overlays**
  - *Ownership*: Codex + single worker.
  - *Deliverables*: Bind automated Milestone #2, #4, and #6 events; fix Night Owl 300-tick sleep timer in `advancements.ts`; persist completion acknowledgments (F8); assemble minimal compatibility overlay for shared UI defs (C2).
  - *Acceptance*: Restart-persistent milestone awards; zero redundant toast bursts; clean client UI rendering without missing textures or text collisions.
- **Phase 5: Staged Release Qualification & Acceptance Gates**
  - *Ownership*: Operator + manual client testing team.
  - *Deliverables*: Tier 1 automated regression pass (201 existing + new probes); Tier 2 interactive 2-player testing (operator/member, buyer/seller); Tier 3 20-player load soak. Formally resolve shulker/bundle support policy and 8-block bank geometry deltas (G1).
  - *Acceptance*: 20-player TPS >= 19.5; clean inventory restoration across death and disconnect; explicit sign-off on excluded item categories.

### Concurrency, Capacity, & Guardrail Safeguards
- **Bridge Worker Limit**: The bridge enforces a strict ceiling of **4 concurrent workers**. Running Phase 2 (Workers A & B) and Phase 3 (Workers C & D) simultaneously exhausts all 4 slots, leaving zero reserve for coordinator validation or failures. Recommended execution: Dispatch Phase 2 (Workers A & B), validate isolated vendor patches, then dispatch Phase 3 (Workers C & D), or execute in staggered pairs.
- **Disjoint Writable Ownership**: Worker A (`addons/LandClaim/**`), Worker B (`addons/Stalkers/**`), Worker C (`src/gameplay/**`, `src/chat/**`), and Worker D (`src/ui/**`) maintain strictly non-overlapping file trees.
- **Precondition & Guardrail Preservation**: The F4 repair must preserve all-80-vault-loaded checks and audit logs. Under no circumstances may rejected escrow release physical items automatically.
- **Stop Conditions**: Terminate BDS execution if memory exceeds 4GiB, CPU time exceeds 120s per automated check, or unhandled script exceptions occur during startup.

## 7. Recommended Improvements & Long-Term Safeguards
1. **Hash-Bound Patch Pipeline**: Keep stock vendor `.mcaddon` archives strictly immutable in `addons/vendor/`. Generate local compatibility builds via a deterministic patching script that validates SHA-256 digests before and after applying transforms.
2. **Single Source of Truth BOM**: Replace divergent configuration in setup guides and scripts with a single machine-readable `deployment-manifest.json` that drives packaging, BDS configuration, and documentation generation.
3. **Automated Headless Client Harness**: Implement synthetic client packet bots to execute basic protocol handshakes, form responses, and teleport validations during CI, reducing dependence on manual multi-player sessions.