import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,createMockPlatform,MockPlayer,TextPrimitive,PlayerPermissionLevel} from './mock_minecraft.js';
import {BankBayLabelController} from '../../src/gameplay/bank_bay_labels.js';
import {BANK_SETUP_BAYS,BANK_SETUP_TEMPLATE_SHA256} from '../../src/runtime/bank_setup_layout.js';
import {computeChecksum} from '../../src/core/storage.js';
import {storefrontSlots} from '../../src/runtime/storefronts.js';

/**
 * Performance fix 5: the 40-tick label pass reads the storage registry only when a staff or public label
 * viewer is inside the Bank. Empty and viewerless towns clear labels without a registry load; an empty
 * town also skips the Bank state read. Labels return as soon as a viewer arrives.
 */
function fixture(){
 const {platform}=createMockPlatform();
 const bank={...platform.bank.getState()!,dimension:'minecraft:overworld',origin:{x:0,y:60,z:0},
  bounds:{min:{x:0,y:56,z:0},max:{x:34,y:92,z:36}},structureHash:BANK_SETUP_TEMPLATE_SHA256};
 const counts={registry:0,state:0};let registryPhase:string='READY',corrupt=false;
 platform.bank.getState=()=>{counts.state++;return bank;};
 platform.services={registry:()=>{counts.registry++;if(corrupt)throw Error('Storage registry checksum mismatch');return {phase:registryPhase};},ownership:()=>[]} as any;
 const ledger={generation:1,stalls:new Map(),lots:new Map()};
 platform.engine.getLedger=()=>ledger as any;
 const slot=storefrontSlots(bank)[0],stallId=BANK_SETUP_BAYS[0].stallId;
 const key='economy:storefront_registry',saved=world.getDynamicProperty(key);
 const shapes:TextPrimitive[]=[],get=(world as any).getDimension,manager=(world as any).primitiveShapesManager;
 const same=(p:{x:number;y:number;z:number},q:{x:number;y:number;z:number})=>p.x===q.x&&p.y===q.y&&p.z===q.z;
 (world as any).getDimension=()=>({id:bank.dimension,getBlock:(p:{x:number;y:number;z:number})=>{
  if(same(p,slot.counter))return {typeId:'economy:market_stall'};
  if(same(p,slot.shelf))return {typeId:'minecraft:birch_shelf',permutation:{getState:()=>slot.facing}};
  return p.y===bank.origin.y?{isSolid:true}:{isAir:true};}});
 (world as any).primitiveShapesManager={addText:(shape:TextPrimitive)=>shapes.push(shape)};
 world.setDynamicProperty(key,JSON.stringify({version:1,bankSignature:computeChecksum(JSON.stringify([bank.dimension,bank.origin,bank.structureHash])),
  revision:2,bindings:[{bayNumber:1,stallId,columnId:'column_1',slotId:slot.slotId,revision:1,linkedBy:'operator',linkedAt:1000}]}));
 const customer=new MockPlayer('label-customer','Customer');customer.playerPermissionLevel=PlayerPermissionLevel.Member;
 const outside=new MockPlayer('label-outsider','Outsider');outside.location={x:200,y:64,z:200};
 const controller=new BankBayLabelController();
 return {platform,bank,slot,counts,shapes,controller,customer,outside,
  live:()=>shapes.filter(s=>!s.removed),
  setRegistry:(o:{phase?:string;corrupt?:boolean})=>{if(o.phase)registryPhase=o.phase;if(o.corrupt!==undefined)corrupt=o.corrupt;},
  restore:()=>{controller.clear();world.setDynamicProperty(key,saved);(world as any).getDimension=get;(world as any).primitiveShapesManager=manager;}};
}

test('empty town: no registry load and no Bank state read; viewerless town: no registry load',()=>{
 const f=fixture();
 try{
  for(let i=0;i<10;i++)f.controller.refresh(f.platform,[]);
  assert.deepEqual(f.counts,{registry:0,state:0});
  const gone=new MockPlayer('gone','Gone');gone.isValid=false;f.controller.refresh(f.platform,[gone as any]);
  assert.deepEqual(f.counts,{registry:0,state:0});
  for(let i=0;i<10;i++)f.controller.refresh(f.platform,[f.outside as any]);
  assert.equal(f.counts.registry,0,'a player outside the Bank never triggers the registry load');
  assert.equal(f.shapes.length,0);
 }finally{f.restore();}
});

test('labels return when a viewer arrives and clear after departure',()=>{
 const f=fixture();
 try{
  f.controller.refresh(f.platform,[f.outside as any]);assert.equal(f.counts.registry,0);
  f.customer.location={...f.slot.approach};
  f.controller.refresh(f.platform,[f.outside as any,f.customer as any]);
  assert.equal(f.counts.registry,1);assert.equal(f.live().length,1);
  assert.equal(f.live()[0].text,'Stall 01');assert.deepEqual(f.live()[0].visibleTo,[f.customer]);
  f.customer.location={x:200,y:64,z:200};
  f.controller.refresh(f.platform,[f.outside as any,f.customer as any]);
  assert.equal(f.live().length,0,'departure clears the label');assert.equal(f.counts.registry,1);
  f.customer.location={...f.slot.approach};f.controller.refresh(f.platform,[f.customer as any]);
  assert.equal(f.live().length,1);assert.equal(f.counts.registry,2);
  f.controller.refresh(f.platform,[]);assert.equal(f.live().length,0,'last player leaving clears every label');
 }finally{f.restore();}
});

test('corrupt or unready registry with a viewer present still clears and reports, as before',()=>{
 const f=fixture();
 try{
  f.customer.location={...f.slot.approach};
  f.controller.refresh(f.platform,[f.customer as any]);assert.equal(f.live().length,1);
  f.setRegistry({corrupt:true});
  assert.throws(()=>f.controller.refresh(f.platform,[f.customer as any]),/checksum mismatch/,'error still reaches the interval handler, which clears and warns');
  f.controller.clear();assert.equal(f.live().length,0);
  f.setRegistry({corrupt:false,phase:'MIGRATING'});f.controller.refresh(f.platform,[f.customer as any]);assert.equal(f.live().length,0);
  f.setRegistry({phase:'READY'});f.controller.refresh(f.platform,[f.customer as any]);assert.equal(f.live().length,1,'labels recover');
 }finally{f.restore();}
});

test('labels cleared while the town is empty are recreated, not reused, when a viewer returns',()=>{
 const f=fixture();
 try{
  f.customer.location={...f.slot.approach};f.controller.refresh(f.platform,[f.customer as any]);
  const first=f.live()[0];
  f.controller.refresh(f.platform,[]);assert.equal(first.removed,true);
  f.controller.refresh(f.platform,[f.customer as any]);assert.equal(f.live().length,1);assert.notEqual(f.live()[0],first);
 }finally{f.restore();}
});
