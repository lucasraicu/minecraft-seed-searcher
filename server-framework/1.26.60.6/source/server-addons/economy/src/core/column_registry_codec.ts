import {MAX_HOLD_PAYLOAD_BYTES} from './financial_state.js';
import {computeChecksum,utf8ByteLength} from './storage.js';
/** Bounded codec for the existing column/market registry records. Both native
 * properties and the financial root use this same representation; no separate
 * ownership database or item/coin custody is introduced. */
export interface RegistryRecordPort {get(key:string):unknown;set(key:string,value:unknown):void;remove(key:string):void;}
interface RegistryPages {pagedRegistry:1;id:string;bytes:number;parts:Array<{key:string;checksum:string}>;}
const MAX_BYTES=128000,CHARS=4000;
function payloadBytes(value:unknown):number {return utf8ByteLength(JSON.stringify({version:1,data:value}));}
function envelope(value:unknown):value is RegistryPages{return !!value&&typeof value==='object'&&'pagedRegistry' in value;}
export function readRegistryRecord(port:RegistryRecordPort,key:string):unknown {
 const value=port.get(key);if(!envelope(value))return value;
 if(value.pagedRegistry!==1||typeof value.id!=='string'||!/^[a-f0-9]{16}_\d+$/.test(value.id)||!Number.isSafeInteger(value.bytes)||value.bytes<1||value.bytes>MAX_BYTES||!Array.isArray(value.parts)||value.parts.length<1||value.parts.length>40)throw Error('Invalid paged registry manifest');
 let text='';const seen=new Set<string>();
 for(let i=0;i<value.parts.length;i++){
  const part=value.parts[i],expected=`${key}:page:${value.id}:${i}`;
  if(!part||part.key!==expected||seen.has(part.key)||typeof part.checksum!=='string')throw Error('Invalid registry page identity');seen.add(part.key);
  const packet=port.get(part.key) as {id:string;index:number;text:string}|undefined;
  if(!packet||packet.id!==value.id||packet.index!==i||typeof packet.text!=='string'||packet.text.length>CHARS||computeChecksum(JSON.stringify(packet))!==part.checksum)throw Error('Registry page is missing or changed');
  text+=packet.text;
 }
 if(utf8ByteLength(text)!==value.bytes||value.id!==`${computeChecksum(text)}_${value.bytes}`)throw Error('Paged registry content checksum changed');
 return JSON.parse(text);
}
/** Pages are written/read back first and the manifest is published last. With
 * a FinancialDraft adapter all records publish in the same existing root commit. */
export function writeRegistryRecord(port:RegistryRecordPort,key:string,value:unknown):void {
 const prior=port.get(key);if(envelope(prior))readRegistryRecord(port,key);
 const text=JSON.stringify(value);if(typeof text!=='string')throw Error('Registry value must be serializable');const bytes=utf8ByteLength(text);if(bytes>MAX_BYTES)throw Error('Registry exceeds its bounded capacity');
 const oldParts=envelope(prior)?prior.parts:[],newKeys=new Set<string>();let root:unknown=value;
 if(bytes>18000){
  const id=`${computeChecksum(text)}_${bytes}`,parts:RegistryPages['parts']=[];
  for(let start=0,index=0;start<text.length;start+=CHARS,index++){
   const packet={id,index,text:text.slice(start,start+CHARS)},partKey=`${key}:page:${id}:${index}`,raw=JSON.stringify(packet);
   if(payloadBytes(packet)>MAX_HOLD_PAYLOAD_BYTES)throw Error('Registry fragment exceeds native property bounds');
   const existing=port.get(partKey);if(existing!==undefined&&JSON.stringify(existing)!==raw)throw Error('Registry fragment identity collision; inspect before replacing');
   if(existing===undefined)port.set(partKey,packet);if(JSON.stringify(port.get(partKey))!==raw)throw Error('Registry page write could not be verified');
   parts.push({key:partKey,checksum:computeChecksum(raw)});newKeys.add(partKey);
  }
  root={pagedRegistry:1,id,bytes,parts} satisfies RegistryPages;
 }
 const encoded=JSON.stringify(root);if(payloadBytes(root)>MAX_HOLD_PAYLOAD_BYTES)throw Error('Registry manifest exceeds native bounds');
 port.set(key,root);if(JSON.stringify(port.get(key))!==encoded)throw Error('Registry manifest write could not be verified');
 for(const part of oldParts)if(!newKeys.has(part.key)){port.remove(part.key);if(port.get(part.key)!==undefined)throw Error('Obsolete registry page could not be retired');}
}
