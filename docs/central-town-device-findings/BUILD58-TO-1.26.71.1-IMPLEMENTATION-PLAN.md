# Central Town upgrade from Build 58 to BDS 1.26.71.1

**Proposed December 21, 2026 · Awaiting owner approval · Local build and testing only**

Build a reproducible Central Town candidate for Linux BDS **1.26.71.1** and **Endstone 0.11.18**. Preserve Build 58 on 1.26.60.6 as an independently restorable fallback. Qualify the existing game first, then test personalized bounty trophies separately.

This plan supersedes the unexecuted 1.26.70.3 procedure in the [December 9 audit](BUILD58-BEDROCK-26.70-PACK-AUDIT.md). Its inventory, per-pack scenarios, client checks and recovery requirements carry forward. There is no intermediate world conversion. The seed searcher's 26.70 profile stays independent.

## What approval covers

Codex owns implementation, integration, automated checks, evidence and reporting. Approval allows work through the eight phases below, including creating, starting and stopping new isolated test containers and using disposable test saves. Send a short update after the first full-stack boot in Phase 4, even if it fails. Continue independent work when a check is blocked. Report the blocker and withhold any dependent pass.

- Keep the current public repository visibility. No new publication, commit, push, account changes or third-party redistribution.
- Leave existing servers, containers, Docker allocations, live worlds, router, firewall and VM settings alone. No public listener, real world upload, player roster submission, external announcement or production deployment.
- Use only test data and test identities. Report checks requiring a physical client, credentials, an external voice room or further permission as pending until completed. Ask before changing a frozen pack, expanding scope or altering host resources.
- Keep dependencies, downloaded binaries, writable saves and private logs outside Git. Check free space and Docker capacity before extraction, image loading and benchmarks. Never reclaim space by deleting unrelated data.

## Baseline and architecture

The [reproduction guide](BUILD58-REPRODUCTION.md) and [pack inventory](BUILD58-PACK-INVENTORY.json) define the baseline at tag `central-town-build58` (`b566e7b`). The three release archives passed checksums. Both archived test fixtures match the two activation lists and all 858 files in 14 active packs per engine. These sanitized test saves do not contain the latest player state. The target binaries and npm packages are staged. No 26.71 build or gameplay result is assumed.

Keep `server-framework/1.26.60.6/` untouched. Populate only the sibling `server-framework/1.26.71.1/` and related evidence and documentation.

| Destination under the new version | Responsibility |
|---|---|
| `source/server-addons/economy/` | Typed Economy source, SDK lock, validators, packaging, native evidence checks and tests |
| `source/server-addons/compatibility/` | Local overlays, dedicated VCMC, assembly rules and compatibility tests |
| `runtime/` | Pinned downloads, Linux amd64 runner, activation lists, fixtures, protocol checks and benchmark configuration |
| `packages/` | Rebuilt behavior and resource packs, exact versions, intended file changes and checksums |
| `verification/` and `deployment/` | Test receipts, vanilla change review, reproducible build steps and rollback rehearsal |

## Pack decisions

| Component | Proposed treatment | Required evidence |
|---|---|---|
| Central Bank Economy BP 1.3.4 and RP 1.3.13 | Preserve custom logic, identifiers, saved keys and paired dependencies. Pin server 2.13.0-beta and UI 2.5.0-beta. Keep GameTest for Map Surveyor. | New target typecheck and full test suites. Verify transactions, item delivery, bank structures and recovery. |
| Customized Land Claim 4.0.0 | Retain its dual-generation storage, legacy backup, team rules, bank bridge, arena exceptions and 64 × 64 cap. Use the same beta pair. Use 5.4.0 for reference only. | Establish applicable permission before editing third-party code. Test old claims, new limits, access and restart. Same pack IDs do not establish save compatibility. |
| Customized World Border 4.1.0 | Upgrade server to 2.13.0-beta and keep UI 2.2.0. Preserve wall assets, settings and map geometry. | Prove actual pre-placement cancellation and safe-ground correction, including hazardous terrain, dimension changes and claim intersections. |
| VCMC Server | Qualify the existing customized 2.2.4 path as a control. Evaluate the dedicated 2.2.7 package separately. Its changed identifiers require explicit activation, state and permissions checks. | Preserve verification milestone, relay health, surveyor exclusion, HUD, groups, mute, reconnect and two-way proximity audio. Select one working pair only. Report any unresolved choice. |
| Gravestones 2.0.8, Advancements 2.0.6, Brewing Potion Guide 1.5.0 and Clear Glass | Freeze all corresponding Build 58 behavior and resource files byte for byte. Retain the original pack order. | Hash checks, functional tests and fresh/cached client rendering. Document any failure and get approval before modifying these packs. |

For Economy, use npm versions `@minecraft/server@2.13.0-beta.1.26.71-stable` and `@minecraft/server-ui@2.5.0-beta.1.26.71-stable`. Use the shorter beta versions in manifests. Keep the stable game runtime and enable the required experiments only on copies. The earlier 26.70 beta typecheck was encouraging, but 26.71 must pass independently.

## Execution and acceptance

### 1. Establish the control and rollback copy · Small

Recheck archive hashes, verify the sealed pack order and inventory, and compare the tagged source with the released fixture. Resolve any difference before extending it. Record host load, storage, Docker limits and runner IDs. Rehearse restoring a complete stopped Build 58 test copy. Mount originals read-only and use distinct writable directories for each test. Keep every converted save separate from the old engine.

### 2. Prove both target engines · Medium

Boot blank stock BDS and record the version banner, protocol, executable SHA-256, content logs, clean stop and restart. Pin Endstone 0.11.18 and Python 3.12 in a separate Linux amd64 test environment. Check the actual BDS executable Endstone selects, including any automatic download. Its hash must match stock before comparative timing. Investigate drift instead of comparing different executables. Check NetherNet setup, advertised addresses, isolated connectivity and signed-in join when available. Verify GameTest and the VCMC-specific server-net grant in actual calls.

### 3. Port the four integrations and reproduce the stack · Large

After the inputs are frozen, Economy compilation, compatibility checks and preparation of the benchmark harness can proceed independently. Update target locks, npm lockfile, build scripts, packaged and nested manifest validators, and server-specific evidence checks. Run typecheck, core, gameplay, bank, runtime, compatibility, builder and packaging suites. Verify auction capture/restore and the generated bank template against this release.

Use the 14-entry inventory to assemble exactly **6 behavior packs and 8 resource packs** before any new feature. Preserve UUIDs except for explicitly reviewed vendor migrations. Bump changed versions together with their partner dependencies and world entries. Restrict resource changes to reviewed files. Rebuild twice from clean inputs and compare file hashes and the complete change list. No inactive packs may be introduced.

### 4. Boot the complete stack and report · Medium

Start stock BDS on a fresh disposable world. Report the first result immediately with all six script signals, Economy health, pack counts, warnings, failures and next steps. Verify cross-pack acknowledgements and repeat on Endstone after stock passes. Test fresh copies and separately converted, stopped Build 58 test saves on both engines. Capture warnings by file for all 15 custom blocks, including mining time, collision, placement, rotation and drops. Do not broadly rewrite older content formats based on warnings alone.

### 5. Verify gameplay and save recovery · Large

Run all [December 9 behavior and resource scenarios](BUILD58-BEDROCK-26.70-PACK-AUDIT.md) on the new target. Compare snapshots before conversion, after conversion and after a second cold start. Test ordinary players and operators. Document the vanilla differences affecting stack sizes, block handling and combat separately from pack regressions.

- Compare bank deaths on 1.26.60.6 and 1.26.71.1 because the existing Gravestones code uses `floor?.isSolid`. Verify keys, owner-only recovery, full inventories, unloaded graves, arena suppression, enchantments and exact item counts.
- Reconcile balances, listings, escrow, stock, deliveries, bounty payouts, team state and inventories. Include maximum-stack clamping, interrupted operations and exactly-once recovery. Verify Arena Practice return and Map Surveyor cleanup and ranking exclusion.
- Test member, outsider and team access, existing claims, permitted 64 × 64 claims, oversized rejection, border enforcement and bank protection. Denied placement must leave both inventory and terrain intact.
- Verify advancement progress, single awards, lecterns, menus, brewing display, glass, wall particles and combined HUD and form overrides. Use fresh and cached phone/iPad clients for mandatory pack download and real two-way voice when available.

### 6. Add personalized bounty trophies separately · Medium

Keep the passing base candidate reproducible. In a separate variant, use permitted test skins and verified assets. Preserve Economy as the only award authority. Disable independent death and mob drops, trader sales, locator concealment and unrelated entity changes. Keep a generic head fallback. Test naming, lore, receipt matching, full inventory, equip/display, restart and duplicate prevention. Preserve existing receipts and verify that custom item IDs work in delivery reconciliation. Repeat affected pack, client and save checks. If assets or compatibility are unresolved, retain the base and mark trophies pending.

### 7. Benchmark under comparable conditions · Resource intensive

Validate bot protocol, joins, movement and terrain settling first. Reuse [the Build 58 harness](BUILD58-REPRODUCTION.md) with 50 spread bots, view 8, simulation 4, 75 steady seconds, at least 80% sampling coverage, matched CPU assignment, isolated networking, clean logs and unprofiled repeats. Record host contention, CPU time per tick, TPS, memory and variation. Compare the local Build 58 control with the target on each engine, then isolate the cost of heads if included.

Historical averages of 18.03 stock and 19.23 Endstone TPS are context. Investigate repeatable regressions beyond control variation. If available Docker resources prevent comparable results, document the gap and request separate approval before changing allocations or stopping other workloads. An offline bot run cannot establish internet latency, real-player capacity or VM performance.

### 8. Deliver evidence and rehearse rollback · Medium

Provide exact version locks, package hashes, changed-file list, test results, warnings, unresolved risks, benchmark comparisons and restore instructions. Rehearse complete restoration of the old engine, packs, configuration and original test save. Never reopen a converted world with the old executable. Mark each phase passed, failed or pending. Block release on lost or duplicated items, broken claims, missing scripts, unresolved pack regressions, unverified required devices or failed restoration. Production cutover requires separate approval and a fresh backup of the actual played world.

## Review and subsequent decisions

Gemini High review `081a6b2e0649` covered the fallback and upgrade approach. Codex incorporated storage checks, version pinning, permission checks, combined UI, block behavior and matched controls. The host is Intel. Docker's historical memory allocation and available SSD space are separate constraints. The published [Land Claim terms](https://www.curseforge.com/minecraft-bedrock/scripts/the-land-claim-addon) restrict editing. Confirm any applicable permission for the original version before changes. Continue independent work in the meantime.

After separate approval, evaluate [VMware Fusion and Ubuntu hosting](../IMAC-SERVER-HOSTING-GUIDE.md) with wired Ethernet and a storage check. Later, consider a sanitized Overworld-only [BedrockMap](https://bedrockmap.net/help/render-area) centered on town within the free 1,500-block limit, using a chunk-aligned area and manual refresh. Free maps are public and cropping the render does not sanitize the upload. BedrockRelay remains deferred. None of these services are required for the local framework upgrade.
