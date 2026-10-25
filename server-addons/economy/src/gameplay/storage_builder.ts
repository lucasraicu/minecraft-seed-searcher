import {world,system,PlayerPermissionLevel,type Player} from '@minecraft/server';
import {ActionFormData} from '@minecraft/server-ui';
import type {EconomyPlatform} from './types.js';
import {BANK_LAYOUT} from '../runtime/layout.js';
import {buildSelectedStorage,finishStorageConstruction,type Point} from '../runtime/bank_storage.js';
import {SessionManager} from './validation.js';
async function chooseUnit(player:Player,platform:EconomyPlatform,target:Point):Promise<void> {
 if(!player.isValid || player.playerPermissionLevel!==PlayerPermissionLevel.Operator)return;
 const state=platform.bank.getState();
 if(!state || !platform.bank.isMaintenance() || player.dimension.id!==state.dimension) {player.sendMessage('§cRegister the bank and enable maintenance before placing storage.');return;}
 if(!SessionManager.acquire(player,'storage_builder'))return;
 const playerId=player.id;
 try {
  const form=new ActionFormData().title('Link double chest').body('Choose the stall that owns this storage. Each stall has three dedicated double chests.');
  BANK_LAYOUT.shulkers.forEach((s,i)=>form.button(`Stall ${String(i+1).padStart(2,'0')}\n${platform.engine.getLedger().stalls.get(s.id)?.displayName ?? 'Unclaimed'}`));
  const response=await form.show(player);if(response.canceled || response.selection===undefined)return;
  const stall=BANK_LAYOUT.shulkers[response.selection];if(!stall)return;
  const units=BANK_LAYOUT.storagePairs?.filter(u=>u.stallId===stall.id) ?? [];
  const choices=new ActionFormData().title('Storage unit').body('Choose A, B or C. Existing units cannot be overwritten.');
  units.forEach((u,i)=>choices.button(`Double chest ${'ABC'[i]}`));
  const choice=await choices.show(player);if(choice.canceled || choice.selection===undefined)return;
  const unit=units[choice.selection];if(!unit)return;
  if(!player.isValid || player.playerPermissionLevel!==PlayerPermissionLevel.Operator || !platform.bank.isMaintenance() || player.dimension.id!==state.dimension || Math.hypot(player.location.x-target.x,player.location.y-target.y,player.location.z-target.z)>8)throw new Error('Return to the target in maintenance mode');
  const current=platform.bank.getState();
  if(!current || JSON.stringify(current)!==JSON.stringify(state))throw new Error('Bank registration changed; reopen storage setup');
  buildSelectedStorage(current,BANK_LAYOUT.storagePairs??[],unit.unitId,target);
  system.runTimeout(()=>{try {finishStorageConstruction(state,unit.unitId);if(player.isValid)player.sendMessage(`§aLinked double chest ${'ABC'[choice.selection!]} to stall ${String(response.selection!+1).padStart(2,'0')}.`);}catch(error){if(player.isValid)player.sendMessage(`§cStorage held for inspection: ${String(error)}`);}},4);
 }catch(error){if(player.isValid)player.sendMessage(`§cStorage placement failed: ${String(error)}`);}
 finally {SessionManager.release(playerId);}
}
export function installStorageBuilder(platform:EconomyPlatform):void {
 world.beforeEvents.playerInteractWithBlock.subscribe(event=>{
  if(event.itemStack?.typeId!=='economy:bank_storage_double_chest')return;
  event.cancel=true;const player=event.player;
  if(player.playerPermissionLevel!==PlayerPermissionLevel.Operator)return;
  // Use the top of the clicked floor block so the two native halves have support.
  const target={x:event.block.location.x,y:event.block.location.y+1,z:event.block.location.z};
  system.run(()=>{void chooseUnit(player,platform,target);});
 });
}
