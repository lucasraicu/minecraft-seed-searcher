import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CombatServices} from '../../src/core/combat_services.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway,ROYAL_FREE_HOLD} from '../../src/core/financial_gateway.js';
import {WeeklyCompetition} from '../../src/core/weekly_competition.js';
import {LotteryServices} from '../../src/core/lottery_services.js';
import {bountyScheduleForTerms,personalCycleTerms,type CombatTermsVersion} from '../../src/core/competitive_policy.js';
import {chicagoCivilToUtcEpoch} from '../../src/core/lottery_schedule.js';
import {CYCLE_FUNDING_SHORTAGE} from '../../src/core/treasury_policy.js';
import {MockEscrowPort,MockInventoryPort,MockStoragePort} from './mock_ports.js';

const T=chicagoCivilToUtcEpoch(2026,11,2,12,0).epochMs;

function fundedFixture(treasuryCoins:number,walletCap=2000,hunterCoins=400){
  const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort();
  const config={storageBackend:'cow' as const,maxBalanceCoins:walletCap};
  const cold=()=>{
    const engine=new EconomyEngine(storage,escrow,inventory,config);
    assert.equal(engine.initialize().ok,true);
    return {engine,gateway:new FinancialGateway(engine)};
  };
  const {engine,gateway}=cold();
  const deposit=(account:string,coins:number)=>{
    inventory.getOrCreateInventory(account).diamonds=coins/10;
    assert.equal(engine.deposit(account,coins/10).ok,true);
  };
  deposit('hunter',hunterCoins);
  deposit('another',20);
  deposit('poster',250);
  for(let n=0;n<10;n++)deposit(`victim${n}`,10);
  engine.getOrCreateAccount('staff','Staff');
  inventory.getOrCreateInventory('staff').diamonds=treasuryCoins/10;
  assert.equal(engine.depositRoyalDiamonds('staff',treasuryCoins/10,1).ok,true);
  new WeeklyCompetition(gateway).activate('staff',T-5*86_400_000,()=>{});
  return {engine,gateway,cold,escrow,inventory,storage};
}

function capture(service:CombatServices,victim:string,killer:string,now:number) {
  const lifeSequence=service.beginLife(victim,true,now);
  const hunterLife=service.beginLife(killer,false,now);
  const event={victim,killer,killerLifeSequence:hunterLife,lifeSequence,now,serverVerified:true,wilderness:true};
  service.pendingDeath(event);
  return event;
}

for(const version of [1,2,3] as const){
  test(`saved v${version} streak pays its own Ascension terms across two cold restarts`,()=>{
    const clock=Date.now;
    let now=T;
    Date.now=()=>now;
    try{
      const v3=version===3;
      const f=fundedFixture(3000,v3?500:2000,v3?500:400);
      let {gateway,engine}=f;
      let current:CombatTermsVersion=version;
      let service=new CombatServices(gateway,current);
      const terms=personalCycleTerms(version);
      service.postBounty('poster','hunter',20,1,now);
      for(let n=0;n<10;n++){
        now=T+n*1000;
        const victim=`victim${n}`;
        if(version===1){
          service.postBounty('poster',victim,10,n+2,now);
          service.acceptHunt('hunter',victim,n+1,now);
        }
        const event=capture(service,victim,'hunter',now);
        if(n===0&&version!==1){
          assert.equal(service.profile('hunter').cycle?.termsVersion,version);
          assert.equal(engine.getLedger().publicHolds.get('royal:streak:hunter')?.coins,terms.reserveCoins);
        }
        if(n===3){
          ({gateway,engine}=f.cold());
          current=3;
          service=new CombatServices(gateway,current);
        }
        if(n===4){
          assert.equal(service.profile('hunter').cycle!.termsVersion,version);
          assert.equal(service.profile('hunter').cycle!.civicTopupCoins,terms.survivalTopUpCoins);
          service.resolvePendingDeaths(now);
          assert.equal(service.bounties().find(row=>row.target==='hunter')?.civic,terms.civicHunterCoins);
          continue;
        }
        if(n===9){
          const before=engine.getAccount('hunter')!.coins;
          ({gateway,engine}=f.cold());
          service=new CombatServices(gateway,current);
          assert.equal(engine.getAccount('hunter')!.coins,before,'Captured awards are still held before settlement');
          service.resolvePendingDeaths(now);
          const paid=engine.getAccount('hunter')!.coins;
          const outcome=service.wildernessDeath(event);
          service.resolvePendingDeaths(now);
          assert.equal(outcome.ascension,true);
          assert.equal(engine.getAccount('hunter')!.coins,paid);
        }else{
          service.resolvePendingDeaths(now);
        }
      }
      ({gateway,engine}=f.cold());
      service=new CombatServices(gateway,current);
      const receipt=new LotteryServices(gateway).pendingNotices();
      const saved=[...engine.getLedger().publicHolds.keys()].filter(key=>key.startsWith('notice:')).map(key=>gateway.read<import('../../src/core/lottery_services.js').RewardNotice>(key)!);
      assert.ok(receipt.length>0);
      const ascension=saved.filter(row=>row.kind==='ASCENSION');
      assert.equal(ascension.length,1);
      assert.equal(ascension[0].amount,terms.ascensionCoins+terms.civicHunterCoins+20);
      assert.equal(ascension[0].pendingCoins,v3?245:0);
      if(v3){
        assert.equal(engine.getAccount('hunter')!.coins,500);
        assert.equal(engine.getLedger().publicHolds.get(ascension[0].claimId!)?.coins,245);
        assert.equal(engine.transferCoins('hunter','another',245,'1').ok,true);
        assert.equal(gateway.retryClaims('hunter',now+1).paidCoins,245);
        assert.equal(gateway.retryClaims('hunter',now+2).paidCoins,0);
        assert.equal(engine.getAccount('hunter')!.coins,500);
        assert.equal(engine.getLedger().publicHolds.get(ascension[0].claimId!)?.coins??0,0);
      }
      assert.equal(service.profile('hunter').streak.currentStreak,0);
      assert.equal(service.profile('hunter').streak.killStreakBest,10);
      assert.equal(service.profile('hunter').streak.slayerKillsTotal,10);
      assert.equal(engine.getLedger().publicHolds.get('royal:streak:hunter')?.coins??0,0);
      assert.equal(engine.getDiagnostics().invariantHolds,true);
    }finally{
      Date.now=clock;
    }
  });
}

test('only one simultaneous fresh cycle uses the last 250 coins while the Mega prize remains escrowed',()=>{
  const originalNow=Date.now;
  Date.now=()=>T;
  try{
    const f=fundedFixture(450);
    const lottery=new LotteryServices(f.gateway);
    lottery.tick(T);
    assert.equal(f.engine.getLedger().publicHolds.get('mega:prize')?.coins,200);
    const service=new CombatServices(f.gateway,3);
    capture(service,'victim0','hunter',T);
    capture(service,'victim1','another',T);
    service.resolvePendingDeaths(T);
    assert.equal(service.profile('hunter').cycle?.funded,true);
    assert.equal(service.profile('another').cycle?.funded,false);
    assert.equal(service.profile('another').streak.currentStreak,1);
    assert.equal(f.engine.getLedger().publicHolds.get('royal:streak:hunter')?.coins,250);
    assert.equal(f.engine.getLedger().publicHolds.get('royal:streak:another')?.coins??0,0);
    assert.deepEqual(f.gateway.read(CYCLE_FUNDING_SHORTAGE),{version:1,observedAt:T,freeCoins:0,requiredCoins:250});
    assert.equal(f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins??0,0);
    const cold=f.cold();
    assert.equal(cold.engine.getLedger().publicHolds.get('mega:prize')?.coins,200);
    assert.equal(cold.engine.getLedger().publicHolds.get('royal:streak:hunter')?.coins,250);
    assert.equal(cold.engine.getDiagnostics().invariantHolds,true);
  }finally{
    Date.now=originalNow;
  }
});

test('v3 uses the v2 Chicago calendar and rejects an inconsistent saved liability',()=>{
  assert.deepEqual(bountyScheduleForTerms(T,3),bountyScheduleForTerms(T,2));
  const originalNow=Date.now;
  Date.now=()=>T;
  try{
    const f=fundedFixture(600),service=new CombatServices(f.gateway,3);
    capture(service,'victim0','hunter',T);
    service.resolvePendingDeaths(T);
    f.gateway.transact({issuer:'fixture:changed_cycle_reserve',sequence:1,body:{},now:T},draft=>{
      draft.move('royal:streak:hunter',ROYAL_FREE_HOLD,'ROYAL_TREASURY',1);return {changed:true};
    });
    assert.throws(()=>capture(service,'victim1','hunter',T),/differs from the saved funding promise/);
    assert.equal(service.profile('hunter').streak.currentStreak,1);
    assert.equal(f.gateway.read('combat:pending_death:victim1'),undefined);
    assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  }finally{
    Date.now=originalNow;
  }
});


test('v3 reserves survival top-up, posts it exactly once, and later releases an unused prize reserve',()=>{
  const originalNow=Date.now;
  let now=T;
  Date.now=()=>now;
  try{
    const f=fundedFixture(900);
    let {engine,gateway}=f;
    let service=new CombatServices(gateway,3);
    for(let i=0;i<5;i++){
      now=T+i*1000;
      capture(service,`victim${i}`,'hunter',now);
      service.resolvePendingDeaths(now);
    }
    const bounty=service.bounties().find(row=>row.target==='hunter')!;
    assert.equal(bounty.civic,25);
    assert.equal(engine.getLedger().publicHolds.get('royal:streak:hunter')?.coins,225);
    ({engine,gateway}=f.cold());
    service=new CombatServices(gateway,3);
    now=bounty.civicExpiry;
    const before=engine.getAccount('hunter')!.coins;
    service.settleExpired(now);
    service.settleExpired(now+1);
    assert.equal(engine.getAccount('hunter')!.coins,before+50);
    assert.equal(engine.getLedger().publicHolds.get('royal:streak:hunter')?.coins,200);
    assert.equal(service.profile('hunter').cycle?.civicTopupCoins,0);
    ({engine,gateway}=f.cold());
    service=new CombatServices(gateway,3);
    const lifeSequence=service.beginLife('hunter',false,now);
    now+=3_600_000;
    service.pendingDeath({victim:'hunter',lifeSequence,now,serverVerified:true,wilderness:true});
    service.resolvePendingDeaths(now);
    assert.equal(service.profile('hunter').cycle,undefined);
    assert.equal(engine.getLedger().publicHolds.get('royal:streak:hunter')?.coins??0,0);
    assert.equal(engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins,850);
    assert.equal(engine.getAccount('hunter')!.coins,before+50);
    assert.equal(engine.getDiagnostics().invariantHolds,true);
  }finally{
    Date.now=originalNow;
  }
});
