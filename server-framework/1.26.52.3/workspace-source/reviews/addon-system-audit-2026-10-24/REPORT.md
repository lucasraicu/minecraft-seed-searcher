# Bedrock addon audit — 24 October 2026

**Review: a promising economy foundation, but the supplied stack is not ready for a live launch under the documented server rules.** The main problems are real configuration/policy mismatches and a few reproducible workflow defects. A clean server startup is insufficient to certify gameplay or client UI.

This audit covers the nine archives in `~/Downloads/server-packs`, the custom economy candidate, original Server Milestones and repository setup guide. It does **not** establish the configuration of a deployed live server. Audit only: no addon source, original download, release archive or live world was changed.

## Evidence and limits

- All nine original archive hashes match the lock. All 47 economy source hashes still match the delivered build. [Freshness evidence](FRESHNESS.json).
- Reused 201 passing automated checks and the exact candidate's successful combined-stack startup. The original LandClaim dependencies failed; startup passed after the authorized two-field change in a disposable copy. [Existing delivery evidence](../economy-implementation-2026-10-24/DELIVERY_BDS.json).
- Four new probes reproduce defects in the actual economy modules with mocked Minecraft surfaces. These passing probes demonstrate bugs, **not** readiness. [Reproduction results](REPRODUCTIONS.log), [probe source](reproduce.ts).
- Actual vendor functions were executed in isolated VMs to prove LandClaim's dimension-blind lookup and WorldBorder's doubled size under the guide. [Claim proof](LAND_DIMENSION_PROOF.json), [border proof](BORDER_SIZE_PROOF.json).
- No authenticated clients, screenshots, controller/touch sessions or 20-player load run. Visual quality, accessibility, render collisions, packet timing and live TPS remain unverified. An idle headless observation is not player-load evidence.
- Four independent Gemini High domain reviews plus one High plan critique were independently reconciled by Codex. One analytical response required recovery after bridge classification failure; it was not treated as worker execution success. [Worker record](WORKERS.json), [adjudication](ADJUDICATION.json), [plan review](PLAN_REVIEW_DISPOSITION.json).

## Pack-by-pack review

| Addon | Current assessment | Required next action |
|---|---|---|
| Land Claim4.0.0 | Original beta dependency load failure; teleport actions remain; lookup ignores dimension | Compatible build, remove fast travel properly, dimension-safe schema/handlers and migration; member/operator bank tests |
| WorldBorder4.1.0 | **Guide size inputs are wrong for this implementation**:128/64 creates widths4096/2048 rather than2048/1024 | Use64/32 for independent borders, then verify exact center/edge coordinates and milestone agreement |
| Stalkers3.0.1 | Destructive defaults and door-opening code contradict safe-house promises; chase damage default10 vs guide14 | Audit every encounter path; enforce agreed destruction/doors/night/dimension/concurrency policy; prove actual damage and bank safety |
| VCMC2.2.4 | Selected World variant loaded, but voice pairing and companion service are not proven; HUD/form overlaps | Verify actual companion/bridge architecture and minimum permissions, pairing, reconnect and voice HUD; do not load both variants |
| Bedrock Advancements2.0.6 | Vendor startup passed; custom companion registration/awards still need client proof | Verify tab/toasts, real acknowledgments and resource UI coexistence; companion defects are separate from vendorBA |
| Dynamic Light4.1 | Startup passed; lighting cleanup, extra item/armor behavior and performance not qualified | Test shared lights, disconnect/restart/chunk edges and interaction with Stalker darkness; profile at target load |
| Gravestones2.0.8 | Intentionally forces keepInventory; death recovery, terrain mutation and admin access require integration checks | Preserve capture design; test exactly-one recovery under death/failure/restart and document gamerule restoration on removal |
| Brewing Guide1.5.0 | Resource pack; custom UI registration overlaps BA; display name still says1.4 | Render brewing guide alongside BA/VCMC; cosmetic metadata cleanup after functional validation |
| Clear Glass | Resource-only; no demonstrated script/identifier conflict | Visual/texture and device-performance spot checks; do not promise zero GPU cost |
| Custom Economy1.0.0 candidate | Financial test foundation passes; confirmed recovery/balance/navigation defects and item-support gaps | Repair F4/F6/U1–U4, qualify client trading/protection/payloads; finish milestone bridges |
| Original Server Milestones | Preserved and reviewed; deliberately inactive because economy embeds corrected eight-milestone companion | Update guide/BOM to activate exactly one companion; retain original as reference |

## Prioritized issues

P0 blocks the original supplied runtime stack; P1 blocks matching the approved rules or release acceptance; P2 covers remaining correctness/usability improvements. A risk or untested gate is labeled explicitly below.

### C1 — P0: confirmed runtime blocker

Original LandClaim4.0 cannot load on pinned BDS due to server2.10-beta/ui2.2-beta dependencies; current BDS provides2.11-beta/ui2.3-beta.

**Evidence:** config/compatibility-lock.json; original FULL_STACK_BDS_2.json errors; DELIVERY_BDS.json patch list and PASS

**Action:** Compatible vendor release or reproducible exactly-two-field local patch, then interactive claim tests. Changing manifest alone is not full compatibility certification.

### C4 — P1: confirmed actual vendor geometry function reproduction

Guide worldborder size128/64 yields actual Overworld half-extent2048 and Nether1024: width4096/2048, double intended2048/1024. Economy/milestones use intended half-extents1024/512, so systems disagree.

**Evidence:** WorldBorderManager.js107-109,279-296,333-337,806-815; SERVER_SETUP_GUIDE.md222-229; BORDER_SIZE_PROOF.json

**Action:** For supplied4.1.0 independent borders use size64 Overworld and32 Nether. Qualify actual boundary coordinates and center units, negative centers, dimension transitions and all milestone thresholds before deployment; do not change intended economy bounds to match mistaken guide.

### F1 — P1: confirmed source policy mismatch

LandClaim no-teleport patch promised by setup guide is absent. Owner and public claim screens still invoke teleport.

**Evidence:** ui-main.js76-77,117,449,467 versus SERVER_SETUP_GUIDE.md322

**Action:** Remove both teleport entrypoints and handlers; decouple published-directory eligibility from tpPoint; retain coordinate directions and safe claim-data migration.

### F2 — P1: confirmed source and isolated function reproduction

LandClaim claim lookup/event handling is dimension-blind; Overworld claims can affect matching Nether/End coordinates and intended Overworld-only creation is unenforced.

**Evidence:** database.js103-112; protection-manager.js25-42; LAND_DIMENSION_PROOF.json

**Action:** Dimension-aware claim schema and lookups, Overworld-only creation guard, protection and logging dimension keys. Explicit legacy migration/backup; test equal coordinates in all3 dimensions.

### F3 — P1: confirmed source policy mismatch; live damage untested

Stalkers safe-house assurances are false for supplied defaults: blockBreakEnabled/chaseBreakBlocks/hunterBreakBlocks/knockerBreakBlocks=true; door-opening routine and destructive commands exist. chaseDamage default10 differs from guide14.

**Evidence:** Stalkers scripts/config.js30-35; main.js1039,1833,2506; STALKER_BLOCK_EFFECTS.json; SERVER_SETUP_GUIDE.md369-386

**Action:** Audit all encounter modes and gate destructive/door-opening paths; choose policy-safe config and validate actual damage, daylight/dimension/global concurrency. Do not assume toggles alone cover every routine or that config alone proves daytime/Nether spawning.

### F4 — P1: reproduced in actual UI module with mocked API

Blocked recovery REJECT requires untouched-stock and no-duplication attestations even when writing off a missing/compromised stack; operator must make false attestation to proceed.

**Evidence:** blocked_recovery_review.ts proof toggles; reproduce.ts fourth test

**Action:** Apply untouched/no-duplicate proof only to APPROVE; REJECT needs reason and explicit entitlement-loss acknowledgment. Preserve maintenance, all 80-loaded, invariant/fence/audit requirements; do not auto-release ambiguous physical stock.

### F5 — P1: confirmed implementation gap

Milestones#2 voice/#4 sleep in own homestead/#6 repel lack verified automatic vendor bridges. Manual admin attestation is not automatic integration.

**Evidence:** advancements.ts external hooks and delivery qualification; admin_recovery_tools.ts manual gateway

**Action:** Define validated event contracts with actual vendor sources; emit after verified event, bind stable player identity and reject forged player sources; persist acknowledgments across restart.

### F6 — P1: reproduced misleading financial state

Failed balance lookup displays0coins in teller; slash/chat balance handlers use same fallback.

**Evidence:** teller_ui.ts47; chat_and_commands.ts113,459; reproduce.ts second test

**Action:** Show account-unavailable state and error reference; never substitute zero for failure; disable dependent actions until successful lookup.

### U1 — P2: reproduced navigation defect

Back to Teller on maintenance/cooldown/error screens closes flow instead of reopening home.

**Evidence:** teller_ui.ts110,122,220,351,368 and ignored helper return; reproduce.ts first test

**Action:** Use loop/router to preserve sessions and return to correct menu without nested-lock deadlock.

### U2 — P2: confirmed source navigation defect

Leaderboard account rows are buttons without handlers; selecting one closes registry.

**Evidence:** leaderboard_ui.ts151-189

**Action:** Implement read-only account detail/back preserving page, or make ranks noninteractive body text.

### U3 — P2: confirmed source usability issue

Invalid quantity/price/name closes forms and discards inputs; unaffordable purchase can preview negative Balance After before later rejection.

**Evidence:** stall_ui.ts validation returns and purchase preview; UI_REVIEW.json03/07

**Action:** Preserve raw values in bounded re-prompt flow with inline error, check shortfall before confirmation and revalidate balance/stock/range after await.

### U4 — P2: reproduced command defect

!admin prefix is canceled in chat but no alias handler exists.

**Evidence:** chat_and_commands.ts408,444 onward; reproduce.ts third test

**Action:** Implement exact operator-only !admin alias or stop intercepting it; reject unsupported trailing text explicitly. Existing slash /economy:admin works.

### F7 — P2: confirmed source timeout defect

Night Owl sleep candidate expires after300ticks even while player remains asleep waiting for others under25%sleep rule.

**Evidence:** advancements.ts761-792: observedTick refresh but startTick-based expiry unchanged

**Action:** Retain while genuinely sleeping; expire after wake/disconnect/inactivity; tests for >20s sleep before dawn and no award for tap/daytime bedrock. Thunderstorm behavior is a design question, not presumed requirement.

### F8 — P2: source-backed retry/performance risk, no duplicate-toast proof

Proximity completion cache is in-memory and purged on disconnect, so reconnect can resume periodic redundant BA grants if already-completed BA does not re-ack.

**Evidence:** advancements.ts699-700; BA_ACTUAL_BRIDGE.js.txt; BA deduplicates its own completed achievements

**Action:** Persist trusted acknowledgments or implement supported completion reconciliation; bound retries. Do not claim duplicate rewards/toasts without client proof.

### C2 — P1 release gate: confirmed overlap; runtime breakage unverified

VCMC/Advancements share server_form; VCMC/Advancements/Stalkers share hud_screen; Advancements/Brewing share _ui_defs. Shared title visibility/control modifications require client coexistence test.

**Evidence:** INVENTORY.json resource UI paths and inspected modification nodes

**Action:** Inspect merged control/registry behavior and active stack order with clients; only build minimal compatibility overlay for demonstrated conflicts. Do not assert every file is wholly overwritten or blindly concatenate JSON.

### C3 — P2: confirmed documentation drift

Server guide still installs standalone Signature7 pack while economy embeds corrected8; guide claims VCMC server-net mandatory but supplied World/Realms manifests have no such dependency and World runtime bridge methods are no-ops except worldBridgeCommands=true.

**Evidence:** SERVER_SETUP_GUIDE.md156-171,283-305; VCMC manifests/runtime.js; original milestones remains preserved/inactive

**Action:** Single deployment BOM, choose VCMC World variant and verify external companion architecture/linking; list minimum measured permissions; disable duplicate original milestones. Do not infer command existence from manifest (commands register in scripts).

### G1 — P1 release gate: known material acceptance gaps

All shulker boxes/bundles are refused; books/maps/potions need real payload round-trip proof. Bank reconstruction differs at8/39072 blocks/states;18 supplemental stalls need reachability/visual tests. No authenticated multi-client/controller/touch/20-player soak yet.

**Evidence:** DELIVERY_REPORT.md; generated/qualification.json

**Action:** Explicitly resolve or obtain acceptance for item exclusions and geometry differences; staged client matrix before server-ready release.

## UI review and further improvements

The native forms already provide a useful base: named teller actions, transaction previews, paginated wealth data, session exclusion and post-form mutation checks. The primary UI work is reliable task completion, not cosmetic redesign.

Prioritize clear account-unavailable states, truthful Back buttons, useful leaderboard row actions, preserved input after errors and an affordability check before purchase confirmation. Keep the final transaction recheck after confirmation. Add concise plain-language help for whole-lot price versus quantity, escrow recovery state and maintenance. Reduce typing on controller/touch, including a direct one-diamond confirmation. Treat that slider shortcut as a usability improvement: an equal-bound slider failure was not demonstrated.

Use a shared menu-navigation helper only after identifying the common state/session rules; avoid a broad rewrite. Keep public leaderboard broadcasts as required, with their existing rate limits. Consider an audited console maintenance control as an operational improvement, rather than weakening operator checks.

A real client pass must show: ordinary economy forms and confirmations; VCMC pairing/status; BA tab/toasts; Stalker HUD effects; brewing stand guide; public teller/shop interaction; all 18 shop markers and signs; and long names/empty/full/error states. Compare mouse/keyboard, controller and touch at actual UI scale. No visual/a11y score is justified from source alone.

## Additional cross-addon checks

- Gravestones intentionally forces keepInventory=true on initialization; do NOT remove it blindly. Prove exactly-one recovery across death/disconnect/restart/full inventory, and define gamerule restoration when disabling addon. Terrain mutation (lava to magma/End platform) and admin-key/tag access need documented policy and tests, not automatic removal.

- LandClaim HEAL_IN_CLAIMS=true is a gameplay policy choice; verify actual scope/timing and decide deliberately. Shared admin tag differs from economy Operator permissions; audit grants rather than assuming a bypass exploit.

- Dynamic Light writes world lighting/has extra item/armor behavior: test shared light positions, cleanup/restart, chunk boundaries, Stalker darkness interactions and20-player cost; no measured performance regression claimed.

- No cross-pack custom entity/item identifiers collided in scanned strict-JSON descriptions.125 raw identifier repeats were same-pack entity/item/recipe identifiers, not125 conflicts. Same script/main.js filenames are pack-local; atlas/blocks/catalog overlaps alone are not failures.

- Brewing filename1.5/header version1.5 but display name1.4 is cosmetic metadata drift. ClearGlass is resource-only, not zero GPU/mobile cost proven.


## Important review corrections

Independent review produced several false positives. These corrections prevent harmful fixes:

- MessageFormData selection0 corresponds to button1 in Microsoft's example; confirmations are not globally inverted. [Official reference](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server-ui/messageformdata?view=minecraft-bedrock-stable).
- The pinned server-ui2.3-beta declarations accept options objects for slider/textField. Do not replace them with legacy primitive signatures. [Current ModalFormData reference](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server-ui/modalformdata?view=minecraft-bedrock-stable).
- Shared filenames do not by themselves prove whole-file replacement or broken rendering. UI registries/control modifications need merged-stack inspection. [UI definitions reference](https://learn.microsoft.com/en-us/minecraft/creator/reference/content/jsonuireference/examples/jsonuicomponents/ui_defs?view=minecraft-bedrock-stable).
- Do not remove Gravestones' keepInventory capture requirement blindly, weaken the all 80-loaded recovery guard, free ambiguous escrow on REJECT, or call the preserved milestones archive missing. Milestone8 reconciliation already exists in the admin UI.
- A late source-level reproduction corrected the initial border assessment: WorldBorder actually subtracts `sizeChunks*16` as its half-extent. The final64/32 recommendation is grounded in that executable proof, not the earlier reviewer speculation.

Beta module versions do not promise compatibility across updates, so every future Bedrock update needs a pinned-stack qualification pass. Older stable API versions are not automatically incompatible merely because their version numbers differ. [Microsoft versioning guidance](https://learn.microsoft.com/en-us/minecraft/creator/documents/scripting/versioning?view=minecraft-bedrock-stable).

## Ordered implementation plan

The full proposed file ownership, dependencies, safety constraints and acceptance criteria are in [PLAN.md](PLAN.md). No remediation implementation was performed during this audit.

1. **Freeze the actual deployment specification — small/medium.** Correct border units; reconcile the setup guide with actual pack behavior, versions, permissions and active companion. Map feasible vendor events before designing bridges.
2. **Fix vendor policy/protection — large.** LandClaim dimension and teleport changes with migration; Stalker safe-house/encounter controls; verify public bank access without opening vault containers. Two isolated worker lanes.
3. **Fix economy and UI workflows — medium.** Recovery proof partition, balance-error handling and exact admin alias in one lane; navigation, validation persistence and purchase clarity in another. Preserve transaction/session guards.
4. **Finish milestone and client resource integration — large.** Verified voice/homestead/repulsion bridges, prolonged-sleep fix and durable acknowledgment dedupe; minimal resource overlay only for demonstrated client conflicts.
5. **Qualify and release — large; depends on real clients.** Focused automated regressions, two authenticated players with distinct roles, then20-player/device coverage. Cover death, restart, offline payments, item fidelity, hazards, bank geometry and all 18 stalls. Resolve material item exclusions explicitly before certification.

Stop on unexplained supply/item differences, duplicate delivery, unauthorized vault access, protected-block loss or persistent script errors. Retain evidence and restore only a matched whole-world/pack snapshot. The existing BDS budgets and resource caps remain in force; no load run is authorized by this audit alone.

Questions skipped: the requested audit and plan can be completed from the supplied stack; implementation approval and real-client scheduling are separate next steps.
