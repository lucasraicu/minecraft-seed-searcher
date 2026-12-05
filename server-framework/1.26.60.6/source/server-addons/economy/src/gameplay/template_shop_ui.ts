import {showConfirm} from './ui/menu.js';
import {ItemStack,EquipmentSlot,type Player} from '@minecraft/server';
import {MessageFormData} from '@minecraft/server-ui';
import {changeMenuInventory} from '../runtime/menu_inventory.js';
import {FinancialGateway} from '../core/financial_gateway.js';
import {TemplateShop,NETHERITE_TEMPLATE_ITEM,NETHERITE_TEMPLATE_PRICE,type TemplatePurchasePlan} from '../core/template_shop.js';
import type {EconomyPlatform} from './types.js';
/** A vanilla template, delivered to a preflighted empty slot with exact native readback. */
export function prepareTemplatePurchase(player:Player,allowed:()=>boolean,receipt:string):TemplatePurchasePlan{
 const container=player.getComponent('minecraft:inventory')?.container;
 if(!container)throw Error('Inventory unavailable');
 let slot=-1;for(let i=0;i<container.size;i++)if(!container.getItem(i)){slot=i;break;}
 const item=new ItemStack(NETHERITE_TEMPLATE_ITEM,1);item.setLore([`§7Bank purchase: ${receipt}`]);
 return {hasCapacity:slot>=0,manifest:receipt,deliver(){
  if(slot<0||!player.isValid||!allowed()||container.getItem(slot))return 'NOT_DELIVERED';
  try{container.setItem(slot,item);const observed=container.getItem(slot);return observed?.typeId===NETHERITE_TEMPLATE_ITEM&&observed.amount===1&&observed.getLore().includes(`§7Bank purchase: ${receipt}`)?'DELIVERED':'AMBIGUOUS';}
  catch{return 'AMBIGUOUS';}
 }};
}
export async function openTemplateShop(player:Player,platform:EconomyPlatform):Promise<void>{
 const account=platform.account(player),bank=JSON.stringify(platform.bank.getState());
 const allowed=()=>player.isValid&&platform.account(player)===account&&JSON.stringify(platform.bank.getState())===bank&&platform.bank.canUseTeller(player);
 if(!allowed())throw Error('Use a teller in the active bank to buy templates');
 const shop=new TemplateShop(new FinancialGateway(platform.engine)),sequence=shop.gateway.nextSequence(shop.issuer(account));
 const pending=shop.record(account);
 if(pending?.phase==='INTENT'){
  const container=player.getComponent('minecraft:inventory')?.container;let matches=0;
  const inspect=(item:ItemStack|undefined)=>{if(item?.typeId===NETHERITE_TEMPLATE_ITEM&&item.getLore().includes(`§7Bank purchase: ${pending.manifest}`))matches+=item.amount;};
  if(container)for(let i=0;i<container.size;i++)inspect(container.getItem(i));
  inspect(player.getComponent('minecraft:equippable')?.getEquipment(EquipmentSlot.Offhand));
  if(matches===1&&allowed()){shop.reconcileDelivered(account,pending.manifest,Date.now());player.sendMessage('§aYour earlier template delivery was verified. Its saved payment is settled. Reopen the teller to buy another.');return;}
  throw Error('Your previous template delivery remains held for operator review. No item will be delivered again automatically.');
 }
 const response = await showConfirm(player, {
   area: 'Netherite Upgrade Template', screen: '',
   lines: ['Buy one Netherite Upgrade Smithing Template for 100 coins. Use it at a smithing table to upgrade diamond equipment to Netherite. Keep one inventory slot empty.'],
   confirmLabel: `Buy 1 — ${NETHERITE_TEMPLATE_PRICE} coins`
 });
 if(response !== 'confirmed')return;
 if(!allowed())throw Error('Bank access changed; reopen the teller menu');
 const result=await changeMenuInventory(player,()=>{
  if(!allowed())throw Error('Bank access changed; reopen the teller menu');
  return shop.purchase(account,sequence,prepareTemplatePurchase(player,allowed,`template:${account}:${sequence}`),Date.now());
 });
 player.sendMessage(result.phase==='DELIVERED'?'§aPurchased one Netherite Upgrade Smithing Template for 100 coins.':'§eNo template was delivered; your 100 coins were returned.');
}
