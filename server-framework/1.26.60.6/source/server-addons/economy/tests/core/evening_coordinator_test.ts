import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway,ROYAL_FREE_HOLD} from '../../src/core/financial_gateway.js';
import {EveningCoordinator} from '../../src/core/evening_coordinator.js';
import {sellerTaxExempt,WeeklyCompetition,extractPairedCutoffEvidence,computeCutoffEvidenceDigest,type CompetitionWealthEntry} from '../../src/core/weekly_competition.js';
import {WeeklyHuntingCaches} from '../../src/core/weekly_cache.js';
import {TeamService,rosterLockReason} from '../../src/core/teams.js';
import {CombatServices} from '../../src/core/combat_services.js';
import {CombatLogRecovery} from '../../src/core/combat_log_recovery.js';
import {LotteryServices} from '../../src/core/lottery_services.js';
import {crownAuctionWindow} from '../../src/core/auction_calendar.js';
import {competitionWeek} from '../../src/core/competitive_policy.js';
import {chicagoCivilToUtcEpoch} from '../../src/core/lottery_schedule.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from './mock_ports.js';
const LAUNCH=chicagoCivilToUtcEpoch(2026,10,28,12,0).epochMs,HOUR=3600000;
function fixture(){
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
  const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  for(const id of ['admin','a','b','victim','poster']){inventory.getOrCreateInventory(id).diamonds=100;assert.equal(engine.deposit(id,100).ok,true);}
  const gateway=new FinancialGateway(engine),weekly=new WeeklyCompetition(gateway),launch=weekly.activate('admin',LAUNCH,()=>{});
  let now=launch.firstWeekStartAt+12*HOUR,wealthUnavailable=false;
  const wealth=(target=engine):CompetitionWealthEntry[]=>{
    if(wealthUnavailable)throw Error('Request ownership adapter unavailable');
    return [...target.getLedger().accounts.values()].map(a=>({accountId:a.accountId,displayName:a.displayName,availableCoins:a.coins,pendingCoins:a.pendingCoins,holdCoins:0,totalWealth:a.coins+a.pendingCoins}));
  };
  const coordinator=new EveningCoordinator(gateway,{now:()=>now,verifiedWealth:()=>wealth()});coordinator.tick();
  const teams=new TeamService(gateway,()=>true),team=(actor:string)=>teams.create(actor,actor.toUpperCase(),actor.toUpperCase(),gateway.nextSequence(`teams:${actor}`),now).teamId;
  const week=competitionWeek(now),set=(value:number)=>{now=value;};
  return {storage,inventory,escrow,engine,gateway,weekly,teams,coordinator,week,set,now:()=>now,wealth,team,unverified:()=>{wealthUnavailable=true;},verified:()=>{wealthUnavailable=false;}};
}
// Stored pre-upgrade cutoff, serialized before fee sharing was available.
function restoreLegacyCutoff(f:ReturnType<typeof fixture>){
  const key='competition:result:'+f.week.weekKey;
  f.gateway.transact({issuer:'fixture_old_cutoff',sequence:1,body:{},now:f.now()},draft=>{
    const result=draft.data<any>(key);
    assert.equal(result.wealthReward.paid,0);
    delete result.wealthReward;result.charterStatus='PENDING';draft.state(key,result);
    for(const id of draft.accounts.keys())draft.removeEmpty('competition:tax_free:'+id);
    return {};
  });
}
test('both shared drafts and direct engine entries freeze the same roster/wealth before post-cutoff transfers',()=>{
  const f=fixture(),a=f.team('a'),b=f.team('b');f.set(f.week.cutoffAt);
  f.gateway.transact({issuer:'late_payment',sequence:1,body:{},now:f.now()},draft=>{draft.debit('a',500);draft.account('b').coins+=500;return {};});
  const frozen=f.weekly.result(f.week.weekKey)!;assert.equal(frozen.status,'FROZEN');assert.deepEqual(frozen.wealthWinners,[a,b]);
  assert.equal(f.weekly.teamSnapshot(f.week.weekKey,a)!.wealth,1000);assert.equal(f.weekly.teamSnapshot(f.week.weekKey,b)!.wealth,1000);
  assert.equal(f.engine.getAccount('b')!.coins,1500);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  const g=fixture(),team=g.team('a');g.set(g.week.cutoffAt);
  assert.equal(g.engine.transferCoins('a','b',500,'1').ok,true);assert.equal(g.weekly.teamSnapshot(g.week.weekKey,team)!.wealth,1000);
});
test('pre-cutoff captured death score is frozen while its later bounty wallet payment stays outside that wealth snapshot',()=>{
  const f=fixture(),team=f.team('a'),combat=new CombatServices(f.gateway,2);combat.beginLife('a',false,f.now());combat.beginLife('victim',false,f.now());
  f.set(f.week.cutoffAt-16*60000);combat.postBounty('poster','victim',20,1,f.now());combat.acceptHunt('a','victim',1,f.now());
  const event={victim:'victim',killer:'a',lifeSequence:1,now:f.now(),wilderness:true,serverVerified:true};
  combat.pendingDeath(event);assert.equal(combat.profile('a').streak.currentStreak,1);const before=f.engine.getAccount('a')!.coins;
  f.set(f.week.cutoffAt);combat.resolvePendingDeaths();
  assert.equal(f.weekly.teamSnapshot(f.week.weekKey,team)!.wealth,before);assert.equal(f.weekly.teamSnapshot(f.week.weekKey,team)!.kills,1);
  assert.deepEqual(f.weekly.result(f.week.weekKey)!.wildernessWinners,[team]);assert.equal(f.engine.getAccount('a')!.coins,before+20);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('a native death observed just before cutoff stays before the snapshot when the clock crosses during its synchronous capture',()=>{
  const f=fixture(),team=f.team('a'),combat=new CombatServices(f.gateway,2);combat.beginLife('a',false,f.now());combat.beginLife('victim',false,f.now());
  const observedAt=f.week.cutoffAt-1;f.set(f.week.cutoffAt);
  combat.pendingDeath({victim:'victim',killer:'a',lifeSequence:1,now:observedAt,wilderness:true,serverVerified:true});
  assert.equal(f.weekly.result(f.week.weekKey),undefined,'The zero-wallet capture finishes before the cutoff is published');
  assert.equal(combat.profile('a').streak.currentStreak,1);combat.resolvePendingDeaths();
  assert.equal(f.weekly.teamSnapshot(f.week.weekKey,team)!.kills,1);assert.equal(f.weekly.result(f.week.weekKey)!.status,'FROZEN');
});
test('the special native capture admission cannot pay wallets or be reused to backdate a later event',()=>{
  const f=fixture();f.team('a');const observedAt=f.week.cutoffAt-1;f.set(f.week.cutoffAt);
  assert.throws(()=>f.gateway.transact({issuer:'death_capture:victim',sequence:1,body:{life:1},now:observedAt,nativeDeathCapture:{victim:'victim',lifeSequence:1}},draft=>{
    draft.account('a').coins++;return {};
  }),/cannot pay wallets/);
  assert.equal(f.engine.getAccount('a')!.coins,1000);f.coordinator.tick();
  const combat=new CombatServices(f.gateway,2);
  assert.throws(()=>combat.pendingDeath({victim:'victim',killer:'a',lifeSequence:1,now:observedAt,wilderness:true,serverVerified:true}),/regressed/);
  assert.equal(f.weekly.playerScore(f.week.weekKey,'a').kills,0);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('restart after a missed cutoff freezes verified pre-cutoff state once and skips wholly offline intervening weeks',()=>{
  const f=fixture(),team=f.team('a');f.set(f.week.cutoffAt-1);f.coordinator.tick();
  f.coordinator.dispose();const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const gateway=new FinancialGateway(cold),weekly=new WeeklyCompetition(gateway),late=chicagoCivilToUtcEpoch(2026,11,23,12,0).epochMs;
  const restored=new EveningCoordinator(gateway,{now:()=>late,verifiedWealth:()=>f.wealth(cold)});restored.tick();restored.tick();
  assert.equal(weekly.result(f.week.weekKey)!.status,'FROZEN');assert.deepEqual(weekly.result(f.week.weekKey)!.wealthWinners,[team]);
  assert.equal(weekly.result('2026-11-08'),undefined);assert.equal(weekly.result('2026-11-15'),undefined);
  const holds=[...cold.getLedger().publicHolds.keys()].filter(id=>id.startsWith('competition:result:'));assert.equal(holds.length,1);
});
test('a later unguarded committed balance cannot be used to invent historical results after restarting',()=>{
  const f=fixture();f.team('a');f.coordinator.dispose();
  // Simulates another source/version publishing after the guard was detached.
  assert.equal(f.engine.transferCoins('a','b',100,'1').ok,true);
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const gateway=new FinancialGateway(cold),weekly=new WeeklyCompetition(gateway);
  const restored=new EveningCoordinator(gateway,{now:()=>f.week.cutoffAt+1,verifiedWealth:()=>f.wealth(cold)});restored.tick();
  const result=weekly.result(f.week.weekKey)!;assert.equal(result.status,'HELD');assert.ok(/cannot be verified/.test(result.reason!));assert.deepEqual(result.wealthWinners,[]);
  assert.equal(cold.getDiagnostics().invariantHolds,true);restored.tick();assert.equal(weekly.result(f.week.weekKey)!.status,'HELD');
});
test('unverified wealth adapter holds a whole result without leaking a partial roster or invented winners',()=>{
  const f=fixture(),team=f.team('a');f.unverified();f.set(f.week.cutoffAt);f.coordinator.tick();
  assert.equal(f.weekly.result(f.week.weekKey)!.status,'HELD');assert.equal(f.weekly.teamSnapshot(f.week.weekKey,team),undefined);
  assert.ok(/ownership adapter unavailable/.test(f.weekly.result(f.week.weekKey)!.reason!));
});
test('evening notices fire once at2145/2155/2200/midnight and stage/clock regression cannot reopen admissions',()=>{
  const f=fixture(),date=(h:number,m:number)=>chicagoCivilToUtcEpoch(2026,11,2,h,m).epochMs;
  f.set(date(21,44));f.coordinator.tick();f.set(date(21,45));f.coordinator.tick();f.coordinator.tick();
  f.set(date(21,55));f.coordinator.tick();f.set(date(22,0));f.coordinator.tick();
  f.set(chicagoCivilToUtcEpoch(2026,11,3,0,0).epochMs);f.coordinator.tick();
  assert.deepEqual(f.coordinator.notices().map(n=>n.kind),['HUNT_PAUSED','WILDERNESS_PEACE','HUNT_RESUMED']);
  const ids=f.coordinator.notices().map(n=>n.id);f.coordinator.acknowledgeNotices(ids,f.now());assert.equal(f.coordinator.notices().length,0);
  f.set(date(21,50));assert.throws(()=>f.coordinator.tick(),/regressed/);
  assert.throws(()=>f.gateway.transact({issuer:'regressed_spend',sequence:1,body:{},now:f.now()},draft=>{draft.debit('a',1);return {};}),/regressed/);
  assert.equal(f.engine.getAccount('a')!.coins,1000);
});

test('persisted offline stage-2 CENTER_INVITATION checkpoint loads cleanly and transitions to WILDERNESS_PEACE at 22:00',()=>{
  const f=fixture(),date=(h:number,m:number)=>chicagoCivilToUtcEpoch(2026,11,2,h,m).epochMs;
  const dateKey='2026-11-02';
  f.gateway.transact({issuer:'seed_legacy_stage2',sequence:1,body:{},now:date(21,55)},draft=>{
    draft.state('evening:state',{
      version:1,
      dateKey,
      stage:2,
      activeWeek:f.week.weekKey,
      notices:[
        {id:`${dateKey}:HUNT_PAUSED`,kind:'HUNT_PAUSED',dateKey,at:date(21,45)},
        {id:`${dateKey}:CENTER_INVITATION`,kind:'CENTER_INVITATION',dateKey,at:date(21,55)},
      ],
    });
    return {};
  });
  f.coordinator.dispose();
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const restored=new EveningCoordinator(new FinancialGateway(cold),{now:()=>f.now(),verifiedWealth:()=>f.wealth(cold)});
  f.set(date(21,58));restored.tick();
  assert.deepEqual(restored.notices().map(n=>n.kind),['HUNT_PAUSED','CENTER_INVITATION']);
  f.set(date(22,0));restored.tick();
  assert.deepEqual(restored.notices().map(n=>n.kind),['HUNT_PAUSED','CENTER_INVITATION','WILDERNESS_PEACE']);
});
test('no competition awards exist before the first full Sunday or for a completely unobserved offline week',()=>{
  const f=fixture();f.coordinator.dispose();
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort(),engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);engine.getOrCreateAccount('admin','Admin');
  const gateway=new FinancialGateway(engine),weekly=new WeeklyCompetition(gateway);weekly.activate('admin',LAUNCH,()=>{});
  const coordinator=new EveningCoordinator(gateway,{now:()=>f.week.cutoffAt+1,verifiedWealth:()=>f.wealth(engine)});coordinator.tick();assert.equal(weekly.latestResult(),undefined);
});
test('pre-upgrade tied Wealth winners retain full20coin budgets together, with no partial reservation or automatic personal grant',()=>{
  const f=fixture(),a=f.team('a'),b=f.team('b');
  f.gateway.transact({issuer:'seed_charter_budget',sequence:1,body:{},now:f.now()},draft=>{draft.debit('admin',30);draft.put('royal:free','ROYAL_TREASURY',30);return {};});
  f.set(f.week.cutoffAt);f.coordinator.tick();restoreLegacyCutoff(f);assert.equal(f.weekly.fundCharters(f.now()),false);
  for(const id of [a,b])assert.equal(f.engine.getLedger().publicHolds.has(`competition:charter:${f.week.weekKey}:${id}`),false);
  f.gateway.transact({issuer:'finish_charter_budget',sequence:1,body:{},now:f.now()},draft=>{draft.debit('admin',10);draft.put('royal:free','ROYAL_TREASURY',40);return {};});
  assert.equal(f.weekly.fundCharters(f.now()),true);assert.equal(f.weekly.fundCharters(f.now()),false);
  for(const id of [a,b])assert.equal(f.engine.getLedger().publicHolds.get(`competition:charter:${f.week.weekKey}:${id}`)!.coins,20);
  assert.equal(f.engine.getAccount('a')!.coins,1000);assert.equal(f.engine.getAccount('b')!.coins,1000);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('pre-upgrade Charter applies at real successful market settlement with seller half-tax carry,20team cap and unchanged actual tax',()=>{
  const f=fixture(),team=f.team('a');
  f.gateway.transact({issuer:'seed_single_charter',sequence:1,body:{},now:f.now()},draft=>{draft.debit('admin',20);draft.put('royal:free','ROYAL_TREASURY',20);return {};});
  f.set(f.week.cutoffAt);f.coordinator.tick();restoreLegacyCutoff(f);assert.equal(f.weekly.fundCharters(f.now()),true);
  assert.equal(f.engine.claimStall('a','stall_a','A Shop',{dimension:'minecraft:overworld',x:1,y:70,z:1}).ok,true);
  const sale=(price:number,id:string)=>{
    const item={id,typeId:'minecraft:iron_ingot',amount:1};f.inventory.getOrCreateInventory('a').items.push(item);
    const listed=f.engine.listLot('a','stall_a',item,price,1);assert.equal(listed.ok,true,JSON.stringify(listed));if(!listed.ok)throw Error('Fixture listing failed');
    const result=f.engine.buyLot('b',listed.value.lotId);assert.equal(result.ok,true,JSON.stringify(result));return listed.value.lotId;
  };
  sale(20,'first');assert.equal(f.engine.getAccount('a')!.pendingCoins,19);
  const second=sale(20,'second');assert.equal(f.engine.getAccount('a')!.pendingCoins,39);
  assert.equal(f.engine.getAccount('a')!.recentSales![1].taxCoins,1);assert.equal(f.engine.getAccount('a')!.recentSales![1].charterRebateCoins,1);
  assert.equal(f.engine.buyLot('b',second).ok,false,'A repeated completed purchase cannot obtain another rebate');
  sale(800,'capped');assert.equal(f.engine.getAccount('a')!.pendingCoins,818);
  const hold=f.engine.getLedger().publicHolds.get(`competition:charter:${f.week.weekKey}:${team}`)!;assert.equal(hold.coins,0);
  assert.equal(f.gateway.read<any>(hold.holdId).spentCoins,20);assert.equal(f.engine.getAccount('a')!.unreadSaleTaxCoins,42);
  assert.equal(f.engine.getAccount('a')!.unreadSaleNetCoins,798);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  assert.equal(cold.getAccount('a')!.pendingCoins,818);assert.equal(cold.getLedger().publicHolds.get(hold.holdId)!.coins,0);
});
test('pre-upgrade winning snapshot beneficiaries retain the Charter after leaving, and new recruits never inherit it',()=>{
  const f=fixture(),team=f.team('a'),seq=(actor:string)=>f.gateway.nextSequence(`teams:${actor}`);
  f.teams.invite('a','victim',seq('a'),f.now());f.teams.join('victim',team,seq('victim'),f.now());
  f.gateway.transact({issuer:'seed_members_charter',sequence:1,body:{},now:f.now()},draft=>{draft.debit('admin',20);draft.put('royal:free','ROYAL_TREASURY',20);return {};});
  f.set(f.week.cutoffAt);f.coordinator.tick();restoreLegacyCutoff(f);f.weekly.fundCharters(f.now());
  f.set(f.week.nextStartAt+12*HOUR);f.teams.leave('victim',f.teams.team(team)!.revision,true,seq('victim'),f.now());
  f.teams.invite('a','poster',seq('a'),f.now());f.teams.join('poster',team,seq('poster'),f.now());
  const key=`competition:charter:${f.week.weekKey}:${team}`;
  assert.deepEqual(f.gateway.read<any>(key).beneficiaries,['a','victim']);assert.deepEqual(f.gateway.read('competition:charter_for:victim'),{charterId:key});
  assert.equal(f.gateway.read('competition:charter_for:poster'),undefined);assert.equal(f.weekly.teamSnapshot(f.week.weekKey,team)!.leader,'a');
});
test('pre-upgrade unused Charter funding expires on the original next Saturday; late missing backing never creates a rolling week',()=>{
  const f=fixture(),team=f.team('a');f.set(f.week.cutoffAt);f.coordinator.tick();restoreLegacyCutoff(f);assert.equal(f.weekly.fundCharters(f.now()),false);
  const expiry=f.weekly.result(f.week.weekKey)!.charterExpiresAt;
  f.set(expiry+2*HOUR);f.coordinator.tick();
  assert.equal(f.weekly.result(f.week.weekKey)!.charterStatus,'EXPIRED');
  f.gateway.transact({issuer:'too_late_charter_budget',sequence:1,body:{},now:f.now()},draft=>{draft.debit('admin',20);draft.put('royal:free','ROYAL_TREASURY',20);return {};});
  assert.equal(f.weekly.fundCharters(f.now()),false);assert.equal(f.engine.getLedger().publicHolds.has(`competition:charter:${f.week.weekKey}:${team}`),false);
  const g=fixture(),winner=g.team('a');g.gateway.transact({issuer:'seed_expiry_budget',sequence:1,body:{},now:g.now()},draft=>{draft.debit('admin',20);draft.put('royal:free','ROYAL_TREASURY',20);return {};});
  g.set(g.week.cutoffAt);g.coordinator.tick();restoreLegacyCutoff(g);g.weekly.fundCharters(g.now());const end=g.weekly.result(g.week.weekKey)!.charterExpiresAt;
  g.set(end+1);g.coordinator.tick();assert.equal(g.engine.getLedger().publicHolds.get(`competition:charter:${g.week.weekKey}:${winner}`)!.coins,0);
  assert.equal(g.engine.getLedger().publicHolds.get('royal:free')!.coins,20);assert.equal(g.engine.getDiagnostics().invariantHolds,true);
});
test('zero verified wealth and zero eligible kills grant no titles, crowns or Charter budgets',()=>{
  const f=fixture();f.team('a');f.team('b');
  f.gateway.transact({issuer:'zero_competition_balances',sequence:1,body:{},now:f.now()},draft=>{
    for(const account of draft.accounts.values())draft.debit(account.accountId,1000);draft.put('royal:free','ROYAL_TREASURY',5000);return {};
  });
  f.set(f.week.cutoffAt);f.coordinator.tick();const result=f.weekly.result(f.week.weekKey)!;
  assert.deepEqual(result.wealthWinners,[]);assert.deepEqual(result.wildernessWinners,[]);assert.deepEqual(result.topMerchants,[]);assert.deepEqual(result.topHunters,[]);
  assert.equal(result.charterStatus,'NONE');assert.equal(f.weekly.fundCharters(f.now()),false);
});
test('an unrelated native financial fence cannot let direct engine transactions contaminate a due cutoff',()=>{
  const f=fixture();f.team('a');f.inventory.getOrCreateInventory('admin').diamonds=1;
  f.inventory.removeDiamonds=()=>{throw Error('Native removal has uncertain custody');};
  assert.equal(f.engine.depositRoyalDiamonds('admin',1,1).ok,false);assert.equal(f.engine.isAccountFenced('admin'),true);assert.equal(f.engine.isAccountFenced('a'),false);
  const before=f.engine.getAccount('a')!.coins;f.set(f.week.cutoffAt);
  const result=f.engine.transferCoins('a','b',10,'1');assert.equal(result.ok,false);if(!result.ok)assert.ok(result.error.message.includes('due weekly cutoff'));
  assert.equal(f.engine.getAccount('a')!.coins,before);assert.equal(f.weekly.result(f.week.weekKey),undefined,'Unverified history stays held; it is not reconstructed from later balances');
});
test('all tied individuals and snapshot members receive selectable titles through the next cutoff; later recruits inherit none',()=>{
  const f=fixture(),a=f.team('a'),b=f.team('b');f.set(f.week.cutoffAt);f.coordinator.tick();
  assert.deepEqual(f.weekly.titles('a',f.now()),['Merchant Champion','Top Merchant']);assert.deepEqual(f.weekly.titles('b',f.now()),['Merchant Champion','Top Merchant']);
  f.weekly.chooseTitle('a','Top Merchant',1,f.now());assert.equal(f.weekly.selectedTitle('a',f.now()),'Top Merchant');
  f.weekly.chooseTitle('a','',2,f.now());assert.equal(f.weekly.selectedTitle('a',f.now()),undefined);
  assert.throws(()=>f.weekly.chooseTitle('a','Top Hunter',3,f.now()),/currently earned/);
  f.set(f.week.nextStartAt+3600000);f.teams.invite('a','victim',f.gateway.nextSequence('teams:a'),f.now());f.teams.join('victim',a,f.gateway.nextSequence('teams:victim'),f.now());
  assert.deepEqual(f.weekly.titles('victim',f.now()),['Top Merchant'],'The recruit retains an independently earned tie title, but does not inherit the team title');f.teams.leave('b',f.teams.team(b)!.revision,true,f.gateway.nextSequence('teams:b'),f.now());
  assert.ok(f.weekly.titles('b',f.now()).includes('Merchant Champion'));
  const expiry=f.weekly.result(f.week.weekKey)!.charterExpiresAt;assert.deepEqual(f.weekly.titles('b',expiry),[]);
});

test('Wealth Crown shares eligible fees once, records a Treasury shortfall and preserves the frozen tax-free week across restart',()=>{
 const f=fixture(),team=f.team('a'),seq=(actor:string)=>f.gateway.nextSequence('teams:'+actor);
 f.teams.invite('a','victim',seq('a'),f.now());f.teams.join('victim',team,seq('victim'),f.now()+1);
 f.gateway.transact({issuer:'test_fees',sequence:1,body:{},now:f.now()},draft=>{
  draft.debit('admin',106);draft.routeFee(90,'marketTax');draft.routeFee(10,'ticket');
  draft.put('royal:free','ROYAL_TREASURY',6);return {};
 });
 f.set(f.week.cutoffAt);f.coordinator.tick();f.coordinator.tick();
 assert.deepEqual(f.weekly.result(f.week.weekKey)?.wealthReward,{due:9,paid:6,shortfall:3});
 assert.equal(f.engine.getAccount('a')!.coins,1003);assert.equal(f.engine.getAccount('victim')!.coins,1003);
 assert.equal(f.engine.claimStall('a','stall_a','A Shop',{dimension:'minecraft:overworld',x:1,y:70,z:1}).ok,true);
 const sell=(price:number)=>{
  const item={id:'w'+price,typeId:'minecraft:iron_ingot',amount:1};f.inventory.getOrCreateInventory('a').items.push(item);
  const listing=f.engine.listLot('a','stall_a',item,price,1);assert.ok(listing.ok);if(listing.ok)assert.ok(f.engine.buyLot('b',listing.value.lotId).ok);
 };
 sell(800);assert.equal(f.engine.getAccount('a')!.pendingCoins,800);assert.equal(f.engine.getAccount('a')!.unreadSaleTaxCoins,0);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.ok(cold.initialize().ok);
 const end=f.weekly.result(f.week.weekKey)!.charterExpiresAt;
 assert.equal(sellerTaxExempt(cold.getLedger(),'a',end-1),true);assert.equal(sellerTaxExempt(cold.getLedger(),'a',end),false);
 assert.equal(sellerTaxExempt(cold.getLedger(),'poster',end-1),false);
 assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('eligible fee remainder follows original member join order across tied teams and ignores lottery tickets',()=>{
 const f=fixture();f.team('b');f.set(f.now()+1);f.team('a');
 f.gateway.transact({issuer:'test_fee_pool',sequence:1,now:f.now(),body:{}},draft=>{
  draft.debit('admin',80);draft.routeFee(50,'huntLicence');draft.routeFee(20,'ticket');draft.put('royal:free','ROYAL_TREASURY',10);return {};
 });
 f.set(f.week.cutoffAt);f.coordinator.tick();
 assert.deepEqual(f.weekly.result(f.week.weekKey)?.wealthReward,{due:5,paid:5,shortfall:0});
 assert.equal(f.engine.getAccount('b')!.coins,1003);assert.equal(f.engine.getAccount('a')!.coins,1002);
});

test('an unresolved pre-cutoff hunter departure waits out its safety window without wallet writes, then holds if still unresolved',()=>{
 const f=fixture(),week=f.week;f.team('a');
 const departed=week.cutoffAt-1;f.set(departed);
 f.gateway.transact({issuer:'fixture_departure_pending',sequence:1,body:{},now:departed},draft=>{
  draft.state('combat:disconnect:victim',{counter:{initiator:'victim'},departedAt:departed,safety:{status:'PENDING'}});return {};
 });
 f.set(week.cutoffAt);f.coordinator.tick();
 assert.equal(f.weekly.result(week.weekKey),undefined,'Safety window keeps week open without premature HELD');
 assert.equal(f.engine.transferCoins('a','b',10,'1').ok,false,'Ordinary post-cutoff wallet writes remain blocked');
 assert.throws(()=>f.gateway.transact({issuer:'late_write',sequence:1,body:{},now:week.cutoffAt},draft=>{draft.debit('a',1);return {};}),/land-safety receipt/);
 f.set(departed+5000);f.coordinator.tick();
 assert.equal(f.weekly.result(week.weekKey),undefined,'Exact 5000ms boundary still belongs to safety receipt window');
 f.set(departed+5001);f.coordinator.tick();
 const result=f.weekly.result(week.weekKey)!;assert.equal(result.status,'HELD');assert.ok(result.reason?.includes('land-safety receipt'));
 assert.deepEqual(result.wealthWinners,[]);assert.equal(result.wealthReward,undefined);
});

test('gateway allows pre-cutoff safety receipt across cutoff without deadlocking and freezes exact post-penalty standings',()=>{
 for(const safe of [false,true]){
  const f=fixture(),week=f.week,teamA=f.team('a'),teamV=f.team('victim');
  const combat=new CombatServices(f.gateway,2),recovery=new CombatLogRecovery(f.gateway);
  combat.beginLife('a',false,f.now());combat.beginLife('victim',false,f.now());
  combat.postBounty('poster','a',10,1,f.now());combat.acceptHunt('victim','a',1,f.now());
  const departed=week.cutoffAt-1000;f.set(departed);
  const record=recovery.confirmDeparture({
   accountId:'victim',lifeSequence:1,opponentAccountId:'a',sessionId:'sess1',departedAt:departed,lastAcceptedHitAt:departed-100,
   counter:{initiator:'victim',defender:'a',initiatorLife:1,defenderLife:1,startedAt:departed-100,lastHitAt:departed-100,huntEpisode:1},
   location:{dimension:'minecraft:overworld',x:100,y:70,z:100},
  },departed,'safety_req_1');
  f.set(week.cutoffAt+100);f.coordinator.tick();
  assert.equal(f.weekly.result(week.weekKey),undefined);
  assert.equal(f.engine.transferCoins('a','b',10,'1').ok,false);
  assert.throws(()=>f.gateway.transact({issuer:'spoof_safety',sequence:1,body:{consequenceId:record.consequenceId},now:f.now(),
   departureSafety:{accountId:'victim',consequenceId:record.consequenceId,requestId:'safety_req_1'}},()=>({})),/issuer/);
  recovery.acknowledgeDepartureSafety('victim',record.consequenceId,'safety_req_1',
   safe?{safe:true,claimId:'home_claim',checkedAt:f.now()}:{safe:false,checkedAt:f.now()},
   f.now(),(draft,rec)=>combat.settleCounterDeparture(draft,rec,true));
  f.coordinator.tick();
  const result=f.weekly.result(week.weekKey)!;
  assert.equal(result.status,'FROZEN');
  if(safe){
   assert.deepEqual(result.wealthWinners,[teamA]);
   assert.equal(f.weekly.teamSnapshot(week.weekKey,teamA)!.wealth,1000);
   assert.equal(f.weekly.teamSnapshot(week.weekKey,teamV)!.wealth,998);
   assert.equal(f.weekly.teamSnapshot(week.weekKey,teamA)!.kills,0);
  }else{
   assert.deepEqual(result.wealthWinners,[teamA]);
   assert.equal(f.weekly.teamSnapshot(week.weekKey,teamA)!.wealth,1005);
   assert.equal(f.weekly.teamSnapshot(week.weekKey,teamV)!.wealth,993);
   assert.equal(f.weekly.teamSnapshot(week.weekKey,teamA)!.kills,1);
   assert.deepEqual(result.wildernessWinners,[teamA]);
  }
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
 }
});

test('a HELD week cannot be hidden by a later FROZEN pointer and keeps team rosters locked',()=>{
 for(const legacyHeldOnly of [false,true]){
  const f=fixture();f.team('a');f.unverified();
  f.set(f.week.cutoffAt);f.coordinator.tick();
  assert.equal(f.weekly.result(f.week.weekKey)!.status,'HELD');
  if(legacyHeldOnly){
   f.gateway.transact({issuer:'fixture_legacy_held',sequence:1,body:{},now:f.now()},draft=>{
    draft.removeEmpty('competition:held');return {};
   });
  }
  const week2=competitionWeek(f.week.nextStartAt);
  f.verified();
  f.coordinator.dispose();
  let now=week2.startAt+12*HOUR;
  const restored=new EveningCoordinator(f.gateway,{now:()=>now,verifiedWealth:()=>f.wealth()});
  restored.tick();
  assert.equal(f.teams.isRosterLocked(now),true);
  now=week2.cutoffAt;restored.tick();
  assert.equal(f.weekly.latestResult()!.weekKey,week2.weekKey);
  assert.equal(f.weekly.latestResult()!.status,'FROZEN');
  assert.deepEqual(f.weekly.heldResults().map(r=>r.weekKey),[f.week.weekKey]);
  assert.equal(f.teams.isRosterLocked(week2.nextStartAt+12*HOUR),true);
  assert.ok(rosterLockReason(k=>f.gateway.read(k),week2.nextStartAt+12*HOUR)?.includes('unverified'));
  assert.throws(()=>f.teams.create('b','Beta','BET',f.gateway.nextSequence('teams:b'),week2.nextStartAt+12*HOUR),/unverified/);
 }
});

test('startup migrations, startup quarantine and operator reconciliation preserve valid pre-cutoff witnesses while unguarded writes fail closed',()=>{
 // 1. Policy/schema startup write preserves valid pre-cutoff witness
 {
  const f=fixture();f.team('a');
  assert.equal(f.engine.transferCoins('a','b',100,'1').ok,true);
  const v2=crownAuctionWindow(competitionWeek(f.now()).weekKey,1,2);
  assert.equal(f.engine.configureCrownCalendar('admin','cal1',competitionWeek(f.now()).weekKey,f.now()).ok,true);
  f.engine.getLedger().auctions.set('crown:cal1:1',{
   id:'crown:cal1:1',recordType:'AUCTION',calendarId:'cal1',day:1,startEpochMs:v2.startEpochMs,
   scheduledEndEpochMs:v2.endEpochMs,endEpochMs:v2.endEpochMs,settlementEpochMs:v2.settlementEpochMs,extensionsCount:0,revision:1,currentBid:0,highBidderAccountId:null,status:'OPEN',
  });
  f.engine.commit();
  const genBeforeRestart=f.engine.getLedger().generation;
  f.coordinator.dispose();
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  assert.equal(cold.getLedger().generation,genBeforeRestart+1,'Startup policy migration must have committed');
  const gw=new FinancialGateway(cold),weekly=new WeeklyCompetition(gw);
  const restored=new EveningCoordinator(gw,{now:()=>f.week.cutoffAt+1000,verifiedWealth:()=>f.wealth(cold)});
  restored.tick();
  const res=weekly.result(f.week.weekKey)!;
  assert.equal(res.status,'FROZEN');
  assert.equal(weekly.teamSnapshot(f.week.weekKey,'team_1')!.wealth,900);
 }
 // 2. Interrupted PENDING op quarantined at startup + reconciled post-cutoff preserves valid pre-cutoff witness
 {
  const f=fixture();f.team('a');
  const origSave=f.storage.saveShard.bind(f.storage);
  f.storage.saveShard=(key,raw)=>{
   if(key==='econ_meta'&&JSON.parse(raw).phase==='FINAL')throw Error('crash before final');
   origSave(key,raw);
  };
  assert.equal(f.engine.transferCoins('a','b',50,'1').ok,false);
  f.storage.saveShard=origSave;
  f.coordinator.dispose();
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const opId=cold.getFencedOpIds()[0];assert.ok(opId);
  const gw=new FinancialGateway(cold),weekly=new WeeklyCompetition(gw);
  const restored=new EveningCoordinator(gw,{now:()=>f.week.cutoffAt+1000,verifiedWealth:()=>f.wealth(cold)});
  assert.throws(()=>restored.tick(),/due weekly cutoff/);
  assert.equal(cold.reconcileFencedOperation('admin',opId,'DISMISS','verified external state').ok,true);
  restored.tick();
  assert.equal(weekly.result(f.week.weekKey)!.status,'FROZEN');
  assert.equal(weekly.teamSnapshot(f.week.weekKey,'team_1')!.wealth,1000);
 }
 // 3. Unguarded pre-restart write + startup migration still fails closed as HELD
 {
  const f=fixture();f.team('a');f.coordinator.dispose();
  assert.equal(f.engine.transferCoins('a','b',100,'1').ok,true);
  const v2=crownAuctionWindow(competitionWeek(f.now()).weekKey,1,2);
  f.engine.getLedger().auctions.set('crown:cal1:1',{
   id:'crown:cal1:1',recordType:'AUCTION',calendarId:'cal1',day:1,startEpochMs:v2.startEpochMs,
   scheduledEndEpochMs:v2.endEpochMs,endEpochMs:v2.endEpochMs,settlementEpochMs:v2.settlementEpochMs,extensionsCount:0,revision:1,currentBid:0,highBidderAccountId:null,status:'OPEN',
  });
  f.engine.commit();
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const gw=new FinancialGateway(cold),weekly=new WeeklyCompetition(gw);
  const restored=new EveningCoordinator(gw,{now:()=>f.week.cutoffAt+1000,verifiedWealth:()=>f.wealth(cold)});
  restored.tick();
  assert.equal(weekly.result(f.week.weekKey)!.status,'HELD');
 }
 // 4. Never-active offline week with startup write skips cleanly without creating HELD or breaking subsequent week
 {
  const f=fixture();f.team('a');f.set(f.week.cutoffAt);f.coordinator.tick();
  assert.equal(f.weekly.result(f.week.weekKey)!.status,'FROZEN');
  const v2=crownAuctionWindow(competitionWeek(f.now()).weekKey,1,2);
  f.engine.getLedger().auctions.set('crown:cal1:1',{
   id:'crown:cal1:1',recordType:'AUCTION',calendarId:'cal1',day:1,startEpochMs:v2.startEpochMs,
   scheduledEndEpochMs:v2.endEpochMs,endEpochMs:v2.endEpochMs,settlementEpochMs:v2.settlementEpochMs,extensionsCount:0,revision:1,currentBid:0,highBidderAccountId:null,status:'OPEN',
  });
  f.engine.commit();
  f.coordinator.dispose();
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const gw=new FinancialGateway(cold),weekly=new WeeklyCompetition(gw);
  const week3=competitionWeek(f.week.nextStartAt+7*24*HOUR);
  let now=week3.startAt+12*HOUR;
  const restored=new EveningCoordinator(gw,{now:()=>now,verifiedWealth:()=>f.wealth(cold)});
  restored.tick();
  assert.equal(weekly.result(competitionWeek(f.week.nextStartAt).weekKey),undefined);
  now=week3.cutoffAt;restored.tick();
  assert.equal(weekly.result(week3.weekKey)!.status,'FROZEN');
  assert.deepEqual(weekly.heldResults(),[]);
 }
});

test('crossing cutoff during a synchronous engine, gateway, or coordinator transaction never spuriously holds the week',()=>{
 // 1. EconomyEngine.transferCoins crosses cutoffAt - 1 -> cutoffAt between INTENT and FINAL commit
 {
  const f=fixture(),teamA=f.team('a'),teamB=f.team('b');
  f.set(f.week.cutoffAt-1);
  const origSave=f.storage.saveShard.bind(f.storage);
  f.storage.saveShard=(key,raw)=>{
   origSave(key,raw);
   if(key==='econ_meta'&&JSON.parse(raw).phase==='INTENT')f.set(f.week.cutoffAt);
  };
  assert.equal(f.engine.transferCoins('a','b',100,'1').ok,true);
  f.storage.saveShard=origSave;
  f.coordinator.tick();
  const res=f.weekly.result(f.week.weekKey)!;
  assert.equal(res.status,'FROZEN');
  assert.equal(f.weekly.teamSnapshot(f.week.weekKey,teamA)!.wealth,900);
  assert.equal(f.weekly.teamSnapshot(f.week.weekKey,teamB)!.wealth,1100);
 }
 // 2. EconomyEngine.buyLot crosses cutoffAt - 1 -> cutoffAt mid-sale
 {
  const f=fixture(),teamA=f.team('a'),teamB=f.team('b');
  assert.equal(f.engine.claimStall('a','stall_a','Shop',{dimension:'minecraft:overworld',x:1,y:70,z:1}).ok,true);
  const item={id:'lot_item',typeId:'minecraft:iron_ingot',amount:1};
  f.inventory.getOrCreateInventory('a').items.push(item);
  const listed=f.engine.listLot('a','stall_a',item,100,1);assert.equal(listed.ok,true);
  f.set(f.week.cutoffAt-1);
  const origSave=f.storage.saveShard.bind(f.storage);
  f.storage.saveShard=(key,raw)=>{
   origSave(key,raw);
   if(key==='econ_meta'&&JSON.parse(raw).phase==='INTENT')f.set(f.week.cutoffAt);
  };
  if(listed.ok)assert.equal(f.engine.buyLot('b',listed.value.lotId).ok,true);
  f.storage.saveShard=origSave;
  f.coordinator.tick();
  const res=f.weekly.result(f.week.weekKey)!;
  assert.equal(res.status,'FROZEN');
  assert.equal(f.weekly.teamSnapshot(f.week.weekKey,teamB)!.wealth,900);
  assert.equal(f.weekly.teamSnapshot(f.week.weekKey,teamA)!.wealth,1095);
 }
 // 3. FinancialGateway.transact & coordinator.tick() crossing cutoff mid-call
 {
  const f=fixture(),teamA=f.team('a');
  f.set(f.week.cutoffAt-1);
  f.gateway.transact({issuer:'cross_cutoff',sequence:1,body:{},now:f.now()},draft=>{
   draft.debit('a',50);draft.put(ROYAL_FREE_HOLD,'ROYAL_TREASURY',50);
   f.set(f.week.cutoffAt);
   return {};
  });
  f.coordinator.tick();
  assert.equal(f.weekly.result(f.week.weekKey)!.status,'FROZEN');
  assert.equal(f.weekly.teamSnapshot(f.week.weekKey,teamA)!.wealth,950);
 }
 // 4. coordinator.tick() crossing cutoffAt - 1 -> cutoffAt during evening_checkpoint commit
 {
  const f=fixture(),teamA=f.team('a');
  const warning=f.week.cutoffAt-15*60000;
  f.set(warning);
  const origSave=f.storage.saveShard.bind(f.storage);
  f.storage.saveShard=(key,raw)=>{
   origSave(key,raw);
   if(key==='econ_meta')f.set(f.week.cutoffAt);
  };
  f.coordinator.tick();
  f.storage.saveShard=origSave;
  f.coordinator.tick();
  assert.equal(f.weekly.result(f.week.weekKey)!.status,'FROZEN');
  assert.equal(f.weekly.teamSnapshot(f.week.weekKey,teamA)!.wealth,1000);
 }
});

test('Mega Saturday noon funding deadline and Saturday 22:00 draw hold across both Chicago DST transitions',()=>{
 for(const [month,satDay,sunDay] of [[3,7,8],[10,31,1]] as const){
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
  const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  inventory.getOrCreateInventory('admin').diamonds=100;assert.equal(engine.deposit('admin',100).ok,true);
  const gateway=new FinancialGateway(engine),lottery=new LotteryServices(gateway,()=>0.2);
  let now=chicagoCivilToUtcEpoch(2026,month,satDay,11,59).epochMs;
  const coordinator=new EveningCoordinator(gateway,{now:()=>now,verifiedWealth:()=>[...engine.getLedger().accounts.values()].map(a=>({
   accountId:a.accountId,displayName:a.displayName,availableCoins:a.coins,pendingCoins:a.pendingCoins,holdCoins:0,totalWealth:a.coins+a.pendingCoins
  }))});
  const satNoon=chicagoCivilToUtcEpoch(2026,month,satDay,12,0).epochMs;
  const satDraw=chicagoCivilToUtcEpoch(2026,month,satDay,22,0).epochMs;
  const sunOpen=chicagoCivilToUtcEpoch(2026,month===3?3:11,sunDay,0,0).epochMs;
  coordinator.tick();lottery.tick(now);assert.equal(lottery.mega(),undefined);
  gateway.transact({issuer:'seed_noon_dst',sequence:1,body:{},now:satNoon},draft=>{
   draft.debit('admin',200);draft.put(ROYAL_FREE_HOLD,'ROYAL_TREASURY',200);return {};
  });
  now=satNoon;coordinator.tick();lottery.tick(now);
  assert.equal(lottery.mega(),undefined,'Funding arriving at Saturday 12:00 noon misses this week');
  now=satDraw;coordinator.tick();lottery.tick(now);assert.equal(lottery.mega(),undefined);
  now=sunOpen;coordinator.tick();lottery.tick(now);
  assert.equal(lottery.mega()?.status,'OPEN');
  assert.equal(lottery.mega()?.schedule.fundingCloseEpochMs,chicagoCivilToUtcEpoch(2026,month===3?3:11,sunDay+6,12,0).epochMs);
 }
});

test('migration of frozen-source HELD A -> FROZEN B save reconstructs directory without synthesizing unobserved weeks and persists newly HELD weeks across cold reload',()=>{
 const f=fixture(),teamA=f.team('a');
 const weekA=f.week,weekUnobserved=competitionWeek(weekA.nextStartAt),weekB=competitionWeek(weekUnobserved.nextStartAt),weekC=competitionWeek(weekB.nextStartAt);
 // Record Week A kill and eligible fee evidence before Week A holds.
 f.gateway.transact({issuer:'test_death_capture:victim',sequence:1,body:{killer:'a',sequence:1},now:f.now()},draft=>{
  const credit=f.weekly.captureCredit(draft,{victim:'victim',killer:'a',lifeSequence:1,now:f.now(),serverVerified:true,wilderness:true});
  assert.equal(credit.teamPoint,true);
  draft.debit('admin',50);draft.routeFee(50,'marketTax',f.now());
  return {};
 });
 f.unverified();f.set(weekA.cutoffAt);f.coordinator.tick();
 assert.equal(f.weekly.result(weekA.weekKey)!.status,'HELD');
 // Simulate frozen-source save where Week B froze later, Week 2 was unobserved, and competition:held was never persisted.
 f.verified();f.set(weekB.cutoffAt+12*HOUR);
 f.gateway.transact({issuer:'seed_frozen_source_b',sequence:1,body:{},now:f.now()},draft=>{
  f.weekly.freezeCutoff(draft,weekB.weekKey,f.now(),f.wealth());
  draft.removeEmpty('competition:held');
  draft.state('evening:state',{version:1,dateKey:'2026-11-22',stage:0,lastClosedWeek:weekB.weekKey,notices:[]});
  return {};
 });
 assert.equal(f.weekly.heldWeeksDirectory().length,0);
 assert.equal(f.teams.isRosterLocked(weekB.nextStartAt+12*HOUR),false,'Pre-migration frozen save lacked competition:held');
 f.coordinator.dispose();

 // Cold reload + direct team mutation before tick() reconstructs directory via beforeEntry and locks rosters.
 {
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const gw=new FinancialGateway(cold),weekly=new WeeklyCompetition(gw),teams=new TeamService(gw,()=>true);
  let now=weekB.nextStartAt+12*HOUR;
  const restored=new EveningCoordinator(gw,{now:()=>now,verifiedWealth:()=>f.wealth(cold)});
  assert.throws(()=>teams.create('b','Beta','BET',gw.nextSequence('teams:b'),now),/unverified/);
  assert.deepEqual(weekly.heldWeeksDirectory(),[weekA.weekKey]);
  assert.equal(teams.isRosterLocked(now),true);
  assert.equal(weekly.result(weekUnobserved.weekKey),undefined,'Never synthesize unobserved intervening weeks');
  assert.equal(weekly.latestResult()!.weekKey,weekB.weekKey);
  assert.equal(weekly.latestResult()!.status,'FROZEN');
  // Unresolved Week A evidence remains intact.
  assert.equal(weekly.teamScore(weekA.weekKey,teamA).kills,1);
  assert.equal(weekly.inspectHeldWeek(weekA.weekKey)!.eligibleFeeShare,5);

  // Advance into Week C, hold Week C too, and prove both HELD weeks persist across another cold reload.
  restored.tick();
  restored.dispose();
 }
 {
  const cold2=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold2.initialize().ok,true);
  const gw2=new FinancialGateway(cold2),weekly2=new WeeklyCompetition(gw2);
  let now=weekC.startAt+12*HOUR;
  const coord2=new EveningCoordinator(gw2,{now:()=>now,verifiedWealth:()=>{throw Error('Adapter down in Week C');}});
  coord2.tick();
  now=weekC.cutoffAt;coord2.tick();
  assert.equal(weekly2.result(weekC.weekKey)!.status,'HELD');
  assert.deepEqual(weekly2.heldWeeksDirectory(),[weekA.weekKey,weekC.weekKey]);
  coord2.dispose();
 }
 const cold3=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold3.initialize().ok,true);
 const weekly3=new WeeklyCompetition(new FinancialGateway(cold3));
 assert.deepEqual(weekly3.heldWeeksDirectory(),[weekA.weekKey,weekC.weekKey]);
 assert.deepEqual(weekly3.heldResults().map(r=>r.weekKey),[weekA.weekKey,weekC.weekKey]);
 assert.equal(weekly3.result(weekUnobserved.weekKey),undefined);
 assert.equal(weekly3.teamScore(weekA.weekKey,teamA).kills,1);
});

test('evidence-based staff recovery uses strict paired pre-cutoff evidence, rejects cross-week/unauthorized calls, preserves later week titles, and is idempotent across cold reload',()=>{
 const f=fixture(),seq=(actor:string)=>f.gateway.nextSequence(`teams:${actor}`);
 const teamA=f.team('a');f.set(f.now()+1);f.teams.invite('a','b',seq('a'),f.now());f.teams.join('b',teamA,seq('b'),f.now());
 const teamV=f.team('victim');
 // Week A activity: teamA has 2000 total coins, teamV has 1000, teamA gets 1 kill, 100 eligible marketTax -> 10c share, 20c free treasury.
 f.gateway.transact({issuer:'test_death_capture:poster',sequence:1,body:{killer:'a',sequence:1},now:f.now()},draft=>{
  assert.equal(f.weekly.captureCredit(draft,{victim:'poster',killer:'a',lifeSequence:1,now:f.now(),serverVerified:true,wilderness:true}).teamPoint,true);
  draft.debit('admin',120);draft.routeFee(100,'marketTax',f.now());draft.put(ROYAL_FREE_HOLD,'ROYAL_TREASURY',20);
  return {};
 });
 // Capture clean paired pre-cutoff backup of Week A.
 const backupStorageA=new MockStoragePort();
 for(const [k,v] of f.storage.shards)backupStorageA.shards.set(k,v);

 // Simulate unguarded post-backup write moving coins from 'a' to 'victim' so today's balances flip winner to teamV!
 assert.equal(f.engine.transferCoins('a','victim',900,'1').ok,true);
 f.coordinator.dispose();
 const coldAfterUnguarded=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(coldAfterUnguarded.initialize().ok,true);
 const gw=new FinancialGateway(coldAfterUnguarded),weekly=new WeeklyCompetition(gw),teams=new TeamService(gw,()=>true);
 // Simulate unguarded external commit breaking witness before Week A closes.
 coldAfterUnguarded.getAccount('a')!.coins-=100;coldAfterUnguarded.getAccount('victim')!.coins+=100;coldAfterUnguarded.commit();
 let now=f.week.cutoffAt+100;
 const coord=new EveningCoordinator(gw,{now:()=>now,verifiedWealth:()=>f.wealth(coldAfterUnguarded)});
 coord.tick();
 assert.equal(weekly.result(f.week.weekKey)!.status,'HELD');

 // Advance to Week B, freeze Week B, and capture Week B's paired backup as well.
 const weekB=competitionWeek(f.week.nextStartAt);
 now=weekB.startAt+12*HOUR;coord.tick();
 const backupStorageB=new MockStoragePort();
 for(const [k,v] of f.storage.shards)backupStorageB.shards.set(k,v);
 now=weekB.cutoffAt;coord.tick();
 assert.equal(weekly.result(weekB.weekKey)!.status,'FROZEN');
 assert.deepEqual(weekly.result(weekB.weekKey)!.wealthWinners,[teamV],'Week B froze with victim richer today');
 assert.equal(sellerTaxExempt(coldAfterUnguarded.getLedger(),'victim',weekB.cutoffAt+1),true);

 const pairedEngineA=new EconomyEngine(backupStorageA,new MockEscrowPort(),new MockInventoryPort(),{storageBackend:'cow'});
 assert.equal(pairedEngineA.initialize().ok,true);
 const evidenceA=extractPairedCutoffEvidence(pairedEngineA.getLedger(),f.week.weekKey,'stopped_backup_week_a');

 const pairedEngineB=new EconomyEngine(backupStorageB,new MockEscrowPort(),new MockInventoryPort(),{storageBackend:'cow'});
 assert.equal(pairedEngineB.initialize().ok,true);
 const evidenceB=extractPairedCutoffEvidence(pairedEngineB.getLedger(),weekB.weekKey,'stopped_backup_week_b');

 const validDigests=new Set([evidenceA.witness.evidenceDigest,evidenceB.witness.evidenceDigest]);
 const trust=(ev:typeof evidenceA)=>{if(!validDigests.has(ev.witness.evidenceDigest))throw Error('Untrusted evidence');};
 now=weekB.cutoffAt+HOUR;

 // 1. Authorization & verifier & cross-week & tamper rejections keep Week A HELD.
 assert.throws(()=>weekly.recoverHeldWeek({operator:'admin',weekKey:f.week.weekKey,now,reason:'Valid audit reason',evidence:evidenceA,assertAuthorized:()=>{throw Error('Operator permission required');},assertTrustedEvidence:trust}),/Operator permission/);
 assert.throws(()=>weekly.recoverHeldWeek({operator:'admin',weekKey:f.week.weekKey,now,reason:'Valid audit reason',evidence:evidenceA,assertAuthorized:()=>{}}),/verifier is unavailable/);
 assert.throws(()=>weekly.recoverHeldWeek({operator:'admin',weekKey:f.week.weekKey,now,reason:'Valid audit reason',evidence:evidenceB,assertAuthorized:()=>{},assertTrustedEvidence:trust}),/different competition week/);
 assert.throws(()=>weekly.recoverHeldWeek({operator:'admin',weekKey:weekB.weekKey,now,reason:'Valid audit reason',evidence:evidenceB,assertAuthorized:()=>{},assertTrustedEvidence:trust}),/already frozen/);
 assert.throws(()=>weekly.recoverHeldWeek({operator:'admin',weekKey:competitionWeek(weekB.nextStartAt).weekKey,now,reason:'Valid audit reason',evidence:evidenceA,assertAuthorized:()=>{},assertTrustedEvidence:trust}),/never synthesize unobserved weeks/);
 const forged={...evidenceA,accounts:evidenceA.accounts.map(a=>a.accountId==='victim'?{...a,availableCoins:99999,totalWealth:99999}:a)};
 assert.throws(()=>weekly.recoverHeldWeek({operator:'admin',weekKey:f.week.weekKey,now,reason:'Valid audit reason',evidence:forged,assertAuthorized:()=>{},assertTrustedEvidence:()=>{} }),/digest mismatch/);
 assert.equal(weekly.result(f.week.weekKey)!.status,'HELD');
 assert.equal(teams.isRosterLocked(now),true);

 // 2. Valid staff recovery resolves Week A strictly from paired pre-cutoff evidence (teamA wins, NOT today's richer teamV!).
 const resolved=weekly.recoverHeldWeek({
  operator:'admin',weekKey:f.week.weekKey,now,reason:'Verified stopped backup for week A before unguarded write',
  evidence:evidenceA,assertAuthorized:()=>{},assertTrustedEvidence:trust,
 });
 assert.equal(resolved.idempotentReplay,false);
 assert.equal(resolved.result.status,'FROZEN');
 assert.deepEqual(resolved.result.wealthWinners,[teamA]);
 assert.deepEqual(resolved.result.wildernessWinners,[teamA]);
 assert.deepEqual(resolved.result.wealthReward,{due:10,paid:10,shortfall:0});
 assert.equal(resolved.result.charterStatus,'EXPIRED','Week A reward week already elapsed');
 assert.equal(weekly.teamSnapshot(f.week.weekKey,teamA)!.wealth,2000);
 assert.equal(weekly.teamSnapshot(f.week.weekKey,teamV)!.wealth,1000);
 assert.equal(coldAfterUnguarded.getAccount('a')!.coins,5,'a had 0 + 5 prize share');
 assert.equal(coldAfterUnguarded.getAccount('b')!.coins,1005,'b had 1000 + 5 prize share');
 // Week B latest pointer, titles and tax exemption remain intact!
 assert.equal(weekly.latestResult()!.weekKey,weekB.weekKey);
 assert.equal(sellerTaxExempt(coldAfterUnguarded.getLedger(),'victim',weekB.cutoffAt+HOUR),true);
 assert.equal(sellerTaxExempt(coldAfterUnguarded.getLedger(),'a',weekB.cutoffAt+HOUR),false);
 assert.deepEqual(weekly.heldWeeksDirectory(),[]);
 assert.equal(teams.isRosterLocked(now),false);
 assert.equal(new WeeklyHuntingCaches(gw).availablePage('a',0).records.length,1);

 // 3. Repeated exact resolution is idempotent across cold reload without double-paying or duplicate cache.
 const coldRecovered=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(coldRecovered.initialize().ok,true);
 const gwCold=new FinancialGateway(coldRecovered),weeklyCold=new WeeklyCompetition(gwCold);
 const genBeforeReplay=coldRecovered.getLedger().generation;
 const replay=weeklyCold.recoverHeldWeek({
  operator:'admin',weekKey:f.week.weekKey,now:now+5000,reason:'Repeated exact recovery verification',
  evidence:evidenceA,assertAuthorized:()=>{},assertTrustedEvidence:trust,
 });
 assert.equal(replay.idempotentReplay,true);
 assert.deepEqual(replay.result,resolved.result);
 assert.equal(coldRecovered.getLedger().generation,genBeforeReplay);
 assert.equal(coldRecovered.getAccount('a')!.coins,5);
 assert.equal(coldRecovered.getAccount('b')!.coins,1005);
 assert.equal(weeklyCold.recoveryRecord(f.week.weekKey)!.evidenceDigest,evidenceA.witness.evidenceDigest);
 assert.equal(coldRecovered.getDiagnostics().invariantHolds,true);
 // Conflicting evidence on already-recovered week is rejected.
 const altDigest=computeCutoffEvidenceDigest({...evidenceA,witness:{...evidenceA.witness,sourceId:'other_backup'}});
 const altEvidence={...evidenceA,witness:{...evidenceA.witness,sourceId:'other_backup',evidenceDigest:altDigest}};
 assert.throws(()=>weeklyCold.recoverHeldWeek({
  operator:'admin',weekKey:f.week.weekKey,now:now+6000,reason:'Attempt conflicting replacement',
  evidence:altEvidence,assertAuthorized:()=>{},assertTrustedEvidence:()=>{},
 }),/already frozen/);
});

test('impossible-to-prove recovery evidence reports a concrete gap and keeps the week HELD',()=>{
 const f=fixture();f.team('a');
 // Case 1: unresolved pre-cutoff hunter departure holds the week and blocks recovery.
 const departed=f.week.cutoffAt-1000;
 const recovery=new CombatLogRecovery(f.gateway);
 const combat=new CombatServices(f.gateway,2);combat.beginLife('a',false,f.now());combat.beginLife('victim',false,f.now());
 combat.postBounty('poster','a',10,1,f.now());combat.acceptHunt('victim','a',1,f.now());
 f.set(departed);
 recovery.confirmDeparture({
  accountId:'victim',lifeSequence:1,opponentAccountId:'a',sessionId:'s1',departedAt:departed,lastAcceptedHitAt:departed-100,
  counter:{initiator:'victim',defender:'a',initiatorLife:1,defenderLife:1,startedAt:departed-100,lastHitAt:departed-100,huntEpisode:1},
  location:{dimension:'minecraft:overworld',x:100,y:70,z:100},
 },departed,'req_gap');
 // Take a backup before departure? Even with an earlier backup without the pending departure, live draft still has PENDING safety!
 const earlyBackup=new MockStoragePort();for(const [k,v] of f.storage.shards)earlyBackup.shards.set(k,v);
 const pairedEarly=new EconomyEngine(earlyBackup,new MockEscrowPort(),new MockInventoryPort(),{storageBackend:'cow'});assert.equal(pairedEarly.initialize().ok,true);
 assert.throws(()=>extractPairedCutoffEvidence(pairedEarly.getLedger(),f.week.weekKey,'early_pending_dep'),/unresolved pre-cutoff hunter departures/);

 // Also test stale/contradictory score or fee gap against a clean held week.
 const f2=fixture();const team=f2.team('a');
 const staleBackup=new MockStoragePort();for(const [k,v] of f2.storage.shards)staleBackup.shards.set(k,v);
 // Kill + fee happen AFTER stale backup, then unverified cutoff holds the week.
 f2.gateway.transact({issuer:'test_death_capture:victim',sequence:1,body:{killer:'a',sequence:1},now:f2.now()+100},draft=>{
  assert.equal(f2.weekly.captureCredit(draft,{victim:'victim',killer:'a',lifeSequence:1,now:f2.now()+100,serverVerified:true,wilderness:true}).teamPoint,true);
  draft.debit('admin',50);draft.routeFee(50,'marketTax',f2.now()+100);
  return {};
 });
 f2.unverified();f2.set(f2.week.cutoffAt);f2.coordinator.tick();
 assert.equal(f2.weekly.result(f2.week.weekKey)!.status,'HELD');
 const staleEngine=new EconomyEngine(staleBackup,new MockEscrowPort(),new MockInventoryPort(),{storageBackend:'cow'});assert.equal(staleEngine.initialize().ok,true);
 const staleEv=extractPairedCutoffEvidence(staleEngine.getLedger(),f2.week.weekKey,'stale_monday_backup');
 assert.throws(()=>f2.weekly.recoverHeldWeek({
  operator:'admin',weekKey:f2.week.weekKey,now:f2.now()+100,reason:'Attempt stale backup recovery',
  evidence:staleEv,assertAuthorized:()=>{},assertTrustedEvidence:()=>{},
 }),/disagree with persisted week scores/);
 assert.equal(f2.weekly.result(f2.week.weekKey)!.status,'HELD');
 assert.equal(f2.weekly.teamSnapshot(f2.week.weekKey,team),undefined);
});

test('an exact held-week recovery remains read-only after the recovered charter expires', () => {
 const f = fixture();
 const team = f.team('a');
 f.gateway.transact({issuer:'recovery_expiry_fee',sequence:1,body:{},now:f.now()}, draft => {
  draft.debit('admin',120);
  draft.routeFee(100,'marketTax',f.now());
  draft.put(ROYAL_FREE_HOLD,'ROYAL_TREASURY',20);
  return {};
 });
 const backup = new MockStoragePort();
 for (const [key,value] of f.storage.shards) backup.shards.set(key,value);
 f.unverified();
 f.set(f.week.cutoffAt);
 f.coordinator.tick();
 assert.equal(f.weekly.result(f.week.weekKey)?.status,'HELD');
 const paired = new EconomyEngine(backup,new MockEscrowPort(),new MockInventoryPort(),{storageBackend:'cow'});
 assert.equal(paired.initialize().ok,true);
 const evidence = extractPairedCutoffEvidence(paired.getLedger(),f.week.weekKey,'charter_expiry_backup');
 const input = {operator:'admin',weekKey:f.week.weekKey,now:f.week.cutoffAt+HOUR,reason:'Verify charter expiry replay',
  evidence,assertAuthorized:()=>{},assertTrustedEvidence:()=>{}};
 const recovered = f.weekly.recoverHeldWeek(input);
 assert.deepEqual(recovered.result.wealthWinners,[team]);
 assert.equal(recovered.result.charterStatus,'FUNDED');
 assert.equal(recovered.result.wealthReward?.paid,10);

 const now = recovered.result.charterExpiresAt + 1;
 f.weekly.expireCharters(now);
 const cold = new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
 assert.equal(cold.initialize().ok,true);
 const restored = new WeeklyCompetition(new FinancialGateway(cold));
 const generation = cold.getLedger().generation;
 assert.equal(restored.previewHeldWeekRecovery(input.weekKey,evidence,now,input.assertTrustedEvidence).charterStatus,'EXPIRED');
 const replay = restored.recoverHeldWeek({...input,now});
 assert.equal(replay.idempotentReplay,true);
 assert.equal(replay.result.charterStatus,'EXPIRED');
 assert.deepEqual(replay.recovery,recovered.recovery);
 assert.deepEqual(replay.result.wealthReward,recovered.result.wealthReward);
 const otherEvidence = extractPairedCutoffEvidence(paired.getLedger(),f.week.weekKey,'different_backup');
 assert.throws(()=>restored.recoverHeldWeek({...input,now,evidence:otherEvidence}),/conflicting recovery evidence/);
 assert.equal(cold.getLedger().generation,generation);
});
