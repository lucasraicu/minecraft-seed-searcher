import {world,system,PlayerPermissionLevel,type Player} from '@minecraft/server';
import {ActionFormData} from '@minecraft/server-ui';
import type {EconomyPlatform} from './types.js';
import {BANK_LAYOUT} from '../runtime/layout.js';
import {registerColumnMarketStorage,type Point} from '../runtime/bank_storage.js';
import {NativeColumnWitness,linkPlacedColumnUnit,readColumnSetup} from '../runtime/player_columns.js';
import {COLUMN_UNIT_ROLES,type ColumnUnitSpec} from '../core/player_storage_columns.js';
import {SessionManager} from './validation.js';

async function chooseUnit(player:Player,platform:EconomyPlatform,target:Point):Promise<void> {
 if(!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator)return;
 const state=platform.bank.getState();
 if(!state||!platform.bank.isMaintenance()||player.dimension.id!==state.dimension){player.sendMessage('§cRegister the bank and enable maintenance before linking storage.');return;}
 if(!SessionManager.acquire(player,'storage_builder'))return;
 try{
  const current=readColumnSetup(state);
  if(current.phase==='READY'){
   // Safe retry after publication interruption; no block or item recreation.
   if(!platform.services)throw Error('Player services are unavailable');
   const issuer=`columns_register:${platform.account(player)}`;
   platform.services.register(current,platform.account(player),platform.services.gateway.nextSequence(issuer),Date.now());
   registerColumnMarketStorage(state,current);
   player.sendMessage(`§aAll ${current.columns.length} storage columns are registered.`);return;
  }
  const form=new ActionFormData().title('Link placed double chest').body('You place the chests. This tool registers them without building or moving blocks. Each player column has three market double chests and one separate request double chest.');
  BANK_LAYOUT.shulkers.forEach((stall,i)=>form.button(`Column ${i+1}\n${current.columns.find(c=>c.stallId===stall.id)?.units.length??0}/4 linked`));
  const response=await form.show(player);if(response.canceled||response.selection===undefined)return;
  const stall=BANK_LAYOUT.shulkers[response.selection];if(!stall)return;
  const choice=await new ActionFormData().title('Chest purpose').body('Choose the purpose of the double chest you tapped. Empty it first; pairing briefly inserts and removes a test marker.')
   .button('Market A').button('Market B').button('Market C').button('Item Requests').show(player);
  if(choice.canceled||choice.selection===undefined||!COLUMN_UNIT_ROLES[choice.selection])return;
  if(!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator||!platform.bank.isMaintenance()||player.dimension.id!==state.dimension||Math.hypot(player.location.x-target.x,player.location.y-target.y,player.location.z-target.z)>8||JSON.stringify(platform.bank.getState())!==JSON.stringify(state))throw Error('Return to this chest in maintenance mode and reopen setup');
  if(!platform.services)throw Error('Player services are unavailable');
  const block=player.dimension.getBlock(target);if(block?.typeId!=='minecraft:chest')throw Error('Tap one half of an already-placed normal double chest');
  const facing=block.permutation.getState('facing_direction');if(![2,3,4,5].includes(Number(facing)))throw Error('Unsupported chest facing');
  const candidates=(Number(facing)<4?[{x:1,z:0},{x:-1,z:0}]:[{x:0,z:1},{x:0,z:-1}]).map(d=>({x:target.x+d.x,y:target.y,z:target.z+d.z})).filter(p=>player.dimension.getBlock(p)?.typeId==='minecraft:chest');
  if(candidates.length!==1)throw Error('The selected chest must have exactly one neighboring half');
  const role=COLUMN_UNIT_ROLES[choice.selection];
  const units=BANK_LAYOUT.storagePairs?.filter(u=>u.stallId===stall.id)??[];
  const unit:ColumnUnitSpec={unitId:role==='job'?`${stall.id}_job`:units[choice.selection]?.unitId??`${stall.id}_${role}`,role,a:target,b:candidates[0],facing:Number(facing) as 2|3|4|5};
  const registry=linkPlacedColumnUnit(state,stall.id,`column_${response.selection+1}`,unit,new NativeColumnWitness());
  if(registry.phase==='READY'){
   const operator=platform.account(player),issuer=`columns_register:${operator}`;
   platform.services.register(registry,operator,platform.services.gateway.nextSequence(issuer),Date.now());
   registerColumnMarketStorage(state,registry);
  }
  player.sendMessage(`§aLinked column ${response.selection+1}, ${role}. ${registry.columns.reduce((n,c)=>n+c.units.length,0)}/${(registry.capacity??20)*4} double chests registered.`);
 }catch(error){if(player.isValid)player.sendMessage(`§cStorage setup: ${String(error)}`);}
 finally{SessionManager.release(player.id);}
}
export function installStorageBuilder(platform:EconomyPlatform):void {
 world.beforeEvents.playerInteractWithBlock.subscribe(event=>{
  if(event.itemStack?.typeId!=='economy:bank_storage_double_chest')return;
  event.cancel=true;const player=event.player;
  if(player.playerPermissionLevel!==PlayerPermissionLevel.Operator)return;
  const target={...event.block.location};
  system.run(()=>{void chooseUnit(player,platform,target);});
 });
}
