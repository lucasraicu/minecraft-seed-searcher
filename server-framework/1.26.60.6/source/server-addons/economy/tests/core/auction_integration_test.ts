import {crownBidderEvidence}from'../../src/core/auction_bid_evidence.js';
import {describe,it}from'node:test';
import assert from'node:assert/strict';
import {EconomyEngine}from'../../src/core/engine.js';
import {CROWN_LOTS,crownAuctionWindow,crownDayAt,crownMinimumBid}from'../../src/core/auction_calendar.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort}from'./mock_ports.js';
import {unlockCrownPeek,crownPeekStatus} from '../../src/core/crown_peek.js';
import {competitionWeek} from '../../src/core/competitive_policy.js';
import {FinancialGateway}from'../../src/core/financial_gateway.js';
import {WeeklyCompetition}from'../../src/core/weekly_competition.js';

function fixture(cap=1000){
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
  const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow',maxBalanceCoins:cap});
  assert.equal(engine.initialize().ok,true);
  for(const id of ['alice','bob']){inventory.getOrCreateInventory(id).diamonds=cap/10;assert.equal(engine.deposit(id,cap/10).ok,true);assert.equal(engine.activateBankCard(id).ok,true);}
  const window=crownAuctionWindow('2026-10-26',1,3);
  assert.equal(engine.configureCrownCalendar('operator','season1','2026-10-26',window.startEpochMs).ok,true);
  const opened=engine.openCrownAuction(window.startEpochMs);assert.equal(opened.ok,true);
  if(!opened.ok||!opened.value)throw new Error('Not opened');
  return {engine,storage,inventory,escrow,window,id:opened.value.id};
}
describe('Daily Crown Auction authoritative integration',()=>{
  it('daily peeks survive restart, expire at Chicago midnight, and fund the Treasury and weekly tally once per buyer',()=>{
    const f=fixture(), now=f.window.startEpochMs+1000, gateway=new FinancialGateway(f.engine);
    const balance=f.engine.getAccount('alice')!.coins;
    assert.equal(crownPeekStatus(gateway,'alice',now)?.unlocked,false);
    assert.deepEqual(unlockCrownPeek(gateway,'alice',f.id,now),[2,3,4]);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow',maxBalanceCoins:1000});
    assert.ok(cold.initialize().ok);
    const restored=new FinancialGateway(cold), tally='weekly:fees:'+competitionWeek(now).weekKey;
    assert.deepEqual(unlockCrownPeek(restored,'alice',f.id,now+1),[2,3,4]);
    assert.equal(cold.getAccount('alice')!.coins,balance-50);
    assert.equal(cold.getLedger().publicHolds.get('royal:free')?.coins,50);
    assert.deepEqual(restored.read(tally),{crownPeek:50});
    assert.equal(crownPeekStatus(restored,'bob',now)?.unlocked,false);
    assert.ok(cold.settleCrownAuction(f.id,f.window.settlementEpochMs).ok);
    const day23=crownAuctionWindow('2026-10-26',23), open=cold.openCrownAuction(day23.startEpochMs);
    if(!open.ok||!open.value)throw Error('Test lot unavailable');
    assert.throws(()=>unlockCrownPeek(restored,'alice',f.id,day23.startEpochMs),/day changed/);
    assert.deepEqual(unlockCrownPeek(restored,'alice',open.value.id,day23.startEpochMs),[24]);
    assert.equal(cold.getAccount('alice')!.coins,balance-100);
    assert.ok(cold.settleCrownAuction(open.value.id,day23.settlementEpochMs).ok);
    const day24=crownAuctionWindow('2026-10-26',24);
    assert.ok(cold.openCrownAuction(day24.startEpochMs).ok);
    assert.equal(crownPeekStatus(restored,'alice',day24.startEpochMs),undefined);
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('insufficient funds leave the peek locked and a started calendar stays locked after settlement',()=>{
    const f=fixture(40), gateway=new FinancialGateway(f.engine);
    assert.throws(()=>unlockCrownPeek(gateway,'alice',f.id,f.window.startEpochMs),/Insufficient/);
    assert.equal(crownPeekStatus(gateway,'alice',f.window.startEpochMs)?.unlocked,false);
    assert.equal(f.engine.getAccount('alice')!.coins,40);
    assert.ok(f.engine.settleCrownAuction(f.id,f.window.settlementEpochMs).ok);
    assert.equal(f.engine.configureCrownCalendar('operator','new','2026-11-01',f.window.settlementEpochMs).ok,false);
    assert.equal(f.engine.getLedger().auctionCalendar?.calendarId,'season1');
  });
  it('new competitive auctions close at22:00 while an already opened21:30promise survives activation and cold load',()=>{
    const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
    const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow',maxBalanceCoins:1000});
    assert.equal(engine.initialize().ok,true);
    for(const id of ['alice','bob']){inventory.getOrCreateInventory(id).diamonds=100;assert.equal(engine.deposit(id,100).ok,true);assert.equal(engine.activateBankCard(id).ok,true);}
    const v2=crownAuctionWindow('2026-10-26',1,2);
    assert.equal(engine.configureCrownCalendar('operator','season1','2026-10-26',v2.startEpochMs).ok,true);
    const id1='crown:season1:1';
    engine.getLedger().auctions.set(id1,{id:id1,recordType:'AUCTION',calendarId:'season1',day:1,startEpochMs:v2.startEpochMs,
      scheduledEndEpochMs:v2.endEpochMs,endEpochMs:v2.endEpochMs,timingPolicyVersion:2,settlementEpochMs:v2.settlementEpochMs,
      extensionsCount:0,revision:1,currentBid:0,highBidderAccountId:null,status:'OPEN'});
    engine.commit();
    new WeeklyCompetition(new FinancialGateway(engine)).activate('alice',v2.startEpochMs+1,()=>{});
    assert.equal(engine.getLedger().auctions.get(id1)!.timingPolicyVersion,2);
    assert.equal(engine.getLedger().auctions.get(id1)!.endEpochMs,v2.endEpochMs);
    assert.equal(engine.bidCrownAuction('alice',id1,10,1,1,v2.endEpochMs-1).ok,true);
    assert.equal(engine.bidCrownAuction('bob',id1,12,1,2,v2.endEpochMs).ok,false);
    assert.equal(engine.settleCrownAuction(id1,v2.settlementEpochMs).ok,true);
    const next=crownAuctionWindow('2026-10-26',2,3),opened=engine.openCrownAuction(next.endEpochMs-60000);
    assert.equal(opened.ok,true);if(!opened.ok||!opened.value)throw Error('New day did not open');
    assert.equal(opened.value.timingPolicyVersion,3);assert.equal(opened.value.endEpochMs,next.settlementEpochMs);
    const id=opened.value.id;
    assert.equal(engine.bidCrownAuction('alice',id,10,2,opened.value.revision,next.endEpochMs-1).ok,true);
    const saved=engine.getLedger().auctions.get(id)!;assert.equal(saved.extensionsCount,0);assert.equal(saved.endEpochMs,next.endEpochMs);
    assert.equal(engine.bidCrownAuction('bob',id,12,1,saved.revision,next.endEpochMs).ok,false);
    const cold=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow',maxBalanceCoins:1000});assert.equal(cold.initialize().ok,true);
    assert.equal(cold.getLedger().auctions.get(id1)!.timingPolicyVersion,2);assert.equal(cold.getLedger().auctions.get(id1)!.endEpochMs,v2.endEpochMs);
    assert.equal(cold.getLedger().auctions.get(id)!.timingPolicyVersion,3);assert.equal(cold.getLedger().auctions.get(id)!.endEpochMs,next.endEpochMs);
    assert.equal(cold.settleCrownAuction(id,next.endEpochMs).ok,true);assert.equal(cold.settleCrownAuction(id,next.endEpochMs+1).ok,true);
    assert.equal(cold.getLedger().auctionClaims.size,2);assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('preserves an already-open legacy auction extension and reserved bid across restart',()=>{
    const f=fixture();
    const current=f.engine.getLedger().auctions.get(f.id)!;
    const end=current.scheduledEndEpochMs+180_000;
    f.engine.getLedger().auctions.set(f.id,{...current,timingPolicyVersion:undefined,
      settlementEpochMs:undefined,endEpochMs:end,extensionsCount:1});
    f.engine.commit();
    assert.equal(f.engine.bidCrownAuction('alice',f.id,10,1,1,current.startEpochMs+1).ok,true);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow',maxBalanceCoins:1000});
    assert.equal(cold.initialize().ok,true);
    const saved=cold.getLedger().auctions.get(f.id)!;
    assert.equal(saved.endEpochMs,end);
    assert.equal(saved.extensionsCount,1);
    assert.equal(saved.highBidderAccountId,'alice');
    assert.equal(cold.getLedger().monetary.publicHeldCoins,10);
    assert.equal(cold.settleCrownAuction(f.id,end-1).ok,false);
    assert.equal(cold.settleCrownAuction(f.id,end).ok,true);
  });
  it('contains the exact 24-day calendar and handles Chicago DST boundaries without repeating day24',()=>{
    assert.equal(CROWN_LOTS.length,24);assert.equal(CROWN_LOTS[5].delivery,'BUNDLE');
    assert.equal(CROWN_LOTS[5].items.reduce((n,i)=>n+i.amount,0),64);
    const autumn=crownAuctionWindow('2026-10-31',2);assert.equal(autumn.endEpochMs-autumn.startEpochMs,22.5*3600000);
    assert.equal(crownDayAt('2026-10-26',crownAuctionWindow('2026-10-26',24).startEpochMs),24);
    assert.equal(crownDayAt('2026-10-26',crownAuctionWindow('2026-10-26',24).startEpochMs+86400000),null);
    assert.equal(crownMinimumBid(0),10);assert.equal(crownMinimumBid(10),12);assert.equal(crownMinimumBid(101),107);
  });
  it('same-bidder raises debit only the difference; an outbid player immediately receives available coins',()=>{
    const f=fixture();let a=f.engine.getLedger().auctions.get(f.id)!;
    assert.equal(f.engine.bidCrownAuction('alice',f.id,10,1,a.revision,f.window.startEpochMs+1).ok,true);
    a=f.engine.getLedger().auctions.get(f.id)!;
    assert.equal(f.engine.bidCrownAuction('alice',f.id,20,2,a.revision,f.window.startEpochMs+2).ok,true);
    assert.equal(f.engine.getAccount('alice')?.coins,980);
    assert.equal(f.engine.bidCrownAuction('bob',f.id,25,1,a.revision,f.window.startEpochMs+3).ok,true);
    assert.equal(f.engine.getAccount('alice')?.coins,1000);assert.equal(f.engine.getAccount('bob')?.coins,975);
    assert.equal(f.engine.getLedger().monetary.publicHeldCoins,25);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('rejects stale/replayed/underfunded/closed bids without charging twice',()=>{
    const f=fixture();const before=f.engine.getAccount('alice')!.coins;
    assert.equal(f.engine.bidCrownAuction('alice',f.id,9,1,1,f.window.startEpochMs).ok,false);
    assert.equal(f.engine.bidCrownAuction('alice',f.id,10,1,999,f.window.startEpochMs).ok,false);
    assert.equal(f.engine.getAccount('alice')?.coins,before);
    assert.equal(f.engine.bidCrownAuction('alice',f.id,10,1,1,f.window.startEpochMs).ok,true);
    assert.equal(f.engine.bidCrownAuction('alice',f.id,12,1,2,f.window.startEpochMs+1).ok,false);
    assert.equal(f.engine.bidCrownAuction('bob',f.id,12,1,2,f.window.endEpochMs).ok,false);
  });
  it('hard closes at21:30 without extensions and settles at22:00 exactly once for an offline winner',()=>{
    const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
    const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow',maxBalanceCoins:1000});
    assert.equal(engine.initialize().ok,true);
    inventory.getOrCreateInventory('alice').diamonds=100;assert.equal(engine.deposit('alice',100).ok,true);assert.equal(engine.activateBankCard('alice').ok,true);
    const v2=crownAuctionWindow('2026-10-26',1,2);
    assert.equal(engine.configureCrownCalendar('operator','season1','2026-10-26',v2.startEpochMs).ok,true);
    const id='crown:season1:1';
    engine.getLedger().auctions.set(id,{id,recordType:'AUCTION',calendarId:'season1',day:1,startEpochMs:v2.startEpochMs,
      scheduledEndEpochMs:v2.endEpochMs,endEpochMs:v2.endEpochMs,timingPolicyVersion:2,settlementEpochMs:v2.settlementEpochMs,
      extensionsCount:0,revision:1,currentBid:0,highBidderAccountId:null,status:'OPEN'});
    engine.commit();
    for(let i=0;i<6;i++){
      const a=engine.getLedger().auctions.get(id)!;
      assert.equal(engine.bidCrownAuction('alice',id,10+10*i,i+1,a.revision,a.endEpochMs-60000).ok,true);
    }
    const a=engine.getLedger().auctions.get(id)!;assert.equal(a.extensionsCount,0);assert.equal(a.endEpochMs,v2.endEpochMs);
    const cold=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    assert.equal(cold.settleCrownAuction(id,a.endEpochMs).ok,false);assert.equal(cold.settleCrownAuction(id,v2.settlementEpochMs-1).ok,false);
    assert.equal(cold.settleCrownAuction(id,v2.settlementEpochMs).ok,true);assert.equal(cold.settleCrownAuction(id,v2.settlementEpochMs+1).ok,true);
    assert.equal(cold.getLedger().auctionClaims.size,1);assert.equal(cold.getLedger().publicHolds.get('royal:free')?.coins,60);
    assert.equal(cold.getLedger().monetary.publicHeldCoins,60);assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('keeps an outbid refund backed when recipient available+pending balance is capped',()=>{
    const f=fixture(100);
    assert.equal(f.engine.bidCrownAuction('alice',f.id,10,1,1,f.window.startEpochMs).ok,true);
    assert.equal(f.engine.transferCoins('bob','alice',10,'1').ok,true);
    assert.equal(f.engine.bidCrownAuction('bob',f.id,12,1,2,f.window.startEpochMs+1).ok,true);
    const refund=Array.from(f.engine.getLedger().publicHolds.values()).find(h=>h.kind==='PROTECTED_REFUND')!;
    assert.equal(refund.coins,10);assert.equal(f.engine.collectProtectedRefund('alice',refund.holdId).ok,false);
    assert.equal(f.engine.transferCoins('alice','bob',10,'1').ok,true);
    assert.equal(f.engine.collectProtectedRefund('alice',refund.holdId).ok,true);
    assert.equal(f.engine.collectProtectedRefund('alice',refund.holdId).ok,false);
    assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('a failed bid final commit reloads the prior funded state and fences the account',()=>{
    const f=fixture(),save=f.storage.saveShard.bind(f.storage);
    f.storage.saveShard=(key,raw)=>{if(key==='econ_meta'&&JSON.parse(raw).phase==='FINAL')throw new Error('failed final');save(key,raw);};
    assert.equal(f.engine.bidCrownAuction('alice',f.id,10,1,1,f.window.startEpochMs).ok,false);f.storage.saveShard=save;
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    assert.equal(cold.getAccount('alice')?.coins,1000);assert.equal(cold.isAccountFenced('alice'),true);assert.deepEqual(crownBidderEvidence(cold.getLedger().publicHolds,f.id),[]);
    assert.equal(cold.getLedger().auctions.get(f.id)?.currentBid,0);
  });
  it('authorizes only the settled winner and delivers behind one durable native intent',()=>{
    const f=fixture();f.engine.bidCrownAuction('alice',f.id,10,1,1,f.window.startEpochMs);
    f.engine.settleCrownAuction(f.id,f.window.settlementEpochMs);
    const claim=[...f.engine.getLedger().auctionClaims.values()][0];let deliveries=0;
    const prepared={day:claim.day,manifest:'observed exact lot',hasCapacity:true,nativeQualified:true,deliver:()=>{deliveries++;return 'DELIVERED' as const;}};
    assert.equal(f.engine.deliverCrownClaim('bob',claim.id,prepared,f.window.settlementEpochMs).ok,false);
    assert.equal(deliveries,0);
    assert.equal(f.engine.deliverCrownClaim('alice',claim.id,prepared,f.window.settlementEpochMs).ok,true);
    assert.equal(f.engine.deliverCrownClaim('alice',claim.id,prepared,f.window.settlementEpochMs+1).ok,true);assert.equal(deliveries,1);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    assert.equal(cold.deliverCrownClaim('alice',claim.id,prepared,f.window.settlementEpochMs+2).ok,true);assert.equal(deliveries,1);
  });
  it('ambiguous item delivery blocks the claim and native retries across restart',()=>{
    const f=fixture();f.engine.bidCrownAuction('alice',f.id,10,1,1,f.window.startEpochMs);f.engine.settleCrownAuction(f.id,f.window.settlementEpochMs);
    const claim=[...f.engine.getLedger().auctionClaims.values()][0];let attempts=0;
    const prepared={day:claim.day,manifest:'native partial unknown',hasCapacity:true,nativeQualified:true,deliver:()=>{attempts++;throw Error('write then throw');}};
    assert.equal(f.engine.deliverCrownClaim('alice',claim.id,prepared,f.window.settlementEpochMs).ok,false);
    assert.equal(claim.status,'BLOCKED');assert.equal(f.engine.isAccountFenced('alice'),true);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    assert.equal(cold.deliverCrownClaim('alice',claim.id,prepared,f.window.settlementEpochMs+1).ok,false);assert.equal(attempts,1);
  });
  it('cold startup merges old and canonical Treasury backing exactly once without changing issuance',()=>{
    const f=fixture();const ledger=f.engine.getLedger();ledger.accounts.get('alice')!.coins-=40;
    ledger.publicHolds.set('royal_treasury',{holdId:'royal_treasury',kind:'ROYAL_TREASURY',coins:30,status:'HELD',revision:1,createdAt:1});
    ledger.publicHolds.set('royal:free',{holdId:'royal:free',kind:'ROYAL_TREASURY',coins:10,status:'HELD',revision:1,createdAt:1});
    ledger.monetary.publicHeldCoins=40;f.engine.commit();
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    assert.equal(cold.getLedger().publicHolds.get('royal:free')!.coins,40);assert.equal(cold.getLedger().publicHolds.has('royal_treasury'),false);
    const again=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(again.initialize().ok,true);
    assert.equal(again.getLedger().publicHolds.get('royal:free')!.coins,40);assert.equal(again.getDiagnostics().invariantHolds,true);
  });

});

describe('accepted bidder evidence',()=>{
 it('commits exact highest bids and bounded recent raises with escrow and survives cold restart',()=>{
  const f=fixture();
  for(let i=0;i<20;i++)assert.equal(f.engine.bidCrownAuction('alice',f.id,10+i*10,i+1,i+1,f.window.startEpochMs+i).ok,true);
  assert.equal(f.engine.bidCrownAuction('bob',f.id,220,1,21,f.window.startEpochMs+21).ok,true);
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow',maxBalanceCoins:1000});assert.equal(cold.initialize().ok,true);
  const rows=crownBidderEvidence(cold.getLedger().publicHolds,f.id);assert.deepEqual(rows.map(row=>[row.accountId,row.highest]),[['bob',220],['alice',200]]);assert.equal(rows[1].recent.length,16);assert.equal(rows[1].acceptedCount,20);
  assert.equal(cold.getAccount('alice')!.coins,1000);assert.equal(cold.getAccount('bob')!.coins,780);assert.equal(cold.getDiagnostics().invariantHolds,true);
  assert.equal(cold.bidCrownAuction('bob',f.id,230,1,22,f.window.startEpochMs+22).ok,false);assert.deepEqual(crownBidderEvidence(cold.getLedger().publicHolds,f.id),rows);
 });
});
