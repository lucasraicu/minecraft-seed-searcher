import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bountyRow,bountyDetails,bountyRules} from '../../src/gameplay/bounty_presentation.js';
const now=Date.parse('2026-10-29T18:00:00Z');
const bounty:any={target:'wanted',episode:1,civic:25,civicExpiry:now+3600000,civicTermsVersion:2,nextContribution:2,contributions:[{id:'one',poster:'poster',amount:20,fee:2,posted:now-1000,unlock:now+14400000,expires:now+7200000,termsVersion:2,survivalForfeited:true}]};
test('bounty presentation reads actual amounts/deadlines and forfeiture instead of the legacy50coin promise',()=>{
 assert.match(bountyRow(bounty,now,true,2),/45 coins · Active/);assert.match(bountyDetails(bounty),/Funded civic reward: 25 coins/);assert.match(bountyDetails(bounty),/unclaimed principal fully refunds/);assert.match(bountyDetails(bounty),/posting fee 2 coins/);assert.match(bountyRules(2),/pause 21:45/);assert.match(bountyRules(1),/pause 21:30/);
});
test('expired money and unresolved targets are not described as an active funded hunt',()=>{
 assert.match(bountyRow(bounty,now+3600001,true,2),/^20 coins/);assert.match(bountyRow(bounty,now,false,2),/Resolving/);assert.match(bountyRow(bounty,now+7200001,false,2),/^0 coins.*Resolving\nSettlement pending/);
});
