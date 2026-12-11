import test from 'node:test';
import assert from 'node:assert/strict';
import {claimCombatDenied,combatPlayer} from '../vendor/landclaim/scripts/combat-policy.js';
import {
  CIVIC_ARENA_COMBAT_EVENT,
  MAX_CIVIC_ARENA_LEASE_TICKS,
  getCivicArenaCombatLease,
  handleCivicArenaCombatEvent,
  isCivicArenaCombatAuthorized,
  resetCivicArenaCombat,
} from '../vendor/landclaim/scripts/civic-arena-combat.js';
const player=(x,dimension='minecraft:overworld')=>({typeId:'minecraft:player',location:{x,y:70,z:0},dimension:{id:dimension}});
const claimAt=(location,dimension)=>location.x<10&&['minecraft:overworld','minecraft:nether','minecraft:the_end'].includes(dimension)?{flags:{pvp:false}}:undefined;
test('private claim PvP protection is bilateral in all three dimensions, independent of accepted bounty status',()=>{
  for(const dimension of ['minecraft:overworld','minecraft:nether','minecraft:the_end']){
    const inside=player(0,dimension),outside=player(20,dimension);
    assert.equal(claimCombatDenied(outside,{damagingEntity:inside,cause:'entityAttack'},true,claimAt),true);
    assert.equal(claimCombatDenied(inside,{damagingEntity:outside,cause:'entityAttack'},true,claimAt),true);
    assert.equal(claimCombatDenied(outside,{damagingEntity:player(30,dimension),cause:'entityAttack'},true,claimAt),false);
  }
});
test('projectile owner location is checked and unrelated native nonplayer damage does not acquire player permissions',()=>{
  const owner=player(0),victim=player(20),projectile={getComponent:()=>({owner})};
  assert.equal(combatPlayer({damagingProjectile:projectile}),owner);
  assert.equal(combatPlayer({damagingEntity:projectile}),owner);
  assert.equal(claimCombatDenied(victim,{damagingProjectile:projectile,cause:'projectile'},true,claimAt),true);
  assert.equal(claimCombatDenied(player(0),{damagingEntity:{typeId:'minecraft:zombie'},cause:'entityAttack'},true,claimAt),false);
});
test('unattributed harmful magic cannot damage a protected claim player, and unavailable claim storage closes PvP everywhere',()=>{
  assert.equal(claimCombatDenied(player(0),{cause:'magic'},true,claimAt),true);
  assert.equal(claimCombatDenied(player(20),{cause:'magic'},true,claimAt),false);
  for(const dimension of ['minecraft:overworld','minecraft:nether','minecraft:the_end'])assert.equal(claimCombatDenied(player(20,dimension),{damagingEntity:player(30,dimension)},false,claimAt),true);
  assert.equal(claimCombatDenied(player(20),{cause:'fall'},false,claimAt),false);
});
test('baseline: enclosing civic:town + civic:arena claims veto active pit melee, arrows, and spectator potions without bridge lease',()=>{
  const town={id:'civic:town',owner:'Server',name:'Central Town',dimension:'minecraft:overworld',min:{x:-100,z:-100},max:{x:100,z:100},baseY:-29,flags:{interact:true,tnt:false,pvp:false},civicManaged:true,civicKind:'town'};
  const arena={id:'civic:arena',owner:'Server',name:'Colosseum',dimension:'minecraft:overworld',min:{x:0,z:0},max:{x:42,z:42},baseY:35,flags:{interact:true,tnt:false,pvp:false},civicManaged:true,civicKind:'arena'};
  const claims=[town,arena];
  const nestedClaimAt=(loc,dim)=>claims.filter(c=>c.dimension===dim&&loc.x>=c.min.x&&loc.x<=c.max.x&&loc.z>=c.min.z&&loc.z<=c.max.z&&loc.y>=c.baseY-35)
    .sort((a,b)=>(a.max.x-a.min.x+1)*(a.max.z-a.min.z+1)-(b.max.x-b.min.x+1)*(b.max.z-b.min.z+1))[0];
  const fighterA={id:'pA',typeId:'minecraft:player',isValid:true,location:{x:20,y:5,z:15},dimension:{id:'minecraft:overworld'}};
  const fighterB={id:'pB',typeId:'minecraft:player',isValid:true,location:{x:22,y:5,z:25},dimension:{id:'minecraft:overworld'}};
  const arrow={getComponent:()=>({owner:fighterA})};
  const spectator={id:'spec',typeId:'minecraft:player',isValid:true,location:{x:5,y:8,z:20},dimension:{id:'minecraft:overworld'}};
  // Without bridge authorization, Land Claim vetoes melee, arrows, spectator potion, and unattributed magic.
  assert.equal(claimCombatDenied(fighterB,{damagingEntity:fighterA,cause:'entityAttack'},true,nestedClaimAt),true);
  assert.equal(claimCombatDenied(fighterB,{damagingProjectile:arrow,cause:'projectile'},true,nestedClaimAt),true);
  assert.equal(claimCombatDenied(fighterB,{damagingEntity:spectator,cause:'magic'},true,nestedClaimAt),true);
  assert.equal(claimCombatDenied(fighterB,{cause:'magic'},true,nestedClaimAt),true);
});


function makeArenaFixture(){
  const town={id:'civic:town',owner:'Server',name:'Central Town',dimension:'minecraft:overworld',min:{x:-100,z:-100},max:{x:100,z:100},baseY:-29,flags:{interact:true,tnt:false,pvp:false},civicManaged:true,civicKind:'town'};
  const arena={id:'civic:arena',owner:'Server',name:'Colosseum',dimension:'minecraft:overworld',min:{x:0,z:0},max:{x:42,z:42},baseY:35,flags:{interact:true,tnt:false,pvp:false},civicManaged:true,civicKind:'arena'};
  const privateBase={id:101,baseId:'base_1',owner:'PlayerOne',name:'Base',dimension:'minecraft:overworld',min:{x:200,z:200},max:{x:220,z:220},baseY:64,flags:{interact:true,tnt:false,pvp:false}};
  const claims=[town,arena,privateBase];
  const nestedClaimAt=(loc,dim)=>claims.filter(c=>c.dimension===dim&&loc.x>=c.min.x&&loc.x<=c.max.x&&loc.z>=c.min.z&&loc.z<=c.max.z&&loc.y>=c.baseY-35)
    .sort((a,b)=>(a.max.x-a.min.x+1)*(a.max.z-a.min.z+1)-(b.max.x-b.min.x+1)*(b.max.z-b.min.z+1))[0];
  const fighterA={id:'pA',typeId:'minecraft:player',isValid:true,location:{x:20,y:5,z:15},dimension:{id:'minecraft:overworld'}};
  const fighterA2={id:'pA2',typeId:'minecraft:player',isValid:true,location:{x:21,y:5,z:16},dimension:{id:'minecraft:overworld'}};
  const fighterB={id:'pB',typeId:'minecraft:player',isValid:true,location:{x:22,y:5,z:25},dimension:{id:'minecraft:overworld'}};
  const spectator={id:'spec',typeId:'minecraft:player',isValid:true,location:{x:-20,y:5,z:20},dimension:{id:'minecraft:overworld'}};
  const activePayload={
    version:1,
    action:'ACTIVE',
    sessionId:'sess_1',
    matchId:'arena_1',
    tick:100,
    expiresTick:140,
    dimension:'minecraft:overworld',
    bounds:[8,3,7,35,23,34],
    sections:[[10,12,32,29]],
    fighters:[['pA','team_a'],['pA2','team_a'],['pB','team_b']],
  };
  return {town,arena,privateBase,claims,nestedClaimAt,fighterA,fighterA2,fighterB,spectator,activePayload};
}

test('registered town fail-before/pass-after: active pit lease permits opposing melee, attributed arrows, and pit harmful potions including self/teammates/spectators',()=>{
  resetCivicArenaCombat();
  try{
    const {claims,nestedClaimAt,fighterA,fighterA2,fighterB,spectator,activePayload}=makeArenaFixture();
    const arrow={typeId:'minecraft:arrow',getComponent:id=>id==='minecraft:projectile'?{owner:fighterA}:undefined};
    const splashPotion={typeId:'minecraft:splash_potion',getComponent:id=>id==='minecraft:projectile'?{owner:spectator}:undefined};
    const lingeringPotion={typeId:'minecraft:lingering_potion',getComponent:id=>id==='minecraft:projectile'?{owner:spectator}:undefined};
    const splashPotionFromA2={typeId:'minecraft:splash_potion',getComponent:id=>id==='minecraft:projectile'?{owner:fighterA2}:undefined};
    const lingeringPotionFromA2={typeId:'minecraft:lingering_potion',getComponent:id=>id==='minecraft:projectile'?{owner:fighterA2}:undefined};
    const splashPotionFromA={typeId:'minecraft:splash_potion',getComponent:id=>id==='minecraft:projectile'?{owner:fighterA}:undefined};
    const lingeringPotionFromA={typeId:'minecraft:lingering_potion',getComponent:id=>id==='minecraft:projectile'?{owner:fighterA}:undefined};

    // Fail-before without active bridge lease.
    assert.equal(claimCombatDenied(fighterB,{damagingEntity:fighterA,cause:'entityAttack'},true,nestedClaimAt,{currentTick:100,claims}),true);
    assert.equal(claimCombatDenied(fighterB,{damagingProjectile:arrow,cause:'projectile'},true,nestedClaimAt,{currentTick:100,claims}),true);
    assert.equal(claimCombatDenied(fighterB,{damagingEntity:spectator,cause:'magic'},true,nestedClaimAt,{currentTick:100,claims}),true);
    assert.equal(claimCombatDenied(fighterA,{damagingEntity:fighterA2,cause:'magic'},true,nestedClaimAt,{currentTick:100,claims}),true);
    assert.equal(claimCombatDenied(fighterA,{damagingEntity:fighterA,cause:'magic'},true,nestedClaimAt,{currentTick:100,claims}),true);

    const accepted=handleCivicArenaCombatEvent({
      id:CIVIC_ARENA_COMBAT_EVENT,
      sourceType:'Server',
      message:JSON.stringify(activePayload),
    },100,claims,true);
    assert.equal(accepted,true);
    assert.ok(getCivicArenaCombatLease());

    // Pass-after: opposing ACTIVE pit fighters pass melee & attributed arrows, and active pit fighters pass harmful potions from opponents, spectators, teammates, self, and unattributed magic.
    assert.equal(claimCombatDenied(fighterB,{damagingEntity:fighterA,cause:'entityAttack'},true,nestedClaimAt,{currentTick:110,claims}),false);
    assert.equal(claimCombatDenied(fighterB,{damagingProjectile:arrow,damagingEntity:arrow,cause:'projectile'},true,nestedClaimAt,{currentTick:110,claims}),false);
    assert.equal(claimCombatDenied(fighterB,{damagingEntity:arrow,cause:'projectile'},true,nestedClaimAt,{currentTick:110,claims}),false);
    assert.equal(claimCombatDenied(fighterB,{damagingEntity:spectator,cause:'magic'},true,nestedClaimAt,{currentTick:110,claims}),false);
    assert.equal(claimCombatDenied(fighterB,{damagingProjectile:splashPotion,cause:'magic'},true,nestedClaimAt,{currentTick:110,claims}),false);
    assert.equal(claimCombatDenied(fighterB,{damagingProjectile:lingeringPotion,cause:'magic'},true,nestedClaimAt,{currentTick:110,claims}),false);
    assert.equal(claimCombatDenied(fighterA,{damagingEntity:fighterA2,cause:'magic'},true,nestedClaimAt,{currentTick:110,claims}),false);
    assert.equal(claimCombatDenied(fighterA,{damagingProjectile:splashPotionFromA2,cause:'magic'},true,nestedClaimAt,{currentTick:110,claims}),false);
    assert.equal(claimCombatDenied(fighterA,{damagingProjectile:lingeringPotionFromA2,cause:'magic'},true,nestedClaimAt,{currentTick:110,claims}),false);
    assert.equal(claimCombatDenied(fighterA,{damagingEntity:fighterA,cause:'magic'},true,nestedClaimAt,{currentTick:110,claims}),false);
    assert.equal(claimCombatDenied(fighterA,{damagingProjectile:splashPotionFromA,cause:'magic'},true,nestedClaimAt,{currentTick:110,claims}),false);
    assert.equal(claimCombatDenied(fighterA,{damagingProjectile:lingeringPotionFromA,cause:'magic'},true,nestedClaimAt,{currentTick:110,claims}),false);
    assert.equal(claimCombatDenied(fighterB,{cause:'magic'},true,nestedClaimAt,{currentTick:110,claims}),false);
  }finally{
    resetCivicArenaCombat();
  }
});

test('civic arena bridge enforces Server provenance, replay-safe bounded ticks, pit bounds, roster rules, and private/base protection',()=>{
  resetCivicArenaCombat();
  try{
    const {town,arena,privateBase,claims,nestedClaimAt,fighterA,fighterA2,fighterB,spectator,activePayload}=makeArenaFixture();
    const serverEv=payload=>({id:CIVIC_ARENA_COMBAT_EVENT,sourceType:'Server',message:JSON.stringify(payload)});

    // Untrusted scriptevent sources, excessive TTL, future tick, and unready storage fail closed.
    assert.equal(handleCivicArenaCombatEvent({id:CIVIC_ARENA_COMBAT_EVENT,sourceType:'Entity',message:JSON.stringify(activePayload)},100,claims,true),false);
    assert.equal(handleCivicArenaCombatEvent({id:CIVIC_ARENA_COMBAT_EVENT,sourceType:'Server',sourceEntity:fighterA,message:JSON.stringify(activePayload)},100,claims,true),false);
    assert.equal(handleCivicArenaCombatEvent({id:CIVIC_ARENA_COMBAT_EVENT,sourceType:'Server',sourceBlock:{},message:JSON.stringify(activePayload)},100,claims,true),false);
    assert.equal(handleCivicArenaCombatEvent(serverEv({...activePayload,expiresTick:100+MAX_CIVIC_ARENA_LEASE_TICKS+1}),100,claims,true),false);
    assert.equal(handleCivicArenaCombatEvent(serverEv({...activePayload,tick:101,expiresTick:120}),100,claims,true),false);
    assert.equal(handleCivicArenaCombatEvent(serverEv(activePayload),100,claims,false),false);
    assert.equal(handleCivicArenaCombatEvent(serverEv(activePayload),100,[town],true),false);
    assert.equal(handleCivicArenaCombatEvent(serverEv(activePayload),100,[town,{...arena,owner:'Player'}],true),false);
    assert.equal(handleCivicArenaCombatEvent(serverEv(activePayload),100,[town,{...arena,flags:{pvp:true}}],true),false);
    assert.equal(getCivicArenaCombatLease(),null);

    assert.equal(handleCivicArenaCombatEvent(serverEv(activePayload),105,claims,true),true);
    // Monotonic tick check per session rejects stale replay.
    assert.equal(handleCivicArenaCombatEvent(serverEv({...activePayload,tick:99,expiresTick:130}),105,claims,true),false);

    // Teammate direct melee/arrow, spectator direct attack, missing/invalid arrow attribution, bleachers/town, and non-potion magic fail closed.
    const teammateArrow={typeId:'minecraft:arrow',getComponent:id=>id==='minecraft:projectile'?{owner:fighterA2}:undefined};
    assert.equal(claimCombatDenied(fighterA,{damagingEntity:fighterA2,cause:'entityAttack'},true,nestedClaimAt,{currentTick:110,claims}),true);
    assert.equal(claimCombatDenied(fighterA,{damagingProjectile:teammateArrow,cause:'projectile'},true,nestedClaimAt,{currentTick:110,claims}),true);
    assert.equal(claimCombatDenied(fighterB,{damagingEntity:spectator,cause:'entityAttack'},true,nestedClaimAt,{currentTick:110,claims}),true);
    const specArrow={typeId:'minecraft:arrow',getComponent:id=>id==='minecraft:projectile'?{owner:spectator}:undefined};
    const unownedArrow={typeId:'minecraft:arrow',getComponent:()=>undefined};
    const zombieArrow={typeId:'minecraft:arrow',getComponent:id=>id==='minecraft:projectile'?{owner:{typeId:'minecraft:zombie'}}:undefined};
    const invalidPlayerArrow={typeId:'minecraft:arrow',getComponent:id=>id==='minecraft:projectile'?{owner:{...fighterA,isValid:false}}:undefined};
    const fakeMagicArrow={typeId:'minecraft:arrow',getComponent:id=>id==='minecraft:projectile'?{owner:spectator}:undefined};
    assert.equal(claimCombatDenied(fighterB,{damagingProjectile:specArrow,cause:'projectile'},true,nestedClaimAt,{currentTick:110,claims}),true);
    assert.equal(isCivicArenaCombatAuthorized({victim:fighterB,attacker:undefined,source:{damagingProjectile:unownedArrow,cause:'projectile'},storageReady:true,getClaimAt:nestedClaimAt,currentTick:110,claims}),false);
    assert.equal(isCivicArenaCombatAuthorized({victim:fighterB,attacker:undefined,source:{damagingProjectile:zombieArrow,cause:'projectile'},storageReady:true,getClaimAt:nestedClaimAt,currentTick:110,claims}),false);
    assert.equal(claimCombatDenied(fighterB,{damagingProjectile:invalidPlayerArrow,cause:'projectile'},true,nestedClaimAt,{currentTick:110,claims}),true);
    assert.equal(claimCombatDenied(fighterB,{damagingProjectile:fakeMagicArrow,cause:'magic'},true,nestedClaimAt,{currentTick:110,claims}),true);
    assert.equal(claimCombatDenied(spectator,{damagingEntity:fighterA,cause:'magic'},true,nestedClaimAt,{currentTick:110,claims}),true);

    // Bleachers inside civic:arena but outside pit sections/bounds fail closed; town outside arena fails closed.
    const fighterInBleachers={...fighterB,location:{x:2,y:8,z:2}};
    assert.equal(claimCombatDenied(fighterInBleachers,{damagingEntity:fighterA,cause:'entityAttack'},true,nestedClaimAt,{currentTick:110,claims}),true);
    const fighterInTown={...fighterB,location:{x:-20,y:5,z:-20}};
    assert.equal(claimCombatDenied(fighterInTown,{damagingEntity:fighterA,cause:'entityAttack'},true,nestedClaimAt,{currentTick:110,claims}),true);

    // Private/base restrictions remain intact (both direct attacks and potion throw from private base).
    const baseSpectator={...spectator,location:{x:210,y:65,z:210}};
    const baseVictim={id:'pBase',typeId:'minecraft:player',isValid:true,location:{x:210,y:65,z:212},dimension:{id:'minecraft:overworld'}};
    assert.equal(claimCombatDenied(fighterB,{damagingEntity:baseSpectator,cause:'magic'},true,nestedClaimAt,{currentTick:110,claims}),true);
    assert.equal(claimCombatDenied(baseVictim,{damagingEntity:baseSpectator,cause:'entityAttack'},true,nestedClaimAt,{currentTick:110,claims}),true);
    assert.ok(privateBase);

    // Expired tick and storage unavailability fail closed.
    assert.equal(claimCombatDenied(fighterB,{damagingEntity:fighterA,cause:'entityAttack'},true,nestedClaimAt,{currentTick:141,claims}),true);
    assert.equal(claimCombatDenied(fighterB,{damagingEntity:fighterA,cause:'entityAttack'},false,nestedClaimAt,{currentTick:110,claims}),true);

    // CLEAR revokes active authorization immediately.
    assert.equal(handleCivicArenaCombatEvent(serverEv({version:1,action:'CLEAR',sessionId:'sess_1',matchId:'arena_1',tick:115}),115,claims,true),true);
    assert.equal(getCivicArenaCombatLease(),null);
    assert.equal(claimCombatDenied(fighterB,{damagingEntity:fighterA,cause:'entityAttack'},true,nestedClaimAt,{currentTick:115,claims}),true);
  }finally{
    resetCivicArenaCombat();
  }
});

test('CLEAR replay protection rejects late stale ACTIVE packets without blocking legitimate new phases',()=>{
  resetCivicArenaCombat();
  try{
    const {claims,nestedClaimAt,fighterA,fighterB,activePayload}=makeArenaFixture();
    const serverEv=payload=>({id:CIVIC_ARENA_COMBAT_EVENT,sourceType:'Server',message:JSON.stringify(payload)});

    // Startup fails closed before any ACTIVE lease.
    assert.equal(getCivicArenaCombatLease(),null);
    assert.equal(claimCombatDenied(fighterB,{damagingEntity:fighterA,cause:'entityAttack'},true,nestedClaimAt,{currentTick:100,claims}),true);

    // Publish ACTIVE at tick 100, then CLEAR at tick 115.
    assert.equal(handleCivicArenaCombatEvent(serverEv(activePayload),100,claims,true),true);
    assert.equal(handleCivicArenaCombatEvent(serverEv({version:1,action:'CLEAR',sessionId:'sess_1',matchId:'arena_1',tick:115}),115,claims,true),true);
    assert.equal(getCivicArenaCombatLease(),null);

    // Late stale ACTIVE from before CLEAR (tick 110 < 115) and same-tick same-match (tick 115) must be rejected.
    assert.equal(handleCivicArenaCombatEvent(serverEv({...activePayload,tick:110,expiresTick:150}),116,claims,true),false);
    assert.equal(handleCivicArenaCombatEvent(serverEv({...activePayload,tick:115,expiresTick:155}),116,claims,true),false);
    assert.equal(getCivicArenaCombatLease(),null);
    assert.equal(claimCombatDenied(fighterB,{damagingEntity:fighterA,cause:'entityAttack'},true,nestedClaimAt,{currentTick:116,claims}),true);

    // Unconditional CLEAR at tick 117 blocks same-tick ACTIVE even for another matchId.
    assert.equal(handleCivicArenaCombatEvent(serverEv({version:1,action:'CLEAR',sessionId:'sess_1',tick:117}),117,claims,true),true);
    assert.equal(handleCivicArenaCombatEvent(serverEv({...activePayload,matchId:'arena_2',tick:117,expiresTick:157}),117,claims,true),false);

    // Legitimate new phase at a later tick (> 117) succeeds and retains short expiry + stale CLEAR rejection.
    assert.equal(handleCivicArenaCombatEvent(serverEv({...activePayload,matchId:'arena_2',tick:118,expiresTick:158}),118,claims,true),true);
    assert.equal(getCivicArenaCombatLease().matchId,'arena_2');
    assert.equal(handleCivicArenaCombatEvent(serverEv({version:1,action:'CLEAR',sessionId:'sess_1',matchId:'arena_2',tick:115}),118,claims,true),false);
    assert.equal(getCivicArenaCombatLease().matchId,'arena_2');

    // Short expiry still fails closed past expiresTick.
    assert.equal(claimCombatDenied(fighterB,{damagingEntity:fighterA,cause:'entityAttack'},true,nestedClaimAt,{currentTick:159,claims}),true);

    // New session after reload/restart can publish legitimately.
    assert.equal(handleCivicArenaCombatEvent(serverEv({...activePayload,sessionId:'sess_2',matchId:'arena_3',tick:10,expiresTick:50}),10,claims,true),true);
    assert.equal(getCivicArenaCombatLease().sessionId,'sess_2');
  }finally{
    resetCivicArenaCombat();
  }
});
