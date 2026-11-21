import {FinancialGateway,type FinancialDraft} from './financial_gateway.js';
import {parseDateKey} from './lottery_schedule.js';
export interface HuntingCacheItem {readonly typeId:string;readonly amount:number;readonly potion?:'Swiftness'|'FireResistance';}
/** Server-created prizes, never a withdrawal from player escrow or a bundle. */
export const HUNTING_CACHE_ITEMS:readonly HuntingCacheItem[]=Object.freeze([
  ...Array.from({length:4},()=>({typeId:'minecraft:arrow',amount:64})),
  ...Array.from({length:2},()=>({typeId:'minecraft:cooked_beef',amount:64})),
  ...Array.from({length:4},()=>({typeId:'minecraft:shield',amount:1})),
  ...Array.from({length:4},()=>({typeId:'minecraft:potion',amount:1,potion:'Swiftness' as const})),
  ...Array.from({length:4},()=>({typeId:'minecraft:potion',amount:1,potion:'FireResistance' as const})),
  {typeId:'minecraft:web',amount:16},
].map(item=>Object.freeze(item)));
export const HUNTING_CACHE_CATALOG=JSON.stringify({version:1,source:'SERVER_WEEKLY_PRIZE',items:HUNTING_CACHE_ITEMS,potionDurationTicks:3600});
export interface HuntingCacheRecord {
  version:1;id:string;weekKey:string;teamId:string;teamName:string;leader:string;members:string[];recipient:string;
  createdAt:number;revision:number;catalog:string;indexedRecipients:string[];status:'PENDING'|'INTENT'|'HELD'|'DELIVERED';
  deliveryManifest?:string;deliveredAt?:number;assignment?:{operator:string;reason:string;at:number};
}
export interface HuntingCachePlan {
  readonly awardId:string;readonly recipient:string;readonly revision:number;readonly catalog:string;
  readonly manifest:string;readonly hasCapacity:boolean;readonly nativeQualified:boolean;
  deliver():'DELIVERED'|'NOT_DELIVERED'|'AMBIGUOUS';
}
const PAGE=16,index=(owner:string)=>`competition:cache_inbox:${owner}`,pageKey=(owner:string,page:number)=>`${index(owner)}:${page}`;
const cacheId=(week:string,team:string)=>`competition:cache:${week}:${team}`;
const account=(id:string)=>{if(typeof id!=='string'||!/^[-a-zA-Z0-9_:./]{1,160}$/.test(id))throw Error('Invalid cache account/team identity');};
const time=(now:number)=>{if(!Number.isSafeInteger(now)||now<0)throw Error('Invalid cache timestamp');};
function validate(record:HuntingCacheRecord|undefined,id:string):HuntingCacheRecord {
  if(!record)throw Error('Hunting cache entitlement is unavailable');parseDateKey(record.weekKey);account(record.teamId);account(record.leader);account(record.recipient);time(record.createdAt);
  if(record.version!==1||record.id!==id||id!==cacheId(record.weekKey,record.teamId)||record.catalog!==HUNTING_CACHE_CATALOG||
    typeof record.teamName!=='string'||!record.teamName||record.teamName.length>32||!Number.isSafeInteger(record.revision)||record.revision<1||
    !Array.isArray(record.members)||record.members.length<1||record.members.length>4||new Set(record.members).size!==record.members.length||
    !record.members.includes(record.leader)||!record.members.includes(record.recipient)||!Array.isArray(record.indexedRecipients)||record.indexedRecipients.length>4||
    new Set(record.indexedRecipients).size!==record.indexedRecipients.length||!record.indexedRecipients.includes(record.recipient)||record.indexedRecipients.some(id=>!record.members.includes(id))||
    !['PENDING','INTENT','HELD','DELIVERED'].includes(record.status))throw Error('Invalid hunting cache entitlement');
  record.members.forEach(account);
  if(record.deliveryManifest!==undefined&&(typeof record.deliveryManifest!=='string'||!record.deliveryManifest||record.deliveryManifest.length>14000))throw Error('Invalid cache delivery manifest');
  if(record.status!=='PENDING'&&!record.deliveryManifest)throw Error('Cache delivery intent is missing');
  if(record.status==='DELIVERED'){time(record.deliveredAt!);if(record.deliveredAt!<record.createdAt)throw Error('Invalid cache completion time');}
  else if(record.deliveredAt!==undefined)throw Error('Unfinished cache has a completion time');
  if(record.assignment){account(record.assignment.operator);time(record.assignment.at);if(typeof record.assignment.reason!=='string'||!record.assignment.reason||record.assignment.reason.length>200)throw Error('Invalid operator cache reassignment evidence');}
  return record;
}
function count(value:{count:number}|undefined):number {
  const total=value?.count??0;if(!Number.isSafeInteger(total)||total<0)throw Error('Invalid cache inbox directory');return total;
}
function appendRecipient(draft:FinancialDraft,owner:string,id:string):void {
  account(owner);const total=count(draft.data<{count:number}>(index(owner))),page=Math.floor(total/PAGE),key=pageKey(owner,page);
  const ids=draft.data<{ids:string[]}>(key)?.ids??[];
  if(!Array.isArray(ids)||ids.length!==total%PAGE||ids.some(id=>typeof id!=='string')||new Set(ids).size!==ids.length||ids.includes(id))throw Error('Invalid cache inbox page');
  if(!Number.isSafeInteger(total+1))throw Error('Cache inbox overflow');
  draft.state(key,{ids:[...ids,id]});draft.state(index(owner),{count:total+1});
}
export function queueHuntingCache(draft:FinancialDraft,input:{weekKey:string;teamId:string;teamName:string;leader:string;members:string[];createdAt:number}):void {
  const id=cacheId(input.weekKey,input.teamId);
  if(draft.hold(id))throw Error('Weekly team cache already exists');
  const record=validate({...input,version:1,id,recipient:input.leader,indexedRecipients:[input.leader],revision:1,catalog:HUNTING_CACHE_CATALOG,status:'PENDING'},id);
  draft.state(id,record);appendRecipient(draft,record.recipient,id);
}
export class WeeklyHuntingCaches<TItem=unknown> {
  constructor(readonly gateway:FinancialGateway<TItem>){}
  record(id:string):HuntingCacheRecord {return validate(this.gateway.read<HuntingCacheRecord>(id),id);}
  /** Explicit menu paging only. No per-tick load of historical cache records. */
  page(owner:string,page=0):{page:number;pages:number;records:HuntingCacheRecord[]} {
    account(owner);if(!Number.isSafeInteger(page)||page<0)throw Error('Invalid cache page');
    const total=count(this.gateway.read<{count:number}>(index(owner))),pages=Math.ceil(total/PAGE);
    if(page>=pages)return {page,pages,records:[]};
    const ids=this.gateway.read<{ids:string[]}>(pageKey(owner,page))?.ids;
    if(!Array.isArray(ids)||ids.length!==Math.min(PAGE,total-page*PAGE)||new Set(ids).size!==ids.length)throw Error('Cache inbox page missing or corrupt');
    return {page,pages,records:ids.map(id=>this.record(id)).filter(r=>(r.recipient===owner||r.leader===owner)&&r.status!=='DELIVERED')};
  }
  assign(actor:string,id:string,recipient:string,expectedRevision:number,now:number,operator?:{reason:string;assertAuthorized:()=>void}):void {
    time(now);account(actor);account(recipient);if(operator)operator.assertAuthorized();
    const current=this.record(id);
    if(current.status!=='PENDING'||current.revision!==expectedRevision||!current.members.includes(recipient)||(!operator&&actor!==current.leader))throw Error('Only the snapshot leader may designate a snapshot member before delivery');
    if(operator&&(typeof operator.reason!=='string'||!operator.reason.trim()||operator.reason.trim().length>200))throw Error('Record a short operator reassignment reason');
    const issuer=`cache_assignment:${actor}`;
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{id,recipient,expectedRevision},now},draft=>{
      if(operator)operator.assertAuthorized();draft.account(actor);
      const record=validate(draft.data<HuntingCacheRecord>(id),id);
      if(record.status!=='PENDING'||record.revision!==expectedRevision||(!operator&&actor!==record.leader)||!record.members.includes(recipient))throw Error('Cache assignment changed; reopen the menu');
      if(record.recipient!==recipient){record.recipient=recipient;if(!record.indexedRecipients.includes(recipient)){appendRecipient(draft,recipient,id);record.indexedRecipients.push(recipient);}}
      if(operator)record.assignment={operator:actor,reason:operator.reason.trim(),at:now};
      record.revision++;draft.state(id,record);return {assigned:true};
    });
  }
  claim(owner:string,id:string,plan:HuntingCachePlan,now:number):HuntingCacheRecord['status'] {
    time(now);const current=this.record(id);
    if(current.recipient!==owner)throw Error('This team cache is assigned to another snapshot member');
    if(current.status!=='PENDING')return current.status;
    if(!plan.nativeQualified)throw Error('Native hunting-cache delivery is not qualified');
    if(plan.awardId!==id||plan.recipient!==owner||plan.revision!==current.revision||plan.catalog!==current.catalog||
      typeof plan.manifest!=='string'||!plan.manifest||plan.manifest.length>14000)throw Error('Cache preparation does not match the saved entitlement');
    if(!plan.hasCapacity)return 'PENDING';
    const issuer=`cache_claim:${id}`,sequence=this.gateway.nextSequence(issuer);
    this.gateway.transact({issuer,sequence,body:{intent:true,revision:current.revision},now},draft=>{
      draft.account(owner);const record=validate(draft.data<HuntingCacheRecord>(id),id);
      if(record.status!=='PENDING'||record.recipient!==owner||record.revision!==current.revision)throw Error('Cache changed before delivery');
      record.status='INTENT';record.deliveryManifest=plan.manifest;record.revision++;draft.state(id,record);return {intent:true};
    });
    let outcome:'DELIVERED'|'NOT_DELIVERED'|'AMBIGUOUS'='AMBIGUOUS';try{outcome=plan.deliver();}catch{/* Held; do not repeat a possibly completed native write. */}
    return this.gateway.transact({issuer,sequence:sequence+1,body:{outcome},now},draft=>{
      const record=validate(draft.data<HuntingCacheRecord>(id),id);
      if(record.status!=='INTENT'||record.deliveryManifest!==plan.manifest||record.recipient!==owner)throw Error('Cache delivery intent changed');
      record.status=outcome==='DELIVERED'?'DELIVERED':outcome==='NOT_DELIVERED'?'PENDING':'HELD';
      if(record.status==='DELIVERED')record.deliveredAt=now;
      if(record.status==='PENDING')delete record.deliveryManifest;
      record.revision++;draft.state(id,record);return {status:record.status};
    }).status;
  }
  /** Native read-only observation of every saved destination; no observation
   * may create, repair, replace or redeliver any missing part of the prize. */
  acknowledgeObserved(owner:string,id:string,manifest:string,now:number):void {
    time(now);const current=this.record(id);
    if(current.recipient!==owner||!['INTENT','HELD','DELIVERED'].includes(current.status)||current.deliveryManifest!==manifest)throw Error('Cache observation does not match its saved delivery');
    const issuer=`cache_observed:${id}`;
    this.gateway.transact({issuer,sequence:1,body:{owner},now},draft=>{
      draft.account(owner);const record=validate(draft.data<HuntingCacheRecord>(id),id);
      if(record.recipient!==owner||!['INTENT','HELD','DELIVERED'].includes(record.status)||record.deliveryManifest!==manifest)throw Error('Cache observation changed');
      record.status='DELIVERED';record.deliveredAt=now;record.revision++;draft.state(id,record);return {acknowledged:true};
    });
  }
}
