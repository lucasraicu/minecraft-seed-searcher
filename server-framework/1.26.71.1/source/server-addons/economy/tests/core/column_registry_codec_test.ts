import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readRegistryRecord,writeRegistryRecord,type RegistryRecordPort} from '../../src/core/column_registry_codec.js';
import {MAX_HOLD_PAYLOAD_BYTES} from '../../src/core/financial_state.js';
import {utf8ByteLength} from '../../src/core/storage.js';
function fixture(){
 const values=new Map<string,unknown>();let dropHead=false;
 const port:RegistryRecordPort={get:key=>values.has(key)?JSON.parse(JSON.stringify(values.get(key))):undefined,set:(key,value)=>{if(dropHead&&key==='registry')return;const raw=JSON.stringify(value);assert.ok(utf8ByteLength(JSON.stringify({version:1,data:value}))<=MAX_HOLD_PAYLOAD_BYTES);values.set(key,JSON.parse(raw));},remove:key=>{values.delete(key);}};
 return {values,port,drop:()=>{dropHead=true;},allow:()=>{dropHead=false;}};
}
test('a registry larger than a native string property round-trips exact Unicode, field order and all40columns through bounded pages',()=>{
 const f=fixture(),registry={version:1,bankId:'bank',dimension:'minecraft:overworld',columns:Array.from({length:40},(_,i)=>({columnId:`column_${i}`,data:'真实😀'.repeat(180),coordinates:{x:29000000+i,y:80,z:29000000}})),capacity:40};
 writeRegistryRecord(f.port,'registry',registry);assert.equal((f.values.get('registry') as any).pagedRegistry,1);assert.equal(JSON.stringify(readRegistryRecord(f.port,'registry')),JSON.stringify(registry));
 assert.ok(f.values.size>1);for(const value of f.values.values())assert.ok(utf8ByteLength(JSON.stringify(value))<28000);
});
test('failed manifest publication leaves the previously published legacy registry readable and does not adopt partial pages',()=>{
 const f=fixture(),original={version:1,columns:['old20'],ownedGoods:'preserved'};writeRegistryRecord(f.port,'registry',original);f.drop();
 assert.throws(()=>writeRegistryRecord(f.port,'registry',{version:1,text:'x'.repeat(24000)}),/manifest write/);assert.deepEqual(readRegistryRecord(f.port,'registry'),original);
 f.allow();const next={version:1,text:'x'.repeat(24000)};writeRegistryRecord(f.port,'registry',next);assert.deepEqual(readRegistryRecord(f.port,'registry'),next);
});
test('missing, changed or foreign page identities never fall back to a stale registry',()=>{
 for(const kind of ['missing','changed','foreign']){
  const f=fixture();writeRegistryRecord(f.port,'registry',{version:1,text:'x'.repeat(22000)});const head=f.values.get('registry') as any,key=head.parts[0].key;
  if(kind==='missing')f.values.delete(key);else if(kind==='changed')f.values.set(key,{...(f.values.get(key) as any),text:'changed'});else head.parts[0].key='another_registry:page:foreign';
  assert.throws(()=>readRegistryRecord(f.port,'registry'),/missing|changed|identity/);
 }
});
test('successful republishing retires only the old manifest pages and preserves unrelated state',()=>{
 const f=fixture();f.values.set('unrelated',{goods:7});writeRegistryRecord(f.port,'registry',{version:1,text:'x'.repeat(24000)});const before=[...(f.values.get('registry') as any).parts].map(p=>p.key);
 writeRegistryRecord(f.port,'registry',{version:1,text:'y'.repeat(24000)});assert.ok(before.every(key=>!f.values.has(key)));assert.deepEqual(f.values.get('unrelated'),{goods:7});
 writeRegistryRecord(f.port,'registry',{version:1,columns:['small']});assert.deepEqual([...f.values.keys()].sort(),['registry','unrelated']);assert.throws(()=>writeRegistryRecord(f.port,'registry',undefined),/serializable/);
});
