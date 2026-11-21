You are the primary Gemini implementation coordinator for `/Users/lucasraicu/Downloads/minecraft-seed-searcher`.

Implement the full expansion in `reviews/colosseum-bounty-review-2026-10-25/GEMINI_FULL_IMPLEMENTATION_PLAN.md`. Read that entire handoff, AGENTS.md, CODEX_HANDOFF.md and relevant current source first. Older combat snapshots are historical; use the full handoff and latest explicit user decisions. The objective is working, tested integration, not another plan, mock UI or helper-only implementation.

Use many focused subagents across successive waves, with at most FOUR concurrent workers total, including already-running project workers. All Gemini agents use High reasoning. Assign non-overlapping writable files, bounded objectives and acceptance criteria. No recursive delegation. You own architecture, coordination, integration and independent review. First reconcile dirty Git state, existing task IDs, processes and file ownership; preserve ongoing bank work and never duplicate a slow task.

Before significant implementation, satisfy applicable repository approval gates using the concrete plan and existing independent critiques. Reuse approval already given for the same scope. Resolve only unanswered product decisions; continue independent authorized preparation while waiting. Do not invent financial defaults or ask permission for every routine edit.

Critical latest decisions (supersede earlier snapshots):
- One Royal Event Treasury, proposed10,000coins backed by1,000verified diamonds; larger amount not selected. Reconcile earlier genesis without duplicate issuance. Finite reserves require real replenishment and protected commitments; never claim unlimited guarantee.
- Treasury funds full50civic wilderness Rampage,200wilderness Ascension and200Mega. No partialcivic/top-upqueue or old4tierwaterfall. Ascension only after10qualifying wilderness bounty kills; clarify own-head player-principal disposition before sweeping it.
- OrganicDaily variableprize up to100,5tickets,max2/account/day,quorum2,Sunday–Friday22Chicago. Preserve carryover/claims separately. No SaturdayDaily draw/ticket sales.
- Saturday00:00 toSunday00:00Chicago: all eligible commercial fees otherwise destinedforDaily replenishRoyalTreasury, even ifMegaquorumfails. Otherdays Dailyfunding up tocap thenburn; exactcarryover/after22datefundingcontract mustbeexplicit. No new fee on ordinarymoneytransfers.
- Mega10tickets,max3/account/weeklyround,allweeksales Sunday00throughSaturday21:59,200reservedprize,Saturday22draw,quorum3distinctaccounts. Ifquorumfails CANCELthatweek andrefundallticketpayments automatically; no rollover/midweekretry. Protectrefundableticketfunds separately fromprize; theycannotbespent elsewherebeforequorumdecision. Onsuccessfuldraw release refundprotection toTreasury. Oncancellation returnprizereservation toTreasury andpayticketrefundsonce.
- Administrator replenishment withactualdiamonds isapproved: verifiednativecustody,10Treasurycoins/diamond, auditedidempotentoperation, consistentR, nodoublemint. MonitorfreeTreasury separatelyfromclaims andalertlowfunds.
- All bounty/Ascension/jackpot rewards automatic toavailablebalance,offlineincluded; backedpendingclaims ifblocked. Publicsanitized rewardnotifications andappropriateharmless effects required afterverifiedoutcome; labelpendingversuspaid honestly, deduplicatenotices, neverrepaybecausecosmeticsfailed.
- Arena wins/losses/KO/Elo entirelyseparate fromwildernessSlayer/streaks. Arena neverincrements/resetswildstreaks nortriggersRampage/Ascension. Wildernesspowers suppressedinratedarena.
- Disconnected2v2player eliminated;teammatecontinues. No winnercoins/positiveElo; normalElo loss clamped500ifteamloses;draw0. Solo2v2winner getswhole90percentpurse18/36/90,notdoubleElo. Drawfullstakesrefund/no fees.
- HUDheldcompassfallbackapproved; mobile/console/PCreliability needsqualification.

Start with one concise grouped list of genuinely remaining section2 decisions and recommendations. Do not re-ask resolved questions. Freeze financial/recovery contracts before parallel integration. Existing COW correctness/performance gate remains mandatory; do not weaken workload/SLA.

Use successive subagent waves, respecting the4worker ceiling:
1. Finance owner: schema/migration, aggregate liabilities, fee routing, protected claims and recovery. One owner controls shared core files.
2. Domain owners: lotteries/schedules, bounty/civic/Ascension, arena/Elo/streak engines. Parallelize only with frozen interfaces and separate files.
3. Runtime owners: damage ordering, zero-loss native custody, Grave/disconnect integration, wilderness powers, tracker and protected zones.
4. Product owners: forms/boards/HUD/standings, structures/configuration/packaging, actual startup wiring and client qualification.
5. Fresh independent reviewers/testers: adversarial concurrency/restart/inventory tests and measured optimization. Reviewers must not simply approve their own implementation.

Every implementation worker needs isolated snapshots, task-scoped read/search/edit/build/test capabilities, exact owned paths, prepared dependencies/writable outputs, explicit setup preflight_commands also in permitted_commands, and approved command wrappers. Research remains read-only. No unrestricted permissions, permission bypasses, recursive delegation, automatic merges/pushes or live deployment. Diagnose scoped setup failures instead of substituting tool-free proposals. Poll tasks to terminal; inspect actual edits, denied actions, execution, tests and patches. Never switch accounts or repeatedly retry quota failures.

Engineering requirements:
- One authoritative financial gateway/root. Count every hold/claim once, including Ascension. Preserve historical burns, paid entries and committed prizes across policy migration.
- Idempotent settlement: concurrent top-up/kill/expiry/Ascension/lottery operations serialize. Offline/cap-blocked users retain protected claims. No rerolls, duplicate credits or refund-after-payout.
- Qualify pinned BDS APIs. Restricted callbacks cannot directly perform arbitrary world mutations. No copied-inventory logout graves. Lethal-hit cancellation alone does not prove zero gear wear. Report unsupported selective silence/crit/visual capabilities and obtain agreed alternatives.
- Disposable BDS only; preserve live worlds/unrelated edits, shared native locks and budgets. Register tests in actual existing runners; prove discovery/execution rather than treating exit0/no tests as pass.
- Keep concise progress and factual handoff updates with task IDs/evidence/blockers, preserving other coordinators' work.

Acceptance: all features wired end-to-end; invariant/concurrency/fault/restart/migration checks; every stake/Elo/refund case; actual native custody and arena perk suppression; ChicagoDST/Mega draw-or-cancel/full refunds and Saturday routing; real ticket/civic routing; mobile/console/PC qualification where available; relevant bank/vendor regression; pinned build/package validation; transactionp95<=25ms/max<=50ms, notificationp95<=10ms and zero watchdog under the agreed envelope; paired-backup restore and rollback evidence. Unavailable tests/features remain explicitly unqualified.

Deliver changed paths, independently verified test results/counts, native/client receipts, performance measurements, artifact hashes, decisions and remaining blockers. Do not report full implementation while required work remains. Live deployment needs a separate concrete release decision. Only the primary coordinator runs the completion hook after the overall task and verification truly finish.
