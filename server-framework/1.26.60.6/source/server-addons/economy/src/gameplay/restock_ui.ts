import {friendlyItemName,itemIcon} from './item_presentation.js';
import {withListingStock} from './listing_shelf_transaction.js';
import {notifyMarketStorageFull} from './transaction_feedback.js';
import {ActionFormData,MessageFormData,ModalFormData} from '@minecraft/server-ui';
import type {Player} from '@minecraft/server';
import type {EconomyPlatform,StallRecord} from './types.js';
import {SessionManager,isPlayerInProximity,validateIntegerText} from './validation.js';
import {requireBankAccess} from './bank_access.js';
import {itemFingerprint} from '../runtime/item_fingerprint.js';
/** Uses the stall menu's existing session. No chest inventory is exposed. */
export async function openRestockMenu(player:Player,platform:EconomyPlatform,stall:StallRecord):Promise<void>{
 const service=platform.restock,account=platform.account(player),token=SessionManager.token(player);
 const valid=()=>player.isValid&&SessionManager.isCurrent(player,token)&&platform.account(player)===account&&platform.bank.canMutate(player)&&requireBankAccess(player,platform)&&isPlayerInProximity(player,stall.location,8)&&platform.engine.getLedger().stalls.get(stall.stallId)?.ownerAccountId===account;
 if(!service||!valid())return;
 try{
  const templates=service.templates().filter(t=>t.owner===account&&t.stallId===stall.stallId),choice=new ActionFormData().title('Automatic Restocking').body('Each template keeps the exact bundle quantity and price of the listing you select. Deposit stock here for its protected buffer. Other listings, recovery goods and request chests are never used.');
  choice.button('Create from an active listing');templates.forEach(t=>choice.button(`${t.catalog?.name??t.preview.nameTag??friendlyItemName(t.preview.typeId)} · ${t.priceCoins} coins\n${t.status==='READY'?(t.enabled?'Enabled':'Paused'):t.status}`,itemIcon(t.preview.typeId)));
  const response=await choice.show(player);if(response.canceled||response.selection===undefined||!valid())return;
  if(response.selection===0){
   const lots=stall.lotIds.map(id=>platform.engine.getLedger().lots.get(id)).filter(lot=>lot?.status==='ACTIVE'&&!templates.some(t=>t.currentLotId===lot.lotId));
   if(!lots.length)throw Error('List an item first, then choose it as a restock template');
   const form=new ActionFormData().title('Exact restock template');lots.forEach(lot=>form.button(`${lot!.catalog?.name??lot!.itemPreview.nameTag??friendlyItemName(lot!.itemPreview.typeId)} · ${lot!.catalog?`${lot!.catalog.components.length} components`:`${lot!.count} items`}\n${lot!.priceCoins} coins per bundle`,itemIcon(lot!.itemPreview.typeId)));
   const selected=await form.show(player);if(selected.canceled||selected.selection===undefined||!valid())return;
   const lot=lots[selected.selection];if(!lot)return;
   await withListingStock(platform,stall.stallId,()=>{if(!valid())throw Error('Restock session changed');},()=>service.create(account,lot.lotId,service.gateway.nextSequence(`restock_create:${account}`),Date.now()));player.sendMessage('§aExact restock template created. Open it to deposit buffer stock.');return;
  }
  const template=templates[response.selection-1];if(!template)return;
  if(template.status!=='READY')throw Error('This restock transfer is held for operator inspection; no automatic retry is allowed');
  const stock=service.buffers().filter(b=>b.owner===account&&b.stallId===template.stallId&&b.status==='STORED'&&(b.ordinary||b.approvedTemplate===template.id));
  const demand=new Map<string,number>();for(const component of template.catalog?.components??[])demand.set(component.identity,(demand.get(component.identity)??0)+component.quantity);
  const available=template.catalog?Math.min(...[...demand].map(([identity,count])=>Math.floor(stock.filter(b=>b.identity===identity).reduce((sum,b)=>sum+b.count,0)/count))):stock.filter(b=>b.identity===template.identity).reduce((sum,b)=>sum+b.count,0);
  const packDetails=template.catalog?template.catalog.components.map(c=>`${c.quantity} × ${c.preview.nameTag??friendlyItemName(c.preview.typeId)}`).join('\n'):'';
  const action=await new ActionFormData().title('Restock template').body(template.catalog?`${template.catalog.name} · ${template.priceCoins} coins per complete copy\n\n${packDetails}\n\nComplete copies available in your buffer: ${available}\nA missing component prevents restocking. Exact special stacks need individual approval; listing display originals remain part of their complete sale stock.`:`Exact bundle: ${template.count} items for ${template.priceCoins} coins\nAvailable buffer: ${available} items\n${template.ordinary?'Matching ordinary stacks may share this seller’s buffer.':'Approve each individual special item before it enters this template queue.'}`)
   .button('Deposit inventory stock').button(template.enabled?'Pause future restocking':'Enable restocking').show(player);
  if(action.canceled||action.selection===undefined||!valid())return;
  if(action.selection===1){service.setEnabled(account,template.id,template.revision,!template.enabled,service.gateway.nextSequence(`restock_toggle:${account}`),Date.now());player.sendMessage('§aRestock setting updated.');return;}
  if(action.selection!==0)return;
  const inventory=player.getComponent('minecraft:inventory')?.container;if(!inventory)throw Error('Inventory unavailable');
  const items:{slot:number;fingerprint:string;amount:number;name:string;ordinary:boolean;maximum:number}[]=[];
  for(let slot=0;slot<inventory.size;slot++){
   const item=inventory.getItem(slot);if(!item)continue;
   const index=template.catalog?.components.findIndex(c=>platform.inventory.describeExactItem(item).identity===c.identity);
   if(template.catalog?index===undefined||index<0:item.typeId!==template.preview.typeId)continue;
   const ordinary=template.catalog?template.componentOrdinary![index!]:template.ordinary;
   items.push({slot,fingerprint:itemFingerprint(item),amount:item.amount,name:item.nameTag??friendlyItemName(item.typeId),ordinary,maximum:item.maxAmount});
  }
  if(!items.length)throw Error('Carry stock matching this template to deposit it');
  const form=new ActionFormData().title('Choose buffer stock');items.forEach(item=>form.button(`${item.name} ×${item.amount}\nInventory slot ${item.slot+1}`));
  const selected=await form.show(player);if(selected.canceled||selected.selection===undefined||!valid())return;
  const item=items[selected.selection];if(!item)return;
  let count=1;
  if(item.ordinary||template.catalog&&item.maximum>1){
   const quantity=await new ModalFormData().title('Buffer quantity').textField(`How many? (1–${item.amount})`,'Whole quantity',{defaultValue:String(item.amount)}).show(player);
   if(quantity.canceled||!quantity.formValues||!valid())return;
   const amount=validateIntegerText(String(quantity.formValues[0]??''),1,item.amount,'Quantity');if(!amount.valid)throw Error(amount.error);count=amount.value;
  }
  const sequence=service.gateway.nextSequence(`restock_buffer:${account}`);
  const confirm=await new MessageFormData().title(item.ordinary?'Deposit restock buffer':'Approve this exact special stack').body(`${item.name} ×${count}\nThese items move into your protected market storage. ${template.catalog?`They supply a component of ${template.catalog.name}; only complete sets can be sold for the listing’s current price.`:`They may be sold only in the template’s exact ${template.count}-item bundles for ${template.priceCoins} coins.`}\n${item.ordinary?'':'Confirm that this specific item stack is approved for this template queue.'}`).button1('Approve and deposit').button2('Cancel').show(player);
  if(confirm.canceled||confirm.selection!==0||!valid())return;
  const fresh=platform.inventory.selectStack(account,item.slot);
  if(itemFingerprint(fresh)!==item.fingerprint)throw Error('The selected inventory item changed. Reopen the buffer menu.');
  service.addBuffer(account,template.id,fresh,count,sequence,Date.now(),!item.ordinary);
  notifyMarketStorageFull(player,platform,account);
  player.sendMessage(`§a${count} items deposited to your restock buffer. Bundles keep the exact seller-set quantity and price.`);
 }catch(error){if(player.isValid)player.sendMessage(`§cRestock: ${String(error)}`);}
}

/** Teller access remains available for unused buffer stock even after a stall closes. */
export async function openBufferReturns(player:Player,platform:EconomyPlatform):Promise<void>{
 const service=platform.restock,account=platform.account(player),token=SessionManager.token(player);
 const valid=()=>player.isValid&&SessionManager.isCurrent(player,token)&&platform.account(player)===account&&platform.bank.canUseTeller(player)&&requireBankAccess(player,platform);
 if(!service||!valid())return;
 try{
  const buffers=service.buffers().filter(b=>b.owner===account&&b.status==='STORED');
  if(!buffers.length){player.sendMessage('§eNo unused market buffer stock is ready for collection. Held transfers need operator inspection.');return;}
  let page=0;
  for(let attempt=0;attempt<100&&valid();attempt++){
   const visible=buffers.slice(page*20,page*20+20),form=new ActionFormData().title('Collect unused market stock').body('Only your explicitly deposited restock buffers are shown. Listings, recovery goods and request deliveries stay separate. Make room for each complete stack.');
   visible.forEach(buffer=>form.button(`${buffer.count} items\n${buffer.stallId} · ${buffer.ordinary?'ordinary buffer':'approved special item'}`));
   form.button('Previous page').button('Next page');
   const response=await form.show(player);if(response.canceled||response.selection===undefined||!valid())return;
   if(response.selection===visible.length){page=Math.max(0,page-1);continue;}
   if(response.selection===visible.length+1){page=Math.min(Math.max(0,Math.ceil(buffers.length/20)-1),page+1);continue;}
   const buffer=visible[response.selection];if(!buffer)return;
   const sequence=service.gateway.nextSequence(`restock_return:${account}`);
   const confirm=await new MessageFormData().title('Return unused buffer stock').body(`Return all ${buffer.count} items in this buffer stack to your inventory? No coins are charged. Existing listings stay for sale.`).button1('Collect stack').button2('Cancel').show(player);
   if(confirm.canceled||confirm.selection!==0||!valid())return;
   service.returnBuffer(account,buffer.key,sequence,Date.now());player.sendMessage('§aUnused market buffer stack collected.');return;
  }
 }catch(error){if(player.isValid)player.sendMessage(`§cBuffer collection: ${String(error)}`);}
}
