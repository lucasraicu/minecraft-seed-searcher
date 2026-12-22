import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {LotteryServices} from '../../src/core/lottery_services.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore generated runtime fixture
import {mockControl,world} from '@minecraft/server';
import {WorldStoragePort} from '../../src/runtime/storage.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {MockInventoryPort,MockEscrowPort} from '../core/mock_ports.js';
import {crownAuctionWindow,CROWN_LOTS} from '../../src/core/auction_calendar.js';
test('actual WorldStoragePort capacity across the complete24day auction lifecycle',()=>{
 mockControl.reset();const storage=new WorldStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
 const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
 for(const id of ['native_a','native_b']){inventory.getOrCreateInventory(id).diamonds=2;assert.equal(engine.deposit(id,2).ok,true);}
 inventory.getOrCreateInventory('native_a').diamonds=1;assert.equal(engine.depositRoyalDiamonds('native_a',1,1).ok,true);
 const lottery=new LotteryServices(new FinancialGateway(engine),()=>.5),date=Date.parse('2026-10-26T17:00:00Z');lottery.tick(date);lottery.buyDaily('native_a',1,1,date);lottery.buyDaily('native_b',1,1,date);lottery.tick(Date.parse('2026-10-27T03:00:00Z'));
 inventory.getOrCreateInventory('winner').diamonds=100;assert.equal(engine.deposit('winner',100).ok,true);assert.equal(engine.activateBankCard('winner').ok,true);
 const first='2026-10-26';assert.equal(engine.configureCrownCalendar('operator','capacity',first,crownAuctionWindow(first,1).startEpochMs).ok,true);
 for(let day=1;day<=24;day++){
  const window=crownAuctionWindow(first,day),opened=engine.openCrownAuction(window.startEpochMs);
  assert.equal(opened.ok,true,`day${day}: ${!opened.ok?opened.error.message:''}`);if(!opened.ok||!opened.value)throw Error('Missing auction');
  const auction=opened.value;
  const bid=engine.bidCrownAuction('winner',auction.id,10,day,auction.revision,window.startEpochMs+1);assert.equal(bid.ok,true,`day${day}: ${!bid.ok?bid.error.message:''}`);
  const settled=engine.settleCrownAuction(auction.id,window.settlementEpochMs);assert.equal(settled.ok,true,`day${day}: ${!settled.ok?settled.error.message:''}`);
  const result=engine.deliverCrownClaim('winner',`claim:${auction.id}`,{day,manifest:JSON.stringify(CROWN_LOTS[day-1]),nativeQualified:true,hasCapacity:true,deliver:()=> 'DELIVERED'},window.settlementEpochMs);
  assert.equal(result.ok,true,`day${day}: ${!result.ok?result.error.message:''}; indexBytes=${String(world.getDynamicProperty('bedrock_econ:shard_index')).length}`);
 }
 assert.equal(engine.getLedger().auctionClaims.size,24);
});
