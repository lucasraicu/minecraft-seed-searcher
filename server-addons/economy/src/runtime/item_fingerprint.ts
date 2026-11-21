import type {ItemStack} from '@minecraft/server';
import {computeChecksum} from '../core/storage.js';
function metadata(item:ItemStack,includeAmount:boolean):string {
 const durability=item.getComponent('durability') as {damage?:number}|undefined;
 const enchantable=item.getComponent('enchantable') as {getEnchantments():{type:{id:string};level:number}[]}|undefined;
 return JSON.stringify({type:item.typeId,...(includeAmount?{amount:item.amount}:{}),name:item.nameTag,lore:item.getLore(),damage:durability?.damage,
  enchants:enchantable?.getEnchantments().map(e=>[e.type.id,e.level]).sort(),
  dynamic:item.getDynamicPropertyIds().sort().map(k=>[k,item.getDynamicProperty(k)]),
  canDestroy:item.getCanDestroy().sort(),canPlace:item.getCanPlaceOn().sort(),tags:item.getTags().sort(),lock:item.lockMode,keep:item.keepOnDeath});
}
/** Full readable identity, not a short hash. Special items still need individual
 * approval because APIs cannot prove every opaque hidden property. */
export function itemIdentity(item:ItemStack):string {return metadata(item,false);}
export function itemFingerprint(item:ItemStack):string {return computeChecksum(metadata(item,true));}
