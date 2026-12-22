import type {ItemStack} from '@minecraft/server';
import {displaySampleIdentity} from '../runtime/display_sample_identity.js';
export interface InventoryStockGroup{identity:string;item:ItemStack;slots:Array<{slot:number;fingerprint:string;count:number}>;total:number;}
/** Only exact native stackable equivalents share a stock picker entry. */
export function inventoryStockGroups(items:readonly {slot:number;item:ItemStack}[]):InventoryStockGroup[]{
 const result:InventoryStockGroup[]=[];
 for(const {slot,item} of items){
  const unit=item.clone();unit.amount=1;const identity=displaySampleIdentity(unit);
  let group=item.maxAmount>1?result.find(group=>group.identity===identity&&group.item.isStackableWith(item)):undefined;
  if(!group){group={identity,item:item.clone(),slots:[],total:0};result.push(group);}
  group.slots.push({slot,count:item.amount,fingerprint:displaySampleIdentity(item)});group.total+=item.amount;
 }
 return result;
}
