import {test} from 'node:test';
import assert from 'node:assert/strict';
import {serviceUiFixture} from './service_fixture.js';
import {SpecialRequests} from '../../src/core/special_requests_engine.js';
import {getVerifiedWealthRanking} from '../../src/gameplay/verified_wealth_snapshot.js';
import {formatDailyAnnouncementMessage} from '../../src/gameplay/daily_wealth_announcements.js';
import {getRankedLeaderboard} from '../../src/gameplay/leaderboard_ui.js';

test('committed request escrow, payout, cancellation and expiry feed the same verified board and daily wealth',()=>{
 const f=serviceUiFixture(),now=Date.now();
 const requests=new SpecialRequests(f.services.gateway,f.services,{
  prepareFulfillment:()=>({manifest:'verified delivery',execute:()=> 'COMPLETE'}),
  prepareCollection:()=>({manifest:'verified collection',execute:()=> 'COMPLETE'}),
 });
 f.platform.requests=requests;
 (f.platform as any).wealthContributionAdapter={getOwnFundedRequestHolds:(account:string)=>requests.heldRewards(account)};
 f.services.enable(f.account,'REQUESTS',1,now);
 f.engine.getOrCreateAccount('courier','Courier');f.engine.commit();
 const check=(posterAvailable:number,posterHeld:number,courierPending:number)=>{
  const snapshot=getVerifiedWealthRanking(f.platform);
  assert.equal(snapshot.status,'healthy',JSON.stringify(snapshot));
  if(snapshot.status!=='healthy')throw Error('Missing verified ranking');
  const poster=snapshot.entries.find(entry=>entry.accountId===f.account)!;
  const courier=snapshot.entries.find(entry=>entry.accountId==='courier')!;
  assert.deepEqual([poster.availableCoins,poster.holdCoins,poster.totalWealth],
   [posterAvailable,posterHeld,posterAvailable+posterHeld]);
  assert.deepEqual([courier.pendingCoins,courier.holdCoins,courier.totalWealth],
   [courierPending,0,courierPending]);
  assert.equal(snapshot.entries.reduce((sum,entry)=>sum+entry.totalWealth,0),100);
  const board=getRankedLeaderboard(f.platform,true);
  assert.deepEqual(board.entries.map(entry=>[entry.displayName,entry.coins]),
   snapshot.entries.map(entry=>[entry.displayName,entry.totalWealth]));
  const message=formatDailyAnnouncementMessage(42,snapshot);
  assert.ok(message.includes('Day 42 has begun'));
  assert.ok(message.includes(poster.displayName));
  assert.ok(message.includes(String(poster.totalWealth)));
 };
 check(100,0,0);
 const paid=requests.post(f.account,{typeId:'minecraft:carrot',count:64},20,1,now);
 check(80,20,0);
 requests.fulfill('courier',paid.id,paid.revision,now+1);
 check(80,0,20);
 requests.collect(f.account,paid.id,requests.get(paid.id).revision,now+2);
 check(80,0,20);
 const cancelled=requests.post(f.account,{typeId:'minecraft:iron_ingot',count:16},30,2,now+3);
 check(50,30,20);
 requests.cancel(f.account,cancelled.id,1,cancelled.revision,now+4);
 check(80,0,20);
 const expired=requests.post(f.account,{typeId:'minecraft:carrot',count:64},10,3,now+5);
 check(70,10,20);
 requests.expire(expired.expiresAt);
 check(80,0,20);
});
