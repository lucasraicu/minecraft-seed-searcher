import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {TeamService} from '../../src/core/teams.js';
import {WeeklyCompetition,extractPairedCutoffEvidence,type EligibleDeathInput} from '../../src/core/weekly_competition.js';
import {EveningCoordinator} from '../../src/core/evening_coordinator.js';
import {competitionWeek} from '../../src/core/competitive_policy.js';
import {chicagoCivilToUtcEpoch} from '../../src/core/lottery_schedule.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from './mock_ports.js';
const LAUNCH=chicagoCivilToUtcEpoch(2026,10,28,12,0).epochMs,HOUR=3600000,DAY=86400000;
function fixture(){
 const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort(),engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
 for(const id of ['admin','a','b','c','d','e','v','v1','v2','v3','v4','v5'])engine.getOrCreateAccount(id,id);
 const gateway=new FinancialGateway(engine),teams=new TeamService(gateway,()=>true),weekly=new WeeklyCompetition(gateway);
 const launch=weekly.activate('admin',LAUNCH,()=>{}),T=launch.firstWeekStartAt+12*HOUR;
 const seq=(id:string)=>gateway.nextSequence(`teams:${id}`);
 const create=(actor='a',now=T)=>teams.create(actor,actor.toUpperCase(),actor.toUpperCase(),seq(actor),now).teamId;
 const join=(teamId:string,target:string,now=T)=>{teams.invite('a',target,seq('a'),now);teams.join(target,teamId,seq(target),now);};
 const credit=(killer:string,victim='v',now=T,extra:Partial<EligibleDeathInput>={})=>{
  const issuer=`test_death_capture:${victim}`,sequence=gateway.nextSequence(issuer);
  return gateway.transact({issuer,sequence,body:{killer,sequence},now},draft=>weekly.captureCredit(draft,{killer,victim,lifeSequence:sequence,now,serverVerified:true,wilderness:true,...extra}));
 };
 return {storage,escrow,inventory,engine,gateway,teams,weekly,T,create,join,credit,seq};
}
test('all four teammates can score the same victim; 29:59 is blocked and 30:00 passes after cold reopen',()=>{
 const f=fixture(),team=f.create();for(const teammate of ['b','c','d'])f.join(team,teammate);
 const week=competitionWeek(f.T).weekKey;
 for(const teammate of ['a','b','c','d'])assert.equal(f.credit(teammate).teamPoint,true);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 const gateway=new FinancialGateway(cold),restored=new WeeklyCompetition(gateway);
 function tryCredit(now:number){
  const issuer='credit_after_reopen',lifeSequence=gateway.nextSequence(issuer);
  return gateway.transact({issuer,sequence:lifeSequence,body:{now},now},draft=>restored.captureCredit(draft,
   {killer:'a',victim:'v',now,lifeSequence,serverVerified:true,wilderness:true}));
 }
 const refused=tryCredit(f.T+29*60_000+59_000);
 assert.equal(refused.reason,'RECENT_VICTIM');assert.equal(refused.until,f.T+30*60_000);
 assert.equal(restored.teamScore(week,team).kills,4);
 assert.equal(tryCredit(f.T+30*60_000).teamPoint,true);
 assert.equal(restored.teamScore(week,team).kills,5);
 assert.equal(cold.getDiagnostics().invariantHolds,true);
});
test('an old window derives credit time from its one-hour expiry, then keeps the replacement window at thirty minutes',()=>{
 const f=fixture();
 f.gateway.transact({issuer:'seed_legacy_credit',sequence:1,body:{},now:f.T},draft=>{
  draft.state('competition:credit:v',{version:1,victim:'v',lastAt:f.T,entries:[{attacker:'a',group:'solo:a',until:f.T+HOUR}]});return {};
 });
 assert.equal(f.credit('a','v',f.T+30*60_000-1).until,f.T+30*60_000);
 assert.equal(f.credit('a','v',f.T+30*60_000).eligible,true);
 assert.equal(f.gateway.read<{version:number}>('competition:credit:v')?.version,2);
 assert.equal(f.credit('a','v',f.T+HOUR-1).until,f.T+HOUR);
 assert.equal(f.credit('a','v',f.T+HOUR).eligible,true);
});
test('an independent attacker cannot reset their victim cooldown by creating a team, while another independent remains eligible',()=>{
 const f=fixture();assert.equal(f.credit('a').eligible,true);f.create('a',f.T+1);
 assert.equal(f.credit('a','v',f.T+2).reason,'RECENT_VICTIM');assert.equal(f.credit('b','v',f.T+3).eligible,true);
 assert.equal(f.weekly.playerScore(competitionWeek(f.T).weekKey,'a').kills,1);
});
test('former teammates remain excluded for24hours after departure, independently of ordinary repeat credit',()=>{
 const f=fixture(),team=f.create();f.join(team,'v');assert.equal(f.credit('a').reason,'SAME_TEAM');
 f.teams.leave('v',f.teams.team(team)!.revision,true,f.seq('v'),f.T+1);
 assert.equal(f.credit('a','v',f.T+HOUR*2).reason,'FORMER_TEAMMATE');
 assert.equal(f.credit('v','a',f.T+DAY).reason,'FORMER_TEAMMATE');assert.equal(f.credit('a','v',f.T+DAY+1).eligible,true);
});
test('four weekly scorer slots survive departure and replacement; a fifth member still earns personal progression credit',()=>{
 const f=fixture(),team=f.create();for(const member of ['b','c','d'])f.join(team,member);
 ['a','b','c','d'].forEach((killer,i)=>assert.equal(f.credit(killer,`v${i+1}`).teamPoint,true));
 f.teams.leave('d',f.teams.team(team)!.revision,true,f.seq('d'),f.T+1);f.join(team,'e',f.T+2);
 const result=f.credit('e','v5',f.T+3),week=competitionWeek(f.T).weekKey;
 assert.equal(result.eligible,true);assert.equal(result.teamPoint,false);assert.equal(f.weekly.teamScore(week,team).kills,4);
 assert.deepEqual(f.weekly.killStandings(week).teams.get(team),{weekly:4,allTime:5});
 assert.deepEqual(f.weekly.teamScore(week,team).scorers,['a','b','c','d']);assert.equal(f.weekly.playerScore(week,'e').kills,1);
});
test('there is no partial first-week score, arena/test/unverified credit or peaceful-hours score',()=>{
 const f=fixture();assert.equal(f.credit('a','v1',LAUNCH+1).eligible,true);assert.equal(f.weekly.playerScore(competitionWeek(LAUNCH).weekKey,'a').kills,0);
 assert.equal(f.credit('a','v2',f.T,{wilderness:false}).reason,'ARENA_OR_OTHER_ZONE');
 assert.equal(f.credit('a','v3',f.T,{testDeath:true}).reason,'TEST_DEATH');assert.equal(f.credit('a','v4',f.T,{serverVerified:false}).reason,'UNVERIFIED');
 const peace=chicagoCivilToUtcEpoch(2026,11,1,22,0).epochMs;assert.equal(f.credit('a','v5',peace).reason,'PEACE');
 assert.equal(f.credit('a','v2',peace-1).eligible,true,'The hunt warning is still ordinary wilderness combat time');
});
test('a repeated authoritative death-capture request cannot issue a second score and regressed credit times remain held',()=>{
 const f=fixture(),issuer='test_once',event={killer:'a',victim:'v',lifeSequence:1,now:f.T,serverVerified:true,wilderness:true};
 const request={issuer,sequence:1,body:{victim:'v',life:1},now:f.T};
 const first=f.gateway.transact(request,draft=>f.weekly.captureCredit(draft,event));
 assert.deepEqual(f.gateway.transact(request,()=>{throw Error('Repeated transition executed');}),first);
 assert.equal(f.weekly.playerScore(competitionWeek(f.T).weekKey,'a').kills,1);
 assert.throws(()=>f.credit('b','v',f.T-1),/clock regressed/);
 assert.equal(f.weekly.playerScore(competitionWeek(f.T).weekKey,'b').kills,0);
});

test('lifetime standings combine warmup and earlier weeks, preserve original team and survive restart',()=>{
 const f=fixture(),team=f.create('a',LAUNCH);
 f.credit('a','v1',LAUNCH+1);f.credit('a','v2',f.T);
 f.join(team,'b',f.T+2);
 f.teams.setRole('a','b','OWNER',f.teams.team(team)!.revision,f.seq('a'),f.T+3);
 f.teams.leave('a',f.teams.team(team)!.revision,true,f.seq('a'),f.T+4);
 const later=f.T+7*DAY;
 f.credit('a','v3',later);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
 assert.equal(cold.initialize().ok,true);
 const standings=new WeeklyCompetition(new FinancialGateway(cold)).killStandings(competitionWeek(later).weekKey);
 assert.deepEqual(standings.players.get('a'),{weekly:1,allTime:3});
 assert.deepEqual(standings.teams.get(team),{weekly:0,allTime:2});
});

test('held-week recovery preserves historical kill standings and blocks late death credits on the recovered week',()=>{
 const f=fixture(),team=f.create('a',f.T),week=competitionWeek(f.T);
 let now=f.T;
 const coord=new EveningCoordinator(f.gateway,{now:()=>now,verifiedWealth:()=>[]});
 coord.tick();
 assert.equal(f.credit('a','v1',now+10).teamPoint,true);
 // Capture paired backup before cutoff while coordinator witness matches generation.
 const backup=new MockStoragePort();for(const [k,v] of f.storage.shards)backup.shards.set(k,v);
 now=week.cutoffAt;
 coord.tick();
 assert.equal(f.weekly.result(week.weekKey)!.status,'HELD','Missing verified wealth holds week while preserving kill scores');
 assert.equal(f.weekly.killStandings(week.weekKey).teams.get(team)!.weekly,1);
 const paired=new EconomyEngine(backup,new MockEscrowPort(),new MockInventoryPort(),{storageBackend:'cow'});
 assert.equal(paired.initialize().ok,true);
 const evidence=extractPairedCutoffEvidence(paired.getLedger(),week.weekKey,'credit_backup');
 const recovered=f.weekly.recoverHeldWeek({
  operator:'admin',weekKey:week.weekKey,now:now+1000,reason:'Recover held week with paired pre-cutoff backup',
  evidence,assertAuthorized:()=>{},assertTrustedEvidence:()=>{},
 });
 assert.equal(recovered.result.status,'FROZEN');
 assert.deepEqual(recovered.result.wildernessWinners,[team]);
 assert.equal(f.weekly.teamSnapshot(week.weekKey,team)!.kills,1);
 assert.deepEqual(f.weekly.killStandings(week.weekKey).teams.get(team),{weekly:1,allTime:1});
 // Later week kill still works while the recovered week stays frozen against late credits.
 const later=week.nextStartAt+HOUR;
 assert.equal(f.credit('a','v2',later).teamPoint,true);
 assert.deepEqual(f.weekly.killStandings(competitionWeek(later).weekKey).teams.get(team),{weekly:1,allTime:2});
 assert.throws(()=>f.gateway.transact({issuer:'late_credit',sequence:1,body:{},now:f.T+20},draft=>
  f.weekly.captureCredit(draft,{killer:'a',victim:'v3',lifeSequence:1,now:f.T+20,serverVerified:true,wilderness:true})),/frozen weekly result/);
});
