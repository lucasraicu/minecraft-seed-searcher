import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {TeamService} from '../../src/core/teams.js';
import {graceKey,teamNumber,type BaseGrace,type BasePlot,type TeamBasePort} from '../../src/core/team_bases.js';
import {eveningWindow,competitionWeek} from '../../src/core/competitive_policy.js';
import {HUNTING_CACHE_ITEMS,HUNTING_CACHE_CATALOG} from '../../src/core/weekly_cache.js';
import {UNSHARED_FEE_SOURCES,WEALTH_SHARE_PERCENT,weeklyWealthShare} from '../../src/core/weekly_fees.js';
import {LABEL_MAX} from '../../src/gameplay/ui/menu.js';
import {TEAM_RULES,CACHE_POTION_TICKS,cachePotionMinutes,chestCacheContents,wholeCacheContents,fitLabel,soloBaseLines,timeLeft,teamRuleLines} from '../../src/gameplay/teams_screens.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from '../core/mock_ports.js';

const HOUR=3_600_000,DAY=24*HOUR;
/** Wednesday 2 December 2026, 12:00 Chicago: outside the Saturday roster lock. */
const T0=Date.UTC(2026,11,2,18);
function fixture(port?:TeamBasePort){
  const engine=new EconomyEngine(new MockStoragePort(),new MockEscrowPort(),new MockInventoryPort(),{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  for(const id of ['a','b','c','d','e'])engine.getOrCreateAccount(id,id.toUpperCase());
  const gateway=new FinancialGateway(engine),teams=new TeamService(gateway,()=>true,port);
  const seq=(actor:string)=>gateway.nextSequence('teams:'+actor);
  return {engine,gateway,teams,seq};
}

test('displayed name, tag, member, response-window, cooldown and kill-credit numbers match the team engine',()=>{
  const {teams,seq}=fixture();
  assert.throws(()=>teams.create('a','N'.repeat(TEAM_RULES.nameMax+1),'T',seq('a'),T0));
  assert.throws(()=>teams.create('a','Alpha','T'.repeat(TEAM_RULES.tagMax+1),seq('a'),T0));
  const blank=teams.create('b','BlankOne','',seq('b'),T0).teamId;
  const spaced=teams.create('c','BlankTwo','   ',seq('c'),T0).teamId;
  assert.equal(teams.team(blank)!.tag,'');
  assert.equal(teams.team(spaced)!.tag,'');
  teams.leave('b',teams.team(blank)!.revision,true,seq('b'),T0);
  teams.leave('c',teams.team(spaced)!.revision,true,seq('c'),T0);
  const {teams:freshTeams,seq:freshSeq}=fixture();
  const team=freshTeams.create('a','N'.repeat(TEAM_RULES.nameMax),'T'.repeat(TEAM_RULES.tagMax),freshSeq('a'),T0).teamId;
  freshTeams.invite('a','b',freshSeq('a'),T0);
  assert.equal(freshTeams.member('b').invitationExpiry![team],T0+TEAM_RULES.responseDays*DAY);
  for(const id of ['b','c','d'].slice(0,TEAM_RULES.maxMembers-1)){if(id!=='b')freshTeams.invite('a',id,freshSeq('a'),T0);freshTeams.join(id,team,freshSeq(id),T0+1);}
  assert.equal(freshTeams.team(team)!.members.length,TEAM_RULES.maxMembers);
  assert.throws(()=>freshTeams.invite('a','e',freshSeq('a'),T0+2),/four members/);
  const left=T0+HOUR;freshTeams.leave('d',freshTeams.team(team)!.revision,true,freshSeq('d'),left);
  assert.ok(freshTeams.member('a').formerAllies.some(x=>x.accountId==='d'&&x.until===left+TEAM_RULES.killCreditHours*HOUR));
  assert.match(freshTeams.departurePreview('a').warning,new RegExp(`${TEAM_RULES.switchCooldownHours}-hour team-switch cooldown`));
  assert.match(freshTeams.departurePreview('a').warning,new RegExp(`${TEAM_RULES.killCreditHours} hours`));
  const other=freshTeams.create('e','Beta','BET',freshSeq('e'),left).teamId;
  assert.throws(()=>freshTeams.invite('e','d',freshSeq('e'),left+TEAM_RULES.switchCooldownHours*HOUR-1),/24 hours/);
  freshTeams.invite('e','d',freshSeq('e'),left+TEAM_RULES.switchCooldownHours*HOUR);
  assert.deepEqual(freshTeams.invitations('d',left+TEAM_RULES.switchCooldownHours*HOUR),[other]);
});

test('the displayed owner-absence period matches when the senior teammate may claim leadership',()=>{
  const {teams,seq}=fixture();
  const team=teams.create('a','Alpha','ALP',seq('a'),T0).teamId;teams.invite('a','b',seq('a'),T0);teams.join('b',team,seq('b'),T0+1);
  teams.observeOwnerActivity('a',T0+2);
  assert.equal(teams.leadershipCandidate(teams.team(team)!,T0+2+TEAM_RULES.ownerAbsenceDays*DAY-1),undefined);
  assert.equal(teams.leadershipCandidate(teams.team(team)!,T0+2+TEAM_RULES.ownerAbsenceDays*DAY),'b');
});

test('the displayed grace period and team base slots match the base rules',()=>{
  const plots:BasePlot[]=[{serial:5,owner:'id:native_b',team:0,name:'Riverside Hut'}];
  const port:TeamBasePort={plots:()=>plots.map(p=>({...p})),nativeOwner:account=>account==='b'?'native_b':undefined,assertChestClosed(){},invalidate(){},publish(){}};
  const {teams,gateway,seq}=fixture(port);
  const team=teams.create('a','Alpha','ALP',seq('a'),T0).teamId;teams.invite('a','b',seq('a'),T0);
  teams.join('b',team,seq('b'),T0+1,teams.soloBaseIds('b'));
  assert.equal(gateway.read<BaseGrace>(graceKey(5))!.until,T0+1+TEAM_RULES.graceHours*HOUR);
  for(let slot=0;slot<TEAM_RULES.baseSlots;slot++)plots.push({serial:10+slot,owner:'id:other',team:teamNumber(team)});
  assert.throws(()=>teams.reclaimBase('b',5,seq('b'),T0+2),/Both team base slots/);
  plots.pop();teams.reclaimBase('b',5,seq('b'),T0+3);
  assert.equal(teams.baseCount(team),TEAM_RULES.baseSlots);
});

test('roster lock and weekly cutoff text match the Chicago schedule',()=>{
  // Saturday 5 December 2026: 21:44 open, 21:45 locked, cutoff 22:00 Chicago (UTC-6).
  assert.equal(eveningWindow(Date.UTC(2026,11,6,3,44)).rosterLocked,false);
  assert.equal(eveningWindow(Date.UTC(2026,11,6,3,45)).rosterLocked,true);
  assert.equal(eveningWindow(Date.UTC(2026,11,6,6,0)).rosterLocked,false);
  assert.equal(competitionWeek(T0).cutoffAt,Date.UTC(2026,11,6,4,0));
  assert.match(TEAM_RULES.rosterLock,/Saturday 21:45 Chicago until standings are verified/);assert.match(TEAM_RULES.weeklyCutoff,/Saturday 22:00 Chicago/);
});

test('Hunting Cache text is computed from the prize catalogues',()=>{
  assert.equal(JSON.parse(HUNTING_CACHE_CATALOG).potionDurationTicks,CACHE_POTION_TICKS);assert.equal(cachePotionMinutes(),3);
  const whole=wholeCacheContents();
  assert.equal(whole.slots,HUNTING_CACHE_ITEMS.length);
  assert.equal(whole.text,'256 arrows, 128 cooked beef, 4 shields, 4 Swiftness I potions, 4 Fire Resistance potions and 16 cobwebs.');
  assert.equal(chestCacheContents(3),'192 arrows, 192 cooked beef, 48 cobwebs, 6 golden apples, 3 shields, 3 Regeneration potions, 3 Swiftness I potions and 3 Fire Resistance potions.');
  assert.equal(chestCacheContents(1),'64 arrows, 64 cooked beef, 16 cobwebs, 2 golden apples, 1 shield, 1 Regeneration potion, 1 Swiftness I potion and 1 Fire Resistance potion.');
});

test('screen text helpers keep key numbers visible and lines short',()=>{
  const label=fitLabel('A very long team name that will not fit','1234 coins');
  assert.ok(Array.from(label).length<=LABEL_MAX);assert.ok(label.endsWith(' · 1234 coins'));
  assert.equal(fitLabel('Alpha','120 coins'),'Alpha · 120 coins');
  assert.equal(timeLeft(T0+7*DAY,T0),'7 days');assert.equal(timeLeft(T0+23*HOUR+1,T0),'24 hours');assert.equal(timeLeft(T0+30*60_000,T0),'30 minutes');
  const lines=soloBaseLines([{serial:5,owner:'id:x',team:0,name:'Riverside Hut',published:false}],p=>p.name!,TEAM_RULES.baseSlots);
  assert.equal(lines[0],'Your solo base: Riverside Hut · private');assert.match(lines[1],new RegExp(`${TEAM_RULES.graceHours} hours`));
  assert.equal(lines[2],`Team base slots: ${TEAM_RULES.baseSlots} of ${TEAM_RULES.baseSlots} used`);assert.match(lines[3],/free one/);
  assert.deepEqual(soloBaseLines([],()=>'',undefined),['No solo base to unclaim. Team bases are shared with teammates.']);
  assert.match(soloBaseLines([{serial:1,owner:'id:x',team:0}],()=>'Hut',undefined,true)[1],/^If accepted/);
  for(const line of teamRuleLines())assert.doesNotMatch(line,/§/);
});

test('team rules organize Roster, Leadership, Bases and Weekly Crowns from actual policy',()=>{
  const lines=teamRuleLines(),text=lines.join('\n');
  for(const heading of ['Roster','Leadership','Bases','Weekly Crowns'])assert.ok(lines.includes(heading),`missing heading ${heading}`);
  assert.equal(weeklyWealthShare({marketTax:100,ticket:500,templatePurchase:100,crownPeek:50}),WEALTH_SHARE_PERCENT);
  assert.equal(UNSHARED_FEE_SOURCES.length,3);
  assert.match(text,new RegExp(`Wealth Crown \\(Merchant Champion\\):.*${WEALTH_SHARE_PERCENT}% of eligible weekly fees`));
  assert.match(text,/excludes lottery tickets, templates and crown peeks/);
  assert.match(text,/0% market tax until the next cutoff/);
  assert.match(text,/Wilderness Crown \(Wilderness Champion\): awards one Team Hunting Cache/);
  assert.match(text,/Regeneration potion, 1 Swiftness I potion and 1 Fire Resistance potion per winning member/);
  assert.match(text,/Top Merchant & Top Hunter/);
  assert.match(text,new RegExp(`Up to ${TEAM_RULES.maxMembers} members`));
  assert.match(text,new RegExp(`Owner away ${TEAM_RULES.ownerAbsenceDays} days`));
  assert.match(text,new RegExp(`${TEAM_RULES.baseSlots} team base slots`));
  assert.match(text,new RegExp(TEAM_RULES.weeklyCutoff.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
});
