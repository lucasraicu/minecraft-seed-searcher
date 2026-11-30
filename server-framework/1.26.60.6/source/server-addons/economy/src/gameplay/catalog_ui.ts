import {itemIcon,friendlyItemName} from './item_presentation.js';
import {withListingStock} from './listing_shelf_transaction.js';
import {system,type Player} from '@minecraft/server';
import {ActionFormData,MessageFormData,ModalFormData} from '@minecraft/server-ui';
import type {EconomyPlatform,StallRecord,StallLocation,ItemPreview,LotRecord} from './types.js';
import {quoteListing,type ListingQuote} from '../core/market_listing.js';
import {SessionManager,isPlayerInProximity} from './validation.js';
import {requireBankAccess} from './bank_access.js';
import {playTransactionSuccessFeedback} from './transaction_feedback.js';
import {LABEL_MAX,WORDS,menuTitle,plain,tone,truncate} from './ui/menu.js';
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
export async function openShopCatalog(player:Player,platform:EconomyPlatform,stall:StallRecord,location:StallLocation,preview=false):Promise<void> {
 const token=SessionManager.token(player),account=platform.account(player),stallId=stall.stallId,ownerAtOpen=stall.ownerAccountId,target={...location};let page=0;
 const current=()=>{
  if(!player.isValid||!SessionManager.isCurrent(player,token)||platform.account(player)!==account||!isPlayerInProximity(player,target,8)||!platform.bank.canMutate(player))throw Error('Return to this shop and reopen its catalog');
  if(!requireBankAccess(player,platform))throw Error('Your Bank Card access changed');
  if(typeof platform.bank.stallAt==='function'&&typeof player.dimension.getBlock==='function'){const block=player.dimension.getBlock(target);if(!block||platform.bank.stallAt(block)?.id!==stallId)throw Error('This counter or shelf is no longer linked to the shop');}
  const live=platform.engine.getLedger().stalls.get(stallId);if(!live||live.status!=='ACTIVE'||live.ownerAccountId!==ownerAtOpen)throw Error('This shop is no longer trading');return live;
 };
 try{
  while(true){
   const live=current(),lots=live.lotIds.map(id=>platform.engine.getLedger().lots.get(id)).filter((lot):lot is LotRecord=>lot?.status==='ACTIVE');
   const pages=Math.max(1,Math.ceil(lots.length/PAGE_SIZE));page=Math.min(page,pages-1);const rows=lots.slice(page*PAGE_SIZE,page*PAGE_SIZE+PAGE_SIZE),ids=rows.map(lot=>lot.lotId);
   const form=new ActionFormData().title(menuTitle('Shop',live.displayName)).body(`${preview?tone('warning','Customer preview')+' · ':''}Sold by ${tone('value',plain(platform.engine.getAccount(live.ownerAccountId)?.displayName||'Merchant'))}\n${tone('muted',`Page ${page+1}/${pages}`)}${rows.length?'\nChoose a listing to see details.':'\nNothing is for sale right now.'}`);
   for(const lot of rows)form.button(`${truncate(title(lot),LABEL_MAX)}\n${tone('muted',`${lot.priceCoins} coins · ${pack(lot)?`${lot.catalog!.components.length} items in pack`:`${lot.count} items`}`)}`,itemIcon(lot.itemPreview.typeId));
   const previous=page>0?rows.length:-1,next=page+1<pages?rows.length+(page>0?1:0):-1;
   if(previous>=0)form.button(WORDS.previous);if(next>=0)form.button(WORDS.next);form.button(WORDS.close);
   const answer=await form.show(player);if(answer.canceled||answer.selection===undefined)return;current();
   if(answer.selection===previous){page--;continue;}if(answer.selection===next){page++;continue;}const lotId=ids[answer.selection];if(!lotId)return;
   while(true){
    current();const liveLot=platform.engine.getLedger().lots.get(lotId);if(!liveLot||liveLot.status!=='ACTIVE'||liveLot.stallId!==stallId)break;
    const captured=JSON.parse(JSON.stringify(liveLot)) as LotRecord,one=quoteListing(captured,1,captured.catalog),max=Math.min(16,captured.catalog?.stock.length??1);
    const offers=captured.catalog?.offers.map(offer=>`${offer.minimumCopies} or more: ${offer.totalCoins} coins for ${offer.minimumCopies}; larger quantities use the same rate, rounded up.`).join('\n');
    const details=new ActionFormData().title(menuTitle('Shop',title(captured))).body(`One complete ${pack(captured)?'pack':'lot'}:\n\n${contents(one)}\n\n${max} complete ${pack(captured)?'packs':'lots'} available\n${captured.priceCoins} coins each${offers?`\n\nQuantity offers:\n${offers}`:''}`);
    if(!preview)details.button(max===1?'Review purchase':'Choose quantity');details.button(WORDS.back);
    const selected=await details.show(player);if(selected.canceled||selected.selection===undefined)return;current();if(preview||selected.selection!==0)break;
    let copies=1;
    if(max!==1){
     const labels=Array.from({length:max},(_,i)=>{const quote=quoteListing(captured,i+1,captured.catalog);return `${i+1} ${pack(captured)?'pack(s)':'lot(s)'} · ${quote.priceCoins} coins${quote.savingCoins?` · save ${quote.savingCoins}`:''}`;});
     const quantity=await new ModalFormData().title(menuTitle('Shop','Quantity')).dropdown('Complete listing copies',labels,{defaultValueIndex:0}).submitButton('Review Total').show(player);
     if(quantity.canceled||!quantity.formValues)continue;current();const index=quantity.formValues[0];if(typeof index!=='number'||!Number.isSafeInteger(index)||index<0||index>=max)continue;
     copies=index+1;
    }
    const quote=quoteListing(captured,copies,captured.catalog),fresh=platform.engine.getLedger().lots.get(lotId);
    if(!fresh||fresh.status!=='ACTIVE'||fresh.revision!==captured.revision||fresh.priceCoins!==captured.priceCoins){player.sendMessage('§eListing changed. Review the updated details.');continue;}
    const balance=platform.engine.getBalance(account);if(!balance.ok)throw Error(balance.error.message);
    const enough=balance.value.coins>=quote.priceCoins;
    const confirm=await new MessageFormData().title(menuTitle('Shop','Confirm purchase')).body(`${title(captured)} · ${quote.copies} complete ${pack(captured)?'pack(s)':'lot(s)'}\n\n${contents(quote)}\n\nTotal: ${quote.priceCoins} coins${quote.savingCoins?`\nSaving: ${quote.savingCoins} coins`:''}\nCurrent balance: ${balance.value.coins} coins\n${enough?`Balance after purchase: ${balance.value.coins-quote.priceCoins} coins`:`Short by ${quote.priceCoins-balance.value.coins} coins`}\n\n${enough?'Confirm the complete purchase?':'Add funds at a teller before buying.'}`).button1(enough?`Buy for ${quote.priceCoins} coins`:WORDS.back).button2(WORDS.cancel).show(player);
    if(confirm.canceled||confirm.selection!==0||!enough)continue;current();
    const latestBalance=platform.engine.getBalance(account);if(!latestBalance.ok)throw Error(latestBalance.error.message);
    if(latestBalance.value.coins!==balance.value.coins){player.sendMessage('§eYour balance changed. Review the current total and balance.');continue;}
    const bought=await withListingStock(platform,stallId,()=>{current();const latest=platform.engine.getBalance(account);if(!latest.ok||latest.value.coins!==balance.value.coins)throw Error('Balance changed while recalling display stock; reopen the purchase review');},()=>platform.engine.buyLot(account,lotId,{copies:quote.copies,expectedRevision:quote.revision,expectedPrice:captured.priceCoins,expectedTotal:quote.priceCoins}));
    if(!bought.ok){player.sendMessage(`§ePurchase stopped: ${bought.error.message}`);continue;}
    if(bought.value.deliveryPending&&bought.value.recoveryId){
     let delivered=0,completed=false;
     for(let step=0;step<96;step++){
      try{current();}catch{if(player.isValid)player.sendMessage('§eYour purchase is saved. Collect the remaining original items at a teller.');return;}
      const claimed=platform.engine.claimRecoveryItem(account,bought.value.recoveryId);
      if(!claimed.ok){player.sendMessage(`§ePurchase saved; ${delivered} items delivered. Item Recovery at a teller retains the remaining claim. ${claimed.error.message}`);return;}
      delivered+=claimed.value.count;
      if(!claimed.value.moreRemaining){completed=!claimed.value.blockedRemainder&&platform.engine.isSaleCompleted(bought.value.opId);break;}
      if(claimed.value.count===0)break;
      await new Promise<void>(resolve=>system.runTimeout(resolve,1));
     }
     if(!completed){if(player.isValid)player.sendMessage('§ePurchase saved. Check Item Recovery for any remaining items or held component.');return;}
    }else if(bought.value.quarantined){player.sendMessage('§ePurchase needs recovery. Check Item Recovery at a teller for undelivered or held goods.');return;}
    platform.bank.refreshDisplays();playTransactionSuccessFeedback(player,platform,bought.value,{sound:'random.orb'});player.sendMessage(`§aPurchased ${quote.copies} complete ${pack(captured)?'pack(s)':'lot(s)'} for ${bought.value.priceCoins} coins.`);break;
   }
  }
 }catch(error){if(player.isValid)player.sendMessage(`§eShop: ${String(error instanceof Error?error.message:error).slice(0,260)}`);}
}
