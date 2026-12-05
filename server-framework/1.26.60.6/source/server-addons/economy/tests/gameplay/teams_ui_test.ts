import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ActionFormData,ModalFormData,MessageFormData,MockPlayer,PlayerPermissionLevel} from './mock_minecraft.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {TeamService} from '../../src/core/teams.js';
import {WeeklyCompetition} from '../../src/core/weekly_competition.js';
import {WeeklyHuntingCaches,queueHuntingCache} from '../../src/core/weekly_cache.js';
import {openTeamsMenu,composeCompetitionIdentity} from '../../src/gameplay/teams_ui.js';
import {SessionManager} from '../../src/gameplay/validation.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from '../core/mock_ports.js';
import type {Installed} from '../../src/gameplay/financial_gameplay.js';
function fixture(){
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort(),engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  for(const id of ['a','b','outsider'])engine.getOrCreateAccount(id,id.toUpperCase());
  const gateway=new FinancialGateway(engine),teams=new TeamService(gateway,()=>true),weekly=new WeeklyCompetition(gateway),player=new MockPlayer('native_a','A'),b=new MockPlayer('native_b','B'),outsider=new MockPlayer('native_other','Outsider');
  const state={platform:{engine,account:()=> 'a'},gateway,teams,weekly,online:new Map([[player.id,{account:'a',player}],[b.id,{account:'b',player:b}],[outsider.id,{account:'outsider',player:outsider}]])} as unknown as Installed;
  const create=()=>teams.create('a','Alpha','ALP',gateway.nextSequence('teams:a'),Date.now()).teamId;
  const join=(team:string)=>{teams.invite('a','b',gateway.nextSequence('teams:a'),Date.now());teams.join('b',team,gateway.nextSequence('teams:b'),Date.now());};
  return {player,b,outsider,state,teams,gateway,weekly,engine,inventory,create,join};
}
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
  await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){return ++shown===1?{canceled:false,selection:this.buttons.findIndex(b=>b.text==='Disband team')}:{canceled:true};},undefined,async function(){
    warning=(this as any).bodyText;f.join(team);return {canceled:false,selection:0};
  });
  assert.match(warning,/24.hour/);assert.equal(f.teams.member('a').teamId,team);assert.equal(f.teams.team(team)!.members.length,2);
  assert.ok(f.player.messagesSent.some(m=>m.includes('roster changed')));assert.equal(MessageFormData.prototype.show,original);
});
test('team chat reaches only currently authenticated online members and does not become public chat',async()=>{
  const f=fixture(),team=f.create();f.join(team);let shown=0;
  await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){return ++shown===1?{canceled:false,selection:this.buttons.findIndex(b=>b.text==='Team chat')}:{canceled:true};},async()=>({canceled:false,formValues:['Meet at the entrance']}));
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
  shown++;if(shown===1)return {canceled:false,selection:this.buttons.findIndex(b=>b.text==='Reassign saved cache')};if(shown===2||shown===3)return {canceled:false,selection:0};return {canceled:true};
 },async()=>({canceled:false,formValues:[++inputs===1?'B':'Original snapshot leader unavailable']}),async function(){confirmation=(this as any).bodyText;return {canceled:false,selection:0};});
 const record=caches.record(id);assert.equal(record.recipient,'a');assert.equal(record.assignment!.operator,'a');assert.equal(record.assignment!.reason,'Original snapshot leader unavailable');assert.match(confirmation,/Current: B/);assert.match(confirmation,/New: A/);
});
test('operator permission lost during the confirmation cannot reassign a saved cache',async()=>{
 const f=fixture(),now=Date.now(),caches=new WeeklyHuntingCaches(f.gateway),id='competition:cache:2026-11-01:team_1';f.player.playerPermissionLevel=PlayerPermissionLevel.Operator;
 f.gateway.transact({issuer:'op_cache_fixture',sequence:1,body:{},now},draft=>{queueHuntingCache(draft,{weekKey:'2026-11-01',teamId:'team_1',teamName:'Alpha',leader:'b',members:['a','b'],createdAt:now});return {};});
 let shown=0,inputs=0;await scripted(()=>openTeamsMenu(f.player as any,f.state,()=>true),async function(){shown++;return shown===1?{canceled:false,selection:this.buttons.findIndex(b=>b.text==='Reassign saved cache')}:shown<=3?{canceled:false,selection:0}:{canceled:true};},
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
