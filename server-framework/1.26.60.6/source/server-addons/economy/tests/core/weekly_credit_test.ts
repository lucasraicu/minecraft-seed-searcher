import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {TeamService} from '../../src/core/teams.js';
import {WeeklyCompetition,type EligibleDeathInput} from '../../src/core/weekly_competition.js';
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
test('hourly credit follows the attacking team; repeats do not extend expiry and persisted state survives cold load',()=>{
 const f=fixture(),team=f.create();f.join(team,'b');const week=competitionWeek(f.T).weekKey;
 assert.equal(f.credit('a').teamPoint,true);assert.equal(f.credit('b','v',f.T+HOUR/2).eligible,false);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 const restored=new WeeklyCompetition(new FinancialGateway(cold));assert.equal(restored.teamScore(week,team).kills,1);
 const next=f.credit('b','v',f.T+HOUR);assert.equal(next.eligible,true);assert.equal(next.teamPoint,true);assert.equal(f.weekly.teamScore(week,team).kills,2);
 assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('an independent attacker cannot reset their victim cooldown by creating a team, while another independent remains eligible',()=>{
 const f=fixture();assert.equal(f.credit('a').eligible,true);f.create('a',f.T+1);
 assert.equal(f.credit('a','v',f.T+2).reason,'RECENT_VICTIM');assert.equal(f.credit('b','v',f.T+3).eligible,true);
 assert.equal(f.weekly.playerScore(competitionWeek(f.T).weekKey,'a').kills,1);
});
test('former teammates remain excluded for24hours after departure, independently of ordinary hourly credit',()=>{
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
