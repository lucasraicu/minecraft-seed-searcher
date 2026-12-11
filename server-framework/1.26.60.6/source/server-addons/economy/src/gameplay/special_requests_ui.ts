import {friendlyItemName,itemIcon,searchItemCatalog} from './item_presentation.js';
import {changeMenuInventory} from '../runtime/menu_inventory.js';
import {isRequestActive} from './request_activity.js';
import {playTransactionSuccessFeedback} from './transaction_feedback.js';
import {ItemStack,ItemTypes,type Player} from '@minecraft/server';
import {ModalFormData} from '@minecraft/server-ui';
import type {EconomyPlatform} from './types.js';
import type {RequestItemSpec,SpecialRequest} from '../core/special_requests_engine.js';
import {SessionManager,isPlayerInProximity,validateIntegerText} from './validation.js';
import {requireBankAccess} from './bank_access.js';
import {sanitizeSafeDisplayName} from './verified_wealth_snapshot.js';
import {menuTitle,modalTitle,paginate,showConfirm,showMenu,tone,type ConfirmSpec} from './ui/menu.js';
export interface RequestBoardAnchor {dimension:string;x:number;y:number;z:number;}
const AREA='Item Requests';
const itemName=friendlyItemName;
let ordinaryCatalog:string[]|undefined;
function catalog():string[]{
 if(!ordinaryCatalog)ordinaryCatalog=ItemTypes.getAll().map(type=>type.id).filter(id=>{
  if(!id.startsWith('minecraft:'))return false;
  try{const item=new ItemStack(id,1);return item.maxAmount>1&&item.isStackableWith(new ItemStack(id,1));}catch{return false;}
 }).sort((a,b)=>itemName(a).localeCompare(itemName(b)));
 return ordinaryCatalog;
}

/** Plain-language status for players. */
export function requestStatusLabel(job:Pick<SpecialRequest,'status'>,own:boolean):string{
 switch(job.status){
  case 'OPEN':return 'Open';
  case 'DELIVERY_INTENT':return 'Delivering…';
  case 'COMPLETE':return own?'Delivered: collect it':'Delivered';
  case 'COLLECTION_INTENT':return 'Collecting…';
  case 'COLLECTED':return 'Collected';
  case 'CANCELLED':return 'Cancelled, refunded';
  case 'EXPIRED':return 'Expired, refunded';
  case 'HELD':return 'Held for operator review';
 }
}
/** "2d 5h left", "3h left", "Expired". */
export function timeLeft(expiresAt:number,now:number):string{
 const ms=expiresAt-now;if(ms<=0)return 'Expired';
 const h=Math.floor(ms/3_600_000),d=Math.floor(h/24);
 return d?`${d}d ${h%24}h left`:h?`${h}h left`:`${Math.max(1,Math.ceil(ms/60_000))}m left`;
}
function requirements(item:RequestItemSpec):string[]{
 const lines:string[]=[];
 if(item.maxDamage!==undefined)lines.push(`Damage no worse than ${item.maxDamage}`);
 if(item.enchantments&&Object.keys(item.enchantments).length)
  lines.push('Exact enchantments: '+Object.entries(item.enchantments).map(([k,v])=>`${friendlyItemName(k)} ${v}`).join(', '));
 return lines;
}

/** Custom-confirm rows for the same conditions: one row per enchantment so none is cut off. */
function requirementFacts(item:RequestItemSpec):[string,string][]{
 const facts:[string,string][]=[];
 if(item.maxDamage!==undefined)facts.push(['Max damage',`No worse than ${item.maxDamage}`]);
 for(const [k,v] of Object.entries(item.enchantments??{}))facts.push(['Exact enchantment',`${friendlyItemName(k)} ${v}`]);
 return facts;
}
/** Post-request confirmation. Stock lines and custom facts carry every delivery condition. */
export function requestConfirmSpec(item:RequestItemSpec,reward:number,tier:number):ConfirmSpec{
 return {area:AREA,screen:'Confirm request',confirmLabel:`Post for ${reward} coins`,
  summary:{caption:'New request',headline:`${item.count} × ${itemName(item.typeId)}`,note:'Cancel before delivery, or let it expire in 3 days, for a full refund.'},
  facts:[...requirementFacts(item),['Reward held now',`${reward} coins`],['Request slots',`1 of ${tier}`],['Expires','In 3 days']],
  lines:[
  `${tone('value',`${item.count} × ${itemName(item.typeId)}`)} for ${tone('value',`${reward} coins`)}`,
  ...requirements(item),
  `The reward is held from your balance now and paid on delivery.`,
  `Cancel before delivery, or let it expire in 3 days, for a full refund.`,
  tone('muted',`Uses 1 of your ${tier} request slots.`)]};
}

function requestExampleId({typeId,maxDamage,enchantments}:RequestItemSpec):string {
 return JSON.stringify([typeId,maxDamage??null,enchantments?Object.entries(enchantments).sort():null]);
}

/** One option per distinct request requirement: equal stacks collapse; damage and enchantment differences stay separate. */
export function groupRequestExamples<T extends {spec:RequestItemSpec}>(examples:readonly T[]):T[]{
 const seen=new Set<string>(),out:T[]=[];
 for(const example of examples){
  const key=requestExampleId(example.spec);
  if(!seen.has(key)){seen.add(key);out.push(example);}
 }
 return out;
}

async function selectItem(player:Player,valid:()=>boolean):Promise<RequestItemSpec|undefined>{
 const source=await showMenu(player,{area:AREA,screen:'Choose item',
  body:['Search for an item, or use one you carry as an example. The example is not taken.'],
  buttons:[{id:'search',label:'Search items',role:'primary',icon:'textures/items/compass_item'},{id:'example',label:'Use an inventory example'}]});
 if(source.kind!=='selected'||source.id==='exit'||!valid())return;
 if(source.id==='search'){
  for(let attempt=0;attempt<20&&valid();attempt++){
   const search=await new ModalFormData().title(modalTitle(menuTitle(AREA,'Find an item'),AREA,'Find an item')).textField('Item name','For example: oak log or cobblestone').show(player);
   if(search.canceled||!search.formValues||!valid())return;
   const query=String(search.formValues[0]??'').trim(),items=searchItemCatalog(catalog(),query);
   if(!query||query.length>80){player.sendMessage('§eEnter an item name of 1–80 characters.§r');continue;}
   if(!items.length){player.sendMessage('§eNo item matches that name. Try the singular name, or use an inventory example.§r');continue;}
   // 6 matches + Search again + Back keeps the screen within 8 buttons.
   if(items.length>6){player.sendMessage(`§e${items.length} items match. Add a material or type, e.g. "oak log".§r`);continue;}
   const chosen=await showMenu(player,{area:AREA,screen:'Pick the item',body:[`Matches for “${query}”.`],
    buttons:[...items.map(id=>({id,label:itemName(id),icon:itemIcon(id)})),{id:'again',label:'Search again'}]});
   if(chosen.kind!=='selected'||chosen.id==='exit'||!valid())return;
   if(chosen.id==='again')continue;
   if(!items.includes(chosen.id))return;
   return {typeId:chosen.id,count:1};
  }
  return;
 }
 const inventory=player.getComponent('minecraft:inventory')?.container;if(!inventory)throw Error('Your inventory is unavailable');
 const examples:{spec:RequestItemSpec;label:string;detail?:string}[]=[];
 for(let i=0;i<inventory.size;i++){
  const item=inventory.getItem(i);if(!item||!item.typeId.startsWith('minecraft:'))continue;
  const ordinary=item.maxAmount>1&&item.isStackableWith(new ItemStack(item.typeId,1));
  const damage=item.getComponent('minecraft:durability'),enchants=item.getComponent('minecraft:enchantable');
  if(!ordinary&&!damage&&!enchants)continue;
  const spec:RequestItemSpec={typeId:item.typeId,count:1};
  if(!ordinary){if(damage)spec.maxDamage=damage.damage;if(enchants)spec.enchantments=Object.fromEntries(enchants.getEnchantments().map(e=>[e.type.id.replace(/^minecraft:/,''),e.level]));}
  examples.push({spec,label:itemName(item.typeId),detail:ordinary?undefined:requirements(spec).join(' · ')||undefined});
 }
 if(!examples.length)throw Error('Carry an item, tool or enchanted item to use as an example');
 const options=groupRequestExamples(examples);
 let page=0;
 for(let step=0;step<50&&valid();step++){
  const view=paginate(options,page,6);page=view.page;
  const response=await showMenu(player,{area:AREA,screen:'Inventory example',pager:{page:view.page,pages:view.pages},
   body:['Requests match the shown enchantments exactly and accept damage no worse than the example.'],
   buttons:view.items.map(example=>({id:requestExampleId(example.spec),label:example.label,detail:example.detail,icon:itemIcon(example.spec.typeId)}))});
  if(response.kind!=='selected'||response.id==='exit'||!valid())return;
  if(response.id==='previous'){page--;continue;}
  if(response.id==='next'){page++;continue;}
  return view.items.find(example=>requestExampleId(example.spec)===response.id)?.spec;
 }
 return;
}

export async function openSpecialRequestsMenu(player:Player,platform:EconomyPlatform,anchor:RequestBoardAnchor,collect=false):Promise<void>{
 if(!player.isValid||!SessionManager.acquire(player,'special_requests'))return;
 const account=platform.account(player),token=SessionManager.token(player);
 const valid=()=>{
  if(!player.isValid||!SessionManager.isCurrent(player,token)||platform.account(player)!==account||!platform.bank.canMutate(player)||!isPlayerInProximity(player,anchor,8)||!requireBankAccess(player,platform))return false;
  const block=player.dimension.getBlock(anchor);return block?.typeId==='economy:job_board'&&platform.bank.isTerminal(block);
 };
 try{
  if(!valid())return;
  const jobs=platform.requests,services=platform.services;
  if(!jobs||!services)throw Error('Item Requests are unavailable; ask an operator');
  const tier=services.binding(account)?.requestTier;
  if(!tier)throw Error('Item Requests are not enabled. Visit a teller → Server Card Services → Enable Item Requests (free).');
  const mine=()=>jobs.all().filter(job=>job.poster===account);
  const openSlots=()=>mine().filter(job=>['OPEN','DELIVERY_INTENT'].includes(job.status)||(job.status==='HELD'&&job.rewardState==='FUNDED')).length;
  for(let round=0;round<20&&valid();round++){
  const selected=collect&&round===0?{kind:'selected' as const,id:'mine'}:await showMenu(player,{area:AREA,exit:'close',
   body:['Ask for items and pay a reward when someone delivers the full amount.',tone('muted',`Your open requests: ${openSlots()} of ${tier}`)],
   summary:{caption:'Your open requests',headline:`${openSlots()} of ${tier}`,note:'Ask for items and pay a reward when someone delivers the full amount.'},
   buttons:[
    {id:'post',label:'Post a request',role:'primary',icon:'textures/items/paper'},
    {id:'browse',label:'Browse open requests',icon:'textures/items/book_normal'},
    {id:'mine',label:'My requests',detail:`${mine().length} total`,icon:'textures/blocks/chest_front'},
   ]});
  if(selected.kind!=='selected'||selected.id==='exit'||!valid())return;
  if(selected.id==='post'){
   if(openSlots()>=tier){
    throw Error(tier<5?`You have ${tier} open request. Upgrade to 5 at a teller (Server Card Services, 10 coins), or wait for one to finish.`
     :'You have 5 open requests, the maximum. Wait for one to be fulfilled, cancelled or expire.');
   }
   const item=await selectItem(player,valid);if(!item||!valid())return;
   const values=await new ModalFormData().title(modalTitle(menuTitle(AREA,`Request ${itemName(item.typeId)}`),AREA,`Request ${itemName(item.typeId)}`)).textField('Full quantity required','For example: 64').textField('Reward in bank coins','For example: 20').show(player);
   if(values.canceled||!values.formValues||!valid())return;
   const quantity=validateIntegerText(String(values.formValues[0]??''),1,3456,'Quantity'),reward=validateIntegerText(String(values.formValues[1]??''),1,platform.engine.getConfig().maxBalanceCoins,'Reward');
   if(!quantity.valid)throw Error(quantity.error);if(!reward.valid)throw Error(reward.error);
   item.count=quantity.value;const sequence=services.gateway.nextSequence(`requests_post:${account}`);
   const confirmed=await showConfirm(player,requestConfirmSpec(item,reward.value,tier));
   if(confirmed!=='confirmed'||!valid())return;
   const posted=jobs.post(account,item,reward.value,sequence,Date.now());
   playTransactionSuccessFeedback(player,platform,{opId:`${posted.id}:posted`,accountId:account});
   player.sendMessage(`§aRequest posted: ${item.count} × ${itemName(item.typeId)} for ${reward.value} coins. The reward is held until delivery or refund.§r`);return;
  }
  const own=selected.id==='mine';let page=0;
  for(let attempt=0;attempt<100&&valid();attempt++){
   const now=Date.now();
   const entries=jobs.all().filter(job=>own?job.poster===account:isRequestActive(job,now)&&job.poster!==account);
   const view=paginate(entries,page);page=view.page;
   const response=await showMenu(player,{area:AREA,screen:own?'My requests':'Open requests',pager:{page:view.page,pages:view.pages},
    body:[entries.length?(own?'Choose a request to collect or cancel it.':'Deliver the full amount to earn the reward.'):(own?'You have no requests yet.':'No open requests right now.')],
    summary:{caption:own?'Your requests':'Available requests',headline:own?`${entries.length} ${entries.length===1?'request':'requests'}`:`${entries.length} open`,
     note:entries.length?(own?'Open a fulfilled request to collect its delivery.':'Deliver the exact items to receive the posted reward.'):(own?'You have no requests yet.':'No open requests right now.')},
    buttons:view.items.map(job=>({id:job.id,icon:itemIcon(job.item.typeId),label:`${job.item.count} × ${itemName(job.item.typeId)}`,
     detail:own?`${job.reward} coins · ${requestStatusLabel(job,true)}${job.status==='OPEN'?` · ${timeLeft(job.expiresAt,now)}`:''}`
      :`${job.reward} coins · ${timeLeft(job.expiresAt,now)} · ${sanitizeSafeDisplayName(platform.engine.getAccount(job.poster)?.displayName)}`}))});
   if(response.kind!=='selected'||!valid())return;
   if(response.id==='exit')break; // Back returns to the board's main menu
   if(response.id==='previous'){page--;continue;}
   if(response.id==='next'){page++;continue;}
   const job=jobs.get(response.id),isOwner=job.poster===account;
   const action=job.status==='OPEN'?(isOwner?'cancel':'deliver'):job.status==='COMPLETE'&&isOwner?'collect':undefined;
   if(!action){player.sendMessage(`§eThis request is ${requestStatusLabel(job,isOwner).toLowerCase()}.${job.status==='HELD'||job.status.endsWith('INTENT')?' An operator must check this interrupted transfer.':''}§r`);continue;}
   const cancelSequence=services.gateway.nextSequence(`requests_cancel:${account}`);
   const what=tone('value',`${job.item.count} × ${itemName(job.item.typeId)}`);
   const spec=action==='deliver'?{screen:'Deliver items',confirmLabel:`Deliver ${job.item.count} items`,lines:[
     `Give ${what} from your inventory?`,...requirements(job.item),
     `You earn ${tone('value',`${job.reward} coins`)}, collected at a teller.`,
     tone('muted',`Requested by ${sanitizeSafeDisplayName(platform.engine.getAccount(job.poster)?.displayName)}`)]}
    :action==='cancel'?{screen:'Cancel request',confirmLabel:'Cancel and refund',cancelLabel:'Keep request',destructive:true,lines:[
     `Cancel your request for ${what}?`,`Your ${tone('value',`${job.reward} coins`)} come back to your balance.`]}
    :{screen:'Collect delivery',confirmLabel:'Collect delivery',lines:[
     `Collect your delivered ${what}?`]};
   const confirmed=await showConfirm(player,{area:AREA,...spec});
   if(confirmed!=='confirmed'||!valid())return;
   if(action==='cancel'){jobs.cancel(account,job.id,cancelSequence,job.revision,Date.now());player.sendMessage(`§aRequest cancelled. ${job.reward} coins refunded (held as a bank refund if your account is at its limit).§r`);}
   else{
    await changeMenuInventory(player,()=>{
     if(!valid())throw Error('The request session changed. Reopen the board.');
     if(action==='collect')jobs.collect(account,job.id,job.revision,Date.now());
     else jobs.fulfill(account,job.id,job.revision,Date.now());
    });
    player.sendMessage(action==='collect'?`§aCollected ${job.item.count} × ${itemName(job.item.typeId)}.§r`:`§aDelivered. ${job.reward} coins are waiting for you at a teller.§r`);
   }
   playTransactionSuccessFeedback(player,platform,{opId:`${job.id}:${jobs.get(job.id).revision}`,accountId:account});
   return;
  }
  }
 }catch(error){if(player.isValid)player.sendMessage(`§cItem Requests: ${String(error).replace(/^Error: /,'')}§r`);}
 finally{if(SessionManager.isCurrent(player,token))SessionManager.release(player.id);}
}
