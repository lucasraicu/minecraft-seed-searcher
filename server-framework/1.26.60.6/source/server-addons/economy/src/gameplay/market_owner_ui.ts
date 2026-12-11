import {showConfirm,buildConfirm,showMenu,paginate} from './ui/menu.js';
import {changeMenuInventory} from '../runtime/menu_inventory.js';
import {withNewListing} from './listing_shelf_transaction.js';
import {inventoryStockGroups,type InventoryStockGroup} from './inventory_stock.js';
import {friendlyItemName,itemIcon} from './item_presentation.js';
import type {Player,ItemStack} from '@minecraft/server';
import {ActionFormData,MessageFormData,ModalFormData} from '@minecraft/server-ui';
import type {EconomyPlatform,StallRecord,StallLocation} from './types.js';
import type {ServerMilestonesCompanion} from './advancements.js';
import {SessionManager,isPlayerInProximity,sanitizeDisplayName,validateIntegerText} from './validation.js';
import {requireBankAccess} from './bank_access.js';
import {displaySampleIdentity} from '../runtime/display_sample_identity.js';
import {MAX_PACK_COMPONENTS} from '../core/market_listing.js';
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
 const response = await showConfirm(player, {
   area: feature, screen: '',
   lines: [tier<20?`Requires twenty listing slots.\nCurrent capacity: ${tier}\nRemaining capacity upgrades: ${cost} coins total.\n\nBuy capacity through Teller → Server Card Services. Selecting this feature does not buy an upgrade.${platform.isNativeCatalogQualified?.()!==true?'\n\nPack transfers are still awaiting server qualification; buying capacity does not activate them yet.':''}`:'This feature is awaiting the server’s item-transfer qualification. No charge.'],
   confirmLabel: tier<20?'Upgrade at Teller':'Back'
 });
 if(response === 'confirmed'&&tier<20&&player.isValid)player.sendMessage('§eVisit a teller → Server Card Services → listing capacity. Review its ordinary upgrade confirmation before paying.');
}
export async function openPackListing(player:Player,platform:EconomyPlatform,stall:StallRecord,location:StallLocation,milestones?:ServerMilestonesCompanion):Promise<void>{
 const current=ownerSession(player,platform,stall,location);
 try{
  const initial=current();if((initial.stall.tier??5)!==20||platform.isNativeCatalogQualified?.()!==true){await openCatalogFeatureInfo(player,platform,initial.stall,'Pack Listings');return;}
  const validateAccess = () => {
    const live = current();
    if (live.stall.tier !== 20 || platform.isNativeCatalogQualified?.() !== true)
      throw Error('Pack listing access changed. Reopen your shop.');
    return live;
  };
  const inventory = () => {
    const container = player.getComponent('minecraft:inventory')?.container;
    if (!container) throw Error('Your inventory is unavailable');
    return container;
  };
  const stock = inventory();
  const choices = [];
  for (let slot = 0; slot < stock.size; slot++) {
    const item = stock.getItem(slot);
    if (item && platform.inventory.isSupportedItem(item).supported) {
      choices.push({ slot, label: safeItemLabel(item), maximum: Math.min(item.amount, item.maxAmount),
        identity: displaySampleIdentity(item), preview: platform.inventory.createPreview(item), count: 0 });
    }
  }
  if (!choices.length) throw Error('Carry at least one item you can sell.');
  let name = '', priceText = '';
  while (true) {
    validateAccess();
    const picker = new ModalFormData().title('Choose up to 6 stacks');
    for (const row of choices) {
      picker.slider(`Slot ${row.slot + 1} · ${row.label}`, 0, row.maximum, { defaultValue: row.count, valueStep: 1 });
    }
    const picked = await picker.submitButton('Set whole-pack price').show(player);
    if (picked.canceled || !picked.formValues) return;
    validateAccess();
    for (const [index, row] of choices.entries()) {
      const count = picked.formValues[index];
      if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || count > row.maximum)
        throw Error('A stack quantity changed. Reopen pack creation.');
      row.count = count;
    }
    const selected = choices.filter(row => row.count > 0);
    if (!selected.length || selected.length > MAX_PACK_COMPONENTS) {
      player.sendMessage('Choose one to six stacks. Leave the other quantities at zero.');
      continue;
    }
    const verifySelection = () => {
      const live = validateAccess(), container = inventory();
      for (const row of selected) {
        const item = container.getItem(row.slot);
        if (!item || displaySampleIdentity(item) !== row.identity || !platform.inventory.isSupportedItem(item).supported)
          throw Error('Selected stock changed. Reopen pack creation.');
      }
      return live;
    };
    verifySelection();
    const suggested = sanitizeDisplayName(`${selected[0].label} pack`, 48) || 'Item pack';
    const details = await new ModalFormData().title('Set pack price')
      .textField('Coins for the whole pack', 'Whole coins', { defaultValue: priceText })
      .textField('Pack name (optional)', suggested, { defaultValue: name })
      .submitButton('Review pack').show(player);
    if (details.canceled || !details.formValues) return;
    verifySelection();
    priceText = String(details.formValues[0] ?? '');
    name = sanitizeDisplayName(String(details.formValues[1] ?? ''), 48);
    const displayName = name || suggested;
    const price = validateIntegerText(priceText, 1, platform.engine.getConfig().maxPriceCoins, 'Whole-pack price');
    if (!price.valid) { player.sendMessage(`§e${price.error}`); continue; }
    const contents = selected.map(row => describeMarketItem(row.preview, row.count));
    const confirmed=await buildConfirm({area:'Confirm pack listing',screen:'',lines:[displayName,...contents,
      `${price.value} coins for everything. Uses one listing slot.`],confirmLabel:'List pack',cancelLabel:'Back'}).show(player);
    if (confirmed.canceled || confirmed.selection === undefined) return;
    if (confirmed.selection === 1) continue;
    if (confirmed.selection !== 0) return;
    const { owner } = verifySelection();
    const result = await changeMenuInventory(player, () => withNewListing(platform, stall.stallId, verifySelection, () => {
      const items = platform.inventory.selectStacks(owner, selected.map(row => row.slot));
      return platform.engine.listPack(owner, stall.stallId, displayName,
        selected.map((row, index) => ({ item: items[index], count: row.count })), price.value);
    }));
    if (!result.ok) throw Error(result.error.message);
    platform.bank.refreshDisplays();
    player.sendMessage(`§aListed ${displayName} for ${price.value} coins.`);
    if (result.value.firstListingMilestonePending) milestones?.awardMilestone8(player, owner);
    return;
  }
 }catch(error){if(player.isValid)player.sendMessage(`§ePack listing: ${plainError(error)}`);}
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
   if(!groups.length)throw Error('Carry a supported item to stock your listing');const list=paginate(groups,page);page=list.page;
   const key=(group:InventoryStockGroup)=>'stock:'+group.slots[0].slot+':'+group.identity;
   const picked=await showMenu(player,{area:'Choose Listing Stock',body:['Equivalent stacks are grouped. Named, worn, enchanted and potion variants stay separate.'],
    buttons:list.items.map(group=>({id:key(group),label:safeItemLabel(group.item),detail:group.total+' available',icon:itemIcon(group.item.typeId)})),pager:list});
   if(picked.kind!=='selected')return;current();
   if(picked.id==='previous'){page--;continue;}if(picked.id==='next'){page++;continue;}
   selected=list.items.find(group=>key(group)===picked.id);if(!selected)return;
  }
  const maximum=Math.min(selected.total,selected.item.maxAmount),details=await new ModalFormData().title('Purchase Size & Price').textField(`Units per purchase (1–${maximum})`,'For example: 16',{defaultValue:String(maximum)}).textField('Coins per purchase','For example: 5',{defaultValue:'5'}).show(player);
  if(details.canceled||!details.formValues)return;current();const units=validateIntegerText(String(details.formValues[0]??''),1,maximum,'Units per purchase'),price=validateIntegerText(String(details.formValues[1]??''),1,platform.engine.getConfig().maxPriceCoins,'Price per purchase');
  if(!units.valid)throw Error(units.error);if(!price.valid)throw Error(price.error);
  const maximumStock=Math.min(Math.floor(selected.total/units.value),16)*units.value;
  const stockForm=await new ModalFormData().title('Total Listing Stock').textField(`Total units to stock (${units.value}–${maximumStock}; multiples of ${units.value})`,'Whole units',{defaultValue:String(maximumStock)}).show(player);
  if(stockForm.canceled||!stockForm.formValues)return;current();const stock=validateIntegerText(String(stockForm.formValues[0]??''),units.value,maximumStock,'Stock units');if(!stock.valid)throw Error(stock.error);
  if(stock.value%units.value)throw Error(`Choose a whole multiple of ${units.value}. Unsold remainders stay in your inventory.`);
  const preview={...platform.inventory.createPreview(selected.item),nameTag:selected.item.nameTag||friendlyItemName(selected.item.typeId),amount:units.value};
  const review = await showConfirm(player, {
    area: 'Confirm Stock Listing', screen: '',
    lines: [`${describeMarketItem(preview,units.value)}\n\n${units.value} units per purchase\n${price.value} coins per purchase\n${stock.value} units stocked = ${stock.value/units.value} purchases\n${selected.total-stock.value} matching units stay in your inventory\n\nUses one listing slot. Maximum 16 complete purchases in this stock pool. Review exact variants above; real stock enters protected sale custody.`],
    confirmLabel: 'List Stock'
  });
  if(review !== 'confirmed')return;const latest=current();if(platform.isNativeCatalogQualified?.()!==true)throw Error('Stock transfer qualification changed');
  const inventory=player.getComponent('minecraft:inventory')?.container;for(const source of selected.slots){const item=inventory?.getItem(source.slot);if(!item||displaySampleIdentity(item)!==source.fingerprint)throw Error('Selected stock moved or changed; reopen the listing');}
  const chosen=selected;
  const result=await changeMenuInventory(player,()=>withNewListing(platform,stall.stallId,()=>{current();for(const source of chosen.slots){const item=player.getComponent('minecraft:inventory')?.container?.getItem(source.slot);if(!item||displaySampleIdentity(item)!==source.fingerprint)throw Error('Selected stock changed during shelf recall');}},()=>{const handle=platform.inventory.selectStockGroup(latest.owner,chosen.slots.map(source=>source.slot));return platform.engine.listStock(latest.owner,stall.stallId,handle,units.value,price.value,stock.value,preview.nameTag!);}));
  if(!result.ok)throw Error(result.error.message);platform.bank.refreshDisplays();player.sendMessage(`§aListed ${stock.value/units.value} purchases of ${units.value} ${friendlyItemName(selected.item.typeId)} at ${price.value} coins each. One listing slot used.`);
  if(result.value.firstListingMilestonePending)milestones?.awardMilestone8(player,latest.owner);
 }catch(error){if(player.isValid)player.sendMessage(`§eStock listing: ${plainError(error)}`);}
}
