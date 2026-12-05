import {ItemStack,Potions,type Player,type ItemPotionComponent,type Container} from '@minecraft/server';
import {HUNTING_CACHE_ITEMS,type HuntingCacheItem,type HuntingCacheRecord,type HuntingCachePlan} from '../core/weekly_cache.js';
import {itemIdentity} from './item_fingerprint.js';
interface CacheDeliveryManifest {version:1;awardId:string;recipient:string;source:'SERVER_WEEKLY_PRIZE';slots:Array<{slot:number;item:string}>;}
export const cacheItemIdentity=(item:ItemStack):string=>{
  const potion=item.getComponent('minecraft:potion') as ItemPotionComponent|undefined;
  return JSON.stringify({identity:itemIdentity(item),amount:item.amount,...(potion?{potion:{effect:potion.potionEffectType.id,delivery:potion.potionDeliveryType.id,duration:potion.potionEffectType.durationTicks}}:{})});
};
/** Exact detached prize preparation; no player escrow, container item or drops. */
export function prepareHuntingCacheItems(specs:readonly HuntingCacheItem[]=HUNTING_CACHE_ITEMS):ItemStack[]{
  return specs.map(spec=>{
    // Persisted catalog labels are stable human-readable recipe identifiers.
    // The native API requires its namespaced effect IDs, not those labels.
    const effectId=spec.potion==='Swiftness'?'minecraft:swiftness':spec.potion==='FireResistance'?'minecraft:fire_resistance':undefined;
    const effect=effectId?Potions.getEffectType(effectId):undefined;
    if(spec.potion&&!effect)throw Error('Ordinary three-minute cache potion could not be verified');
    const item=effect?Potions.resolve(effect,'Consume'):new ItemStack(spec.typeId,spec.amount);
    if(spec.potion){
      const component=item.getComponent('minecraft:potion') as ItemPotionComponent|undefined;
      if(!effect||!component||effect.durationTicks!==3600||component.potionEffectType.id!==effect.id||component.potionEffectType.durationTicks!==3600||
        component.potionDeliveryType.id.replace(/^minecraft:/,'').toLowerCase()!=='consume')throw Error('Ordinary three-minute cache potion could not be verified');
    }
    if(item.typeId!==spec.typeId||item.amount!==spec.amount||item.maxAmount<spec.amount||item.nameTag||item.getLore().length||
      item.getDynamicPropertyIds().length||item.getCanDestroy().length||item.getCanPlaceOn().length)throw Error('Cache prize metadata differs from its plain catalog');
    const durability=item.getComponent('minecraft:durability') as {damage?:number}|undefined;
    const enchant=item.getComponent('minecraft:enchantable') as {getEnchantments():unknown[]}|undefined;
    if((spec.typeId==='minecraft:shield'&&(!durability||durability.damage!==0))||enchant?.getEnchantments().length)throw Error('Cache shield must be plain and undamaged');
    const clone=item.clone();if(cacheItemIdentity(clone)!==cacheItemIdentity(item))throw Error('Cache prize metadata did not survive cloning');return clone;
  });
}
function inventory(player:Player):Container {
  const container=player.getComponent('minecraft:inventory')?.container;
  if(!container||container.size!==36)throw Error('A standard 36-slot player inventory is required for a cache');return container;
}
function collectionItems(record:HuntingCacheRecord):ItemStack[]{
  if(!record.format)return prepareHuntingCacheItems();
  const token=new ItemStack('economy:hunting_cache',1);
  token.setDynamicProperty('economy:cache_id',record.id);token.setLore([record.teamName+' · '+record.weekKey,'Use inside your team base']);
  if(token.maxAmount!==1||token.getDynamicProperty('economy:cache_id')!==record.id)throw Error('Cache item identity unavailable');
  return [token];
}
/** One write per selected empty slot, with exact native readback. A partial
 * failure never becomes permission to redeliver the remaining items. */
export function prepareNativeHuntingCache(player:Player,record:HuntingCacheRecord,allowed:()=>boolean,nativeQualified:boolean,collector=record.recipient):HuntingCachePlan {
  const items=collectionItems(record),container=inventory(player),empty:number[]=[];
  for(let slot=0;slot<container.size;slot++)if(!container.getItem(slot))empty.push(slot);
  const slots=empty.slice(0,items.length),manifest:CacheDeliveryManifest={version:1,awardId:record.id,recipient:collector,source:'SERVER_WEEKLY_PRIZE',
    slots:slots.map((slot,i)=>({slot,item:cacheItemIdentity(items[i])}))};
  return {awardId:record.id,recipient:collector,revision:record.revision,catalog:record.catalog,manifest:JSON.stringify(manifest),
    hasCapacity:slots.length===items.length,nativeQualified,deliver:()=>{
      if(!player.isValid||!allowed()||slots.length!==items.length||slots.some(slot=>container.getItem(slot)))return 'NOT_DELIVERED';
      try{
        for(let i=0;i<items.length;i++){
          if(!player.isValid||!allowed()||inventory(player).getItem(slots[i]))return i===0?'NOT_DELIVERED':'AMBIGUOUS';
          container.setItem(slots[i],items[i].clone());const actual=container.getItem(slots[i]);
          if(!actual||cacheItemIdentity(actual)!==manifest.slots[i].item)return 'AMBIGUOUS';
        }
        return 'DELIVERED';
      }catch{return 'AMBIGUOUS';}
    }};
}
export function observeNativeHuntingCache(player:Player,record:HuntingCacheRecord,allowed:()=>boolean):string|undefined {
  if(!player.isValid||!allowed()||!record.deliveryManifest||!['INTENT','HELD'].includes(record.status))return;
  try{
    const manifest=JSON.parse(record.deliveryManifest) as CacheDeliveryManifest,items=collectionItems(record),container=inventory(player);
    if(manifest.version!==1||manifest.awardId!==record.id||manifest.recipient!==record.recipient||manifest.source!=='SERVER_WEEKLY_PRIZE'||
      !Array.isArray(manifest.slots)||manifest.slots.length!==items.length||new Set(manifest.slots.map(s=>s.slot)).size!==items.length)return;
    for(let i=0;i<items.length;i++){
      const entry=manifest.slots[i];if(!Number.isSafeInteger(entry.slot)||entry.slot<0||entry.slot>=36||entry.item!==cacheItemIdentity(items[i]))return;
      const actual=container.getItem(entry.slot);if(!actual||cacheItemIdentity(actual)!==entry.item)return;
    }
    return player.isValid&&allowed()?record.deliveryManifest:undefined;
  }catch{return;}
}
