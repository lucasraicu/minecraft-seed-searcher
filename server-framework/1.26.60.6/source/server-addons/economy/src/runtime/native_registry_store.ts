import {world} from '@minecraft/server';
import {readRegistryRecord,writeRegistryRecord,type RegistryRecordPort} from '../core/column_registry_codec.js';
import {utf8ByteLength} from '../core/storage.js';
const port:RegistryRecordPort={
 get:key=>{const raw=world.getDynamicProperty(key);if(raw===undefined)return;if(typeof raw!=='string')throw Error('Invalid native registry property');return JSON.parse(raw);},
 set:(key,value)=>{const raw=JSON.stringify(value);if(utf8ByteLength(raw)>30000)throw Error('Native registry property exceeds byte limit');world.setDynamicProperty(key,raw);if(world.getDynamicProperty(key)!==raw)throw Error('Native registry write could not be verified');},
 remove:key=>world.setDynamicProperty(key,undefined),
};
interface VerifiedRecord {reads:Map<string,unknown>;json:string|undefined;validators:Set<unknown>;}
const verified=new Map<string,VerifiedRecord>();
/** Every read compares the actual manifest AND every referenced page byte for
 * byte. Only unchanged bytes reuse parsing/checksums/structural validation. A
 * changed page under an unchanged manifest cannot inherit a prior proof. */
export function readNativeRegistry<T>(key:string,validate?:(record:T)=>void):T|undefined {
 let cached=verified.get(key);
 if(cached&&![...cached.reads].every(([property,raw])=>world.getDynamicProperty(property)===raw)){verified.delete(key);cached=undefined;}
 if(!cached){
  const reads=new Map<string,unknown>(),value=readRegistryRecord({...port,get:property=>{
   const raw=world.getDynamicProperty(property);reads.set(property,raw);if(raw===undefined)return;if(typeof raw!=='string')throw Error('Invalid native registry property');return JSON.parse(raw);
  }},key);
  cached={reads,json:JSON.stringify(value),validators:new Set()};
  if(verified.size>=32)verified.delete(verified.keys().next().value!);verified.set(key,cached);
 }
 const value=cached.json===undefined?undefined:JSON.parse(cached.json) as T;
 if(value!==undefined&&validate&&!cached.validators.has(validate)){validate(value);cached.validators.add(validate);}
 return value;
}
export function writeNativeRegistry(key:string,value:unknown):void {verified.delete(key);try{writeRegistryRecord(port,key,value);}finally{verified.delete(key);}}
