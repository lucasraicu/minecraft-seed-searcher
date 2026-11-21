import {FinancialGateway,type FinancialDraft} from './financial_gateway.js';
export interface TrophyRecord {key:string;poster:string;target:string;hunter:string;streak:number;timestamp:number;status:'PENDING'|'INTENT'|'DELIVERED'|'HELD';manifest?:string;receiptId?:string;}
export interface TrophyPlan {manifest:string;hasCapacity:boolean;deliver():'DELIVERED'|'NOT_DELIVERED'|'AMBIGUOUS';}
const index=(owner:string)=>`combat:trophies:${owner}`;
function validate(record:TrophyRecord,key:string,owner:string):TrophyRecord {
 if(!record||record.key!==key||record.poster!==owner||!record.target||!record.hunter||!Number.isSafeInteger(record.streak)||record.streak<0||!Number.isSafeInteger(record.timestamp)||!['PENDING','INTENT','DELIVERED','HELD'].includes(record.status))throw Error('Invalid trophy entitlement');
 if(record.receiptId!==undefined&&(!/^T-[1-9]\d{0,15}$/.test(record.receiptId)||!Number.isSafeInteger(Number(record.receiptId.slice(2)))))throw Error('Invalid trophy receipt');
 return record;
}
export function queueTrophy(draft:FinancialDraft,record:Omit<TrophyRecord,'status'|'receiptId'>):void {
 if(draft.hold(record.key))throw Error('Trophy identity already used');
 const ids=draft.data<{ids:string[]}>(index(record.poster))?.ids??[];
 if(!Array.isArray(ids)||ids.length>256||new Set(ids).size!==ids.length)throw Error('Trophy entitlement capacity reached');
 const retained:string[]=[];
 for(const key of ids){const previous=validate(draft.data<TrophyRecord>(key)!,key,record.poster);if(ids.length>=64&&previous.status==='DELIVERED')draft.removeEmpty(key);else retained.push(key);}
 if(retained.length>=256)throw Error('Uncollected trophy capacity reached; operator review required');
 const counter=draft.data<{next:number}>('combat:trophy_receipts'),serial=counter===undefined?1:counter.next;
 if(!Number.isSafeInteger(serial)||serial<1||!Number.isSafeInteger(serial+1))throw Error('Trophy receipt counter needs review');
 const entitlement=validate({...record,status:'PENDING',receiptId:`T-${serial}`},record.key,record.poster);
 draft.state('combat:trophy_receipts',{next:serial+1});
 draft.state(record.key,entitlement);draft.state(index(record.poster),{ids:[...retained,record.key]});
}
export class CombatTrophies {
 constructor(readonly gateway:FinancialGateway){}
 records(owner:string):TrophyRecord[]{
  const ids=this.gateway.read<{ids:string[]}>(index(owner))?.ids??[];if(!Array.isArray(ids)||ids.length>256||new Set(ids).size!==ids.length)throw Error('Invalid trophy index');
  return ids.map(key=>validate(this.gateway.read<TrophyRecord>(key)!,key,owner));
 }
 /** Only the native observer may supply this exact saved manifest after finding
  * one matching receipt. This acknowledges delivery; it never writes an item. */
 acknowledgeObservedDelivery(owner:string,key:string,manifest:string,now:number):void {
  // Validate even before replay lookup: a repeated request must not accept a
  // different observed item. Full manifests stay in the authoritative record,
  // since a native head with long names/lore can exceed the replay-body limit.
  const current=validate(this.gateway.read<TrophyRecord>(key)!,key,owner);
  if(!current.receiptId||!current.manifest||current.manifest!==manifest||!['INTENT','HELD','DELIVERED'].includes(current.status))throw Error('Trophy delivery observation does not match saved intent');
  const issuer=`trophy_observed:${key}`;
  this.gateway.transact({issuer,sequence:1,body:{receiptId:current.receiptId},now},draft=>{
   draft.account(owner);const record=validate(draft.data<TrophyRecord>(key)!,key,owner);
   if(!record.receiptId||!record.manifest||record.manifest!==manifest||!['INTENT','HELD','DELIVERED'].includes(record.status))throw Error('Trophy delivery observation does not match saved intent');
   record.status='DELIVERED';draft.state(key,record);return {acknowledged:true};
  });
 }
 claim(owner:string,key:string,plan:TrophyPlan,now:number):TrophyRecord['status'] {
  const current=validate(this.gateway.read<TrophyRecord>(key)!,key,owner);
  if(current.status!=='PENDING')return current.status;
  if(!plan.hasCapacity)return 'PENDING';if(!plan.manifest||plan.manifest.length>4000)throw Error('Unverified trophy preparation');
  const issuer=`trophy_claim:${key}`,sequence=this.gateway.nextSequence(issuer);
  this.gateway.transact({issuer,sequence,body:{intent:true},now},draft=>{
   draft.account(owner);const record=validate(draft.data<TrophyRecord>(key)!,key,owner);if(record.status!=='PENDING')throw Error('Trophy changed');
   record.status='INTENT';record.manifest=plan.manifest;draft.state(key,record);return {intent:true};
  });
  let outcome:'DELIVERED'|'NOT_DELIVERED'|'AMBIGUOUS'='AMBIGUOUS';try{outcome=plan.deliver();}catch{}
  return this.gateway.transact({issuer,sequence:sequence+1,body:{outcome},now},draft=>{
   const record=validate(draft.data<TrophyRecord>(key)!,key,owner);if(record.status!=='INTENT'||record.manifest!==plan.manifest)throw Error('Trophy intent changed');
   record.status=outcome==='DELIVERED'?'DELIVERED':outcome==='NOT_DELIVERED'?'PENDING':'HELD';draft.state(key,record);return {status:record.status};
  }).status;
 }
}
