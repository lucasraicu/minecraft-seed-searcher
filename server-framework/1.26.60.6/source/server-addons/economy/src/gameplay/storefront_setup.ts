import {world,system,PlayerPermissionLevel,type Player,type Block} from '@minecraft/server';
import {ActionFormData,MessageFormData} from '@minecraft/server-ui';
import type {EconomyPlatform} from './types.js';
import {SessionManager} from './validation.js';
import {BANK_SETUP_BAYS} from '../runtime/bank_setup_layout.js';
import {organizedBankSetupReady} from '../runtime/bank_setup.js';
import {storefrontSlots,storefrontBindings,storefrontRevision,inspectStorefrontSlot,bindStorefront} from '../runtime/storefronts.js';
import {grantBankRenovation,bankRenovationReady,revokeBankRenovation} from '../runtime/bank_renovation.js';
import {requestBankProtection,bankProtectionReady} from '../runtime/bank_protection_bridge.js';
import {BANK_LAYOUT} from '../runtime/layout.js';
import {readColumnSetup} from '../runtime/player_columns.js';
interface LinkIntent {bank:string;bayNumber:number;slotId:string;revision:number;expiresAt:number;stage:'COUNTER'|'SHELF'|'CONFIRM';}
const pending=new Map<string,LinkIntent>();
export function isStorefrontLinking(playerId:string):boolean {
  const intent=pending.get(playerId);if(!intent)return false;
  if(Date.now()>=intent.expiresAt||Date.now()<intent.expiresAt-120000){pending.delete(playerId);return false;}return true;
}
const wait=(ticks:number)=>new Promise<void>(resolve=>system.runTimeout(resolve,ticks));
const same=(a:{x:number;y:number;z:number},b:{x:number;y:number;z:number})=>a.x===b.x&&a.y===b.y&&a.z===b.z;
const errorText=(error:unknown)=>String(error instanceof Error?error.message:error).slice(0,300);
function operator(player:Player,platform:EconomyPlatform,bankSnapshot:string):void {
  const bank=platform.bank.getState();
  if(!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator)throw Error('Operator permission is required.');
  if(!bank||JSON.stringify(bank)!==bankSnapshot||player.dimension.id!==bank.dimension||!platform.bank.isMaintenance())throw Error('Return to this bank in maintenance mode.');
  if(!organizedBankSetupReady(bank)||JSON.stringify(platform.services?.registry())!==JSON.stringify(readColumnSetup(bank)))throw Error('Finish and verify the forty upstairs bays first.');
}
export async function openStorefrontSetup(player:Player,platform:EconomyPlatform):Promise<void> {
  const state=platform.bank.getState(),snapshot=JSON.stringify(state),session=SessionManager.token(player);
  const current=()=>{operator(player,platform,snapshot);if(!SessionManager.isCurrent(player,session))throw Error('Operator session changed. Reopen storefront setup.');};
  try{
    current();let page=0;
    while(true){
      current();const rows=BANK_SETUP_BAYS.slice(page*5,page*5+5),bindings=storefrontBindings(state!);
      const form=new ActionFormData().title('Link Counter & Shelf').body('40 positions: 20 perimeter units and 20 island units. Waiting chairs and armrests stay in place. Use economy:market_stall with a birch shelf directly above. Choose the numbered upstairs bay.');
      for(const bay of rows)form.button(`Stall ${String(bay.bayNumber).padStart(2,'0')}\n${bindings.find(b=>b.bayNumber===bay.bayNumber)?.slotId.replace('_',' ')??'Unlinked'}`);
      if(page>0)form.button('Previous');if(page<Math.ceil(BANK_SETUP_BAYS.length/5)-1)form.button('Next');form.button('Close');
      const choice=await form.show(player);if(choice.canceled||choice.selection===undefined)return;current();
      if(choice.selection>=rows.length){let button=rows.length;if(page>0&&choice.selection===button++){page--;continue;}if(page<3&&choice.selection===button){page++;continue;}return;}
      const bay=rows[choice.selection];if(!bay)return;
      const slots=storefrontSlots(state!),old=bindings.find(b=>b.bayNumber===bay.bayNumber);let slot=slots.find(s=>s.slotId===old?.slotId)??slots[bay.bayNumber-1];
      while(true){
      const unit=await new ActionFormData().title(`Stall ${String(bay.bayNumber).padStart(2,'0')}`).body(
        `Counter: ${slot.counter.x}, ${slot.counter.y}, ${slot.counter.z}\nBirch shelf: directly above, facing ${slot.facing}. Place both blocks facing the direction shown.\n\nStorage and shop ownership remain with this numbered bay. Linking routes menus; sample insertion stays protected.`
      ).button('Enable Placement\nTwo approved cells for two minutes').button('Link This Unit\nUse counter, then shelf').button('Choose Another Position').button('Back').show(player);
      if(unit.canceled||unit.selection===undefined)return;current();
      if(unit.selection===3)break;
      if(unit.selection===2){
        if(old&&(platform.stallSelection?.placement.ownsBay(bay.stallId)||platform.canRelinkStorefront?.(bay.stallId)!==true))throw Error('Return or resolve display samples before moving this storefront.');
        const choose=new ActionFormData().title('Choose Storefront Position').body('Choose an available position. The numbered shop and its upstairs storage stay together.');
        for(const s of slots){const owner=bindings.find(b=>b.slotId===s.slotId);choose.button(`${s.slotId.replace('_',' ')}\n${owner?`Stall ${owner.bayNumber}`:'Available'}`);}
        const answer=await choose.show(player);if(answer.canceled||answer.selection===undefined)continue;current();
        const selected=slots[answer.selection];if(!selected)continue;
        if(bindings.some(b=>b.slotId===selected.slotId&&b.bayNumber!==bay.bayNumber))throw Error('That position belongs to another numbered bay.');
        slot=selected;continue;
      }
      if(bindings.some(b=>b.slotId===slot.slotId&&b.bayNumber!==bay.bayNumber))throw Error('That position belongs to another numbered bay. Choose another position.');
      if(unit.selection===0){
        inspectStorefrontSlot(state!,slot.slotId,false);const revision=storefrontRevision(state!);
        const lease=grantBankRenovation(state!,player,slot.slotId,()=>{operator(player,platform,snapshot);if(storefrontRevision(state!)!==revision)throw Error('Storefront mapping changed.');});
        await wait(10);current();
        if(!bankRenovationReady(player.id,lease.nonce)){revokeBankRenovation(player.id);throw Error('Land Claim did not acknowledge these placement cells. Reopen setup after checking the bridge.');}
        player.sendMessage(`§ePlacement enabled for two minutes at ${slot.counter.x}, ${slot.counter.y}, ${slot.counter.z}. Place economy:market_stall, then minecraft:birch_shelf directly above, facing ${slot.facing}. Other bank blocks stay protected.`);return;
      }
      if(unit.selection===1){
        inspectStorefrontSlot(state!,slot.slotId,true);
        pending.set(player.id,{bank:snapshot,bayNumber:bay.bayNumber,slotId:slot.slotId,revision:storefrontRevision(state!),expiresAt:Date.now()+120000,stage:'COUNTER'});
        player.sendMessage(`§eStall ${bay.bayNumber}: use the counter, then its birch shelf above. This linking mode expires in two minutes.`);return;
      }
      }
    }
  }catch(error){if(player.isValid)player.sendMessage(`§cStorefront setup: ${errorText(error)}`);}
}
async function confirmLink(player:Player,platform:EconomyPlatform,intent:LinkIntent):Promise<void> {
  if(!SessionManager.acquire(player,'storefront_link')){pending.delete(player.id);player.sendMessage('§eClose your current menu, then start Link This Unit again.');return;}
  const token=SessionManager.token(player);
  const current=()=>{
    operator(player,platform,intent.bank);
    if(pending.get(player.id)!==intent||Date.now()>=intent.expiresAt||Date.now()<intent.expiresAt-120000||!SessionManager.isCurrent(player,token))throw Error('Linking confirmation expired. Reopen setup.');
  };
  try{
    current();const state=platform.bank.getState()!,slot=inspectStorefrontSlot(state,intent.slotId,true);
    const response=await new MessageFormData().title('Confirm Storefront Link').body(
      `Stall ${String(intent.bayNumber).padStart(2,'0')}\nCounter + birch shelf → numbered upstairs bay\n\nCounter: ${slot.counter.x}, ${slot.counter.y}, ${slot.counter.z}\nShelf faces ${slot.facing}.\n\nStock, coins and ownership stay in the existing shop and column.`
    ).button1('Confirm Link').button2('Cancel').show(player);
    if(response.canceled||response.selection!==0)return;current();
    if(Math.hypot(player.location.x-slot.counter.x,player.location.y-slot.counter.y,player.location.z-slot.counter.z)>8)throw Error('Return to this counter before confirming.');
    bindStorefront(state,{bayNumber:intent.bayNumber,slotId:intent.slotId,expectedRevision:intent.revision,operatorId:platform.account(player),now:Date.now()},current,
      stallId=>!platform.stallSelection?.placement.ownsBay(stallId)&&platform.canRelinkStorefront?.(stallId)===true);
    requestBankProtection(state,false,BANK_LAYOUT);await wait(20);current();
    if(!bankProtectionReady(state,BANK_LAYOUT))throw Error('Link saved; fixture protection is awaiting acknowledgement. Keep maintenance on and check addon logs.');
    player.sendMessage(`§aStall ${intent.bayNumber} linked. Its counter and shelf open the same shop; raw shelf swaps stay blocked.`);
  }catch(error){if(player.isValid)player.sendMessage(`§cStorefront link: ${errorText(error)}`);}
  finally{pending.delete(player.id);SessionManager.release(player);}
}
let installed=false;
export function installStorefrontSetup(platform:EconomyPlatform):void {
  if(installed)return;installed=true;
  world.beforeEvents.playerInteractWithBlock.subscribe(event=>{
    const intent=pending.get(event.player.id);if(!intent)return;
    event.cancel=true;
    try{
      operator(event.player,platform,intent.bank);
      if(Date.now()>=intent.expiresAt||Date.now()<intent.expiresAt-120000)throw Error('Linking mode expired. Reopen storefront setup.');
      const state=platform.bank.getState()!,slot=storefrontSlots(state).find(s=>s.slotId===intent.slotId)!;
      const block:Block=event.block;
      if(Math.hypot(event.player.location.x-block.location.x,event.player.location.y-block.location.y,event.player.location.z-block.location.z)>8)throw Error('Move closer to the selected fixture.');
      if(intent.stage==='COUNTER'){
        if(block.typeId!=='economy:market_stall'||!same(block.location,slot.counter))throw Error('Use the selected custom counter.');
        intent.stage='SHELF';system.run(()=>event.player.sendMessage('§eNow use its birch shelf directly above.§r'));return;
      }
      if(intent.stage==='SHELF'){
        if(block.typeId!=='minecraft:birch_shelf'||!same(block.location,slot.shelf))throw Error('Use the birch shelf directly above that counter.');
        inspectStorefrontSlot(state,intent.slotId,true);intent.stage='CONFIRM';system.run(()=>{void confirmLink(event.player,platform,intent);});
      }
    }catch(error){pending.delete(event.player.id);system.run(()=>{if(event.player.isValid)event.player.sendMessage(`§cStorefront link: ${errorText(error)}`);});}
  });
}
