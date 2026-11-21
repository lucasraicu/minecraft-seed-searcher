import {FinancialGateway} from './financial_gateway.js';
import type {ItemPreview,LotRecord} from './types.js';
export interface RestockTemplate {
 id:string;owner:string;stallId:string;currentLotId:string;identity:string;ordinary:boolean;
 count:number;priceCoins:number;preview:ItemPreview;revision:number;generation:number;
 enabled:boolean;status:'READY'|'INTENT'|'HELD';manifest?:string;completedRestockedSales:number;lastCountedLotId?:string;
}
export interface RestockBuffer {
 key:string;owner:string;stallId:string;identity:string;fingerprint:string;count:number;
 ordinary:boolean;approvedTemplate?:string;manifest?:string;status:'INTENT'|'STORED'|'RESERVED'|'HELD'|'CONSUMED';
}
export interface RestockCustodyPlan {manifest:string;execute():'COMPLETE'|'NO_EFFECT'|'AMBIGUOUS';}
export interface RestockCustodyPort<TItem> {
 describeListing(lot:Readonly<LotRecord>):{identity:string;ordinary:boolean};
 prepareBuffer(owner:string,key:string,item:TItem,count:number,template:Readonly<RestockTemplate>):{buffer:Omit<RestockBuffer,'status'>;plan:RestockCustodyPlan};
 prepareReturn?(buffer:Readonly<RestockBuffer>):RestockCustodyPlan;
 prepareRestock(template:Readonly<RestockTemplate>,buffers:readonly RestockBuffer[],destinationKey:string):{plan:RestockCustodyPlan;remaining:readonly {key:string;count:number;fingerprint:string}[]};
}
const INDEX='restock:index',BUFFER_INDEX='restock:buffers';
/** Templates replace whole sold bundles; native plans may consume only explicitly
 * registered buffers. Existing listings/recovery slots are never candidates. */
export class AutomaticRestock<TItem> {
 constructor(readonly gateway:FinancialGateway,private readonly custody:RestockCustodyPort<TItem>){}
 templates():RestockTemplate[]{return this.records<RestockTemplate>(INDEX).map(t=>{
  if(!t||typeof t.owner!=='string'||typeof t.stallId!=='string'||typeof t.currentLotId!=='string'||!t.identity||typeof t.ordinary!=='boolean'||!Number.isSafeInteger(t.count)||t.count<1||!Number.isSafeInteger(t.priceCoins)||t.priceCoins<1||!Number.isSafeInteger(t.generation)||t.generation<0||!Number.isSafeInteger(t.revision)||t.revision<1||!Number.isSafeInteger(t.completedRestockedSales)||t.completedRestockedSales<0||typeof t.enabled!=='boolean'||!['READY','INTENT','HELD'].includes(t.status))throw Error('Invalid restock template');return t;
 });}
 buffers():RestockBuffer[]{return this.records<RestockBuffer>(BUFFER_INDEX).map(b=>{
  if(!b||!b.key||!b.owner||!b.stallId||!b.identity||!b.fingerprint||typeof b.ordinary!=='boolean'||!Number.isSafeInteger(b.count)||b.count<0||!['INTENT','STORED','RESERVED','HELD','CONSUMED'].includes(b.status)||(b.status==='STORED'&&b.count===0))throw Error('Invalid restock buffer');return b;
 });}
 private records<T extends {id?:string;key?:string}>(index:string):T[]{
  const ids=this.gateway.read<{ids:string[]}>(index)?.ids??[];
  if(!Array.isArray(ids)||ids.length>2000||new Set(ids).size!==ids.length)throw Error('Invalid restock index');
  return ids.map(id=>{if(typeof id!=='string'||!id.startsWith(index===INDEX?'restock:template:':'restock:buffer:'))throw Error('Invalid restock record identity');const value=this.gateway.read<T>(id);if(!value||(index===INDEX?value.id:value.key)!==id)throw Error('Missing or mismatched restock record');return value;});
 }
 create(owner:string,lotId:string,sequence:number,now:number):RestockTemplate {
  const lot=this.gateway.engine.getLedger().lots.get(lotId);
  if(!lot||lot.sellerAccountId!==owner||lot.status!=='ACTIVE')throw Error('Choose one of your active listings as the exact restock template');
  const description=this.custody.describeListing(lot),id=`restock:template:${owner}:${sequence}`;
  if(!description.identity)throw Error('Item identity cannot be verified');
  return this.gateway.transact({issuer:`restock_create:${owner}`,sequence,body:{lotId,revision:lot.revision},now},draft=>{
   draft.account(owner);const current=draft.lots.get(lotId),templates=this.templates();
   if(!current||current.revision!==lot.revision||current.status!=='ACTIVE'||current.sellerAccountId!==owner)throw Error('Listing changed');
   if(templates.some(t=>t.currentLotId===lotId))throw Error('This listing already has a restock template');
   if(templates.filter(t=>t.stallId===lot.stallId).length>=20)throw Error('Maximum twenty restock templates per stall');
   const template:RestockTemplate={id,owner,stallId:lot.stallId,currentLotId:lotId,identity:description.identity,ordinary:description.ordinary,count:lot.count,priceCoins:lot.priceCoins,preview:{...lot.itemPreview,amount:lot.count},revision:1,generation:0,enabled:true,status:'READY',completedRestockedSales:0};
   draft.state(id,template);draft.state(INDEX,{ids:[...templates.map(t=>t.id),id]});return template;
  });
 }
 setEnabled(owner:string,id:string,revision:number,enabled:boolean,sequence:number,now:number):void {
  this.gateway.transact({issuer:`restock_toggle:${owner}`,sequence,body:{id,revision,enabled},now},draft=>{
   draft.account(owner);const template=draft.data<RestockTemplate>(id);
   if(!template||template.owner!==owner||template.revision!==revision||template.status!=='READY')throw Error('Restock template changed or is held');
   template.enabled=enabled;template.revision++;draft.state(id,template);return {enabled};
  });
 }
 addBuffer(owner:string,id:string,item:TItem,count:number,sequence:number,now:number,approveSpecial=false):void {
  const template=this.templates().find(t=>t.id===id&&t.owner===owner);if(!template)throw Error('Restock template unavailable');
  const key=`restock:buffer:${owner}:${sequence}`;
  if(this.gateway.read<RestockBuffer>(key))throw Error('Buffer request was already submitted; inspect its saved status instead of adding again');
  const prepared=this.custody.prepareBuffer(owner,key,item,count,template),buffer=prepared.buffer;
  if(!prepared.plan.manifest||prepared.plan.manifest.length>12000)throw Error('Buffer native evidence unavailable or too large');
  if(buffer.key!==key||buffer.owner!==owner||buffer.stallId!==template.stallId||buffer.identity!==template.identity||!Number.isSafeInteger(buffer.count)||buffer.count<1||!buffer.fingerprint||buffer.ordinary!==template.ordinary)throw Error('Buffer item does not match the chosen template');
  if(!template.ordinary&&!approveSpecial)throw Error('Explicitly approve this individual special item for the template queue');
  if(!template.ordinary&&(buffer.count!==1||template.count!==1))throw Error('Special-item queues approve one individual item at a time');
  this.gateway.transact({issuer:`restock_buffer:${owner}`,sequence,body:{id,count,approveSpecial},now},draft=>{
   draft.account(owner);const buffers=this.buffers();if(buffers.length>=2000)throw Error('Buffer history capacity reached; operator review required');
   draft.state(key,{...buffer,approvedTemplate:template.ordinary?undefined:id,manifest:prepared.plan.manifest,status:'INTENT'});draft.state(BUFFER_INDEX,{ids:[...buffers.map(b=>b.key),key]});return {intent:true};
  });
  let outcome:'COMPLETE'|'NO_EFFECT'|'AMBIGUOUS'='AMBIGUOUS';try{outcome=prepared.plan.execute();}catch{}
  this.gateway.transact({issuer:`restock_buffer_ack:${key}`,sequence:1,body:{outcome},now},draft=>{
   const current=draft.data<RestockBuffer>(key);if(!current||current.status!=='INTENT')throw Error('Buffer custody intent changed');
   current.status=outcome==='COMPLETE'?'STORED':outcome==='NO_EFFECT'?'CONSUMED':'HELD';if(outcome==='NO_EFFECT')current.count=0;draft.state(key,current);return {status:current.status};
  });
  if(outcome!=='COMPLETE')throw Error(outcome==='NO_EFFECT'?'No stock was deposited':'Buffer transfer held for operator inspection; do not retry');
 }
 returnBuffer(owner:string,key:string,sequence:number,now:number):void {
  const buffer=this.buffers().find(b=>b.key===key&&b.owner===owner);
  if(!buffer||buffer.status!=='STORED')throw Error('Buffer is unavailable or held in another transfer');
  if(!this.custody.prepareReturn)throw Error('Native buffer return is unavailable');
  const plan=this.custody.prepareReturn(buffer);
  if(!plan.manifest||plan.manifest.length>12000)throw Error('Buffer return evidence unavailable');
  this.gateway.transact({issuer:`restock_return:${owner}`,sequence,body:{key,fingerprint:buffer.fingerprint},now},draft=>{
   draft.account(owner);const current=draft.data<RestockBuffer>(key);
   if(!current||current.status!=='STORED'||current.fingerprint!==buffer.fingerprint)throw Error('Buffer changed');
   current.status='RESERVED';current.manifest=plan.manifest;draft.state(key,current);return {intent:true};
  });
  let outcome:'COMPLETE'|'NO_EFFECT'|'AMBIGUOUS'='AMBIGUOUS';try{outcome=plan.execute();}catch{}
  const issuer=`restock_return_ack:${key}`;
  this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{outcome},now},draft=>{
   const current=draft.data<RestockBuffer>(key);if(!current||current.status!=='RESERVED'||current.manifest!==plan.manifest)throw Error('Buffer return intent changed');
   current.status=outcome==='COMPLETE'?'CONSUMED':outcome==='NO_EFFECT'?'STORED':'HELD';if(outcome==='COMPLETE')current.count=0;draft.state(key,current);return {status:current.status};
  });
  if(outcome!=='COMPLETE')throw Error(outcome==='NO_EFFECT'?'Nothing returned; inventory or stock changed':'Buffer return held for operator inspection; do not retry');
  const drained=this.gateway.engine.reconcileDrainedStorage();if(!drained.ok)throw Error(drained.error.message);
 }
 reprice(owner:string,id:string,revision:number,lotRevision:number,price:number,sequence:number,now:number):void {
  const config=this.gateway.engine.getConfig();if(!Number.isSafeInteger(price)||price<config.minPriceCoins||price>config.maxPriceCoins)throw Error('Invalid restock price');
  this.gateway.transact({issuer:`restock_price:${owner}`,sequence,body:{id,revision,lotRevision,price},now},draft=>{
   draft.account(owner);const current=draft.data<RestockTemplate>(id);
   if(!current||current.owner!==owner||current.revision!==revision||current.status!=='READY')throw Error('Restock template changed');
   const lot=draft.lots.get(current.currentLotId);if(!lot||lot.revision!==lotRevision||lot.status!=='ACTIVE'||lot.sellerAccountId!==owner)throw Error('Listing changed');
   lot.priceCoins=price;lot.revision++;lot.updatedAt=now;current.priceCoins=price;current.revision++;draft.state(id,current);return {price};
  });
 }
 recordCompletedSales(now:number):void {
  const ledger=this.gateway.engine.getLedger();
  for(const template of this.templates()){
   if(template.generation<1||template.lastCountedLotId===template.currentLotId)continue;
   const lot=ledger.lots.get(template.currentLotId);
   if(lot?.status!=='SOLD'||!ledger.operations.some(op=>op.type==='BUY'&&op.details.lotId===lot.lotId&&op.details.saleCompleted===true))continue;
   const issuer=`restock_sale:${template.id}`;
   this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{lotId:lot.lotId},now},draft=>{
    const current=draft.data<RestockTemplate>(template.id);if(!current||current.currentLotId!==lot.lotId)throw Error('Restocked sale changed');
    if(current.lastCountedLotId!==lot.lotId){current.completedRestockedSales++;current.lastCountedLotId=lot.lotId;current.revision++;draft.state(current.id,current);}
    return {completed:true};
   });
  }
 }
 refill(id:string,now:number):boolean {
  const template=this.templates().find(t=>t.id===id);if(!template||!template.enabled||template.status!=='READY')return false;
  const ledger=this.gateway.engine.getLedger(),lot=ledger.lots.get(template.currentLotId),stall=ledger.stalls.get(template.stallId);
  if(!lot||lot.status!=='SOLD'||!stall||stall.status!=='ACTIVE'||stall.ownerAccountId!==template.owner)return false;
  // A quarantined/partially delivered SOLD bundle must not create replacement stock.
  if(!ledger.operations.some(op=>op.type==='BUY'&&op.details.lotId===lot.lotId&&op.details.saleCompleted===true))return false;
  const limit=Math.min(stall.tier??5,this.gateway.engine.getConfig().maxLotsPerStall);
  if(stall.lotIds.filter(id=>ledger.lots.get(id)?.status==='ACTIVE').length>=limit)return false;
  const buffers=this.buffers().filter(b=>b.owner===template.owner&&b.stallId===template.stallId&&b.status==='STORED'&&b.identity===template.identity&&(template.ordinary?b.ordinary:b.approvedTemplate===template.id));
  if(buffers.reduce((n,b)=>n+b.count,0)<template.count)return false;
  const lotId=`restock_${template.id.replace(/:/g,'_')}_${template.generation+1}`,destinationKey=`esc_${template.stallId}_${lotId}`;
  const prepared=this.custody.prepareRestock(template,buffers,destinationKey);
  if(!prepared.plan.manifest||prepared.plan.manifest.length>12000)throw Error('Restock native evidence unavailable or too large');
  const remaining=new Map(prepared.remaining.map(b=>[b.key,b]));
  if(remaining.size!==prepared.remaining.length||prepared.remaining.some(b=>!buffers.some(original=>original.key===b.key)||!Number.isSafeInteger(b.count)||b.count<0||!b.fingerprint))throw Error('Invalid remaining buffer evidence');
  const before=buffers.reduce((n,b)=>n+b.count,0),after=buffers.reduce((n,b)=>n+(remaining.get(b.key)?.count??b.count),0);
  if(prepared.remaining.some(b=>b.count>buffers.find(original=>original.key===b.key)!.count))throw Error('A restock plan cannot increase buffer quantities');
  if(before-after!==template.count)throw Error('Native restock plan must consume exactly the seller bundle quantity');
  const issuer=`restock_refill:${id}`,sequence=this.gateway.nextSequence(issuer);
  this.gateway.transact({issuer,sequence,body:{revision:template.revision,lotId},now},draft=>{
   draft.account(template.owner);const current=draft.data<RestockTemplate>(id),old=draft.lots.get(template.currentLotId);
   if(!current||current.revision!==template.revision||current.status!=='READY'||old?.status!=='SOLD')throw Error('Restock state changed');
   for(const key of remaining.keys()){
    const buffer=draft.data<RestockBuffer>(key),observed=buffers.find(b=>b.key===key)!;
    if(!buffer||buffer.status!=='STORED'||buffer.count!==observed.count||buffer.fingerprint!==observed.fingerprint)throw Error('Buffer changed before reservation');
    buffer.status='RESERVED';draft.state(key,buffer);
   }
   current.status='INTENT';current.manifest=prepared.plan.manifest;current.revision++;draft.state(id,current);return {intent:true};
  });
  let outcome:'COMPLETE'|'NO_EFFECT'|'AMBIGUOUS'='AMBIGUOUS';try{outcome=prepared.plan.execute();}catch{}
  this.gateway.transact({issuer,sequence:sequence+1,body:{outcome,lotId},now},draft=>{
   const current=draft.data<RestockTemplate>(id);if(!current||current.status!=='INTENT'||current.manifest!==prepared.plan.manifest)throw Error('Restock intent changed');
   if(outcome==='COMPLETE'){
    const target=draft.stalls.get(template.stallId);if(!target||target.ownerAccountId!==template.owner||target.status!=='ACTIVE')throw Error('Restock stall changed after native transfer');
    for(const [key,remainder] of remaining){const b=draft.data<RestockBuffer>(key);if(!b||b.status!=='RESERVED')throw Error('Buffer ownership changed');b.count=remainder.count;b.fingerprint=remainder.fingerprint;b.status=b.count?'STORED':'CONSUMED';draft.state(key,b);}
    draft.lots.set(lotId,{lotId,stallId:template.stallId,sellerAccountId:template.owner,count:template.count,priceCoins:template.priceCoins,itemPreview:template.preview,escrowSlotKey:destinationKey,status:'ACTIVE',revision:1,createdAt:now,updatedAt:now});
    target.lotIds.push(lotId);target.revision++;target.updatedAt=now;
    current.generation++;current.currentLotId=lotId;
   }
   if(outcome!=='COMPLETE')for(const key of remaining.keys()){
    const buffer=draft.data<RestockBuffer>(key);if(!buffer||buffer.status!=='RESERVED')throw Error('Reserved buffer changed');
    buffer.status=outcome==='AMBIGUOUS'?'HELD':'STORED';draft.state(key,buffer);
   }
   current.status=outcome==='AMBIGUOUS'?'HELD':'READY';current.revision++;draft.state(id,current);return {status:current.status};
  });
  if(outcome==='AMBIGUOUS')throw Error('Restock custody held for inspection; no automatic retry');return outcome==='COMPLETE';
 }
}
