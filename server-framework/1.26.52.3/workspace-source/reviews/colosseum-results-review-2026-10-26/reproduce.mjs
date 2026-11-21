import assert from 'node:assert/strict';
import {writeFileSync,mkdtempSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const addon=fileURLToPath(new URL('../../server-addons/economy/',import.meta.url));
const require=createRequire(join(addon,'package.json'));
const base=mkdtempSync(join(tmpdir(),'codex-combat-audit-'));
await require('esbuild').build({entryPoints:['runtime/combat_runtime.ts','core/colosseum_engine.ts','core/mega_lottery.ts','core/royal_treasury.ts','core/streak_powers.ts'].map(p=>join(addon,'src',p)),outbase:join(addon,'src'),bundle:true,platform:'node',format:'esm',outdir:base,outExtension:{'.js':'.mjs'}});
const {CombatRuntime}=await import(base+'/runtime/combat_runtime.mjs');
const {createMatch}=await import(base+'/core/colosseum_engine.mjs');
const {createInitialTreasuryState,checkTreasuryHealth,routeDateAwareFee,verifyMacroInvariant}=await import(base+'/core/royal_treasury.mjs');
const {createInitialStreakState,processWildernessBountyKill}=await import(base+'/core/streak_powers.mjs');
const {computeMegaRoundSchedule,openMegaRound,purchaseMegaTickets,evaluateMegaDraw,calculateMegaLiabilities,settleMegaRefund}=await import(base+'/core/mega_lottery.mjs');
const T=Date.parse('2026-10-26T18:00:00Z');
function matchRuntime(env){
 const r=new CombatRuntime(undefined,env);
 r.registerMatch(createMatch({matchId:'audit',mode:'1v1',stakeTier:5,createdAt:T,participants:[{playerId:'a',team:'team_a',initialRating:1000},{playerId:'b',team:'team_b',initialRating:1000}]}));
 r.startStagingMatch('audit',T+1000);r.startCombatMatch('audit',T+2000);return r;
}
function hit(id,attacker,damage){return {hurtEntityId:id,damage,damageSource:{cause:'entity_attack',damagingEntityId:attacker},hurtLocation:{x:190,y:70,z:200},hurtDimension:'minecraft:overworld',cancel:false};}
const evidence={};
{
 const r=matchRuntime();const first=r.handleEntityHurtBefore(hit('a','b',20),T+3000);const second=r.handleEntityHurtBefore(hit('b','a',20),T+3000);
 assert.equal(first.match.outcome,'team_b');assert.notEqual(r.getMatch('audit').outcome,'DRAW');
 evidence.sequentialSameTimestampFinalHits={first:first.action,second:second.action,actualOutcome:r.getMatch('audit').outcome,expected:'DRAW when final opposing hits belong to the same resolution boundary',reason:'First callback finalizes GG; second is suppressed before it can join a simultaneous draw.'};
}
{
 const health=new Map();const writes=[];
 const env={getPlayerHealth:id=>({currentValue:health.get(id)??20,effectiveMax:20}),restoreHealthAndSaturation:(id,h)=>{health.set(id,h??20);writes.push('restore:'+id)},teleportPlayer:()=>writes.push('teleport'),applyEffect:()=>writes.push('effect'),removeEffect:()=>{},setOnFire:()=>{},applyKnockback:()=>{},broadcastMessage:()=>writes.push('broadcast'),sendMessage:()=>{},playSound:()=>{}};
 const r=matchRuntime(env);health.set('a',5);
 const result=r.handleEntityHurtBefore(hit('a','b',6),T+3000);
 assert.equal(result.action,'ARENA_NON_LETHAL');assert.equal(result.cancelled,false);
 evidence.staleHealth={actualLiveHealth:5,incomingDamage:6,result:result.action,cancelled:result.cancelled,trackedAfter:r.getPlayerHealth('a').currentValue,reason:'Internal cache overrides fresh environment health; the lethal live hit is allowed.'};
 writes.length=0;const ko=r.handleEntityHurtBefore(hit('b','a',20),T+4000);assert.ok(writes.some(w=>w.startsWith('restore:')));
 evidence.synchronousPreHurtEffects={action:ko.action,writesBeforeHandlerReturns:writes,reason:'Handler calls writable environment ports synchronously; no deferred-effect queue/scheduler is implemented.'};
}
{
 const r=matchRuntime();const first=r.handlePlayerDisconnect('a',T+3000);assert.equal(first.inArena,true);
 // After restart, the class has no import/export or external persisted recovery port.
 const restarted=new CombatRuntime();const result=restarted.handlePlayerReconnect('a');assert.equal(result.restoredAtPlaza,false);
 evidence.recoveryState={beforeRestart:r.handlePlayerReconnect('a').restoredAtPlaza,afterRestart:result.restoredAtPlaza,reason:'Pending restoration and matches are in-memory only; rebuilding the runtime loses logout recovery.'};
}
{
 const schedule=computeMegaRoundSchedule(T);let round=openMegaRound(schedule,createInitialTreasuryState()).nextRound;
 round=purchaseMegaTickets(round,'onlyBuyer',1,100,T).nextRound;
 const beforeLiability=calculateMegaLiabilities(round);const cancelled=evaluateMegaDraw(round,schedule.drawTargetEpochMs);
 assert.equal(cancelled.outcome,'CANCELLED');assert.equal(cancelled.nextRound.refunds[0].status,'PENDING');assert.equal(calculateMegaLiabilities(cancelled.nextRound),0);
 const later=settleMegaRefund(cancelled.nextRound,'onlyBuyer');
 evidence.megaCancelledRefund={beforeLiability,cancelDeltaC:cancelled.deltas.deltaC,liabilityAfterCancellation:calculateMegaLiabilities(cancelled.nextRound),pendingRefund:cancelled.nextRound.refunds[0],subsequentSettlement:{refundCoins:later.refundCoins,status:later.nextRound.refunds[0].status,hasMonetaryDeltas:'deltas' in later},reason:'Cancellation already credits C and clears refund liability while returning PENDING records; later settlement returns the amount again without a balancing delta. Cannot safely defer cap-blocked refunds or know which stage credits funds.'};
}
{
 const initial=createInitialTreasuryState();
 const fee=routeDateAwareFee({fee:50,epochMs:Date.parse('2026-10-31T18:00:00Z'),currentDailyPot:0,currentFreeTreasury:initial.freeTreasury,feeSource:'withdrawal'});
 const next={...initial,freeTreasury:fee.nextFreeTreasury};
 const macro={C:0,J_jobs:0,J_arena:0,J_bounty:0,L_daily:0,L_mega:0,T_royal:next.freeTreasury,B:0,R:1005};
 assert.equal(verifyMacroInvariant(macro),true);assert.equal(checkTreasuryHealth(next).status,'INSOLVENT');
 evidence.falseTreasuryInsolvency={globalInvariantHolds:verifyMacroInvariant(macro),globalBackingDiamonds:1005,treasuryGenesisBacking:initial.backingDiamonds,treasuryAfterFee:next.freeTreasury,reportedStatus:checkTreasuryHealth(next).status,reason:'50 previously issued/backed player coins move to Treasury; its local genesis backing counter is not the global backing for a transfer.'};
}
{
 const streak={...createInitialStreakState('ascender','Ascender'),currentStreak:9,killStreakBest:9,slayerKillsTotal:9};
 const context={killerAccountId:'ascender',killerDisplayName:'Ascender',victimAccountId:'victim',victimDisplayName:'Victim',isEligibleWildernessBounty:true,timestamp:T};
 const missing=processWildernessBountyKill(streak,context);const knownZero=processWildernessBountyKill(streak,{...context,activeCivicBountyOnKiller:0});
 assert.equal(missing.ascensionResult.civicBountySweptCoins,50);assert.equal(knownZero.ascensionResult.civicBountySweptCoins,0);
 evidence.defaultedAscensionCollateral={withoutCollateralEvidence:missing.ascensionResult.totalCoinsAwarded,explicitZeroCollateral:knownZero.ascensionResult.totalCoinsAwarded,assumedCivicHold:missing.ascensionResult.civicBountySweptCoins,reason:'Missing/invalid optional civic amount silently creates a 50-coin payout component instead of requiring funded hold evidence.'};
}
writeFileSync(new URL('./REPRODUCTIONS.json',import.meta.url),JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence,null,2));
