import {displaySampleIdentity} from '../../src/runtime/display_sample_identity.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ItemStack,Container} from '@minecraft/server';
import {RegisteredStorage,type StorageUnit} from '../../src/core/registered_storage.js';
import {MockStoragePort} from '../core/mock_ports.js';
import {NativeRestockCustody} from '../../src/runtime/restock_custody.js';
import {itemFingerprint} from '../../src/runtime/item_fingerprint.js';
import type {BankChestEscrow} from '../../src/runtime/bank_storage.js';
import type {MinecraftInventory} from '../../src/runtime/inventory.js';
import type {RestockTemplate,RestockBuffer} from '../../src/core/restock_engine.js';
function fixture(){
 const store=new MockStoragePort(),units:StorageUnit[]=[],containers=new Map<string,Container>();
 for(let i=0;i<20;i++)for(let j=0;j<3;j++){const unitId=`unit_${i}_${j}`;units.push({unitId,stallId:`stall_${i}`});containers.set(unitId,new Container(54));}
 const make=()=>new RegisteredStorage<ItemStack>(store,'bank',units,u=>containers.get(u.unitId)!,item=>item.clone(),itemFingerprint);
 const stock=make();let playerItem:ItemStack|undefined;let capacity=64,returned:ItemStack|undefined;
 const inventory={describeExactItem:(item:ItemStack)=>{const unit=item.clone();unit.amount=1;return {identity:displaySampleIdentity(unit),count:item.amount,nativeMaxStack:item.maxAmount};},getAvailableCapacity:()=>capacity,addItem:(_owner:string,item:ItemStack)=>{returned=item.clone();return {success:true,overflowCount:0,deliveredCount:item.amount};},isSupportedItem:()=>({supported:true}),removeItem:(_owner:string,matcher:(item:ItemStack)=>boolean,count:number)=>{
  if(!playerItem||!matcher(playerItem)||playerItem.amount<count)return {success:false};
  const item=playerItem.clone();item.amount=count;if(playerItem.amount===count)playerItem=undefined;else playerItem.amount-=count;
  return {success:true,item};
 }};
 const port=new NativeRestockCustody(stock as unknown as BankChestEscrow,inventory as MinecraftInventory);
 const original=new ItemStack('minecraft:carrot',16);stock.reserve('listing','stall_0');stock.deposit('listing',original);
 const description=port.describeListing({escrowSlotKey:'listing',stallId:'stall_0',count:16} as any);
 const template:RestockTemplate={id:'restock:template:seller:1',owner:'seller',stallId:'stall_0',currentLotId:'lot',...description,count:16,priceCoins:40,preview:{typeId:'minecraft:carrot',amount:16},revision:1,generation:0,enabled:true,status:'READY',completedRestockedSales:0};
 function buffer(count:number,sequence=1):RestockBuffer{
  const item=new ItemStack('minecraft:carrot',count);playerItem=item;const key=`restock:buffer:seller:${sequence}`;
  const prepared=port.prepareBuffer('seller',key,item,count,template);assert.equal(prepared.plan.execute(),'COMPLETE');return {...prepared.buffer,status:'STORED'};
 }
 return {store,stock,make,containers,port,template,buffer,inventory,player:()=>playerItem,returned:()=>returned,setCapacity:(n:number)=>{capacity=n;}};
}
test('native restock repacks only explicitly owned buffers and preserves listing and recovery stock',()=>{
 const f=fixture(),a=f.buffer(10),b=f.buffer(20,2);
 f.stock.reserve('recovery','stall_0');f.stock.deposit('recovery',new ItemStack('minecraft:carrot',64));
 const prepared=f.port.prepareRestock(f.template,[a,b],'replacement');assert.equal(prepared.plan.execute(),'COMPLETE');
 assert.equal(f.stock.peek('replacement')!.amount,16);assert.equal(f.stock.peek('listing')!.amount,16);assert.equal(f.stock.peek('recovery')!.amount,64);
 assert.equal(f.stock.peek(a.key),undefined);assert.equal(f.stock.peek(b.key)!.amount,14);
 const cold=f.make();assert.equal(cold.peek('replacement')!.amount,16);assert.equal(cold.peek(b.key)!.amount,14);
});
test('cross-stall or listing keys cannot be passed as buffer stock',()=>{
 const f=fixture(),buffer=f.buffer(32);
 assert.throws(()=>f.port.prepareRestock(f.template,[{...buffer,key:'listing'}],'replacement'),/ownership/);
 f.stock.reserve('restock:buffer:foreign:1','stall_1');f.stock.deposit('restock:buffer:foreign:1',new ItemStack('minecraft:carrot',32));
 assert.throws(()=>f.port.prepareRestock(f.template,[{...buffer,key:'restock:buffer:foreign:1'}],'replacement'),/ownership/);
 assert.equal(f.stock.peek(buffer.key)!.amount,32);
});
test('a changed buffer fails before any repack operation',()=>{
 const f=fixture(),buffer=f.buffer(32);const container=f.containers.get('unit_0_0')!;
 const slot=Array.from({length:54},(_,i)=>i).find(i=>container.getItem(i)?.amount===32)!;
 container.setItem(slot,new ItemStack('minecraft:potato',32));
 assert.throws(()=>f.port.prepareRestock(f.template,[buffer],'replacement'),/altered physical stock/);assert.equal(f.stock.peek('listing')!.amount,16);
});
test('full162slot storage rejects a buffer deposit before taking the player item',()=>{
 const f=fixture();for(let i=0;i<161;i++){const key=`occupied_${i}`;f.stock.reserve(key,'stall_0');f.stock.deposit(key,new ItemStack('minecraft:stone',64));}
 assert.throws(()=>f.port.prepareBuffer('seller','new',new ItemStack('minecraft:carrot',16),16,f.template),/162/);
 assert.equal(f.stock.peek('listing')!.amount,16);
});
test('interrupted native replacement remains uncertain after cold journal reload',()=>{
 const f=fixture(),buffer=f.buffer(32),prepared=f.port.prepareRestock(f.template,[buffer],'replacement');
 const container=f.containers.get('unit_0_0')!;
 const slot=Array.from({length:54},(_,i)=>i).find(i=>container.getItem(i)?.amount===32)!;
 const set=container.setItem.bind(container);container.setItem=(n,item)=>{set(n,item);if(n===slot)throw Error('write then crash');};
 assert.throws(()=>prepared.plan.execute(),/write then crash/);
 assert.throws(()=>f.make().peek(buffer.key),/uncertain/);assert.equal(f.stock.peek('listing')!.amount,16);
});

test('buffer return requires whole-stack capacity and preserves exact native payload',()=>{
 const f=fixture(),buffer=f.buffer(32);f.setCapacity(31);
 assert.throws(()=>f.port.prepareReturn(buffer),/entire buffer stack/);assert.equal(f.stock.peek(buffer.key)!.amount,32);
 f.setCapacity(32);const plan=f.port.prepareReturn(buffer);assert.equal(plan.execute(),'COMPLETE');assert.equal(f.returned()!.amount,32);assert.equal(f.stock.peek(buffer.key),undefined);
 assert.equal(f.stock.peek('listing')!.amount,16);
});

test('special queue readable identity distinguishes different enchantments before approval or transfer',()=>{
 const f=fixture(),original=new ItemStack('minecraft:enchanted_book',1);
 (original as any)._enchants=[{type:{id:'fortune'},level:3}];f.stock.reserve('book_listing','stall_0');f.stock.deposit('book_listing',original);
 const description=f.port.describeListing({escrowSlotKey:'book_listing',stallId:'stall_0',count:1} as any);
 assert.equal(description.ordinary,false);
 const template={...f.template,...description,count:1,preview:{typeId:original.typeId,amount:1}};
 const wrong=new ItemStack('minecraft:enchanted_book',1);(wrong as any)._enchants=[{type:{id:'protection'},level:4}];
 const prepared=f.port.prepareBuffer('seller','restock:buffer:seller:special',wrong,1,template);
 assert.notEqual(prepared.buffer.identity,template.identity);
 assert.equal(f.stock.peek('book_listing')!.typeId,'minecraft:enchanted_book');
});


function packFixture(repeated=false){
 const f=fixture(),arrow=new ItemStack('minecraft:arrow',32),shield=new ItemStack('minecraft:shield',1);shield.nameTag='Original native shield';shield.getComponent('minecraft:durability')!.damage=7;shield.setDynamicProperty('economy:test_opaque','kept');
 const originals=repeated?[arrow,arrow.clone(),shield]:[arrow,shield];const keys=originals.map((item,index)=>{const key=`esc_original_pack_${index}`;f.stock.reserve(key,'stall_0');f.stock.deposit(key,item);return key;});
 const description=f.port.describeListing({lotId:'pack',stallId:'stall_0',count:originals.reduce((sum,item)=>sum+item.amount,0),priceCoins:20,catalog:{version:1,kind:'PACK',name:'Trail Pack',offers:[],components:originals.map(item=>({quantity:item.amount,nativeMaxStack:item.maxAmount,identity:f.inventory.describeExactItem(item).identity,preview:{typeId:item.typeId,amount:item.amount}})),stock:[{copyId:'original',escrowSlotKeys:keys}]}} as any);
 const template={...f.template,...description,currentLotId:'pack',count:originals.reduce((sum,item)=>sum+item.amount,0),priceCoins:20};
 const seed=(item:ItemStack,sequence:number):RestockBuffer=>{const key=`restock:buffer:seller:${sequence}`;f.stock.reserve(key,'stall_0');f.stock.deposit(key,item);return {key,owner:'seller',stallId:'stall_0',identity:f.inventory.describeExactItem(item).identity,ordinary:item.maxAmount>1,fingerprint:itemFingerprint(item),count:item.amount,approvedTemplate:item.maxAmount===1?template.id:undefined,status:'STORED'};};
 return {...f,template,originals,keys,seed};
}
test('complete native pack restock reserves all components and keeps named damaged opaque shield data without touching originals',()=>{
 const f=packFixture(),arrows=f.originals[0].clone();arrows.amount=64;const a=f.seed(arrows,1),s=f.seed(f.originals[1].clone(),2);
 const plan=f.port.prepareCatalogRestock(f.template,[a,s],'restock_copy');assert.equal(plan.plan.execute(),'COMPLETE');assert.equal(f.stock.peek(plan.copy.escrowSlotKeys[0])!.amount,32);assert.equal(f.stock.peek(a.key)!.amount,32);
 const shield=f.stock.peek(plan.copy.escrowSlotKeys[1])!;assert.equal(shield.nameTag,'Original native shield');assert.equal(shield.getComponent('minecraft:durability')!.damage,7);assert.equal(shield.getDynamicProperty('economy:test_opaque'),'kept');assert.equal(f.stock.peek(s.key),undefined);assert.equal(f.stock.peek(f.keys[0])!.amount,32);assert.equal(f.stock.peek(f.keys[1])!.nameTag,'Original native shield');
 const cold=f.make();assert.equal(cold.peek(plan.copy.escrowSlotKeys[1])!.getDynamicProperty('economy:test_opaque'),'kept');
});
test('two repeated exact component entries share a buffer only up to its real total and never count it twice',()=>{
 const f=packFixture(true),arrows=f.originals[0].clone();arrows.amount=64;const a=f.seed(arrows,1),s=f.seed(f.originals[2].clone(),2),plan=f.port.prepareCatalogRestock(f.template,[a,s],'repeated_copy');
 assert.equal(plan.plan.execute(),'COMPLETE');assert.equal(f.stock.peek(a.key),undefined);assert.deepEqual(plan.copy.escrowSlotKeys.map(key=>f.stock.peek(key)!.amount),[32,32,1]);
 const short=packFixture(true),b=short.seed(short.originals[0].clone(),1),shield=short.seed(short.originals[2].clone(),2);assert.throws(()=>short.port.prepareCatalogRestock(short.template,[b,shield],'incomplete_copy'),/complete exact pack/);assert.equal(short.stock.peek(b.key)!.amount,32);assert.equal(short.stock.peek(shield.key)!.amount,1);
});
test('a later native destination-capacity refusal releases earlier empty reservations and leaves all component buffers unchanged',()=>{
 const f=packFixture(),a=f.seed(f.originals[0].clone(),1),s=f.seed(f.originals[1].clone(),2);
 const plan=f.port.prepareCatalogRestock(f.template,[a,s],'full_copy');let n=0;while(f.stock.hasFreeSlot('stall_0')){f.stock.reserve(`fill_${n++}`,'stall_0');}f.stock.release(`fill_${n-1}`);
 assert.equal(plan.plan.execute(),'NO_EFFECT');assert.equal(f.stock.owns(plan.copy.escrowSlotKeys[0],'stall_0'),false);assert.equal(f.stock.peek(a.key)!.amount,32);assert.equal(f.stock.peek(s.key)!.nameTag,'Original native shield');assert.equal(f.stock.hasFreeSlot('stall_0'),true);
});
test('a changed native component or interrupted write cannot produce a partial published pack or replay a missing item',()=>{
 const f=packFixture(),a=f.seed(f.originals[0].clone(),1),s=f.seed(f.originals[1].clone(),2),plan=f.port.prepareCatalogRestock(f.template,[a,s],'interrupted_copy');
 const container=f.containers.get('unit_0_0')!,set=container.setItem.bind(container);let writes=0;container.setItem=(slot,item)=>{set(slot,item);if(++writes===1)throw Error('Native write interrupted');};assert.throws(()=>plan.plan.execute(),/interrupted/);assert.throws(()=>f.make().peek(a.key),/uncertain/);assert.equal(f.stock.peek(f.keys[0])!.amount,32);
});
