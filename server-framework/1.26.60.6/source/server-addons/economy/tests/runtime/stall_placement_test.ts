import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore native runner fixture
import {world,mockControl} from '@minecraft/server';
import {fixture} from './bank_setup_fixture.js';
import {finishBankSetup} from '../../src/runtime/bank_setup.js';
import {StallPlacement} from '../../src/runtime/stall_placement.js';
import {storefrontBindings,storefrontSlots,bindStorefront,storefrontLabel} from '../../src/runtime/storefronts.js';

beforeEach(()=>mockControl.reset());
async function bank(){
 const f=fixture();await finishBankSetup(f.state,f.port);
 for(const id of ['alice','bob']){
  f.inventory.getOrCreateInventory(id).diamonds=5;assert.equal(f.engine.deposit(id,5).ok,true);assert.equal(f.engine.activateBankCard(id).ok,true);
 }
 const slots=storefrontSlots(f.state),shop=slots[22];
 for(const s of slots)for(const point of [s.counter,s.approach]){
  f.at({...point,y:point.y-1}).typeId='minecraft:stone';
  for(const cell of [s.counter,s.shelf]){const block=f.at(cell);block.setType=(type:string)=>{block.typeId=type;};}
 }
 f.dim.getEntities=()=>[];
 const platform={isNativeSelfServeQualified:()=>true,services:f.services,engine:f.engine,bank:{isMaintenance:()=>false,getState:()=>f.state,refreshDisplays(){}},canRelinkStorefront:()=>true};
 f.engine.getBankCommission=()=>({commissioned:true}) as any;
 const placement=()=>new StallPlacement(platform as any,()=>{});
 return {...f,shop,platform,placement,player:{name:'Alice'} as any};
}
test('self-serve builds the selected numbered shelf, debits once, and preserves the paid column on release and free reopen',async()=>{
 const f=await bank(),p=f.placement(),coins=f.engine.getAccount('alice')!.coins,positions=p.positions(f.state,'alice'),spot=positions[22];
 assert.equal(positions.length,40);assert.equal(storefrontLabel(spot.slot.slotId),'Stall 23 · Island A');
 p.build(f.player,'alice',f.state,spot,10,()=>{});
 const link=storefrontBindings(f.state)[0],stall=f.engine.getLedger().stalls.get(link.stallId)!;
 assert.equal(stall.displayName,'Alice');assert.equal(stall.ownerAccountId,'alice');assert.equal(link.bayNumber,1);
 assert.equal(f.at(f.shop.counter).typeId,'economy:market_stall');assert.equal(f.at(f.shop.shelf).permutation.getState('minecraft:cardinal_direction'),f.shop.facing);
 assert.equal(f.engine.getAccount('alice')!.coins,coins-10);assert.equal(p.positions(f.state,'alice').length,0);
 assert.throws(()=>p.build({name:'Bob'} as any,'bob',f.state,spot,10,()=>{}),/taken/);assert.equal(f.engine.getAccount('bob')!.coins,coins);
 f.placement().reconcile(f.state);assert.equal(f.engine.getAccount('alice')!.coins,coins-10);
 assert.ok(f.engine.abandonStall('alice',stall.stallId).ok);f.placement().reconcile(f.state);
 assert.equal(f.at(f.shop.shelf).typeId,'minecraft:air');assert.equal(f.at(f.shop.counter).typeId,'minecraft:air');
 p.build(f.player,'alice',f.state,p.positions(f.state,'alice')[0],0,()=>{});
 assert.equal(f.engine.getAccount('alice')!.coins,coins-10);assert.equal(storefrontBindings(f.state)[0].bayNumber,link.bayNumber);
});
test('placement rollback and restart preserve coins and foreign blocks at each physical boundary',async()=>{
 const f=await bank(),p=f.placement(),spot=p.positions(f.state,'alice')[22],coins=f.engine.getAccount('alice')!.coins;
 const shelf=f.at(f.shop.shelf),place=shelf.setPermutation;
 shelf.setPermutation=()=>{throw Error('interrupted between blocks');};
 assert.throws(()=>p.build(f.player,'alice',f.state,spot,10,()=>{}),/interrupted/);
 shelf.setPermutation=place;
 assert.equal(f.at(f.shop.counter).typeId,'minecraft:air');assert.equal(storefrontBindings(f.state).length,0);
 const buy=f.services.enable.bind(f.services);f.services.enable=()=>{throw Error('charge failed');};
 assert.throws(()=>p.build(f.player,'alice',f.state,spot,10,()=>{}),/charge failed/);
 f.placement().reconcile(f.state);
 assert.equal(f.engine.getAccount('alice')!.coins,coins);assert.equal(f.at(f.shop.counter).typeId,'minecraft:air');assert.equal(storefrontBindings(f.state).length,0);
 f.services.enable=buy;f.dim.getEntities=()=>[{}];
 assert.throws(()=>p.build(f.player,'alice',f.state,spot,10,()=>{}),/Step clear/);f.dim.getEntities=()=>[];
 f.at(f.shop.counter).typeId='minecraft:barrel';
 assert.throws(()=>p.build(f.player,'alice',f.state,spot,10,()=>{}),/taken/);assert.equal(f.at(f.shop.counter).typeId,'minecraft:barrel');
});
test('after an accepted payment, interrupted publication restores the shop and foreclosure removes only a self-built shelf',async()=>{
 const f=await bank(),spot=f.placement().positions(f.state,'alice')[22],coins=f.engine.getAccount('alice')!.coins;
 const p=new StallPlacement(f.platform as any,()=>{throw Error('interrupted after charge');});
 assert.throws(()=>p.build(f.player,'alice',f.state,spot,10,()=>{}),/stall was purchased/);
 f.placement().reconcile(f.state);f.placement().reconcile(f.state);
 assert.equal(f.engine.getAccount('alice')!.coins,coins-10);const link=storefrontBindings(f.state)[0];
 assert.ok(f.engine.forecloseStall('op',link.stallId,'closed').ok);
 f.platform.canRelinkStorefront=()=>false;
 assert.throws(()=>f.placement().reconcile(f.state),/display stock/);assert.equal(f.at(spot.slot.shelf).typeId,'minecraft:birch_shelf');
 f.platform.canRelinkStorefront=()=>true;f.placement().reconcile(f.state);
 assert.equal(storefrontBindings(f.state).length,0);assert.equal(f.at(spot.slot.counter).typeId,'minecraft:air');
});
test('a commissioned operator-built free storefront keeps its blocks and mapping across purchase and release',async()=>{
 const f=await bank(),s=f.shop;f.at(s.counter).typeId='economy:market_stall';f.at(s.shelf).typeId='minecraft:birch_shelf';f.at(s.shelf).permutation={getState:()=>s.facing};
 const legacy=bindStorefront(f.state,{bayNumber:7,slotId:s.slotId,expectedRevision:1,operatorId:'operator',now:100},()=>{},()=>true);
 f.platform.isNativeSelfServeQualified=()=>false;
 const p=f.placement();assert.equal(p.positions(f.state,'alice').length,1,'A stale physical-build proof retains existing operator-built shops only');
 const pos=p.positions(f.state,'alice').find(row=>row.slot.slotId===s.slotId)!;assert.equal(pos.legacy,true);
 p.build(f.player,'alice',f.state,pos,10,()=>{});assert.ok(f.engine.abandonStall('alice',legacy.stallId).ok);p.reconcile(f.state);
 assert.equal(f.at(s.shelf).typeId,'minecraft:birch_shelf');assert.deepEqual(storefrontBindings(f.state),[legacy]);assert.equal(world.getDynamicProperty('economy:self_serve_stalls'),undefined);
});

test('concurrent previews share block reads while a purchase always checks its own spot again',async()=>{
 const f=await bank(),p=f.placement(),getBlock=f.dim.getBlock.bind(f.dim);
 let reads=0;f.dim.getBlock=(point:any)=>{reads++;return getBlock(point);};
 const [spot]=p.positions(f.state,'alice',{preview:true}),initial=reads;
 assert.ok(initial>=40);assert.equal(p.positions(f.state,'bob',{preview:true}).length,40);assert.equal(reads,initial);
 f.at(spot.slot.counter).typeId='minecraft:barrel';
 assert.throws(()=>p.build(f.player,'alice',f.state,spot,10,()=>{}),/taken/);
 assert.ok(reads>initial&&reads-initial<40);assert.equal(f.at(spot.slot.counter).typeId,'minecraft:barrel');
});
