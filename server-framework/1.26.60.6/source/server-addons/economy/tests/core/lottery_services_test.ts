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
    f.service.tick(time(26,22));
    assert.throws(()=>f.service.buyDaily('c',5,1,time(26,23)),/closed at 22:00/);
    f.service.buyDaily('c',5,1,time(27,0));
    assert.equal(f.engine.getLedger().monetary.lotteryPotCoins,25);assert.equal(f.service.daily(time(27)).round,2);
    assert.throws(()=>f.service.buyDaily('c',1,2,time(25)),/clock/);
  });
  it('Mega skips the week if 200-coin Royal funding arrives at or after Saturday 12:00 Chicago',()=>{
    const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
    const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
    inventory.getOrCreateInventory('treasurer').diamonds=50;assert.equal(engine.deposit('treasurer',50).ok,true);
    const gateway=new FinancialGateway(engine),service=new LotteryServices(gateway,()=>0.5);
    service.tick(time(26));assert.equal(service.mega(),undefined);
    gateway.transact({issuer:'late_saturday_fund',sequence:1,body:{},now:time(31,12)},draft=>{
      draft.debit('treasurer',200);draft.put(ROYAL_FREE_HOLD,'ROYAL_TREASURY',200);return {};
    });
    service.tick(time(31,12));assert.equal(service.mega(),undefined);
    service.tick(chicago(2026,11,1,0,0).epochMs);assert.equal(service.mega()?.status,'OPEN');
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

import {selectMegaTicketIndex,computeMegaRoundSchedule,openMegaRound,purchaseMegaTickets,evaluateMegaDraw} from '../../src/core/mega_lottery.js';
import {MAX_HOLD_PAYLOAD_BYTES,jsonBytes} from '../../src/core/financial_state.js';
import {feeWeek,readWeeklyFees} from '../../src/core/weekly_fees.js';

function uuidBuyer(index:number):string {
  return `00000000-0000-4000-8000-${String(index).padStart(12,'0')}`;
}
function setupMegaFixture(buyerCount:number,diamondsEach=30,maxBalanceCoins?:number,rng:()=>number=()=>0) {
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
  const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow',...(maxBalanceCoins!==undefined?{maxBalanceCoins}:{})});
  assert.equal(engine.initialize().ok,true);
  for(let i=0;i<=buyerCount;i++) {
    const id=uuidBuyer(i);
    const diamonds=i===0?Math.max(20,diamondsEach):diamondsEach;
    inventory.getOrCreateInventory(id).diamonds=diamonds;
    assert.equal(engine.deposit(id,diamonds).ok,true);
  }
  const gateway=new FinancialGateway(engine),service=new LotteryServices(gateway,rng);
  const openNow=Date.UTC(2026,11,1,18); // Tuesday 2026-12-01 12:00 Chicago -> round mega-2026-12-05
  const due=Date.UTC(2026,11,6,4);      // Sunday 2026-12-06 04:00 UTC = Sat 2026-12-05 22:00 Chicago
  gateway.transact({issuer:'seed',sequence:1,body:{coins:200},now:openNow},draft=>{
    draft.debit(uuidBuyer(0),200);draft.put(ROYAL_FREE_HOLD,'ROYAL_TREASURY',200);return {seeded:200};
  });
  service.tick(openNow);
  return {storage,inventory,escrow,engine,gateway,service,openNow,due};
}
function assertHoldPayloadsBounded(engine:EconomyEngine) {
  for(const hold of engine.getLedger().publicHolds.values()) {
    if(hold.payload!==undefined) {
      assert.ok(jsonBytes(hold.payload)<=MAX_HOLD_PAYLOAD_BYTES,`Hold ${hold.holdId} payload exceeded ${MAX_HOLD_PAYLOAD_BYTES}`);
      if(hold.holdId==='lottery:mega'||hold.holdId.startsWith('lottery:mega:tickets:')) {
        assert.ok(jsonBytes(hold.payload)<=3600,`Mega hold ${hold.holdId} exceeded 3600-byte bound: ${jsonBytes(hold.payload)}`);
      }
    }
  }
}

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

describe('Mega settlement boundary, compatibility, claims, refunds and fault replay',()=>{
  it('settles already-saved 91-ticket candidate record (19,838 OPEN / 20,018 legacy DRAWN bytes) once-only preserving schedule, prize, escrow and ticket IDs',()=>{
    const f=setupMegaFixture(31,30,undefined,()=>0);
    for(let i=1;i<=31;i++) {
      const count=i<=30?3:1;
      const receipt=f.service.buyMega(uuidBuyer(i),count,1,f.openNow);
      assert.equal(receipt.tickets,count);assert.equal(receipt.cost,count*10);
    }
    const chunkedOpen=f.service.mega()!;
    assert.equal(chunkedOpen.tickets.length,91);
    assert.equal(chunkedOpen.distinctBuyerCount,31);
    // Construct the exact pre-fix single-hold legacy OPEN record (19,838 bytes OPEN -> 20,018 bytes DRAWN).
    let legacyRound=openMegaRound(computeMegaRoundSchedule(f.openNow),{freeTreasury:200,reservedAscension:0,ascensionClaims:0,backingDiamonds:0,revision:0}).nextRound;
    for(let i=1;i<=31;i++) {
      legacyRound=purchaseMegaTickets(legacyRound,uuidBuyer(i),i<=30?3:1,300,f.openNow).nextRound;
    }
    assert.equal(jsonBytes(JSON.stringify({version:1,data:legacyRound})),19838);
    const predictedLegacyDrawn=evaluateMegaDraw(legacyRound,f.due,{pickIndex:()=>0}).nextRound;
    assert.equal(jsonBytes(JSON.stringify({version:1,data:predictedLegacyDrawn})),20018);
    assert.deepEqual(chunkedOpen.tickets,legacyRound.tickets);

    // Inject the pre-fix single-hold OPEN record and cold-restart.
    f.gateway.transact({issuer:'legacy_snapshot',sequence:1,body:{legacy:true},now:f.openNow+1000},draft=>{
      for(const holdId of [...draft.holds.keys()])if(holdId.startsWith('lottery:mega:tickets:'))draft.removeEmpty(holdId);
      draft.state('lottery:mega',legacyRound);
      return {ok:true};
    });
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
    assert.equal(cold.initialize().ok,true);
    const coldService=new LotteryServices(new FinancialGateway(cold),()=>0);
    assert.equal(coldService.mega()!.tickets.length,91);
    assert.deepEqual(coldService.mega()!.tickets,legacyRound.tickets);

    // Settle the already-saved legacy OPEN candidate record.
    coldService.tick(f.due);
    const settled=coldService.mega()!;
    assert.equal(settled.status,'DRAWN');
    assert.deepEqual(settled.schedule,legacyRound.schedule);
    assert.equal(settled.tickets.length,91);
    assert.deepEqual(settled.tickets,legacyRound.tickets);
    assert.equal(settled.winnerAccountId,uuidBuyer(1));
    assert.equal(settled.winningTicketIndex,0);
    assert.equal(settled.winningTicketId,legacyRound.tickets[0].ticketId);
    assert.equal(settled.megaReservedPrize,0);
    assert.equal(settled.megaPrizeClaims,0);
    assert.equal(settled.megaRefundLiabilities,0);
    assert.equal(cold.getAccount(uuidBuyer(1))!.coins,470); // 300 - 30 + 200
    assert.equal(cold.getAccount(uuidBuyer(31))!.coins,290); // 300 - 10
    assert.equal(cold.getLedger().publicHolds.get('mega:prize')!.coins,0);
    assert.equal(cold.getLedger().publicHolds.get('mega:refunds')!.coins,0);
    assert.equal(cold.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,910);
    assert.equal(readWeeklyFees(cold.getLedger().publicHolds,feeWeek(f.due)).ticket,910);
    assertHoldPayloadsBounded(cold);

    const notices=coldService.pendingNotices();
    assert.equal(notices.length,1);
    assert.equal(notices[0].kind,'MEGA');
    assert.equal(notices[0].id,legacyRound.roundId);
    assert.equal(notices[0].accountId,uuidBuyer(1));
    assert.equal(notices[0].amount,200);
    assert.equal(notices[0].paidCoins,200);
    assert.equal(notices[0].pendingCoins,0);
    const receipt=coldService.takeNotice(notices[0].id,f.due+500);
    assert.equal(receipt.paidCoins,200);

    // Cold replay after settlement must be strictly once-only and clean up chunks next week.
    const cold2=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
    assert.equal(cold2.initialize().ok,true);
    const genAfterSettle=cold2.getLedger().generation;
    const cold2Service=new LotteryServices(new FinancialGateway(cold2),()=>{throw new Error('must not reroll');});
    cold2Service.tick(f.due+1000);
    assert.equal(cold2.getLedger().generation,genAfterSettle);
    assert.equal(cold2.getAccount(uuidBuyer(1))!.coins,470);
    assert.equal(cold2.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,910);
    assert.equal(cold2Service.pendingNotices().length,0);
    assert.equal(cold2.getDiagnostics().invariantHolds,true);

    // Next week opens cleanly and sweeps obsolete ticket chunks.
    const nextWeekOpen=f.due+86_400_000; // Sunday 22:00 Chicago
    cold2Service.tick(nextWeekOpen);
    assert.equal(cold2Service.mega()!.roundId,computeMegaRoundSchedule(nextWeekOpen).roundId);
    assert.equal(cold2Service.mega()!.status,'OPEN');
    assert.equal(cold2Service.mega()!.tickets.length,0);
    assert.equal([...cold2.getLedger().publicHolds.keys()].filter(k=>k.startsWith('lottery:mega:tickets:')).length,0);
    assert.equal(cold2.getDiagnostics().invariantHolds,true);
  });

  it('handles byte-adjacent legacy 20,000-byte OPEN state and scales fresh paid path to full 768-ticket capacity',()=>{
    // Part A: Byte-adjacent legacy OPEN hold right at 20,000 bytes migrates on buyMega and settles cleanly.
    const f1=setupMegaFixture(31,30,undefined,()=>0);
    for(let i=1;i<=30;i++)f1.service.buyMega(uuidBuyer(i),3,1,f1.openNow);
    const paddedBuyer='00000000-0000-4000-8000-000000000031-'+'x'.repeat(53);
    f1.inventory.getOrCreateInventory(paddedBuyer).diamonds=30;
    assert.equal(f1.engine.deposit(paddedBuyer,30).ok,true);
    f1.service.buyMega(paddedBuyer,1,1,f1.openNow);
    const expectedTickets=f1.service.mega()!.tickets;

    let nearLimitLegacy=openMegaRound(computeMegaRoundSchedule(f1.openNow),{freeTreasury:200,reservedAscension:0,ascensionClaims:0,backingDiamonds:0,revision:0}).nextRound;
    for(let i=1;i<=30;i++)nearLimitLegacy=purchaseMegaTickets(nearLimitLegacy,uuidBuyer(i),3,300,f1.openNow).nextRound;
    nearLimitLegacy=purchaseMegaTickets(nearLimitLegacy,paddedBuyer,1,300,f1.openNow).nextRound;
    const legacyBytes=jsonBytes(JSON.stringify({version:1,data:nearLimitLegacy}));
    assert.equal(legacyBytes,20000);
    assert.ok(jsonBytes(JSON.stringify({version:1,data:evaluateMegaDraw(nearLimitLegacy,f1.due,{pickIndex:()=>0}).nextRound}))>MAX_HOLD_PAYLOAD_BYTES);

    f1.gateway.transact({issuer:'legacy_edge',sequence:1,body:{bytes:legacyBytes},now:f1.openNow+500},draft=>{
      for(const holdId of [...draft.holds.keys()])if(holdId.startsWith('lottery:mega:tickets:'))draft.removeEmpty(holdId);
      draft.state('lottery:mega',nearLimitLegacy);
      return {ok:true};
    });
    // Buying another ticket past the 20,000-byte single-hold ceiling succeeds via chunked migration.
    const extraBuyer=uuidBuyer(32);
    f1.inventory.getOrCreateInventory(extraBuyer).diamonds=30;
    assert.equal(f1.engine.deposit(extraBuyer,30).ok,true);
    f1.service.buyMega(extraBuyer,1,1,f1.openNow+1000);
    assert.equal(f1.service.mega()!.tickets.length,92);
    assert.deepEqual(f1.service.mega()!.tickets.slice(0,91),expectedTickets);
    assertHoldPayloadsBounded(f1.engine);
    f1.service.tick(f1.due);
    assert.equal(f1.service.mega()!.status,'DRAWN');
    assert.equal(f1.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,920);
    assert.equal(f1.engine.getDiagnostics().invariantHolds,true);

    // Part A2: Byte-adjacent legacy OPEN hold at exactly 20,000 bytes also settles directly via tick(due).
    const f1b=setupMegaFixture(31,30,undefined,()=>0);
    for(let i=1;i<=30;i++)f1b.service.buyMega(uuidBuyer(i),3,1,f1b.openNow);
    f1b.inventory.getOrCreateInventory(paddedBuyer).diamonds=30;
    assert.equal(f1b.engine.deposit(paddedBuyer,30).ok,true);
    f1b.service.buyMega(paddedBuyer,1,1,f1b.openNow);
    f1b.gateway.transact({issuer:'legacy_edge_settle',sequence:1,body:{bytes:legacyBytes},now:f1b.openNow+500},draft=>{
      for(const holdId of [...draft.holds.keys()])if(holdId.startsWith('lottery:mega:tickets:'))draft.removeEmpty(holdId);
      draft.state('lottery:mega',nearLimitLegacy);
      return {ok:true};
    });
    f1b.service.tick(f1b.due);
    assert.equal(f1b.service.mega()!.status,'DRAWN');
    assert.equal(f1b.service.mega()!.tickets.length,91);
    assert.deepEqual(f1b.service.mega()!.tickets,expectedTickets);
    assert.equal(f1b.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,910);
    assertHoldPayloadsBounded(f1b.engine);
    assert.equal(f1b.engine.getDiagnostics().invariantHolds,true);

    // Part B: Fresh paid path scales across chunk boundaries up to full 768-ticket capacity (256 UUID buyers * 3 tickets).
    const f2=setupMegaFixture(257,3,undefined,()=>767.5/4294967296);
    let chunk0PayloadBefore:string|undefined;
    for(let i=1;i<=256;i++) {
      f2.service.buyMega(uuidBuyer(i),3,1,f2.openNow);
      if(i===6)chunk0PayloadBefore=f2.engine.getLedger().publicHolds.get('lottery:mega:tickets:0')!.payload;
    }
    assert.equal(f2.engine.getLedger().publicHolds.get('lottery:mega:tickets:0')!.payload,chunk0PayloadBefore);
    assert.throws(()=>f2.service.buyMega(uuidBuyer(257),1,1,f2.openNow),/Mega ticket capacity reached/);
    const fullRound=f2.service.mega()!;
    assert.equal(fullRound.tickets.length,768);
    assert.equal(fullRound.distinctBuyerCount,256);
    assert.equal(f2.engine.getLedger().publicHolds.get('mega:refunds')!.coins,7680);
    assertHoldPayloadsBounded(f2.engine);

    const readHold=f2.service.gateway.read.bind(f2.service.gateway);
    const observedHolds:string[]=[];
    f2.service.gateway.read=<T>(key:string):T|undefined=>{
      observedHolds.push(key);
      return readHold<T>(key);
    };
    f2.service.tick(f2.openNow);
    assert.ok(observedHolds.includes('lottery:mega'));
    assert.equal(observedHolds.some(key=>key.startsWith('lottery:mega:tickets:')),false);

    f2.service.tick(f2.due);
    const drawn768=f2.service.mega()!;
    assert.equal(drawn768.status,'DRAWN');
    assert.equal(drawn768.tickets.length,768);
    const expectedIndex=767;
    assert.equal(drawn768.winningTicketIndex,expectedIndex);
    assert.equal(drawn768.winnerAccountId,uuidBuyer(Math.floor(expectedIndex/3)+1));
    assert.equal(f2.engine.getAccount(drawn768.winnerAccountId!)!.coins,200); // 30 - 30 + 200
    assert.equal(f2.engine.getLedger().publicHolds.get('mega:prize')!.coins,0);
    assert.equal(f2.engine.getLedger().publicHolds.get('mega:refunds')!.coins,0);
    assert.equal(f2.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,7680);
    assertHoldPayloadsBounded(f2.engine);

    const cold=new EconomyEngine(f2.storage,f2.escrow,f2.inventory,{storageBackend:'cow'});
    assert.equal(cold.initialize().ok,true);
    const gen=cold.getLedger().generation;
    const coldService=new LotteryServices(new FinancialGateway(cold),()=>{throw new Error('must not reroll');});
    coldService.tick(f2.due+1000);
    assert.equal(cold.getLedger().generation,gen);
    assert.equal(coldService.mega()!.tickets.length,768);
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });

  it('protects full-wallet winner prize as pending claim until headroom opens and never duplicates on replay',()=>{
    const f=setupMegaFixture(31,50,500,()=>0); // maxBalanceCoins = 500; each buyer starts with 500 coins
    for(let i=1;i<=31;i++)f.service.buyMega(uuidBuyer(i),i<=30?3:1,1,f.openNow);
    // Winner (buyer 1) spent 30c -> has 470c; 470 + 200 = 670 > 500, so full prize moves to PROTECTED_REFUND claim.
    assert.equal(f.engine.getAccount(uuidBuyer(1))!.coins,470);
    f.service.tick(f.due);
    const round=f.service.mega()!;
    assert.equal(round.status,'DRAWN');
    assert.equal(round.winnerAccountId,uuidBuyer(1));
    assert.equal(f.engine.getAccount(uuidBuyer(1))!.coins,470);
    const claimId=`claim:${round.roundId}:${uuidBuyer(1)}`;
    const claimHold=f.engine.getLedger().publicHolds.get(claimId)!;
    assert.equal(claimHold.kind,'PROTECTED_REFUND');
    assert.equal(claimHold.ownerAccountId,uuidBuyer(1));
    assert.equal(claimHold.coins,200);
    assert.equal(f.engine.getLedger().publicHolds.get('mega:prize')!.coins,0);
    assert.equal(f.engine.getLedger().publicHolds.get('mega:refunds')!.coins,0);
    assert.equal(f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,910);

    const notice=f.service.pendingNotices().find(n=>n.id===round.roundId)!;
    assert.equal(notice.paidCoins,0);
    assert.equal(notice.pendingCoins,200);
    assert.equal(notice.claimId,claimId);

    // Cold replay does not recreate claim or double-pay.
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow',maxBalanceCoins:500});
    assert.equal(cold.initialize().ok,true);
    const coldGateway=new FinancialGateway(cold);
    const coldService=new LotteryServices(coldGateway,()=>{throw new Error('must not reroll');});
    const gen=cold.getLedger().generation;
    coldService.tick(f.due+1000);
    assert.equal(cold.getLedger().generation,gen);

    // Buyer 1 spends 200c -> drops to 270c -> retryClaims settles the protected 200c claim once.
    coldGateway.transact({issuer:'spend',sequence:1,body:{amount:200},now:f.due+2000},draft=>{
      draft.debit(uuidBuyer(1),200);draft.put(ROYAL_FREE_HOLD,'ROYAL_TREASURY',(draft.hold(ROYAL_FREE_HOLD)?.coins??0)+200);return {spent:200};
    });
    const claimed=coldGateway.retryClaims(uuidBuyer(1),f.due+3000);
    assert.equal(claimed.paidCoins,200);
    assert.equal(claimed.pendingCoins,0);
    assert.equal(cold.getAccount(uuidBuyer(1))!.coins,470);
    assert.equal(cold.getLedger().publicHolds.get(claimId)!.coins,0);
    assert.deepEqual(coldGateway.retryClaims(uuidBuyer(1),f.due+4000),{paidCoins:0,pendingCoins:0});
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });

  it('refunds failed quorum cleanly including pending claim for full-wallet buyer and rejects duplicate refund on cold replay',()=>{
    const f=setupMegaFixture(3,50,500,()=>0); // maxBalanceCoins = 500
    f.service.buyMega(uuidBuyer(1),3,1,f.openNow); // 500 -> 470
    f.service.buyMega(uuidBuyer(2),2,1,f.openNow); // 500 -> 480
    // Refill buyer 1 to 490 (only 10 room < 30 refund) and withdraw buyer 3 to stay under cap.
    f.gateway.transact({issuer:'topup',sequence:1,body:{to:uuidBuyer(1)},now:f.openNow+100},draft=>{
      draft.debit(uuidBuyer(3),20);draft.account(uuidBuyer(1)).coins+=20;return {ok:true};
    });
    assert.equal(f.engine.getAccount(uuidBuyer(1))!.coins,490);
    assert.equal(f.engine.getAccount(uuidBuyer(2))!.coins,480);

    f.service.tick(f.due);
    const cancelled=f.service.mega()!;
    assert.equal(cancelled.status,'CANCELLED');
    assert.equal(cancelled.megaReservedPrize,0);
    assert.equal(cancelled.megaRefundLiabilities,0);
    assert.equal(f.engine.getLedger().publicHolds.get('mega:prize')!.coins,0);
    assert.equal(f.engine.getLedger().publicHolds.get('mega:refunds')!.coins,0);
    assert.equal(f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,200);
    // Buyer 2 refunded immediately; Buyer 1 protected in claim hold.
    assert.equal(f.engine.getAccount(uuidBuyer(2))!.coins,500);
    assert.equal(f.engine.getAccount(uuidBuyer(1))!.coins,490);
    const refundClaimId=`claim:${cancelled.roundId}:refund:${uuidBuyer(1)}`;
    assert.equal(f.engine.getLedger().publicHolds.get(refundClaimId)!.coins,30);
    assert.equal(cancelled.refunds!.find(r=>r.accountId===uuidBuyer(1))!.status,'PENDING');
    assert.equal(cancelled.refunds!.find(r=>r.accountId===uuidBuyer(2))!.status,'CREDITED');
    assert.equal(f.service.pendingNotices().filter(n=>n.kind==='MEGA_CANCELLED').length,1);

    // Cold replay does not double refund; buyer 1 can claim once headroom opens.
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow',maxBalanceCoins:500});
    assert.equal(cold.initialize().ok,true);
    const coldGateway=new FinancialGateway(cold);
    const coldService=new LotteryServices(coldGateway,()=>0);
    const gen=cold.getLedger().generation;
    coldService.tick(f.due+1000);
    assert.equal(cold.getLedger().generation,gen);
    coldGateway.transact({issuer:'make_room',sequence:1,body:{amount:50},now:f.due+2000},draft=>{
      draft.debit(uuidBuyer(1),50);draft.put(ROYAL_FREE_HOLD,'ROYAL_TREASURY',(draft.hold(ROYAL_FREE_HOLD)?.coins??0)+50);return {ok:true};
    });
    const claimed=coldGateway.retryClaims(uuidBuyer(1),f.due+3000);
    assert.equal(claimed.paidCoins,30);
    assert.equal(claimed.pendingCoins,0);
    assert.equal(cold.getAccount(uuidBuyer(1))!.coins,470);
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });

  it('recovers cleanly from injected storage faults before settlement commit, before notice acknowledgement, and after acknowledgement',()=>{
    const f=setupMegaFixture(31,30,undefined,()=>0);
    // Fault 1: Injected fault during buyMega before econ_meta publish -> rolled back on cold restart, retry succeeds once.
    const origSave=f.storage.saveShard.bind(f.storage);
    f.storage.saveShard=(key,raw)=>{if(key==='econ_meta')throw new Error('injected buy fault');origSave(key,raw);};
    assert.throws(()=>f.service.buyMega(uuidBuyer(1),3,1,f.openNow),/injected buy fault/);
    assert.equal(f.engine.isFrozen(),true);
    f.storage.saveShard=origSave;
    const coldAfterBuyFault=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
    assert.equal(coldAfterBuyFault.initialize().ok,true);
    const s1=new LotteryServices(new FinancialGateway(coldAfterBuyFault),()=>0);
    assert.equal(coldAfterBuyFault.getAccount(uuidBuyer(1))!.coins,300);
    assert.equal(s1.mega()!.tickets.length,0);

    // Complete 91 ticket purchases and verify replay with same sequence returns cached receipt without double charge.
    const firstReceipt=s1.buyMega(uuidBuyer(1),3,1,f.openNow);
    assert.deepEqual(s1.buyMega(uuidBuyer(1),3,1,f.openNow),firstReceipt);
    assert.equal(coldAfterBuyFault.getAccount(uuidBuyer(1))!.coins,270);
    for(let i=2;i<=31;i++)s1.buyMega(uuidBuyer(i),i<=30?3:1,1,f.openNow);
    assert.equal(s1.mega()!.tickets.length,91);

    // Fault 2: Injected fault during settlement tick(due) before econ_meta publish -> cold restart stays OPEN, retries and settles once.
    f.storage.saveShard=(key,raw)=>{if(key==='econ_meta')throw new Error('injected settle fault');origSave(key,raw);};
    assert.throws(()=>s1.tick(f.due),/injected settle fault/);
    assert.equal(coldAfterBuyFault.isFrozen(),true);
    f.storage.saveShard=origSave;
    const coldAfterSettleFault=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
    assert.equal(coldAfterSettleFault.initialize().ok,true);
    const s2=new LotteryServices(new FinancialGateway(coldAfterSettleFault),()=>0);
    assert.equal(s2.mega()!.status,'OPEN');
    assert.equal(s2.mega()!.tickets.length,91);
    assert.equal(coldAfterSettleFault.getAccount(uuidBuyer(1))!.coins,270);
    assert.equal(coldAfterSettleFault.getLedger().publicHolds.get('mega:prize')!.coins,200);
    assert.equal(coldAfterSettleFault.getLedger().publicHolds.get('mega:refunds')!.coins,910);

    s2.tick(f.due+100);
    assert.equal(s2.mega()!.status,'DRAWN');
    assert.equal(coldAfterSettleFault.getAccount(uuidBuyer(1))!.coins,470);
    assert.equal(coldAfterSettleFault.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,910);
    const roundId=s2.mega()!.roundId;

    // Fault 3: Injected fault during takeNotice before econ_meta publish (before acknowledgement) -> notice preserved, no duplicate draw.
    f.storage.saveShard=(key,raw)=>{if(key==='econ_meta')throw new Error('injected ack fault');origSave(key,raw);};
    assert.throws(()=>s2.takeNotice(roundId,f.due+200),/injected ack fault/);
    f.storage.saveShard=origSave;
    const coldBeforeAck=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
    assert.equal(coldBeforeAck.initialize().ok,true);
    const s3=new LotteryServices(new FinancialGateway(coldBeforeAck),()=>{throw new Error('must not reroll');});
    s3.tick(f.due+300);
    assert.equal(coldBeforeAck.getAccount(uuidBuyer(1))!.coins,470);
    assert.equal(s3.pendingNotices().length,1);
    const acked=s3.takeNotice(roundId,f.due+400);
    assert.equal(acked.paidCoins,200);

    // Fault 4: Cold replay AFTER acknowledgement -> notice remains retired, no duplicate draw or payment.
    const coldAfterAck=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
    assert.equal(coldAfterAck.initialize().ok,true);
    const gen=coldAfterAck.getLedger().generation;
    const s4=new LotteryServices(new FinancialGateway(coldAfterAck),()=>{throw new Error('must not reroll');});
    s4.tick(f.due+500);
    assert.equal(coldAfterAck.getLedger().generation,gen);
    assert.equal(s4.pendingNotices().length,0);
    assert.throws(()=>s4.takeNotice(roundId,f.due+600),/Notice already attempted/);
    assert.equal(coldAfterAck.getAccount(uuidBuyer(1))!.coins,470);
    assert.equal(coldAfterAck.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,910);
    assert.equal(coldAfterAck.getDiagnostics().invariantHolds,true);
  });
});
