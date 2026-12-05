import { FinancialGateway } from './financial_gateway.js';
import { PlayerServices } from './player_services.js';
import { checkedCoins,checkedCoinSum } from './financial_state.js';
export interface RequestItemSpec {typeId:string;count:number;maxDamage?:number;enchantments?:Record<string,number>;}
export interface SpecialRequest {
 id:string;poster:string;reward:number;item:RequestItemSpec;createdAt:number;expiresAt:number;revision:number;
 status:'OPEN'|'DELIVERY_INTENT'|'COMPLETE'|'COLLECTION_INTENT'|'COLLECTED'|'CANCELLED'|'EXPIRED'|'HELD';
 rewardState:'FUNDED'|'PAID'|'REFUNDED';fulfiller?:string;manifest?:string;heldPhase?:'DELIVERY'|'COLLECTION';
}
export interface RequestCustodyPlan {readonly manifest:string;execute(): 'COMPLETE'|'NO_EFFECT'|'AMBIGUOUS';}
export type SpecialRequestErrorCode='REQUEST_UNAVAILABLE'|'REQUEST_NOT_COLLECTIBLE'|'REQUEST_CHANGED_BEFORE_CUSTODY'|'CUSTODY_NO_EFFECT'|'CUSTODY_HELD';
export class SpecialRequestError extends Error{constructor(readonly code:SpecialRequestErrorCode,message:string){super(message);}}
export interface RequestCustodyPort {
 prepareFulfillment(request:Readonly<SpecialRequest>,fulfiller:string):RequestCustodyPlan;
 prepareCollection(request:Readonly<SpecialRequest>):RequestCustodyPlan;
}
const INDEX='requests:index';
export function validateRequestItem(item:RequestItemSpec):void{
 if(!item||!/^minecraft:[a-z0-9_]+$/.test(item.typeId)||!Number.isSafeInteger(item.count)||item.count<1||item.count>3456)throw Error('Select a valid Minecraft item and whole quantity fitting the request chest');
 if(item.maxDamage!==undefined&&(!Number.isSafeInteger(item.maxDamage)||item.maxDamage<0))throw Error('Invalid durability requirement');
 if(item.enchantments&&(Object.keys(item.enchantments).length>20||Object.entries(item.enchantments).some(([id,n])=>!/^\w+$/.test(id)||!Number.isSafeInteger(n)||n<1||n>255)))throw Error('Invalid enchantment requirements');
}
export function validateSpecialRequest(job:SpecialRequest):SpecialRequest{
 if(!job||typeof job.id!=='string'||!job.id||typeof job.poster!=='string'||!job.poster||!Number.isSafeInteger(job.revision)||job.revision<1||
 !Number.isSafeInteger(job.createdAt)||job.createdAt<0||!Number.isSafeInteger(job.expiresAt)||job.expiresAt!==job.createdAt+259200000||
 !['OPEN','DELIVERY_INTENT','COMPLETE','COLLECTION_INTENT','COLLECTED','CANCELLED','EXPIRED','HELD'].includes(job.status)||!['FUNDED','PAID','REFUNDED'].includes(job.rewardState))throw Error('Corrupt Special Request');
 if(job.status==='HELD'&&((job.heldPhase!=='DELIVERY'&&job.heldPhase!=='COLLECTION')||job.rewardState!==(job.heldPhase==='DELIVERY'?'FUNDED':'PAID')))throw Error('Invalid held request phase');
 if(['DELIVERY_INTENT','COLLECTION_INTENT','COMPLETE','COLLECTED','HELD'].includes(job.status)&&
  (typeof job.fulfiller!=='string'||!job.fulfiller||job.fulfiller===job.poster||typeof job.manifest!=='string'||!job.manifest||job.manifest.length>12000))throw Error('Missing request custody identity');
 checkedCoins(job.reward,'request reward');if(!job.reward)throw Error('Empty request reward');validateRequestItem(job.item);
 if(['OPEN','DELIVERY_INTENT'].includes(job.status)&&job.rewardState!=='FUNDED')throw Error('Unfunded request state');
 if(['COMPLETE','COLLECTION_INTENT','COLLECTED'].includes(job.status)&&job.rewardState!=='PAID')throw Error('Unpaid completed request');
 if(['CANCELLED','EXPIRED'].includes(job.status)&&job.rewardState!=='REFUNDED')throw Error('Unrefunded terminal request');
 return job;
}
export class SpecialRequests {
 private lastExpiryAttempt?:string;
 constructor(readonly gateway:FinancialGateway,readonly services:PlayerServices,private readonly custody:RequestCustodyPort, private readonly reportExpiryError?:(id:string,error:unknown)=>void){}
 all():SpecialRequest[]{
  const ids=this.gateway.read<{ids:string[]}>(INDEX)?.ids??[];
  if(!Array.isArray(ids)||ids.length>1000||new Set(ids).size!==ids.length)throw Error('Invalid request index');
  const jobs=ids.map(id=>{
   if(typeof id!=='string'||!id.startsWith('request:'))throw Error('Invalid request record identity');
   const job=validateSpecialRequest(this.gateway.read<SpecialRequest>(id)!);
   if(job.id!==id)throw Error('Request index and record identity disagree');return job;
  });
  if(checkedCoinSum(jobs.filter(j=>j.rewardState==='FUNDED').map(j=>j.reward),'request liabilities')!==this.gateway.engine.getLedger().monetary.jobHeldCoins)throw Error('Request liabilities do not reconcile with the ledger');
  return jobs;
 }
 get(id:string):SpecialRequest{const job=this.all().find(j=>j.id===id);if(!job)throw new SpecialRequestError('REQUEST_UNAVAILABLE','Request unavailable or mismatched identity');return job;}
 heldRewards(accountId:string):number{return checkedCoinSum(this.all().filter(j=>j.poster===accountId&&j.rewardState==='FUNDED').map(j=>j.reward),'held request rewards');}
 post(poster:string,item:RequestItemSpec,reward:number,sequence:number,now:number):SpecialRequest{
  validateRequestItem(item);checkedCoins(reward,'reward');if(!reward)throw Error('Reward must be at least one coin');
  const id=`request:${poster}:${sequence}`;
  return this.gateway.transact({issuer:`requests_post:${poster}`,sequence,body:{item,reward},now},draft=>{
   const binding=this.services.binding(poster);if(!binding?.requestTier)throw Error('Enable Special Requests at a teller first');
   let jobs=this.all();
   if(jobs.length>=200){
    const eligible=jobs.filter(j=>['COLLECTED','CANCELLED','EXPIRED'].includes(j.status)&&j.rewardState!=='FUNDED'&&!draft.hold(`refund:${j.id}`)?.coins);
    const retired=eligible.slice(0,Math.max(0,jobs.length-100));
    const ids=new Set(retired.map(j=>j.id));
    for(const job of retired){draft.removeEmpty(job.id);draft.removeEmpty(`service:cursor:request_transfer:${job.id}`);}
    const archive=draft.data<{count:number;recent:string[]}>('requests:archive')??{count:0,recent:[]};
    draft.state('requests:archive',{count:archive.count+retired.length,recent:[...archive.recent,...retired.map(j=>j.id)].slice(-20)});
    jobs=jobs.filter(j=>!ids.has(j.id));
   }
   const open=jobs.filter(j=>['OPEN','DELIVERY_INTENT'].includes(j.status)||(j.status==='HELD'&&j.rewardState==='FUNDED'));
   if(open.length>=50||open.filter(j=>j.poster===poster).length>=binding.requestTier)throw Error('Open request limit reached');
   if(jobs.length>=1000)throw Error('Request capacity is occupied by unresolved deliveries; collect or resolve them before posting');
   draft.debit(poster,reward);draft.monetary.jobHeldCoins=checkedCoinSum([draft.monetary.jobHeldCoins,reward],'request funding');
   const job:SpecialRequest={id,poster,item,reward,createdAt:now,expiresAt:now+259200000,revision:1,status:'OPEN',rewardState:'FUNDED'};
   draft.state(id,job);draft.state(INDEX,{ids:[...jobs.map(j=>j.id),id]});return job;
  });
 }
 cancel(poster:string,id:string,sequence:number,revision:number,now:number,expired=false):void{
  this.gateway.transact({issuer:`requests_cancel:${poster}`,sequence,body:{id,revision,expired},now},draft=>{
   const job=validateSpecialRequest(draft.data<SpecialRequest>(id)!);
   if(job.poster!==poster||job.revision!==revision||job.status!=='OPEN'||(expired&&now<job.expiresAt))throw Error('Request changed or cannot be refunded');
   const account=draft.account(poster);
   const fits=checkedCoinSum([account.coins,account.pendingCoins,job.reward],'refund balance')<=this.gateway.engine.getConfig().maxBalanceCoins;
   if(fits)account.coins+=job.reward;
   else draft.put(`refund:${job.id}`,'PROTECTED_REFUND',job.reward,{kind:'REQUEST_REFUND',requestId:job.id},poster);
   draft.monetary.jobHeldCoins-=job.reward;
   job.status=expired?'EXPIRED':'CANCELLED';job.rewardState='REFUNDED';job.revision++;draft.state(id,job);return {refunded:job.reward};
  });
 }
 fulfill(fulfiller:string,id:string,revision:number,now:number):void{
  const job=this.get(id);
  if(job.poster===fulfiller||job.status!=='OPEN'||job.revision!==revision||now>=job.expiresAt)throw Error('Request changed, expired, or belongs to you');
  const recipient=this.gateway.engine.getAccount(fulfiller);
  if(!recipient||checkedCoinSum([recipient.coins,recipient.pendingCoins,job.reward],'pending earnings')>this.gateway.engine.getConfig().maxBalanceCoins)throw Error('Free bank balance capacity before fulfilling this request');
  const plan=this.custody.prepareFulfillment(job,fulfiller);
  this.transfer(job,fulfiller,plan,'DELIVERY',now);
 }
 collect(poster:string,id:string,revision:number,now:number):void{
  const job=this.get(id);if(job.poster!==poster||job.revision!==revision||job.status!=='COMPLETE')throw new SpecialRequestError('REQUEST_NOT_COLLECTIBLE','Delivery changed or cannot be collected');
  this.transfer(job,poster,this.custody.prepareCollection(job),'COLLECTION',now);
 }
 private transfer(job:SpecialRequest,actor:string,plan:RequestCustodyPlan,phase:'DELIVERY'|'COLLECTION',now:number):void{
  if(typeof plan.manifest!=='string'||!plan.manifest||plan.manifest.length>12000)throw Error('Native custody evidence unavailable or exceeds capacity');
  const issuer=`request_transfer:${job.id}`,seq=this.gateway.nextSequence(issuer),originalStatus=job.status;
  this.gateway.transact({issuer,sequence:seq,body:{phase,revision:job.revision,actor},now},draft=>{
   const current=validateSpecialRequest(draft.data<SpecialRequest>(job.id)!);
   if(current.revision!==job.revision||current.status!==originalStatus)throw new SpecialRequestError('REQUEST_CHANGED_BEFORE_CUSTODY','Request changed before custody');
   draft.account(actor);current.status=phase==='DELIVERY'?'DELIVERY_INTENT':'COLLECTION_INTENT';current.manifest=plan.manifest;
   current.heldPhase=phase;current.fulfiller=phase==='DELIVERY'?actor:current.fulfiller;current.revision++;draft.state(job.id,current);return {intent:true};
  });
  let outcome:'COMPLETE'|'NO_EFFECT'|'AMBIGUOUS'='AMBIGUOUS';try{outcome=plan.execute();}catch{}
  const settled=this.gateway.transact({issuer,sequence:seq+1,body:{phase,outcome,actor},now},draft=>{
   const current=validateSpecialRequest(draft.data<SpecialRequest>(job.id)!);
   if(current.manifest!==plan.manifest||current.status!==(phase==='DELIVERY'?'DELIVERY_INTENT':'COLLECTION_INTENT'))throw Error('Custody intent changed');
   if(outcome==='NO_EFFECT')current.status=originalStatus;
   else if(outcome==='AMBIGUOUS')current.status='HELD';
   else if(phase==='DELIVERY'){
    const account=draft.account(actor);
    if(checkedCoinSum([account.coins,account.pendingCoins,current.reward],'pending reward')>this.gateway.engine.getConfig().maxBalanceCoins){current.status='HELD';}
    else{account.pendingCoins+=current.reward;draft.monetary.jobHeldCoins-=current.reward;current.rewardState='PAID';current.status='COMPLETE';}
   }else current.status='COLLECTED';
   current.revision++;draft.state(job.id,current);return {status:current.status};
  });
  if(settled.status==='HELD')throw new SpecialRequestError('CUSTODY_HELD','Custody is held for operator review; do not retry');
  if(outcome!=='COMPLETE')throw new SpecialRequestError(outcome==='NO_EFFECT'?'CUSTODY_NO_EFFECT':'CUSTODY_HELD',outcome==='NO_EFFECT'?'Nothing transferred; capacity or item state changed':'Custody is held for operator review; do not retry');
 }
 expire(now:number):void{
  const expired=this.all().filter(job=>job.status==='OPEN'&&now>=job.expiresAt);
  const start=expired.findIndex(job=>job.id===this.lastExpiryAttempt)+1;
  for(let offset=0;offset<Math.min(4,expired.length);offset++){
   const job=expired[(start+offset)%expired.length];
   this.lastExpiryAttempt=job.id;
   try{this.cancel(job.poster,job.id,this.gateway.nextSequence(`requests_cancel:${job.poster}`),job.revision,now,true);}
   catch(error){
    if(!this.gateway.ready)throw error;
    this.reportExpiryError?.(job.id,error);
   }
  }
 }
}
