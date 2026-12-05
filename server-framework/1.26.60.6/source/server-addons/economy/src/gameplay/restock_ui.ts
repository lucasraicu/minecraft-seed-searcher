import {showMenu,showConfirm,paginate} from './ui/menu.js';
import {friendlyItemName,itemIcon} from './item_presentation.js';
import {withListingStock} from './listing_shelf_transaction.js';
import {notifyMarketStorageFull} from './transaction_feedback.js';
import {ModalFormData} from '@minecraft/server-ui';
import type {Player} from '@minecraft/server';
import type {EconomyPlatform,StallRecord} from './types.js';
import {SessionManager,isPlayerInProximity,validateIntegerText} from './validation.js';
import {requireBankAccess} from './bank_access.js';
import {itemFingerprint} from '../runtime/item_fingerprint.js';
import {changeMenuInventory} from '../runtime/menu_inventory.js';
/** Uses the stall menu's existing session. No chest inventory is exposed. */
export async function openRestockMenu(player:Player,platform:EconomyPlatform,stall:StallRecord):Promise<void>{
 const service=platform.restock,account=platform.account(player),token=SessionManager.token(player);
 const valid=()=>player.isValid&&SessionManager.isCurrent(player,token)&&platform.account(player)===account&&platform.bank.canMutate(player)&&requireBankAccess(player,platform)&&isPlayerInProximity(player,stall.location,8)&&platform.engine.getLedger().stalls.get(stall.stallId)?.ownerAccountId===account;
 if(!service||!valid())return;
 try{
  const templates=service.templates().filter(t=>t.owner===account&&t.stallId===stall.stallId);
  const response=await showMenu(player,{area:'Automatic Restocking',body:['Create a template from a listing. Deposit matching items to keep that listing stocked at its saved price.'],
   buttons:[{id:'create',label:'Create from a listing',icon:'textures/items/paper'},...templates.map(t=>({id:t.id,label:t.catalog?.name??t.preview.nameTag??friendlyItemName(t.preview.typeId),detail:`${t.priceCoins} coins · ${t.status==='READY'?(t.enabled?'Enabled':'Paused'):t.status}`,icon:itemIcon(t.preview.typeId)}))]});
  if(response.kind!=='selected'||response.id==='exit'||!valid())return;
  if(response.id==='create'){
   const lots=stall.lotIds.map(id=>platform.engine.getLedger().lots.get(id)).filter(lot=>lot?.status==='ACTIVE'&&!templates.some(t=>t.currentLotId===lot.lotId));
   if(!lots.length)throw Error('List an item first, then choose it as a restock template');
   const selected=await showMenu(player,{area:'Exact restock template',buttons:lots.flatMap(lot=>lot?[{
    id:lot.lotId,label:lot.catalog?.name??lot.itemPreview.nameTag??friendlyItemName(lot.itemPreview.typeId),
    detail:`${lot.priceCoins} coins · ${lot.catalog?lot.catalog.components.length+' components':lot.count+' items'}`,icon:itemIcon(lot.itemPreview.typeId)
   }]:[])});
   if(selected.kind!=='selected'||!valid())return;
   const lot=lots.find(l=>l?.lotId===selected.id);if(!lot)return;
   await withListingStock(platform,stall.stallId,()=>{if(!valid())throw Error('Restock session changed');},()=>service.create(account,lot.lotId,service.gateway.nextSequence(`restock_create:${account}`),Date.now()));player.sendMessage('§aExact restock template created. Open it to deposit buffer stock.');return;
  }
  const template=templates.find(t=>t.id===response.id);if(!template)return;
  if(template.status!=='READY')throw Error('This restock transfer is held for operator inspection; no automatic retry is allowed');
  const stock=service.buffers().filter(b=>b.owner===account&&b.stallId===template.stallId&&b.status==='STORED'&&(b.ordinary||b.approvedTemplate===template.id));
  const demand=new Map<string,number>();for(const component of template.catalog?.components??[])demand.set(component.identity,(demand.get(component.identity)??0)+component.quantity);
  const available=template.catalog?Math.min(...[...demand].map(([identity,count])=>Math.floor(stock.filter(b=>b.identity===identity).reduce((sum,b)=>sum+b.count,0)/count))):stock.filter(b=>b.identity===template.identity).reduce((sum,b)=>sum+b.count,0);
  const packDetails=template.catalog?template.catalog.components.map(c=>`${c.quantity} × ${c.preview.nameTag??friendlyItemName(c.preview.typeId)}`).join('\n'):'';
  const action=await showMenu(player,{area:'Restock template',body:[template.catalog?`${template.catalog.name} · ${template.priceCoins} coins per complete copy\n\n${packDetails}\n\nComplete copies available in your buffer: ${available}\nA missing component prevents restocking. Exact special stacks need individual approval; listing display originals remain part of their complete sale stock.`:`Exact bundle: ${template.count} items for ${template.priceCoins} coins\nAvailable buffer: ${available} items\n${template.ordinary?'Matching ordinary stacks may share this seller’s buffer.':'Approve each individual special item before it enters this template queue.'}`],buttons:[
   {id:'deposit',label:'Deposit inventory stock',icon:itemIcon(template.preview.typeId)},
   {id:'toggle',label:template.enabled?'Pause future restocking':'Enable restocking'},
   {id:'delete',label:'Delete template',role:'destructive',icon:'textures/ui/cancel'}]});
  if(action.kind!=='selected'||!valid())return;
  if(action.id==='toggle'){service.setEnabled(account,template.id,template.revision,!template.enabled,service.gateway.nextSequence(`restock_toggle:${account}`),Date.now());player.sendMessage('§aRestock setting updated.');return;}
  if(action.id==='delete'){
   const confirm=await showConfirm(player,{area:'Restock',screen:'Delete restock template',lines:['Stop automatic restocking for this listing? Items already listed stay for sale. You can collect unused buffer stock at the teller. Ordinary stock shared with other templates can still supply them.'],confirmLabel:'Delete template',cancelLabel:'Keep template'});
   if(confirm!=='confirmed'||!valid())return;
   service.deleteTemplate(account,template.id,template.revision,service.gateway.nextSequence(`restock_delete:${account}`),Date.now());
   player.sendMessage('§aRestock template deleted. Unused stock is available at the teller.');return;
  }
  if(action.id!=='deposit')return;
  const inventory=player.getComponent('minecraft:inventory')?.container;if(!inventory)throw Error('Inventory unavailable');
  const items:{typeId:string;slot:number;fingerprint:string;amount:number;name:string;ordinary:boolean;maximum:number}[]=[];
  for(let slot=0;slot<inventory.size;slot++){
   const item=inventory.getItem(slot);if(!item)continue;
   const index=template.catalog?.components.findIndex(c=>platform.inventory.describeExactItem(item).identity===c.identity);
   if(template.catalog?index===undefined||index<0:item.typeId!==template.preview.typeId)continue;
   const ordinary=template.catalog?template.componentOrdinary![index!]:template.ordinary;
   items.push({typeId:item.typeId,slot,fingerprint:itemFingerprint(item),amount:item.amount,name:item.nameTag??friendlyItemName(item.typeId),ordinary,maximum:item.maxAmount});
  }
  if(!items.length)throw Error('Carry stock matching this template to deposit it');
  const selected=await showMenu(player,{area:'Choose buffer stock',buttons:items.map(item=>({
   id:'slot:'+item.slot,label:item.name,detail:`${item.amount} items · Slot ${item.slot+1}`,icon:itemIcon(item.typeId)}))});
  if(selected.kind!=='selected'||!valid())return;
  const item=items.find(i=>'slot:'+i.slot===selected.id);if(!item)return;
  let count=1;
  if(item.ordinary||template.catalog&&item.maximum>1){
   const quantity=await new ModalFormData().title('Buffer quantity').textField(`How many? (1–${item.amount})`,'Whole quantity',{defaultValue:String(item.amount)}).show(player);
   if(quantity.canceled||!quantity.formValues||!valid())return;
   const amount=validateIntegerText(String(quantity.formValues[0]??''),1,item.amount,'Quantity');if(!amount.valid)throw Error(amount.error);count=amount.value;
  }
  const sequence=service.gateway.nextSequence(`restock_buffer:${account}`);
  const confirm=await showConfirm(player,{area:'Restock',screen:item.ordinary?'Deposit restock buffer':'Approve this exact special stack',lines:[`${item.name} ×${count}\nThese items move into your protected market storage. ${template.catalog?`They supply a component of ${template.catalog.name}; only complete sets can be sold for the listing’s current price.`:`They may be sold only in the template’s exact ${template.count}-item bundles for ${template.priceCoins} coins.`}\n${item.ordinary?'':'Confirm that this specific item stack is approved for this template queue.'}`],confirmLabel:'Approve and deposit',cancelLabel:'Cancel'});
  if(confirm!=='confirmed'||!valid())return;
  await changeMenuInventory(player,()=>{
   if(!valid())throw Error('Restock session changed');
   const fresh=platform.inventory.selectStack(account,item.slot);
   if(itemFingerprint(fresh)!==item.fingerprint)throw Error('The selected inventory item changed. Reopen the buffer menu.');
   service.addBuffer(account,template.id,fresh,count,sequence,Date.now(),!item.ordinary);
  });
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
   const list=paginate(buffers,page);page=list.page;
   const response=await showMenu(player,{area:'Collect unused market stock',pager:list,
    body:['Choose a stack to collect. Make room for the entire stack.'],
    buttons:list.items.map(buffer=>({id:buffer.key,label:`${buffer.count} items`,detail:`${buffer.stallId} · ${buffer.ordinary?'ordinary stock':'approved item'}`}))});
   if(response.kind!=='selected'||response.id==='exit'||!valid())return;
   if(response.id==='previous'){page--;continue;}if(response.id==='next'){page++;continue;}
   const buffer=list.items.find(b=>b.key===response.id);if(!buffer)return;
   const sequence=service.gateway.nextSequence(`restock_return:${account}`);
   const confirm=await showConfirm(player,{area:'Restock',screen:'Return unused buffer stock',lines:[`Return all ${buffer.count} items in this buffer stack to your inventory? No coins are charged. Existing listings stay for sale.`],confirmLabel:'Collect stack',cancelLabel:'Cancel'});
   if(confirm!=='confirmed'||!valid())return;
   await changeMenuInventory(player,()=>{
    if(!valid())throw Error('Buffer collection session changed');
    service.returnBuffer(account,buffer.key,sequence,Date.now());
   });
   player.sendMessage('§aUnused market buffer stack collected.');return;
  }
 }catch(error){if(player.isValid)player.sendMessage(`§cBuffer collection: ${String(error)}`);}
}
