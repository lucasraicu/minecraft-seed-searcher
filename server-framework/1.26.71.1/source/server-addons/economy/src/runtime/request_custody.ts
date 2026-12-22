import {gameplayPlayers} from './map_surveyor_identity.js';
import {world,ItemStack,type Container} from '@minecraft/server';
import type {PlayerServices} from '../core/player_services.js';
import type {SpecialRequest,RequestItemSpec,RequestCustodyPort,RequestCustodyPlan} from '../core/special_requests_engine.js';
import {registeredColumnContainer} from './player_columns.js';
import {itemFingerprint} from './item_fingerprint.js';
interface StoredSlot {slot:number;fingerprint:string;}
export type RequestCustodyErrorCode='INSUFFICIENT_ITEM_SPACE'|'DESTINATION_FULL';
export class RequestCustodyError extends Error{constructor(readonly code:RequestCustodyErrorCode,message:string){super(message);}}
interface TransferManifest {version:1;requestId:string;phase:'DELIVERY'|'COLLECTION';storage:StoredSlot[];moves:{from:number;to:number;count:number}[];}
const fingerprint=(item:ItemStack|undefined)=>item?itemFingerprint(item):undefined;
function playerInventory(account:string):Container {
 const players=gameplayPlayers().filter(p=>p.getDynamicProperty('bedrock_econ:account_id')===account);
 if(players.length!==1||world.getDynamicProperty(`bedrock_econ:account_binding:${account}`)!==players[0].id||world.getDynamicProperty(`bedrock_econ:player_binding:${players[0].id}`)!==account)throw Error('Authenticated player inventory is unavailable');
 const inventory=players[0].getComponent('minecraft:inventory')?.container;
 if(!players[0].isValid||!inventory)throw Error('Player inventory is unavailable');return inventory;
}
function matches(item:ItemStack,spec:RequestItemSpec):boolean {
 if(item.typeId!==spec.typeId)return false;
 if(spec.maxDamage===undefined&&!spec.enchantments){
  const ordinary=new ItemStack(spec.typeId,1);
  return item.maxAmount>1&&item.isStackableWith(ordinary);
 }
 // Special requirements are explicit and read through supported components.
 if(spec.maxDamage!==undefined){const component=item.getComponent('minecraft:durability');if(!component||component.damage>spec.maxDamage)return false;}
 if(spec.enchantments){
  const component=item.getComponent('minecraft:enchantable');if(!component)return false;
  const actual=Object.fromEntries(component.getEnchantments().map(e=>[e.type.id.replace(/^minecraft:/,''),e.level]));
  if(JSON.stringify(Object.entries(actual).sort())!==JSON.stringify(Object.entries(spec.enchantments).sort()))return false;
 }
 return true;
}
function manifestOf(job:Readonly<SpecialRequest>):TransferManifest {
 if(!job.manifest)throw Error('Delivery custody manifest is unavailable');
 const manifest=JSON.parse(job.manifest) as TransferManifest;
 if(manifest.version!==1||manifest.requestId!==job.id||!Array.isArray(manifest.storage)||!manifest.storage.length||manifest.storage.length>54||new Set(manifest.storage.map(s=>s.slot)).size!==manifest.storage.length||manifest.storage.some(s=>!Number.isSafeInteger(s.slot)||s.slot<0||s.slot>=54||typeof s.fingerprint!=='string'||!s.fingerprint))throw Error('Invalid delivery custody manifest');
 return manifest;
}
export class NativeRequestCustody implements RequestCustodyPort {
 constructor(private readonly services:PlayerServices,private readonly requests:()=>readonly SpecialRequest[],private readonly inventory:(account:string)=>Container=playerInventory,
  private readonly storage:(account:string)=>Container=(account)=>{
   const registry=services.registry(),unit=services.column(account).units.find(u=>u.role==='job');
   if(!registry||!unit)throw Error('Your assigned request chest is unavailable');return registeredColumnContainer(registry.dimension,unit);
  }){}
 prepareFulfillment(job:Readonly<SpecialRequest>,fulfiller:string):RequestCustodyPlan {
  const source=this.inventory(fulfiller),destination=this.storage(job.poster);
  const reserved=new Set<number>();
  for(const other of this.requests())if(other.poster===job.poster&&other.id!==job.id&&['DELIVERY_INTENT','COMPLETE','COLLECTION_INTENT','HELD'].includes(other.status))for(const slot of manifestOf(other).storage)reserved.add(slot.slot);
  let remaining=job.item.count;const pieces:{slot:number;item:ItemStack;count:number}[]=[];
  for(let slot=0;slot<source.size&&remaining;slot++){
   const item=source.getItem(slot);if(!item||!matches(item,job.item))continue;
   const count=Math.min(remaining,item.amount);pieces.push({slot,item,count});remaining-=count;
  }
  if(remaining)throw Error(`Deliver all ${job.item.count} matching items at once; your inventory is short by ${remaining}`);
  const moves=this.allocate(pieces,destination,reserved,false);
  return this.plan(job,'DELIVERY',source,destination,moves);
 }
 prepareCollection(job:Readonly<SpecialRequest>):RequestCustodyPlan {
  const manifest=manifestOf(job),source=this.storage(job.poster),destination=this.inventory(job.poster);
  const pieces=manifest.storage.map(entry=>{
   const item=source.getItem(entry.slot);if(!item||fingerprint(item)!==entry.fingerprint)throw Error('Stored delivery changed; operator inspection is required');
   return {slot:entry.slot,item,count:item.amount};
  });
  return this.plan(job,'COLLECTION',source,destination,this.allocate(pieces,destination,new Set(),true),manifest.storage);
 }
 private allocate(pieces:{slot:number;item:ItemStack;count:number}[],destination:Container,reserved:Set<number>,mergeExisting:boolean):{slot:number;item:ItemStack;count:number;to:number}[]{
  const virtual=new Map<number,ItemStack|undefined>(),moves:{slot:number;item:ItemStack;count:number;to:number}[]=[];
  for(let i=0;i<destination.size;i++){const item=destination.getItem(i);if(!reserved.has(i)&&(mergeExisting||!item))virtual.set(i,item);}
  for(const piece of pieces){
   let remaining=piece.count;
   for(const [slot,item] of virtual){
    if(!remaining)break;
    if(item&&!item.isStackableWith(piece.item))continue;
    const count=Math.min(remaining,piece.item.maxAmount-(item?.amount??0));if(count<=0)continue;
    moves.push({...piece,to:slot,count});remaining-=count;
    const after=(item??piece.item).clone();after.amount=(item?.amount??0)+count;virtual.set(slot,after);
   }
   if(remaining)throw new RequestCustodyError(mergeExisting?'INSUFFICIENT_ITEM_SPACE':'DESTINATION_FULL',mergeExisting?'Make room for the entire delivery before collecting. Nothing was moved.':'The poster’s request chest is full. Ask them to collect completed deliveries. Nothing was taken.');
  }
  return moves;
 }
 private plan(job:Readonly<SpecialRequest>,phase:'DELIVERY'|'COLLECTION',source:Container,destination:Container,pieces:{slot:number;item:ItemStack;count:number;to:number}[],stored?:StoredSlot[]):RequestCustodyPlan {
  const sources=new Map<number,string|undefined>(),targets=new Map<number,string|undefined>(),virtualSources=new Map<number,ItemStack|undefined>(),virtualTargets=new Map<number,ItemStack>();
  const prepared=pieces.map(p=>{
   if(!sources.has(p.slot)){const item=source.getItem(p.slot);if(fingerprint(item)!==fingerprint(p.item))throw Error('Source item changed during preparation');sources.set(p.slot,fingerprint(item));virtualSources.set(p.slot,item);}
   if(!targets.has(p.to))targets.set(p.to,fingerprint(destination.getItem(p.to)));
   const before=virtualSources.get(p.slot);if(!before||before.amount<p.count)throw Error('Source quantity changed during preparation');
   const existing=virtualTargets.get(p.to)??destination.getItem(p.to);
   const delivered=(existing??before).clone();delivered.amount=(existing?.amount??0)+p.count;
   const remainder=before.amount===p.count?undefined:before.clone();if(remainder)remainder.amount=before.amount-p.count;
   virtualSources.set(p.slot,remainder);virtualTargets.set(p.to,delivered);
   return {...p,delivered,remainder};
  });
  const manifest:TransferManifest={version:1,requestId:job.id,phase,storage:stored??[...virtualTargets].map(([slot,item])=>({slot,fingerprint:itemFingerprint(item)})),moves:prepared.map(p=>({from:p.slot,to:p.to,count:p.count}))};
  return {manifest:JSON.stringify(manifest),execute:()=>{
   for(const [slot,before] of sources)if(fingerprint(source.getItem(slot))!==before)return 'NO_EFFECT';
   for(const [slot,before] of targets)if(fingerprint(destination.getItem(slot))!==before)return 'NO_EFFECT';
   for(const p of prepared){
    source.setItem(p.slot,p.remainder);destination.setItem(p.to,p.delivered);
    if(fingerprint(source.getItem(p.slot))!==fingerprint(p.remainder)||fingerprint(destination.getItem(p.to))!==fingerprint(p.delivered))return 'AMBIGUOUS';
   }
   return 'COMPLETE';
  }};
 }
}
