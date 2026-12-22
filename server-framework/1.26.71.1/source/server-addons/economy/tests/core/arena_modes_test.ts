import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMatch,startStaging,startCombat,beginProtectedCountdown,PROTECTED_COUNTDOWN_MS,recordKnockout,recordSimultaneousKnockout,recordWithdrawal,addFfaParticipant,checkTimeout,settleMatch,cancelMatch,isRankedMatch,type ColosseumMatch,type MatchTeam} from '../../src/core/colosseum_engine.js';
const T=1793500000000;
const sides=(count=2)=>Array.from({length:count},(_,i)=>({playerId:`p${i}`,team:i<count/2?'team_a' as const:'team_b' as const,initialRating:1000+i*20}));
function casual(mode:'1v1'|'2v2'='1v1',ready=true){return createMatch({matchId:'casual_1',kind:'CASUAL',mode,stakeTier:null,participants:sides(mode==='1v1'?2:4),createdAt:T,...(ready?{readyProtocol:1}:{})});}
function ffa(count=2,ready=false){return createMatch({matchId:'ffa_1',kind:'FFA',mode:'ffa',stakeTier:null,createdAt:T,...(ready?{readyProtocol:1}:{}),participants:Array.from({length:count},(_,i)=>({playerId:`p${i}`,team:`ffa_${i}` as MatchTeam,initialRating:1000+i*20}))});}
function active(match:ColosseumMatch){
  const staged=startStaging(match,T);
  if(match.readyProtocol===1)return startCombat(beginProtectedCountdown(staged,T),T+PROTECTED_COUNTDOWN_MS);
  return startCombat(staged,match.kind==='FFA'?T+30000:T+1);
}
function assertFree(match:ColosseumMatch){
  const settled=match.state==='CANCELLED'?match:settleMatch(match,match.ggStartedAt!+6000),receipt=settled.settlement!;
  assert.equal(receipt.stakeTier,null);assert.equal(receipt.totalPot,0);assert.equal(receipt.houseFee,0);assert.equal(receipt.totalPayouts,0);assert.equal(receipt.totalRefunds,0);
  for(const player of receipt.playerSettlements){assert.equal(player.initialStake,0);assert.equal(player.payout,0);assert.equal(player.refund,0);assert.equal(player.ratingDelta,0);assert.equal(player.newRating,player.initialRating);}
  return settled;
}
test('ranked retains its recorded paid contract while casual1v1/2v2 use explicit null stakes and no rating/coin settlement',()=>{
  const ranked=createMatch({matchId:'old_ranked',mode:'1v1',stakeTier:10,participants:sides(),createdAt:T});assert.equal(isRankedMatch(ranked),true);assert.equal(ranked.kind,undefined);
  const rated=settleMatch(recordKnockout(active(ranked),'p1',T+2),T+6002);assert.equal(rated.settlement!.totalPot,20);assert.equal(rated.settlement!.houseFee,2);
  for(const mode of ['1v1','2v2'] as const){let match=active(casual(mode));const losing=match.participants.filter(p=>p.team==='team_b').map(p=>p.playerId);match=recordSimultaneousKnockout(match,losing,match.combatStartedAt!+1);assertFree(match);assert.equal(isRankedMatch(match),false);}
  assert.throws(()=>createMatch({matchId:'fake',kind:'CASUAL',mode:'1v1',stakeTier:0,participants:sides(),createdAt:T} as any),/stake tier/);
  assert.throws(()=>createMatch({matchId:'fake',kind:'CASUAL',mode:'1v1',stakeTier:5,participants:sides(),createdAt:T} as any),/stake tier/);
});
test('casual withdrawal makes participation inactive without requiring death and preserves teammate continuation',()=>{
  const queued=casual('1v1',false),finished=recordWithdrawal(queued,'p0',T);assert.equal(finished.state,'GG');assert.equal(finished.outcome,'team_b');assert.equal(finished.participants[0].isWithdrawn,true);assertFree(finished);
  const duo=active(casual('2v2')),solo=recordWithdrawal(duo,'p0',duo.combatStartedAt!+2);assert.equal(solo.state,'ACTIVE');assert.equal(solo.participants[1].isEliminated,false);
  assert.throws(()=>recordWithdrawal(solo,'p0',duo.combatStartedAt!+3),/already inactive/);assert.throws(()=>recordKnockout(solo,'p0',duo.combatStartedAt!+3),/already eliminated/);
  assertFree(recordSimultaneousKnockout(solo,['p2','p3'],duo.combatStartedAt!+4));
  const ranked=createMatch({matchId:'ranked',mode:'1v1',stakeTier:5,participants:sides(),createdAt:T});assert.throws(()=>recordWithdrawal(ranked,'p0',T),/unavailable/);
});
test('legacy FFA admits up to eight during its original 30-second countdown, freezes all original roster identities and refuses re-entry',()=>{
  let round=ffa();for(let i=2;i<8;i++)round=addFfaParticipant(round,{playerId:`p${i}`},T+i);
  assert.equal(round.participants.length,8);assert.equal(round.admissionClosesAt,T+30000);
  assert.throws(()=>addFfaParticipant(round,{playerId:'ninth'},T+100),/full/);assert.throws(()=>addFfaParticipant(ffa(),{playerId:'late'},T+30000),/closed/);
  const withdrawn=recordWithdrawal(round,'p2',T+100);assert.equal(withdrawn.state,'QUEUED');assert.throws(()=>addFfaParticipant(withdrawn,{playerId:'p2'},T+200),/full|already/);
  assert.throws(()=>startCombat(startStaging(withdrawn,T+100),T+29999),/countdown/);
  const fighting=startCombat(startStaging(withdrawn,T+100),T+30000);assert.equal(fighting.state,'ACTIVE');assert.throws(()=>addFfaParticipant(fighting,{playerId:'new'},T+30001),/closed/);
  assert.ok(Object.isFrozen(fighting));assert.ok(Object.isFrozen(fighting.participants));assert.ok(Object.isFrozen(fighting.participants[0]));
});
test('FFA elimination ends at one actual survivor; simultaneous zero survivors and5minute timeout declare no winner',()=>{
  const round=active(ffa(8,true));let match=round;
  for(let i=0;i<7;i++){match=recordKnockout(match,`p${i}`,T+30001+i);assert.equal(match.state,i===6?'GG':'ACTIVE');}
  assert.equal(match.outcome,'ffa_7');assertFree(match);
  const mutual=recordSimultaneousKnockout(active(ffa(2,true)),['p0','p1'],T+30001);assert.equal(mutual.outcome,'DRAW');assertFree(mutual);
  const timed=checkTimeout(round,T+330000);assert.equal(timed.outcome,'DRAW');assertFree(timed);
});
test('legacy FFA with fewer than two remaining at admission close never starts a fight or fabricates a survivor win',()=>{
  let round=recordWithdrawal(ffa(),'p0',T+5);assert.equal(round.state,'QUEUED');
  assert.throws(()=>startCombat(startStaging(round,T+10),T+30000),/at least two/);
  round=recordWithdrawal(round,'p1',T+20);assert.equal(round.state,'QUEUED');assert.equal(round.outcome,undefined);
  const cancelled=cancelMatch(round,'Fewer than two players at countdown close',T+30000);assert.equal(cancelled.state,'CANCELLED');assertFree(cancelled);
});
test('FFA cannot use duplicate fighter sides, duplicate players or an invalid paid/casual mode combination',()=>{
  assert.throws(()=>createMatch({matchId:'bad',kind:'FFA',mode:'ffa',stakeTier:null,createdAt:T,participants:[{playerId:'a',team:'ffa_0'},{playerId:'b',team:'ffa_0'}]}),/Invalid team/);
  assert.throws(()=>createMatch({matchId:'bad',kind:'FFA',mode:'ffa',stakeTier:null,createdAt:T,participants:[{playerId:'a',team:'ffa_0'},{playerId:'a',team:'ffa_1'}]}),/Duplicate/);
  assert.throws(()=>createMatch({matchId:'bad',mode:'ffa',stakeTier:5,participants:sides(),createdAt:T} as any),/Unsupported match mode/);
});
