# Current implementation scope and preflight review — 2026-10-25

Approval update: the user approved this reviewed scope and prototype-first storage amendment, then explicitly resumed all Antigravity implementation. [Approval record](../all-systems-execution-2026-10-25/STORAGE_AMENDMENT_APPROVAL.md). Earlier pending-approval wording below is historical; native qualification is still required.

Latest approved storage/acceptance override: [PLAYER_STORAGE_COLUMNS_AND_FINAL_OPTIMIZATION.md](PLAYER_STORAGE_COLUMNS_AND_FINAL_OPTIMIZATION.md). Twenty user-arranged four-double-chest columns replace independent pool allocation; reserve one whole column on first service enablement. Add final measured optimization and regression stage.

Status: user requested review BEFORE proceeding. Feature coding is paused. This is the current product/implementation summary, resolving the earlier plan's contradictory historical additions. It does not authorize live deployment. Required detailed contracts remain in the combined plan, all-systems plan, paid-capacity, teller-assignment and final-lottery addenda, in that precedence order with latest explicit user decisions authoritative. Open questions below must be answered rather than silently converted into defaults.

## 1. Player journey, identity and physical setup

Five auto-created tellers, each serving the same functions, stand at the five staff chairs (example current-world x177/181/185/189/193,y65,z481, derived from bank origin). All new and existing players visit a teller once to activate/update their bank card free, with no deposit or stall purchase required. Carry the protected card anywhere in supported inventory/offhand; holding it is unnecessary. Account identity and entitlements stay in authoritative saved account bindings, not transferable item text and not a new Xbox-XUID integration. A copied/replacement card cannot impersonate another player. Free replacement, full-inventory retry and actionable issuance-pending feedback retain the existing undroppable portable-item behavior for bank card, advancement book and grave key. No charge for merely enabling account access.

Activation alone allocates no upstairs storage. Operators manually place/register barrel stalls and chest pools in the reusable bank; teller transactions automatically allocate only verified free registered units:

| Teller action | Price | Result |
|---|---:|---|
| Open first stall | 10 available coins | 5 active listings; 1 exclusive stall with 3 double chests |
| Upgrade to 10 listings | +10 | Same stall/chests, 10 active offers |
| Upgrade to 20 listings | +20 | Same stall/chests, 20 active offers |
| Enable Special Requests | Free | 1 open request and 1 exclusive separate job double chest |
| Upgrade Special Requests | +10 | Up to 5 simultaneous open requests |

Full upgrades cost40stall+10requests=50coins. One stall/account, up to20 physical stalls, up to20 job owners ONLY if qualified to fit. Paid tiers persist after safe stall release/reclaim and do not transfer on reassignment. Available coins alone pay fees. No per-listing purchase,15tier, recurring rent or request posting/fulfillment tax. Posting always holds its entire reward separately. Browse/buy from others without owning a stall; browse/fulfill requests without buying/enabling one's own posting storage, after general card activation/presence. Actual native stock movement is through protected menus; nonoperators cannot freely enter upstairs storage. No borrowing another owner's or operation's slots.

Every blocked action gives the precise missing step: activate card, receive pending card, carry card, enable Special Requests, open stall, collect/deposit enough available coins, reach tier limit, wait for global capacity, or ask an operator to register/repair storage. Error codes distinguish no space, missing assignment, temporarily unloaded storage, stale submissions, maintenance and unresolved recovery. No speculative 'nothing charged' message when publication is ambiguous.

## 2. Money, sales, restock and transfers

Deposit1diamond=>10coins; withdraw1diamond costs11coins (10redemption+1fee). Currency invariant C+J+L+B=10R: available+pending player balances, held request rewards, lottery pot/reserved/claims and cumulative burn equal10times recorded backing reserve. No invented physical reserve chest. No new currency grants. World is the existing2048x2048 territory; no reseeding/border expansion.

Sales tax5% accrues exactly per seller using integer carry modulo20; automatically withhold whole tax coins from sale earnings and save the fraction. Four5coin sales from carry0 produce1coin tax, not four rounded-up tax coins. No manual debt, overdue penalties or teller repayment step. Seller pending earnings collected at tellers. Saved receipts20detailed/seller, separate unread totals and captured-range acknowledgment. Daily Minecraft dawn/sleep day counter announces 'Day42hasbegun!' and verified richest available+pending+ownfundedrequestwealth; protected unpaid lottery claims shown separately.

Exact-bundle restock offers seller's fixed amount/item/price repeatedly using only eligible owned BUFFER stock, never occupied listings/recovery/other operations. Ordinary item matching uses native identity/stackability; tools/books/special items require individual explicit seller queue approval. Count ACTIVE offers against paid tier AND configured hard20limit, including auto-refill successor activation. Native slot fences, room checks, no overflow drops and no source removal before whole deposit capacity. Three double chests=162slots; matching partial stacks may still accept stock when no empty slots exist. Private full/occupied transition notices are bounded and do not stop offline settlement. Retire terminal lot indexes reference-safely.

Transfers retain online sender/recipient, sender territory requirement, verified identity, both account locks, recipient headroom, durable intent/final commits and exact-once recovery. Every async form rechecks current account/session, position, bank state, revisions and capacity.

Successful delivered sales announce publicly once using claim-before-send; tax/net private, ambiguous delivery does not announce success. User accepts rare crash-lost announcement to avoid duplicate attempts. Floating stall/board labels and small private transaction sounds/particles occur only after confirmed results; cosmetic failures cannot reverse money/items.

## 3. Special Requests

Job Board means item Special Requests, not a separate employment system. Any enabled/funded player posts verified ordinary or special-item criteria. One other player delivers the entire quantity at once; no self-fulfillment or partial funding/delivery. Native-identifiable criteria only; unverifiable requirements rejected. The reward becomes fulfiller pending earnings; items go to the poster's exclusive protected job chest, including offline posters. Poster pickup requires room for the whole delivery. Full chest refuses before taking fulfiller items.

Requests expire after THREE real-world days (259200seconds/259200000ms); cancellation before fulfillment or eligible expiry refunds held reward in full, without a posting fee. Completed deliveries don't expire and HELD uncertainty never invents refunds/payments/items. Person1or5purchased-open limit and global50OPEN limit plus pending lifecycle reservations. Recovery retains stock ownership and evidence through restarts.

## 4. Lottery — latest agreed rules

One fixed100coin prize, one opportunity per Earth calendar day, draw10PM America/Chicago following DST; countdown9:59PM for60seconds. Need100funding AND two distinct paid accounts at opportunity; otherwise same round/funding/tickets wait next night. Tickets5coins/max5account/round; payment100%permanentlyburned and NEVERfundsprize; paid entries still saved until draw, ticket-weighted winnerincludingofflineplayers. These conditions are not a guarantee of one actual payout each day or two distinct humans.

All collected non-ticket fees (whole5%sales tax,1coinwithdrawal fee,stall opening/upgrades and request upgrade) fill unallocated next-prize pot up to100; excess burns. fund=min(fee,max(0,100-pot)); burn=fee-fund. Atpot98,fee5=>fund2/burn3. Supersedes older50/50taxsplit and uncappedfeeallocation. Deposits, seller net, reward escrow/refunds and transfers aren't fees. Reserve100onclosing; reservedprizes/unpaidclaims never burn or fundanotherwinner; newfeesmaythenfillthenextpot.

Winner saved before automatic100availablecoincredit, evenoffline. If cap/recovery blocks credit, protectedsavedclaim waits forsafe retry,neverreroll/paytwice; private next-login notification+WinnersBoard+Mywinningsstatus. Persist local scheduleddate+absolute deadline toavoidduplicate draws and latenewtickets; no masscatch-updraws. Clock/zone support must be proved in installedBDS,notinferredfromhostPython.

RESOLVED: four weeks is only an estimate; operators handle closure, with no automatic resets. Missed unstarted opportunities wait for the next night. The 9:59PM eligibility check starts the countdown for the10PM draw. Ticket and fee burn needs new explicitvalidatedcounters/migration,notfakeattributiontooldtaxcounter. Oldsplitbit retainedashistorynotusedfornewfees.

## 5. Milestones and world features

Preserve milestones1–8 and implement real, persisted, ACK-driven producers/consumers for:

| # | Milestone | Qualification |
|---|---|---|
|9|Market Maker|500 verified delivered gross sales COINS|
|10|Special Delivery|First fulfilled eligible request, reward committed|
|11|Don't Blink|Genuine Overworld Stalker eye-contact retreat, not timeout/debug despawn|
|12|Central Banker|500 verified wealth coins: available+pending+ownfundedrewards|
|13|Back in Stock|First delivered sale of auto-refilled bundle|
|14|Help Wanted|Own request fulfilled/paid by another player, offline poster supported|
|15|Reliable Courier|5distinct completed requests; same poster permitted|
|16|Back from the Dead|First key use successfully releases own nonempty grave contents|

No milestone currency rewards. Grave/Stalker source hooks have tests/native grave evidence but downstream companion9–16 is not complete. Gravereleaseevent actual `economy:grave_key_released`, pendingproof+matchingACK; correct stale `grave_unlocked` references.

Reusable bank template removes eight front stair/sign benches and specified lobby droppers/buttons/shulkers/frames/ATM-Tickets fixtures plus obsolete hidden feeder/torch/sign; patches formerATMwallwhiteforSpecialRequests. Preserve five teller chairs/counterseating. Automatic three clickable wallboards: leftentranceMarketListings,rightWealth,formerATMSpecialRequests;shortfloatinglabels+paginatednativeforms. Tellers do not show leaderboard. Onlyderivedtemplate changes, originalauthoringfile/livebankuntouched.

Bank adminclaim blocksnonOPbreak/place/unauthorizedinteractions, TNT/explosiondamageforALL, projectile/movement exploits;allowpublictellers/stalls/threeboards. Preserve1tickstaff/upstairsboundaryguard, pearls/chorus/windchargeinterceptionwhereAPIpermits. No universalbeforeteleportAPI; outsideprojectiles/otheraddons/commands mayrequirecorrectionafterarrival, notfalseperfectprevention. Ordinarylandclaimsretainplayerconditions+hardpresetrequirements.

Realmmapmonument8x8level1locator-mapdesignand31x11x31grassgazebopackaging remain. Qualifyactualmapgridsnappingagainstunchangedbankcenter/border; no silentlyshiftedborderor81mapredesign.64emptyframesaren'tfilledmaps,64waypointvisitsdon'tprove16384chunksgenerated. Resume-safe surveys, safe command handling, no heldtouchgesture, no inventoryrecreation;protectframes/terminals/publicaccessandprove native mapupdate/portabilitybeforeclaims. Exactliveplazasitingreviewseparate.

## 6. Review findings and implementation architecture

**Notreadyforunqualifiedfullfeaturecoding.** Nativewhole-ledgerprototypefailed approvedp95<=25ms/max<=50ms:16accounttwo-commitspanp95~1377ms,64accountp95~5220ms;256fixturewatchdog before transaction samples. Mainmeasuredcostserialization/checksumverification; not proofthatnativepropertywriteseachcost1ms. Nounmeasured256percentile, no liveincident.

Propose ONEschema3page-layout amendment: immutablechanged-record/leafpages+boundedhierarchicalindexes;smallmetadataCURRENT/PREVIOUSrootpointerpublishedLAST;readbacknewpages;reuseunchangedimmutablepages;accountreceiptIDring20plusdetailsinexistingecon_sale. Trustedtransactiondraftgateway/immutableviews/preventdirectmutation. Preservefullintent+final synchronous native-custodytransaction,noyieldbetweenirreversibleeffects, exactdeltasandjournals. OutcomesCOMMITTED/PROVEN_NOT_PUBLISHED/AMBIGUOUS; ambiguityfencesaffectedfinance/custody,neverrollmemorybackandcontinue. Collision-safeimmutablekeys,pinnedroot/backgroundaudit/recoveryevidenceGCwithgenerationbarrier,noreferencedpagedeletion. Chunkbootmigration/fullreconcile/fixturesoutsideinteractivepathbehindreadinessgate. Fullenvelopenativesplit/overflow/GC/churn/faultbenchmarks;4KiBpageproposalNOTmeasuredspeedguarantee. Ifprototypefails,stopandreport,noweakenedbudgets/envelopes.

Otherreviewissues: contradictorylegacyflatlimits/manualassignment/oldfeesneedauthoritativeoverridesandcurrenttests; The user rejected grandfathered upgrades: everyone receives the new progression; cannotpromise80usablebankchestpairsuntilnativeapproachfixpasses; timezone/DST+schedulecrashcasesneedrealqualification; burnedticketseasonendcannotrefundbyminting. Keepbankcard/stockaccessandupstairsprotectionconsistent. No literalXboxbindingpromiseorcardasbearercredential. GuideAF3/AF4workerfailedpermissioncheck: noacceptedguidefixyet;repairboundedworkercommandsetupbeforeretry,donotclaimdone.

## 7. Ownership, order and acceptance

UseGeminiHighisolatedcodingworkerswithnonoverlappingownedpaths,exactread/edit/testgrantsanddependency/write/commandpreflight;Codexreviews/integrates. Up to4usefulindependentworkers,noautomaticmerge/push/deploy.

1. **Qualification**: review/approvechanged-pagearchitecture,prototypeunder`tools/qualification`+disposableBDS; verify20stalls60marketpairs+up to20jobpairs,nativematching/timezone/mapcapabilities. Highestuncertainty;doitbeforedependentconsumers.
2. **Acore**: `src/core`storage/types/ledger/engine/ports/sales/restock/lottery+coretests, unifiedmigration/idempotency/fees/payouts/tiers/allocatorinterfaces. Aownsalldurablecategories;Bjob_engine.tsimplementationconsumesAinterfaces,notcompetingsaveformat.
3. **Bnative/assets**: registeredstorage/nativeadapter/custody+jobengine+earlyblock/itemdefinitionsandtestpaths. Cbankruntime/protection/commissioningandvendorbridgesmayproceedafterfrozeninterfaces;sharedfileshaveoneowner.
4. **Dgameplay**: tellercardactivation/assignment/upgrades/stalls/requests/lottery/receipts/daychat/milestones/feedback+gameplaytestsandsetupguide. Allformsrevalidateafterawait;knowngatewayresultscontrolsuccessmessages.
5. **Etemplate/maps/package**: derivedbankpipeline/mapgazebo/surveytools/finalBP-RParchives+runtimeintegration. Preserveoriginals/other-sessionchanges. PackagingAF1alreadyfixedwitharchivefixtures;finalartifactsstillmustbechecked.
6. **Acceptance**: regressions/core/gameplay/runtime/bank/compat/typecheck/faultinjection/nativebenchmark;actualcustodyrestart/offline/bounds/duplicate/settlement/GC/pairedmigrationrestore;touchphone/iPadpilot. Otherdevices/controller/keyboard/networkroutesremainunverifieduntiltested. GuideusesselecteddedicatedVCMCServer,economyBP/RP,16milestonefinalcompanion,verifiedSTOPPEDserverpairedworld+pack/configbackuphashes/disposablerestore. Optimizecache/scansonlywithmeasuredbenefitandunchangedfreshcontainer/offhand/graveHUD/retry/1tickprotection.

Acceptanceisrealend-to-endbehavior,notsynthetichooksonlyorworker'SUCCESS'. Existingverifiedpartialfixesarenotreimplementedblindly. Highcomplexitystorage/custody/recovery;moderateUI/protection/maps;smallerfeedback. No firmcalendarETAuntilstoragegatepasses. Live deployment/restart/remodel/placingstructuresexcludeduntilseparateconcretetarget+rollbackreview. No completionhookwhilefulltaskunfinished.

## 8. Resolved questions and remaining approval

The user answered the three product pop-ups:

- Four weeks is an estimate; operators handle eventual closure. Do not schedule an automatic shutdown, account reset, ticket expiry or disposal of outstanding claims/deliveries.
- An unstarted nightly opportunity missed while the server is offline waits until the next scheduled night. An already committed countdown or saved winner recovers against its original evidence/deadline without taking late entries or creating another draw.
- There are no real player accounts/items yet. Apply the new progression to everyone: no grandfathered20-listing or5-request grants. Preserve unexpected/test financial or item state if encountered; the absence of production players does not authorize a wipe.

**Remaining approval:** the revised changed-page persistence architecture and prototype-first implementation sequence. The scope is already authorized, but this significant architecture replaces a failed qualified design and requires concrete approval under AGENTS.md. No live deployment or remodeling is included. Prototype benchmarks must pass before financial feature consumers proceed. If benchmarks fail, return measured findings; do not silently weaken budgets, scope or safety.

## 9. Independent review and resolution

Two Gemini High reviewers completed bounded read-only reviews: e2e297dd2c32 (money/schedule/storage) and bf5c55ce48a3 (player flow/integration), both process0, denied_actions[], no edits. Codex reviewed their claims against the actual requirements and benchmark evidence.

Accepted engineering clarifications: preserve committed prize reservations through restart; lock ticket admission against the saved deadline; capture the final entry snapshot only after closing; qualify actual Chicago/DST conversion in BDS; bound GC work and measure churn; preserve claim-first offline payout and retry without login; retain actionable pending-card feedback and exclusive allocation; reflect the three user answers above.

Rejected or corrected reviewer proposals:

- Do not freeze approved next-prize funding merely because a prize is reserved. Avoid automatic reservation cancellation; preserve/fence it on uncertainty instead.
- Do not close ticket sales at9:59 or silently sell next-round tickets. The agreed current-round entry window lasts until the saved10PM deadline; serialize admissions and settlement.
- The installed runtime's timezone capability is not established by the reviewer. Qualify it; use a deterministic tested converter if necessary, not an assumed host timezone.
- Native property writes are not proven synchronous LevelDB durable flushes. A four-page microbenchmark or arbitrary3deletions/tick cannot substitute for full two-commit workflow and GC qualification.
- A reversal delta C=+P,B=-P would algebraically conserve the invariant but contradict the permanent-burn policy. Do not call every hypothetical reversal unbacked minting; no reversal feature is authorized here.
- The map monument and gazebo are separate assets. Map/border center is(182,487), not a teller coordinate(177,481); their final placement is unapproved. The structure sizes and64-map coverage remain qualification targets.
- Pending card issuance with an explicit teller retry is a supported flow, not inherently a deadlock. Preserve the established portable-item retry behavior and never mint duplicates.

Important remaining risks are storage performance/recovery complexity, final80-pair usability, map-grid coverage and native map behavior, exact device rendering/input and server-offline schedules. These need measured qualification, not user guesses. Do not describe proposed features as already deployed.
