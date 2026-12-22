import {changeMenuInventory} from '../runtime/menu_inventory.js';
import {itemIcon,friendlyItemName} from './item_presentation.js';
import {withListingStock} from './listing_shelf_transaction.js';
import {type Player} from '@minecraft/server';
import {ModalFormData} from '@minecraft/server-ui';
import type {EconomyPlatform,StallRecord,StallLocation,ItemPreview,LotRecord} from './types.js';
import {quoteListing,type ListingQuote} from '../core/market_listing.js';
import {SessionManager,isPlayerInProximity} from './validation.js';
import {requireBankAccess} from './bank_access.js';
import {playTransactionSuccessFeedback} from './transaction_feedback.js';
import {WORDS,menuTitle,modalTitle,plain,tone,showMenu,showConfirm} from './ui/menu.js';
const PAGE_SIZE=5;
export function describeMarketItem(preview:ItemPreview,quantity=preview.amount):string {
 const rows=[`${quantity} × ${preview.nameTag?plain(preview.nameTag):friendlyItemName(preview.typeId)}`];
 if(preview.nameTag)rows.push(`Item: ${friendlyItemName(preview.typeId)}`);
 if(preview.damage!==undefined)rows.push(preview.maxDamage?`Durability: ${preview.maxDamage-preview.damage}/${preview.maxDamage}`:`Damage: ${preview.damage}`);
 if(preview.enchantmentsSummary?.length)rows.push(`Enchantments: ${preview.enchantmentsSummary.map(e=>friendlyItemName(e.replace(/:(\d+)$/,' $1'))).join(', ')}`);
 if(preview.potion)rows.push(`Potion: ${friendlyItemName(preview.potion.effectId)} · ${friendlyItemName(preview.potion.deliveryId)}${preview.potion.durationTicks!==undefined?` · ${preview.potion.durationTicks/20}s`:''}`);
 if(preview.lore?.length)rows.push(`Lore:\n${preview.lore.join('\n')}`);return rows.join('\n');
}
const contents=(quote:ListingQuote)=>quote.components.map(component=>describeMarketItem(component.preview,component.quantity)).join('\n\n');
const pack=(lot:LotRecord)=>lot.catalog?.kind==='PACK'||(lot.catalog?.components.length??1)>1;
const title=(lot:LotRecord)=>plain(lot.catalog?.name||lot.itemPreview.nameTag||friendlyItemName(lot.itemPreview.typeId));
/** Native forms deliberately show five catalog entries, then exact details,
 * quantity/rates and a separate final confirmation. Browsing never charges. */
/** Custom-UI marker on the owner's preview so it can't be mistaken for the live shop. */
export const PREVIEW_MARK='Customer preview — purchases disabled';
export async function openShopCatalog(player:Player,platform:EconomyPlatform,stall:StallRecord,location:StallLocation,preview=false):Promise<void> {
 const token=SessionManager.token(player),account=platform.account(player),stallId=stall.stallId,ownerAtOpen=stall.ownerAccountId,target={...location};let page=0;
 const current=()=>{
  if(!player.isValid||!SessionManager.isCurrent(player,token)||platform.account(player)!==account||!isPlayerInProximity(player,target,8)||!platform.bank.canMutate(player))throw Error('Return to this shop and reopen its catalog');
  if(!requireBankAccess(player,platform))throw Error('Your Server Card access changed');
  if(typeof platform.bank.stallAt==='function'&&typeof player.dimension.getBlock==='function'){const block=player.dimension.getBlock(target);if(!block||platform.bank.stallAt(block)?.id!==stallId)throw Error('This counter or shelf is no longer linked to the shop');}
  const live=platform.engine.getLedger().stalls.get(stallId);if(!live||live.status!=='ACTIVE'||live.ownerAccountId!==ownerAtOpen)throw Error('This shop is no longer trading');return live;
 };
 try{
  while(true){
   const live=current(),lots=live.lotIds.map(id=>platform.engine.getLedger().lots.get(id)).filter((lot):lot is LotRecord=>lot?.status==='ACTIVE');
   const pages=Math.max(1,Math.ceil(lots.length/PAGE_SIZE));page=Math.min(page,pages-1);const rows=lots.slice(page*PAGE_SIZE,page*PAGE_SIZE+PAGE_SIZE);
   const seller=plain(platform.engine.getAccount(live.ownerAccountId)?.displayName||'Merchant');
   const answer=await showMenu(player,{area:'Shop',screen:live.displayName,exit:'close',pager:{page,pages},
    summary:{caption:preview?PREVIEW_MARK:'Seller',headline:seller,note:preview?'What customers see. Sold by '+seller+'.':rows.length?'Each price buys the quantity shown.':'Nothing is for sale right now.'},
    body:[live.displayName,(preview?'Customer preview · ':'')+'Sold by '+plain(platform.engine.getAccount(live.ownerAccountId)?.displayName||'Merchant'),
     rows.length?'Choose a listing to see details.':'Nothing is for sale right now.'],
    buttons:rows.map(lot=>({id:lot.lotId,label:title(lot),detail:`${lot.priceCoins} coins · ${pack(lot)?lot.catalog!.components.length+' items in pack':lot.count+' items'}`,icon:itemIcon(lot.itemPreview.typeId)}))
   });
   if(answer.kind!=='selected'||answer.id==='exit')return;current();
   if(answer.id==='previous'){page--;continue;}if(answer.id==='next'){page++;continue;}
   const lotId=answer.id;
   while(true){
    current();const liveLot=platform.engine.getLedger().lots.get(lotId);if(!liveLot||liveLot.status!=='ACTIVE'||liveLot.stallId!==stallId)break;
    const captured=JSON.parse(JSON.stringify(liveLot)) as LotRecord,one=quoteListing(captured,1,captured.catalog),max=Math.min(16,captured.catalog?.stock.length??1);
    const selected=await showMenu(player,{area:'Shop',screen:title(captured),body:[
     // Keep a clear customer-preview notice on listing details in stock menus too.
     ...(preview?[tone('warning',PREVIEW_MARK)]:[]),title(captured),`One complete ${pack(captured)?'pack':'lot'}:\n\n${contents(one)}`,
     `${max} complete ${pack(captured)?'packs':'lots'} available`,`${captured.priceCoins} coins each`,
     ...(!pack(captured)&&captured.count>1?[`Unit price: ${captured.priceCoins} coins for ${captured.count} items`]:[])
    ],buttons:preview?[]:[{id:'review',label:max===1?'Review purchase':'Choose quantity',icon:itemIcon(captured.itemPreview.typeId)}]});
    if(selected.kind!=='selected')return;current();if(preview||selected.id!=='review')break;
    let copies=1;
    if(max!==1){
     const labels=Array.from({length:max},(_,i)=>{const quote=quoteListing(captured,i+1,captured.catalog);return `${i+1} ${pack(captured)?'pack(s)':'lot(s)'} · ${quote.priceCoins} coins`;});
     const quantity=await new ModalFormData().title(modalTitle(menuTitle('Shop','Quantity'),'Shop','Quantity')).dropdown('Complete listing copies',labels,{defaultValueIndex:0}).submitButton('Review Total').show(player);
     if(quantity.canceled||!quantity.formValues)continue;current();const index=quantity.formValues[0];if(typeof index!=='number'||!Number.isSafeInteger(index)||index<0||index>=max)continue;
     copies=index+1;
    }
    const quote=quoteListing(captured,copies,captured.catalog),fresh=platform.engine.getLedger().lots.get(lotId);
    if(!fresh||fresh.status!=='ACTIVE'||fresh.revision!==captured.revision||fresh.priceCoins!==captured.priceCoins){player.sendMessage('§eListing changed. Review the updated details.');continue;}
    const balance=platform.engine.getBalance(account);if(!balance.ok)throw Error(balance.error.message);
    const enough=balance.value.coins>=quote.priceCoins;
    const confirm=await showConfirm(player,{area:'Shop',screen:'Confirm purchase',lines:[`${title(captured)} · ${quote.copies} complete ${pack(captured)?'pack(s)':'lot(s)'}\n\n${contents(quote)}\n\nTotal: ${quote.priceCoins} coins\nCurrent balance: ${balance.value.coins} coins\n${enough?`Balance after purchase: ${balance.value.coins-quote.priceCoins} coins`:`Short by ${quote.priceCoins-balance.value.coins} coins`}\n\n${enough?'Confirm the complete purchase?':'Add funds at a teller before buying.'}`],confirmLabel:enough?`Buy for ${quote.priceCoins} coins`:WORDS.back});
    if(confirm!=='confirmed'||!enough)continue;current();
    const latestBalance=platform.engine.getBalance(account);if(!latestBalance.ok)throw Error(latestBalance.error.message);
    if(latestBalance.value.coins!==balance.value.coins){player.sendMessage('§eYour balance changed. Review the current total and balance.');continue;}
    const bought=await changeMenuInventory(player,()=>withListingStock(platform,stallId,()=>{current();const latest=platform.engine.getBalance(account);if(!latest.ok||latest.value.coins!==balance.value.coins)throw Error('Balance changed while recalling display stock; reopen the purchase review');},()=>platform.engine.buyLot(account,lotId,{copies:quote.copies,expectedRevision:quote.revision,expectedPrice:captured.priceCoins,expectedTotal:quote.priceCoins})));
    if(!bought.ok){player.sendMessage(`§ePurchase stopped: ${bought.error.message}`);continue;}
    if(bought.value.deliveryPending&&bought.value.recoveryId){
     let delivered=0,completed=false;
     for(let step=0;step<96;step++){
      try{current();}catch{if(player.isValid)player.sendMessage('§eYour purchase is saved. Collect the remaining original items at a teller.');return;}
      const claimed=await changeMenuInventory(player,()=>{current();return platform.engine.claimRecoveryItem(account,bought.value.recoveryId!);});
      if(!claimed.ok){player.sendMessage(`§ePurchase saved; ${delivered} items delivered. Item Recovery at a teller retains the remaining claim. ${claimed.error.message}`);return;}
      delivered+=claimed.value.count;
      if(!claimed.value.moreRemaining){completed=!claimed.value.blockedRemainder&&platform.engine.isSaleCompleted(bought.value.opId);break;}
      if(claimed.value.count===0)break;
     }
     if(!completed){if(player.isValid)player.sendMessage('§ePurchase saved. Check Item Recovery for any remaining items or held component.');return;}
    }else if(bought.value.quarantined){player.sendMessage('§ePurchase needs recovery. Check Item Recovery at a teller for undelivered or held goods.');return;}
    platform.bank.refreshDisplays();playTransactionSuccessFeedback(player,platform,bought.value,{sound:'random.orb'});player.sendMessage(`§aPurchased ${quote.copies} complete ${pack(captured)?'pack(s)':'lot(s)'} for ${bought.value.priceCoins} coins.`);break;
   }
  }
 }catch(error){if(player.isValid)player.sendMessage(`§eShop: ${String(error instanceof Error?error.message:error).slice(0,260)}`);}
}
