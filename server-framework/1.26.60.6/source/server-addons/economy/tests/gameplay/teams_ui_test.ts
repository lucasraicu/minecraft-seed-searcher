import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {ActionFormData,ModalFormData,MessageFormData,MockPlayer,PlayerPermissionLevel,ScriptEventSource,system} from './mock_minecraft.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {TeamService} from '../../src/core/teams.js';
import {WeeklyCompetition,extractPairedCutoffEvidence,computeCutoffEvidenceDigest} from '../../src/core/weekly_competition.js';
import {EveningCoordinator} from '../../src/core/evening_coordinator.js';
import {competitionWeek} from '../../src/core/competitive_policy.js';
import {WeeklyHuntingCaches,queueHuntingCache} from '../../src/core/weekly_cache.js';
import {WEALTH_SHARE_PERCENT} from '../../src/core/weekly_fees.js';
import {openTeamsMenu,composeCompetitionIdentity} from '../../src/gameplay/teams_ui.js';
import {HostStandingsEvidence} from '../../src/gameplay/held_standings_evidence.js';
import {readProfile} from '../../src/gameplay/profiles_ui.js';
import {SessionManager} from '../../src/gameplay/validation.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from '../core/mock_ports.js';
import type {Installed} from '../../src/gameplay/financial_gameplay.js';

/** Wednesday 2 December 2026, 12:00 Chicago: outside Saturday 21:45–00:00 lock. */
const T0=Date.UTC(2026,11,2,18);
/** Saturday 5 December 2026, 21:45 Chicago: inside the Saturday roster lock. */
const SATURDAY_LOCK=Date.UTC(2026,11,6,3,45);
let testNow=T0;
const realDateNow=Date.now,realRunTimeout=system.runTimeout;
let waitTicks:number[]|undefined;
before(()=>{
 Date.now=()=>testNow;
 system.runTimeout=(fn:Function,ticks:number)=>{waitTicks?.push(ticks);queueMicrotask(()=>fn());return 0;};
});
after(()=>{Date.now=realDateNow;system.runTimeout=realRunTimeout;});
async function atTime<T>(epochMs:number,run:()=>Promise<T>):Promise<T>{
  const previous=testNow;testNow=epochMs;
  try{return await run();}
  finally{testNow=previous;}
}
function fixture(){
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort(),engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  for(const id of ['a','b','outsider'])engine.getOrCreateAccount(id,id.toUpperCase());
  const gateway=new FinancialGateway(engine),teams=new TeamService(gateway,()=>true),weekly=new WeeklyCompetition(gateway),player=new MockPlayer('native_a','A'),b=new MockPlayer('native_b','B'),outsider=new MockPlayer('native_other','Outsider');
  const state={platform:{engine,account:()=> 'a'},gateway,teams,weekly,online:new Map([[player.id,{account:'a',player}],[b.id,{account:'b',player:b}],[outsider.id,{account:'outsider',player:outsider}]])} as unknown as Installed;
  const create=()=>teams.create('a','Alpha','ALP',gateway.nextSequence('teams:a'),Date.now()).teamId;
  const join=(team:string)=>{teams.invite('a','b',gateway.nextSequence('teams:a'),Date.now());teams.join('b',team,gateway.nextSequence('teams:b'),Date.now());};
  return {player,b,outsider,state,teams,gateway,weekly,engine,inventory,create,join};
}
/** First visible line of a stock button (labels may carry a colour and a muted second line). */
const first=(b:{text:string})=>b.text.replace(/§./g,'').split('\n')[0];
async function scripted(run:()=>Promise<void>,action:(form:ActionFormData)=>Promise<any>,modal?:()=>Promise<any>,confirm?:()=>Promise<any>){
  const a=ActionFormData.prototype.show,m=ModalFormData.prototype.show,c=MessageFormData.prototype.show;
  ActionFormData.prototype.show=action;ModalFormData.prototype.show=modal??(async()=>({canceled:true}));MessageFormData.prototype.show=confirm??(async()=>({canceled:false,selection:0}));
  try{await run();}finally{ActionFormData.prototype.show=a;ModalFormData.prototype.show=m;MessageFormData.prototype.show=c;}
}
test('Teams form creates the real authoritative team once after explicit confirmation',async()=>{
  const f=fixture();let calls=0;
  await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){return ++calls===1?{canceled:false,selection:this.buttons.findIndex(b=>b.text==='Create a team')}:{canceled:true};},async()=>({canceled:false,formValues:['Alpha','ALP']}));
  const team=f.teams.team(f.teams.member('a').teamId!)!;assert.equal(team.name,'Alpha');assert.equal(team.tag,'ALP');assert.equal(f.teams.list().length,1);assert.equal(SessionManager.isBusy(f.player as any),false);
});
test('stale form responses cannot create a team or release a replacement session',async()=>{
  const f=fixture();
  await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){return {canceled:false,selection:this.buttons.findIndex(b=>b.text==='Create a team')};},async()=>{
    SessionManager.release(f.player as any);assert.equal(SessionManager.acquire(f.player as any,'other_menu'),true);return {canceled:false,formValues:['Stale','OLD']};
  });
  assert.equal(f.teams.list().length,0);assert.equal(SessionManager.isBusy(f.player as any),true);SessionManager.release(f.player as any);
});
test('departure warning is shown before confirmation and a changed roster refuses the old leave request',async()=>{
  const f=fixture(),team=f.create();let shown=0,warning='';
  const original=MessageFormData.prototype.show;
  await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){return ++shown===1?{canceled:false,selection:this.buttons.findIndex(b=>first(b)==='Disband team')}:{canceled:true};},undefined,async function(){
    warning=(this as any).bodyText;f.join(team);return {canceled:false,selection:0};
  });
  assert.match(warning,/24.hour/);assert.equal(f.teams.member('a').teamId,team);assert.equal(f.teams.team(team)!.members.length,2);
  assert.ok(f.player.messagesSent.some(m=>m.includes('roster changed')));assert.equal(MessageFormData.prototype.show,original);
});
test('team chat reaches only currently authenticated online members and does not become public chat',async()=>{
  const f=fixture(),team=f.create();f.join(team);let shown=0;
  await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){return ++shown===1?{canceled:false,selection:this.buttons.findIndex(b=>first(b)==='Team chat')}:{canceled:true};},async()=>({canceled:false,formValues:['Meet at the entrance']}));
  assert.ok(f.player.messagesSent.some(m=>m.includes('Meet at the entrance')));assert.ok(f.b.messagesSent.some(m=>m.includes('Meet at the entrance')));assert.equal(f.outsider.messagesSent.length,0);
});
test('cache UI preserves an unqualified prize without attempting unsupported native preparation or delivery',async()=>{
  const f=fixture(),now=Date.now(),id='competition:cache:2026-11-01:team_1';
  f.gateway.transact({issuer:'test_ui_award',sequence:1,body:{},now},draft=>{queueHuntingCache(draft,{weekKey:'2026-11-01',teamId:'team_1',teamName:'Alpha',leader:'a',members:['a'],createdAt:now});return {};});
  let calls=0;
  await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true,'CACHES'),async function(){calls++;if(calls===1||calls===2)return {canceled:false,selection:0};return {canceled:true};});
  assert.equal(new WeeklyHuntingCaches(f.gateway).record(id).status,'PENDING');assert.ok(f.player.messagesSent.some(m=>m.includes('awaiting native qualification')));
});
test('the single identity composition retains a bounded tag, one title and every supplied protected/combat status',()=>{
  const text=composeCompetitionIdentity('§kName\nBad','ALP','Top Hunter',['§cWANTED25c','§aSHIELD18s','§cIN COMBAT']);
  assert.match(text,/\[ALP\]/);assert.match(text,/Top Hunter/);assert.match(text,/WANTED25c/);assert.match(text,/SHIELD18s/);assert.match(text,/IN COMBAT/);
  assert.equal(text.split('\n').length,3);assert.equal(text.includes('§k'),false);
});
test('current team standings show verified combined wealth including offline members and eligible weekly kills',async()=>{
 const f=fixture(),team=f.create();f.join(team);for(const [id,diamonds] of [['a',5],['b',7]] as const){f.inventory.getOrCreateInventory(id).diamonds=diamonds;assert.equal(f.engine.deposit(id,diamonds).ok,true);}
 f.state.online.delete(f.b.id);let shown=0,labels:string[]=[];
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true,'STANDINGS'),async function(){
  shown++;if(shown===1)return {canceled:false,selection:0};if(shown===2){labels=this.buttons.map(b=>b.text);return {canceled:true};}return {canceled:true};
 });
 assert.ok(labels.some(label=>label.includes('120 coins')&&label.includes('0 this week')&&label.includes('0 all time')));
});
test('operator cache reassignment is discoverable, limited to winning snapshot members, confirmed and audited',async()=>{
 const f=fixture(),now=Date.now(),caches=new WeeklyHuntingCaches(f.gateway),id='competition:cache:2026-11-01:team_1';f.player.playerPermissionLevel=PlayerPermissionLevel.Operator;
 f.gateway.transact({issuer:'op_cache_fixture',sequence:1,body:{},now},draft=>{queueHuntingCache(draft,{weekKey:'2026-11-01',teamId:'team_1',teamName:'Alpha',leader:'b',members:['a','b'],createdAt:now});return {};});
 let shown=0,inputs=0,confirmation='';
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
  shown++;if(shown===1)return {canceled:false,selection:this.buttons.findIndex(b=>first(b)==='Reassign saved cache')};if(shown===2||shown===3)return {canceled:false,selection:0};return {canceled:true};
 },async()=>({canceled:false,formValues:[++inputs===1?'B':'Original snapshot leader unavailable']}),async function(){confirmation=(this as any).bodyText;return {canceled:false,selection:0};});
 const record=caches.record(id);assert.equal(record.recipient,'a');assert.equal(record.assignment!.operator,'a');assert.equal(record.assignment!.reason,'Original snapshot leader unavailable');assert.match(confirmation,/Current: B/);assert.match(confirmation,/New: A/);
});
test('operator permission lost during the confirmation cannot reassign a saved cache',async()=>{
 const f=fixture(),now=Date.now(),caches=new WeeklyHuntingCaches(f.gateway),id='competition:cache:2026-11-01:team_1';f.player.playerPermissionLevel=PlayerPermissionLevel.Operator;
 f.gateway.transact({issuer:'op_cache_fixture',sequence:1,body:{},now},draft=>{queueHuntingCache(draft,{weekKey:'2026-11-01',teamId:'team_1',teamName:'Alpha',leader:'b',members:['a','b'],createdAt:now});return {};});
 let shown=0,inputs=0;await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){shown++;return shown===1?{canceled:false,selection:this.buttons.findIndex(b=>first(b)==='Reassign saved cache')}:shown<=3?{canceled:false,selection:0}:{canceled:true};},
  async()=>({canceled:false,formValues:[++inputs===1?'B':'Unavailable leader']}),async()=>{f.player.playerPermissionLevel=PlayerPermissionLevel.Member;return {canceled:false,selection:0};});
 assert.equal(caches.record(id).recipient,'b');assert.equal(caches.record(id).assignment,undefined);
});

test('an officer invites an offline registered player from the picker by account, even after the player list changes',async()=>{
 const f=fixture(),team=f.create();f.state.online.delete(f.b.id);
 const select=(form:ActionFormData,label:string)=>({canceled:false,selection:form.buttons.findIndex(b=>b.text.split('\n')[0]===label)});
 let step=0,detail='';
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
   if(++step===1)return select(this,'Invite player');
   if(step===2){detail=this.buttons.find(b=>b.text.startsWith('B\n'))!.text;return select(this,'B');}
   return {canceled:true};
 },undefined,async()=>{f.state.online.clear();return {canceled:false,selection:0};});
 assert.match(detail,/Offline/);assert.deepEqual(f.teams.invitations('b',Date.now()),[team]);assert.deepEqual(f.teams.invitations('outsider',Date.now()),[]);
});
test('frozen weekly standings list every tied Top Merchant and Top Hunter after the team rows',async()=>{
 const f=fixture(),now=Date.now();
 const result={version:1,weekKey:'2026-11-22',cutoffAt:now,recordedAt:now,status:'FROZEN',teamIds:['team_1'],wealthWinners:['team_1'],wildernessWinners:[],
  topMerchants:['a','b'],topHunters:['outsider'],charterStatus:'NONE',charterExpiresAt:now} as const;
 (f.weekly as any).latestResult=()=>result;(f.weekly as any).launch=()=>({firstWeekStartAt:now});
 (f.weekly as any).teamSnapshot=(week:string,id:string)=>week===result.weekKey&&id==='team_1'?{name:'Alpha',wealth:120,kills:3}:undefined;
 let shown=0,labels:string[]=[];
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true,'STANDINGS'),async function(){
  shown++;if(shown===1)return {canceled:false,selection:this.buttons.findIndex(b=>first(b)==='Last frozen standings')};
  if(shown===2)labels=this.buttons.map(b=>b.text);return {canceled:true};
 });
 assert.deepEqual(labels.filter(label=>/^Top (Merchant|Hunter)/.test(label)),['Top Merchant · A\n§7Tied§r','Top Merchant · B\n§7Tied§r','Top Hunter · OUTSIDER']);
 assert.ok(labels[0].startsWith('Alpha · 120 coins'));
});

// ── Stage 8 screen structure: key facts first, Back to parent, Cancel to the same screen, close exits ──
const pressed=(form:ActionFormData,label:string)=>{const selection=form.buttons.findIndex(b=>first(b)===label);assert.ok(selection>=0,`missing button ${label}: ${form.buttons.map(first).join(', ')}`);return {canceled:false,selection};};
const back=(form:ActionFormData)=>pressed(form,'Back');
test('team home shows role, member count and actions with icons, destructive departure last before Close',async()=>{
 const f=fixture(),team=f.create();f.join(team);let home:ActionFormData|undefined;
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){home=this;return {canceled:true};});
 assert.equal(home!.titleText,'Teams · Alpha [ALP]');
 assert.match(home!.bodyText!.split('\n')[0],/^Owner · 2 of 4 members/);
 const labels=home!.buttons.map(first);
 assert.deepEqual(labels.slice(0,4),['Team members','Team chat','Invite player','Applications · 0']);
 assert.deepEqual(labels.slice(-2),['Transfer leadership','Close']);
 assert.equal(home!.buttons.find(b=>first(b)==='Saved hunting caches')!.icon,'textures/items/hunting_cache');
 assert.ok(home!.buttons.every(b=>b.icon?.startsWith('textures/')));
});
test('solo home leads with the member limit and the leave button is absent',async()=>{
 const f=fixture();let home:ActionFormData|undefined;
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){home=this;return {canceled:true};});
 assert.equal(home!.bodyText!.split('\n')[0],'No team yet · up to 4 members');
 assert.deepEqual(home!.buttons.map(first).slice(0,4),['Create a team','Invitations · 0','Browse teams','My applications']);
 assert.equal(home!.buttons.some(b=>/Leave team|Disband team/.test(first(b))),false);
});
test('Cancel on the invitation confirmation returns to the player list without inviting; Back walks to home',async()=>{
 const f=fixture(),team=f.create();const titles:string[]=[];let step=0;
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
  titles.push(this.titleText!);step++;
  if(step===1)return pressed(this,'Invite player');
  if(step===2)return pressed(this,'B');
  if(step===3)return back(this);
  return {canceled:true};
 },undefined,async()=>({canceled:false,selection:1}));
 assert.deepEqual(titles,['Teams · Alpha [ALP]','Teams · Invite Player','Teams · Invite Player','Teams · Alpha [ALP]']);
 assert.deepEqual(f.teams.invitations('b',Date.now()),[]);assert.equal(f.teams.team(team)!.members.length,1);
 assert.equal(SessionManager.isBusy(f.player as any),false);
});
test('a busy or closed confirmation never sends the invitation',async()=>{
 for(const reply of [{canceled:true,cancelationReason:'UserBusy'},{canceled:true,cancelationReason:'UserClosed'}]){
  const f=fixture();f.create();let step=0;
  await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){step++;return step===1?pressed(this,'Invite player'):step===2?pressed(this,'B'):{canceled:true};},undefined,async()=>reply);
  assert.deepEqual(f.teams.invitations('b',Date.now()),[]);
 }
});
test('closing a sub-screen leaves Teams instead of reopening home, and releases the session',async()=>{
 const f=fixture();f.create();let shown=0;
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){return ++shown===1?pressed(this,'Team members'):{canceled:true};});
 assert.equal(shown,2);assert.equal(SessionManager.isBusy(f.player as any),false);assert.equal(f.player.messagesSent.length,0);
});
test('member screen offers only the owner actions core allows, and Back returns to Team Members',async()=>{
 const f=fixture(),team=f.create();f.join(team);const titles:string[]=[];let actions:string[]=[],step=0;
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
  titles.push(this.titleText!);step++;
  if(step===1)return pressed(this,'Team members');
  if(step===2)return pressed(this,'B');
  if(step===3){actions=this.buttons.map(first);return back(this);}
  if(step===4)return back(this);
  return {canceled:true};
 });
 assert.deepEqual(actions,['Make officer','Transfer leadership','Remove from team','Back']);
 assert.deepEqual(titles,['Teams · Alpha [ALP]','Teams · Team Members','Teams · B','Teams · Team Members','Teams · Alpha [ALP]']);
});
test('removing a member names who and what, and a role lost during the confirmation cancels the removal',async()=>{
 const f=fixture(),now=Date.now(),seq=(a:string)=>f.gateway.nextSequence('teams:'+a);
 const team=f.teams.create('b','Beta','BET',seq('b'),now).teamId;
 for(const id of ['a','outsider']){f.teams.invite('b',id,seq('b'),now);f.teams.join(id,team,seq(id),now);}
 f.teams.setRole('b','a','OFFICER',f.teams.team(team)!.revision,seq('b'),now);
 let step=0,warning='',destructive='';
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
  step++;if(step===1)return pressed(this,'Team members');if(step===2)return pressed(this,'OUTSIDER');if(step===3)return pressed(this,'Remove from team');return {canceled:true};
 },undefined,async function(){
  warning=(this as any).bodyText;destructive=(this as any).btn1;
  f.teams.setRole('b','a','MEMBER',f.teams.team(team)!.revision,seq('b'),Date.now());return {canceled:false,selection:0};
 });
 assert.match(warning,/Remove OUTSIDER from Beta/);assert.match(warning,/ends immediately/);assert.match(warning,/24 hours/);
 assert.match(destructive,/^§cRemove from team/);
 assert.equal(f.teams.team(team)!.members.some(m=>m.accountId==='outsider'),true);
 assert.ok(f.player.messagesSent.some(m=>m.includes('role changed')));
});
test('an officer removes a member with the revision the list showed',async()=>{
 const f=fixture(),now=Date.now(),seq=(a:string)=>f.gateway.nextSequence('teams:'+a);
 const team=f.teams.create('b','Beta','BET',seq('b'),now).teamId;
 for(const id of ['a','outsider']){f.teams.invite('b',id,seq('b'),now);f.teams.join(id,team,seq(id),now);}
 f.teams.setRole('b','a','OFFICER',f.teams.team(team)!.revision,seq('b'),now);let step=0,officerView:string[]=[];
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
  step++;if(step===1)return pressed(this,'Team members');
  if(step===2)return pressed(this,'B');
  if(step===3){officerView=this.buttons.map(first);return back(this);}
  if(step===4)return pressed(this,'OUTSIDER');if(step===5)return pressed(this,'Remove from team');return {canceled:true};
 });
 assert.deepEqual(officerView,['Back']);
 assert.equal(f.teams.team(team)!.members.some(m=>m.accountId==='outsider'),false);
 assert.ok(f.player.messagesSent.some(m=>m.includes('OUTSIDER was removed from Beta')));
});
test('owner handover: Cancel returns to the member choice and no role changes; confirming transfers',async()=>{
 const f=fixture(),team=f.create();f.join(team);const titles:string[]=[];let step=0,confirms=0;
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
  titles.push(this.titleText!);step++;
  if(step===1)return pressed(this,'Transfer leadership');if(step===2||step===3)return pressed(this,'B');return {canceled:true};
 },undefined,async()=>(++confirms===1?{canceled:false,selection:1}:{canceled:false,selection:0}));
 assert.deepEqual(titles.slice(0,3),['Teams · Alpha [ALP]','Teams · Transfer leadership','Teams · Transfer leadership']);
 assert.equal(f.teams.team(team)!.members.find(m=>m.accountId==='b')!.role,'OWNER');
 assert.equal(f.teams.team(team)!.members.find(m=>m.accountId==='a')!.role,'OFFICER');
});
test('frozen standings explain why when no verified result exists and stay on Weekly Standings',async()=>{
 const f=fixture();(f.weekly as any).latestResult=()=>undefined;(f.weekly as any).launch=()=>({firstWeekStartAt:Date.now()});const titles:string[]=[];let step=0;
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true,'STANDINGS'),async function(){
  titles.push(this.titleText!);step++;return step===1?pressed(this,'Last frozen standings'):{canceled:true};
 });
 assert.deepEqual(titles,['Teams · Weekly Standings','Teams · Weekly Standings']);
 assert.ok(f.player.messagesSent.some(m=>m.includes('frozen result is not available')));
});
test('team chat names how many teammates are online before sending',async()=>{
 const f=fixture(),team=f.create();f.join(team);let label='';
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){return label?{canceled:true}:pressed(this,'Team chat');},async function(this:ModalFormData){label=this.controls[0].label;return {canceled:true};});
 assert.match(label,/^1 teammate online/);assert.match(label,/up to 160 characters/);
});

test('Team rules displays Roster, Leadership, Bases and Weekly Crowns, supports Back and X/close',async()=>{
 const f=fixture();let step=0,rulesBody='',rulesButtons:string[]=[];const titles:string[]=[];
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
  titles.push(this.titleText!);step++;
  if(step===1)return pressed(this,'Team rules');
  if(step===2){rulesBody=this.bodyText??'';rulesButtons=this.buttons.map(first);return back(this);}
  if(step===3)return pressed(this,'Team rules');
  return {canceled:true,cancelationReason:'UserClosed'};
 });
 assert.deepEqual(titles,['Teams','Teams · Team rules','Teams','Teams · Team rules']);
 assert.deepEqual(rulesButtons,['Back']);
 for(const section of ['Roster','Leadership','Bases','Weekly Crowns'])assert.ok(rulesBody.includes(section),`missing section ${section}`);
 assert.match(rulesBody,new RegExp(`${WEALTH_SHARE_PERCENT}% of eligible weekly fees`));
 assert.match(rulesBody,/0% market tax until the next cutoff/);
 assert.match(rulesBody,/Wilderness Crown \(Wilderness Champion\): awards one Team Hunting Cache/);
 assert.equal(SessionManager.isBusy(f.player as any),false);
 assert.equal(f.teams.list().length,0);
});

test('frozen standings flag ties in every category, preserve frozen details and mark live profiles as current',async()=>{
 const f=fixture(),now=Date.now();
 const t1=f.create();f.join(t1);
 const t2=f.teams.create('outsider','Bravo','BRV',f.gateway.nextSequence('teams:outsider'),now).teamId;
 const result={version:1,weekKey:'2026-11-22',cutoffAt:now,recordedAt:now,status:'FROZEN',teamIds:[t1,t2],
  wealthWinners:[t1,t2],wildernessWinners:[t1,t2],topMerchants:['a','b'],topHunters:['a','outsider'],charterStatus:'FUNDED',charterExpiresAt:now+86_400_000} as const;
 (f.weekly as any).latestResult=()=>result;(f.weekly as any).launch=()=>({firstWeekStartAt:now});
 (f.weekly as any).teamSnapshot=(_week:string,id:string)=>id===t1
  ?{version:1,weekKey:result.weekKey,teamId:t1,name:'Alpha',tag:'ALP',leader:'a',members:[{accountId:'a',displayName:'A'},{accountId:'b',displayName:'B'}],wealth:120,kills:4,scorers:['a']}
  :{version:1,weekKey:result.weekKey,teamId:t2,name:'Bravo',tag:'BRV',leader:'outsider',members:[{accountId:'outsider',displayName:'OUTSIDER'}],wealth:120,kills:4,scorers:['outsider']};
 // Mutate current state after cutoff: frozen view must still show 120 coins and frozen roster.
 f.inventory.getOrCreateInventory('a').diamonds=5;assert.equal(f.engine.deposit('a',5).ok,true);
 (f.state as any).combat={profile:()=>({elo:1000,arenaWins:0,arenaLosses:0,arenaDraws:0,streak:{slayerKillsTotal:0,killStreakBest:0,currentStreak:0,totalAscensions:0}}),isWanted:()=>false,bounties:()=>[],acceptedHunts:()=>[]};
 let step=0,frozenBody='',frozenButtons:string[]=[],teamDetail='',teamDetailButtons:string[]=[],liveProfileTitle='',liveProfileBody='',playerDetail='',playerDetailButtons:string[]=[];
 const titles:string[]=[];
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true,'STANDINGS'),async function(){
  titles.push(this.titleText!);step++;
  if(step===1)return pressed(this,'Last frozen standings');
  if(step===2){frozenBody=this.bodyText??'';frozenButtons=this.buttons.map(b=>b.text);return pressed(this,'Alpha · 120 coins');}
  if(step===3){teamDetail=this.bodyText??'';teamDetailButtons=this.buttons.map(first);return pressed(this,'Current team profile');}
  if(step===4){liveProfileTitle=this.titleText??'';liveProfileBody=this.bodyText??'';return back(this);}
  if(step===5)return back(this);
  if(step===6)return pressed(this,'Top Hunter · A');
  if(step===7){playerDetail=this.bodyText??'';playerDetailButtons=this.buttons.map(first);return back(this);}
  return {canceled:true,cancelationReason:'UserClosed'};
 });
 assert.match(frozenButtons[0],/^Alpha · 120 coins\n§74 kills · Tied Wealth Champion/);
 assert.match(frozenButtons[1],/^Bravo · 120 coins\n§74 kills · Tied Wealth Champion/);
 assert.ok(frozenBody.includes('Alpha · 120 coins · 4 kills · Tied Wealth Champion · Tied Wilderness Champion'));
 assert.ok(frozenBody.includes('Bravo · 120 coins · 4 kills · Tied Wealth Champion · Tied Wilderness Champion'));
 assert.ok(frozenButtons.includes('Top Merchant · A\n§7Tied§r'));
 assert.ok(frozenButtons.includes('Top Hunter · A\n§7Tied§r'));
 assert.ok(frozenButtons.includes('Top Hunter · OUTSIDER\n§7Tied§r'));
 assert.match(teamDetail,/Frozen wealth: 120 coins · Frozen kills: 4/);
 assert.match(teamDetail,/Tied/);
 assert.match(teamDetail,/Frozen roster \(2\): A \(Owner\), B/);
 assert.deepEqual(teamDetailButtons,['Current team profile','Back']);
 assert.equal(liveProfileTitle,'Team profile · Alpha');
 assert.match(liveProfileBody,/Current team wealth: 50 coins/);
 assert.match(playerDetail,/Frozen award: Top Hunter \(Tied\)/);
 assert.deepEqual(playerDetailButtons,['Current player profile','Back']);
 assert.deepEqual(titles,['Teams · Weekly Standings','Teams · Frozen Standings','Teams · Alpha','Team profile · Alpha','Teams · Alpha','Teams · Frozen Standings','Teams · A','Teams · Frozen Standings']);
});

test('missing frozen snapshots and player records are reported without fabricating data',async()=>{
 const f=fixture(),now=Date.now();
 const result={version:1,weekKey:'2026-11-22',cutoffAt:now,recordedAt:now,status:'FROZEN',teamIds:['team_missing'],
  wealthWinners:['team_missing'],wildernessWinners:[],topMerchants:['ghost_account'],topHunters:[],charterStatus:'NONE',charterExpiresAt:now} as const;
 (f.weekly as any).latestResult=()=>result;(f.weekly as any).launch=()=>({firstWeekStartAt:now});
 (f.weekly as any).teamSnapshot=()=>undefined;
 let step=0,listButtons:string[]=[],teamDetail='',teamButtons:string[]=[],playerDetail='',playerButtons:string[]=[];
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true,'STANDINGS'),async function(){
  step++;
  if(step===1)return pressed(this,'Last frozen standings');
  if(step===2){listButtons=this.buttons.map(b=>b.text);return pressed(this,'Frozen snapshot missing');}
  if(step===3){teamDetail=this.bodyText??'';teamButtons=this.buttons.map(first);return back(this);}
  if(step===4)return pressed(this,'Top Merchant · Unavailable');
  if(step===5){playerDetail=this.bodyText??'';playerButtons=this.buttons.map(first);return back(this);}
  return {canceled:true,cancelationReason:'UserClosed'};
 });
 assert.equal(listButtons[0],'Frozen snapshot missing\n§7Wealth Champion · Record unavailable§r');
 assert.equal(listButtons[1],'Top Merchant · Unavailable');
 assert.match(teamDetail,/Frozen snapshot record is missing/);
 assert.match(teamDetail,/not recorded/);
 assert.doesNotMatch(teamDetail,/0 coins/);
 assert.deepEqual(teamButtons,['Back']);
 assert.match(playerDetail,/Current live player profile is unavailable/);
 assert.deepEqual(playerButtons,['Back']);
});

test('native X/close on confirm or modal leaves Teams immediately without running transactions',async()=>{
 const f=fixture();f.create();let actionSteps=0;
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
  actionSteps++;return actionSteps===1?pressed(this,'Invite player'):pressed(this,'B');
 },undefined,async()=>({canceled:true,cancelationReason:'UserClosed'}));
 assert.equal(actionSteps,2);
 assert.deepEqual(f.teams.invitations('b',Date.now()),[]);
 assert.equal(SessionManager.isBusy(f.player as any),false);

 const f2=fixture();let modalSteps=0;
 await scripted(()=>openTeamsMenu(f2.player as any,f2.state,()=>true),async function(){
  modalSteps++;return pressed(this,'Create a team');
 },async()=>({canceled:true,cancelationReason:'UserClosed'}));
 assert.equal(modalSteps,1);
 assert.equal(f2.teams.list().length,0);
 assert.equal(SessionManager.isBusy(f2.player as any),false);
});

test('transient UserBusy retries within bounds across menus, modals and confirms, and persistent UserBusy stops cleanly',async()=>{
 waitTicks=[];
 try{
  const f=fixture();let menuCalls=0,modalCalls=0,confirmCalls=0;
  await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
   menuCalls++;
   if(menuCalls<=2)return {canceled:true,cancelationReason:'UserBusy'};
   if(menuCalls===3)return pressed(this,'Create a team');
   return {canceled:true,cancelationReason:'UserClosed'};
  },async()=>{
   modalCalls++;
   if(modalCalls<=2)return {canceled:true,cancelationReason:'UserBusy'};
   return {canceled:false,formValues:['Alpha','ALP']};
  },async()=>{
   confirmCalls++;
   if(confirmCalls<=2)return {canceled:true,cancelationReason:'UserBusy'};
   return {canceled:false,selection:0};
  });
  assert.equal(menuCalls,4);assert.equal(modalCalls,3);assert.equal(confirmCalls,3);
  assert.deepEqual(waitTicks,[10,10,10,10,10,10]);
  assert.equal(f.teams.list().length,1);
  assert.equal(SessionManager.isBusy(f.player as any),false);

  waitTicks.length=0;
  const fBusy=fixture();let busyAttempts=0;
  await scripted(()=>openTeamsMenu(fBusy.player as any,fBusy.state,()=>true),async()=>{
   busyAttempts++;return {canceled:true,cancelationReason:'UserBusy'};
  });
  assert.equal(busyAttempts,10);
  assert.deepEqual(waitTicks,Array(9).fill(10));
  assert.ok(fBusy.player.messagesSent.some(m=>m.includes('Close chat or your other menu')));
  assert.equal(SessionManager.isBusy(fBusy.player as any),false);
 }finally{waitTicks=undefined;}
});

test('Saturday lock window displays lock status and blocks roster mutations while regular tests stay pinned',async()=>{
 await atTime(SATURDAY_LOCK,async()=>{
  const f=fixture();let homeBody='',step=0;
  await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
   step++;if(step===1){homeBody=this.bodyText??'';return pressed(this,'Create a team');}
   return {canceled:true,cancelationReason:'UserClosed'};
  },async()=>({canceled:false,formValues:['Locked','LCK']}),async()=>({canceled:false,selection:0}));
  assert.match(homeBody,/Team roster is locked Saturday 21:45–midnight Chicago/);
  assert.equal(f.teams.list().length,0);
  assert.ok(f.player.messagesSent.some(m=>/locked/i.test(m)));
 });
 // Outside Saturday lock, testNow is restored to T0 and normal creation succeeds.
 const fAfter=fixture();
 assert.doesNotThrow(()=>fAfter.create());
});

test('operator permission lost across await blocks operator ownership transfer',async()=>{
 const f=fixture(),team=f.create();f.join(team);
 f.player.playerPermissionLevel=PlayerPermissionLevel.Operator;
 let step=0;
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
  step++;
  if(step===1)return pressed(this,'Transfer team ownership');
  if(step===2){f.player.playerPermissionLevel=PlayerPermissionLevel.Member;return pressed(this,'Alpha [ALP]');}
  return {canceled:true,cancelationReason:'UserClosed'};
 });
 assert.equal(f.teams.team(team)!.members.find(m=>m.accountId==='a')!.role,'OWNER');
 assert.ok(f.player.messagesSent.some(m=>m.includes('Operator permission required')));
});

test('regular create path advertises optional team tag, accepts blank/whitespace-only tag, and validates supplied tags',async()=>{
 const f=fixture();let step=0,tagFieldLabel='',confirmBody='';
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
  step++;
  if(step===1)return pressed(this,'Create a team');
  return {canceled:true,cancelationReason:'UserClosed'};
 },async function(this:ModalFormData){
  tagFieldLabel=this.controls[1].label;
  return {canceled:false,formValues:['Alpha','   ']};
 },async function(){
  confirmBody=(this as any).bodyText??'';
  return {canceled:false,selection:0};
 });
 assert.match(tagFieldLabel,/Team tag \(optional\)/);
 assert.doesNotMatch(confirmBody,/\[|\]|Player/);
 assert.match(confirmBody,/Alpha · up to 4 members/);
 const team=f.teams.team(f.teams.member('a').teamId!)!;
 assert.equal(team.name,'Alpha');
 assert.equal(team.tag,'');

 // Invalid supplied tag is rejected before confirmation.
 const fInvalid=fixture();let invalidConfirmCalled=false,invalidStep=0;
 await scripted(()=>openTeamsMenu(fInvalid.player as any,fInvalid.state,()=>true),async function(){
  invalidStep++;
  return invalidStep===1?pressed(this,'Create a team'):{canceled:true,cancelationReason:'UserClosed'};
 },async()=>({canceled:false,formValues:['Beta','TOOLONG']}),async()=>{
  invalidConfirmCalled=true;return {canceled:false,selection:0};
 });
 assert.equal(invalidConfirmCalled,false);
 assert.equal(fInvalid.teams.list().length,0);
 assert.ok(fInvalid.player.messagesSent.some(m=>/Invalid/i.test(m)));
});

test('untagged teams omit stray brackets and [Player] across forms, identity, chat, profiles and frozen standings',async()=>{
 const f=fixture(),now=Date.now();
 const untagged=f.teams.create('a','Alpha','',f.gateway.nextSequence('teams:a'),now).teamId;
 f.join(untagged);
 const tagged=f.teams.create('outsider','Bravo','BRV',f.gateway.nextSequence('teams:outsider'),now).teamId;
 (f.state as any).combat={profile:()=>({elo:1000,arenaWins:0,arenaLosses:0,arenaDraws:0,streak:{slayerKillsTotal:0,killStreakBest:0,currentStreak:0,totalAscensions:0}}),isWanted:()=>false,bounties:()=>[],acceptedHunts:()=>[]};

 // Identity composition for absent, whitespace, and supplied tags.
 assert.equal(composeCompetitionIdentity('Alex','','Top Hunter',[]),'§fAlex\n§6Top Hunter');
 assert.equal(composeCompetitionIdentity('Alex','   ','   ',['§cWANTED 50c']),'§fAlex\n§cWANTED 50c');
 assert.match(composeCompetitionIdentity('Alex','ALP',undefined,[]),/§7\[ALP\] §r§fAlex/);

 // Home title, team chat.
 let homeTitle='',step=0;
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
  step++;
  if(step===1){homeTitle=this.titleText??'';return pressed(this,'Team chat');}
  if(step===2)return {canceled:true,cancelationReason:'UserClosed'};
  return {canceled:true,cancelationReason:'UserClosed'};
 },async()=>({canceled:false,formValues:['Meet at spawn']}));
 assert.equal(homeTitle,'Teams · Alpha');
 assert.equal(f.player.messagesSent.some(m=>m.includes('[Player]')||m.includes('[]')),false);
 assert.ok(f.b.messagesSent.some(m=>m.includes('[Team]')&&m.includes('A: §fMeet at spawn')));
 assert.equal(f.outsider.messagesSent.length,0);

 // Browse teams and invitations from a solo player's view.
 f.engine.getOrCreateAccount('c','C');
 const soloPlayer=new MockPlayer('native_c','C');
 let browseLabels:string[]=[],inviteLabels:string[]=[];
 f.teams.invite('a','c',f.gateway.nextSequence('teams:a'),now);
 const soloState={...f.state,platform:{engine:f.engine,account:()=>'c'}} as unknown as Installed;
 await scripted(()=>openTeamsMenu(soloPlayer as any,soloState,()=>true),async function(){
  if(this.titleText==='Teams'&&browseLabels.length===0)return pressed(this,'Browse teams');
  if(this.titleText==='Teams · Browse Teams'){browseLabels=this.buttons.map(first);return back(this);}
  if(this.titleText==='Teams'&&inviteLabels.length===0)return pressed(this,'Invitations · 1');
  if(this.titleText==='Teams · Team Invitations'){inviteLabels=this.buttons.map(first);return {canceled:true,cancelationReason:'UserClosed'};}
  return {canceled:true,cancelationReason:'UserClosed'};
 });
 assert.ok(browseLabels.includes('Alpha'));
 assert.ok(browseLabels.includes('Bravo [BRV]'));
 assert.ok(inviteLabels.includes('Alpha'));
 assert.equal([...browseLabels,...inviteLabels].some(l=>l.includes('[Player]')||l.includes('[]')),false);

 // Join c to Bravo so both Alpha and Bravo have >1 member for operator transfer list.
 f.teams.invite('outsider','c',f.gateway.nextSequence('teams:outsider'),now);
 f.teams.join('c',tagged,f.gateway.nextSequence('teams:c'),now);
 f.player.playerPermissionLevel=PlayerPermissionLevel.Operator;
 let opLabels:string[]=[];
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
  if(this.titleText==='Teams · Alpha')return pressed(this,'Transfer team ownership');
  if(this.titleText==='Teams · Transfer team ownership'){opLabels=this.buttons.map(first);return {canceled:true,cancelationReason:'UserClosed'};}
  return {canceled:true,cancelationReason:'UserClosed'};
 });
 assert.ok(opLabels.includes('Alpha'));
 assert.ok(opLabels.includes('Bravo [BRV]'));
 assert.equal(opLabels.some(l=>l.includes('[Player]')||l.includes('[]')),false);

 // Profiles (team and player) for untagged and tagged teams.
 const untaggedTeamProfile=readProfile(f.state,'a',{kind:'team',id:untagged},now);
 assert.equal(untaggedTeamProfile.lines[0],'Team (2 of 4)');
 const untaggedPlayerProfile=readProfile(f.state,'a',{kind:'player',id:'a'},now);
 assert.equal(untaggedPlayerProfile.lines[1],'Alpha · owner');
 const taggedTeamProfile=readProfile(f.state,'a',{kind:'team',id:tagged},now);
 assert.equal(taggedTeamProfile.lines[0],'[BRV] · Team (2 of 4)');
 const taggedPlayerProfile=readProfile(f.state,'a',{kind:'player',id:'outsider'},now);
 assert.equal(taggedPlayerProfile.lines[1],'[BRV] Bravo · owner');

 // Frozen standings detail for untagged (empty and whitespace) vs tagged FrozenTeam.
 const result={version:1,weekKey:'2026-11-22',cutoffAt:now,recordedAt:now,status:'FROZEN',teamIds:[untagged,tagged],
  wealthWinners:[untagged],wildernessWinners:[],topMerchants:[],topHunters:[],charterStatus:'NONE',charterExpiresAt:now} as const;
 (f.weekly as any).latestResult=()=>result;(f.weekly as any).launch=()=>({firstWeekStartAt:now});
 (f.weekly as any).teamSnapshot=(_w:string,id:string)=>id===untagged
  ?{version:1,weekKey:result.weekKey,teamId:untagged,name:'Alpha',tag:'',leader:'a',members:[{accountId:'a',displayName:'A'}],wealth:100,kills:0,scorers:[]}
  :{version:1,weekKey:result.weekKey,teamId:tagged,name:'Bravo',tag:'BRV',leader:'outsider',members:[{accountId:'outsider',displayName:'OUTSIDER'}],wealth:50,kills:0,scorers:[]};
 let frozenStep=0,untaggedFrozenBody='';
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true,'STANDINGS'),async function(){
  frozenStep++;
  if(frozenStep===1)return pressed(this,'Last frozen standings');
  if(frozenStep===2)return pressed(this,'Alpha · 100 coins');
  if(frozenStep===3){untaggedFrozenBody=this.bodyText??'';return {canceled:true,cancelationReason:'UserClosed'};}
  return {canceled:true,cancelationReason:'UserClosed'};
 });
 assert.equal(untaggedFrozenBody.split('\n')[0],'Frozen week 2026-11-22');
 assert.equal(untaggedFrozenBody.includes('[Player]')||untaggedFrozenBody.includes('[]'),false);
});

function heldUiFixture(){
 const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
 const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
 for(const [id,diamonds] of [['a',10],['b',5],['outsider',1]] as const){
  inventory.getOrCreateInventory(id).diamonds=diamonds;assert.equal(engine.deposit(id,diamonds).ok,true);
 }
 const gateway=new FinancialGateway(engine),teams=new TeamService(gateway,()=>true),weekly=new WeeklyCompetition(gateway);
 const launchAt=Date.UTC(2026,10,15,18);
 const launch=weekly.activate('a',launchAt,()=>{});
 const weekA=competitionWeek(launch.firstWeekStartAt); // 2026-11-22
 const teamA=teams.create('a','Alpha','ALP',gateway.nextSequence('teams:a'),weekA.startAt+3600000).teamId;
 const teamB=teams.create('b','Bravo','BRV',gateway.nextSequence('teams:b'),weekA.startAt+3600000).teamId;
 let simNow=weekA.startAt+12*3600000;
 const coord=new EveningCoordinator(gateway,{now:()=>simNow,verifiedWealth:()=>{throw Error('Internal witness generation 99 mismatch; keep private');}});
 coord.tick();
 const backup=new MockStoragePort();for(const [k,v] of storage.shards)backup.shards.set(k,v);
 // Post-backup balance shift so today teamB is richer (130) than teamA (20)!
 assert.equal(engine.transferCoins('a','b',80,'1').ok,true);
 simNow=weekA.cutoffAt;
 coord.tick();
 coord.dispose();
 const pairedEngine=new EconomyEngine(backup,new MockEscrowPort(),new MockInventoryPort(),{storageBackend:'cow'});
 assert.equal(pairedEngine.initialize().ok,true);
 const evidenceA=extractPairedCutoffEvidence(pairedEngine.getLedger(),weekA.weekKey,'stopped_backup_ui');
 const player=new MockPlayer('native_a','A'),b=new MockPlayer('native_b','B');
 const state={platform:{engine,account:()=> 'a'},gateway,teams,weekly,online:new Map([[player.id,{account:'a',player}],[b.id,{account:'b',player:b}]])} as unknown as Installed;
 return {storage,engine,gateway,teams,weekly,weekA,teamA,teamB,evidenceA,player,state};
}

test('held standings keep staff private details hidden from players and report concrete gap without paired evidence provider',async()=>{
 const f=heldUiFixture();
 // Non-operator never sees private held reason or Recover held standings button.
 let homeButtons:string[]=[],standingsBody='',standingsButtons:string[]=[];
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
  if(this.titleText?.startsWith('Teams · Alpha')){homeButtons=this.buttons.map(first);return pressed(this,'Weekly standings');}
  if(this.titleText==='Teams · Weekly Standings'){standingsBody=this.bodyText??'';standingsButtons=this.buttons.map(first);return {canceled:true,cancelationReason:'UserClosed'};}
  return {canceled:true,cancelationReason:'UserClosed'};
 });
 assert.equal(homeButtons.includes('Recover held standings'),false);
 assert.equal(standingsButtons.includes('Recover held standings'),false);
 assert.match(standingsBody,/Week 2026-11-22 · held for operator review/);
 assert.equal(standingsBody.includes('witness generation 99'),false);

 // Operator without paired evidence provider sees concrete gap and no recovery action; result stays HELD.
 f.player.playerPermissionLevel=PlayerPermissionLevel.Operator;
 let gapBody='',gapButtons:string[]=[];
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
  if(this.titleText?.startsWith('Teams · Alpha'))return pressed(this,'Recover held standings');
  if(this.titleText==='Teams · Held Weekly Standings')return pressed(this,'Week 2026-11-22');
  if(this.titleText==='Teams · Held Week 2026-11-22'){gapBody=this.bodyText??'';gapButtons=this.buttons.map(first);return {canceled:true,cancelationReason:'UserClosed'};}
  return {canceled:true,cancelationReason:'UserClosed'};
 });
 assert.match(gapBody,/Internal witness generation 99 mismatch/);
 assert.match(gapBody,/Gap: Paired pre-cutoff snapshot provider is not connected/);
 assert.deepEqual(gapButtons,['Back']);
 assert.equal(f.weekly.result(f.weekA.weekKey)!.status,'HELD');
 assert.equal(f.teams.isRosterLocked(T0),true);
});

test('operator held standings recovery uses paired pre-cutoff evidence, enforces permission across confirm, and unlocks rosters',async()=>{
 const f=heldUiFixture();
 f.player.playerPermissionLevel=PlayerPermissionLevel.Operator;
 const provider=new HostStandingsEvidence();
 const manifest='a'.repeat(64),witness={version:1 as const,generation:f.evidenceA.witness.generation,
  observedAt:f.evidenceA.witness.observedAt,sourceId:`backup_${manifest}`};
 const evidenceDigest=computeCutoffEvidenceDigest({...f.evidenceA,witness});
 const packetEvidence={...f.evidenceA,witness:{...witness,evidenceDigest}};
 const parts=JSON.stringify(packetEvidence).match(/.{1,650}/g)!;
 const packet=(index:number)=>({
  id:'economy:held_standings_evidence',sourceType:ScriptEventSource.Server,
  message:JSON.stringify({version:1,week:f.weekA.weekKey,manifest,digest:evidenceDigest,
   total:parts.length,index,part:parts[index]}),
 });
 assert.equal(provider.accept({...packet(0),sourceType:ScriptEventSource.Entity},T0),false);
 assert.equal(provider.accept({...packet(0),sourceEntity:f.player},T0),false);
 assert.throws(()=>provider.accept(packet(1),T0),/out of sequence/);
 assert.equal(provider.loadPairedCutoffEvidence(f.weekA.weekKey),undefined);
 for(const [index] of parts.entries())assert.equal(provider.accept(packet(index),T0),index===parts.length-1);
 assert.deepEqual(provider.verifyCutoffEvidence(packetEvidence),{verified:true});
 assert.equal(provider.verifyCutoffEvidence({...packetEvidence,accounts:[]}).verified,false);
 f.state.heldStandingsEvidence=provider;

 // 1. Losing operator permission across confirmation blocks recovery and keeps week HELD.
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){
  if(this.titleText?.startsWith('Teams · Alpha'))return pressed(this,'Recover held standings');
  if(this.titleText==='Teams · Held Weekly Standings')return pressed(this,'Week 2026-11-22');
  if(this.titleText==='Teams · Held Week 2026-11-22')return pressed(this,'Recover week standings');
  return {canceled:true,cancelationReason:'UserClosed'};
 },async()=>({canceled:false,formValues:['Verified backup before transfer']}),async()=>{
  f.player.playerPermissionLevel=PlayerPermissionLevel.Member;
  return {canceled:false,selection:0};
 });
 assert.equal(f.weekly.result(f.weekA.weekKey)!.status,'HELD');
 assert.ok(f.player.messagesSent.some(m=>m.includes('Operator permission is required')));

 // 2. Valid operator confirmation resolves week strictly from paired pre-cutoff evidence (Alpha wins, not today's richer Bravo).
 f.player.playerPermissionLevel=PlayerPermissionLevel.Operator;
 f.player.messagesSent.length=0;
 let previewBody='',confirmBody='';
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true,'STANDINGS'),async function(){
  if(this.titleText==='Teams · Weekly Standings')return pressed(this,'Recover held standings');
  if(this.titleText==='Teams · Held Weekly Standings')return pressed(this,'Week 2026-11-22');
  if(this.titleText==='Teams · Held Week 2026-11-22'){previewBody=this.bodyText??'';return pressed(this,'Recover week standings');}
  return {canceled:true,cancelationReason:'UserClosed'};
 },async()=>({canceled:false,formValues:['Verified stopped backup sha256 match']}),async function(){
  confirmBody=(this as any).bodyText??'';
  return {canceled:false,selection:0};
 });
 assert.match(previewBody,/Wealth Champion: Alpha/);
 assert.match(confirmBody,/Wealth Champion: Alpha/);
 const resolved=f.weekly.result(f.weekA.weekKey)!;
 assert.equal(resolved.status,'FROZEN');
 assert.deepEqual(resolved.wealthWinners,[f.teamA]);
 assert.equal(f.weekly.teamSnapshot(f.weekA.weekKey,f.teamA)!.wealth,100);
 assert.equal(f.weekly.recoveryRecord(f.weekA.weekKey)!.reason,'Verified stopped backup sha256 match');
 assert.equal(f.teams.isRosterLocked(T0),false);

 // 3. Normal player opening Weekly Standings now sees frozen standings without private operator audit reason.
 f.player.playerPermissionLevel=PlayerPermissionLevel.Member;
 let publicBody='';
 await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true,'STANDINGS'),async function(){
  if(this.titleText==='Teams · Weekly Standings'){publicBody=this.bodyText??'';return {canceled:true,cancelationReason:'UserClosed'};}
  return {canceled:true,cancelationReason:'UserClosed'};
 });
 assert.match(publicBody,/Week 2026-11-22 · frozen/);
 assert.equal(publicBody.includes('Verified stopped backup'),false);
 assert.equal(publicBody.includes('witness generation 99'),false);
});
