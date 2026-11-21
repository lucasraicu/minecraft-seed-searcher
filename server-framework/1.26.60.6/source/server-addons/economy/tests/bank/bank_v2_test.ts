import {WorldStoragePort} from '../../src/runtime/storage.js';
import {SHELF_WORKSPACE} from '../../src/runtime/shelf_workspace.js';
import {storefrontSlots} from '../../src/runtime/storefronts.js';
import {BANK_SETUP_BAYS} from '../../src/runtime/bank_setup_layout.js';
import {BANK_SETUP_TEMPLATE_SHA256} from '../../src/runtime/bank_setup_layout.js';
import {describe,it} from 'node:test';
import assert from 'node:assert/strict';
import {world,system,mockHost,BlockPermutation,MockEntity,PlayerPermissionLevel,ScriptEventSource} from '@minecraft/server';
import {createBankRuntime,type BankState,type BankLayoutConfig} from '../../src/runtime/bank.js';
import {beginStorageConstruction,preflightStorageConstruction,finishStorageConstruction,buildSelectedStorage,readStorageRegistry,storageReady,pairContainer,type StoragePairSpec} from '../../src/runtime/bank_storage.js';
import {bankZoneId,requestBankProtection,bankProtectionReady,normalizeBankFixtures} from '../../src/runtime/bank_protection_bridge.js';
import {BANK_LAYOUT} from '../../src/runtime/layout.js';
import {computeChecksum} from '../../src/core/storage.js';
const REGISTRY='bedrock_econ:bank_storage_registry';
const DIM='minecraft:overworld';
let fixtureId=0;
function fixture() {
 mockHost.reset();
 const origin={x:1000*(++fixtureId),y:70,z:100};
 const state:BankState={cx:origin.x+16,cz:origin.z+18,origin,dimension:DIM,bounds:{min:{x:origin.x-2,y:64,z:98},max:{x:origin.x+34,y:103,z:138}}};
 const pairs:StoragePairSpec[]=Array.from({length:60},(_,i)=>{const n=i%30,x=2+(n%6)*4,y=i<30?10:20,z=3+Math.floor(n/6)*4;return{unitId:`s${Math.floor(i/3)+1}${'ABC'[i%3]}`,stallId:`stall${Math.floor(i/3)+1}`,a:{x,y,z},b:{x:x+1,y,z},facing:2,approach:{x,y,z:z-1}};});
 const anchors=[{x:2,y:0,z:2},{x:30,y:0,z:2},{x:2,y:0,z:34},{x:30,y:0,z:34},{x:2,y:12,z:2},{x:30,y:12,z:26},{x:2,y:19,z:2},{x:30,y:19,z:26}].map(p=>({...p,typeId:'minecraft:quartz_block'}));
 const stalls=Array.from({length:20},(_,i)=>({id:`stall${i+1}`,x:i+2,y:1,z:30,blockType:'economy:market_stall'}));
 const layout:BankLayoutConfig={layoutVersion:2,staffMinY:6,storagePairs:pairs,verified:true,name:'economy:bank_empty',structureHash:'fixture-empty-hash',dimensions:{width:33,height:32,length:37},centroidOffset:{x:16,y:0,z:18},registrationAnchors:anchors,shulkers:stalls,tellers:[{x:16,y:1,z:18,typeId:'economy:teller'}],displays:[],terminals:[],overlay:stalls.map(s=>({...s,typeId:'economy:market_stall'}))};
 const at=(p:{x:number;y:number;z:number})=>({x:origin.x+p.x,y:origin.y+p.y,z:origin.z+p.z});
 const block=(p:{x:number;y:number;z:number},type='minecraft:air')=>mockHost.setBlock(DIM,at(p),type);
 for(const y of [10,20])for(let x=0;x<33;x++)for(let z=0;z<37;z++){block({x,y:y-1,z},'minecraft:stone');block({x,y,z});block({x,y:y+1,z});}
 for(const p of anchors)block(p,p.typeId);
 for(const p of stalls)block(p);
 block({x:16,y:1,z:15},'minecraft:stone');block({x:16,y:2,z:15});block({x:16,y:3,z:15});
 world.setDynamicProperty('bedrock_econ:bank_state',JSON.stringify(state));world.setDynamicProperty('bedrock_econ:maintenance_mode',true);
 const player=(op=true)=>{const p:any=new MockEntity('minecraft:player',at({x:16,y:1,z:18}),world.getDimension(DIM));p.id=`player${fixtureId}${op}`;p.name=op?'Operator':'Member';p.playerPermissionLevel=op?PlayerPermissionLevel.Operator:PlayerPermissionLevel.Member;p.messages=[];p.sendMessage=(m:string)=>p.messages.push(m);return p;};
 const op=player(),member=player(false);
 const rt=createBankRuntime(layout);let commissionCalls=0;
 rt.setEngine({getBankCommission:()=>({commissioned:true}),getDiagnostics:()=>({healthy:true,invariantHolds:true,totalCoins:0,reserveDiamonds:0}),getLedger:()=>({stalls:new Map()}),getHologramTopAccounts:()=>[],isFrozen:()=>false,commissionBank:()=>{commissionCalls++;return{ok:true};}} as any);
 function join(unit:StoragePairSpec) {
  const slots=new Map<number,any>();
  const c:any={size:54,get emptySlotsCount(){return 54-slots.size;},getItem:(n:number)=>slots.get(n),setItem:(n:number,item?:any)=>item===undefined?slots.delete(n):slots.set(n,item)};
  for(const p of [unit.a,unit.b]){const b=world.getDimension(DIM).getBlock(at(p))!;b.container=c;}
  return c;
 }
 const joinAll=()=>{const reg=readStorageRegistry(state);assert.ok(reg);return reg.units.map(join);};
 function ack(addon='landclaim',extra:any={}) {
  let fixtureHash: string | undefined;
  if (addon === 'landclaim') {
    const lastEvent = (system.sentEvents as any[] | undefined)?.slice().reverse().find((e: any) => e.id === 'economy:bank_protection');
    if (lastEvent) {
      try {
        const payload = JSON.parse(lastEvent.message);
        if (payload.zoneId === bankZoneId(state) && typeof payload.fixtureHash === 'string') {
          fixtureHash = payload.fixtureHash;
        }
      } catch (_) {}
    }
    if (!fixtureHash) {
      fixtureHash = normalizeBankFixtures(state, layout)?.fixtureHash;
    }
  }
  const defaultMessage = JSON.stringify({
    version: 1,
    zoneId: bankZoneId(state),
    addon,
    ready: true,
    ...(fixtureHash ? { fixtureHash } : {})
  });
  system.afterEvents.scriptEventReceive.trigger({
    id: 'economy:bank_protection_ack',
    sourceType: ScriptEventSource.Server,
    message: defaultMessage,
    ...extra
  });
 }
 const protectedBank=()=>{requestBankProtection(state,false,layout);ack();ack('grave');};
 const ready=()=>{beginStorageConstruction(state,pairs);joinAll();finishStorageConstruction(state);protectedBank();assert.equal(rt.commission(op,true),'ready');};
 return {state,origin,pairs,layout,at,block,op,member,rt,join,joinAll,ack,protectedBank,ready,get commissionCalls(){return commissionCalls;}};
}

describe('Bank v2 native storage construction',()=>{
 it('constructs 60 dedicated pairs, waits for both 54-slot halves, then supports repeated completion without touching stock',()=>{
  const f=fixture();assert.equal(beginStorageConstruction(f.state,f.pairs),false);assert.equal(mockHost.stats.setPermutationCalls,120);
  assert.throws(()=>finishStorageConstruction(f.state),/54-slot/);assert.equal(storageReady(f.state,f.pairs),false);
  const containers=f.joinAll();finishStorageConstruction(f.state);assert.equal(storageReady(f.state,f.pairs),true);
  assert.equal(new Set(readStorageRegistry(f.state)!.units.map(u=>u.stallId)).size,20);
  containers[59].setItem(53,{typeId:'minecraft:diamond',amount:1});
  assert.equal(beginStorageConstruction(f.state,f.pairs),true);finishStorageConstruction(f.state);
  assert.deepEqual(containers[59].getItem(53),{typeId:'minecraft:diamond',amount:1});assert.equal(mockHost.stats.setPermutationCalls,120);
 });
 for(const flaw of ['last occupied','lid blocked','floor missing','approach blocked','neighbor unloaded','neighbor chest'])it(`preflights every destination before effects: ${flaw}`,()=>{
  const f=fixture(),u=f.pairs[59];
  if(flaw==='last occupied')f.block(u.b,'minecraft:diamond_block');
  if(flaw==='lid blocked')f.block({...u.b,y:u.b.y+1},'minecraft:stone');
  if(flaw==='floor missing')f.block({...u.b,y:u.b.y-1});
  if(flaw==='approach blocked')f.block(u.approach,'minecraft:stone');
  if(flaw==='neighbor unloaded')mockHost.deleteBlock(DIM,f.at({...u.b,x:u.b.x+1}));
  if(flaw==='neighbor chest')f.block({...u.b,x:u.b.x+1},'minecraft:chest');
  const writes=mockHost.stats.dynamicPropsSet;assert.throws(()=>beginStorageConstruction(f.state,f.pairs));
  assert.equal(mockHost.stats.setPermutationCalls,0);assert.equal(mockHost.stats.dynamicPropsSet,writes);assert.equal(readStorageRegistry(),undefined);
 });
 it('validates unit counts, owner domains, pair axes, duplication and approach geometry before registry writes',()=>{
  const f=fixture();
  for(const mutate of [(p:any[])=>p.pop(),(p:any[])=>p[59].stallId='stall19',(p:any[])=>p[59].unitId=p[0].unitId,(p:any[])=>p[59].b.x+=1,(p:any[])=>p[59].facing=5,(p:any[])=>p[59].approach={...p[59].a}]){
   const pairs=structuredClone(f.pairs);mutate(pairs);assert.throws(()=>preflightStorageConstruction(f.state,pairs));assert.equal(readStorageRegistry(),undefined);
  }
  assert.equal(mockHost.stats.setPermutationCalls,0);
 });
 it('the actual generated 60-unit authoring layout satisfies strict registry identity and geometry validation',()=>{
  const f=fixture(),pairs=BANK_LAYOUT.storagePairs!;
  const reg:any={version:1,bankId:'generated-layout-check',dimension:DIM,origin:f.origin,layoutHash:computeChecksum(JSON.stringify(pairs)),phase:'BUILDING',units:pairs.map(p=>({...p,phase:'PLANNED'}))};
  reg.checksum=computeChecksum(JSON.stringify(reg));world.setDynamicProperty(REGISTRY,JSON.stringify(reg));
  assert.equal(readStorageRegistry(f.state,pairs)!.units.length,60);
 });
 it('does not adopt an interrupted or partial pair and leaves occupied halves intact',()=>{
  const f=fixture(),u=f.pairs[0];const b=world.getDimension(DIM).getBlock(f.at(u.b))!;b.setPermutation=()=>{throw new Error('write interrupted');};
  assert.throws(()=>beginStorageConstruction(f.state,f.pairs),/write interrupted/);assert.equal(readStorageRegistry(f.state)!.units[0].phase,'BUILDING');
  const writes=mockHost.stats.setPermutationCalls;
  assert.throws(()=>beginStorageConstruction(f.state,f.pairs),/Interrupted/);
  assert.throws(()=>buildSelectedStorage(f.state,f.pairs,f.pairs[1].unitId,f.at(f.pairs[1].a)),/Interrupted/);
  assert.equal(mockHost.stats.setPermutationCalls,writes);assert.equal(world.getDimension(DIM).getBlock(f.at(u.a))!.typeId,'minecraft:chest');
 });
 it('refuses new pair adoption with stock, missing second half, facing drift, or a third adjacent chest',()=>{
  const f=fixture();beginStorageConstruction(f.state,f.pairs);const containers=f.joinAll();containers[0].setItem(0,{typeId:'minecraft:diamond'});
  assert.throws(()=>finishStorageConstruction(f.state),/must be empty/);containers[0].setItem(0);finishStorageConstruction(f.state);
  const reg=readStorageRegistry(f.state)!,u=reg.units[0],b=world.getDimension(DIM).getBlock(f.at(u.b))!;
  b.container.size=27;assert.throws(()=>pairContainer(reg,u),/54-slot/);b.container.size=54;
  b.permutation=BlockPermutation.resolve('minecraft:chest',{facing_direction:3});assert.throws(()=>pairContainer(reg,u),/facing/);b.permutation=BlockPermutation.resolve('minecraft:chest',{facing_direction:2});
  f.block({...u.b,x:u.b.x+1},'minecraft:chest');assert.equal(storageReady(f.state,f.pairs),false);
  f.block({...u.b,x:u.b.x+1});f.block({...u.a,y:u.a.y+1},'minecraft:stone');assert.equal(storageReady(f.state,f.pairs),false);
 });
 it('manual relocation preserves identity and approach offset; an invalid target has no persistent effects',()=>{
  const f=fixture(),u=f.pairs[0],target=f.at({x:26,y:10,z:27});
  assert.throws(()=>buildSelectedStorage(f.state,f.pairs,u.unitId,{...target,x:target.x+.5}),/integer/);assert.equal(readStorageRegistry(),undefined);
  buildSelectedStorage(f.state,f.pairs,u.unitId,target);const reg=readStorageRegistry(f.state,f.pairs)!;const moved=reg.units[0];
  assert.deepEqual(moved.a,{x:26,y:10,z:27});assert.deepEqual(moved.approach,{x:26,y:10,z:26});assert.equal(moved.stallId,u.stallId);
  f.join(moved);finishStorageConstruction(f.state,u.unitId);
  const before=world.getDynamicProperty(REGISTRY);const writes=mockHost.stats.setPermutationCalls;
  assert.throws(()=>buildSelectedStorage(f.state,f.pairs,u.unitId,target),/already linked/);
  assert.equal(world.getDynamicProperty(REGISTRY),before);assert.equal(mockHost.stats.setPermutationCalls,writes);
  assert.throws(()=>finishStorageConstruction(f.state,'missing'),/Unknown storage unit/);
 });
 it('fails closed on corrupt checksum, changed layout identity or bank location, and impossible readiness',()=>{
  const f=fixture();beginStorageConstruction(f.state,f.pairs);f.joinAll();finishStorageConstruction(f.state);
  const original=world.getDynamicProperty(REGISTRY) as string;
  assert.throws(()=>readStorageRegistry({...f.state,origin:{...f.origin,x:f.origin.x+1}}),/location mismatch/);
  const layout=structuredClone(f.pairs);layout[0].stallId='different';layout[1].stallId='different';layout[2].stallId='different';assert.throws(()=>readStorageRegistry(f.state,layout),/layout version mismatch/);
  let reg=JSON.parse(original);reg.units[0].a.x+=1;world.setDynamicProperty(REGISTRY,JSON.stringify(reg));assert.throws(()=>readStorageRegistry(f.state),/checksum/);
  reg=JSON.parse(original);reg.units[0].phase='PLANNED';delete reg.checksum;reg.checksum=computeChecksum(JSON.stringify(reg));world.setDynamicProperty(REGISTRY,JSON.stringify(reg));assert.throws(()=>readStorageRegistry(f.state),/readiness phases/);
  assert.equal(storageReady(f.state,f.pairs),false);
 });
});

describe('Bank v2 protection and commissioning',()=>{
 it('requires both current server-only acknowledgements and revokes readiness immediately on a negative acknowledgement',()=>{
  const f=fixture();f.ack();f.ack('grave');assert.equal(bankProtectionReady(f.state),false);
  requestBankProtection(f.state);
  f.ack('landclaim',{sourceType:ScriptEventSource.Entity});f.ack('grave',{sourceEntity:{id:'spoof'}});assert.equal(bankProtectionReady(f.state),false);
  f.ack();assert.equal(bankProtectionReady(f.state),false);f.ack('grave');assert.equal(bankProtectionReady(f.state),true);
  f.ack('grave',{message:JSON.stringify({version:1,zoneId:bankZoneId(f.state),addon:'grave',ready:false})});assert.equal(bankProtectionReady(f.state),false);
  f.ack('grave');const now=Date.now;Date.now=()=>now()+90001;try{assert.equal(bankProtectionReady(f.state),false);}finally{Date.now=now;}
 });
 it('does not write storage or request a claim when any retail or storage preflight fails',()=>{
  const f=fixture();f.block(f.layout.shulkers[19],'minecraft:diamond_block');
  assert.throws(()=>f.rt.commission(f.op,true),/obstructed/);assert.equal(mockHost.stats.setPermutationCalls,0);assert.equal(system.sentEvents.length,0);
  f.block(f.layout.shulkers[19]);f.block({...f.pairs[59].b,y:f.pairs[59].b.y+1},'minecraft:stone');
  assert.throws(()=>f.rt.commission(f.op,true));assert.equal(mockHost.stats.setPermutationCalls,0);assert.equal(system.sentEvents.length,0);
 });
 it('requires verified protection and manually prepared storage without building chests during commissioning',()=>{
  const f=fixture();assert.equal(f.rt.commission(f.op,true),'preparing');assert.equal(mockHost.stats.setPermutationCalls,0);assert.equal(f.commissionCalls,0);
  f.ack();f.ack('grave');system._flushTimeouts();
  assert.equal(mockHost.stats.setPermutationCalls,20); // retail fixtures only, no chest placement
  assert.equal(readStorageRegistry(f.state),undefined);assert.equal(f.commissionCalls,0);
  assert.notEqual(world.getDynamicProperty('bedrock_econ:commissioned'),true);
  assert.throws(()=>f.rt.commission(f.op,true),/Place and link/);
  // The fixture prepares native storage independently; commission only validates it.
  beginStorageConstruction(f.state,f.pairs);f.joinAll();finishStorageConstruction(f.state);
  const writes=mockHost.stats.setPermutationCalls;
  assert.equal(f.rt.commission(f.op,true),'ready');assert.equal(f.commissionCalls,1);
  assert.equal(mockHost.stats.setPermutationCalls,writes);assert.equal(world.getDynamicProperty('bedrock_econ:commissioned'),true);
 });
 it('refuses preexisting extraction mechanisms, including hopper minecarts and rails',()=>{
  for(const type of ['minecraft:hopper','minecraft:piston','minecraft:rail','minecraft:hopper_minecart']){
   const f=fixture();if(type.endsWith('minecart'))world.getDimension(DIM).spawnEntity(type,f.at({x:0,y:1,z:0}));else f.block({x:0,y:1,z:0},type);
   assert.throws(()=>f.rt.commission(f.op,true),/Remove extraction/);assert.equal(mockHost.stats.setPermutationCalls,0);assert.equal(system.sentEvents.length,0);
  }
 });
 it('requires source structure anchors and all twenty stalls before manual registration',()=>{
  const f=fixture();world.setDynamicProperty('bedrock_econ:bank_state',undefined);
  f.block(f.layout.registrationAnchors![7]);assert.throws(()=>f.rt.register(f.op,f.state.cx,f.origin.y,f.state.cz),/anchor missing/);assert.equal(f.rt.getState(),undefined);
  f.block(f.layout.registrationAnchors![7],f.layout.registrationAnchors![7].typeId);
  f.rt.register(f.op,f.state.cx,f.origin.y,f.state.cz);assert.deepEqual(f.rt.getState(),{...f.state,structureHash:f.layout.structureHash});assert.equal(mockHost.stats.setPermutationCalls,0);
 });
 it('physical teller collection is restricted to eight blocks in 3D, public floor, correct dimension and healthy storage',()=>{
  const f=fixture();f.ready();const teller=world.getDimension(DIM).spawnEntity('economy:teller',f.at({x:16,y:1,z:18}));teller.addTag('economy:bank');
  assert.equal(f.rt.canUseTeller(f.member),true);
  f.member.location=f.at({x:24,y:1,z:18});assert.equal(f.rt.canUseTeller(f.member),true);
  f.member.location=f.at({x:24,y:2,z:18});assert.equal(f.rt.canUseTeller(f.member),false);
  f.member.location=f.at({x:16,y:6,z:18});assert.equal(f.rt.canUseTeller(f.member),false);
  f.member.location=f.at({x:16,y:1,z:18});f.member.dimension=world.getDimension('minecraft:nether');assert.equal(f.rt.canUseTeller(f.member),false);
  f.member.dimension=world.getDimension(DIM);f.rt.setMaintenance(f.op,true);assert.equal(f.rt.canUseTeller(f.member),false);f.rt.setMaintenance(f.op,false);
  mockHost.deleteBlock(DIM,f.at(f.pairs[59].b));assert.equal(f.rt.canUseTeller(f.member),false);
 });
 it('denies both chest halves immediately, returns non-operators upstairs next tick, and permits operator inspection and edits without maintenance',()=>{
  const f=fixture();f.ready();f.rt.installProtection();const u=f.pairs[0];
  for(const point of [u.a,u.b])for(const player of [f.member,f.op]){
   const event={cancel:false,player,block:world.getDimension(DIM).getBlock(f.at(point))};world.beforeEvents.playerInteractWithBlock.trigger(event);assert.equal(event.cancel,player===f.member);
  }
  f.member.location=f.at(u.a);mockHost.players=[f.member,f.op];system._tick();assert.deepEqual(f.member.location,f.at({x:16.5,y:2,z:15.5}));
  f.rt.setMaintenance(f.op,true);const block=world.getDimension(DIM).getBlock(f.at(u.b));
  const inspect={cancel:false,player:f.op,block};world.beforeEvents.playerInteractWithBlock.trigger(inspect);assert.equal(inspect.cancel,false);
  const destroy={cancel:false,player:f.op,block};world.beforeEvents.playerBreakBlock.trigger(destroy);assert.equal(destroy.cancel,false);
  const raw=world.getDynamicProperty(REGISTRY);world.setDynamicProperty(REGISTRY,'corrupt');const invalid={cancel:false,player:f.op,block};world.beforeEvents.playerBreakBlock.trigger(invalid);assert.equal(invalid.cancel,false);world.setDynamicProperty(REGISTRY,raw);
 });
 it('allows operator block placement while retaining member and item-interaction restrictions',()=>{
  const f=fixture();f.ready();f.rt.installProtection();f.rt.setMaintenance(f.op,true);
  const block=f.block({x:-10,y:1,z:10},'minecraft:stone');
  const rail={cancel:false,player:f.op,block,face:'Up',permutationToPlace:BlockPermutation.resolve('minecraft:rail')};
  world.beforeEvents.playerPlaceBlock.trigger(rail);assert.equal(rail.cancel,false);
  const memberRail={...rail,cancel:false,player:f.member};world.beforeEvents.playerPlaceBlock.trigger(memberRail);assert.equal(memberRail.cancel,true);
  const cart={cancel:false,player:f.op,block,itemStack:{typeId:'minecraft:hopper_minecart'}};
  world.beforeEvents.playerInteractWithBlock.trigger(cart);assert.equal(cart.cancel,true);
  const memberCart={...cart,cancel:false,player:f.member};world.beforeEvents.playerInteractWithBlock.trigger(memberCart);assert.equal(memberCart.cancel,true);
 });
 it('a blocked safe landing closes trading without teleporting the visitor into a solid block',()=>{
  const f=fixture();f.ready();f.rt.installProtection();f.member.location=f.at(f.pairs[0].a);mockHost.players=[f.member];f.block({x:16,y:2,z:15},'minecraft:stone');const prior={...f.member.location};
  system._tick();assert.deepEqual(f.member.location,prior);assert.equal(f.rt.isMaintenance(),true);assert.equal(f.rt.canMutate(f.member),false);
 });
 it('accepts uneven ground above the operator and still rejects new blocks intruding into the bank volume',()=>{
  const f=fixture();
  world.setDynamicProperty('bedrock_econ:bank_state',undefined);
  world.setDynamicProperty('bedrock_econ:commissioned',undefined);
  const dim=f.op.dimension;
  const original=dim.getTopmostBlock;
  let obstruction=false;
  dim.getTopmostBlock=(p:{x:number;z:number})=>({location:{...p,y:obstruction?90:((p.x+p.z)%2?80:64)},isLiquid:false,typeId:'minecraft:stone'} as any);
  try {
   f.op.location.y=65;
   const preview=f.rt.previewPlacement(f.op,f.state.cx,f.state.cz);
   assert.equal(preview.groundY,81,'Use highest terrain without demanding a flat surface or player height match');
   assert.equal(world.getDynamicProperty('bedrock_econ:bank_state'),undefined,'Preview must not place/register anything');
   obstruction=true;
   assert.throws(()=>f.rt.place(f.op,preview),/Fresh placement survey failed: Occupied bank volume/);
   assert.equal(world.getDynamicProperty('bedrock_econ:bank_state'),undefined);
  } finally {dim.getTopmostBlock=original;}
 });
 it('v2 placement and preview succeeds on solid underground terrain without vault requirement, while v1 layout retains underground vault obstruction rejection',()=>{
  const f=fixture();
  world.setDynamicProperty('bedrock_econ:bank_state',undefined);
  world.setDynamicProperty('bedrock_econ:commissioned',undefined);
  const originX=f.state.cx-f.layout.centroidOffset.x;
  const originZ=f.state.cz-f.layout.centroidOffset.z;
  const groundY=65;
  for(let i=0;i<80;i++){
   const vx=originX+1+(i%16)*2,vy=groundY-3,vz=originZ+1+Math.floor(i/16)*2;
   mockHost.setBlock(DIM,{x:vx,y:vy,z:vz},'minecraft:stone');
  }
  f.op.location={x:f.state.cx,y:groundY,z:f.state.cz};
  for(const y of [10,20])for(let x=0;x<33;x++)for(let z=0;z<37;z++){
   mockHost.setBlock(DIM,{x:originX+x,y:groundY+y-1,z:originZ+z},'minecraft:stone');
   mockHost.setBlock(DIM,{x:originX+x,y:groundY+y,z:originZ+z},'minecraft:air');
   mockHost.setBlock(DIM,{x:originX+x,y:groundY+y+1,z:originZ+z},'minecraft:air');
  }
  for(const a of f.layout.registrationAnchors!)mockHost.setBlock(DIM,{x:originX+a.x,y:groundY+a.y,z:originZ+a.z},a.typeId);
  for(const s of f.layout.shulkers)mockHost.setBlock(DIM,{x:originX+s.x,y:groundY+s.y,z:originZ+s.z},'minecraft:air');

  const v1Layout:BankLayoutConfig={...f.layout,layoutVersion:1};
  const v1Runtime=createBankRuntime(v1Layout);
  assert.throws(
   ()=>v1Runtime.previewPlacement(f.op,f.state.cx,f.state.cz),
   /Footprint survey rejected: Vault volume obstructed by minecraft:stone.*Manual vault preparation required/
  );

  const preview=f.rt.previewPlacement(f.op,f.state.cx,f.state.cz);
  assert.equal(preview.groundY,groundY);
  assert.deepEqual(preview.origin,{x:originX,y:groundY,z:originZ});
  assert.ok(preview.token.startsWith('prev_'));

  assert.throws(()=>f.rt.previewPlacement(f.member,f.state.cx,f.state.cz),/Operator permission required/);
  const netherPlayer={...f.op,dimension:world.getDimension('minecraft:nether')};
  assert.throws(()=>f.rt.previewPlacement(netherPlayer as any,f.state.cx,f.state.cz),/minecraft:overworld/);
  mockHost.setBlock(DIM,{x:originX,y:64,z:originZ},'minecraft:water');
  assert.throws(()=>f.rt.previewPlacement(f.op,f.state.cx,f.state.cz),/liquid/i);
  mockHost.setBlock(DIM,{x:originX,y:64,z:originZ},'minecraft:grass_block');
  assert.throws(()=>f.rt.place(f.op,{...preview,token:'invalid_token'}),/Placement token invalid or expired/);

  f.rt.place(f.op,preview);
  const registered=f.rt.getState();
  assert.ok(registered);
  assert.equal(registered.cx,f.state.cx);
  assert.equal(registered.cz,f.state.cz);
  assert.equal(registered.origin.y,groundY);
  assert.equal(registered.dimension,DIM);
 });
});


it('the current bank template cannot commission through the legacy60pair builder before40bay verification',()=>{
 const f=fixture(),runtime=createBankRuntime({...f.layout,structureHash:BANK_SETUP_TEMPLATE_SHA256});runtime.setEngine({getBankCommission:()=>null} as any);
 const writes=mockHost.stats.setPermutationCalls;assert.throws(()=>runtime.commission(f.op,true),/Finish Bank Setup/);assert.equal(mockHost.stats.setPermutationCalls,writes);assert.equal(readStorageRegistry(f.state),undefined);
});

it('members cannot edit registered request pairs or linked shelves; trusted operators may edit furniture',()=>{
 const f=fixture();f.op.addTag('economy:bank_demolition');f.rt.installProtection();
 const a=f.at({x:25,y:15,z:24}),b={...a,x:a.x+1};mockHost.setBlock(DIM,a,'minecraft:chest');mockHost.setBlock(DIM,b,'minecraft:chest');
 const registry={version:1,bankId:`bank_${computeChecksum(JSON.stringify({dimension:f.state.dimension,origin:f.state.origin}))}`,dimension:DIM,revision:1,phase:'BUILDING',columns:[{columnId:'request_column',stallId:'request_stall',units:[{unitId:'registered_job',role:'job',a,b,facing:2}]}]};world.setDynamicProperty('economy:column_setup',JSON.stringify(registry));
 const chest={player:f.member,block:world.getDimension(DIM).getBlock(a),cancel:false};world.beforeEvents.playerBreakBlock.trigger(chest);assert.equal(chest.cancel,true,'Request storage remains protected even when empty');
 const current={...f.state,structureHash:BANK_SETUP_TEMPLATE_SHA256};world.setDynamicProperty('bedrock_econ:bank_state',JSON.stringify(current));world.setDynamicProperty('economy:column_setup',undefined);
 const slot=storefrontSlots(current)[0],bay=BANK_SETUP_BAYS[0];mockHost.setBlock(DIM,slot.counter,'economy:market_stall');mockHost.setBlock(DIM,slot.shelf,'minecraft:birch_shelf');
 world.setDynamicProperty('economy:storefront_registry',JSON.stringify({version:1,bankSignature:computeChecksum(JSON.stringify([current.dimension,current.origin,current.structureHash])),revision:2,bindings:[{bayNumber:1,stallId:bay.stallId,columnId:'column_1',slotId:slot.slotId,revision:1,linkedBy:'operator',linkedAt:1000}]}));
 for(const position of [slot.counter,slot.shelf]){const event={player:f.member,block:world.getDimension(DIM).getBlock(position),cancel:false};world.beforeEvents.playerBreakBlock.trigger(event);assert.equal(event.cancel,true,'Linked display is protected without relying on an unavailable shelf inventory API');}
 const chair=f.at({x:15,y:1,z:17});mockHost.setBlock(DIM,chair,'minecraft:birch_stairs');const ordinary={player:f.op,block:world.getDimension(DIM).getBlock(chair),cancel:false};world.beforeEvents.playerBreakBlock.trigger(ordinary);assert.equal(ordinary.cancel,false,'The separate tagged-operator furniture permission remains available');
});

it('active shelf workspace blocks member edits while permitting explicit trusted operator block edits',()=>{
 const f=fixture();f.ready();world.setDynamicProperty('bedrock_econ:maintenance_mode',true);f.op.addTag('economy:bank_demolition');f.rt.installProtection();
 const current={...f.state,structureHash:BANK_SETUP_TEMPLATE_SHA256};world.setDynamicProperty('bedrock_econ:bank_state',JSON.stringify(current));const registry=readStorageRegistry(current,f.pairs)!;
 const store=new WorldStoragePort(),key=`shelf_workspace_${registry.bankId}`;store.saveShard(key,JSON.stringify({bankId:registry.bankId,stallId:'stall1',nonce:'held-native-transfer'}));
 for(const player of [f.member,f.op])for(const rel of [SHELF_WORKSPACE.shelf,SHELF_WORKSPACE.input,{...SHELF_WORKSPACE.shelf,y:SHELF_WORKSPACE.shelf.y-1}]){
  const p=f.at(rel);mockHost.setBlock(DIM,p,'minecraft:birch_shelf');const block=world.getDimension(DIM).getBlock(p)!;
  const broken={player,block,cancel:false};world.beforeEvents.playerBreakBlock.trigger(broken);assert.equal(broken.cancel,player===f.member);
  const below={...p,y:p.y-1};mockHost.setBlock(DIM,below,'minecraft:stone');const placed={player,block:world.getDimension(DIM).getBlock(below),face:'Up',permutationToPlace:BlockPermutation.resolve('minecraft:stone'),cancel:false};world.beforeEvents.playerPlaceBlock.trigger(placed);assert.equal(placed.cancel,player===f.member);
 }
});
