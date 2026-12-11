import {validateListingCatalog,type ListingCatalog,type ListingCopy} from './market_listing.js';
import {FinancialGateway} from './financial_gateway.js';
import type {ItemPreview,LotRecord} from './types.js';
export interface RestockTemplate {
 catalog?:ListingCatalog;componentOrdinary?:boolean[];
 id:string;owner:string;stallId:string;currentLotId:string;identity:string;ordinary:boolean;
 count:number;priceCoins:number;preview:ItemPreview;revision:number;generation:number;
 enabled:boolean;status:'READY'|'INTENT'|'HELD';manifest?:string;completedRestockedSales:number;lastCountedLotId?:string;lastCountedCompletionSequence?:number;countedLotRestocks?:number;
}
export interface RestockBuffer {
 key:string;owner:string;stallId:string;identity:string;fingerprint:string;count:number;
 ordinary:boolean;approvedTemplate?:string;manifest?:string;status:'INTENT'|'STORED'|'RESERVED'|'HELD'|'CONSUMED';
}
export interface RestockCustodyPlan {manifest:string;execute():'COMPLETE'|'NO_EFFECT'|'AMBIGUOUS';}
export interface RestockCustodyPort<TItem> {
 describeListing(lot:Readonly<LotRecord>):{identity:string;ordinary:boolean;catalog?:ListingCatalog;componentOrdinary?:boolean[]};
 prepareBuffer(owner:string,key:string,item:TItem,count:number,template:Readonly<RestockTemplate>):{buffer:Omit<RestockBuffer,'status'>;plan:RestockCustodyPlan};
 prepareCatalogRestock?(template:Readonly<RestockTemplate>,buffers:readonly RestockBuffer[],copyId:string):{copy:ListingCopy;plan:RestockCustodyPlan;remaining:readonly {key:string;count:number;fingerprint:string}[]};
 prepareReturn?(buffer:Readonly<RestockBuffer>):RestockCustodyPlan;
 prepareRestock(template:Readonly<RestockTemplate>,buffers:readonly RestockBuffer[],destinationKey:string):{plan:RestockCustodyPlan;remaining:readonly {key:string;count:number;fingerprint:string}[]};
}
const INDEX='restock:index',BUFFER_INDEX='restock:buffers';
const EMPTY_BUFFERS:readonly Readonly<RestockBuffer>[] = Object.freeze([]);
export interface RestockBufferShortlist {
 readonly generation:number;
 readonly totalScanned:number;
 readonly buffers:readonly Readonly<RestockBuffer>[];
 hasStoredFor(owner:string,stallId:string):boolean;
 forOwnerStall(owner:string,stallId:string):readonly Readonly<RestockBuffer>[];
}
/** Templates replace whole sold bundles; native plans may consume only explicitly
 * registered buffers. Existing listings/recovery slots are never candidates. */
export class AutomaticRestock<TItem> {
 private templateCache?:{generation:number;indexHold:unknown;indexRevision:number;holdsSize:number;templates:readonly Readonly<RestockTemplate>[]};
 private shortlistCache?:{generation:number;indexHold:unknown;indexRevision:number;holdsSize:number;shortlist:RestockBufferShortlist};
 constructor(readonly gateway:FinancialGateway,private readonly custody:RestockCustodyPort<TItem>,private readonly catalogQualified:()=>boolean=()=>false){}
 private validateTemplate(t:RestockTemplate):RestockTemplate {
  if(!t||typeof t.owner!=='string'||typeof t.stallId!=='string'||typeof t.currentLotId!=='string'||!t.identity||typeof t.ordinary!=='boolean'||!Number.isSafeInteger(t.count)||t.count<1||!Number.isSafeInteger(t.priceCoins)||t.priceCoins<1||!Number.isSafeInteger(t.generation)||t.generation<0||!Number.isSafeInteger(t.revision)||t.revision<1||!Number.isSafeInteger(t.completedRestockedSales)||t.completedRestockedSales<0||typeof t.enabled!=='boolean'||!['READY','INTENT','HELD'].includes(t.status))throw Error('Invalid restock template');
  if(t.catalog){validateListingCatalog(t.catalog,t.priceCoins);if(t.catalog.stock.length||!Array.isArray(t.componentOrdinary)||t.componentOrdinary.length!==t.catalog.components.length||t.componentOrdinary.some(value=>typeof value!=='boolean')||t.catalog.components.reduce((sum,c)=>sum+c.quantity,0)!==t.count)throw Error('Invalid composite restock template');}
  return t;
 }
 private validateBuffer(b:RestockBuffer):RestockBuffer {
  if(!b||!b.key||!b.owner||!b.stallId||!b.identity||!b.fingerprint||typeof b.ordinary!=='boolean'||!Number.isSafeInteger(b.count)||b.count<0||!['INTENT','STORED','RESERVED','HELD','CONSUMED'].includes(b.status)||(b.status==='STORED'&&b.count===0))throw Error('Invalid restock buffer');
  return b;
 }
 private readIds(index:string):string[]{
  const ids=this.gateway.read<{ids:string[]}>(index)?.ids??[];
  if(!Array.isArray(ids)||ids.length>2000||new Set(ids).size!==ids.length)throw Error('Invalid restock index');
  const prefix=index===INDEX?'restock:template:':'restock:buffer:';
  for(const id of ids)if(typeof id!=='string'||!id.startsWith(prefix))throw Error('Invalid restock record identity');
  return ids;
 }
 private readRecord<T extends {id?:string;key?:string}>(index:string,id:string):T{
  const value=this.gateway.read<T>(id);
  if(!value||(index===INDEX?value.id:value.key)!==id)throw Error('Missing or mismatched restock record');
  return value;
 }
 templates():RestockTemplate[]{return this.records<RestockTemplate>(INDEX).map(t=>this.validateTemplate(t));}
 buffers():RestockBuffer[]{return this.records<RestockBuffer>(BUFFER_INDEX).map(b=>this.validateBuffer(b));}
 private records<T extends {id?:string;key?:string}>(index:string):T[]{
  return this.readIds(index).map(id=>this.readRecord<T>(index,id));
 }
 /** Returns one frozen template snapshot per stable observation for read-only tick checks. */
 observeTemplates():readonly Readonly<RestockTemplate>[]{
  const ledger=this.gateway.engine.getLedger(),indexHold=ledger.publicHolds.get(INDEX),indexRevision=indexHold?.revision??0,holdsSize=ledger.publicHolds.size;
  if(this.templateCache&&this.templateCache.generation===ledger.generation&&this.templateCache.indexHold===indexHold&&this.templateCache.indexRevision===indexRevision&&this.templateCache.holdsSize===holdsSize){
   return this.templateCache.templates;
  }
  const templates=Object.freeze(this.templates().map(t=>Object.freeze({...t})));
  this.templateCache={generation:ledger.generation,indexHold,indexRevision,holdsSize,templates};
  return templates;
 }
 /** Returns one read-only shortlisted STORED buffer snapshot per stable observation. Never use for actual reservations. */
 shortlistedBuffers():RestockBufferShortlist {
  const ledger=this.gateway.engine.getLedger(),indexHold=ledger.publicHolds.get(BUFFER_INDEX),indexRevision=indexHold?.revision??0,holdsSize=ledger.publicHolds.size;
  if(this.shortlistCache&&this.shortlistCache.generation===ledger.generation&&this.shortlistCache.indexHold===indexHold&&this.shortlistCache.indexRevision===indexRevision&&this.shortlistCache.holdsSize===holdsSize){
   return this.shortlistCache.shortlist;
  }
  const ids=this.readIds(BUFFER_INDEX),stored:Readonly<RestockBuffer>[]=[],byOwnerStall=new Map<string,Readonly<RestockBuffer>[]>();
  for(const id of ids){
   const b=this.validateBuffer(this.readRecord<RestockBuffer>(BUFFER_INDEX,id));
   if(b.status!=='STORED'||b.count<=0)continue;
   const frozen=Object.freeze({...b});
   stored.push(frozen);
   const groupKey=`${b.owner}\0${b.stallId}`;
   let group=byOwnerStall.get(groupKey);
   if(!group){group=[];byOwnerStall.set(groupKey,group);}
   group.push(frozen);
  }
  const frozenByOwnerStall=new Map<string,readonly Readonly<RestockBuffer>[]>();
  for(const [k,group] of byOwnerStall)frozenByOwnerStall.set(k,Object.freeze(group));
  const buffers=Object.freeze(stored);
  const shortlist:RestockBufferShortlist=Object.freeze({
   generation:ledger.generation,
   totalScanned:ids.length,
   buffers,
   hasStoredFor:(owner:string,stallId:string)=>frozenByOwnerStall.has(`${owner}\0${stallId}`),
   forOwnerStall:(owner:string,stallId:string)=>frozenByOwnerStall.get(`${owner}\0${stallId}`)??EMPTY_BUFFERS,
  });
  this.shortlistCache={generation:ledger.generation,indexHold,indexRevision,holdsSize,shortlist};
  return shortlist;
 }
 create(owner:string,lotId:string,sequence:number,now:number):RestockTemplate {
  const lot=this.gateway.engine.getLedger().lots.get(lotId);
  if(lot&&!this.gateway.engine.isStallCustodyReady(lot.stallId))throw Error('Recall listing shelf originals before creating a restock template');
  if(!lot||lot.sellerAccountId!==owner||lot.status!=='ACTIVE')throw Error('Choose one of your active listings as the exact restock template');
  if(lot.catalog&&(this.catalogQualified()!==true||!this.custody.prepareCatalogRestock))throw Error('Composite restocking is awaiting qualification');
  const shop=this.gateway.engine.getLedger().stalls.get(lot.stallId);if(!shop||shop.status!=='ACTIVE'||shop.ownerAccountId!==owner||lot.catalog&&(lot.catalog.kind==='PACK'||lot.catalog.components.length>1)&&(shop.tier??5)!==20)throw Error('Active shop ownership or pack entitlement changed');
  const description=this.custody.describeListing(lot),id=`restock:template:${owner}:${sequence}`;
  if(!description.identity)throw Error('Item identity cannot be verified');
  this.gateway.transact({issuer:`restock_create:${owner}`,sequence,body:{lotId,revision:lot.revision},now},draft=>{
   const seller=draft.account(owner),current=draft.lots.get(lotId),templates=this.templates();
   if(!current||current.revision!==lot.revision||current.status!=='ACTIVE'||current.sellerAccountId!==owner)throw Error('Listing changed');
   if(templates.some(t=>t.currentLotId===lotId))throw Error('This listing already has a restock template');
   if(templates.filter(t=>t.stallId===lot.stallId).length>=20)throw Error('Maximum twenty restock templates per stall');
   const template:RestockTemplate={...(description.catalog?{catalog:{...description.catalog,stock:[]},componentOrdinary:description.componentOrdinary}:{}),id,owner,stallId:lot.stallId,currentLotId:lotId,identity:description.identity,ordinary:description.ordinary,count:lot.count,priceCoins:lot.priceCoins,preview:{...lot.itemPreview,amount:lot.count},revision:1,generation:0,enabled:true,status:'READY',completedRestockedSales:0,countedLotRestocks:lot.deliveredRestockSales??0,lastCountedCompletionSequence:seller.salesCompletionSequence??0};
   // Exact component metadata belongs in the existing template state. Returning
   // it again as a cursor receipt exceeds the shared1600-byte receipt bound for
   // real native potion/shield identities and duplicates the entire catalog.
   draft.state(id,template);draft.state(INDEX,{ids:[...templates.map(t=>t.id),id]});return {id};
  });
  const saved=this.templates().find(template=>template.id===id);if(!saved)throw Error('Committed restock template is unavailable');return saved;
 }
 setEnabled(owner:string,id:string,revision:number,enabled:boolean,sequence:number,now:number):void {
  this.gateway.transact({issuer:`restock_toggle:${owner}`,sequence,body:{id,revision,enabled},now},draft=>{
   draft.account(owner);const template=draft.data<RestockTemplate>(id);
   if(!template||template.owner!==owner||template.revision!==revision||template.status!=='READY')throw Error('Restock template changed or is held');
   template.enabled=enabled;template.revision++;draft.state(id,template);return {enabled};
  });
 }
 deleteTemplate(owner:string,id:string,revision:number,sequence:number,now:number):void {
  this.gateway.transact({issuer:`restock_delete:${owner}`,sequence,body:{id,revision},now},draft=>{
   const seller=draft.account(owner),template=draft.data<RestockTemplate>(id),templates=this.templates();
   if(!template||template.owner!==owner||template.revision!==revision||template.status!=='READY'||
      !templates.some(t=>t.id===id))throw Error('Restock template changed or is held');
   if(draft.stalls.get(template.stallId)?.ownerAccountId!==owner)throw Error('Stall ownership changed');
   const identities=new Set(template.catalog?.components.map(c=>c.identity)??[template.identity]);
   const held=this.buffers().some(b=>b.owner===owner&&b.stallId===template.stallId&&
    (b.approvedTemplate===id||b.ordinary&&identities.has(b.identity))&&['RESERVED','INTENT','HELD'].includes(b.status));
   if(held)throw Error('Resolve the interrupted buffer transfer before deleting this template');
   if(!seller.hasSoldRestockedStock){
    // Older worlds may have a delivered sale whose periodic milestone count has not run yet.
    const delivered=template.completedRestockedSales>0||this.gateway.engine.getLedger().operations.some(op=>
     op.type==='BUY'&&op.details.lotId===template.currentLotId&&op.details.saleCompleted===true&&
     (Number(op.details.restockedCopies)>0||!template.catalog&&template.generation>0));
    if(delivered){seller.hasSoldRestockedStock=true;seller.revision++;seller.updatedAt=now;}
   }
   draft.state(INDEX,{ids:templates.filter(t=>t.id!==id).map(t=>t.id)});
   draft.removeEmpty(id);return {deleted:true};
  });
 }
 addBuffer(owner:string,id:string,item:TItem,count:number,sequence:number,now:number,approveSpecial=false):void {
  const template=this.templates().find(t=>t.id===id&&t.owner===owner);if(!template)throw Error('Restock template unavailable');
  const shop=this.gateway.engine.getLedger().stalls.get(template.stallId);if(!shop||shop.ownerAccountId!==owner||shop.status!=='ACTIVE'||template.catalog&&(template.catalog.kind==='PACK'||template.catalog.components.length>1)&&(shop.tier??5)!==20)throw Error('Active shop ownership or pack entitlement changed');
  const key=`restock:buffer:${owner}:${sequence}`;
  if(this.gateway.read<RestockBuffer>(key))throw Error('Buffer request was already submitted; inspect its saved status instead of adding again');
  const prepared=this.custody.prepareBuffer(owner,key,item,count,template),buffer=prepared.buffer;
  if(!prepared.plan.manifest||prepared.plan.manifest.length>12000)throw Error('Buffer native evidence unavailable or too large');
  if(template.catalog&&this.catalogQualified()!==true)throw Error('Composite restocking is awaiting qualification');
  const component=template.catalog?.components.findIndex(c=>c.identity===buffer.identity),ordinary=template.catalog?(component!==undefined&&component>=0?template.componentOrdinary![component]:undefined):template.ordinary;
  if(buffer.key!==key||buffer.owner!==owner||buffer.stallId!==template.stallId||(template.catalog?ordinary===undefined:buffer.identity!==template.identity))throw Error('Buffer item does not match the chosen template');
  if(!Number.isSafeInteger(buffer.count)||buffer.count<1||!buffer.fingerprint||buffer.ordinary!==ordinary)throw Error('Buffer item does not match the chosen template');
  if(!ordinary&&!approveSpecial)throw Error('Explicitly approve this individual special item for the template queue');
  if(!ordinary&&!template.catalog&&(buffer.count!==1||template.count!==1))throw Error('Special-item queues approve one individual item at a time');
  this.gateway.transact({issuer:`restock_buffer:${owner}`,sequence,body:{id,count,approveSpecial},now},draft=>{
   draft.account(owner);const buffers=this.buffers();if(buffers.length>=2000)throw Error('Buffer history capacity reached; operator review required');
   draft.state(key,{...buffer,approvedTemplate:ordinary?undefined:id,manifest:prepared.plan.manifest,status:'INTENT'});draft.state(BUFFER_INDEX,{ids:[...buffers.map(b=>b.key),key]});return {intent:true};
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
  const guardedTemplate=this.templates().find(row=>row.id===id);if(guardedTemplate&&!this.gateway.engine.isStallCustodyReady(guardedTemplate.stallId))throw Error('Recall listing shelf originals before repricing');
  const config=this.gateway.engine.getConfig();if(!Number.isSafeInteger(price)||price<config.minPriceCoins||price>config.maxPriceCoins)throw Error('Invalid restock price');
  this.gateway.transact({issuer:`restock_price:${owner}`,sequence,body:{id,revision,lotRevision,price},now},draft=>{
   draft.account(owner);const current=draft.data<RestockTemplate>(id);
   if(!current||current.owner!==owner||current.revision!==revision||current.status!=='READY')throw Error('Restock template changed');
   const lot=draft.lots.get(current.currentLotId);if(!lot||lot.revision!==lotRevision||lot.status!=='ACTIVE'||lot.sellerAccountId!==owner)throw Error('Listing changed');
   if (lot.catalog) lot.catalog.offers = [];
   if (current.catalog) current.catalog.offers = [];
   lot.priceCoins=price;lot.revision++;lot.updatedAt=now;current.priceCoins=price;current.revision++;draft.state(id,current);return {price};
  });
 }
 recordCompletedSales(now:number):void {
  const ledger=this.gateway.engine.getLedger();
  for(const template of this.observeTemplates()){
   const lot=ledger.lots.get(template.currentLotId);
   if(template.catalog){
    const counted=template.countedLotRestocks??0,total=lot?.deliveredRestockSales??0;
    if(!Number.isSafeInteger(counted)||counted<0||total<counted)throw Error('Restock sale counter is inconsistent');
    // Earlier worlds only recorded completions in the audit history. Import
    // surviving pre-upgrade receipts once, separately from the new durable count.
    const cutoff=template.lastCountedCompletionSequence??0;
    const oldSequences=ledger.operations.filter(op=>op.type==='BUY'&&op.details.lotId===template.currentLotId&&
     op.details.saleCompleted===true&&op.details.lotSaleRecorded!==true&&Number(op.details.restockedCopies)>0)
     .map(op=>(op.details.saleReceipt as {completionSequence?:number}|undefined)?.completionSequence)
     .filter((n):n is number=>Number.isSafeInteger(n)&&n!>cutoff);
    const added=total-counted+oldSequences.length;
    if(added){
     const issuer=`restock_sale:${template.id}`,through=Math.max(cutoff,...oldSequences);
     this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{through,total},now},draft=>{
      const current=draft.data<RestockTemplate>(template.id);
      if(!current||current.revision!==template.revision)throw Error('Saved restocked sale progress changed');
      current.completedRestockedSales+=added;current.lastCountedCompletionSequence=through;current.countedLotRestocks=total;
      current.revision++;draft.state(current.id,current);return {completed:added};
     });
    }
    continue;
   }
   if(template.generation<1||template.lastCountedLotId===template.currentLotId)continue;
   if(lot?.status!=='SOLD'||(lot.deliveredRestockSales===undefined&&!ledger.operations.some(op=>op.type==='BUY'&&op.details.lotId===lot.lotId&&op.details.saleCompleted===true)))continue;
   const issuer=`restock_sale:${template.id}`;
   this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{lotId:lot.lotId},now},draft=>{
    const current=draft.data<RestockTemplate>(template.id);if(!current||current.currentLotId!==lot.lotId)throw Error('Restocked sale changed');
    if(current.lastCountedLotId!==lot.lotId){current.completedRestockedSales++;current.lastCountedLotId=lot.lotId;current.revision++;draft.state(current.id,current);}
    return {completed:true};
   });
  }
 }
 private refillCatalog(template:RestockTemplate,lot:LotRecord,now:number):boolean {
  if(!this.catalogQualified()||!this.custody.prepareCatalogRestock||!template.catalog||!lot.catalog)return false;
  const stall=this.gateway.engine.getLedger().stalls.get(template.stallId);
  if(!stall||stall.status!=='ACTIVE'||stall.ownerAccountId!==template.owner||!['ACTIVE','SOLD'].includes(lot.status)||lot.catalog.stock.length>=16)return false;
  if((lot.catalog.kind==='PACK'||lot.catalog.components.length>1)&&(stall.tier??5)!==20)return false;
  if(JSON.stringify(lot.catalog.components)!==JSON.stringify(template.catalog.components))throw Error('Listing component identity changed; review its restock template');
  // Original copies may be stocked before the first sale, but no in-flight or
  // held purchase for this listing can trigger more stock during delivery.
  if(this.gateway.engine.getLedger().operations.some(op=>op.type==='BUY'&&op.details.lotId===lot.lotId&&op.details.saleCompleted!==true))return false;
  const limit=Math.min(stall.tier??5,this.gateway.engine.getConfig().maxLotsPerStall);
  if(lot.status==='SOLD'&&stall.lotIds.filter(id=>this.gateway.engine.getLedger().lots.get(id)?.status==='ACTIVE').length>=limit)return false;
  const buffers=this.buffers().filter(b=>b.owner===template.owner&&b.stallId===template.stallId&&b.status==='STORED'&&template.catalog!.components.some((component,index)=>component.identity===b.identity&&b.ordinary===template.componentOrdinary![index]&&(b.ordinary||b.approvedTemplate===template.id)));
  const demand=new Map<string,number>();for(const component of template.catalog.components)demand.set(component.identity,(demand.get(component.identity)??0)+component.quantity);
  if([...demand].some(([identity,count])=>buffers.filter(b=>b.identity===identity).reduce((sum,b)=>sum+b.count,0)<count))return false;
  const copyId=`restock_${template.id.replace(/:/g,'_')}_${template.generation+1}`,prepared=this.custody.prepareCatalogRestock({...template,priceCoins:lot.priceCoins,catalog:{...template.catalog,offers:[]}},buffers,copyId),remaining=new Map(prepared.remaining.map(b=>[b.key,b]));
  if(!prepared.plan.manifest||prepared.plan.manifest.length>12000||prepared.copy.copyId!==copyId||remaining.size!==prepared.remaining.length)throw Error('Invalid complete-pack native manifest');
  validateListingCatalog({...lot.catalog,stock:[...lot.catalog.stock,prepared.copy]},lot.priceCoins);
  for(const [key,remainder] of remaining){const original=buffers.find(b=>b.key===key);if(!original||!Number.isSafeInteger(remainder.count)||remainder.count<0||remainder.count>original.count||!remainder.fingerprint)throw Error('Invalid composite buffer evidence');}
  for(const [identity,count] of demand){const consumed=buffers.filter(b=>b.identity===identity).reduce((sum,b)=>sum+b.count-(remaining.get(b.key)?.count??b.count),0);if(consumed!==count)throw Error('Restocking must consume every exact component quantity');}
  if(!this.gateway.engine.isStallCustodyReady(template.stallId))return false;
  const issuer=`restock_refill:${template.id}`,sequence=this.gateway.nextSequence(issuer);
  this.gateway.transact({issuer,sequence,body:{revision:template.revision,lotId:lot.lotId,copyId},now},draft=>{
   draft.account(template.owner);const current=draft.data<RestockTemplate>(template.id),target=draft.lots.get(lot.lotId),shop=draft.stalls.get(template.stallId);
   if(!current||!current.enabled||current.status!=='READY'||current.revision!==template.revision||current.currentLotId!==lot.lotId||!target||target.revision!==lot.revision||!['ACTIVE','SOLD'].includes(target.status)||!shop||shop.ownerAccountId!==template.owner||shop.status!=='ACTIVE'||!target.catalog||target.catalog.stock.length>=16)throw Error('Composite restock confirmation changed');
   for(const [key] of remaining){const buffer=draft.data<RestockBuffer>(key),original=buffers.find(b=>b.key===key)!;if(!buffer||buffer.status!=='STORED'||buffer.count!==original.count||buffer.fingerprint!==original.fingerprint)throw Error('Component buffer changed');buffer.status='RESERVED';draft.state(key,buffer);}
   current.status='INTENT';current.manifest=prepared.plan.manifest;current.revision++;draft.state(current.id,current);return {intent:true};
  });
  let outcome:'COMPLETE'|'NO_EFFECT'|'AMBIGUOUS'='AMBIGUOUS';try{outcome=prepared.plan.execute();}catch{}
  this.gateway.transact({issuer,sequence:sequence+1,body:{outcome,copyId},now},draft=>{
   const current=draft.data<RestockTemplate>(template.id),target=draft.lots.get(lot.lotId),shop=draft.stalls.get(template.stallId);
   if(!current||current.status!=='INTENT'||current.manifest!==prepared.plan.manifest||!target?.catalog||!shop||shop.ownerAccountId!==template.owner||shop.status!=='ACTIVE'||target.revision!==lot.revision)throw Error('Saved composite restock intent changed');
   for(const [key,remainder] of remaining){const buffer=draft.data<RestockBuffer>(key);if(!buffer||buffer.status!=='RESERVED')throw Error('Reserved component buffer changed');
    if(outcome==='COMPLETE'){buffer.count=remainder.count;buffer.fingerprint=remainder.fingerprint;buffer.status=buffer.count?'STORED':'CONSUMED';}else buffer.status=outcome==='NO_EFFECT'?'STORED':'HELD';draft.state(key,buffer);}
   if(outcome==='COMPLETE'){
    target.catalog.stock.push(prepared.copy);target.status='ACTIVE';target.revision++;target.updatedAt=now;validateListingCatalog(target.catalog,target.priceCoins);
    current.generation++;current.priceCoins=target.priceCoins;current.catalog={...target.catalog,stock:[]};draft.lots.set(target.lotId,{...target,escrowSlotKey:target.catalog.stock[0].escrowSlotKeys[0]});shop.revision++;shop.updatedAt=now;
   }
   current.status=outcome==='AMBIGUOUS'?'HELD':'READY';current.revision++;draft.state(current.id,current);return {status:current.status};
  });
  if(outcome==='AMBIGUOUS')throw Error('Complete-pack transfer held for inspection; no automatic retry');return outcome==='COMPLETE';
 }
 refill(id:string,now:number):boolean {
  // Always read authoritative template, custody, lot and buffers for writes; never reuse shortlist caches.
  const templateIds=this.readIds(INDEX);
  if(!templateIds.includes(id))return false;
  const template=this.validateTemplate(this.readRecord<RestockTemplate>(INDEX,id));
  if(!this.gateway.engine.isStallCustodyReady(template.stallId))return false;if(!template.enabled||template.status!=='READY')return false;
  const ledger=this.gateway.engine.getLedger(),lot=ledger.lots.get(template.currentLotId),stall=ledger.stalls.get(template.stallId);
  if(lot?.catalog&&template.catalog)return this.refillCatalog(template,lot,now);
  if(!lot||lot.status!=='SOLD'||!stall||stall.status!=='ACTIVE'||stall.ownerAccountId!==template.owner)return false;
  // A quarantined/partially delivered SOLD bundle must not create replacement stock.
  if((lot.deliveredRestockSales===undefined&&!ledger.operations.some(op=>op.type==='BUY'&&op.details.lotId===lot.lotId&&op.details.saleCompleted===true)))return false;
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
  if(!this.gateway.engine.isStallCustodyReady(template.stallId))return false;
  const issuer=`restock_refill:${id}`,sequence=this.gateway.nextSequence(issuer);
  this.gateway.transact({issuer,sequence,body:{revision:template.revision,lotId},now},draft=>{
   draft.account(template.owner);const current=draft.data<RestockTemplate>(id),old=draft.lots.get(template.currentLotId),shop=draft.stalls.get(template.stallId);
   if(!current||!current.enabled||current.revision!==template.revision||current.status!=='READY'||current.currentLotId!==lot.lotId||!old||old.revision!==lot.revision||old.status!=='SOLD'||!shop||shop.status!=='ACTIVE'||shop.ownerAccountId!==template.owner)throw Error('Restock state changed');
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
    const target=draft.stalls.get(template.stallId),old=draft.lots.get(template.currentLotId);
    if(!target||target.ownerAccountId!==template.owner||target.status!=='ACTIVE'||!old||old.revision!==lot.revision||old.status!=='SOLD')throw Error('Restock stall changed after native transfer');
    for(const [key,remainder] of remaining){const b=draft.data<RestockBuffer>(key);if(!b||b.status!=='RESERVED')throw Error('Buffer ownership changed');b.count=remainder.count;b.fingerprint=remainder.fingerprint;b.status=b.count?'STORED':'CONSUMED';draft.state(key,b);}
    draft.lots.set(lotId,{lotId,stallId:template.stallId,sellerAccountId:template.owner,count:template.count,priceCoins:template.priceCoins,itemPreview:template.preview,escrowSlotKey:destinationKey,status:'ACTIVE',revision:1,createdAt:now,updatedAt:now});
    target.lotIds.push(lotId);target.revision++;target.updatedAt=now;
    if(current.generation>0&&current.lastCountedLotId!==current.currentLotId){
     current.completedRestockedSales++;current.lastCountedLotId=current.currentLotId;
    }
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
