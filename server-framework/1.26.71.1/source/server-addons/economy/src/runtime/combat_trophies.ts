import {ItemStack,EquipmentSlot,type Player} from '@minecraft/server';
import type {TrophyPlan,TrophyRecord} from '../core/combat_trophies.js';
import {generateSeveredHeadLore} from '../core/bounty_engine.js';
import {itemIdentity} from './item_fingerprint.js';
/** A named vanilla head is a trophy, not a claim to reproduce the target's skin. */
export function prepareTrophy(player:Player,record:Readonly<TrophyRecord>,names:{target:string;hunter:string},allowed:()=>boolean):TrophyPlan {
 const clean=(text:string)=>text.replace(/§./g,'').replace(/[\r\n\x00-\x1f]/g,'').slice(0,48)||'Player';
 const head=new ItemStack('minecraft:player_head',1);head.nameTag=`§cOutlaw ${clean(names.target)}'s Severed Head`;
 head.setLore([...generateSeveredHeadLore(clean(names.target),clean(names.hunter),record.streak,record.timestamp),...(record.receiptId?[`§8Trophy receipt: ${record.receiptId}`]:[])]);
 const manifest=itemIdentity(head),container=player.getComponent('minecraft:inventory')?.container;
 if(!container)throw Error('Inventory unavailable');
 let slot=-1;for(let i=0;i<container.size;i++)if(!container.getItem(i)){slot=i;break;}
 return {manifest,hasCapacity:slot>=0,deliver:()=>{
  if(slot<0||!player.isValid||!allowed()||container.getItem(slot))return 'NOT_DELIVERED';
  try{container.setItem(slot,head.clone());const observed=container.getItem(slot);return observed&&itemIdentity(observed)===manifest?'DELIVERED':'AMBIGUOUS';}catch{return 'AMBIGUOUS';}
 }};
}

/** Read-only: no matching item means unknown delivery, never permission to retry.
 * Mainhand aliases the selected inventory slot and must not be counted twice. */
export function observeTrophyDelivery(player:Player,record:Readonly<TrophyRecord>,allowed:()=>boolean):string|undefined {
 if(!player.isValid||!allowed()||!record.receiptId||!record.manifest||!['INTENT','HELD'].includes(record.status))return;
 try{
  const container=player.getComponent('minecraft:inventory')?.container;if(!container)return;
  let matches=0;
  const inspect=(item:ItemStack|undefined)=>{
   if(item?.typeId==='minecraft:player_head'&&item.getLore().includes(`§8Trophy receipt: ${record.receiptId}`)&&itemIdentity(item)===record.manifest)matches+=item.amount;
  };
  for(let i=0;i<container.size;i++)inspect(container.getItem(i));
  inspect(player.getComponent('minecraft:equippable')?.getEquipment(EquipmentSlot.Offhand));
  return matches===1&&player.isValid&&allowed()?record.manifest:undefined;
 }catch{return;}
}
