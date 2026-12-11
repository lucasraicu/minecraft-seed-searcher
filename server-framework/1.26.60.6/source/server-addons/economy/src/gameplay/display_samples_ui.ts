import {showConfirm,showMenu} from './ui/menu.js';
import type {Player} from '@minecraft/server';
import {changeMenuInventory} from '../runtime/menu_inventory.js';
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
  const body=(`${choices.length?'Displays real originals from your available listings. They remain saleable within their complete purchase, including the last displayed unit.':'Sold out. Stock a listing to make it eligible for the shelf.'}\n\n${maximum===9?'Choose up to 9 listing components; up to 3 show at once, rotating every 60 seconds.':'Choose up to 3 listing components for a fixed display.'}\nNo separate sample deposit is needed.\n${legacy.length?`\n${legacy.length} original legacy samples await return to your inventory. They will never be converted to sale stock. Leave that many empty inventory slots; offline/full inventories retain safe ownership.`:''}${record.status!=='READY'?`\nRecovery held: ${clean(record.reason??'Inspect the saved native transfer')}`:''}`);
  const selected=await showMenu(player,{area:'Listing Shelf',body:[body],buttons:legacy.length?
   [{id:'migrate',label:'Return Old Samples & Migrate'}]:[{id:'select',label:'Select Listing Stock'},{id:'auto',label:'Automatic Selection / Refresh'},{id:'recover',label:'Recover Displayed Originals'}]});
  if(selected.kind!=='selected'||selected.id==='exit')return;guard();
  if(platform.isNativeShelfDisplayQualified?.()!==true||platform.isNativeCatalogQualified?.()!==true)throw Error('Listing shelf custody is awaiting current-source native qualification');
  const recoverOriginals=()=>changeMenuInventory(player,()=>{
   guard();
   return coordinator.migrateLegacy(stall.stallId,player,guard);
  });
  if(legacy.length){
   const confirm = await showConfirm(player, {
     area: 'Return Original Samples', screen: '',
     lines: [`Return ${legacy.length} original samples exactly once to your inventory, then draw from actual sale stock? Keep ${legacy.length} empty slots. Names, lore and wear stay intact. Full inventory or uncertain recovery keeps the original custody held; no replacement items are created.`],
     confirmLabel: 'Return & Migrate'
   });
   if(confirm !== 'confirmed')return;
   await recoverOriginals();
   player.sendMessage('§aOriginal samples returned. The shelf now uses available listing stock.');return;
  }
  if(selected.id==='auto'){await coordinator.select(stall.stallId,[],guard);player.sendMessage('§aAutomatic listing selection refreshed. Sold-out listings are skipped.');return;}
  if(selected.id==='recover'){
   await recoverOriginals();
   player.sendMessage('§aListing originals reconciled and the current stock display refreshed.');return;
  }
  if(selected.id!=='select')return;
  const chosen:Array<{lotId:string;component:number}>=[];let page=0;
  for(let step=0;step<80;step++){
   guard();const options=coordinator.choices(stall.stallId);page=Math.min(page,Math.max(0,Math.ceil(options.length/8)-1));const visible=options.slice(page*8,page*8+8);
   const key=(row:{lotId:string;component:number})=>'lot:'+row.lotId+':'+row.component;
   const buttons=visible.map(option=>{
    const lot=platform.engine.getLedger().lots.get(option.lotId),preview=lot?.catalog?.components[option.component]?.preview??lot?.itemPreview;
    return {id:key(option),label:(chosen.some(row=>key(row)===key(option))?'Selected · ':'')+clean(option.label),icon:itemIcon(preview?.typeId??'')};
   });
   const result=await showMenu(player,{area:'Choose Listing Display',body:[`${chosen.length}/${maximum} selected. Select again to remove it.`],
    buttons:[...buttons,{id:'save',label:'Save selection'}],pager:{page,pages:Math.max(1,Math.ceil(options.length/8))}});
   if(result.kind!=='selected')return;guard();
   if(result.id==='previous'){page--;continue;}if(result.id==='next'){page++;continue;}
   if(result.id==='save'){if(!chosen.length)throw Error('Select a listing component, or use Automatic Selection');await coordinator.select(stall.stallId,chosen,guard);player.sendMessage('§aListing shelf selection saved.');return;}
   const option=visible.find(row=>key(row)===result.id);if(!option)return;const index=chosen.findIndex(row=>row.lotId===option.lotId&&row.component===option.component);
   if(index>=0)chosen.splice(index,1);else if(chosen.length<maximum)chosen.push({lotId:option.lotId,component:option.component});else player.sendMessage(`§eThis tier permits ${maximum}selected components. Remove one before adding another.`);
  }
 }catch(error){if(player.isValid)player.sendMessage(`§eListing Shelf: ${clean(error instanceof Error?error.message:String(error))}`);}
}
