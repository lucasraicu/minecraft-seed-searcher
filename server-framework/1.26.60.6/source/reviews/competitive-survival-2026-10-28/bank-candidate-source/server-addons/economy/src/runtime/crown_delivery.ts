import type {Player,ItemStack} from '@minecraft/server';
import type {PreparedCrownDelivery} from '../core/crown_claim_port.js';
import {MinecraftCrownItemFactory,prepareMinecraftCrownReward} from './crown_items.js';
/** Shared native inventory path for gameplay and disposable qualification. */
export function prepareNativeCrownDelivery(player:Player,day:number,allowed:()=>boolean,nativeQualified:boolean):PreparedCrownDelivery {
 const factory=new MinecraftCrownItemFactory(),items=prepareMinecraftCrownReward(day),observed=items.map(item=>factory.inspect(item));
 const container=player.getComponent('minecraft:inventory')?.container;if(!container)throw Error('Player inventory unavailable');
 const slots:number[]=[];for(let slot=0;slot<container.size;slot++)if(!container.getItem(slot))slots.push(slot);
 const matches=(actual:ItemStack|undefined,index:number)=>!!actual&&JSON.stringify(factory.inspect(actual))===JSON.stringify(observed[index]);
 return {day,manifest:JSON.stringify(observed),nativeQualified,hasCapacity:slots.length>=items.length,deliver:()=>{
  if(!allowed()||slots.length<items.length||slots.slice(0,items.length).some(slot=>container.getItem(slot)))return 'NOT_DELIVERED';
  try{
   for(let index=0;index<items.length;index++){
    if(!allowed()||container.getItem(slots[index]))return index===0?'NOT_DELIVERED':'AMBIGUOUS';
    container.setItem(slots[index],items[index].clone());
    if(!matches(container.getItem(slots[index]),index))return 'AMBIGUOUS';
   }
   return 'DELIVERED';
  }catch{return 'AMBIGUOUS';}
 }};
}
