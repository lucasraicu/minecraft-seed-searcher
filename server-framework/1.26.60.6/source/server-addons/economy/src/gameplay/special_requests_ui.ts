import {friendlyItemName,itemIcon,searchItemCatalog} from './item_presentation.js';
import {playTransactionSuccessFeedback} from './transaction_feedback.js';
import {ItemStack,ItemTypes,type Player} from '@minecraft/server';
import {ActionFormData,MessageFormData,ModalFormData} from '@minecraft/server-ui';
import type {EconomyPlatform} from './types.js';
import type {RequestItemSpec} from '../core/special_requests_engine.js';
import {SessionManager,isPlayerInProximity,validateIntegerText} from './validation.js';
import {requireBankAccess} from './bank_access.js';
import {sanitizeSafeDisplayName} from './verified_wealth_snapshot.js';
export interface RequestBoardAnchor {dimension:string;x:number;y:number;z:number;}
const itemName=friendlyItemName;
let ordinaryCatalog:string[]|undefined;
function catalog():string[]{
 if(!ordinaryCatalog)ordinaryCatalog=ItemTypes.getAll().map(type=>type.id).filter(id=>{
  if(!id.startsWith('minecraft:'))return false;
  try{const item=new ItemStack(id,1);return item.maxAmount>1&&item.isStackableWith(new ItemStack(id,1));}catch{return false;}
 }).sort((a,b)=>itemName(a).localeCompare(itemName(b)));
 return ordinaryCatalog;
}
async function selectItem(player:Player,valid:()=>boolean):Promise<RequestItemSpec|undefined>{
 const source=await new ActionFormData().title('Requested item').body('Choose an ordinary item, or use an item in your inventory as a requirements example. The example is not taken.')
  .button('Search ordinary items', 'textures/items/compass_item').button('Use an inventory example').show(player);
 if(source.canceled||source.selection===undefined||!valid())return;
 if(source.selection===0){
  for(let attempt=0;attempt<20&&valid();attempt++){
   const search=await new ModalFormData().title('Find an item').textField('Item name','For example: oak log or cobblestone').show(player);
   if(search.canceled||!search.formValues||!valid())return;
   const query=String(search.formValues[0]??'').trim(),items=searchItemCatalog(catalog(),query);
   if(!query||query.length>80){player.sendMessage('§eEnter an item name of 1–80 characters.');continue;}
   if(!items.length){player.sendMessage('§eNo supported ordinary item matches that name. Try a singular item name, or use an inventory example.');continue;}
   if(items.length>12){player.sendMessage(`§e${items.length} items match. Add a material or item type to narrow your search.`);continue;}
   const picker=new ActionFormData().title('Choose requested item').body(`Matches for “${query}”. Choose the exact item before setting quantity and reward.`);
   items.forEach(id=>picker.button(itemName(id),itemIcon(id)));picker.button('Search again').button('Cancel');
   const chosen=await picker.show(player);if(chosen.canceled||chosen.selection===undefined||!valid())return;
   if(chosen.selection===items.length)continue;
   if(chosen.selection<0||chosen.selection>=items.length)return;
   return {typeId:items[chosen.selection],count:1};
  }
  return;
 }
 if(source.selection!==1)return;
 const inventory=player.getComponent('minecraft:inventory')?.container;if(!inventory)throw Error('Your inventory is unavailable');
 const examples:{spec:RequestItemSpec;label:string}[]=[];
 for(let i=0;i<inventory.size;i++){
  const item=inventory.getItem(i);if(!item||!item.typeId.startsWith('minecraft:'))continue;
  const ordinary=item.maxAmount>1&&item.isStackableWith(new ItemStack(item.typeId,1));
  const damage=item.getComponent('minecraft:durability'),enchants=item.getComponent('minecraft:enchantable');
  if(!ordinary&&!damage&&!enchants)continue;
  const spec:RequestItemSpec={typeId:item.typeId,count:1};
  if(!ordinary){if(damage)spec.maxDamage=damage.damage;if(enchants)spec.enchantments=Object.fromEntries(enchants.getEnchantments().map(e=>[e.type.id.replace(/^minecraft:/,''),e.level]));}
  examples.push({spec,label:`${itemName(item.typeId)}${ordinary?'':` — ${spec.maxDamage===undefined?'':`damage ≤${spec.maxDamage}; `}${JSON.stringify(spec.enchantments??{})}`}`});
 }
 if(!examples.length)throw Error('Carry a matching ordinary item, tool or enchanted item whose requirements the server can read');
 const form=new ActionFormData().title('Inventory example').body('Special requests match the shown enchantments exactly and accept damage no worse than the example. Names and other hidden properties are not requested.');
 examples.forEach(example=>form.button(example.label,itemIcon(example.spec.typeId)));
 const response=await form.show(player);if(response.canceled||response.selection===undefined||!valid())return;
 return examples[response.selection]?.spec;
}
export async function openSpecialRequestsMenu(player:Player,platform:EconomyPlatform,anchor:RequestBoardAnchor):Promise<void>{
 if(!player.isValid||!SessionManager.acquire(player,'special_requests'))return;
 const account=platform.account(player);
 const valid=()=>{
  if(!player.isValid||platform.account(player)!==account||!platform.bank.canMutate(player)||!isPlayerInProximity(player,anchor,8)||!requireBankAccess(player,platform))return false;
  const block=player.dimension.getBlock(anchor);return block?.typeId==='economy:job_board'&&platform.bank.isTerminal(block);
 };
 try{
  if(!valid())return;
  const jobs=platform.requests,services=platform.services;
  if(!jobs||!services)throw Error('Item Requests are unavailable; ask an operator');
  if(!services.binding(account)?.requestTier)throw Error('Item Requests are not enabled. Visit a teller → Bank Card Services → Enable Item Requests (free).');
  const selected=await new ActionFormData().title('Item Requests').body('Fulfill the entire quantity at once. Rewards become pending earnings at the teller. Delivered items wait in the poster’s own request chest. Open requests expire after three real days with a full refund.')
   .button('Post an item request').button('Browse open requests').button('My requests and deliveries').show(player);
  if(selected.canceled||selected.selection===undefined||!valid())return;
  if(selected.selection===0){
   const item=await selectItem(player,valid);if(!item||!valid())return;
   const values=await new ModalFormData().title(`Request ${itemName(item.typeId)}`).textField('Full quantity required','For example: 64').textField('Reward in bank coins','For example: 20').show(player);
   if(values.canceled||!values.formValues||!valid())return;
   const quantity=validateIntegerText(String(values.formValues[0]??''),1,3456,'Quantity'),reward=validateIntegerText(String(values.formValues[1]??''),1,platform.engine.getConfig().maxBalanceCoins,'Reward');
   if(!quantity.valid)throw Error(quantity.error);if(!reward.valid)throw Error(reward.error);
   item.count=quantity.value;const sequence=services.gateway.nextSequence(`requests_post:${account}`);
   const confirmation=await new MessageFormData().title('Confirm Item Request').body(`${item.count} × ${itemName(item.typeId)}\nReward: ${reward.value} coins, held from your available balance.\n${item.maxDamage===undefined?'':`Maximum damage: ${item.maxDamage}\n`}${item.enchantments?`Exact enchantments: ${JSON.stringify(item.enchantments)}\n`:''}Expiry: three real days. Cancel before fulfillment for a full refund.`).button1('Post and hold reward').button2('Cancel').show(player);
   if(confirmation.canceled||confirmation.selection!==0||!valid())return;
   const posted=jobs.post(account,item,reward.value,sequence,Date.now());
   playTransactionSuccessFeedback(player,platform,{opId:`${posted.id}:posted`,accountId:account});player.sendMessage('§aItem Request posted. Its reward is held safely until fulfillment or refund.');return;
  }
  if(selected.selection!==1&&selected.selection!==2)return;
  const own=selected.selection===2;let page=0;
  for(let attempt=0;attempt<100&&valid();attempt++){
   const entries=jobs.all().filter(job=>own?job.poster===account:job.status==='OPEN'&&Date.now()<job.expiresAt&&job.poster!==account);
   page=Math.min(page,Math.max(0,Math.ceil(entries.length/20)-1));const visible=entries.slice(page*20,page*20+20);
   const form=new ActionFormData().title(own?'My requests and deliveries':'Open Item Requests').body(entries.length?`Page ${page+1}/${Math.ceil(entries.length/20)}`:'No matching requests.');
   visible.forEach(job=>form.button(`${job.item.count} × ${itemName(job.item.typeId)}\n${job.reward} coins · ${job.status}`,itemIcon(job.item.typeId)));
   form.button('Previous page').button('Next page');
   const response=await form.show(player);if(response.canceled||response.selection===undefined||!valid())return;
   if(response.selection===visible.length){page=Math.max(0,page-1);continue;}
   if(response.selection===visible.length+1){page++;continue;}
   const selectedJob=visible[response.selection];if(!selectedJob)return;
   const job=jobs.get(selectedJob.id),isOwner=job.poster===account;
   const action=job.status==='OPEN'?(isOwner?'Cancel and refund':'Deliver all items'):job.status==='COMPLETE'&&isOwner?'Collect entire delivery':undefined;
   if(!action){player.sendMessage(`§eRequest status: ${job.status}.${job.status==='HELD'||job.status.endsWith('INTENT')?' An operator must inspect this interrupted transfer.':''}`);return;}
   const cancelSequence=services.gateway.nextSequence(`requests_cancel:${account}`);
   const confirmation=await new MessageFormData().title(action).body(`${job.item.count} × ${itemName(job.item.typeId)}\nReward: ${job.reward} coins\nPoster: ${sanitizeSafeDisplayName(platform.engine.getAccount(job.poster)?.displayName)}\n${job.item.maxDamage===undefined?'':`Maximum damage: ${job.item.maxDamage}`} ${job.item.enchantments?JSON.stringify(job.item.enchantments):''}`.replace(/\n$/,''))
    .button1(action).button2('Back').show(player);
   if(confirmation.canceled||confirmation.selection!==0||!valid())return;
   if(isOwner&&job.status==='OPEN'){jobs.cancel(account,job.id,cancelSequence,job.revision,Date.now());player.sendMessage('§aRequest cancelled. The full reward was returned or protected as a bank refund if your account is at its limit.');}
   else if(isOwner){jobs.collect(account,job.id,job.revision,Date.now());player.sendMessage('§aEntire request delivery collected.');}
   else{jobs.fulfill(account,job.id,job.revision,Date.now());player.sendMessage(`§aRequest fulfilled. ${job.reward} coins are pending earnings; collect them at a teller.`);}
   playTransactionSuccessFeedback(player,platform,{opId:`${job.id}:${jobs.get(job.id).revision}`,accountId:account});
   return;
  }
 }catch(error){if(player.isValid)player.sendMessage(`§cItem Requests: ${String(error)}`);}
 finally{SessionManager.release(player.id);}
}
