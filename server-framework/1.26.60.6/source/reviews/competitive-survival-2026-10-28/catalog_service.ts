import {SHELF_BUSY_MESSAGE} from '../../server-addons/economy/src/runtime/listing_shelves.js';
import {inventoryStockGroups} from '../../server-addons/economy/src/gameplay/inventory_stock.js';
/** Disposable native acceptance of the actual market/registered-storage paths.
 * Seed items are qualification fixtures; no live player/world is accessed. */
import {world,ItemStack,Potions,system,type Player,type Container} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {BankChestEscrow,pairContainer,readStorageRegistry} from '../../server-addons/economy/src/runtime/bank_storage.js';
import type {LotRecord} from '../../server-addons/economy/src/core/types.js';
import {WorldStoragePort} from '../../server-addons/economy/src/runtime/storage.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {storefrontBindings,storefrontSlots} from '../../server-addons/economy/src/runtime/storefronts.js';
import {itemFingerprint} from '../../server-addons/economy/src/runtime/item_fingerprint.js';
import {displaySampleIdentity} from '../../server-addons/economy/src/runtime/display_sample_identity.js';
const assert=(condition:unknown,message:string)=>{if(!condition)throw Error(message);};
const wait=()=>new Promise<void>(resolve=>system.runTimeout(resolve,1));
async function waitForCatalogShelf(platform:EconomyPlatform,stall:string){
 const shelves=platform.listingShelves;
 if(!shelves)throw Error('Native listing shelf coordinator missing');
 let ticks=0;
 while(!shelves.ready(stall)&&ticks<40){await wait();ticks++;}
 return {ticks,ready:shelves.ready(stall)};
}
async function catalogShelfTransaction<T>(
 platform:EconomyPlatform,stall:string,guard:()=>void,action:()=>T,
 retries:Partial<Record<'quote'|'purchase',number>>,operation:'quote'|'purchase',
):Promise<T>{
 retries[operation]=0;
 for(let retry=0;;retry++){
  let guardEntered=false;
  // Observe the coordinator's original promise in the same turn as admission.
  const outcome=await platform.listingShelves!.withStockReady(stall,()=>{guardEntered=true;guard();},action).then(
   value=>({ok:true as const,value}), (error:unknown)=>({ok:false as const,error}));
  if(outcome.ok)return outcome.value;
  const error=outcome.error;
  if(guardEntered||retry===3||!(error instanceof Error)||error.message!==SHELF_BUSY_MESSAGE)throw error;
  retries[operation]=retry+1;
  await new Promise<void>(resolve=>system.runTimeout(resolve,13));
 }
}
function rememberCatalogKeys(keys:Map<string,string>,lot:LotRecord){
 keys.set(lot.escrowSlotKey,lot.lotId);
 for(const copy of lot.catalog?.stock??[])for(const key of copy.escrowSlotKeys)keys.set(key,lot.lotId);
}
function inspectCatalogStall(platform:EconomyPlatform,stall:string,keys:Map<string,string>){
 const registry=readStorageRegistry(platform.bank.getState()!,BANK_LAYOUT.storagePairs)!;
 const store=new WorldStoragePort(),shelf=platform.shelfDisplays!.snapshot(stall);
 const buffers=platform.restock!.buffers().filter(b=>b.stallId===stall);
 const templates=platform.restock!.templates().filter(t=>t.stallId===stall);
 for(const lot of platform.engine.getLedger().lots.values())if(lot.stallId===stall)rememberCatalogKeys(keys,lot);
 for(const b of buffers){
  const template=templates.find(t=>t.id===b.approvedTemplate);
  if(template)keys.set(b.key,template.currentLotId);
 }
 type RecordAtSlot={slot:number;key:string;phase:string;role?:string;loan?:{id:string;bufferKey:string}};
 const units=registry.units.filter(unit=>unit.stallId===stall).map(unit=>{
  const journalKey=`stock_${registry.bankId}_${unit.unitId}`;
  const records:RecordAtSlot[]=JSON.parse(store.loadShard(journalKey)??'{"records":[]}').records;
  return {unit,journalKey,records};
 });
 const sources=new Map<string,string>();
 for(const {records} of units)for(const row of records)if(row.loan)sources.set(row.loan.bufferKey,row.key);
 for(const sample of shelf.samples)if(sample.buffer&&sample.sourceKey)sources.set(sample.buffer,sample.sourceKey);
 return {stall,dimension:registry.dimension,shelfStatus:shelf.status,samples:shelf.samples.length,pending:!!shelf.pending,units:units.map(({unit,journalKey,records})=>{
  const container=pairContainer(registry,unit);
  const slots=[];
  for(let slot=0;slot<container.size;slot++){
   const row=records.find(r=>r.slot===slot),item=container.getItem(slot);
   if(!row&&!item)continue;
   const sourceKey=row?sources.get(row.key):undefined;
   slots.push({slot,key:row?.key??null,phase:row?.phase??null,role:row?.role??null,sourceKey:sourceKey??null,
    loan:row?.loan?.id??null,restockBuffer:!!row&&buffers.some(b=>b.key===row.key),
    lotId:(row&&keys.get(sourceKey??row.key))??null,item:item?{typeId:item.typeId,count:item.amount}:null});
  }
  return {unitId:unit.unitId,journalKey,slots};
 })};
}
function catalogStorageClear(observation:ReturnType<typeof inspectCatalogStall>){
 const allowedKeys=Array.from({length:6},(_,index)=>`display:${observation.stall}:buffer:${index}`);
 return observation.units.length===3&&observation.shelfStatus==='READY'&&!observation.samples&&!observation.pending&&
  observation.units.every(unit=>unit.slots.every(row=>row.role==='DISPLAY'&&row.key!==null&&allowedKeys.includes(row.key)&&
   (row.phase==='RESERVED'||row.phase==='WITHDRAWN')&&row.loan===null&&row.sourceKey===null&&row.lotId===null&&
   !row.restockBuffer&&row.item===null));
}
const CHECKPOINT='qualification:competitive_catalog';
interface CatalogCheckpoint {version:1;lotId:string;owner:string;customer:string;operationId:string;recoveryId:string;delivered:number;charged:number;sellerPending:number;buyerCoins:number;witness:{dimension:string;x:number;y:number;z:number};items:Array<{slot:number;identity:string}>;}
export async function qualifyCatalogService(platform:EconomyPlatform,seller:Player,buyer:Player,receipt:any):Promise<void>{
 const owner=platform.account(seller),customer=platform.account(buyer),services=platform.services!,state=platform.bank.getState()!,inventory=platform.inventory;
 const lotKeys=new Map<string,string>();
 const sellerInventory=seller.getComponent('minecraft:inventory')!.container!,buyerInventory=buyer.getComponent('minecraft:inventory')!.container!;
 const empty=(container:typeof sellerInventory)=>{for(let slot=0;slot<container.size;slot++)if(!container.getItem(slot))return slot;throw Error('Qualification inventory has no empty slot');};
 const fund=(player:Player,count:number)=>{const container=player.getComponent('minecraft:inventory')!.container!;container.setItem(empty(container),new ItemStack('minecraft:diamond',count));assert(platform.engine.deposit(platform.account(player),count).ok,'Native catalog funding failed');};
 fund(seller,10);fund(buyer,20);assert(platform.engine.activateBankCard(owner).ok&&platform.engine.activateBankCard(customer).ok,'Native catalog card activation failed');
 const beforeBinding=services.binding(owner),column=beforeBinding?services.column(owner):services.registry()!.columns.find(c=>!services.ownership().some(row=>row.columnId===c.columnId))!;
 const linked=storefrontBindings(state).find(binding=>binding.stallId===column.stallId)!,slot=storefrontSlots(state).find(slot=>slot.slotId===linked.slotId)!;
 services.enable(owner,'MARKET',services.gateway.nextSequence(`services:${owner}`),Date.now(),{stallId:column.stallId,displayName:'Native complete packs',location:{...slot.counter,dimension:state.dimension}});
 seller.teleport(slot.approach);buyer.teleport(slot.approach);platform.isNativeCatalogQualified=()=>true;receipt.catalogQualificationOverride=true;
 const qualifySingleStock=async(tier:number)=>{
  const first=empty(sellerInventory);sellerInventory.setItem(first,new ItemStack('minecraft:cobblestone',20));
  const second=empty(sellerInventory);sellerInventory.setItem(second,new ItemStack('minecraft:cobblestone',44));
  const variantSlot=empty(sellerInventory),variant=new ItemStack('minecraft:cobblestone',16);variant.nameTag=`Native separate stock variant ${tier}`;sellerInventory.setItem(variantSlot,variant);const variantIdentity=displaySampleIdentity(sellerInventory.getItem(variantSlot)!);
  const groups=inventoryStockGroups(Array.from({length:sellerInventory.size},(_,slot)=>({slot,item:sellerInventory.getItem(slot)})).filter((row):row is {slot:number;item:ItemStack}=>!!row.item));
  const grouped=groups.find(group=>group.slots.some(row=>row.slot===first));assert(grouped?.total===64&&grouped.slots.length===2&&grouped.slots.some(row=>row.slot===second)&&!grouped.slots.some(row=>row.slot===variantSlot),'Native fragmented picker merged a different named variant or lost stock');
  let refused=false;try{inventory.selectStockGroup(owner,[first,variantSlot]);}catch{refused=true;}assert(refused&&displaySampleIdentity(sellerInventory.getItem(variantSlot)!)===variantIdentity,'Native group accepted or consumed unequal metadata');
  const handle=inventory.selectStockGroup(owner,[first,second]),listed=platform.engine.listStock(owner,column.stallId,handle,16,5,64,`Native Stock Tier ${tier}`);assert(listed.ok,'Native all-tier stock listing failed: '+JSON.stringify(listed));if(!listed.ok)return;
  const lot=platform.engine.getLedger().lots.get(listed.value.lotId)!;assert(lot.catalog?.stock.length===4&&lot.catalog.components.length===1&&lot.catalog.components[0].quantity===16&&platform.engine.getLedger().stalls.get(column.stallId)!.lotIds.filter(id=>id===lot.lotId).length===1,'Native stock did not use one logical listing/four complete purchases');
  assert(!sellerInventory.getItem(first)&&!sellerInventory.getItem(second)&&displaySampleIdentity(sellerInventory.getItem(variantSlot)!)===variantIdentity,'Native stock did not consume exactly its64ordinary fragmented units');
  rememberCatalogKeys(lotKeys,lot);
  const bought=platform.engine.buyLot(customer,lot.lotId,{copies:4,expectedRevision:lot.revision,expectedPrice:5,expectedTotal:20});assert(bought.ok,'Native four-copy stock checkout failed: '+JSON.stringify(bought));if(!bought.ok)return;let delivered=0;
  for(let i=0;i<4;i++){const claimed=platform.engine.claimRecoveryItem(customer,bought.value.recoveryId!);assert(claimed.ok,'Native fragmented stock delivery failed');if(claimed.ok)delivered+=claimed.value.count;await wait();}
  assert(delivered===64&&platform.engine.isSaleCompleted(bought.value.opId)&&displaySampleIdentity(sellerInventory.getItem(variantSlot)!)===variantIdentity,'Native stock quantities/variant/originals changed during checkout');
  (receipt.nativeStockObservations??=[]).push({tier,lotId:lot.lotId,unitsPerPurchase:16,totalUnits:64,copies:4,delivered,groupedSlots:2,namedVariantRetained:16});
 };
 const originalShield=new ItemStack('minecraft:shield',1);originalShield.nameTag='Native catalog original shield';originalShield.setLore(['Opaque native payload stays original']);originalShield.getComponent('minecraft:durability')!.damage=9;originalShield.setDynamicProperty('economy:catalog_original','preserved');
 const samples=[new ItemStack('minecraft:arrow',64),new ItemStack('minecraft:cooked_beef',16),originalShield,new ItemStack('minecraft:web',16),Potions.resolve(Potions.getEffectType('minecraft:swiftness')!,'Consume'),Potions.resolve(Potions.getEffectType('minecraft:fire_resistance')!,'Consume')];
 const slots=samples.map(item=>{const slot=empty(sellerInventory);sellerInventory.setItem(slot,item);return slot;});
 const selections=()=>inventory.selectStacks(owner,slots).map((item,index)=>({item,count:samples[index].amount})),beforeItems=slots.map(slot=>displaySampleIdentity(sellerInventory.getItem(slot)!));
 assert((platform.engine.getLedger().stalls.get(column.stallId)!.tier??5)===5,'Native tier-refusal fixture requires a new five-slot shop');
 await qualifySingleStock(5);
 assert(!platform.engine.listPack(owner,column.stallId,'Locked native pack',selections(),20).ok,'Native five-slot shop created a locked pack');
 while((platform.engine.getLedger().stalls.get(column.stallId)!.tier??5)<20){assert(platform.engine.upgradeStall(owner,column.stallId).ok,'Native catalog entitlement upgrade failed');await qualifySingleStock(platform.engine.getLedger().stalls.get(column.stallId)!.tier!);}
 assert(JSON.stringify(receipt.nativeStockObservations.map((row:any)=>row.tier))===JSON.stringify([5,10,20]),'Native stock did not exercise every paid-capacity tier');receipt.checks.nativeAllTierSingleListingStock=true;receipt.checks.nativeFragmentedInventoryStockIdentity=true;
 platform.isNativeCatalogQualified=()=>false;assert(!platform.engine.listPack(owner,column.stallId,'Unqualified native pack',selections(),20).ok,'Closed catalog qualification permitted native listing');platform.isNativeCatalogQualified=()=>true;
 assert(!platform.engine.listPack(customer,column.stallId,'Foreign native pack',selections(),20).ok,'Another account listed stock in the native owner shop');
 assert(JSON.stringify(slots.map(slot=>displaySampleIdentity(sellerInventory.getItem(slot)!)))===JSON.stringify(beforeItems),'A denied tier/qualification/ownership check changed native originals');
 const listed=platform.engine.listPack(owner,column.stallId,'Native Hunting Pack',selections(),20);
 assert(listed.ok,'Native six-component LIST failed: '+JSON.stringify(listed));if(!listed.ok)return;
 const lotId=listed.value.lotId,restock=platform.restock!,template=restock.create(owner,lotId,restock.gateway.nextSequence(`restock_create:${owner}`),Date.now());
 for(const [index,original] of samples.entries()){
  const position=empty(sellerInventory);sellerInventory.setItem(position,original.clone());const item=inventory.selectStack(owner,position);
  restock.addBuffer(owner,template.id,item,item.amount,restock.gateway.nextSequence(`restock_buffer:${owner}`),Date.now(),!template.componentOrdinary![index]);await wait();
 }
 // The installed service may refill as soon as the final buffer is saved.
 // Observe the real timer and custody coordinator without issuing a second refill.
 for(let tick=0;tick<80&&platform.engine.getLedger().lots.get(lotId)?.catalog?.stock.length===1;tick++)await wait();
 assert(platform.engine.getLedger().lots.get(lotId)?.catalog?.stock.length===2,'Automatic native complete-pack restock failed: '+JSON.stringify({ready:platform.engine.isStallCustodyReady(column.stallId),state:restock.templates().find(t=>t.id===template.id)?.status,buffers:restock.buffers().filter(b=>b.approvedTemplate===template.id||b.owner===owner).map(b=>[b.status,b.count])}));
 const lot=platform.engine.getLedger().lots.get(lotId)!;assert(lot.catalog?.stock.length===2&&platform.engine.getLedger().stalls.get(column.stallId)!.lotIds.filter(id=>id===lotId).length===1,'Native restock created a second listing position');
 const guard=()=>assert(seller.isValid&&buyer.isValid&&platform.account(seller)===owner&&platform.account(buyer)===customer,'Catalog actors changed');
 const retries=receipt.catalogShelfRetries={};
 rememberCatalogKeys(lotKeys,lot);
 receipt.catalogShelfWaits={quote:await waitForCatalogShelf(platform,column.stallId)};
 const buyerBefore=platform.engine.getAccount(customer)!.coins,sellerBefore=platform.engine.getAccount(owner)!.pendingCoins;
 // Exercise the old client total with a current revision, separately from stale-revision rejection.
 const rejected=await catalogShelfTransaction(platform,column.stallId,guard,()=>
  platform.engine.buyLot(customer,lotId,{copies:2,expectedRevision:lot.revision,expectedPrice:20,expectedTotal:38}),retries,'quote');
 assert(!rejected.ok&&rejected.error.code==='STALE_PRICE','Native checkout accepted a legacy discounted quote');
 assert(!platform.engine.repriceLot(customer,lotId,18,lot.revision).ok,'A nonowner changed the base price');
 assert(!platform.engine.buyLot(customer,lotId,{copies:2,expectedRevision:0,expectedPrice:20,expectedTotal:40}).ok&&platform.engine.getAccount(customer)!.coins===buyerBefore&&platform.engine.getLedger().lots.get(lotId)!.catalog?.stock.length===2,'A stale native quote reserved goods or debited a wallet');
 receipt.checks.nativeCatalogTierOwnerAccess=true;
 receipt.catalogShelfWaits.purchase=await waitForCatalogShelf(platform,column.stallId);
 const bought=await catalogShelfTransaction(platform,column.stallId,guard,()=>platform.engine.buyLot(customer,lotId,{copies:2,expectedRevision:platform.engine.getLedger().lots.get(lotId)!.revision,expectedPrice:20,expectedTotal:40}),retries,'purchase');assert(bought.ok,'Native base-price BUY failed: '+(!bought.ok&&bought.error.message));if(!bought.ok)return;
 assert(platform.engine.getAccount(customer)!.coins===buyerBefore-40&&platform.engine.getAccount(owner)!.pendingCoins===sellerBefore,'Native BUY paid a seller before all components delivered');
 let delivered=0;
 for(let i=0;i<12;i++){const claim=platform.engine.claimRecoveryItem(customer,bought.value.recoveryId!);assert(claim.ok,'Native component delivery failed: '+JSON.stringify(claim));if(!claim.ok)return;delivered+=claim.value.count;if(i<11)assert(platform.engine.getAccount(owner)!.pendingCoins===sellerBefore,'Native seller paid before final component');await wait();}
 assert(delivered===2*samples.reduce((sum,item)=>sum+item.amount,0),'Native pack quantity differs from all multiplied original components');
 assert(platform.engine.isSaleCompleted(bought.value.opId)&&platform.engine.getAccount(owner)!.pendingCoins===sellerBefore+38,'Native 40-coin payment did not settle 38 net after 5% tax');
 assert(platform.engine.claimRecoveryItem(customer,bought.value.recoveryId!).ok===false,'Native completed pack claim replayed');
 const shieldIdentity=itemFingerprint(originalShield),shields=Array.from({length:buyerInventory.size},(_,slot)=>buyerInventory.getItem(slot)).filter(item=>item&&itemFingerprint(item)===shieldIdentity);
 assert(shields.length===2,'Native damaged/named/lore/DP shields did not retain their original metadata');
 assert(platform.engine.getDiagnostics().invariantHolds,'Native catalog changed reserve conservation');
 receipt.checks.nativeSixComponentPackCheckout=true;receipt.checks.nativeBasePriceActualTax=true;receipt.checks.nativeCatalogCompletePackRestock=true;
 receipt.catalogCheckpoint={version:1,lotId,owner,customer,operationId:bought.value.opId,recoveryId:bought.value.recoveryId,delivered,charged:40,sellerPending:platform.engine.getAccount(owner)!.pendingCoins,buyerCoins:platform.engine.getAccount(customer)!.coins};
 receipt.catalogShelfWaits.finalCheck=await waitForCatalogShelf(platform,column.stallId);
 const escrow=new BankChestEscrow(new WorldStoragePort(),()=>state,BANK_LAYOUT.storagePairs);
 const emptyStall=escrow.isStallEmpty(column.stallId);
 receipt.catalogStorageStrictlyEmpty=emptyStall;
 receipt.catalogRemainingStorage=inspectCatalogStall(platform,column.stallId,lotKeys);
 assert(catalogStorageClear(receipt.catalogRemainingStorage),'Completed catalog retains stock or unresolved custody. See catalogRemainingStorage.');
 assert(receipt.catalogShelfWaits.finalCheck.ready,'Shelf did not report ready within 40 ticks before the empty-stall check');
}
/** Persist the actual purchased originals in a reviewed disposable native
 * witness before disconnecting simulated players. No item is reconstructed
 * from preview data or assumed to persist merely because a JS object did. */
export function checkpointCatalogOriginals(buyer:Player,witness:{container:Container;dimension:string;x:number;y:number;z:number},receipt:any,retained?:Player):void {
 const checkpoint=receipt.catalogCheckpoint as CatalogCheckpoint,source=buyer.getComponent('minecraft:inventory')!.container!;
 assert(checkpoint?.version===1,'Native catalog must complete before saving its stopped checkpoint');
 const originals=Array.from({length:source.size},(_,slot)=>({slot,item:source.getItem(slot)})).filter(row=>row.item);
 const retainedInventory=retained?.getComponent('minecraft:inventory')?.container,variants=retainedInventory?Array.from({length:retainedInventory.size},(_,slot)=>({slot,item:retainedInventory.getItem(slot)})).filter(row=>row.item?.nameTag?.startsWith('Native separate stock variant ')):[];
 assert(originals.length>=6&&witness.container.emptySlotsCount===witness.container.size&&witness.container.size>=originals.length+variants.length,'Native catalog witness must be empty and fit purchased goods plus retained variants');
 checkpoint.items=[];
 for(const [slot,row] of originals.entries()){
  const identity=displaySampleIdentity(row.item!);source.moveItem(row.slot,slot,witness.container);
  assert(!source.getItem(row.slot)&&displaySampleIdentity(witness.container.getItem(slot)!)===identity,'Native catalog witness transfer changed or duplicated an original');checkpoint.items.push({slot,identity});
 }
 // Preserve the picker-excluded named originals too; later interruption cases
 // deliberately start with empty actors. No fixture original is cleared/deleted.
 for(const row of variants){const slot=checkpoint.items.length,identity=displaySampleIdentity(row.item!);retainedInventory!.moveItem(row.slot,slot,witness.container);assert(!retainedInventory!.getItem(row.slot)&&displaySampleIdentity(witness.container.getItem(slot)!)===identity,'Retained variant witness changed an original');checkpoint.items.push({slot,identity});}
 receipt.retainedStockVariantWitnessCount=variants.length;
 checkpoint.witness={dimension:witness.dimension,x:witness.x,y:witness.y,z:witness.z};world.setDynamicProperty(CHECKPOINT,JSON.stringify(checkpoint));
 assert(world.getDynamicProperty(CHECKPOINT)===JSON.stringify(checkpoint),'Native catalog checkpoint did not persist');receipt.catalogCheckpoint=checkpoint;
}
export function verifyStoppedCatalogOriginals(platform:EconomyPlatform,receipt:any):void {
 const raw=world.getDynamicProperty(CHECKPOINT);assert(typeof raw==='string','Stopped native catalog checkpoint missing');const checkpoint=JSON.parse(String(raw)) as CatalogCheckpoint;
 assert(checkpoint.version===1&&checkpoint.items.length>=6,'Stopped native catalog checkpoint malformed');
 const witness=world.getDimension(checkpoint.witness.dimension).getBlock(checkpoint.witness)!.getComponent('minecraft:inventory')!.container!;
 assert(checkpoint.items.every(row=>{const item=witness.getItem(row.slot);return item&&displaySampleIdentity(item)===row.identity;}),'Stopped catalog lost or changed an original native purchased item');
 const engine=platform.engine;assert(engine.isSaleCompleted(checkpoint.operationId)&&engine.getAccount(checkpoint.owner)?.pendingCoins===checkpoint.sellerPending&&engine.getAccount(checkpoint.customer)?.coins===checkpoint.buyerCoins,'Stopped catalog changed settled money or lost the saved sale');
 const before=JSON.stringify(checkpoint.items.map(row=>displaySampleIdentity(witness.getItem(row.slot)!)));
 assert(!engine.claimRecoveryItem(checkpoint.customer,checkpoint.recoveryId).ok&&before===JSON.stringify(checkpoint.items.map(row=>displaySampleIdentity(witness.getItem(row.slot)!))),'Stopped completed catalog purchase replayed native goods');
 receipt.checks.nativeCatalogCompletedStoppedReplay=true;
}
