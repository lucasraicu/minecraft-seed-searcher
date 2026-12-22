import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ActionFormData,FormCancelationReason} from '@minecraft/server-ui';
import {showMenu} from '../../src/gameplay/ui/menu.js';
import {
  bountyActiveReward,
  bountyDetails,
  bountyNextExpiry,
  bountyPolicySummary,
  bountyRow,
  bountyRules,
  bountyTargetSummary,
  bountyTotalEscrow,
  contributionRowDetail,
} from '../../src/gameplay/bounty_presentation.js';
const now=Date.parse('2026-10-29T18:00:00Z');
const bounty:any={target:'wanted',episode:1,civic:25,civicExpiry:now+3600000,civicTermsVersion:2,nextContribution:2,contributions:[{id:'one',poster:'poster',amount:20,fee:2,posted:now-1000,unlock:now+14400000,expires:now+7200000,termsVersion:2,survivalForfeited:true}]};
test('bounty presentation reads actual amounts/deadlines and forfeiture instead of the legacy50coin promise',()=>{
 assert.match(bountyRow(bounty,now,true,2),/45 coins · Active/);assert.match(bountyDetails(bounty),/Funded civic reward: 25 coins/);assert.match(bountyDetails(bounty),/unclaimed principal fully refunds/);assert.match(bountyDetails(bounty),/posting fee 2 coins/);assert.match(bountyRules(2),/pause 21:45/);assert.match(bountyRules(1),/pause 21:30/);
});
test('expired money and unresolved targets are not described as an active funded hunt',()=>{
 assert.match(bountyRow(bounty,now+3600001,true,2),/^20 coins/);assert.match(bountyRow(bounty,now,false,2),/Resolving/);assert.match(bountyRow(bounty,now+7200001,false,2),/^0 coins.*Resolving\nSettlement pending/);
});
test('Stage 6A target summary, policy summary, reward totals and contribution rows stay concise and live',()=>{
 assert.equal(bountyActiveReward(bounty,now),45);
 assert.equal(bountyTotalEscrow(bounty),45);
 assert.equal(bountyNextExpiry(bounty,now),now+3600000);
 assert.equal(bountyActiveReward(bounty,now+3600001),20);
 assert.equal(bountyTotalEscrow(bounty),45);
 const activeSummary=bountyTargetSummary(bounty,now,true,2,'Compass');
 assert.match(activeSummary,/^45c · Compass · /);
 assert.ok(activeSummary.length<=36);
 assert.equal(bountyTargetSummary(bounty,now,false,2),'45c · Resolving');
 assert.match(bountyPolicySummary(2,now),/Competitive terms.*21:45–00:00.*25c/);
 assert.match(bountyPolicySummary(1,now),/Original terms.*21:30–00:00.*50c/);
 const pending=contributionRowDetail(bounty.contributions[0],now);
 assert.match(pending,/^20c \(\+2c fee\) · Unlock /);
 assert.ok(pending.length<=36);
 const longLived={...bounty.contributions[0],expires:now+86400000};
 assert.equal(contributionRowDetail(longLived,now+14400000),'20c (+2c fee) · Cancellable');
 assert.equal(contributionRowDetail(bounty.contributions[0],now+7200000),'20c (+2c fee) · Settling');
 assert.match(bountyDetails(bounty,now+14400000),/expired/);
});
test('Stage 7A bountyRules formats labeled sections with true constants, active vs original schedules, saved contracts, survival and Back/Close stock view',async()=>{
 const r2=bountyRules(2);
 assert.match(r2,/Posting, Stakes & Caps/);
 assert.match(r2,/Post 10–50 coins in steps of 10, plus 10% posting fee/);
 assert.match(r2,/Combined player pool is capped at 50 coins/);
 assert.match(r2,/Cancellation & Retained Fees/);
 assert.match(r2,/10% posting fee is non-refundable and retained/);
 assert.match(r2,/unlock for manual cancellation after 4 hours/);
 assert.match(r2,/Hunting, Server Card & Tracking/);
 assert.match(r2,/includes a tracking license\. Acceptance starts tracking/);
 assert.doesNotMatch(r2,/compass/i);
 assert.match(r2,/costs 2 coins/);
 assert.match(r2,/Carry your paired Server Card\. Only accepted hunters/);
 assert.doesNotMatch(r2,/free inventory slot/);
 assert.match(r2,/arrow, approximate distance and sample age.*30s \(5s at 7\+ streak\).*150 blocks/);
 assert.match(r2,/pause 21:45–midnight \(00:00\) Chicago; wilderness peace starts at 22:00/);
 assert.match(r2,/Old saved contracts: existing contracts keep their recorded rules, saved 21:30 or 22:00 deadlines/);
 assert.match(r2,/25 coins for an eligible hunter; 50 coins on survival when funded \(\+25c reserve top-up\)/);
 assert.match(r2,/active civic reward \+ 50% of non-forfeited player principal/);
 assert.match(r2,/100% of unclaimed player principal to posters at saved expiry/);
 assert.match(r2,/heals 3 hearts \(6 HP\), takes up to 5 coins/);
 assert.match(r2,/Viewing rules is read-only/);

 const r1=bountyRules(1);
 assert.match(r1,/pause 21:30–midnight \(00:00\) Chicago/);
 assert.match(r1,/closing at 21:30 Chicago/);
 assert.match(r1,/50 coins for an eligible hunter \(50 coins on survival when funded\)/);

 const origShow=ActionFormData.prototype.show;
 const forms:Array<{title?:string;body?:string;buttons:Array<{text:string}>}>=[];
 let step=0;
 ActionFormData.prototype.show=async function(){
  forms.push({title:this.titleText,body:this.bodyText,buttons:[...this.buttons]});
  return (step++===0?{canceled:false,selection:0}:{canceled:true,cancelationReason:FormCancelationReason.UserClosed}) as any;
 };
 try{
  const backRes=await showMenu({} as any,{area:'Bounties',screen:'Rules & fees',theme:'bounties',body:[r2],buttons:[],exit:'back'});
  assert.deepEqual(backRes,{kind:'selected',id:'exit'});
  const closeRes=await showMenu({} as any,{area:'Bounties',screen:'Rules & fees',theme:'bounties',body:[r2],buttons:[],exit:'back'});
  assert.deepEqual(closeRes,{kind:'closed'});
  assert.equal(forms[0].title,'Bounties · Rules & fees');
  assert.deepEqual(forms[0].buttons.map(b=>b.text),['Back']);
 }finally{
  ActionFormData.prototype.show=origShow;
 }
});
