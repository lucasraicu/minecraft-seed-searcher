import type {Player} from '@minecraft/server';
import {ActionFormData,MessageFormData} from '@minecraft/server-ui';
import type {EconomyPlatform,StallRecord} from './types.js';
import {SessionManager,isPlayerInProximity} from './validation.js';
import {requireBankAccess} from './bank_access.js';
import {itemIcon} from './item_presentation.js';
const clean=(value:string)=>value.replace(/§./g,'').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,80);
/** Selection references sale stock; independent inventory samples are return-only. */
export async function openDisplaySamples(player:Player,platform:EconomyPlatform,stall:StallRecord):Promise<void>{
 const service=platform.shelfDisplays,coordinator=platform.listingShelves;if(!service)return;
 const token=SessionManager.token(player),account=platform.account(player);
 const guard=()=>{if(!player.isValid||!SessionManager.isCurrent(player,token)||platform.account(player)!==account||account!==stall.ownerAccountId||platform.engine.getLedger().stalls.get(stall.stallId)?.ownerAccountId!==account||!isPlayerInProximity(player,stall.location,8)||!requireBankAccess(player,platform)||!platform.bank.canMutate(player))throw Error('Return to your own storefront and reopen Listing Shelf');};
 try{
  guard();if(!coordinator)throw Error('Listing shelf is awaiting the server upgrade; original samples remain owned');
  const record=service.snapshot(stall.stallId),legacy=record.samples.filter(sample=>!sample.sourceKey),maximum=(stall.tier??5)>=10?9:3,choices=coordinator.choices(stall.stallId);
  const form=new ActionFormData().title('Listing Shelf').body(`${choices.length?'Displays real originals from your available listings. They remain saleable within their complete purchase, including the last displayed unit.':'Sold out. Stock a listing to make it eligible for the shelf.'}\n\n${maximum===9?'Choose up to9listing components; up to3show at once, rotating every60seconds.':'Choose up to3listing components for a fixed display.'}\nNo separate sample deposit is needed.\n${legacy.length?`\n${legacy.length} original legacy samples await return to your inventory. They will never be converted to sale stock. Leave that many empty inventory slots; offline/full inventories retain safe ownership.`:''}${record.status!=='READY'?`\nRecovery held: ${clean(record.reason??'Inspect the saved native transfer')}`:''}`)
   .button(legacy.length?'Return Old Samples & Migrate':'Select Listing Stock').button('Automatic Selection / Refresh').button('Recover Displayed Originals').button('Back');
  const selected=await form.show(player);if(selected.canceled||selected.selection===undefined)return;guard();
  if(platform.isNativeShelfDisplayQualified?.()!==true||platform.isNativeCatalogQualified?.()!==true)throw Error('Listing shelf custody is awaiting current-source native qualification');
  if(legacy.length){
   if(selected.selection===3)return;
   const confirm=await new MessageFormData().title('Return Original Samples').body(`Return ${legacy.length} original samples exactly once to your inventory, then draw from actual sale stock? Keep ${legacy.length} empty slots. Names, lore and wear stay intact. Full inventory or uncertain recovery keeps the original custody held; no replacement items are created.`).button1('Return & Migrate').button2('Cancel').show(player);
   if(confirm.canceled||confirm.selection!==0)return;guard();await coordinator.migrateLegacy(stall.stallId,player,guard);player.sendMessage('§aOriginal samples returned. The shelf now uses available listing stock.');return;
  }
  if(selected.selection===1){await coordinator.select(stall.stallId,[],guard);player.sendMessage('§aAutomatic listing selection refreshed. Sold-out listings are skipped.');return;}
  if(selected.selection===2){await coordinator.migrateLegacy(stall.stallId,player,guard);player.sendMessage('§aListing originals reconciled and the current stock display refreshed.');return;}
  if(selected.selection!==0)return;
  const chosen:Array<{lotId:string;component:number}>=[];let page=0;
  for(let step=0;step<80;step++){
   guard();const options=coordinator.choices(stall.stallId);page=Math.min(page,Math.max(0,Math.ceil(options.length/8)-1));const visible=options.slice(page*8,page*8+8);
   const picker=new ActionFormData().title('Choose Listing Display').body(`${chosen.length}/${maximum}selected. Select again to remove; Save uses only currently available complete listing stock.`);
   for(const option of visible){const lot=platform.engine.getLedger().lots.get(option.lotId),preview=lot?.catalog?.components[option.component]?.preview??lot?.itemPreview;picker.button(`${chosen.some(row=>row.lotId===option.lotId&&row.component===option.component)?'Selected · ':''}${clean(option.label)}`,itemIcon(preview?.typeId??''));}
   picker.button('Previous page').button('Next page').button('Save Selection').button('Cancel');
   const result=await picker.show(player);if(result.canceled||result.selection===undefined)return;guard();
   if(result.selection===visible.length){page=Math.max(0,page-1);continue;}if(result.selection===visible.length+1){page++;continue;}
   if(result.selection===visible.length+3)return;
   if(result.selection===visible.length+2){if(!chosen.length)throw Error('Select a listing component, or use Automatic Selection');await coordinator.select(stall.stallId,chosen,guard);player.sendMessage('§aListing shelf selection saved.');return;}
   const option=visible[result.selection];if(!option)return;const index=chosen.findIndex(row=>row.lotId===option.lotId&&row.component===option.component);
   if(index>=0)chosen.splice(index,1);else if(chosen.length<maximum)chosen.push({lotId:option.lotId,component:option.component});else player.sendMessage(`§eThis tier permits ${maximum}selected components. Remove one before adding another.`);
  }
 }catch(error){if(player.isValid)player.sendMessage(`§eListing Shelf: ${clean(error instanceof Error?error.message:String(error))}`);}
}
