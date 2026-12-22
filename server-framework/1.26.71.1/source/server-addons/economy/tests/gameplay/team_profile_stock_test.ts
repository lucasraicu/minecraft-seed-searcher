import {test,beforeEach,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {ActionFormData,FormCancelationReason,MockPlayer,system,world} from './mock_minecraft.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {TeamService} from '../../src/core/teams.js';
import type {TeamBasePort} from '../../src/core/team_bases.js';
import {WeeklyCompetition} from '../../src/core/weekly_competition.js';
import {CombatServices} from '../../src/core/combat_services.js';
import {competitionWeek} from '../../src/core/competitive_policy.js';
import {CURRENT_MILESTONE_IDS} from '../../src/gameplay/advancements.js';
import {formatProgressBar,readProfile,showProfile} from '../../src/gameplay/profiles_ui.js';
import {openTeamsMenu} from '../../src/gameplay/teams_ui.js';
import {plain} from '../../src/gameplay/ui/menu.js';
import {SessionManager} from '../../src/gameplay/validation.js';
import type {Installed} from '../../src/gameplay/financial_gameplay.js';
import {MockEscrowPort,MockInventoryPort,MockStoragePort} from '../core/mock_ports.js';

const T=Date.UTC(2026,11,2,18); // Wednesday 2026-12-02 12:00 Chicago (open week 2026-11-29)
const origActionShow=ActionFormData.prototype.show;
const origSendScriptEvent=system.sendScriptEvent;
const origRunTimeout=system.runTimeout;
const origGetProp=world.getDynamicProperty;
const origSetProp=world.setDynamicProperty;
const origDateNow=Date.now;

beforeEach(()=>{Date.now=()=>T;});
afterEach(()=>{
 ActionFormData.prototype.show=origActionShow;
 system.sendScriptEvent=origSendScriptEvent;
 system.runTimeout=origRunTimeout;
 world.getDynamicProperty=origGetProp;
 world.setDynamicProperty=origSetProp;
 Date.now=origDateNow;
});

function createFixture(options:{withBases?:boolean;teamBases?:number}={}){
 const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
 const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});
 assert.equal(engine.initialize().ok,true);
 engine.getBankCommission=()=>({commissioned:true} as any);
 for(const [id,name] of [['a','Alice'],['b','Bob'],['c','Carol'],['d','Dave']] as const){
  engine.getOrCreateAccount(id,name);
 }
 const gateway=new FinancialGateway(engine);
 const basePort:TeamBasePort|undefined=options.withBases===false?undefined:{
  plots:()=>Array.from({length:options.teamBases??1},(_,i)=>({serial:i+1,owner:'team:1',team:1,name:`Base ${i+1}`})),
  nativeOwner:()=>undefined,
  assertChestClosed(){},
  invalidate(){},
  publish(){},
 };
 const teams=new TeamService(gateway,()=>true,basePort);
 const weekly=new WeeklyCompetition(gateway);
 const combat=new CombatServices(gateway,2);
 const pA=new MockPlayer('native_a','Alice'),pB=new MockPlayer('native_b','Bob'),pC=new MockPlayer('native_c','Carol');
 const online=new Map<string,{account:string;player:any}>([
  [pA.id,{account:'a',player:pA}],
  [pB.id,{account:'b',player:pB}],
  [pC.id,{account:'c',player:pC}],
 ]);
 const milestones=new Map<string,number>([[pA.id,4],[pB.id,12],[pC.id,0]]);
 const state={
  platform:{
   engine,
   account:(p:any)=>p.id==='native_a'?'a':p.id==='native_b'?'b':p.id==='native_c'?'c':'unknown',
   bank:{isMaintenance:()=>false,getState:()=>({cx:0,cz:0,dimension:'minecraft:overworld',origin:{x:0,y:64,z:0},bounds:{min:{x:-16,y:64,z:-16},max:{x:16,y:95,z:16}}})},
  },
  gateway,teams,weekly,combat,online,
  milestoneCount:(p:any)=>milestones.get(p.id),
 } as unknown as Installed;
 const seq=(actor:string)=>gateway.nextSequence('teams:'+actor);
 const createTeam=(actor:string,name:string,tag:string,when=T)=>teams.create(actor,name,tag,seq(actor),when).teamId;
 const joinTeam=(leader:string,member:string,teamId:string,when=T)=>{
  teams.invite(leader,member,seq(leader),when);
  teams.join(member,teamId,seq(member),when);
 };
 const deposit=(account:string,diamonds:number)=>{
  inventory.getOrCreateInventory(account).diamonds=diamonds;
  assert.equal(engine.deposit(account,diamonds).ok,true);
 };
 return {engine,gateway,teams,weekly,combat,inventory,state,pA,pB,pC,online,milestones,seq,createTeam,joinTeam,deposit};
}

function buttonIndex(form:ActionFormData,pattern:RegExp):number{
 const idx=form.buttons.findIndex(b=>pattern.test(plain(b.text.split('\n')[0])));
 assert.ok(idx>=0,`Missing button matching ${pattern} in [${form.buttons.map(b=>plain(b.text.split('\n')[0])).join(', ')}]`);
 return idx;
}

test('team profile renders complete public data in section order with accurate milestone max, advancement sum, clamped bars and frozen wins only',()=>{
 const f=createFixture({withBases:true,teamBases:1});
 const alpha=f.createTeam('a','Alpha','ALP',T-14*86_400_000);
 f.joinTeam('a','b',alpha,T-14*86_400_000);
 f.teams.setRole('a','b','OFFICER',f.teams.team(alpha)!.revision,f.gateway.nextSequence('teams:a'),T-14*86_400_000);
 const beta=f.createTeam('c','Beta','BET',T-14*86_400_000);
 f.deposit('a',20); // 200 coins
 f.deposit('b',5);  // 50 coins -> Alpha = 250 coins (#1)
 f.deposit('c',20); // 200 coins -> Beta = 200 coins (#2)

 // Activate weekly competition, freeze week 2026-11-22 (Alpha wins Wealth), and hold week 2026-11-15 (must not appear as win)
 f.weekly.activate('a',T-21*86_400_000,()=>true);
 const priorWeek=competitionWeek(T-7*86_400_000);
 const earlierWeek=competitionWeek(T-14*86_400_000);
 const wealthSnapshot=['a','b','c','d'].map(id=>{
  const acc=f.engine.getAccount(id)!;
  return {accountId:id,displayName:acc.displayName,totalWealth:acc.coins,availableCoins:acc.coins,pendingCoins:acc.pendingCoins,holdCoins:0};
 });
 f.gateway.transact({issuer:'freeze_test',sequence:1,body:{},now:priorWeek.cutoffAt},draft=>{
  f.weekly.freezeCutoff(draft,priorWeek.weekKey,priorWeek.cutoffAt,wealthSnapshot);
  f.weekly.holdCutoff(draft,earlierWeek.weekKey,earlierWeek.cutoffAt,'Held for review');
  return {};
 });
 // Record one eligible wilderness kill for Alpha in current open week
 f.gateway.transact({issuer:'kill_test',sequence:1,body:{},now:T},draft=>{
  const credit=f.weekly.captureCredit(draft,{victim:'c',killer:'a',lifeSequence:1,now:T,serverVerified:true,wilderness:true});
  assert.equal(credit.eligible,true);
  assert.equal(credit.teamPoint,true);
  return {};
 });

 const progress=new Map([['a',{done:15,total:75}],['b',{done:45,total:75}]]);
 const genBefore=f.engine.getLedger().generation;
 const view=readProfile(f.state,'c',{kind:'team',id:alpha},T,progress);
 assert.equal(f.engine.getLedger().generation,genBefore);
 assert.equal(view.name,'Alpha');

 const cleanLines=view.lines.map(plain);
 const expectedOrder=[
  '[ALP] · Team (2 of 4)',
  'Roster & bases',
  'Leader: Alice',
  'Alice · owner · online',
  'Bob · officer · online',
  'Team bases: 1 of 2',
  'Wealth & kills',
  'Current team wealth: 250 coins',
  `Highest weekly closing wealth: 250 coins`,
  'Team wealth rank: #1',
  'Kills: 1 this week · 1 all time',
  'Team progress',
  `Combined server milestones: 16 of ${CURRENT_MILESTONE_IDS.length*2}`,
  '[█████░░░░░] 53%',
  'Combined Advancements: 60 of 150',
  '[████░░░░░░] 40%',
  'Trophies & championships',
  `${priorWeek.weekKey} · Wealth Champion`,
 ];
 assert.deepEqual(cleanLines,expectedOrder);
 assert.equal(cleanLines.some(l=>l.includes(earlierWeek.weekKey)),false);
 assert.equal(cleanLines.some(l=>l.includes('Wilderness Champion')),false);

 // Clamped progress bar bounds
 assert.equal(plain(formatProgressBar(0,16)),'[░░░░░░░░░░] 0%');
 assert.equal(plain(formatProgressBar(16,16)),'[██████████] 100%');
 assert.equal(plain(formatProgressBar(99,16)),'[██████████] 100%');
 assert.equal(plain(formatProgressBar(undefined,16)),'[░░░░░░░░░░] Unavailable');
 assert.equal(plain(formatProgressBar(-1,16)),'[░░░░░░░░░░] Unavailable');
 assert.equal(plain(formatProgressBar(3,0)),'[░░░░░░░░░░] Unavailable');
});

test('incomplete, offline, invalid, unhealthy and disbanded states report Unavailable without invented metrics or trophies',()=>{
 const f=createFixture({withBases:false});
 const alpha=f.createTeam('a','Alpha','ALP');
 f.joinTeam('a','b',alpha);
 // Take Bob offline -> milestones & advancements must both report Unavailable with no %
 f.online.delete(f.pB.id);
 const partialProgress=new Map([['a',{done:10,total:75}]]);
 const offlineView=readProfile(f.state,'a',{kind:'team',id:alpha},T,partialProgress).lines.map(plain);
 assert.ok(offlineView.includes('Bob · member · offline'));
 assert.ok(offlineView.includes('Team bases: Unavailable'));
 assert.ok(offlineView.includes('Combined server milestones: Unavailable'));
 assert.ok(offlineView.includes('Combined Advancements: Unavailable'));
 assert.ok(offlineView.includes('Highest weekly closing wealth: No completed week'));
 assert.ok(offlineView.includes('No championships won yet'));
 assert.equal(offlineView.some(l=>/%/.test(l)),false);

 // Invalid advancement counts (done > total or total === 0) cannot produce summed progress
 f.online.set(f.pB.id,{account:'b',player:f.pB});
 const badProgress=new Map([['a',{done:10,total:75}],['b',{done:80,total:75}]]);
 const badView=readProfile(f.state,'a',{kind:'team',id:alpha},T,badProgress).lines.map(plain);
 assert.ok(badView.includes('Combined Advancements: Unavailable'));
 assert.equal(badView.filter(l=>l==='[░░░░░░░░░░] Unavailable').length,1);

 // Unhealthy engine diagnostics -> Current team wealth and rank become Unavailable (never 0 coins / #1)
 const origDiag=f.engine.getDiagnostics.bind(f.engine);
 (f.engine as any).getDiagnostics=()=>({...origDiag(),healthy:false});
 const unhealthyView=readProfile(f.state,'a',{kind:'team',id:alpha},T,new Map()).lines.map(plain);
 assert.ok(unhealthyView.includes('Current team wealth: Unavailable'));
 assert.ok(unhealthyView.includes('Team wealth rank: Unavailable'));
 (f.engine as any).getDiagnostics=origDiag;

 // Disbanded team -> Disbanded status, No active members, Unavailable wealth/rank/progress, no fake wins
 f.teams.leave('b',f.teams.team(alpha)!.revision,true,f.gateway.nextSequence('teams:b'),T+1000);
 f.teams.leave('a',f.teams.team(alpha)!.revision,true,f.gateway.nextSequence('teams:a'),T+2000);
 const disbandedView=readProfile(f.state,'a',{kind:'team',id:alpha},T+3000,new Map()).lines.map(plain);
 assert.ok(disbandedView.includes('[ALP] · Disbanded'));
 assert.ok(disbandedView.includes('Leader: None'));
 assert.ok(disbandedView.includes('No active members'));
 assert.ok(disbandedView.includes('Current team wealth: Unavailable'));
 assert.ok(disbandedView.includes('Team wealth rank: Unavailable'));
 assert.ok(disbandedView.includes('Combined server milestones: Unavailable'));
 assert.ok(disbandedView.includes('Combined Advancements: Unavailable'));
 assert.ok(disbandedView.includes('No championships won yet'));
});

test('Teams -> My profile -> View team profile and Weekly standings -> team row preserve stock paging, Back/Close, session guards and live roster updates',async()=>{
 const f=createFixture({withBases:true,teamBases:2});
 const alpha=f.createTeam('a','Alpha','ALP');
 f.deposit('a',10);f.deposit('b',20);

 // Wire real account bindings & server reply for profileProgress
 const props=new Map<string,unknown>([
  ['bedrock_econ:account_binding:a','native_a'],
  ['bedrock_econ:account_binding:b','native_b'],
 ]);
 world.getDynamicProperty=(k:string)=>props.get(k);
 system.runTimeout=(_fn:Function,_ticks:number)=>0;
 const queries:string[][]=[];
 system.sendScriptEvent=(id:string,message:string)=>{
  if(id!=='economy:profile_progress_query')return;
  const req=JSON.parse(message);
  queries.push(req.players);
  const counts=req.players.map((p:string)=>p==='native_a'?15:p==='native_b'?45:null);
  const reply=JSON.stringify({request:req.request,players:req.players,total:75,counts});
  for(const fn of [...(system.afterEvents.scriptEventReceive as any).listeners]){
   fn({id:'economy:profile_progress_reply',sourceType:'Server',message:reply});
  }
 };

 // 1. Teams -> My profile -> View team profile -> Next page (while Bob joins!) -> Back -> Back -> Close
 const seen:Array<{title:string;body:string;buttons:string[]}>=[];
 let step=0;
 ActionFormData.prototype.show=async function(){
  step++;
  const buttons=this.buttons.map(b=>plain(b.text).split('\n')[0]);
  seen.push({title:this.titleText??'',body:plain(this.bodyText??''),buttons});
  if(step===1)return {canceled:false,selection:buttonIndex(this,/^My profile$/)} as any;
  if(step===2)return {canceled:false,selection:buttonIndex(this,/^View team profile$/)} as any;
  if(step===3){
   // Roster changes before turning to page 2: Bob joins Alpha!
   f.joinTeam('a','b',alpha);
   return {canceled:false,selection:buttonIndex(this,/^Next page$/)} as any;
  }
  if(step===4)return {canceled:false,selection:buttonIndex(this,/^Back$/)} as any;
  if(step===5)return {canceled:false,selection:buttonIndex(this,/^Back$/)} as any;
  return {canceled:false,selection:buttonIndex(this,/^Close$/)} as any;
 };
 await openTeamsMenu(f.pA as any,f.state,()=>true);
 assert.deepEqual(seen.map(s=>s.title),[
  'Teams · Alpha [ALP]',
  'Player profile · Alice',
  'Team profile · Alpha',
  'Team profile · Alpha',
  'Player profile · Alice',
  'Teams · Alpha [ALP]',
 ]);
 assert.equal(queries.length,3);
 assert.deepEqual(queries,[['native_a'],['native_a'],['native_a','native_b']]);
 assert.ok(seen[3].body.includes(`Combined server milestones: 16 of ${CURRENT_MILESTONE_IDS.length*2}`));
 assert.ok(seen[3].body.includes('Combined Advancements: 60 of 150'));
 assert.equal(SessionManager.isBusy(f.pA as any),false);

 // 2. Weekly standings -> team row -> Back returns to Team Standings, then UserClosed (X) exits
 seen.length=0;step=0;
 ActionFormData.prototype.show=async function(){
  step++;
  seen.push({title:this.titleText??'',body:plain(this.bodyText??''),buttons:this.buttons.map(b=>plain(b.text.split('\n')[0]))});
  if(step===1)return {canceled:false,selection:buttonIndex(this,/^Current team standings$/)} as any;
  if(step===2)return {canceled:false,selection:buttonIndex(this,/^Alpha/)} as any;
  if(step===3)return {canceled:false,selection:buttonIndex(this,/^Back$/)} as any;
  return {canceled:true,cancelationReason:FormCancelationReason.UserClosed} as any;
 };
 await openTeamsMenu(f.pA as any,f.state,()=>true,'STANDINGS');
 assert.deepEqual(seen.map(s=>s.title),[
  'Teams · Weekly Standings',
  'Teams · Team Standings',
  'Team profile · Alpha',
  'Teams · Team Standings',
 ]);
 assert.equal(SessionManager.isBusy(f.pA as any),false);

 // 2b. UserClosed (X) on nested View team profile exits without reopening Player profile
 seen.length=0;step=0;
 ActionFormData.prototype.show=async function(){
  step++;
  seen.push({title:this.titleText??'',body:plain(this.bodyText??''),buttons:this.buttons.map(b=>plain(b.text.split('\n')[0]))});
  if(step===1)return {canceled:false,selection:buttonIndex(this,/^View team profile$/)} as any;
  return {canceled:true,cancelationReason:FormCancelationReason.UserClosed} as any;
 };
 await showProfile(f.pA as any,f.state,{kind:'player',id:'a'},()=>true);
 assert.deepEqual(seen.map(s=>s.title),['Player profile · Alice','Team profile · Alpha']);

 // 3. Session/account invalidation stops showProfile immediately without showing another form
 let shown=0;
 ActionFormData.prototype.show=async()=>{shown++;return {canceled:false,selection:0} as any;};
 await showProfile(f.pA as any,f.state,{kind:'team',id:alpha},()=>false);
 assert.equal(shown,0);

 // Account identity flip before rendering stops before showing a form
 let flips=0;
 const origAccount=f.state.platform.account;
 f.state.platform.account=(p:any)=>(++flips<=1?origAccount(p):'hijacked');
 await showProfile(f.pA as any,f.state,{kind:'team',id:alpha},()=>true);
 assert.equal(shown,0);

 // Account identity flip while form is open stops immediately after await without showing a second form
 flips=0;
 let afterFlipShown=0;
 ActionFormData.prototype.show=async()=>{afterFlipShown++;return {canceled:false,selection:buttonIndex({buttons:[{text:'Next page'}]} as any,/Next/)} as any;};
 f.state.platform.account=(p:any)=>(++flips<=2?origAccount(p):'hijacked');
 await showProfile(f.pA as any,f.state,{kind:'team',id:alpha},()=>true);
 assert.equal(afterFlipShown,1);
 f.state.platform.account=origAccount;
});

test('player profile preserves existing fields and private hunt visibility boundary',()=>{
 const f=createFixture();
 const alpha=f.createTeam('a','Alpha','ALP');
 f.joinTeam('a','b',alpha);
 const privateRead=f.combat.acceptedHunts;
 f.combat.acceptedHunts=()=>{throw Error('Private hunts inspected for another viewer');};
 try{
  const other=readProfile(f.state,'b',{kind:'player',id:'a'},T,new Map([['a',{done:3,total:75}]]));
  assert.equal(other.teamId,alpha);
  assert.ok(other.lines.includes('[ALP] Alpha · owner'));
  assert.ok(other.lines.includes('Server milestones: 4 of 15'));
  assert.ok(other.lines.includes('Advancements: 3 of 75'));
  assert.equal(other.lines.some(l=>l.includes('accepted hunts')),false);
 }finally{
  f.combat.acceptedHunts=privateRead;
 }
 const self=readProfile(f.state,'a',{kind:'player',id:'a'},T,new Map());
 assert.ok(self.lines.includes('Your accepted hunts: None'));

 // Preserve exact line contract asserted by financial_gameplay_test.ts (1-member team -> 3 of 75)
 const soloTeam=f.createTeam('c','Gamma','GAM');
 const compatTeam=readProfile(f.state,'a',{kind:'team',id:soloTeam},T,new Map([['c',{done:3,total:75}]]));
 assert.ok(compatTeam.lines.includes('Combined Advancements: 3 of 75'));
 assert.ok(compatTeam.lines.some(line=>line.includes('owner')));
});
