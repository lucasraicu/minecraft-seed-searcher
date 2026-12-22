// Patch 06: read-only "is there work?" prechecks used by the financial gameplay loop.
// Each precheck may answer "nothing to do" only when the authoritative call would change nothing,
// so every test drives the precheck and the original path side by side and compares outcomes.
import {describe,it} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway,ROYAL_FREE_HOLD} from '../../src/core/financial_gateway.js';
import {LotteryServices} from '../../src/core/lottery_services.js';
import {CombatServices} from '../../src/core/combat_services.js';
import {crownAuctionWindow} from '../../src/core/auction_calendar.js';
import {chicagoCivilToUtcEpoch as chicago} from '../../src/core/lottery_schedule.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from './mock_ports.js';

function engineFixture(accounts:string[],diamonds=100){
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
  const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  for(const id of accounts){inventory.getOrCreateInventory(id).diamonds=diamonds;assert.equal(engine.deposit(id,diamonds).ok,true);}
  return engine;
}
const countAudits=(engine:EconomyEngine)=>{
  let audits=0;const original=engine.getDiagnostics.bind(engine);
  engine.getDiagnostics=(()=>{audits++;return original();}) as typeof engine.getDiagnostics;
  return ()=>audits;
};

describe('Crown auction open precheck',()=>{
  it('answers false with no calendar, and openCrownAuction then returns ok(null) without a commit',()=>{
    const engine=engineFixture(['alice']),generation=engine.getLedger().generation;
    assert.equal(engine.crownAuctionOpenDue(Date.parse('2026-10-26T17:00:00Z')),false);
    const result=engine.openCrownAuction(Date.parse('2026-10-26T17:00:00Z'));
    assert.equal(result.ok,true);assert.equal(result.ok&&result.value,null);
    assert.equal(engine.getLedger().generation,generation);
  });
  it('matches openCrownAuction at every half hour across a season: false never commits, true opens or reports the pending prior auction',()=>{
    const engine=engineFixture(['alice','bob']);
    const first=crownAuctionWindow('2026-10-26',1,3);
    assert.equal(engine.configureCrownCalendar('operator','season1','2026-10-26',first.startEpochMs).ok,true);
    let opened=0,skipped=0;
    for(let now=first.startEpochMs-86_400_000;now<first.startEpochMs+9*86_400_000;now+=30*60_000){
      const due=engine.crownAuctionOpenDue(now),generation=engine.getLedger().generation,before=engine.getLedger().auctions.size;
      const result=engine.openCrownAuction(now);
      if(!due){
        skipped++;
        assert.equal(engine.getLedger().generation,generation,`no commit at ${new Date(now).toISOString()}`);
        assert.equal(engine.getLedger().auctions.size,before);
        assert.equal(result.ok,true,`skippable call must not be an error at ${new Date(now).toISOString()}`);
        continue;
      }
      if(result.ok&&result.value&&engine.getLedger().auctions.size===before+1)opened++;
      else assert.ok(!result.ok,'a due answer that did not open must be the existing prior-auction refusal');
      // Settle any auction past its settlement time so the next Crown day can open, as the gameplay loop does.
      for(const auction of engine.getLedger().auctions.values())
        if(auction.status==='OPEN'&&now>=(auction.settlementEpochMs??auction.endEpochMs))assert.equal(engine.settleCrownAuction(auction.id).ok,true);
    }
    assert.ok(opened>=2,`expected several Crown days to open, saw ${opened}`);
    assert.ok(skipped>opened*10,'most half hours have nothing to open');
  });
  it('answers true when the saved calendar cannot be read, so the caller keeps the authoritative path',()=>{
    const engine=engineFixture(['alice']);
    const first=crownAuctionWindow('2026-10-26',1,3);
    assert.equal(engine.configureCrownCalendar('operator','season1','2026-10-26',first.startEpochMs).ok,true);
    (engine.getLedger() as any).auctionCalendar={...engine.getLedger().auctionCalendar,firstChicagoDate:'not-a-date'};
    assert.equal(engine.crownAuctionOpenDue(first.startEpochMs),true);
  });
});

describe('Lottery idle precheck',()=>{
  const time=(month:number,day:number,hour=12,minute=0)=>chicago(2026,month,day,hour,minute).epochMs;
  function lotteryFixture(){
    const engine=engineFixture(['a','b','c','treasurer']);
    const gateway=new FinancialGateway(engine),service=new LotteryServices(gateway,()=>0.5);
    gateway.transact({issuer:'test_seed',sequence:1,body:{coins:500},now:time(10,26)},draft=>{
      draft.debit('treasurer',500);draft.put(ROYAL_FREE_HOLD,'ROYAL_TREASURY',500);return {funded:500};
    });
    return {engine,gateway,service};
  }
  const snapshot=(f:ReturnType<typeof lotteryFixture>,now:number)=>JSON.stringify({
    generation:f.engine.getLedger().generation,monetary:f.engine.getLedger().monetary,daily:f.service.daily(now),
    mega:f.service.megaClock()??null,notices:f.service.pendingNotices().map(n=>n.id),
    accounts:['a','b','c'].map(id=>f.engine.getAccount(id)?.coins),treasury:f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins,
  });
  it('produces the same Daily, Mega and balances as the always-audit path over two weeks of 37-minute ticks with purchases',()=>{
    const candidate=lotteryFixture(),reference=lotteryFixture();
    reference.service.hasDueWork=()=>true;// the original tick: always audit, then decide
    const audits=countAudits(candidate.engine);
    let quiet=0,due=0;
    for(let now=time(10,26,9);now<time(11,9,23);now+=37*60_000){
      for(const f of [candidate,reference])for(const id of ['a','b','c']){
        try{f.service.buyDaily(id,1,f.gateway.nextSequence(`daily:${id}`),now);}catch{/* closed hours and quotas refuse identically in both arms */}
      }
      const before=audits(),isDue=candidate.service.hasDueWork(now);
      candidate.service.tick(now);reference.service.tick(now);
      if(isDue)due++;else{quiet++;assert.equal(audits(),before,'a quiet tick runs no ledger audit');}
      assert.equal(snapshot(candidate,now),snapshot(reference,now),`diverged at ${new Date(now).toISOString()}`);
    }
    assert.ok(due>=3&&quiet>due*10,`expected mostly quiet ticks with some draws, saw due=${due} quiet=${quiet}`);
    assert.ok(candidate.service.daily(time(11,9,23)).round>3,'Daily rounds advanced during the run');
  });
  it('answers true before the first Daily round is saved',()=>{
    const f=lotteryFixture();
    assert.equal(f.service.hasDueWork(time(10,26)),true);
    f.service.tick(time(10,26));
    assert.equal(f.service.hasDueWork(time(10,26,12,1)),false);
  });
  it('an unready ledger is still refused: due work never bypasses readiness',()=>{
    const f=lotteryFixture(),generation=f.engine.getLedger().generation;
    Object.defineProperty(f.gateway,'ready',{get:()=>false});
    f.service.tick(time(10,26));
    assert.equal(f.engine.getLedger().generation,generation);
  });
});

describe('Arena queue idle precheck',()=>{
  const T=1793500000000;
  function arenaFixture(){
    const engine=engineFixture(['a','b','c']);
    const gateway=new FinancialGateway(engine),service=new CombatServices(gateway,2);
    return {engine,gateway,service};
  }
  it('is idle with no lobby, and advanceArenaQueue then returns without a transaction',()=>{
    const f=arenaFixture(),generation=f.engine.getLedger().generation;
    assert.equal(f.service.arenaQueueIdle(),true);
    assert.equal(f.service.arenaLobby(T),undefined);
    assert.equal(f.service.advanceArenaQueue(T,()=>true),undefined);
    assert.equal(f.engine.getLedger().generation,generation);
  });
  it('is not idle while a lobby is open, and becomes idle again once the expired lobby is resolved',()=>{
    const f=arenaFixture();
    assert.equal(f.service.joinArena('a','1v1',10,f.gateway.nextSequence('arena:a'),T,()=>true).queued,true);
    assert.equal(f.service.arenaQueueIdle(),false);
    const lobby=f.service.arenaLobby(T)!;assert.ok(lobby);
    f.service.advanceArenaQueue(lobby.expiresAt+1,()=>true);
    assert.equal(f.service.arenaLobby(lobby.expiresAt+2),undefined);
    assert.equal(f.service.arenaQueueIdle(),true);
  });
  it('answers not idle when the saved queue cannot be read',()=>{
    const f=arenaFixture();
    f.gateway.read=(()=>{throw Error('corrupt');}) as typeof f.gateway.read;
    assert.equal(f.service.arenaQueueIdle(),false);
  });
});
