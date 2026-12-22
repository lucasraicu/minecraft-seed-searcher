import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ARENA_PROFILE} from '../../src/runtime/arena_profile.js';
import {arenaPlacementGeometry,arenaPoint,type ArenaRotation} from '../../src/runtime/arena_geometry.js';
import {classifyCombatZone,CombatRuntime,isInsideBoundingBox,type CombatEnvironmentPort} from '../../src/runtime/combat_runtime.js';
import {createMatch} from '../../src/core/colosseum_engine.js';
const origin={x:100,y:60,z:-200};
function geometry(rotation:ArenaRotation=0){return arenaPlacementGeometry({version:1,dimension:'minecraft:overworld',origin,rotation,sourceSha256:ARENA_PROFILE.sourceSha256});}
for(const rotation of [0,90,180,270] as const)test(`source-derived arena rotation${rotation} protects public entry separately from the fighting floor`,()=>{
 const zone={...geometry(rotation),dimension:'minecraft:overworld',combatTagDurationMs:10000,ggDurationMs:6000,maxMatchDurationMs:300000};
 assert.equal(classifyCombatZone(zone.safePlazaSpawn,zone.dimension,zone),'ARENA');assert.deepEqual(zone.safePlazaSpawn,zone.arenaSpectatorSpawn);
 for(const point of [...zone.arenaTeamSpawns!.team_a,...zone.arenaTeamSpawns!.team_b])assert.equal(classifyCombatZone(point,zone.dimension,zone),'ARENA');
 for(const [z,min,max] of ARENA_PROFILE.floorRows)for(let x=min;x<=max;x++)assert.equal(classifyCombatZone(arenaPoint(origin,rotation,{x:x+.5,y:6,z:z+.5}),zone.dimension,zone),'ARENA');
 const airborne={...zone.arenaTeamSpawns!.team_a[0],y:origin.y+15};
 assert.equal(zone.arenaFloorSections!.some(section=>isInsideBoundingBox(airborne,section)),true,'Ordinary vertical movement inside the pit must not trigger a return');
 assert.equal(isInsideBoundingBox(zone.safePlazaSpawn,zone.arenaBounds),false);
 const spectator=arenaPoint(origin,rotation,{x:8.5,y:6,z:7.5});
 assert.equal(classifyCombatZone(spectator,zone.dimension,zone),'ARENA');
 assert.equal(zone.arenaFloorSections!.some(section=>isInsideBoundingBox(spectator,section)),false);
});
test('arena placement rejects changed source hashes, fractional origins and invalid rotations',()=>{
 const base={version:1 as const,origin,dimension:'minecraft:overworld',rotation:0 as const,sourceSha256:ARENA_PROFILE.sourceSha256};
 assert.throws(()=>arenaPlacementGeometry({...base,sourceSha256:'unreviewed'}));
 assert.throws(()=>arenaPlacementGeometry({...base,origin:{...origin,x:1.25}}));
 assert.throws(()=>arenaPlacementGeometry({...base,rotation:45 as ArenaRotation}));
});
function match(){return createMatch({matchId:'arena-spawns',mode:'1v1',stakeTier:5,participants:[{playerId:'alice',displayName:'Alice',team:'team_a',elo:1000},{playerId:'bob',displayName:'Bob',team:'team_b',elo:1000}],createdAt:1000} as any);}
function environment(){
 const positions=new Map<string,{location:{x:number;y:number;z:number};dimension:string}>(),calls:string[]=[];
 const env={isArenaCustodyQualified:()=>true,getPlayerHealth:()=>({currentValue:20,effectiveMax:20}),isSafeArenaSpawn:()=>true,
  getPlayerPosition:(id:string)=>positions.get(id),teleportPlayer:(id:string,location:any,dimension:string)=>{calls.push(id);positions.set(id,{location,dimension});},
  applyEffect:()=>{},removeEffect:()=>{}} as unknown as CombatEnvironmentPort;
 return {env,positions,calls};
}
test('staging moves every fighter to a reviewed start before combat can begin',()=>{
 const f=environment(),rt=new CombatRuntime({...geometry(),allowEquipmentWear:true} as any,f.env),m=match();rt.registerMatch(m);
 rt.startStagingMatch(m.matchId,1001);assert.deepEqual(f.calls,['alice','bob']);
 assert.deepEqual(f.positions.get('alice')!.location,geometry().arenaTeamSpawns!.team_a[0]);
 assert.equal(rt.startCombatMatch(m.matchId,1002).state,'ACTIVE');
});
test('an obstructed spawn rejects all staging before any fighter teleport',()=>{
 const f=environment();f.env.isSafeArenaSpawn=()=>false;
 const rt=new CombatRuntime({...geometry(),allowEquipmentWear:true} as any,f.env),m=match();rt.registerMatch(m);
 assert.throws(()=>rt.startStagingMatch(m.matchId,1001),/obstructed/);assert.equal(f.calls.length,0);assert.equal(rt.getMatch(m.matchId)!.state,'QUEUED');
});
test('unverified partial teleports stay in staging and cancellation queues return to the entryway',()=>{
 const f=environment();f.env.getPlayerPosition=()=>undefined;
 const rt=new CombatRuntime({...geometry(),allowEquipmentWear:true} as any,f.env),m=match();rt.registerMatch(m);
 assert.throws(()=>rt.startStagingMatch(m.matchId,1001),/could not be verified/);assert.equal(rt.getMatch(m.matchId)!.state,'STAGING');
 const cancelled=rt.cancelStagingMatch(m.matchId,'teleport failed',1002);assert.equal(cancelled.state,'CANCELLED');
 rt.processDeferredMutations();assert.deepEqual(f.positions.get('alice')!.location,geometry().safePlazaSpawn);assert.deepEqual(f.positions.get('bob')!.location,geometry().safePlazaSpawn);
});
test('qualified post-damage health avoids false knockouts on nonfatal damage while rejecting missing observations',()=>{
 const f=environment(),rt=new CombatRuntime({...geometry(),allowEquipmentWear:true} as any,f.env),m=match();rt.registerMatch(m);rt.startStagingMatch(m.matchId,1001);rt.startCombatMatch(m.matchId,1002);
 const event={hurtEntityId:'alice',hurtLocation:geometry().arenaTeamSpawns!.team_a[0],hurtDimension:'minecraft:overworld',damage:11,damageSource:{cause:'entityAttack',damagingEntityId:'bob'},healthPhase:'POST_DAMAGE' as const,observedHealthAfterDamage:9,resolutionTick:1,cancel:false};
 assert.equal(rt.handleEntityHurtBefore(event,1003).action,'ARENA_NON_LETHAL');assert.equal(rt.getMatch(m.matchId)!.state,'ACTIVE');assert.equal(event.cancel,false);
 assert.throws(()=>rt.handleEntityHurtBefore({...event,observedHealthAfterDamage:undefined},1004),/health is unavailable/);
 assert.throws(()=>rt.handleEntityHurtBefore({...event,damage:25,observedHealthAfterDamage:-5,absorptionUnresolved:true},1004),/absorption must be resolved/);
 assert.equal(rt.getMatch(m.matchId)!.state,'ACTIVE'); // Unknown shield state cannot invent a knockout.
 const lethal={...event,damage:30,observedHealthAfterDamage:-10,resolutionTick:2};assert.equal(rt.handleEntityHurtBefore(lethal,1005).cancelled,true);assert.equal(rt.getMatch(m.matchId)!.state,'GG');
});
