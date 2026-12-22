import {describe,it} from 'node:test';
import assert from 'node:assert/strict';
import {eveningWindow,bountyScheduleForTerms,validateBountyDeadline,personalCycleTerms,firstCompetitionSunday,competitionWeek} from '../../src/core/competitive_policy.js';
import {chicagoCivilToUtcEpoch} from '../../src/core/lottery_schedule.js';
const at=(m:number,d:number,h:number,n=0)=>chicagoCivilToUtcEpoch(2026,m,d,h,n).epochMs;
describe('Versioned competition clock and retained promises',()=>{
 it('keeps tracking pause, invitation, financial cutoff and midnight distinct across DST',()=>{
  for(const [month,day] of [[3,7],[3,8],[10,31],[11,1]]){
   const warning=at(month,day,21,45),invitation=at(month,day,21,55),cutoff=at(month,day,22);
   assert.equal(eveningWindow(warning-1).huntPaused,false);assert.equal(eveningWindow(warning).huntPaused,true);assert.equal(eveningWindow(warning).wildernessPeace,false);
   assert.equal(eveningWindow(warning).invitationAt,warning);assert.equal(eveningWindow(invitation).invitationAt,warning);assert.equal(eveningWindow(cutoff-1).wildernessPeace,false);assert.equal(eveningWindow(cutoff).wildernessPeace,true);
   const midnight=eveningWindow(cutoff).resumesAt;assert.equal(eveningWindow(midnight).huntPaused,false);assert.equal(eveningWindow(midnight).wildernessPeace,false);
  }
 });
 it('preserves old21:30deadlines and uses independent22:00deadlines for new contributions',()=>{
  const posted=at(10,28,17),old=bountyScheduleForTerms(posted,1),next=bountyScheduleForTerms(posted,2);
  assert.equal(old.expires,at(10,29,21,30));assert.equal(next.expires,at(10,29,22));
  validateBountyDeadline(posted,old.expires,undefined);validateBountyDeadline(posted,old.expires,1);validateBountyDeadline(posted,next.expires,2);
  assert.throws(()=>validateBountyDeadline(posted,old.expires,2),/recorded promise/);assert.throws(()=>validateBountyDeadline(posted,next.expires,1),/recorded promise/);
 });
 it('assigns two future hunting sessions to warning/peace postings without changing earlier contributions',()=>{
  const before=bountyScheduleForTerms(at(10,28,21,45)-1,2),warning=bountyScheduleForTerms(at(10,28,21,45),2),peace=bountyScheduleForTerms(at(10,28,22,30),2);
  assert.equal(before.firstCutoff,at(10,28,22));assert.equal(before.expires,at(10,29,22));
  assert.equal(warning.firstCutoff,at(10,29,22));assert.equal(warning.expires,at(10,30,22));assert.deepEqual(warning,peace);
  assert.equal(warning.resumeAt,at(10,30,0));
 });
 it('derives the first full Sunday after launch, with no partial-week award',()=>{
  assert.equal(firstCompetitionSunday(at(10,28,12)),at(11,1,0));assert.equal(firstCompetitionSunday(at(11,1,0)),at(11,8,0));
  const cutoff=at(10,31,22);assert.equal(competitionWeek(cutoff-1).open,true);assert.equal(competitionWeek(cutoff).open,false);
  assert.equal(competitionWeek(cutoff).weekKey,'2026-10-25');assert.equal(competitionWeek(at(11,1,0)).weekKey,'2026-11-01');
  assert.equal(competitionWeek(at(11,1,0)).cutoffAt,at(11,7,22));
 });
 it('retains v1 and v2, verifies v3 backing, and refuses unknown promise versions',()=>{
  const old=personalCycleTerms(1),next=personalCycleTerms(2);
  assert.equal(old.reserveCoins,old.ascensionCoins+old.civicSurvivalCoins);assert.equal(next.reserveCoins,next.ascensionCoins+next.civicSurvivalCoins);
  assert.equal(next.civicSurvivalCoins-next.civicHunterCoins,25);assert.equal(next.ascensionCoins+next.civicHunterCoins+50,175);
  const active=personalCycleTerms(3);
  assert.equal(active.ascensionCoins,200);assert.equal(active.civicHunterCoins,25);
  assert.equal(active.survivalTopUpCoins,25);
  assert.equal(active.reserveCoins,active.ascensionCoins+active.civicHunterCoins+active.survivalTopUpCoins);
  assert.deepEqual(bountyScheduleForTerms(at(10,28,12),3),bountyScheduleForTerms(at(10,28,12),2));
  assert.throws(()=>personalCycleTerms(4 as never),/Unknown/);assert.throws(()=>bountyScheduleForTerms(at(10,28,12),0 as never),/Unknown/);
 });
});
