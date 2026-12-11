import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CombatRuntime,type CombatPreHurtEvent,type CombatEnvironmentPort} from '../../src/runtime/combat_runtime.js';
import {createMatch,startStaging,startCombat,settleMatch,recordWithdrawal} from '../../src/core/colosseum_engine.js';
import {createInitialStreakState} from '../../src/core/streak_powers.js';
function fixture(team=false,registered=true){
 const positions=new Map<string,{location:{x:number;y:number;z:number};dimension:string}>();
 const env={getPlayerPosition:(id:string)=>positions.get(id)} as CombatEnvironmentPort;
 const rt=new CombatRuntime({arenaNativeDeaths:true,allowEquipmentWear:true,
  arenaBounds:{min:{x:0,y:60,z:0},max:{x:20,y:80,z:20}},plazaSafeBounds:{min:{x:100,y:60,z:100},max:{x:110,y:80,z:110}}},env);
 const people=team?['a','b','c','d']:['a','b'];
 const queued=createMatch({matchId:'native',mode:team?'2v2':'1v1',stakeTier:10,createdAt:100,
  participants:people.map((playerId,i)=>({playerId,team:i%2===0?'team_a':'team_b',initialRating:1000}))});
 if(registered)rt.registerMatch(startCombat(startStaging(queued,200),300));
 for(const id of [...people,'spectator'])positions.set(id,{location:{x:5,y:65,z:5},dimension:'minecraft:overworld'});
 const hit=(target:string,attacker?:string):CombatPreHurtEvent=>({hurtEntityId:target,damage:1000,healthPhase:'POST_DAMAGE',observedHealthAfterDamage:-980,absorptionUnresolved:true,
  damageSource:{damagingEntityId:attacker},hurtLocation:{x:5,y:65,z:5},hurtDimension:'minecraft:overworld',resolutionTick:1,cancel:false});
 return {rt,positions,hit};
}
test('native arena never predicts death from red health, absorption or damage',()=>{
 const {rt,hit}=fixture();const result=rt.handleEntityHurtBefore(hit('a','b'),400);
 assert.equal(result.cancelled,false);assert.equal(result.action,'ARENA_NATIVE_DAMAGE');
 assert.equal(rt.getMatch('native')!.state,'ACTIVE');assert.equal(rt.drainDeferredMutations().length,0);
});
test('confirmed death ends 1v1 once, preserving the vanilla death instead of healing',()=>{
 const {rt}=fixture();assert.equal(rt.handleConfirmedArenaDeath('a',1,400),true);
 rt.handleConfirmedArenaDeath('a',1,400);rt.flushConfirmedArenaDeaths();
 assert.equal(rt.getMatch('native')!.outcome,'team_b');
 assert.equal(rt.drainDeferredMutations().some(value=>value.type==='RESTORE_HEALTH_SATURATION'),false);
 rt.flushConfirmedArenaDeaths();assert.equal(rt.getMatch('native')!.participants.filter(p=>p.isEliminated).length,1);
  assert.equal(rt.pendingArenaResults().length,1);
  rt.tick(6400,false);
  assert.equal(rt.getMatch('native')!.state,'SETTLED');
  assert.equal(rt.pendingArenaResults().length,1,'A dropped financial acknowledgement must not drop the result');
  rt.acknowledgeArenaResult('native');assert.equal(rt.pendingArenaResults().length,0);
});
test('same-tick opposing final deaths are a draw regardless of callback order',()=>{
 for(const order of [['a','b'],['b','a']]){
  const {rt}=fixture();for(const id of order)rt.handleConfirmedArenaDeath(id,1,400);
  rt.flushConfirmedArenaDeaths();assert.equal(rt.getMatch('native')!.outcome,'DRAW');
 }
});
test('2v2 continues after the first death; collecting items cannot restore eligibility',()=>{
 const {rt,hit}=fixture(true);rt.handleConfirmedArenaDeath('a',1,400);rt.flushConfirmedArenaDeaths();
 assert.equal(rt.getMatch('native')!.state,'ACTIVE');
 assert.equal(rt.handleEntityHurtBefore(hit('a','b'),500).cancelled,true);
 assert.equal(rt.handleEntityHurtBefore(hit('b','a'),500).cancelled,true);
 assert.equal(rt.handleEntityHurtBefore(hit('c','b'),500).cancelled,false);
 rt.handleConfirmedArenaDeath('c',2,500);rt.flushConfirmedArenaDeaths();assert.equal(rt.getMatch('native')!.outcome,'team_b');
});
test('spectators, friendly fire and cross-boundary attacks are blocked in both directions',()=>{
 const {rt,positions,hit}=fixture(true);
 for(const [a,b] of [['spectator','a'],['a','spectator'],['a','c']])assert.equal(rt.handleEntityHurtBefore(hit(a,b),400).cancelled,true);
 positions.set('b',{location:{x:30,y:65,z:30},dimension:'minecraft:overworld'});
 assert.equal(rt.handleEntityHurtBefore(hit('a','b'),400).cancelled,true);
 const outside=hit('spectator','a');outside.hurtLocation={x:30,y:65,z:30};assert.equal(rt.handleEntityHurtBefore(outside,400).cancelled,true);
 const unattributed=hit('a');(unattributed.damageSource as any).isProjectile=true;
 assert.equal(rt.handleEntityHurtBefore(unattributed,400).cancelled,true);
});

test('the public Colosseum protection includes seats and entrance, beyond the fighting floor',()=>{
 const rt=new CombatRuntime({arenaNativeDeaths:true,dimension:'minecraft:overworld',
  arenaBounds:{min:{x:5,y:65,z:5},max:{x:20,y:70,z:20}},
  arenaPublicBounds:{min:{x:0,y:60,z:0},max:{x:43,y:87,z:43}},
  plazaSafeBounds:{min:{x:35,y:65,z:18},max:{x:36,y:70,z:23}}});
 assert.equal(rt.classifyZone({x:35.5,y:66,z:20},'minecraft:overworld'),'ARENA');
 assert.equal(rt.classifyZone({x:30,y:75,z:20},'minecraft:overworld'),'ARENA');
 assert.equal(rt.classifyZone({x:50,y:66,z:20},'minecraft:overworld'),'WILDERNESS');
});

test('crowd potion damage is allowed only on live fighters, while attacks/arrows and eliminated targets stay protected',()=>{
 const {rt,hit}=fixture();const magic=hit('a','spectator');(magic.damageSource as any).cause='magic';
 assert.equal(rt.isLiveArenaFighter('a'),true);assert.equal(rt.isLiveArenaFighter('spectator'),false);
 assert.equal(rt.handleEntityHurtBefore(magic,400).cancelled,false);
 for(const cause of ['entityAttack','projectile']){
  const direct=hit('a','spectator');(direct.damageSource as any).cause=cause;
  assert.equal(rt.handleEntityHurtBefore(direct,400).cancelled,true);
 }
 rt.handleConfirmedArenaDeath('a',1,400);
 assert.equal(rt.isLiveArenaFighter('a'),false);assert.equal(rt.handleEntityHurtBefore(magic,401).cancelled,true);
});
test('an inactive public arena has no combat or unsolicited results',()=>{
 const {rt,hit}=fixture(false,false);
 assert.equal(rt.handleEntityHurtBefore(hit('spectator'),500).cancelled,true);
 assert.equal(rt.handleConfirmedArenaDeath('spectator',2,500),false);
});

test('boundary enforcement returns only living fighters to their assigned pit positions without healing',()=>{
 const positions=new Map([['a',{location:{x:100,y:65,z:100},dimension:'minecraft:overworld'}],
  ['b',{location:{x:5,y:65,z:5},dimension:'minecraft:overworld'}],['spectator',{location:{x:100,y:65,z:100},dimension:'minecraft:overworld'}]]);
 const teleports:string[]=[];
 const env={getPlayerPosition:(id:string)=>positions.get(id),isSafeArenaSpawn:()=>true,
  teleportPlayer:(id:string,location:any,dimension:string)=>{positions.set(id,{location,dimension});teleports.push(id);}} as CombatEnvironmentPort;
 const rt=new CombatRuntime({arenaNativeDeaths:true,allowEquipmentWear:true,dimension:'minecraft:overworld',
  arenaBounds:{min:{x:0,y:60,z:0},max:{x:20,y:80,z:20}},
  arenaTeamSpawns:{team_a:[{x:3,y:65,z:3},{x:4,y:65,z:3}],team_b:[{x:15,y:65,z:15},{x:16,y:65,z:15}]}},env);
 const match=createMatch({matchId:'boundary',mode:'1v1',stakeTier:10,createdAt:100,
  participants:[{playerId:'a',team:'team_a',initialRating:1000},{playerId:'b',team:'team_b',initialRating:1000}]});
 rt.registerMatch(startCombat(startStaging(match,200),300));rt.enforceArenaBoundaries();
 assert.deepEqual(teleports,['a']);assert.deepEqual(positions.get('a')!.location,{x:3,y:65,z:3});
 assert.equal(rt.getDeferredQueueLength(),0);assert.deepEqual(positions.get('spectator')!.location,{x:100,y:65,z:100});
 rt.handleConfirmedArenaDeath('a',1,400);positions.get('a')!.location={x:100,y:65,z:100};rt.enforceArenaBoundaries();
 assert.deepEqual(teleports,['a'],'A dead fighter must wait for the actual entrance respawn');
});

test('native invalidation before playerLeave has a bounded window without fencing the remaining team',()=>{
 const {rt,positions}=fixture(true); // Add configured starts so boundary enforcement runs.
 const configured=new CombatRuntime({...rt.config,arenaTeamSpawns:{team_a:[{x:5,y:65,z:5},{x:6,y:65,z:5}],team_b:[{x:7,y:65,z:5},{x:8,y:65,z:5}]}},rt.getEnvironmentPort());
 configured.registerMatch(rt.getMatch('native')!);positions.delete('a');
 assert.doesNotThrow(()=>configured.enforceArenaBoundaries());
 configured.handlePlayerDisconnect('a',400,'departed');
 for(let i=0;i<4;i++)assert.doesNotThrow(()=>configured.enforceArenaBoundaries());
 assert.equal(configured.getMatch('native')!.state,'ACTIVE');
});
test('persistently unreadable fighter positions still fail closed after two boundary checks',()=>{
 const {rt,positions}=fixture();
 const configured=new CombatRuntime({...rt.config,arenaTeamSpawns:{team_a:[{x:5,y:65,z:5},{x:6,y:65,z:5}],team_b:[{x:7,y:65,z:5},{x:8,y:65,z:5}]}},rt.getEnvironmentPort());
 configured.registerMatch(rt.getMatch('native')!);positions.delete('a');
 assert.doesNotThrow(()=>configured.enforceArenaBoundaries());assert.doesNotThrow(()=>configured.enforceArenaBoundaries());
 assert.throws(()=>configured.enforceArenaBoundaries(),/ARENA_FIGHTER_UNAVAILABLE/);
});

test('qualified external wilderness recovery owns one penalty without legacy evidence or early streak reset',()=>{
 const runtime=new CombatRuntime();const initial={...createInitialStreakState('victim','Victim'),currentStreak:7,killStreakBest:7,phoenixAvailable:true};
 runtime.setStreakState('victim',initial);runtime.applyCombatTag('victim','hunter',1000);
 const result=runtime.handlePlayerDisconnect('victim',1001,'session',true);
 assert.equal(result.inArena,false);assert.equal(result.wasCombatTagged,true);
 assert.deepEqual(runtime.getStreakState('victim'),initial);assert.equal(runtime.exportRecoveryState().combatLogEvidences.length,0);
 assert.equal(runtime.isCombatTagged('victim',1002),false);
});

test('a native KO received before disconnect retains the losing fighter’s share of a team win',()=>{
 const {rt}=fixture(true);
 rt.handleConfirmedArenaDeath('a',1,400);
 rt.handlePlayerDisconnect('a',400);
 rt.flushConfirmedArenaDeaths();
 for(const id of ['b','d'])rt.handleConfirmedArenaDeath(id,2,500);
 rt.flushConfirmedArenaDeaths();
 const result=settleMatch(rt.getMatch('native')!,10500).settlement!;
 assert.deepEqual(result.playerSettlements.filter(p=>p.team==='team_a').map(p=>p.payout),[18,18]);
});

test('a failed return for one fighter does not stop the remaining fighters from being returned in the same pass',()=>{
 const spawns={team_a:[{x:3,y:65,z:3},{x:4,y:65,z:3}],team_b:[{x:15,y:65,z:15},{x:16,y:65,z:15}]};
 const outside={x:100,y:65,z:100},positions=new Map<string,{location:{x:number;y:number;z:number};dimension:string}>();
 for(const id of ['a1','b1','a2','b2'])positions.set(id,{location:{x:10,y:65,z:10},dimension:'minecraft:overworld'});
 const teleports:string[]=[];
 const env={getPlayerPosition:(id:string)=>positions.get(id),
  // Fighter a1's assigned start is obstructed; every other start is safe.
  isSafeArenaSpawn:(location:any)=>!(location.x===3&&location.z===3),
  teleportPlayer:(id:string,location:any,dimension:string)=>{positions.set(id,{location,dimension});teleports.push(id);}} as CombatEnvironmentPort;
 const rt=new CombatRuntime({arenaNativeDeaths:true,allowEquipmentWear:true,dimension:'minecraft:overworld',
  arenaBounds:{min:{x:0,y:60,z:0},max:{x:20,y:80,z:20}},arenaTeamSpawns:spawns},env);
 const match=createMatch({matchId:'ranked2v2',mode:'2v2',stakeTier:10,createdAt:100,
  participants:['a1','b1','a2','b2'].map((playerId,i)=>({playerId,team:i%2===0?'team_a':'team_b',initialRating:1000}))});
 rt.registerMatch(startCombat(startStaging(match,200),300));
 assert.equal(rt.getMatch('ranked2v2')!.participants[0].playerId,'a1','The failing fighter must be checked first');
 positions.set('a1',{location:{...outside},dimension:'minecraft:overworld'});
 positions.set('b2',{location:{...outside},dimension:'minecraft:overworld'});
 assert.throws(()=>rt.enforceArenaBoundaries(),/ARENA_RETURN_UNAVAILABLE/,'The first failure still fences the caller');
 assert.deepEqual(teleports,['b2'],'Fighter b2 is still returned after a1 fails');
 assert.deepEqual(positions.get('b2')!.location,spawns.team_b[1]);
 assert.deepEqual(positions.get('a1')!.location,outside,'The obstructed return is not forced');
 // The fault persists on later ticks, and other fighters keep being enforced on each one.
 positions.set('a2',{location:{...outside},dimension:'minecraft:overworld'});
 assert.throws(()=>rt.enforceArenaBoundaries(),/ARENA_RETURN_UNAVAILABLE/);
 assert.deepEqual(teleports,['b2','a2']);assert.deepEqual(positions.get('a2')!.location,spawns.team_a[1]);
 assert.equal(rt.getMatch('ranked2v2')!.state,'ACTIVE');
});

test('a held practice withdrawal does not stop another practice fighter from being withdrawn',()=>{
 const T=1000,positions=new Map<string,{location:{x:number;y:number;z:number};dimension:string}>(),attempts:string[]=[];
 for(const id of ['a','b','c','d'])positions.set(id,{location:{x:10,y:65,z:10},dimension:'minecraft:overworld'});
 let rt!:CombatRuntime;
 const env={getPlayerPosition:(id:string)=>positions.get(id),isSafeArenaSpawn:()=>true,teleportPlayer:()=>{}} as CombatEnvironmentPort;
 rt=new CombatRuntime({arenaNativeDeaths:true,allowEquipmentWear:true,dimension:'minecraft:overworld',
  arenaBounds:{min:{x:0,y:60,z:0},max:{x:20,y:80,z:20}},
  arenaTeamSpawns:{team_a:[{x:3,y:65,z:3},{x:4,y:65,z:3}],team_b:[{x:15,y:65,z:15},{x:16,y:65,z:15}]},
  // The existing transaction rules decide each withdrawal; a busy gateway throws for 'a' only.
  withdrawPractice:(id:string)=>{attempts.push(id);if(id==='a')throw new Error('Financial gateway unavailable or busy');return recordWithdrawal(rt.getMatch('practice')!,id,T+3);}},env);
 const match=createMatch({matchId:'practice',kind:'CASUAL',mode:'2v2',stakeTier:null,createdAt:T,
  participants:['a','b','c','d'].map((playerId,i)=>({playerId,team:i%2===0?'team_a':'team_b',initialRating:1000}))});
 rt.registerMatch(startCombat(startStaging(match,T+1),T+2));
 positions.set('a',{location:{x:100,y:65,z:100},dimension:'minecraft:overworld'});
 positions.set('d',{location:{x:100,y:65,z:100},dimension:'minecraft:overworld'});
 assert.throws(()=>rt.enforceArenaBoundaries(),/Financial gateway unavailable or busy/);
 assert.deepEqual(attempts,['a','d']);
 const after=rt.getMatch('practice')!;
 assert.equal(after.participants.find(p=>p.playerId==='d')!.isWithdrawn,true,'Fighter d is withdrawn despite a held withdrawal for a');
 assert.notEqual(after.participants.find(p=>p.playerId==='a')!.isWithdrawn,true,'The held withdrawal is not bypassed');
});

test('a practice boundary withdrawal that ends the match leaves no stale fighter to withdraw',()=>{
 const T=1000,attempts:string[]=[];
 const env={getPlayerPosition:()=>({location:{x:100,y:65,z:100},dimension:'minecraft:overworld'}),
  isSafeArenaSpawn:()=>true,teleportPlayer:()=>{}} as CombatEnvironmentPort;
 const rt=new CombatRuntime({arenaNativeDeaths:true,allowEquipmentWear:true,dimension:'minecraft:overworld',
  arenaBounds:{min:{x:0,y:60,z:0},max:{x:20,y:80,z:20}},
  arenaTeamSpawns:{team_a:[{x:3,y:65,z:3}],team_b:[{x:15,y:65,z:15}]},
  withdrawPractice:(id:string)=>{attempts.push(id);return recordWithdrawal(rt.getMatch('practice-ended')!,id,T+3);}},env);
 const match=createMatch({matchId:'practice-ended',kind:'CASUAL',mode:'1v1',stakeTier:null,createdAt:T,
  participants:[{playerId:'a',team:'team_a',initialRating:1000},{playerId:'b',team:'team_b',initialRating:1000}]});
 rt.registerMatch(startCombat(startStaging(match,T+1),T+2));
 assert.doesNotThrow(()=>rt.enforceArenaBoundaries());
 assert.deepEqual(attempts,['a']);
 assert.equal(rt.getMatch('practice-ended')!.state,'GG');
});
