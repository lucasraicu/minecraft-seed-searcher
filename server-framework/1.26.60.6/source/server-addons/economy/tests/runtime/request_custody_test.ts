import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Container,ItemStack} from '@minecraft/server';
import {NativeRequestCustody} from '../../src/runtime/request_custody.js';
import type {SpecialRequest} from '../../src/core/special_requests_engine.js';
import type {PlayerServices} from '../../src/core/player_services.js';
function fixture(count=80){
 const source=new Container(36),chest=new Container(54),poster=new Container(36);
 source.setItem(0,new ItemStack('minecraft:carrot',64));source.setItem(1,new ItemStack('minecraft:carrot',64));
 const job:SpecialRequest={id:'request:alice:1',poster:'alice',reward:20,item:{typeId:'minecraft:carrot',count},createdAt:1000,expiresAt:259201000,revision:1,status:'OPEN',rewardState:'FUNDED'};
 const jobs:SpecialRequest[]=[];
 const port=new NativeRequestCustody({} as PlayerServices,()=>jobs,account=>account==='bob'?source:poster,()=>chest);
 return {source,chest,poster,job,jobs,port};
}
test('native request plan transfers the full exact quantity and collects only its recorded slots',()=>{
 const f=fixture(),plan=f.port.prepareFulfillment(f.job,'bob');
 assert.equal(f.source.getItem(0)!.amount,64);assert.equal(f.chest.emptySlotsCount,54);
 assert.equal(plan.execute(),'COMPLETE');assert.equal(f.source.getItem(0),undefined);assert.equal(f.source.getItem(1)!.amount,48);
 assert.equal(f.chest.getItem(0)!.amount,64);assert.equal(f.chest.getItem(1)!.amount,16);
 f.chest.setItem(4,new ItemStack('minecraft:diamond',1));
 const completed={...f.job,manifest:plan.manifest,status:'COMPLETE' as const,rewardState:'PAID' as const,fulfiller:'bob'};
 const collection=f.port.prepareCollection(completed);assert.equal(collection.execute(),'COMPLETE');
 assert.equal(f.poster.getItem(0)!.amount,64);assert.equal(f.poster.getItem(1)!.amount,16);assert.equal(f.chest.getItem(4)!.typeId,'minecraft:diamond');
});
test('shortages and full request storage reject before any item write',()=>{
 const f=fixture(129);assert.throws(()=>f.port.prepareFulfillment(f.job,'bob'),/short by 1/);assert.equal(f.source.getItem(0)!.amount,64);
 f.job.item.count=80;for(let i=0;i<54;i++)f.chest.setItem(i,new ItemStack('minecraft:stone',64));
 assert.throws(()=>f.port.prepareFulfillment(f.job,'bob'),/chest is full/);assert.equal(f.source.getItem(0)!.amount,64);
});
test('full player inventory blocks entire collection and preserves the stored delivery',()=>{
 const f=fixture(),plan=f.port.prepareFulfillment(f.job,'bob');plan.execute();
 for(let i=0;i<36;i++)f.poster.setItem(i,new ItemStack('minecraft:stone',64));
 assert.throws(()=>f.port.prepareCollection({...f.job,manifest:plan.manifest}),/entire delivery/);assert.equal(f.chest.getItem(0)!.amount,64);
});
test('an item change after preparation reports no effect and writes nothing',()=>{
 const f=fixture(),plan=f.port.prepareFulfillment(f.job,'bob');f.source.setItem(0,new ItemStack('minecraft:potato',64));
 assert.equal(plan.execute(),'NO_EFFECT');assert.equal(f.chest.emptySlotsCount,54);assert.equal(f.source.getItem(1)!.amount,64);
});
test('a failed destination write propagates uncertainty after source mutation',()=>{
 const f=fixture(),plan=f.port.prepareFulfillment(f.job,'bob');(f.chest as any).throwOnSet.set(0,'native write failed');
 assert.throws(()=>plan.execute(),/native write failed/);assert.equal(f.source.getItem(0),undefined);assert.equal(f.chest.getItem(0),undefined);
});
test('ordinary matching excludes renamed stacks and stored manifests cannot belong to another request',()=>{
 const f=fixture(128),named=f.source.getItem(0)!;named.nameTag='Special carrots';f.source.setItem(0,named);
 assert.throws(()=>f.port.prepareFulfillment(f.job,'bob'),/short by 64/);
 assert.throws(()=>f.port.prepareCollection({...f.job,manifest:JSON.stringify({version:1,requestId:'someone_else',storage:[{slot:0,fingerprint:'fake'}]})}),/Invalid/);
});
test('fulfillment packs ordinary fragments into the fewest newly owned storage slots',()=>{
 const f=fixture();f.source.setItem(0,new ItemStack('minecraft:carrot',40));f.source.setItem(1,new ItemStack('minecraft:carrot',40));
 const plan=f.port.prepareFulfillment(f.job,'bob');assert.equal(plan.execute(),'COMPLETE');
 assert.equal(f.chest.getItem(0)!.amount,64);assert.equal(f.chest.getItem(1)!.amount,16);assert.equal(f.chest.emptySlotsCount,52);
 assert.equal(f.source.getItem(0),undefined);assert.equal(f.source.getItem(1),undefined);
});
test('collection succeeds with zero empty inventory slots when matching stacks have enough space',()=>{
 const f=fixture(16),delivery=f.port.prepareFulfillment(f.job,'bob');assert.equal(delivery.execute(),'COMPLETE');
 for(let i=0;i<36;i++)f.poster.setItem(i,new ItemStack('minecraft:carrot',63));
 const collection=f.port.prepareCollection({...f.job,manifest:delivery.manifest});assert.equal(collection.execute(),'COMPLETE');
 assert.equal(f.poster.emptySlotsCount,0);assert.equal(f.chest.emptySlotsCount,54);
 assert.equal(Array.from({length:36},(_,i)=>f.poster.getItem(i)!.amount).reduce((sum,n)=>sum+n,0),36*63+16);
});
