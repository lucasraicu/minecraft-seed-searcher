import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {EveningCoordinator} from '../../src/core/evening_coordinator.js';
import {sellerTaxExempt,WeeklyCompetition,type CompetitionWealthEntry} from '../../src/core/weekly_competition.js';
import {TeamService} from '../../src/core/teams.js';
import {CombatServices} from '../../src/core/combat_services.js';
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
  return {storage,inventory,escrow,engine,gateway,weekly,teams,coordinator,week,set,now:()=>now,wealth,team,unverified:()=>{wealthUnavailable=true;}};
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
  assert.deepEqual(f.coordinator.notices().map(n=>n.kind),['HUNT_PAUSED','CENTER_INVITATION','WILDERNESS_PEACE','HUNT_RESUMED']);
  const ids=f.coordinator.notices().map(n=>n.id);f.coordinator.acknowledgeNotices(ids,f.now());assert.equal(f.coordinator.notices().length,0);
  f.set(date(21,50));assert.throws(()=>f.coordinator.tick(),/regressed/);
  assert.throws(()=>f.gateway.transact({issuer:'regressed_spend',sequence:1,body:{},now:f.now()},draft=>{draft.debit('a',1);return {};}),/regressed/);
  assert.equal(f.engine.getAccount('a')!.coins,1000);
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

test('an unresolved pre-cutoff hunter departure holds the result instead of paying a possibly incorrect winner',()=>{
 const f=fixture(),week=f.week;f.team('a');
 const departed=week.cutoffAt-1;f.set(departed);
 f.gateway.transact({issuer:'fixture_departure_pending',sequence:1,body:{},now:departed},draft=>{
  draft.state('combat:disconnect:victim',{counter:{initiator:'victim'},departedAt:departed,safety:{status:'PENDING'}});return {};
 });
 f.set(week.cutoffAt);f.coordinator.tick();
 const result=f.weekly.result(week.weekKey)!;assert.equal(result.status,'HELD');assert.ok(result.reason?.includes('land-safety receipt'));
 assert.deepEqual(result.wealthWinners,[]);assert.equal(result.wealthReward,undefined);
});
