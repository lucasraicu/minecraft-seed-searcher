import { describe,it } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyEngine } from '../../src/core/engine.js';
import { FinancialGateway,ROYAL_FREE_HOLD } from '../../src/core/financial_gateway.js';
import { LotteryServices,nextDailyDraw } from '../../src/core/lottery_services.js';
import { chicagoCivilToUtcEpoch as chicago } from '../../src/core/lottery_schedule.js';
import { MockStoragePort,MockInventoryPort,MockEscrowPort } from './mock_ports.js';
const time=(day:number,hour=12,minute=0)=>chicago(2026,10,day,hour,minute).epochMs;
function fixture() {
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
  const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  for(const name of ['a','b','c','treasurer']){inventory.getOrCreateInventory(name).diamonds=100;assert.equal(engine.deposit(name,100).ok,true);}
  const gateway=new FinancialGateway(engine),service=new LotteryServices(gateway,()=>0.5);
  gateway.transact({issuer:'test_seed',sequence:1,body:{coins:500},now:time(26)},draft=>{
    draft.debit('treasurer',500);draft.put(ROYAL_FREE_HOLD,'ROYAL_TREASURY',500);return {funded:500};
  });
  return {engine,storage,inventory,escrow,gateway,service};
}
describe('Real bank-backed Daily and weekly Mega lifecycle',()=>{
  it('Daily admits 5 tickets per Chicago day, retains paid entries on failed quorum and pays once after restart',()=>{
    const f=fixture();f.service.tick(time(26));
    const before=f.engine.getAccount('a')!.coins;
    assert.equal(f.service.buyDaily('a',5,1,time(26)).cost,25);
    assert.throws(()=>f.service.buyDaily('a',1,2,time(26)),/Maximum 5/);
    f.service.tick(time(26,22));assert.equal(f.service.daily(time(27)).tickets[0].tickets,5);
    assert.equal(f.engine.getLedger().monetary.lotteryPotCoins,25);
    f.service.buyDaily('a',5,2,time(27));assert.equal(f.service.dailyTicketsToday('a',time(27)),5);
    f.service.buyDaily('b',1,1,time(27));
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const next=new LotteryServices(new FinancialGateway(cold),()=>0.5);next.tick(time(27,22));
    assert.equal(next.daily(time(27,23)).tickets.length,0);
    assert.equal(next.daily(time(27,23)).lastDraw!.prize,55);
    const generation=cold.getLedger().generation;next.tick(time(27,22));assert.equal(cold.getLedger().generation,generation);
    assert.equal(cold.getDiagnostics().invariantHolds,true);assert.equal(f.engine.getAccount('a')!.coins,before-50);
    assert.equal(next.pendingNotices().filter(n=>n.kind==='DAILY').length,1);
  });
  it('Saturday disables Daily, preserves Friday carryover and uses Sunday 10 PM as its next opportunity',()=>{
    const f=fixture();f.service.tick(time(30));f.service.buyDaily('a',1,1,time(30));f.service.tick(time(30,22));
    assert.equal(f.service.daily(time(31)).nextDraw,chicago(2026,11,1,22,0).epochMs);
    const before=f.engine.getAccount('b')!.coins;
    assert.throws(()=>f.service.buyDaily('b',1,1,time(31)),/Saturday/);
    f.service.tick(time(31,22));assert.equal(f.service.daily(time(31)).tickets.length,1);
    assert.equal(f.engine.getAccount('b')!.coins,before);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('Mega protects all ticket payments, cancels Saturday without moving the draw and refunds exactly once',()=>{
    const f=fixture();f.service.tick(time(26));
    assert.equal(f.engine.getLedger().publicHolds.get('mega:prize')!.coins,200);
    const before=f.engine.getAccount('a')!.coins;
    f.service.buyMega('a',3,1,time(26));assert.equal(f.engine.getAccount('a')!.coins,before-30);
    assert.equal(f.engine.getLedger().publicHolds.get('mega:refunds')!.coins,30);
    assert.equal(f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,300);
    assert.throws(()=>f.service.buyMega('a',1,2,time(26)),/limit|maximum|Maximum|3/i);
    f.service.tick(time(31,22));assert.equal(f.service.mega()!.status,'CANCELLED');
    assert.equal(f.engine.getAccount('a')!.coins,before);assert.equal(f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,500);
    const generation=f.engine.getLedger().generation;f.service.tick(time(31,23));assert.equal(f.engine.getLedger().generation,generation);
    assert.equal(f.engine.getDiagnostics().invariantHolds,true);
    f.service.tick(chicago(2026,11,1,0,0).epochMs);assert.equal(f.service.mega()!.status,'OPEN');
    assert.equal(f.service.mega()!.tickets.length,0);
  });
  it('Mega pays a fixed winner once; refundable ticket receipts enter Treasury only after a successful draw',()=>{
    const f=fixture();f.service.tick(time(26));
    for(const account of ['a','b','c'])f.service.buyMega(account,1,1,time(26));
    assert.equal(f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,300);
    f.service.tick(time(31,22));const round=f.service.mega()!;
    assert.equal(round.status,'DRAWN');assert.equal(round.megaPrizeClaims,0);
    assert.equal(f.engine.getAccount(round.winnerAccountId!)!.coins,1190);
    assert.equal(f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,330);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const next=new LotteryServices(new FinancialGateway(cold),()=>{throw new Error('must not reroll');});next.tick(time(31,23));
    assert.equal(next.mega()!.winnerAccountId,round.winnerAccountId);assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('draw funds after the successful 10 PM opportunity belong to the next active Daily round; clock rollback cannot re-open quota',()=>{
    const f=fixture();f.service.tick(time(26));f.service.buyDaily('a',1,1,time(26));f.service.buyDaily('b',1,1,time(26));
    f.service.tick(time(26,22));f.service.buyDaily('c',5,1,time(26,23));
    assert.equal(f.engine.getLedger().monetary.lotteryPotCoins,25);assert.equal(f.service.daily(time(27)).round,2);
    assert.throws(()=>f.service.buyDaily('c',1,2,time(25)),/clock/);
  });
  it('invalid draw entropy cannot debit prize holds or publish a fabricated winner',()=>{
    const f=fixture();const bad=new LotteryServices(f.gateway,()=>NaN);bad.tick(time(26));
    bad.buyDaily('a',1,1,time(26));bad.buyDaily('b',1,1,time(26));
    assert.throws(()=>bad.tick(time(26,22)),/entropy/);
    assert.equal(bad.daily(time(26)).lastDraw,undefined);assert.equal(f.engine.getLedger().monetary.lotteryPotCoins,10);
    assert.equal(f.engine.isFrozen(),false);
  });
  it('Chicago DST and exact draw close use civil time rather than 24-hour arithmetic',()=>{
    const before=chicago(2026,10,30,22,0).epochMs;
    assert.equal(nextDailyDraw(before,true),chicago(2026,11,1,22,0).epochMs);
    assert.equal(nextDailyDraw(chicago(2026,11,1,22,0).epochMs,true),chicago(2026,11,2,22,0).epochMs);
  });
});
it('approved Daily ticket payments fill the100coin prize cap then replenish Treasury without burning',()=>{
 const f=fixture(),now=time(26);f.service.tick(now);
 f.gateway.transact({issuer:'test_fee_funding',sequence:1,body:{coins:98},now},draft=>{
  draft.debit('treasurer',98);draft.routeFee(98,'marketTax',now);return {funded:98};
 });
 const treasury=f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,burned=f.engine.getLedger().monetary.ticketBurnCoins;
 f.service.buyDaily('a',2,1,now);
 assert.equal(f.engine.getLedger().monetary.lotteryPotCoins,100);
 assert.equal(f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,treasury+8);
 assert.equal(f.engine.getLedger().monetary.ticketBurnCoins,burned);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});

import {selectMegaTicketIndex} from '../../src/core/mega_lottery.js';
it('every integer ticket index remains reachable through the maximum pool size',()=>{
 let index=0;const picker={pickIndex:()=>index};
 for(let size=2;size<=768;size++)for(index=0;index<size;index++)assert.equal(selectMegaTicketIndex(size,picker),index);
 assert.throws(()=>selectMegaTicketIndex(22,{pickIndex:()=>22}),/outside/);
});
it('integer winner 15 of 22 receives the actual bank-backed Mega payout',()=>{
 const f=fixture(),service=new LotteryServices(f.gateway,()=>15.5/4294967296);
 service.tick(time(26));
 for(let i=0;i<22;i++){
  const name='buyer'+i;
  f.inventory.getOrCreateInventory(name).diamonds=10;
  assert.ok(f.engine.deposit(name,10).ok);
  service.buyMega(name,1,1,time(26));
 }
 service.tick(time(31,22));
 assert.equal(service.mega()!.winnerAccountId,'buyer15');
 assert.equal(f.engine.getAccount('buyer15')!.coins,290);
 assert.equal(f.engine.getAccount('buyer14')!.coins,90);
});
