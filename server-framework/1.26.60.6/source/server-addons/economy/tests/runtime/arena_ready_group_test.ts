import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PROTECTED_COUNTDOWN_MS,addFfaParticipant,beginProtectedCountdown,createMatch,recordWithdrawal,startCombat,
  type ArenaKind,type ColosseumMode,type MatchTeam} from '../../src/core/colosseum_engine.js';
import {CombatRuntime,type CombatEnvironmentPort,type Coordinate3D} from '../../src/runtime/combat_runtime.js';

const T=10_000;
const D='minecraft:overworld';
const entrance={x:35.5,y:4,z:20.5};
const teams={team_a:[{x:4,y:4,z:5},{x:4,y:4,z:7}],team_b:[{x:16,y:4,z:5},{x:16,y:4,z:7}]};
const ffa=Array.from({length:8},(_,i)=>({x:7+i,y:4,z:15}));

function fixture(kind:ArenaKind,mode:ColosseumMode='1v1') {
  const count=kind==='FFA'?8:mode==='1v1'?2:4;
  const participants=Array.from({length:count},(_,i)=>({playerId:`p${i}`,
    team:(kind==='FFA'?`ffa_${i}`:i<count/2?'team_a':'team_b') as MatchTeam}));
  const params={matchId:'ready',participants,createdAt:T,readyProtocol:1 as const};
  const match=createMatch(kind==='FFA'?{...params,kind,mode:'ffa',stakeTier:null}:
    kind==='CASUAL'?{...params,kind,mode,stakeTier:null}:{...params,kind,mode,stakeTier:10});
  const positions=new Map(participants.map(p=>[p.playerId,{location:entrance,dimension:D}]));
  const teleports:string[]=[],withdrawals:string[]=[];
  const failWrite=new Set<string>(),failRead=new Set<string>();
  const env={
    getPlayerPosition:(id:string)=>failRead.has(id)?undefined:positions.get(id),
    getPlayerHealth:()=>({currentValue:20,effectiveMax:20}),
    isArenaCustodyQualified:()=>true,isSafeArenaSpawn:()=>true,removeEffect:()=>{},
    teleportPlayer:(id:string,location:Coordinate3D,dimension:string)=>{
      positions.set(id,{location,dimension});
      teleports.push(id);
      if(failWrite.has(id))throw new Error('native transport threw after writing');
    },
  } as CombatEnvironmentPort;
  const arenaBounds={min:{x:0,y:4,z:0},max:{x:20,y:12,z:20}};
  const runtime=new CombatRuntime({dimension:D,arenaBounds,arenaFloorSections:[arenaBounds],safePlazaSpawn:entrance,
    arenaTeamSpawns:teams,arenaFfaSpawns:ffa,arenaNativeDeaths:true,allowEquipmentWear:true,
    withdrawPractice:id=>{
      withdrawals.push(id);
      return recordWithdrawal(runtime.getMatch(match.matchId)!,id,T+1_000+PROTECTED_COUNTDOWN_MS+2);
    }},env);
  runtime.registerMatch(match);
  return {runtime,match,positions,teleports,withdrawals,failWrite,failRead};
}

const modes=[['RANKED','1v1'],['RANKED','2v2'],['CASUAL','1v1'],['CASUAL','2v2'],['FFA','1v1']] as const;
for(const [kind,mode] of modes) {
  test(`${kind} ${kind==='FFA'?'':mode} locks the full roster and uses the post-activation clock`,()=>{
    const {runtime,match,positions,teleports}=fixture(kind,mode);
    const id=match.matchId,protectedAt=T+1_000,fight=protectedAt+PROTECTED_COUNTDOWN_MS;
    assert.equal(match.admissionClosesAt,undefined);
    assert.throws(()=>runtime.startCombatMatch(id,fight),/INVALID_MATCH_STATE/);
    assert.deepEqual(teleports,[]);
    const staged=runtime.startStagingMatch(id,T+50);
    assert.equal(staged.protectedCountdownStartedAt,undefined);
    assert.equal(teleports.length,match.participants.length);
    assert.throws(()=>runtime.startCombatMatch(id,fight),/full protected countdown/);
    const protectedMatch=runtime.beginProtectedCountdown(id,protectedAt);
    assert.equal(runtime.beginProtectedCountdown(id,protectedAt),protectedMatch);
    assert.throws(()=>runtime.beginProtectedCountdown(id,protectedAt+10),/already started/);

    positions.set('p0',{location:{x:8,y:9,z:11},dimension:D});
    runtime.enforceArenaBoundaries();
    assert.equal(teleports.length,match.participants.length);
    const last=match.participants.at(-1)!.playerId;
    positions.set(last,{location:entrance,dimension:D});
    assert.throws(()=>runtime.startCombatMatch(id,fight),/Every selected fighter/);
    runtime.enforceArenaBoundaries();
    const expected=kind==='FFA'?ffa.at(-1):teams.team_b[mode==='1v1'?0:1];
    assert.deepEqual(positions.get(last)?.location,expected);
    assert.throws(()=>runtime.startCombatMatch(id,fight-1),/full protected countdown/);
    assert.equal(runtime.startCombatMatch(id,fight).state,'ACTIVE');
    assert.equal(runtime.getMatch(id)?.protectedCountdownStartedAt,protectedAt);
  });
}

test('group FFA refuses late entrants, individual transport and partial or withdrawn rosters',()=>{
  const {runtime,match,teleports}=fixture('FFA');
  const id=match.matchId;
  assert.throws(()=>addFfaParticipant(match,{playerId:'late'},T+1),/closed/);
  assert.throws(()=>runtime.startStagingMatch(id,T+1,['p0']),/full selected roster/);
  assert.equal(runtime.getMatch(id)?.state,'QUEUED');
  assert.equal(teleports.length,0);
  const staged=runtime.startStagingMatch(id,T+2);
  assert.throws(()=>runtime.stageFfaEntrant(id,'p0'),/not awaiting staging/);
  assert.throws(()=>recordWithdrawal(staged,'p0',T+3),/unavailable/);
  const partial={...staged,participants:[{...staged.participants[0],isDisconnected:true},...staged.participants.slice(1)]};
  assert.throws(()=>beginProtectedCountdown(partial,T+3),/entire selected roster/);
  assert.throws(()=>startCombat({...partial,protectedCountdownStartedAt:T+3},T+3+PROTECTED_COUNTDOWN_MS),
    /entire selected roster/);
});

for(const failure of ['write','readback'] as const) {
  test(`group staging ${failure} failure returns only attempted players, including the failed one`,()=>{
    const {runtime,match,teleports,failWrite,failRead}=fixture('RANKED','2v2');
    const id=match.matchId;
    (failure==='write'?failWrite:failRead).add('p1');
    assert.throws(()=>runtime.startStagingMatch(id,T+1),/transport threw|could not be verified/);
    assert.deepEqual(teleports,['p0','p1']);
    assert.throws(()=>runtime.beginProtectedCountdown(id,T+2),/has not completed group staging/);
    const cancelled=runtime.cancelStagingMatch(id,'Incomplete group teleport',T+3);
    const returns=runtime.drainDeferredMutations().filter(m=>m.type==='TELEPORT');
    assert.deepEqual(returns.map(m=>m.targetId),['p0','p1']);
    assert.ok(returns.every(m=>m.location===entrance&&m.verifyArenaEntrance));
    assert.deepEqual(cancelled.settlement?.playerSettlements.map(p=>[p.refund,p.ratingDelta]),[[10,0],[10,0],[10,0],[10,0]]);
    assert.equal(cancelled.settlement?.houseFee,0);
    assert.throws(()=>runtime.cancelStagingMatch(id,'Already cancelled',T+4),/INVALID_MATCH_STATE/);
    assert.equal(runtime.getDeferredQueueLength(),0);
  });
}

test('fallback return checks actual entrance and retries an unverified arrival without a second move',()=>{
  const {runtime,match,positions,teleports,failRead}=fixture('RANKED','2v2');
  const id=match.matchId;
  failRead.add('p1');
  assert.throws(()=>runtime.startStagingMatch(id,T+1),/could not be verified/);
  runtime.cancelStagingMatch(id,'Incomplete group teleport',T+2);
  assert.throws(()=>runtime.processDeferredMutations(),/return could not be verified/);
  assert.deepEqual(teleports,['p0','p1','p0','p1']);
  assert.deepEqual(positions.get('p0')?.location,entrance);
  assert.deepEqual(positions.get('p1')?.location,entrance);
  failRead.clear();
  assert.equal(runtime.processDeferredMutations(),1);
  assert.deepEqual(teleports,['p0','p1','p0','p1']);
});

for(const kind of ['CASUAL','RANKED'] as const) {
  test(`${kind} records the durable journal immediately before each attempt and avoids duplicate return`,()=>{
    const {runtime,match,teleports,failWrite}=fixture(kind,'2v2');
    failWrite.add('p1');
    const journal:Array<[string,number]>=[];
    assert.throws(()=>runtime.startStagingMatch(match.matchId,T+1,undefined,id=>{
      journal.push([id,teleports.length]);
    }),/native transport threw/);
    const cancelled=runtime.cancelStagingMatch(match.matchId,'Incomplete transport',T+2);
    assert.deepEqual(journal,[['p0',0],['p1',1]]);
    assert.equal(runtime.drainDeferredMutations().some(m=>m.type==='TELEPORT'),false);
    assert.equal(cancelled.settlement?.totalPot,kind==='CASUAL'?0:40);
  });
}

test('pre-fight disconnect cancels the practice roster and active exit still uses withdrawal',()=>{
  const staged=fixture('CASUAL','2v2'),id=staged.match.matchId;
  staged.runtime.startStagingMatch(id,T+1,undefined,()=>{});
  staged.runtime.beginProtectedCountdown(id,T+2);
  assert.equal(staged.runtime.handlePlayerDisconnect('p0',T+3).match?.state,'CANCELLED');
  assert.deepEqual(staged.withdrawals,[]);
  assert.equal(staged.runtime.drainDeferredMutations().some(m=>m.type==='TELEPORT'),false);

  const active=fixture('CASUAL','2v2');
  active.runtime.startStagingMatch(id,T+1,undefined,()=>{});
  active.runtime.beginProtectedCountdown(id,T+1_000);
  active.runtime.startCombatMatch(id,T+1_000+PROTECTED_COUNTDOWN_MS);
  active.positions.set('p0',{location:entrance,dimension:D});
  active.runtime.enforceArenaBoundaries();
  assert.deepEqual(active.withdrawals,['p0']);
  assert.equal(active.runtime.getMatch(id)?.state,'ACTIVE');
  assert.equal(active.runtime.getMatch(id)?.participants[0].isWithdrawn,true);
});
