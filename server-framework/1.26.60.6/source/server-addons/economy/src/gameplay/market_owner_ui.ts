import {withListingStock} from './listing_shelf_transaction.js';
import {inventoryStockGroups,type InventoryStockGroup} from './inventory_stock.js';
import {friendlyItemName,itemIcon} from './item_presentation.js';
import type {Player,ItemStack} from '@minecraft/server';
import {ActionFormData,MessageFormData,ModalFormData} from '@minecraft/server-ui';
import type {EconomyPlatform,StallRecord,StallLocation,ItemPreview,LotRecord} from './types.js';
import type {ServerMilestonesCompanion} from './advancements.js';
import {SessionManager,isPlayerInProximity,sanitizeDisplayName,validateIntegerText} from './validation.js';
import {requireBankAccess} from './bank_access.js';
import {displaySampleIdentity} from '../runtime/display_sample_identity.js';
import {validateQuantityOffers,type QuantityOffer} from '../core/market_listing.js';
import {describeMarketItem} from './catalog_ui.js';
const safeItemLabel=(item:ItemStack)=>sanitizeDisplayName(item.nameTag||friendlyItemName(item.typeId),48);
const plainError=(error:unknown)=>String(error instanceof Error?error.message:error).slice(0,260);
function ownerSession(player:Player,platform:EconomyPlatform,stall:StallRecord,location:StallLocation){
 const token=SessionManager.token(player),owner=platform.account(player),stallId=stall.stallId,target={...location};
 return ()=>{
  if(!player.isValid||!SessionManager.isCurrent(player,token)||platform.account(player)!==owner||!isPlayerInProximity(player,target,8)||!platform.bank.canMutate(player)||!requireBankAccess(player,platform))throw Error('Return to your shop and reopen its owner menu');
  const current=platform.engine.getLedger().stalls.get(stallId);if(!current||current.status!=='ACTIVE'||current.ownerAccountId!==owner)throw Error('This shop no longer belongs to your active session');
  if(typeof platform.bank.stallAt==='function'&&typeof player.dimension.getBlock==='function'){const block=player.dimension.getBlock(target);if(!block||platform.bank.stallAt(block)?.id!==stallId)throw Error('This storefront is no longer linked to your shop');}return {owner,stall:current};
 };
}
export async function openCatalogFeatureInfo(player:Player,platform:EconomyPlatform,stall:StallRecord,feature:string):Promise<void>{
 const tier=stall.tier??5,cost=tier===5?30:tier===10?20:0;
 const response=await new MessageFormData().title(feature).body(tier<20?`Requires twenty listing slots.\nCurrent capacity: ${tier}\nRemaining capacity upgrades: ${cost} coins total.\n\nBuy capacity through Teller → Bank Card Services. Selecting this feature does not buy an upgrade.${platform.isNativeCatalogQualified?.()!==true?'\n\nPack and quantity transfers are still awaiting server qualification; buying capacity does not activate them yet.':''}`:'This feature is awaiting the server’s item-transfer qualification. No charge.').button1(tier<20?'Upgrade at Teller':'Back').button2('Back').show(player);
 if(!response.canceled&&response.selection===0&&tier<20&&player.isValid)player.sendMessage('§eVisit a teller → Bank Card Services → listing capacity. Review its ordinary upgrade confirmation before paying.');
}
export async function openPackListing(player:Player,platform:EconomyPlatform,stall:StallRecord,location:StallLocation,milestones?:ServerMilestonesCompanion):Promise<void>{
 const current=ownerSession(player,platform,stall,location);
 try{
  const initial=current();if((initial.stall.tier??5)!==20||platform.isNativeCatalogQualified?.()!==true){await openCatalogFeatureInfo(player,platform,initial.stall,'Pack Listings');return;}
  const details=await new ModalFormData().title('New Pack Listing').textField('Pack name (up to 48 characters)','Hunting Pack').textField('Price for one whole pack','Whole coins').dropdown('Component stacks',['1','2','3','4','5','6'],{defaultValueIndex:1}).submitButton('Choose Real Items').show(player);
  if(details.canceled||!details.formValues)return;current();
  const name=sanitizeDisplayName(String(details.formValues[0]??''),48),price=validateIntegerText(String(details.formValues[1]??''),1,platform.engine.getConfig().maxPriceCoins,'Whole-pack price'),choice=details.formValues[2];
  if(!price.valid)throw Error(price.error);
  if(!name||typeof choice!=='number'||!Number.isSafeInteger(choice)||choice<0||choice>5)throw Error('Enter a name and one to six component entries');
  const selected:Array<{slot:number;quantity:number;identity:string;preview:ItemPreview}>=[];
  for(let component=0;component<=choice;component++){
   let page=0;
   while(true){
    current();const inventory=player.getComponent('minecraft:inventory')?.container;if(!inventory)throw Error('Your inventory is unavailable');
    const options=Array.from({length:inventory.size},(_,slot)=>({slot,item:inventory.getItem(slot)})).filter(entry=>entry.item&&!selected.some(s=>s.slot===entry.slot)&&platform.inventory.isSupportedItem(entry.item).supported);
    if(!options.length)throw Error('No unused supported inventory stack remains. Each component needs its own real slot.');
    const pages=Math.ceil(options.length/5);page=Math.min(page,pages-1);const rows=options.slice(page*5,page*5+5),form=new ActionFormData().title(`Component ${component+1}/${choice+1}`).body('Choose a real inventory stack. Each entry is at most one stack; repeated item types may use separate slots.');
    for(const entry of rows)form.button(`Slot ${entry.slot+1}: ${entry.item!.nameTag||friendlyItemName(entry.item!.typeId)}\n${entry.item!.amount} available`,itemIcon(entry.item!.typeId));
    const previous=page>0?rows.length:-1,next=page+1<pages?rows.length+(page>0?1:0):-1;if(previous>=0)form.button('Previous');if(next>=0)form.button('Next');form.button('Cancel');
    const picked=await form.show(player);if(picked.canceled||picked.selection===undefined)return;current();if(picked.selection===previous){page--;continue;}if(picked.selection===next){page++;continue;}const entry=rows[picked.selection];if(!entry)return;
    const item=player.getComponent('minecraft:inventory')?.container?.getItem(entry.slot);if(!item)throw Error('The selected stack changed');const identity=displaySampleIdentity(item),maximum=Math.min(item.amount,item.maxAmount);
    const amount=await new ModalFormData().title(`Component ${component+1} Quantity`).textField(`Whole quantity (1–${maximum})`,'Quantity',{defaultValue:String(maximum)}).submitButton('Add Component').show(player);
    if(amount.canceled||!amount.formValues)return;current();const quantity=validateIntegerText(String(amount.formValues[0]??''),1,maximum,'Component quantity');if(!quantity.valid)throw Error(quantity.error);
    const fresh=player.getComponent('minecraft:inventory')?.container?.getItem(entry.slot);if(!fresh||displaySampleIdentity(fresh)!==identity)throw Error('The selected inventory stack changed; no items were taken');
    selected.push({slot:entry.slot,quantity:quantity.value,identity,preview:{...platform.inventory.createPreview(fresh),amount:quantity.value}});break;
   }
  }
  const confirmed=await new MessageFormData().title('Confirm Pack Listing').body(`${name}\n\n${selected.map(entry=>describeMarketItem(entry.preview,entry.quantity)).join('\n\n')}\n\n${price.value} coins for this whole pack\nUses one listing position. These real items enter sale custody. Shelf originals remain accounted within complete sale stock.`).button1('List This Pack').button2('Cancel').show(player);
  if(confirmed.canceled||confirmed.selection!==0)return;const latest=current();if((latest.stall.tier??5)!==20||platform.isNativeCatalogQualified?.()!==true)throw Error('Pack entitlement or server qualification changed');
  const inventory=player.getComponent('minecraft:inventory')?.container;for(const entry of selected){const item=inventory?.getItem(entry.slot);if(!item||displaySampleIdentity(item)!==entry.identity)throw Error('A selected stack changed; reopen pack creation');}
  const result=await withListingStock(platform,stall.stallId,()=>{current();for(const entry of selected){const item=player.getComponent('minecraft:inventory')?.container?.getItem(entry.slot);if(!item||displaySampleIdentity(item)!==entry.identity)throw Error('Selected pack stock changed during shelf recall');}},()=>{const items=platform.inventory.selectStacks(latest.owner,selected.map(entry=>entry.slot));return platform.engine.listPack(latest.owner,stall.stallId,name,selected.map((entry,index)=>({item:items[index],count:entry.quantity})),price.value);});
  if(!result.ok)throw Error(result.error.message);platform.bank.refreshDisplays();player.sendMessage(`§aListed one complete ${name} pack for ${price.value} coins.`);if(result.value.firstListingMilestonePending)milestones?.awardMilestone8(player,latest.owner);
 }catch(error){if(player.isValid)player.sendMessage(`§ePack listing: ${plainError(error)}`);}
}
export async function openQuantityOffers(player:Player,platform:EconomyPlatform,stall:StallRecord,location:StallLocation):Promise<void>{
 const current=ownerSession(player,platform,stall,location);
 try{
  const initial=current();if((initial.stall.tier??5)!==20||platform.isNativeCatalogQualified?.()!==true){await openCatalogFeatureInfo(player,platform,initial.stall,'Quantity Offers');return;}
  let page=0,selected:LotRecord|undefined;
  while(!selected){
   const latest=current(),lots=latest.stall.lotIds.map(id=>platform.engine.getLedger().lots.get(id)).filter((lot):lot is LotRecord=>lot?.status==='ACTIVE');if(!lots.length)throw Error('Create a listing before configuring its offers');const pages=Math.ceil(lots.length/5);page=Math.min(page,pages-1);const rows=lots.slice(page*5,page*5+5),ids=rows.map(lot=>lot.lotId),form=new ActionFormData().title('Quantity Offers').body('Offers apply only to identical copies of this exact listing in one checkout. No other shop or listing is included.');
   rows.forEach(lot=>form.button(`${lot.catalog?.name||lot.itemPreview.nameTag||lot.itemPreview.typeId}\n${lot.priceCoins} coins per complete copy`));const previous=page>0?rows.length:-1,next=page+1<pages?rows.length+(page>0?1:0):-1;if(previous>=0)form.button('Previous');if(next>=0)form.button('Next');form.button('Back');const choice=await form.show(player);if(choice.canceled||choice.selection===undefined)return;current();if(choice.selection===previous){page--;continue;}if(choice.selection===next){page++;continue;}const live=platform.engine.getLedger().lots.get(ids[choice.selection]);if(!live)return;selected=JSON.parse(JSON.stringify(live)) as LotRecord;
  }
  const captured=selected,form=new ModalFormData().title('Edit Quantity Offers');
  for(let i=0;i<3;i++){const offer=captured.catalog?.offers[i];form.textField(`Offer ${i+1}: minimum copies (2–16; blank removes)${i===0?` · base ${captured.priceCoins} coins/copy`:''}`,'Copies',{defaultValue:offer?String(offer.minimumCopies):''}).textField(`Offer ${i+1}: TOTAL coins at that quantity`,'Whole coins',{defaultValue:offer?String(offer.totalCoins):''});}
  const values=await form.submitButton('Review Offers').show(player);if(values.canceled||!values.formValues)return;current();const offers:QuantityOffer[]=[];
  for(let i=0;i<3;i++){const quantity=String(values.formValues[i*2]??'').trim(),total=String(values.formValues[i*2+1]??'').trim();if(!quantity&&!total)continue;const q=validateIntegerText(quantity,2,16,'Offer copies'),p=validateIntegerText(total,1,159984,'Offer total');if(!q.valid)throw Error(q.error);if(!p.valid)throw Error(p.error);offers.push({minimumCopies:q.value,totalCoins:p.value});}validateQuantityOffers(captured.priceCoins,offers);
  const confirm=await new MessageFormData().title('Confirm Quantity Offers').body(`${captured.catalog?.name||captured.itemPreview.nameTag||captured.itemPreview.typeId}\nBase: ${captured.priceCoins} coins per complete copy\n\n${offers.length?offers.map(offer=>`${offer.minimumCopies} or more: ${offer.totalCoins} coins for ${offer.minimumCopies}`).join('\n'):'No quantity discounts.'}\n\nLarger checkouts use one eligible rate, rounded up to whole coins. Maximum 16 copies. Normal sales tax applies to the actual discounted payment. This configuration has no charge.`).button1('Save Offers').button2('Cancel').show(player);
  if(confirm.canceled||confirm.selection!==0)return;const latest=current();if((latest.stall.tier??5)!==20||platform.isNativeCatalogQualified?.()!==true)throw Error('Offer entitlement or qualification changed');const result=await withListingStock(platform,stall.stallId,()=>{current();},()=>platform.engine.setQuantityOffers(latest.owner,captured.lotId,offers,captured.revision));if(!result.ok)throw Error(result.error.message);player.sendMessage('§aQuantity offers saved for this exact listing.');
 }catch(error){if(player.isValid)player.sendMessage(`§eQuantity offers: ${plainError(error)}`);}
}

/** All market tiers keep their capacity rights; a stock pool uses one listing. */
export async function openStockListing(player:Player,platform:EconomyPlatform,stall:StallRecord,location:StallLocation,milestones?:ServerMilestonesCompanion):Promise<void>{
 const current=ownerSession(player,platform,stall,location);
 try{
  current();if(platform.isNativeCatalogQualified?.()!==true)throw Error('Stock transfer is awaiting server qualification. Existing goods remain owned.');
  let page=0,selected:InventoryStockGroup|undefined;
  while(!selected){
   current();const inventory=player.getComponent('minecraft:inventory')?.container;if(!inventory)throw Error('Inventory is unavailable');
   const groups=inventoryStockGroups(Array.from({length:inventory.size},(_,slot)=>({slot,item:inventory.getItem(slot)})).filter((entry):entry is {slot:number;item:ItemStack}=>!!entry.item&&platform.inventory.isSupportedItem(entry.item).supported));
   if(!groups.length)throw Error('Carry a supported item to stock your listing');page=Math.min(page,Math.floor((groups.length-1)/12));
   const visible=groups.slice(page*12,page*12+12),form=new ActionFormData().title('Choose Listing Stock').body(`Page ${page+1}/${Math.ceil(groups.length/12)}. Equivalent stacks are grouped; named, worn, enchanted and potion variants stay separate.`);
   visible.forEach(group=>form.button(`${safeItemLabel(group.item)}\n${group.total} available`,itemIcon(group.item.typeId)));form.button('Previous page').button('Next page').button('Cancel');
   const picked=await form.show(player);if(picked.canceled||picked.selection===undefined)return;current();
   if(picked.selection===visible.length){page=Math.max(0,page-1);continue;}if(picked.selection===visible.length+1){page++;continue;}selected=visible[picked.selection];if(!selected)return;
  }
  const maximum=Math.min(selected.total,selected.item.maxAmount),details=await new ModalFormData().title('Purchase Size & Price').textField(`Units per purchase (1–${maximum})`,'For example: 16',{defaultValue:String(maximum)}).textField('Coins per purchase','For example: 5',{defaultValue:'5'}).show(player);
  if(details.canceled||!details.formValues)return;current();const units=validateIntegerText(String(details.formValues[0]??''),1,maximum,'Units per purchase'),price=validateIntegerText(String(details.formValues[1]??''),1,platform.engine.getConfig().maxPriceCoins,'Price per purchase');
  if(!units.valid)throw Error(units.error);if(!price.valid)throw Error(price.error);
  const maximumStock=Math.min(Math.floor(selected.total/units.value),16)*units.value;
  const stockForm=await new ModalFormData().title('Total Listing Stock').textField(`Total units to stock (${units.value}–${maximumStock}; multiples of ${units.value})`,'Whole units',{defaultValue:String(maximumStock)}).show(player);
  if(stockForm.canceled||!stockForm.formValues)return;current();const stock=validateIntegerText(String(stockForm.formValues[0]??''),units.value,maximumStock,'Stock units');if(!stock.valid)throw Error(stock.error);
  if(stock.value%units.value)throw Error(`Choose a whole multiple of ${units.value}. Unsold remainders stay in your inventory.`);
  const preview={...platform.inventory.createPreview(selected.item),nameTag:selected.item.nameTag||friendlyItemName(selected.item.typeId),amount:units.value};
  const review=await new MessageFormData().title('Confirm Stock Listing').body(`${describeMarketItem(preview,units.value)}\n\n${units.value} units per purchase\n${price.value} coins per purchase\n${stock.value} units stocked = ${stock.value/units.value} purchases\n${selected.total-stock.value} matching units stay in your inventory\n\nUses one listing slot. Maximum 16 complete purchases in this stock pool. Review exact variants above; real stock enters protected sale custody.`).button1('List Stock').button2('Cancel').show(player);
  if(review.canceled||review.selection!==0)return;const latest=current();if(platform.isNativeCatalogQualified?.()!==true)throw Error('Stock transfer qualification changed');
  const inventory=player.getComponent('minecraft:inventory')?.container;for(const source of selected.slots){const item=inventory?.getItem(source.slot);if(!item||displaySampleIdentity(item)!==source.fingerprint)throw Error('Selected stock moved or changed; reopen the listing');}
  const chosen=selected;
  const result=await withListingStock(platform,stall.stallId,()=>{current();for(const source of chosen.slots){const item=player.getComponent('minecraft:inventory')?.container?.getItem(source.slot);if(!item||displaySampleIdentity(item)!==source.fingerprint)throw Error('Selected stock changed during shelf recall');}},()=>{const handle=platform.inventory.selectStockGroup(latest.owner,chosen.slots.map(source=>source.slot));return platform.engine.listStock(latest.owner,stall.stallId,handle,units.value,price.value,stock.value,preview.nameTag!);});
  if(!result.ok)throw Error(result.error.message);platform.bank.refreshDisplays();player.sendMessage(`§aListed ${stock.value/units.value} purchases of ${units.value} ${friendlyItemName(selected.item.typeId)} at ${price.value} coins each. One listing slot used.`);
  if(result.value.firstListingMilestonePending)milestones?.awardMilestone8(player,latest.owner);
 }catch(error){if(player.isValid)player.sendMessage(`§eStock listing: ${plainError(error)}`);}
}
