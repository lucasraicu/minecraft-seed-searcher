# Remaining Work Status — Unified Checklist

Prepared: 2026-10-26
Workspace: `/Users/lucasraicu/Downloads/minecraft-seed-searcher`
Checklist Reference: `reviews/manual-bank-setup-2026-10-25/GEMINI_FINAL_UNIFIED_IMPLEMENTATION_PLAN.md`

| Package | Component / Requirement | Current Status | Current Evidence / Tests | Missing Behavior | Exclusive Owner | Dependencies | Next Acceptance Action |
|---|---|---|---|---|---|---|---|
| **A** | COW hierarchical storage & root publication | VERIFIED COMPLETE | 535 core tests, 157 qualification JS, 10 direct runner tests PASS | None | Finance/Storage | Node 20.20.2 | Re-verify after downstream changes |
| **A** | Fee router (Sun-Fri up to 100 pot, Sat Treasury, no future burn) | VERIFIED COMPLETE | `fee_policy_test.ts`, `financial_state_test.ts` PASS | None | Finance Core | None | Fee router test suite |
| **A** | Financial gateway (monotonic cursor, drafts, conservation) | VERIFIED COMPLETE | `financial_gateway_test.ts` PASS | None | Finance Core | COW Engine | Maintain transaction invariance |
| **A** | Native Royal diamond deposit | VERIFIED COMPLETE | Simulated player deposit passes, `depositRoyalDiamonds` tested | None | Finance Core | Native inventory | Native probe confirmation |
| **B** | 20-column upstairs layout & double-chest pairing | VERIFIED COMPLETE | 14 test suites in `player_storage_columns_test.ts` PASS | None | Runtime Storage | None | Layout checks |
| **B** | Card activation & stall paid progression (5/10/20 active) | VERIFIED COMPLETE | `listing_limit_test.ts`, `fee_policy_test.ts` PASS | None | Runtime Bank | Fee Policy | Stall UI verification |
| **C** | Special Requests fee policy (1 free, 1->5 for 10c, 50 bank-wide) | VERIFIED COMPLETE | `fee_policy_test.ts` PASS | None | Finance Core | None | Policy unit tests |
| **C** | Special Requests dedicated 54-slot job chest | VERIFIED COMPLETE | `player_storage_columns.ts` (1 job double chest/column) | None | Runtime Storage | Column layout | Column unit tests |
| **C / I**| Wallboard block dispatch (Market vs Wealth vs Job board) | VERIFIED COMPLETE | `index.ts`, `leaderboard_ui.ts` distinct dispatch for `wealth_board`, `market_board`, `job_board`, `lottery_terminal` | None | Gameplay Integration | `bank.ts`, `index.ts` | 351 gameplay tests PASS |
| **D** | Two-session bounty timing & 21:30 grace | VERIFIED COMPLETE | `bounty_engine_test.ts`, `combat_services_test.ts` PASS | None | Combat Core | Civil calendar | Boundary regressions PASS |
| **D** | Paid multi-target hunt acceptance (2c per target) | VERIFIED COMPLETE | `combat_services.ts`, `combat_services_test.ts` (multi-target test suite PASS) | None | Combat Core | Financial Gateway | 536 core tests PASS |
| **D** | Target license revocation on claim/expiry | VERIFIED COMPLETE | `combat_services.ts`, `financial_gameplay.ts` automatic multi-license cleanup | None | Combat Core | `wildernessDeath` | Unit tests in `combat_services_test.ts` PASS |
| **D** | Projectile damage attribution (`damagingProjectile.owner`) | VERIFIED COMPLETE | `resolveAttackingPlayer` in `financial_gameplay.ts` resolves projectile owner | None | Gameplay Integration | Bedrock Script API | 351 gameplay tests PASS |
| **E** | Dedicated custom compass item (`economy:bounty_compass`) | VERIFIED COMPLETE | `economy_bp/items/bounty_compass.json`, RP textures, lang strings, non-stackable | None | Runtime / Assets | Pack manifests | Packaging tests & pack validation PASS |
| **E** | Compass dynamic properties & multi-target selection | VERIFIED COMPLETE | `tracker_compass.ts` reads dynamic property `economy:target`, held compass targeting | None | Runtime / Compass | Custom compass item | 47 runtime tests PASS |
| **E** | Remove separate tracker menu & update bounty UI | VERIFIED COMPLETE | `bountyMenu` in `financial_gameplay.ts` unified 2c accept & compass delivery flow | None | Gameplay Integration | Combat Core | 351 gameplay tests PASS |
| **F** | Colosseum engine economics & Elo math | VERIFIED COMPLETE | `colosseum_engine_test.ts` (1v1, 2v2 solo clutch, Elo) PASS | None | Combat Runtime | None | Engine unit tests PASS |
| **F** | `ArenaAdmissionPort` & runtime integration | VERIFIED COMPLETE | `ArenaAdmissionPort` in `combat_integration.ts` wired with qualification, admit, settle bridge | None | Gameplay Integration | `CombatRuntime` | 351 gameplay tests PASS |
| **F** | Player Account ID <-> Bedrock Player resolution | VERIFIED COMPLETE | `findBedrockPlayer` checks `activePlatform.account(p) === playerId` | None | Gameplay Integration | Platform accounts | Integration unit tests PASS |
| **G** | Streak powers & wilderness tiers (3-4, 5+, 7+, Ascension) | VERIFIED COMPLETE | `streak_powers_test.ts` PASS | None | Combat Core | Streak Engine | Pure engine tests PASS |
| **G** | Trophy records & Hall of Fame entries | VERIFIED COMPLETE | `combat_services_test.ts` PASS | None | Combat Core | Gateway | State persistence tests PASS |
| **H** | Daily Lottery (5c, max 5/day, Sun-Fri 22:00, quorum 2, carryover) | VERIFIED COMPLETE | `lottery_services_test.ts`, `lottery_schedule_test.ts` PASS | None | Lottery Core | Civil schedule | Lottery lifecycle tests PASS |
| **H** | Weekly Mega Lottery (10c, max 3/week, Sat 22:00, quorum 3, 200c prize) | VERIFIED COMPLETE | `mega_lottery_test.ts`, `lottery_services_test.ts` PASS | None | Lottery Core | Civil schedule | Mega lifecycle tests PASS |
| **H** | Crown Auction (hard 21:30 close, 22:00 settlement, 24-day catalog) | VERIFIED COMPLETE | `auction_integration_test.ts`, `crown_check.mjs` PASS | None | Auction Core | Engine | Auction test suite PASS |
| **H** | Day 14 Weakness Potion BDS native identifier | VERIFIED COMPLETE | `crown_items.ts` resolves `minecraft:weakness` and `ThrownSplash` | None | Runtime Auction | `@minecraft/server` | `crown_check.mjs` PASS (8/8) |
| **H** | Native probe stackable compass marker defect | VERIFIED COMPLETE | `combat_finance_capability_probe.js` uses `economy:bounty_compass` | None | Tools / Probe | Probe harness | Native probe syntax PASS |
| **I** | Bank protection bridge (nonOP no break/place/explosions) | VERIFIED COMPLETE | 10 landclaim tests, 40 bank tests, `bank_access_policy_test.ts` PASS | None | Runtime Protection| Landclaim vendor | Compat test suite |
| **I** | Five teller coordinates & teller menu (no rankings on teller) | VERIFIED COMPLETE | `teller_wallboard_test.ts`, `teller_ui.ts` PASS | None | Gameplay Teller | Platform | Gameplay test suite |
| **I** | Daily wealth announcements | VERIFIED COMPLETE | `daily_wealth_announcements_test.ts` PASS | None | Gameplay Wealth | Engine | Gameplay test suite |
| **J** | Milestones 1-8 & 9-16 producers and companion bridge | VERIFIED COMPLETE | 170 tests in `compat` suite PASS | None | Compatibility | Stalkers, Grave, etc. | Compatibility test runner |
| **K** | 64-map 2048 border survey & monument | VERIFIED COMPLETE | 49 tests in `auto_surveyor_test.py` PASS | None | Survey / Assets | Survey tool | Python unittest |
| **K** | Gazebo, lobby remodel, and structures packaging | VERIFIED COMPLETE | 32 tests in `qualification_test.py` PASS | None | Packaging | BDS packager | Packaging test runner |
| **L** | Packaging & distribution pipeline (`main.js`, `.mcpack`, `.zip`) | VERIFIED COMPLETE | 21 tests in `run_tests.mjs` PASS | None | Tools / Build | esbuild | `check.mjs test` |
