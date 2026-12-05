/** Native persistence acceptance of financial policy. Scripted death-credit
 * inputs are explicitly fixtures; native hit/death/claim producers have their
 * own required observations and cannot be qualified by these transitions. */
import {world,ItemStack,type Player} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {EconomyEngine} from '../../server-addons/economy/src/core/engine.js';
import {FinancialGateway} from '../../server-addons/economy/src/core/financial_gateway.js';
import {CombatServices} from '../../server-addons/economy/src/core/combat_services.js';
import {WeeklyCompetition} from '../../server-addons/economy/src/core/weekly_competition.js';
import {WeeklyHuntingCaches} from '../../server-addons/economy/src/core/weekly_cache.js';
import {TeamService} from '../../server-addons/economy/src/core/teams.js';
import {EveningCoordinator} from '../../server-addons/economy/src/core/evening_coordinator.js';
import {competitionWeek} from '../../server-addons/economy/src/core/competitive_policy.js';
import {chicagoCivilToUtcEpoch} from '../../server-addons/economy/src/core/lottery_schedule.js';
import {MinecraftInventory} from '../../server-addons/economy/src/runtime/inventory.js';
import {getVerifiedWealthRanking} from '../../server-addons/economy/src/gameplay/verified_wealth_snapshot.js';
import {assert,QualificationStorage,wait} from './native_support.js';
const KEY='qualification:competitive_policy_finance',LAUNCH=chicagoCivilToUtcEpoch(2026,10,28,12,0).epochMs,HOUR=3600000;
interface Checkpoint {version:2;actors:[string,string,string];oldExpiry:number;newExpiry:number;oldContribution:string;newContribution:string;cycles:{owner:string;coins:number;hall:string;reserveDiamonds:number};weekly:{week:string;now:number;teams:[string,string];result:string;snapshots:string[];taxWeeks:string[];cacheIds:string[];balances:number[]};}
function engine(scope:string):EconomyEngine<ItemStack>{const value=new EconomyEngine(new QualificationStorage(scope),{} as any,new MinecraftInventory(),{storageBackend:'cow'});assert(value.initialize().ok,'Native policy fixture financial root could not initialize');return value;}
function fund(value:EconomyEngine<ItemStack>,account:string,player:Player,count=10,royal=false):void {
 const container=player.getComponent('minecraft:inventory')!.container!;assert(container.emptySlotsCount===container.size,'Native policy funding must not overwrite existing originals');container.setItem(0,new ItemStack('minecraft:diamond',count));
 assert((royal?value.depositRoyalDiamonds(account,count,1):value.deposit(account,count)).ok,'Native policy fixture did not consume real diamond backing');assert(container.emptySlotsCount===container.size,'Native policy funding left unobserved diamond custody');
}
function verified(platform:EconomyPlatform,value:EconomyEngine<ItemStack>){assert(value.getLedger().monetary.jobHeldCoins===0,'Native policy fixture unexpectedly contains request holds');const snapshot=getVerifiedWealthRanking({...platform,engine:value,wealthContributionAdapter:undefined});assert(snapshot.status==='healthy','Native policy wealth adapter is not verified');return snapshot.entries;}
async function qualifyCycles(actors:readonly [string,string,string],players:readonly [Player,Player,Player]):Promise<Checkpoint['cycles']> {
 const [owner,target,admin]=actors,value=engine('policy_cycles');for(const [index,id] of actors.entries())fund(value,id,players[index]);fund(value,admin,players[2],50,true);
 const gateway=new FinancialGateway(value),old=new CombatServices(gateway),current=new CombatServices(gateway,2),held=(id:string)=>value.getLedger().publicHolds.get(id)?.coins??0;
 new WeeklyCompetition(gateway).activate(admin,LAUNCH,()=>{});
 old.postBounty(admin,target,10,1,LAUNCH);old.acceptHunt(owner,target,1,LAUNCH);const baseline=value.getAccount(owner)!.coins;
 assert(held(`royal:streak:${owner}`)===250,'Native legacy entitlement lost its250coin backing');current.beginLife(owner,false,LAUNCH);
 // Simulated deaths are independent game events. Schedule each on a fresh
 // tick, leaving the capture, settlement and replay transactions intact.
 const kill=async(index:number,now:number)=>{
  await wait(2);
  const victim=`qualification_policy_victim_${index}`;
  value.getOrCreateAccount(victim,`Native credit fixture ${index}`);
  const lifeSequence=current.beginLife(victim,true,now);
  current.pendingDeath({victim,killer:owner,lifeSequence,now,serverVerified:true,wilderness:true});
 };
 for(let i=1;i<=5;i++)await kill(i,LAUNCH+i);
 assert(held(`combat:bounty:${owner}`)===50&&held(`royal:streak:${owner}`)===200&&current.profile(owner).cycle?.termsVersion===1,'Native new producer reinterpreted a funded old50/200promise');
 for(let i=6;i<=10;i++)await kill(i,LAUNCH+i);await wait(2);current.resolvePendingDeaths();current.resolvePendingDeaths();assert(value.getAccount(owner)!.coins===baseline+250&&held(`royal:streak:${owner}`)===0,'Native old cycle did not settle exactly its promised250coins');
 for(let i=11;i<=15;i++)await kill(i,LAUNCH+100+i);
 const rampage=gateway.read<any>(`combat:bounty:${owner}`);assert(rampage.civic===25&&held(`royal:streak:${owner}`)===125&&current.profile(owner).cycle?.termsVersion===2&&current.profile(owner).cycle?.civicTopupCoins===25,'Native new cycle did not reserve150with25visible and25survivaltopup');
 await wait(2);current.resolvePendingDeaths();current.settleExpired(rampage.civicExpiry);current.settleExpired(rampage.civicExpiry+1);assert(value.getAccount(owner)!.coins===baseline+300&&held(`royal:streak:${owner}`)===100,'Native new survival did not pay50once and preserve100Ascensionbacking');
 const afterPeace=chicagoCivilToUtcEpoch(2026,10,30,12,0).epochMs;for(let i=16;i<=20;i++)await kill(i,afterPeace+i);await wait(2);current.resolvePendingDeaths();current.resolvePendingDeaths();
 assert(value.getAccount(owner)!.coins===baseline+400&&held(`royal:streak:${owner}`)===0&&current.profile(owner).cycle===undefined&&value.getDiagnostics().invariantHolds,'Native new100Ascension or conservation failed');
 return {owner,coins:value.getAccount(owner)!.coins,hall:JSON.stringify(gateway.read(`combat:hall:${owner}`)),reserveDiamonds:value.getLedger().reserveDiamonds};
}
export async function qualifyNativePolicyFinance(platform:EconomyPlatform,players:readonly [Player,Player,Player],receipt:any):Promise<void> {
 const actors=players.map(player=>platform.account(player)) as [string,string,string],[a,b,admin]=actors,promises=engine('policy_promises');
 for(const [index,id] of actors.entries())fund(promises,id,players[index]);
 const gateway=new FinancialGateway(promises),legacy=new CombatServices(gateway),current=new CombatServices(gateway,2),old=legacy.postBounty(a,admin,20,1,LAUNCH),next=current.postBounty(b,admin,20,1,LAUNCH+1),contributions=current.bounties().find(row=>row.target===admin)!.contributions;
 assert(old.expires===chicagoCivilToUtcEpoch(2026,10,29,21,30).epochMs&&next.expires===chicagoCivilToUtcEpoch(2026,10,29,22,0).epochMs&&contributions[0].termsVersion===undefined&&contributions[1].termsVersion===2,'Native old/new funded promises were reinterpreted');
 assert(JSON.stringify(current.postBounty(a,admin,20,1,LAUNCH+2))===JSON.stringify(old)&&promises.getLedger().publicHolds.get(`combat:bounty:${admin}`)?.coins===40,'Native legacy request replay changed its promise or backing');
 const cycles=await qualifyCycles(actors,players),weeklyEngine=engine('policy_weekly');for(const [index,id] of actors.entries())fund(weeklyEngine,id,players[index]);fund(weeklyEngine,admin,players[2],4,true);
 const weeklyGateway=new FinancialGateway(weeklyEngine),weekly=new WeeklyCompetition(weeklyGateway),launch=weekly.activate(admin,LAUNCH,()=>{});let now=launch.firstWeekStartAt+12*HOUR;
 const coordinator=new EveningCoordinator(weeklyGateway,{now:()=>now,verifiedWealth:()=>verified(platform,weeklyEngine)});coordinator.tick();
 try{
  const teams=new TeamService(weeklyGateway,()=>true),seq=(owner:string)=>weeklyGateway.nextSequence(`teams:${owner}`),alpha=teams.create(a,'Native Alpha','ALPHA',seq(a),now).teamId,beta=teams.create(b,'Native Beta','BETA',seq(b),now).teamId,week=competitionWeek(now);
  for(const [index,killer] of [a,b].entries())weeklyGateway.transact({issuer:`qualification_policy_credit:${index}`,sequence:1,body:{killer,life:index+1},now},draft=>{const credit=weekly.captureCredit(draft,{victim:admin,killer,lifeSequence:index+1,now,serverVerified:true,wilderness:true});assert(credit.teamPoint&&credit.eligible,'Native tied team credit fixture failed');return {credited:true};});
  weeklyGateway.transact({issuer:'qualification_collected_fee',sequence:1,body:{fee:20},now},draft=>{
   draft.debit(admin,20);draft.routeFee(20,'stallOpening',now);return {collected:20};
  });
  receipt.policyDeathCreditsSeeded=true;
  now=week.cutoffAt-15*60000;coordinator.tick();const beforeRoster=JSON.stringify(teams.team(alpha));let locked=false;try{teams.leave(a,teams.team(alpha)!.revision,true,seq(a),now);}catch{locked=true;}assert(locked&&JSON.stringify(teams.team(alpha))===beforeRoster,'Native2145roster lock changed its saved roster');
  now=week.cutoffAt-5*60000;coordinator.tick();now=week.cutoffAt;assert(weeklyEngine.transferCoins(admin,b,50,'1').ok,'Native cutoff payment fixture failed');
  const result=weekly.result(week.weekKey)!;assert(result.status==='FROZEN'&&JSON.stringify(result.wealthWinners)===JSON.stringify([alpha,beta].sort())&&JSON.stringify(result.wildernessWinners)===JSON.stringify([alpha,beta].sort())&&weekly.teamSnapshot(week.weekKey,alpha)!.wealth===100&&weekly.teamSnapshot(week.weekKey,beta)!.wealth===100&&weeklyEngine.getAccount(b)!.coins===151,'Native payment reached the wallet before the tied pre-payout snapshot');
  assert(result.wealthReward?.due===2&&result.wealthReward.paid===2&&result.wealthReward.shortfall===0&&!weekly.fundCharters(now),'Native fee share should pay one coin to each winning member once');
  const taxIds=[a,b].map(owner=>'competition:tax_free:'+owner),cacheIds=[alpha,beta].map(team=>`competition:cache:${week.weekKey}:${team}`),caches=new WeeklyHuntingCaches(weeklyGateway);
  assert(taxIds.every(id=>weeklyGateway.read<any>(id)?.start===week.cutoffAt)&&weeklyEngine.getAccount(a)!.coins===101&&weeklyEngine.getAccount(b)!.coins===151&&cacheIds.every((id,index)=>caches.record(id).recipient===[a,b][index]&&caches.record(id).status==='PENDING'),'Tied weekly awards lost a share, tax-free week, or cache');
  now=week.nextStartAt+12*HOUR;coordinator.tick();teams.leave(a,teams.team(alpha)!.revision,true,seq(a),now);
  assert(weeklyGateway.read<any>(taxIds[0]).week===week.weekKey&&caches.record(cacheIds[0]).recipient===a&&weekly.teamSnapshot(week.weekKey,alpha)!.leader===a,'Disbanding erased original snapshot beneficiaries');
  receipt.checks.nativeVersionedOldAndNewPromises=true;receipt.checks.nativeEveningFreezeBeforePayout=true;receipt.checks.nativeWeeklyTieFeeSharesAndTaxWeeks=true;
  const saved:Checkpoint={version:2,actors,oldExpiry:old.expires,newExpiry:next.expires,oldContribution:JSON.stringify(contributions[0]),newContribution:JSON.stringify(contributions[1]),cycles,weekly:{week:week.weekKey,now,teams:[alpha,beta],result:JSON.stringify(weekly.result(week.weekKey)),snapshots:[alpha,beta].map(id=>JSON.stringify(weekly.teamSnapshot(week.weekKey,id))),taxWeeks:taxIds.map(id=>JSON.stringify(weeklyGateway.read(id))),cacheIds,balances:actors.map(id=>weeklyEngine.getAccount(id)!.coins)}};
  assert(promises.getDiagnostics().invariantHolds&&weeklyEngine.getDiagnostics().invariantHolds,'Native policy finance broke conservation');world.setDynamicProperty(KEY,JSON.stringify(saved));assert(world.getDynamicProperty(KEY)===JSON.stringify(saved),'Native policy checkpoint did not persist');receipt.policyFinanceCheckpoint=saved;
 }finally{coordinator.dispose();}
}
export function verifyStoppedNativePolicyFinance(platform:EconomyPlatform,receipt:any):void {
 const raw=world.getDynamicProperty(KEY);assert(typeof raw==='string','Stopped policy financial checkpoint missing');const saved=JSON.parse(raw) as Checkpoint;assert(saved.version===2&&saved.actors.length===3,'Stopped policy checkpoint malformed');const [a,b,admin]=saved.actors;
 const promises=engine('policy_promises'),current=new CombatServices(new FinancialGateway(promises),2),contributions=current.bounties().find(row=>row.target===admin)!.contributions;
 assert(JSON.stringify(contributions[0])===saved.oldContribution&&JSON.stringify(contributions[1])===saved.newContribution&&promises.getLedger().publicHolds.get(`combat:bounty:${admin}`)?.coins===40,'Stopped native promises changed terms or backing');
 current.settleExpired(saved.oldExpiry);assert(promises.getAccount(admin)!.coins===110&&promises.getAccount(a)!.coins===88&&promises.getAccount(b)!.coins===78&&promises.getLedger().publicHolds.get(`combat:bounty:${admin}`)?.coins===20,'Stopped old2130promise settled using new terms');
 current.settleExpired(saved.newExpiry);current.settleExpired(saved.newExpiry+1);assert(promises.getAccount(admin)!.coins===120&&promises.getAccount(a)!.coins===88&&promises.getAccount(b)!.coins===88,'Stopped new2200promise was lost or paid twice');
 const cycles=engine('policy_cycles'),cycleGateway=new FinancialGateway(cycles),cycleService=new CombatServices(cycleGateway,2);cycleService.resolvePendingDeaths();cycleService.resolvePendingDeaths();assert(cycles.getAccount(saved.cycles.owner)!.coins===saved.cycles.coins&&cycles.getLedger().reserveDiamonds===saved.cycles.reserveDiamonds&&JSON.stringify(cycleGateway.read(`combat:hall:${saved.cycles.owner}`))===saved.cycles.hall&&cycles.getDiagnostics().invariantHolds,'Stopped old/new cycles replayed rewards or lost backing');
 const value=engine('policy_weekly'),gateway=new FinancialGateway(value),weekly=new WeeklyCompetition(gateway),coordinator=new EveningCoordinator(gateway,{now:()=>saved.weekly.now,verifiedWealth:()=>verified(platform,value)});
 try{
  coordinator.tick();coordinator.tick();assert(JSON.stringify(weekly.result(saved.weekly.week))===saved.weekly.result&&saved.weekly.teams.every((id,index)=>JSON.stringify(weekly.teamSnapshot(saved.weekly.week,id))===saved.weekly.snapshots[index]),'Stopped native weekly cutoff recalculated its frozen winners or roster');
  const caches=new WeeklyHuntingCaches(gateway);for(const [index,owner] of [a,b].entries()){const id='competition:tax_free:'+owner;assert(JSON.stringify(gateway.read(id))===saved.weekly.taxWeeks[index]&&caches.record(saved.weekly.cacheIds[index]).recipient===owner&&caches.record(saved.weekly.cacheIds[index]).status==='PENDING','Stopped tied awards lost their tax-free week or cache recipient');}
  assert(!weekly.fundCharters(saved.weekly.now)&&saved.actors.every((id,index)=>value.getAccount(id)!.coins===saved.weekly.balances[index])&&value.getDiagnostics().invariantHolds&&promises.getDiagnostics().invariantHolds,'Stopped native policy replayed awards or changed coin conservation');receipt.checks.nativeCompetitionStoppedRecovery=true;
 }finally{coordinator.dispose();}
}
