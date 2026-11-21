import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
const addon=fileURLToPath(new URL('../../server-addons/economy/',import.meta.url));
const require=createRequire(join(addon,'package.json'));const temp=mkdtempSync(join(tmpdir(),'codex-combat-fix-audit-'));
const modulePath=join(temp,'audit.mjs');
await require('esbuild').build({stdin:{contents:`export * from './src/gameplay/combat_integration.ts'; export {CombatRuntime} from './src/runtime/combat_runtime.ts'; export {createMatch} from './src/core/colosseum_engine.ts'; export {MockPlayer,world,ActionFormData} from './tests/gameplay/mock_minecraft.ts';`,resolveDir:addon,sourcefile:'audit-entry.ts'},bundle:true,platform:'node',format:'esm',outfile:modulePath,alias:{'@minecraft/server':join(addon,'tests/gameplay/mock_minecraft.ts'),'@minecraft/server-ui':join(addon,'tests/gameplay/mock_minecraft.ts')},logLevel:'silent'});
const m=await import(pathToFileURL(modulePath));const {CombatRuntime,createMatch}=m;
const T=Date.parse('2026-10-26T18:00:00Z');const evidence={};
function runtime(mode='1v1',env){const r=new CombatRuntime(undefined,env);r.registerMatch(createMatch({matchId:'audit',mode,stakeTier:5,createdAt:T,participants:mode==='1v1'?[{playerId:'a',team:'team_a',initialRating:1000},{playerId:'b',team:'team_b',initialRating:1000}]:[{playerId:'a1',team:'team_a',initialRating:1000},{playerId:'a2',team:'team_a',initialRating:1000},{playerId:'b1',team:'team_b',initialRating:1000},{playerId:'b2',team:'team_b',initialRating:1000}]}));r.startStagingMatch('audit',T+1000);r.startCombatMatch('audit',T+2000);return r;}
const hit=(hurt,attacker,damage)=>({hurtEntityId:hurt,damage,damageSource:{cause:'entity_attack',damagingEntityId:attacker},hurtLocation:{x:190,y:70,z:200},hurtDimension:'minecraft:overworld',cancel:false});
{
 const writes=[];const env={getPlayerHealth:()=>({currentValue:5,effectiveMax:20}),setPlayerHealth:(id,h)=>writes.push({op:'nativeHealthSet',id,h}),restoreHealthAndSaturation:()=>writes.push('restore'),teleportPlayer:()=>writes.push('teleport'),applyEffect:()=>{},removeEffect:()=>{},setOnFire:()=>{},applyKnockback:()=>{},broadcastMessage:()=>{},sendMessage:()=>{},playSound:()=>{}};
 const r=runtime('1v1',env);writes.length=0;r.handleEntityHurtBefore(hit('a','b',6),T+3000);assert.ok(writes.some(x=>x.op==='nativeHealthSet'));
 evidence.preHurtNativeHealthWrites={writesBeforeQueueFlush:writes,deferredCount:r.drainDeferredMutations().length,reason:'setPlayerHealth still invokes the writable native port synchronously; supplied verify_fixes mock omits that port.'};
}
{
 const r=runtime();const qualified=r.validateArenaEquipment('a');assert.equal(qualified.qualified,false);assert.equal(r.getMatch('audit').state,'ACTIVE');
 evidence.custodyAdmissionNotEnforced={qualification:qualified,actualMatchState:r.getMatch('audit').state,reason:'startStagingMatch/startCombatMatch never enforce validateArenaEquipment or snapshot success.'};
}
{
 CombatRuntime.clearGlobalRecoveryState();const r=runtime();r.handlePlayerDisconnect('a',T+3000);
 const warm=new CombatRuntime().handlePlayerReconnect('a');assert.equal(warm.restoredAtPlaza,true);
 const child=spawnSync(process.execPath,['--input-type=module','-e',`import {CombatRuntime} from ${JSON.stringify(pathToFileURL(modulePath).href)};console.log(JSON.stringify(new CombatRuntime().handlePlayerReconnect('a')));`],{encoding:'utf8'});assert.equal(child.status,0,child.stderr);const cold=JSON.parse(child.stdout.trim());assert.equal(cold.restoredAtPlaza,false);
 evidence.warmGlobalsNotDurable={warmRebuild:warm.restoredAtPlaza,newProcess:cold.restoredAtPlaza,reason:'Only module globals retain recovery across instances; no production load/save is called.'};
}
{
 const r=runtime('2v2');r.handleEntityHurtBefore(hit('b1','a1',20),T+3000);r.handleEntityHurtBefore(hit('a1','b2',20),T+3000);r.handleEntityHurtBefore(hit('a2','b2',20),T+3000);const match=r.getMatch('audit');const alive=match.participants.filter(p=>!p.isEliminated&&!p.isDisconnected).map(p=>p.playerId);assert.deepEqual(alive,['b2']);assert.equal(match.outcome,'DRAW');
 evidence.falseTwoVsTwoDraw={remainingFighters:alive,actualOutcome:match.outcome,expectedOutcome:'team_b',reason:'Any recent opposing KO forces DRAW even if it was not the final opposing fighter.'};
}
{
 const r=runtime();r.handleEntityHurtBefore(hit('a','b',20),T+3000);const result=r.handleEntityHurtBefore(hit('b','a',1),T+3000);assert.equal(r.getMatch('audit').state,'GG');assert.equal(result.cancelled,false);
 evidence.postMatchNonlethalDamage={matchState:r.getMatch('audit').state,result:result.action,cancelled:result.cancelled,reason:'50ms simultaneous allowance also admits a nonlethal hit from eliminated fighter during protected GG phase.'};
}
{
 const p=new m.MockPlayer('command-player','CommandPlayer');m.ActionFormData.prototype.show=async()=>({canceled:false,selection:0});await m.handleCombatChatCommand(p,'!arena');assert.ok(p.messagesSent.some(s=>s.includes('Queued')));assert.equal(m.getCombatRuntime().getPlayerActiveMatch(p.id),undefined);
 evidence.fakeArenaQueue={messages:p.messagesSent,hasMatch:false,reason:'Actual chat entry calls menu without onQueue; fallback announces queue without enqueuing, stake debit or match creation.'};
}
{
 let storedDamage=41;let setEquipmentCalls=0;const p=new m.MockPlayer('equipment-player','EquipmentPlayer');p.getComponent=id=>id==='minecraft:equippable'?{getEquipment:slot=>slot==='Head'?{typeId:'minecraft:diamond_helmet',getComponent:()=>({damage:storedDamage})}:undefined,setEquipment:()=>{setEquipmentCalls++;}}:undefined;m.world.getAllPlayers=()=>[p];
 const port=m.createBedrockCombatEnvironmentPort();port.setArmorDurability(p.id,{playerId:p.id,timestamp:T,pieces:[{slot:0,typeId:'minecraft:diamond_helmet',damage:0}]});assert.equal(storedDamage,41);assert.equal(setEquipmentCalls,0);
 evidence.noEquipmentWriteback={storedDamage,setEquipmentCalls,reason:'Port edits returned ItemStack durability but never writes the changed stack into the equipment slot; no native setter or slot commit.'};
}
{
 const r=new CombatRuntime();r.applyCombatTag('wanted','hunter',T);const leaving=r.handlePlayerDisconnect('wanted',T+1);assert.equal(leaving.evidence.pendingGrave,true);assert.equal(leaving.evidence.pendingSettlement,true);const result=r.handlePlayerReconnect('wanted');assert.equal(result.combatLogExecuted,true);assert.equal(r.exportRecoveryState().combatLogEvidences.length,0);
 evidence.droppedUnsettledCombatLog={before:leaving.evidence,afterReconnectFlag:result.combatLogExecuted,evidenceCountAfterReconnect:0,reason:'Reconnect clears pending-grave/payout evidence and reports executed without a grave/native custody/financial settlement consumer.'};
}
writeFileSync(new URL('./REPRODUCTIONS.json',import.meta.url),JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence,null,2));
