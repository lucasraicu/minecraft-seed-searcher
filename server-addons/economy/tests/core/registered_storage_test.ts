import { describe,it } from 'node:test';
import assert from 'node:assert/strict';
import { RegisteredStorage, type StorageUnit } from '../../src/core/registered_storage.js';
import { MockStoragePort } from './mock_ports.js';
type Item={name:string;amount:number;payload?:string};
function fixture() {
 const store=new MockStoragePort();const units:StorageUnit[]=[];const physical=new Map<string,Map<number,Item>>();
 for(let s=1;s<=20;s++)for(const letter of ['A','B','C']) {const unitId=`s${s}${letter}`;units.push({unitId,stallId:`s${s}`});physical.set(unitId,new Map());}
 const resolve=(u:StorageUnit)=>({size:54,getItem:(n:number)=>physical.get(u.unitId)!.get(n),setItem:(n:number,i?:Item)=>{if(i)physical.get(u.unitId)!.set(n,structuredCloneItem(i));else physical.get(u.unitId)!.delete(n);}});
 const make=()=>new RegisteredStorage(store,'test-bank',units,resolve,structuredCloneItem,JSON.stringify);
 return {store,units,physical,resolve,make,storage:make()};
}
function structuredCloneItem(i:Item):Item{return {...i};}
describe('Registered native stock domains',()=>{
 it('uses every one of 3240 addresses including final stall slot161 and rejects cross-stall overflow',()=>{
  const f=fixture();
  for(let s=1;s<=20;s++) for(let i=0;i<162;i++) {
   const key=`lot-${s}-${i}`;f.storage.reserve(key,`s${s}`);f.storage.deposit(key,{name:key,amount:1,payload:'enchants/lore/map data retained by opaque clone'});
  }
  assert.equal(f.physical.get('s20C')!.get(53)?.name,'lot-20-161');
  assert.throws(()=>f.storage.reserve('overflow','s1'),/162/);
  const reload=f.make();assert.equal(reload.peek('lot-20-161')?.name,'lot-20-161');
  const item=reload.withdraw('lot-20-161');reload.release('lot-20-161');
  assert.equal(item.name,'lot-20-161');assert.equal(reload.has('lot-20-161'),false);
  assert.throws(()=>reload.reserve('borrow-last-slot','s1'),/162/);
  reload.reserve('new-last-slot','s20');reload.deposit('new-last-slot',{name:'new',amount:2});
  assert.equal(f.physical.get('s20C')!.get(53)?.name,'new');
 });
 it('retains the original reserved address for a buyer remainder',()=>{
  const f=fixture();f.storage.reserve('lot','s7');f.storage.deposit('lot',{name:'iron',amount:64});
  f.storage.withdraw('lot');f.storage.reserve('other','s7');f.storage.deposit('other',{name:'other',amount:1});
  f.storage.deposit('lot',{name:'iron',amount:12});
  assert.equal(f.physical.get('s7A')!.get(0)?.amount,12);
  assert.equal(f.physical.get('s7A')!.get(1)?.name,'other');
  assert.equal(f.storage.isStallEmpty('s7'),false);
 });
 it('never treats unknown physical stock as empty or overwrites it',()=>{
  const f=fixture();f.physical.get('s1A')!.set(0,{name:'unknown',amount:1});
  assert.equal(f.storage.isStallEmpty('s1'),false);f.storage.reserve('known','s1');f.storage.deposit('known',{name:'known',amount:1});
  assert.equal(f.physical.get('s1A')!.get(0)?.name,'unknown');
  assert.equal(f.physical.get('s1A')!.get(1)?.name,'known');
 });
 it('holds write-then-throw and clear-then-throw evidence across reload without recreation',()=>{
  for(const phase of ['write','clear']) {
   const f=fixture();let fault=false;
   const storage=new RegisteredStorage(f.store,'test-bank',f.units,u=>{const c=f.resolve(u);return {...c,setItem(n:number,item?:Item){c.setItem(n,item);if(fault)throw new Error('after effect');}};},structuredCloneItem,JSON.stringify);
   storage.reserve('lot','s1');
   if(phase==='clear')storage.deposit('lot',{name:'diamond',amount:3});
   fault=true;
   assert.throws(()=>phase==='write'?storage.deposit('lot',{name:'diamond',amount:3}):storage.withdraw('lot'));
   const reload=f.make();assert.throws(()=>reload.peek('lot'),/uncertain/);assert.throws(()=>reload.release('lot'),/uncertain/);
   assert.equal(f.physical.get('s1A')!.size,phase==='write'?1:0);
  }
 });
 it('rejects split27 containers, duplicate identity, and malformed slot journals',()=>{
  const f=fixture();assert.throws(()=>new RegisteredStorage(f.store,'test-bank',f.units.map(()=>f.units[0]),f.resolve,structuredCloneItem,JSON.stringify));
  const split=new RegisteredStorage(f.store,'test-bank',f.units,u=>({...f.resolve(u),size:27}),structuredCloneItem,JSON.stringify);
  assert.throws(()=>split.reserve('bad','s1'),/54/);
  f.store.saveShard('stock_test-bank_s1A',JSON.stringify({version:1,bankId:'test-bank',unitId:'s1A',records:[{key:'bad',slot:54,phase:'STORED',fingerprint:'x'}]}));
  assert.throws(()=>f.make().peek('bad'),/Invalid/);
 });
});

describe('Stock journal persistence faults',()=>{
 it('does not retain stale bindings after a partial failed load is repaired',()=>{
  const f=fixture();f.storage.reserve('old','s1');
  f.store.shards.set('stock_test-bank_s20C','{broken');
  const reload=f.make();assert.throws(()=>reload.peek('old'));
  f.store.shards.delete('stock_test-bank_s1A');f.store.shards.delete('stock_test-bank_s20C');
  assert.equal(reload.peek('old'),undefined);
  reload.reserve('old','s1');
  assert.equal(reload.isStallEmpty('s1'),false);
 });
 it('fences a dropped journal write before any physical effect and preserves the saved original',()=>{
  const f=fixture();f.storage.reserve('lot','s1');
  f.store.saveShard=()=>{};
  assert.throws(()=>f.storage.deposit('lot',{name:'precious',amount:1}),/read-back/);
  assert.equal(f.physical.get('s1A')!.size,0);
  assert.throws(()=>f.storage.reserve('another','s1'),/held/);
  const reload=f.make();assert.equal(reload.peek('lot'),undefined);
 });
 it('retains uncertain durable evidence after a write-then-throw journal save',()=>{
  const f=fixture();f.storage.reserve('lot','s1');
  const save=f.store.saveShard.bind(f.store);
  f.store.saveShard=(key,data)=>{save(key,data);throw new Error('persistence reply lost');};
  assert.throws(()=>f.storage.deposit('lot',{name:'precious',amount:1}),/reply lost/);
  assert.equal(f.physical.get('s1A')!.size,0);
  const reload=f.make();assert.throws(()=>reload.peek('lot'),/uncertain/);
  assert.throws(()=>reload.release('lot'),/uncertain/);
 });
});
