import type {ItemStack,ItemPotionComponent} from '@minecraft/server';
import {itemIdentity} from './item_fingerprint.js';
export interface DisplaySampleIdentity {version:1;sampleId:string;original:string;originalLore:string[];marker:string;}
/** Readable identity is supplementary evidence. Native transfers retain the
 * original stack, including opaque metadata; this is never a reconstruction. */
export function displaySampleIdentity(item:ItemStack):string {
 const potion=item.getComponent('minecraft:potion') as ItemPotionComponent|undefined;
 return JSON.stringify({item:itemIdentity(item),amount:item.amount,...(potion?{potion:{effect:potion.potionEffectType.id,delivery:potion.potionDeliveryType.id,duration:potion.potionEffectType.durationTicks}}:{})});
}
export function prepareDisplaySampleIdentity(item:ItemStack,sampleId:string):DisplaySampleIdentity {
 if(item.amount!==1||!/^[-a-zA-Z0-9_:]{1,120}$/.test(sampleId))throw Error('Split one actual item into its own inventory slot for a display sample');
 const originalLore=item.getLore();
 if(originalLore.length>20)throw Error('This sample has unsupported native lore');
 return {version:1,sampleId,original:displaySampleIdentity(item),originalLore,marker:`§0[economy-display:${sampleId}]`};
}
const markedLore=(identity:DisplaySampleIdentity)=>identity.originalLore.length===20?[...identity.originalLore.slice(0,19),identity.marker]:[...identity.originalLore,identity.marker];
export function markDisplaySample(item:ItemStack,identity:DisplaySampleIdentity):ItemStack {
 if(identity.version!==1||displaySampleIdentity(item)!==identity.original||JSON.stringify(item.getLore())!==JSON.stringify(identity.originalLore))throw Error('Original display sample changed before marking');
 const marked=item.clone();marked.setLore(markedLore(identity));
 if(marked.amount!==1||!marked.getLore().includes(identity.marker))throw Error('Display custody marker could not be applied');return marked;
}
export function restoreDisplaySample(item:ItemStack,identity:DisplaySampleIdentity):ItemStack {
 if(identity.version!==1||item.amount!==1||JSON.stringify(item.getLore())!==JSON.stringify(markedLore(identity)))throw Error('Display sample marker changed; native item remains held');
 const restored=item.clone();restored.setLore(identity.originalLore);
 if(displaySampleIdentity(restored)!==identity.original)throw Error('Display sample metadata changed; native item remains held');return restored;
}
