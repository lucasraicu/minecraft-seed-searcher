import {computeChecksum} from '../core/storage.js';
import {validateListingCatalog,type ListingCatalog} from '../core/market_listing.js';
import {ItemStack} from '@minecraft/server';
import {EscrowCapacityError} from '../core/ports.js';
import type {LotRecord} from '../core/types.js';
import type {RestockCustodyPort,RestockTemplate,RestockBuffer} from '../core/restock_engine.js';
import type {BankChestEscrow} from './bank_storage.js';
import type {MinecraftInventory} from './inventory.js';
import {itemFingerprint,itemIdentity} from './item_fingerprint.js';
const isOrdinary=(item:ItemStack)=>item.maxAmount>1&&item.isStackableWith(new ItemStack(item.typeId,1));
export class NativeRestockCustody implements RestockCustodyPort<ItemStack>{
 constructor(private readonly escrow:BankChestEscrow,private readonly inventory:MinecraftInventory){}
 describeListing(lot:Readonly<LotRecord>){
  if(lot.catalog){
   validateListingCatalog(lot.catalog,lot.priceCoins);const copy=lot.catalog.stock[0];if(!copy)throw Error('Choose an active complete pack as the restock template');
   const componentOrdinary=lot.catalog.components.map((component,index)=>{const key=copy.escrowSlotKeys[index],item=this.escrow.peek(key),actual=item&&this.inventory.describeExactItem(item);
    if(!item||!actual||!this.escrow.owns(key,lot.stallId)||actual.identity!==component.identity||actual.count!==component.quantity)throw Error('Exact pack stock changed');return isOrdinary(item);});
   return {identity:'pack:'+computeChecksum(JSON.stringify(lot.catalog.components.map(c=>({identity:c.identity,quantity:c.quantity})))),ordinary:componentOrdinary.every(Boolean),catalog:JSON.parse(JSON.stringify({...lot.catalog,stock:[]})) as ListingCatalog,componentOrdinary};
  }
  if(!this.escrow.owns(lot.escrowSlotKey,lot.stallId))throw Error('Listing stock ownership is unavailable');
  const item=this.escrow.peek(lot.escrowSlotKey);if(!item||item.amount!==lot.count)throw Error('Listing stock changed');
  return {identity:itemIdentity(item),ordinary:isOrdinary(item)};
 }
 prepareBuffer(owner:string,key:string,item:ItemStack,count:number,template:Readonly<RestockTemplate>){
  if(!Number.isSafeInteger(count)||count<1||count>item.amount)throw Error('Choose a whole quantity from this inventory stack');
  const support=this.inventory.isSupportedItem(item);if(!support.supported)throw Error(support.reason??'Unsupported buffer item');
  if(!this.escrow.hasFreeSlot(template.stallId))throw new EscrowCapacityError();
  const ordinary=isOrdinary(item),identity=template.catalog?this.inventory.describeExactItem(item).identity:itemIdentity(item);
  const selected=item.clone();selected.amount=count;const fingerprint=itemFingerprint(selected);
  return {buffer:{key,owner,stallId:template.stallId,identity,ordinary,count,fingerprint},plan:{manifest:JSON.stringify({key,owner,count,fingerprint}),execute:()=>{
   try{this.escrow.reserve(key,template.stallId);}catch(error){if(error instanceof EscrowCapacityError)return 'NO_EFFECT' as const;throw error;}
   const removed=this.inventory.removeItem(owner,it=>it===item,count);
   if(!removed.success||!removed.item){this.escrow.release(key);return 'NO_EFFECT' as const;}
   this.escrow.deposit(key,removed.item);
   return itemFingerprint(removed.item)===fingerprint?'COMPLETE' as const:'AMBIGUOUS' as const;
  }}};
 }
 prepareReturn(buffer:Readonly<RestockBuffer>){
  if(!buffer.key.startsWith('restock:buffer:')||!this.escrow.owns(buffer.key,buffer.stallId))throw Error('Buffer ownership unavailable');
  const item=this.escrow.peek(buffer.key);if(!item||item.amount!==buffer.count||itemFingerprint(item)!==buffer.fingerprint)throw Error('Buffer stock changed');
  if(this.inventory.getAvailableCapacity(buffer.owner,item,item.amount)<item.amount)throw Error('Make inventory room for the entire buffer stack before collecting');
  return {manifest:JSON.stringify({key:buffer.key,fingerprint:buffer.fingerprint,owner:buffer.owner}),execute:()=>{
   const actual=this.escrow.peek(buffer.key);
   if(!actual||itemFingerprint(actual)!==buffer.fingerprint||this.inventory.getAvailableCapacity(buffer.owner,actual,actual.amount)<actual.amount)return 'NO_EFFECT' as const;
   const removed=this.escrow.withdraw(buffer.key),delivery=this.inventory.addItem(buffer.owner,removed);
   if(!delivery.success||delivery.ambiguous||delivery.overflowCount||delivery.deliveredCount!==removed.amount)return 'AMBIGUOUS' as const;
   this.escrow.release(buffer.key);return 'COMPLETE' as const;
  }};
 }
 prepareCatalogRestock(template:Readonly<RestockTemplate>,buffers:readonly RestockBuffer[],copyId:string){
  const catalog=template.catalog;if(!catalog||!template.componentOrdinary)throw Error('Complete component template unavailable');
  validateListingCatalog(catalog,template.priceCoins);
  const sources=new Map<string,{buffer:RestockBuffer;item:ItemStack;remaining:number}>(),destinations:ItemStack[]=[],keys=catalog.components.map((_,i)=>`esc_${template.stallId}_${copyId}_c${i+1}`);
  if(!this.escrow.hasFreeSlot(template.stallId))throw new EscrowCapacityError();
  for(const [index,component] of catalog.components.entries()){
   let needed=component.quantity,bundle:ItemStack|undefined;
   for(const buffer of buffers){
    if(!needed)break;
    if(buffer.identity!==component.identity||buffer.ordinary!==template.componentOrdinary[index]||!buffer.ordinary&&buffer.approvedTemplate!==template.id)continue;
    if(!buffer.key.startsWith('restock:buffer:')||buffer.status!=='STORED'||buffer.owner!==template.owner||buffer.stallId!==template.stallId||!this.escrow.owns(buffer.key,template.stallId))throw Error('Component buffer ownership does not match');
    let source=sources.get(buffer.key);
    if(!source){const item=this.escrow.peek(buffer.key),actual=item&&this.inventory.describeExactItem(item);if(!item||!actual||actual.identity!==component.identity||actual.count!==buffer.count||itemFingerprint(item)!==buffer.fingerprint)throw Error('Exact component buffer changed');source={buffer,item,remaining:item.amount};sources.set(buffer.key,source);}
    if(!source.remaining)continue;
    if(bundle&&!bundle.isStackableWith(source.item))continue;
    const take=Math.min(needed,source.remaining);needed-=take;source.remaining-=take;if(!bundle){bundle=source.item.clone();bundle.amount=take;}else bundle.amount+=take;
   }
   if(needed||!bundle||bundle.amount!==component.quantity||bundle.amount>bundle.maxAmount||this.inventory.describeExactItem(bundle).identity!==component.identity)throw Error('A complete exact pack is unavailable; no buffer stock moved');destinations.push(bundle);
  }
  const pieces=[...sources.values()].filter(source=>source.remaining!==source.item.amount).map(source=>{const remainder=source.remaining?source.item.clone():undefined;if(remainder)remainder.amount=source.remaining;return {...source,remainder};});
  const remaining=pieces.map(piece=>({key:piece.buffer.key,count:piece.remaining,fingerprint:piece.remainder?itemFingerprint(piece.remainder):piece.buffer.fingerprint}));
  return {copy:{copyId,escrowSlotKeys:keys},remaining,plan:{manifest:JSON.stringify({version:1,copyId,destinations:destinations.map((item,index)=>({key:keys[index],fingerprint:itemFingerprint(item)})),buffers:pieces.map(piece=>({key:piece.buffer.key,before:piece.buffer.fingerprint,after:piece.remainder?itemFingerprint(piece.remainder):null}))}),execute:()=>{
   for(const piece of pieces){const actual=this.escrow.peek(piece.buffer.key);if(!actual||itemFingerprint(actual)!==piece.buffer.fingerprint||this.inventory.describeExactItem(actual).identity!==piece.buffer.identity)return 'NO_EFFECT' as const;}
   const reserved:string[]=[];
   try{for(const key of keys){this.escrow.reserve(key,template.stallId);reserved.push(key);}}
   catch(error){if(!(error instanceof EscrowCapacityError))throw error;for(const key of reserved)this.escrow.release(key);return 'NO_EFFECT' as const;}
   for(const piece of pieces)this.escrow.replaceOwned(piece.buffer.key,piece.buffer.fingerprint,piece.remainder);
   for(const [index,item] of destinations.entries())this.escrow.deposit(keys[index],item);
   for(const piece of pieces)if(!piece.remainder)this.escrow.release(piece.buffer.key);
   return 'COMPLETE' as const;
  }}};
 }
 prepareRestock(template:Readonly<RestockTemplate>,buffers:readonly RestockBuffer[],destinationKey:string){
  if(!this.escrow.hasFreeSlot(template.stallId))throw new EscrowCapacityError();
  let needed=template.count;const pieces:{buffer:RestockBuffer;item:ItemStack;remainder?:ItemStack}[]=[];
  let bundle:ItemStack|undefined;
  for(const buffer of buffers){
   if(!needed)break;
   if(!buffer.key.startsWith('restock:buffer:')||buffer.owner!==template.owner||buffer.stallId!==template.stallId||!this.escrow.owns(buffer.key,template.stallId))throw Error('Restock buffer ownership does not match');
   const item=this.escrow.peek(buffer.key);
   if(!item||item.amount!==buffer.count||itemFingerprint(item)!==buffer.fingerprint)throw Error('Restock buffer changed; inspect custody before retrying');
   if(template.ordinary?(!isOrdinary(item)||itemIdentity(item)!==template.identity):(buffer.approvedTemplate!==template.id||itemIdentity(item)!==template.identity))throw Error('Restock buffer item identity does not match');
   if(bundle&&template.ordinary&&!bundle.isStackableWith(item))throw Error('Native stack identity differs');
   const taken=Math.min(needed,item.amount);needed-=taken;
   if(!bundle){bundle=item.clone();bundle.amount=taken;}else bundle.amount+=taken;
   const remainder=item.amount===taken?undefined:item.clone();if(remainder)remainder.amount=item.amount-taken;
   pieces.push({buffer,item,remainder});
  }
  if(needed||!bundle||bundle.amount!==template.count||bundle.amount>bundle.maxAmount)throw Error('A complete seller-sized restock bundle is unavailable');
  const prepared=bundle;
  return {remaining:pieces.map(p=>({key:p.buffer.key,count:p.remainder?.amount??0,fingerprint:p.remainder?itemFingerprint(p.remainder):p.buffer.fingerprint})),plan:{
   manifest:JSON.stringify({destinationKey,count:template.count,buffers:pieces.map(p=>({key:p.buffer.key,before:p.buffer.fingerprint,after:p.remainder?itemFingerprint(p.remainder):null}))}),
   execute:()=>{
    for(const p of pieces){const item=this.escrow.peek(p.buffer.key);if(!item||itemFingerprint(item)!==p.buffer.fingerprint)return 'NO_EFFECT' as const;}
    try{this.escrow.reserve(destinationKey,template.stallId);}catch(error){if(error instanceof EscrowCapacityError)return 'NO_EFFECT' as const;throw error;}
    for(const p of pieces)this.escrow.replaceOwned(p.buffer.key,p.buffer.fingerprint,p.remainder);
    this.escrow.deposit(destinationKey,prepared);
    for(const p of pieces)if(!p.remainder)this.escrow.release(p.buffer.key);
    return 'COMPLETE' as const;
   }
  }};
 }
}
