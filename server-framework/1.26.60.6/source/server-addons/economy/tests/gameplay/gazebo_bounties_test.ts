import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {world,system,MockPlayer,ActionFormData,ModalFormData,MessageFormData,createMockPlatform,PlayerPermissionLevel} from './mock_minecraft.js';
import {CIVIC_KEY,civicZones,civicFixture} from '../../src/runtime/civic_zones.js';
import {CIVIC_CATALOG} from '../../src/runtime/civic_catalog.js';
import {civicPlacementZone,civicTransform,civicProfile,civicOriginFromCenter,type CivicPlacement} from '../../src/runtime/civic_structures.js';
import {surveyCivicPlacement,placeCivicStructure,RETIRED_PLACEMENT} from '../../src/runtime/civic_placement.js';
import {GAZEBO_HOST_KEYS,gazeboHostPoints,previewGazeboHosts,configureGazeboHosts,configureGazeboHost,previewGazeboHost,reconcileGazeboHost,gazeboHostState,gazeboHostAnchor,isBountyHost,bountyHostAvailable} from '../../src/runtime/gazebo_host.js';
import {routeBountyHostInteraction,retiredMonumentInteraction,RETIRED_MONUMENT_NOTICE,BOUNTY_HOST_UNAVAILABLE} from '../../src/gameplay/gazebo_bounties.js';
import {openGazeboHostSetup} from '../../src/gameplay/gazebo_host_setup.js';
import {openStructurePlacement} from '../../src/gameplay/civic_placement_ui.js';
import {SessionManager} from '../../src/gameplay/validation.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {MockStoragePort,MockEscrowPort,MockInventoryPort} from '../core/mock_ports.js';
import {installFinancialGameplay,resetFinancialGameplayForTesting,handleFinancialCommand,financialServices} from '../../src/gameplay/financial_gameplay.js';
import {BANK_CARD_OWNER_PROPERTY} from '../../src/gameplay/bank_access.js';

const LOTTERY=GAZEBO_HOST_KEYS.lottery,BOUNTIES=GAZEBO_HOST_KEYS.bounties;
const forms={action:ActionFormData.prototype.show,modal:ModalFormData.prototype.show,message:MessageFormData.prototype.show};
afterEach(()=>{ActionFormData.prototype.show=forms.action;ModalFormData.prototype.show=forms.modal;MessageFormData.prototype.show=forms.message;});
const key=(point:any)=>`${Math.floor(point.x)},${Math.floor(point.y)},${Math.floor(point.z)}`;

/** Registered gazebo with both reviewed floors. getEntities honours the type filter like Bedrock. */
function fixture(rotation:CivicPlacement['rotation']=0,options:{bountyFloor?:boolean}={}){
 const saved={get:world.getDynamicProperty,set:(world as any).setDynamicProperty,dimension:(world as any).getDimension,entity:(world as any).getEntity};
 const properties=new Map<string,unknown>(),blocks=new Map<string,any>(),actors:any[]=[],p:CivicPlacement={kind:'gazebo',origin:{x:100,y:4,z:-200},rotation},zone=civicPlacementZone(p),profile=civicProfile('gazebo');
 properties.set(CIVIC_KEY,JSON.stringify([zone]));
 for(const anchor of [...profile.anchors,...profile.fixtures])blocks.set(key(civicTransform(anchor,p.origin,rotation,31,31)),{typeId:anchor.typeId,isSolid:true,isAir:false});
 const floors=(role:'lottery'|'bounties')=>{for(const point of Object.values(gazeboHostPoints(p,role)))blocks.set(key({...point,y:point.y-1}),{typeId:'minecraft:smooth_quartz',isSolid:true,isAir:false});};
 floors('lottery');if(options.bountyFloor!==false)floors('bounties');
 let next=0,unloaded=false;const faults={spawnMarker:false,finalSave:'' as ''|'throw'|'lost',role:'bounties'};
 const dimension:any={id:'minecraft:overworld',getBlock:(point:any)=>unloaded?undefined:blocks.get(key(point))??{isAir:true,typeId:'minecraft:air'},
  getEntities:(query:any={})=>actors.filter(actor=>actor.isValid&&(!query.type||actor.typeId===query.type)),
  spawnEntity:(typeId:string,location:any)=>{
   const props=new Map<string,unknown>(),tags:string[]=[];
   const actor:any={id:`actor-${++next}`,isValid:true,typeId,dimension,location:{...location},nameTag:'',tags,getDynamicProperty:(k:string)=>props.get(k),setDynamicProperty:(k:string,v:unknown)=>{if(faults.spawnMarker)throw Error('Spawn interrupted');props.set(k,v);},addTag(tag:string){tags.push(tag);},getComponent:()=>undefined,teleport(point:any){this.location={...point};},remove(){this.isValid=false;}};
   actors.push(actor);return actor;
  }};
 world.getDynamicProperty=(k:string)=>properties.get(k) as any;
 (world as any).setDynamicProperty=(k:string,value:unknown)=>{
  const ready=typeof value==='string'&&value.includes('"phase":"READY"');
  if(faults.finalSave&&ready&&k===(faults.role==='bounties'?BOUNTIES:LOTTERY)){
   if(faults.finalSave==='throw')throw Error('Final save interrupted');
   properties.set(k,value);throw Error('Reply lost after the write');
  }
  properties.set(k,value);
 };
 (world as any).getDimension=()=>dimension;(world as any).getEntity=(id:string)=>actors.find(actor=>actor.id===id&&actor.isValid);
 const operator=new MockPlayer('gazebo-admin','Operator',true);
 const lookalike=(typeId:string,role:'lottery'|'bounties'='bounties',proofValue?:string)=>{const actor=dimension.spawnEntity(typeId,gazeboHostPoints(p,role).point);if(proofValue)actor.setDynamicProperty(role==='bounties'?'economy:gazebo_bounty_host':'economy:gazebo_host',proofValue);return actor;};
 const member=(name='member')=>{const player=new MockPlayer(name,name);player.location={...gazeboHostPoints(p,'bounties').approach};return player;};
 return {p,zone,blocks,properties,actors,dimension,operator,faults,lookalike,member,
  live:(type:string)=>actors.filter(actor=>actor.isValid&&actor.typeId===type),
  set unloaded(v:boolean){unloaded=v;},get count(){return next;},
  restore(){world.getDynamicProperty=saved.get;(world as any).setDynamicProperty=saved.set;(world as any).getDimension=saved.dimension;(world as any).getEntity=saved.entity;}};
}
const both=(f:ReturnType<typeof fixture>,replace?:'lottery'|'bounties')=>configureGazeboHosts(previewGazeboHosts(f.p),f.operator as any,()=>true,replace);
const bountyHost=(f:ReturnType<typeof fixture>)=>f.live('economy:bounty_host')[0];
const lotteryHost=(f:ReturnType<typeof fixture>)=>f.live('economy:lottery_host')[0];

for(const rotation of [0,90,180,270] as const)test(`Bounties ${rotation}°: opposite the Lottery host across the fixture, reviewed floor, one actor per role`,()=>{
 const f=fixture(rotation);try{
  const preview=previewGazeboHosts(f.p),lottery=preview.lottery.point,bounty=preview.bounties.point,fixtureCell=civicTransform(CIVIC_CATALOG.gazebo.fixtures[0],f.p.origin,rotation,31,31);
  assert.deepEqual({x:(lottery.x+bounty.x)/2,z:(lottery.z+bounty.z)/2},{x:fixtureCell.x+.5,z:fixtureCell.z+.5},'hosts mirror each other across the lottery fixture');
  assert.deepEqual(civicTransform({x:17,y:1,z:18},f.p.origin,rotation,31,31),{x:bounty.x-.5,y:bounty.y,z:bounty.z-.5});
  assert.deepEqual(civicTransform({x:17,y:1,z:17},f.p.origin,rotation,31,31),{x:preview.bounties.approach.x-.5,y:preview.bounties.approach.y,z:preview.bounties.approach.z-.5});
  both(f);assert.equal(f.count,2);assert.equal(f.live('economy:lottery_host').length,1);assert.equal(f.live('economy:bounty_host').length,1);
  const host=bountyHost(f);assert.deepEqual(host.location,bounty);assert.match(host.nameTag,/Bounties/);assert.deepEqual(host.tags,['economy:gazebo_bounty_host']);
  assert.equal(gazeboHostState('bounties')?.phase,'READY');assert.equal(gazeboHostState('bounties')?.entityId,host.id);assert.match(gazeboHostState('bounties')!.nonce,/^gazebo_bounty_host_/);
  assert.equal(isBountyHost(host),true);assert.equal(isBountyHost(lotteryHost(f)),false);assert.equal(gazeboHostAnchor(host),undefined);assert.ok(gazeboHostAnchor(lotteryHost(f)));
  // Retries and repeated setup never create another actor.
  both(f);reconcileGazeboHost('bounties');reconcileGazeboHost('lottery');both(f);assert.equal(f.count,2);
 }finally{f.restore();}
});

test('existing gazebo: the saved Lottery registration stays byte-identical and only the Bounties host is added',()=>{
 const f=fixture();try{
  configureGazeboHost(previewGazeboHost(f.p),f.operator as any,()=>true);const old=lotteryHost(f),before=f.properties.get(LOTTERY);
  assert.equal(f.properties.has(BOUNTIES),false);assert.equal(f.count,1);
  both(f);assert.equal(f.count,2);assert.equal(f.properties.get(LOTTERY),before);assert.equal(lotteryHost(f),old);assert.ok(gazeboHostAnchor(old));
  assert.equal(JSON.parse(String(f.properties.get(LOTTERY))).nonce.startsWith('gazebo_host_'),true);
  // A record with the other role's nonce is never accepted under either key.
  const swapped=JSON.parse(String(f.properties.get(BOUNTIES)));swapped.nonce='gazebo_host_x';f.properties.set(BOUNTIES,JSON.stringify(swapped));assert.throws(()=>gazeboHostState('bounties'),/Bounties host recovery record is invalid/);
 }finally{f.restore();}
});

test('support, headroom and approach are verified before either host is created',()=>{
 for(const defect of ['support','headroom','approach','missing floor'] as const){
  const f=fixture(90,{bountyFloor:defect!=='missing floor'});try{
   const {point,approach}=gazeboHostPoints(f.p,'bounties');
   if(defect==='support')f.blocks.set(key({...point,y:point.y-1}),{typeId:'minecraft:quartz_block',isAir:false});
   if(defect==='headroom')f.blocks.set(key({...point,y:point.y+2}),{typeId:'minecraft:glass',isAir:false});
   if(defect==='approach')f.blocks.set(key(approach),{typeId:'minecraft:chest',isAir:false});
   assert.throws(()=>both(f),/floor|clear/);assert.equal(f.count,0,defect);
   assert.equal(f.properties.has(LOTTERY),false);assert.equal(f.properties.has(BOUNTIES),false);
  }finally{f.restore();}
 }
});

test('an obstructed Bounties floor after commissioning holds only Bounties; the Lottery host keeps working',()=>{
 const f=fixture();try{
  both(f);const {point}=gazeboHostPoints(f.p,'bounties');f.blocks.set(key({...point,y:point.y+1}),{typeId:'minecraft:glass',isAir:false});
  assert.throws(()=>reconcileGazeboHost('bounties'),/clear/);assert.equal(gazeboHostState('bounties')?.phase,'HELD');
  assert.equal(isBountyHost(bountyHost(f)),false);assert.ok(reconcileGazeboHost('lottery'));assert.ok(gazeboHostAnchor(lotteryHost(f)));
  f.blocks.delete(key({...point,y:point.y+1}));assert.equal(reconcileGazeboHost('bounties'),bountyHost(f));assert.equal(f.count,2);assert.equal(isBountyHost(bountyHost(f)),true);
 }finally{f.restore();}
});

test('unloaded gazebo chunk preserves the record, refuses interaction and recovers the same actor on return',()=>{
 const f=fixture(180);try{
  both(f);const host=bountyHost(f),record=f.properties.get(BOUNTIES),player=f.member();
  f.unloaded=true;assert.equal(reconcileGazeboHost('bounties'),undefined);assert.equal(f.properties.get(BOUNTIES),record);
  assert.equal(bountyHostAvailable(player as any,host),false);
  f.unloaded=false;assert.equal(reconcileGazeboHost('bounties'),host);assert.equal(f.count,2);assert.equal(bountyHostAvailable(player as any,host),true);
 }finally{f.restore();}
});

test('moved, lookalike, wrong-proof and duplicate actors are never accepted and never cause a spawn',()=>{
 const f=fixture(270);try{
  both(f);const host=bountyHost(f),point={...host.location};
  host.location.x+=4;assert.equal(isBountyHost(host),false);reconcileGazeboHost('bounties');assert.deepEqual(host.location,point);assert.equal(isBountyHost(host),true);
  const otherType=f.lookalike('economy:lottery_host','bounties');assert.equal(isBountyHost(otherType),false);otherType.remove();
  const noProof=f.lookalike('economy:bounty_host');assert.equal(isBountyHost(noProof),false);
  assert.throws(()=>reconcileGazeboHost('bounties'),/Another Bounties host/);assert.equal(isBountyHost(host),false,'held while an unknown actor stands in the gazebo');noProof.remove();
  const wrongProof=f.lookalike('economy:bounty_host','bounties','gazebo_bounty_host_forged');assert.equal(isBountyHost(wrongProof),false);wrongProof.remove();
  // HELD with an unknown-actor reason is not auto-retried; an operator reconnect reviews it once the actor is gone.
  both(f);assert.equal(isBountyHost(host),true);
  const clone=f.lookalike('economy:bounty_host','bounties',gazeboHostState('bounties')!.nonce);assert.throws(()=>reconcileGazeboHost('bounties'),/Duplicate/);
  assert.equal(isBountyHost(host),false);assert.equal(isBountyHost(clone),false);
  const spawned=f.count;clone.remove();both(f);assert.equal(f.count,spawned);assert.equal(isBountyHost(host),true);
 }finally{f.restore();}
});

test('lost reply or interrupted final save, then cold retry, reconnects the original Bounties actor',()=>{
 for(const fault of ['throw','lost'] as const){
  const f=fixture();try{
   configureGazeboHost(previewGazeboHost(f.p),f.operator as any,()=>true);f.faults.finalSave=fault;
   assert.throws(()=>both(f));assert.equal(f.count,2);const marked=bountyHost(f);
   f.faults.finalSave='';
   // Cold restart: nothing in memory survives except the saved records and marked actors.
   const restarted=gazeboHostState('bounties')!;assert.ok(['HELD','READY'].includes(restarted.phase));
   reconcileGazeboHost('bounties');both(f);reconcileGazeboHost('bounties');
   assert.equal(f.count,2,fault);assert.equal(gazeboHostState('bounties')?.entityId,marked.id);assert.equal(gazeboHostState('bounties')?.phase,'READY');assert.equal(isBountyHost(marked),true);
  }finally{f.restore();}
 }
});

test('interruption before the proof marker never silently creates a second Bounties actor',()=>{
 const f=fixture();try{
  configureGazeboHost(previewGazeboHost(f.p),f.operator as any,()=>true);f.faults.spawnMarker=true;
  assert.throws(()=>configureGazeboHost(previewGazeboHost(f.p,'bounties'),f.operator as any,()=>true,false,'bounties'),/Spawn interrupted/);assert.equal(f.count,2);
  f.faults.spawnMarker=false;assert.throws(()=>reconcileGazeboHost('bounties'),/Another Bounties host/);assert.equal(f.count,2);assert.ok(gazeboHostAnchor(lotteryHost(f)),'Lottery host is unaffected');
 }finally{f.restore();}
});

test('explicit Bounties replacement retires only its own proof-bound actor and never the Lottery host',()=>{
 const f=fixture();try{
  both(f);const oldBounty=bountyHost(f),lottery=lotteryHost(f),lotteryRecord=f.properties.get(LOTTERY);
  both(f,'bounties');assert.equal(oldBounty.isValid,false);assert.equal(f.live('economy:bounty_host').length,1);assert.notEqual(bountyHost(f),oldBounty);
  assert.equal(lottery.isValid,true);assert.equal(f.properties.get(LOTTERY),lotteryRecord);assert.equal(isBountyHost(oldBounty),false);
 }finally{f.restore();}
});

test('deferred interaction re-resolves identity, gazebo, floor and reach before dispatching !bounty',async()=>{
 for(const change of ['none','moved','replaced','walked away','obstructed','unloaded','unregistered','other dimension','left game'] as const){
  const f=fixture();try{
   both(f);const host=bountyHost(f),player=f.member(),queue:Array<()=>void>=[],sent:string[]=[];
   const event={player:player as any,target:host,cancel:false};
   assert.equal(routeBountyHostInteraction(event,(_p,command)=>{sent.push(command);},fn=>queue.push(fn)),true);assert.equal(event.cancel,true);assert.equal(sent.length,0,'nothing runs inside the before-event');
   if(change==='moved')host.location.z+=1;
   if(change==='replaced')both(f,'bounties');
   if(change==='walked away')player.location.x+=20;
   if(change==='obstructed'){const {approach}=gazeboHostPoints(f.p,'bounties');f.blocks.set(key(approach),{typeId:'minecraft:barrel',isAir:false});}
   if(change==='unloaded')f.unloaded=true;
   if(change==='unregistered')f.properties.set(CIVIC_KEY,JSON.stringify([]));
   if(change==='other dimension')player.dimension={id:'minecraft:nether'};
   if(change==='left game')player.isValid=false;
   queue.splice(0).forEach(fn=>fn());await new Promise(done=>setImmediate(done));
   assert.deepEqual(sent,change==='none'?['!bounty']:[],change);
   if(change!=='none'&&change!=='left game')assert.ok(player.messagesSent.includes(BOUNTY_HOST_UNAVAILABLE),change);
  }finally{f.restore();}
 }
});

test('the Lottery host, an unregistered NPC and ordinary entities are not claimed by the Bounties route',()=>{
 const f=fixture();try{
  both(f);const queue:Array<()=>void>=[];
  for(const target of [lotteryHost(f),{id:'zombie',typeId:'minecraft:zombie',isValid:true,dimension:f.dimension,location:{x:0,y:0,z:0},getDynamicProperty:()=>undefined,getComponent:()=>undefined}]){
   const event={player:f.member() as any,target:target as any,cancel:false};assert.equal(routeBountyHostInteraction(event,()=>assert.fail('dispatched'),fn=>queue.push(fn)),false);assert.equal(event.cancel,false);
  }
  assert.equal(queue.length,0);
 }finally{f.restore();}
});

test('a member at the Bounties NPC opens the real production bounty board through the unchanged !bounty handler',async()=>{
 resetFinancialGameplayForTesting();const runInterval=system.runInterval,players=world.getAllPlayers;system.runInterval=(()=>0) as any;
 const f=fixture();
 try{
  both(f);const player=f.member('bounty-member');assert.equal(player.playerPermissionLevel,PlayerPermissionLevel.Member);
  const {platform}=createMockPlatform();platform.bank.maintenance=false;
  const engine=new EconomyEngine(new MockStoragePort(),new MockEscrowPort(),new MockInventoryPort(),{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  const account=platform.account(player as any);engine.getOrCreateAccount(account,player.name);engine.activateBankCard(account);engine.getBankCommission=()=>({commissioned:true} as any);platform.engine=engine as any;
  player.getComponent=(()=>({container:{size:1,getItem:()=>({typeId:'economy:bank_card',getDynamicProperty:(k:string)=>k===BANK_CARD_OWNER_PROPERTY?account:undefined})}})) as any;
  world.getAllPlayers=()=>[player] as any;installFinancialGameplay(platform);
  const titles:string[]=[];ActionFormData.prototype.show=async function(){titles.push((this as any).titleText??'');return {canceled:true} as any;};
  const open=async()=>{
   const queue:Array<()=>void>=[];let dispatched:Promise<unknown>|undefined;
   assert.equal(routeBountyHostInteraction({player:player as any,target:bountyHost(f),cancel:false},(p,c)=>dispatched=handleFinancialCommand(p,c),fn=>queue.push(fn)),true);
   queue.splice(0).forEach(fn=>fn());for(let i=0;i<5&&!dispatched;i++)await Promise.resolve();
   assert.ok(dispatched,'deferred interaction dispatched');assert.equal(await dispatched,true);
  };
  // Same production gate as the retired monument: no board until native death attribution and zones are ready.
  await open();assert.deepEqual(titles,[]);assert.match(player.messagesSent.at(-1)!,/\[Bounty\] Service unavailable/);
  const state=financialServices()!;state.deathProducer=true;state.classify=()=>'WILDERNESS';
  await open();assert.equal(titles[0],'Bounties',player.messagesSent.join(' | '));
  assert.equal(SessionManager.isBusy(player as any),false);
 }finally{f.restore();resetFinancialGameplayForTesting();system.runInterval=runInterval;world.getAllPlayers=players;}
});

test('fresh setup through the operator form commissions both hosts once; replacing Bounties keeps Lottery',async()=>{
 const f=fixture(90);try{
  const platform={bank:{isMaintenance:()=>true}} as any;f.operator.location={x:0,y:4,z:0};
  let replaceIndex=0,body='';
  ModalFormData.prototype.show=async function(){return {canceled:false,formValues:[1,replaceIndex]} as any;};
  MessageFormData.prototype.show=async function(){body=(this as any).bodyText??'';return {canceled:false,selection:0} as any;};
  await openGazeboHostSetup(f.operator as any,platform);
  assert.equal(f.count,2,f.operator.messagesSent.join('\n'));assert.match(body,/Bounties feet/);assert.match(body,/Lottery & Auctions: creates one protected host/);assert.match(body,/Bounties: creates one protected host/);
  await openGazeboHostSetup(f.operator as any,platform);assert.equal(f.count,2);assert.match(body,/reconnects the saved host; no second actor/);
  const lottery=lotteryHost(f);replaceIndex=2;await openGazeboHostSetup(f.operator as any,platform);
  assert.equal(f.count,3);assert.equal(f.live('economy:bounty_host').length,1);assert.equal(lotteryHost(f),lottery);assert.equal(lottery.isValid,true);
  const member=new MockPlayer('not-op','Member');await openGazeboHostSetup(member as any,platform);assert.equal(f.count,3);
 }finally{f.restore();}
});

test('existing monument: saved zone and protection stay valid, its lectern shows only the move notice and it cannot be placed again',async()=>{
 const saved={get:world.getDynamicProperty,dimension:(world as any).getDimension,structures:(world as any).structureManager};
 const placement:CivicPlacement={kind:'bounty',origin:civicOriginFromCenter({x:40,y:4,z:40},0,11,5),rotation:0},zone=civicPlacementZone(placement);
 const lectern=zone.fixtures[0];let placed=0;
 world.getDynamicProperty=((k:string)=>k===CIVIC_KEY?JSON.stringify([zone]):undefined) as any;(world as any).getDimension=()=>({id:'minecraft:overworld'});(world as any).structureManager={place:()=>{placed++;},get:()=>({})};
 try{
  assert.deepEqual(civicZones(),[zone]);assert.equal(civicFixture({dimension:{id:zone.dimension},location:lectern,typeId:'minecraft:lectern'}),'bounty');
  assert.equal(CIVIC_CATALOG.bounty.sha256,'1d7727c9f8b585b35d169478338ba4c0c90e430d60c010513b1bc7240435ca81');assert.equal(RETIRED_PLACEMENT.has('bounty'),true);
  const player=new MockPlayer('visitor','Visitor');retiredMonumentInteraction(player as any);assert.deepEqual(player.messagesSent,[RETIRED_MONUMENT_NOTICE]);
  world.getDynamicProperty=(()=>undefined) as any;
  const elsewhere:CivicPlacement={kind:'bounty',origin:{x:500,y:4,z:500},rotation:90};
  assert.throws(()=>surveyCivicPlacement(elsewhere),/retired/);
  await assert.rejects(placeCivicStructure(elsewhere,{player:new MockPlayer('op','Op',true) as any,allowed:()=>true,bank:()=>undefined}),/retired/);assert.equal(placed,0);
 }finally{world.getDynamicProperty=saved.get;(world as any).getDimension=saved.dimension;(world as any).structureManager=saved.structures;}
});

test('structure setup no longer offers the monument except to finish an interrupted older registration',async()=>{
 const get=world.getDynamicProperty,player=new MockPlayer('setup-op','Operator',true),platform={bank:{isMaintenance:()=>true}} as any;player.dimension={id:'minecraft:overworld'};
 const seen:string[][]=[];ActionFormData.prototype.show=async function(){seen.push(((this as any).buttons??[]).map((b:any)=>String(b.text??b).split('\n')[0]));return {canceled:true} as any;};
 const pending={version:1,id:'old-monument',placement:{kind:'bounty',origin:{x:40,y:4,z:40},rotation:0},phase:'REGISTRATION_PENDING'};
 try{
  for(const state of ['fresh','pending','registered'] as const){
   world.getDynamicProperty=((k:string)=>state==='fresh'?undefined:k==='bedrock_econ:civic_placement_v1:bounty'?JSON.stringify({...pending,phase:state==='pending'?'REGISTRATION_PENDING':'REGISTERED'}):undefined) as any;
   await openStructurePlacement(player as any,platform);
  }
  assert.deepEqual(seen[0],['Arena','Lottery Gazebo','Nether Portal Hub','World Map Monument','Set Up Gazebo Hosts','Close']);
  assert.ok(seen[1].includes('Bounty Board (retired)'));assert.equal(seen[1].includes('Bounty Board'),false);
  assert.deepEqual(seen[2],seen[0]);
 }finally{world.getDynamicProperty=get;}
});

test('gameplay wiring: labels retired, old lectern routed to the notice, Bounties host routed before the teller',()=>{
 const source=readFileSync(resolve(process.cwd(),'src/gameplay/index.ts'),'utf8');
 assert.doesNotMatch(source,/installCivicBoardLabels|civic_board_labels/);
 assert.match(source,/civic==='bounty'\)retiredMonumentInteraction\(event\.player\)/);
 assert.doesNotMatch(source,/civic==='bounty'\)void handleFinancialCommand/);
 assert.ok(source.indexOf('routeBountyHostInteraction(event)')>source.indexOf('gazeboHostAnchor(event.target)')&&source.indexOf('routeBountyHostInteraction(event)')<source.indexOf('platform.bank.isTeller(event.target)'));
});

test('a held cache recovery tells staff the outcome is unverified and never claims no replacement was issued',()=>{
 const ui=readFileSync(resolve(process.cwd(),'src/gameplay/hunting_cache_recovery_ui.ts'),'utf8');
 const core=readFileSync(resolve(process.cwd(),'src/core/weekly_cache.ts'),'utf8');
 const held=/HELD:'([^']*)'/.exec(ui)?.[1]??'';
 assert.match(held,/could not be verified/);assert.match(held,/check both inventories/);
 assert.doesNotMatch(ui+core,/no replacement was issued|no item was changed/);
 assert.match(core,/held for staff review; its last token change could not be verified/);
});
