import { describe,it } from 'node:test';
import assert from 'node:assert/strict';
import { RegisteredStorage, type StorageUnit } from '../../src/core/registered_storage.js';
import { MockStoragePort } from './mock_ports.js';
type Item={name:string;amount:number;payload?:string};
function fixture() {
 const store=new MockStoragePort();const units:StorageUnit[]=[];const physical=new Map<string,Map<number,Item>>();
 for(let s=1;s<=20;s++)for(const letter of ['A','B','C']) {const unitId=`s${s}${letter}`;units.push({unitId,stallId:`s${s}`});physical.set(unitId,new Map());}
 const resolve=(u:StorageUnit)=>({size:54,getItem:(n:number)=>physical.get(u.unitId)!.get(n),setItem:(n:number,i?:Item)=>{if(i)physical.get(u.unitId)!.set(n,structuredCloneItem(i));else physical.get(u.unitId)!.delete(n);},
  moveItem:(from:number,to:number,target:any)=>{if(target.getItem(to))throw Error('Occupied native destination');const item=physical.get(u.unitId)!.get(from);if(!item)throw Error('Empty native source');target.setItem(to,item);physical.get(u.unitId)!.delete(from);}});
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
describe('Six display buffers in the existing market storage',()=>{
 it('reserves exactly six of162addresses, survives cold load and never allocates a request chest or evicts old stock',()=>{
  const f=fixture(),keys=f.storage.reserveDisplayBuffers('s1');assert.equal(keys.length,6);assert.deepEqual(f.make().reserveDisplayBuffers('s1'),keys);
  for(let i=0;i<156;i++)f.storage.reserve(`market_${i}`,'s1');assert.throws(()=>f.storage.reserve('overflow','s1'),/162/);assert.equal(f.storage.hasFreeSlot('s2'),true);
  assert.throws(()=>f.storage.reserve('display:s2:buffer:0','s2'),/six-slot/);
  const occupied=fixture();for(let i=0;i<157;i++)occupied.storage.reserve(`old_${i}`,'s1');assert.throws(()=>occupied.storage.reserveDisplayBuffers('s1'),/162/);
  assert.equal([...occupied.store.shards.values()].some(raw=>raw.includes('DISPLAY')),false,'Insufficient space makes no partial buffer reservations');
 });
 it('moves the actual native stack to and from an empty transit slot, with metadata and no cloned replacement',()=>{
  const f=fixture(),key=f.storage.reserveDisplayBuffers('s1')[0],slots=new Map<number,Item>(),transit={size:5,getItem:(slot:number)=>slots.get(slot),setItem:(slot:number,item?:Item)=>{if(item)slots.set(slot,item);else slots.delete(slot);},moveItem:(from:number,to:number,target:any)=>{const actual=slots.get(from);if(!actual||target.getItem(to))throw Error('Changed transit');target.setItem(to,actual);slots.delete(from);}};
  f.storage.deposit(key,{name:'one real sample',amount:1,payload:'durability, name and native metadata'});f.storage.moveDisplayOut(key,transit,0);assert.equal(f.storage.peek(key),undefined);assert.equal(slots.get(0)!.payload,'durability, name and native metadata');
  f.storage.moveDisplayIn(key,transit,0);assert.equal(slots.size,0);assert.equal(f.make().peek(key)!.name,'one real sample');
  f.storage.reserve('market','s1');assert.throws(()=>f.storage.moveDisplayOut('market',transit,0),/not an owned display/);
 });
 it('holds an uncertain native move and reconciles exactly one physical survivor without creating another stack',()=>{
  const f=fixture(),key=f.storage.reserveDisplayBuffers('s1')[0],item={name:'real',amount:1},slots=new Map<number,Item>(),transit={size:5,getItem:(slot:number)=>slots.get(slot),setItem:(slot:number,value?:Item)=>{if(value)slots.set(slot,value);else slots.delete(slot);}};
  f.storage.deposit(key,item);const original=f.resolve,broken=new RegisteredStorage(f.store,'test-bank',f.units,u=>{const c=original(u);return {...c,moveItem:(from:number,to:number,target:any)=>{c.moveItem(from,to,target);throw Error('Native reply lost after transfer');}};},structuredCloneItem,JSON.stringify);
  assert.throws(()=>broken.moveDisplayOut(key,transit,0),/reply lost/);assert.throws(()=>f.make().peek(key),/uncertain/);
  const restored=f.make();assert.equal(restored.reconcileDisplayMove(key,transit,0,JSON.stringify(item)),'IN_TRANSIT');assert.equal(restored.peek(key),undefined);assert.equal(slots.size,1);
 });
 it('never interprets neither side or both sides as permission to replay a display transfer',()=>{
  for(const duplicate of [false,true]){
   const f=fixture(),key=f.storage.reserveDisplayBuffers('s1')[0],item={name:'real',amount:1};f.storage.deposit(key,item);
   const journal=JSON.parse(f.store.shards.get('stock_test-bank_s1A')!);journal.records[0].phase='TAKE_INTENT';f.store.shards.set('stock_test-bank_s1A',JSON.stringify(journal));
   if(!duplicate)f.physical.get('s1A')!.clear();const transit={size:5,getItem:()=>duplicate?item:undefined,setItem:()=>{throw Error('Reconciliation cannot write items');}};
   assert.throws(()=>f.make().reconcileDisplayMove(key,transit,0,JSON.stringify(item)),/remains held/);
  }
 });
});

const loanItems={amount:(item:Item)=>item.amount,withAmount:(item:Item,count:number)=>({...item,amount:count}),identity:(item:Item)=>JSON.stringify({...item,amount:1})};
describe('sale-stock display loans',()=>{
 for(const count of [1,64])it(`loans one original unit from${count}, fences every sale API, returns the exact full stock once`,()=>{
  const f=fixture(),key='esc_stock';f.storage.reserve(key,'s1');const original={name:'Named diamond',amount:count,payload:'opaque exact original'};f.storage.deposit(key,original);const [buffer]=f.storage.reserveDisplayBuffers('s1');
  const unit=f.storage.borrowStockUnit(key,buffer,'sample_1',loanItems);assert.equal(unit.amount,1);assert.equal(f.storage.stockReady('s1'),false);assert.throws(()=>f.storage.peek(key),/loaned/);assert.throws(()=>f.storage.withdraw(key),/loaned/);assert.throws(()=>f.storage.release(key),/Loaned/);assert.throws(()=>f.storage.deposit(key,original),/Loaned/);
  assert.equal([...f.physical.values()].flatMap(slots=>[...slots.values()]).reduce((sum,item)=>sum+item.amount,0),count);
  const cold=f.make();assert.equal(cold.stockLoans('s1')[0].loan.id,'sample_1');cold.returnStockUnit(key,'sample_1',loanItems);assert.equal(cold.stockReady('s1'),true);assert.deepEqual(cold.peek(key),original);assert.equal(cold.inspectDisplay(buffer).item,undefined);assert.throws(()=>cold.returnStockUnit(key,'sample_1',loanItems),/identity/);
 });
 for(const boundary of ['target-before','target-after','source-before','source-after'])it(`cold split recovery handles ${boundary} using real pre/post evidence`,()=>{
  const f=fixture();let armed=false,writes=0;
  const storage=new RegisteredStorage(f.store,'test-bank',f.units,u=>{const container=f.resolve(u);return {...container,setItem(slot:number,item?:Item){if(!armed){container.setItem(slot,item);return;}writes++;const hit=boundary.startsWith('target')?writes===1:writes===2;if(hit&&boundary.endsWith('before'))throw Error('before effect');container.setItem(slot,item);if(hit&&boundary.endsWith('after'))throw Error('after effect');}};},structuredCloneItem,JSON.stringify);
  storage.reserve('esc_stock','s1');storage.deposit('esc_stock',{name:'diamond',amount:64,payload:'variant'});const [buffer]=storage.reserveDisplayBuffers('s1');armed=true;
  assert.throws(()=>storage.borrowStockUnit('esc_stock',buffer,'sample_1',loanItems));const cold=f.make();assert.throws(()=>cold.peek('esc_stock'),/loaned/);
  const result=cold.reconcileStockBorrow('esc_stock','sample_1');if(boundary==='source-after'){assert.equal(result,'BORROWED');cold.returnStockUnit('esc_stock','sample_1',loanItems);}else assert.equal(result,'NO_EFFECT');
  assert.equal(cold.peek('esc_stock')!.amount,64);assert.equal(cold.inspectDisplay(buffer).item,undefined);assert.equal([...f.physical.values()].flatMap(slots=>[...slots.values()]).reduce((sum,item)=>sum+item.amount,0),64);
 });
 for(const boundary of ['source-before','source-after','buffer-before','buffer-after'])it(`cold return recovery preserves/fences original stock after ${boundary}`,()=>{
  const f=fixture();let armed=false,writes=0;
  const storage=new RegisteredStorage(f.store,'test-bank',f.units,u=>{const container=f.resolve(u);return {...container,setItem(slot:number,item?:Item){if(!armed){container.setItem(slot,item);return;}writes++;const hit=boundary.startsWith('source')?writes===1:writes===2;if(hit&&boundary.endsWith('before'))throw Error('before effect');container.setItem(slot,item);if(hit&&boundary.endsWith('after'))throw Error('after effect');}};},structuredCloneItem,JSON.stringify);
  storage.reserve('esc_stock','s1');storage.deposit('esc_stock',{name:'diamond',amount:64,payload:'variant'});const [buffer]=storage.reserveDisplayBuffers('s1');storage.borrowStockUnit('esc_stock',buffer,'sample_1',loanItems);armed=true;
  assert.throws(()=>storage.returnStockUnit('esc_stock','sample_1',loanItems));const cold=f.make();
  if(boundary==='source-before'){assert.throws(()=>cold.reconcileStockReturn('esc_stock','sample_1'),/differs/);assert.throws(()=>cold.peek('esc_stock'),/loaned/);assert.equal([...f.physical.values()].flatMap(slots=>[...slots.values()]).reduce((sum,item)=>sum+item.amount,0),64);cold.returnStockUnit('esc_stock','sample_1',loanItems);assert.equal(cold.peek('esc_stock')!.amount,64);assert.equal(cold.inspectDisplay(buffer).item,undefined);}
  else{cold.reconcileStockReturn('esc_stock','sample_1');assert.equal(cold.peek('esc_stock')!.amount,64);assert.equal(cold.inspectDisplay(buffer).item,undefined);assert.equal([...f.physical.values()].flatMap(slots=>[...slots.values()]).reduce((sum,item)=>sum+item.amount,0),64);}
 });
 it('changed unit or missing native original never becomes saleable by reconstructing journal evidence',()=>{
  const f=fixture();f.storage.reserve('esc_stock','s1');f.storage.deposit('esc_stock',{name:'diamond',amount:1,payload:'variant'});const [buffer]=f.storage.reserveDisplayBuffers('s1');f.storage.borrowStockUnit('esc_stock',buffer,'sample',loanItems);
  const target=[...f.physical.values()].find(slots=>[...slots.values()].some(item=>item.amount===1))!;for(const [slot,item] of target)if(item.amount===1)target.delete(slot);
  assert.throws(()=>f.make().returnStockUnit('esc_stock','sample',loanItems),/exact original/);assert.throws(()=>f.make().peek('esc_stock'),/loaned/);assert.equal([...f.physical.values()].reduce((sum,slots)=>sum+slots.size,0),0);
 });
});
