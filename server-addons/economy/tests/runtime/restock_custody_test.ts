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
 const inventory={getAvailableCapacity:()=>capacity,addItem:(_owner:string,item:ItemStack)=>{returned=item.clone();return {success:true,overflowCount:0,deliveredCount:item.amount};},isSupportedItem:()=>({supported:true}),removeItem:(_owner:string,matcher:(item:ItemStack)=>boolean,count:number)=>{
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
 return {store,stock,make,containers,port,template,buffer,player:()=>playerItem,returned:()=>returned,setCapacity:(n:number)=>{capacity=n;}};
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
