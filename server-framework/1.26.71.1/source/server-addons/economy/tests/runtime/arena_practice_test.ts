import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CombatRuntime,type CombatEnvironmentPort,type CombatPreHurtEvent} from '../../src/runtime/combat_runtime.js';
import {createMatch,startStaging,startCombat,recordWithdrawal,type ColosseumMatch,type MatchTeam} from '../../src/core/colosseum_engine.js';
const T=1000;
function fixture(ffa=false){
 const positions=new Map<string,{location:{x:number;y:number;z:number};dimension:string}>(),departures:Array<{id:string;reason:string}>=[];
 const env={getPlayerPosition:(id:string)=>positions.get(id)} as CombatEnvironmentPort;
 let rt:CombatRuntime;
 rt=new CombatRuntime({arenaNativeDeaths:true,allowEquipmentWear:true,arenaBounds:{min:{x:0,y:60,z:0},max:{x:20,y:80,z:20}},plazaSafeBounds:{min:{x:100,y:60,z:100},max:{x:110,y:80,z:110}},
  arenaTeamSpawns:{team_a:[{x:5,y:65,z:5},{x:6,y:65,z:5}],team_b:[{x:7,y:65,z:5},{x:8,y:65,z:5}]},
  withdrawPractice:(id,reason)=>{departures.push({id,reason});return recordWithdrawal(rt.getMatch('practice')!,id,ffa?T+30001:T+3);}},env);
 const participants=Array.from({length:ffa?8:4},(_,i)=>({playerId:`p${i}`,team:(ffa?`ffa_${i}`:i<2?'team_a':'team_b') as MatchTeam}));
 const match=createMatch(ffa?{matchId:'practice',kind:'FFA',mode:'ffa',stakeTier:null,participants,createdAt:T}:{matchId:'practice',kind:'CASUAL',mode:'2v2',stakeTier:null,participants,createdAt:T});
 rt.registerMatch(startCombat(startStaging(match,T+1),ffa?T+30000:T+2));
 for(const p of participants)positions.set(p.playerId,{dimension:'minecraft:overworld',location:{x:5,y:65,z:5}});
 const hit=(target:string,attacker:string):CombatPreHurtEvent=>({hurtEntityId:target,damage:1000,healthPhase:'POST_DAMAGE',observedHealthAfterDamage:-980,absorptionUnresolved:true,
  damageSource:{damagingEntityId:attacker},hurtLocation:{x:5,y:65,z:5},hurtDimension:'minecraft:overworld',resolutionTick:1,cancel:false});
 return {rt,positions,departures,hit};
}
test('casual boundary exit publishes withdrawal instead of dragging the fighter back, healing or creating a legacy combat-log punishment',()=>{
 const f=fixture();f.positions.set('p0',{dimension:'minecraft:overworld',location:{x:100,y:65,z:100}});f.rt.enforceArenaBoundaries();
 assert.deepEqual(f.departures,[{id:'p0',reason:'BOUNDARY'}]);assert.equal(f.rt.getMatch('practice')!.participants[0].isWithdrawn,true);assert.equal(f.rt.getMatch('practice')!.state,'ACTIVE');
 assert.equal(f.rt.handleEntityHurtBefore(f.hit('p0','p2'),T+4).cancelled,true);assert.equal(f.rt.handleEntityHurtBefore(f.hit('p1','p2'),T+4).cancelled,false);
 assert.equal(f.rt.drainDeferredMutations().length,0);assert.equal(f.rt.exportRecoveryState().combatLogEvidences.length,0);
});
test('casual disconnect uses a durable withdrawal callback while the teammate continues, with no native death or legacy restoration',()=>{
 const f=fixture();const result=f.rt.handlePlayerDisconnect('p0',T+3,'session');assert.equal(result.inArena,true);assert.deepEqual(f.departures,[{id:'p0',reason:'DISCONNECT'}]);
 assert.equal(result.match!.state,'ACTIVE');assert.equal(f.rt.getMatch('practice')!.participants[1].isEliminated,false);assert.equal(f.rt.drainDeferredMutations().length,0);
 f.rt.handlePlayerDisconnect('p0',T+4,'again');assert.equal(f.departures.length,1);
});
test('FFA uses actual same-tick native deaths and free settlement, never the raw health/absorption prediction branch',()=>{
 const f=fixture(true);assert.equal(f.rt.handleEntityHurtBefore(f.hit('p0','p1'),T+30001).cancelled,false);assert.equal(f.rt.getMatch('practice')!.participants[0].isEliminated,false);
 for(let i=0;i<7;i++)f.rt.handleConfirmedArenaDeath(`p${i}`,2,T+30002);f.rt.flushConfirmedArenaDeaths();
 assert.equal(f.rt.getMatch('practice')!.outcome,'ffa_7');assert.equal(f.rt.drainDeferredMutations().some(e=>e.type==='RESTORE_HEALTH_SATURATION'),false);
 f.rt.tick(T+36002,false);const settled=f.rt.getMatch('practice')!;assert.equal(settled.settlement!.totalPot,0);assert.equal(settled.settlement!.playerSettlements.every(p=>p.ratingDelta===0),true);
 assert.equal(f.rt.drainDeferredMutations().some(e=>e.type==='TELEPORT'||e.type==='RESTORE_HEALTH_SATURATION'),false,'The saved native return journal owns the winner exit');
});
test('new practice formats refuse registration on the legacy predicted-knockout runtime',()=>{
 const f=fixture(),match=f.rt.getMatch('practice')!;assert.throws(()=>new CombatRuntime().registerMatch(match),/rejected predicted-knockout/);
});
