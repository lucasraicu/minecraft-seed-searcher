import {world,PlayerPermissionLevel,type Player} from '@minecraft/server';
import {ModalFormData,MessageFormData} from '@minecraft/server-ui';
import type {EconomyPlatform} from './types.js';
import {civicZones} from '../runtime/civic_zones.js';
import {placementOperation} from '../runtime/civic_placement.js';
import type {CivicPlacement} from '../runtime/civic_structures.js';
import {configureGazeboHost,gazeboHostState,previewGazeboHost} from '../runtime/gazebo_host.js';
import {SessionManager} from './validation.js';
export async function openGazeboHostSetup(player:Player,platform:EconomyPlatform,prefill?:CivicPlacement,callerOwnsSession=false):Promise<void>{
 if(!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator)return;
 if(callerOwnsSession?!SessionManager.isBusy(player):!SessionManager.acquire(player,'gazebo-host-setup'))return;
 const token=SessionManager.token(player),allowed=()=>player.isValid&&player.playerPermissionLevel===PlayerPermissionLevel.Operator&&player.dimension.id==='minecraft:overworld'&&platform.bank.isMaintenance()&&SessionManager.isCurrent(player,token);
 try{
  if(!allowed())throw Error('Use an Overworld Operator in bank maintenance mode');
  const zone=civicZones().find(row=>row.kind==='gazebo');if(!zone)throw Error('Place and register the gazebo first');
  const state=gazeboHostState(),saved=prefill??state?.placement??placementOperation('gazebo')?.placement;
  const choice=await new ModalFormData().title('Gazebo Host Setup').dropdown('Registered gazebo rotation',['0°','90°','180°','270°'],{defaultValueIndex:(saved?.rotation??0)/90})
   .toggle('Replace the existing host (keep all entries, balances and rewards)',{defaultValue:false}).show(player);
  if(choice.canceled||!choice.formValues||!allowed())return;
  const rotation=([0,90,180,270] as const)[Number(choice.formValues[0])];if(rotation===undefined)throw Error('Choose the registered rotation');
  const preview=previewGazeboHost({kind:'gazebo',origin:{...zone.min},rotation}),replace=choice.formValues[1]===true;
  const review=await new MessageFormData().title(replace?'Replace Gazebo Host?':'Set Up Gazebo Host?').body(`Host feet: ${preview.point.x}, ${preview.point.y}, ${preview.point.z}\nClear approach: ${preview.approach.x}, ${preview.approach.y}, ${preview.approach.z}\n\nThe stationary host stands above the floor near its northwest edge, facing the approach. The center walkway stays clear.\n\n${state?replace?'Retires only the saved host identity, then creates one replacement.':'Reconnects and anchors the saved host; no second actor is created.':'Creates one protected Lottery & Auctions host.'}\n\nUses the same Daily, Mega, Crown Auction, entries/rewards and rules menu as the registered floor block. No balances, tickets, calendar or rewards are reset.`)
   .button1(replace?'Replace Host':state?'Reconnect Host':'Create Host').button2('Cancel').show(player);
  if(review.canceled||review.selection!==0||!allowed())return;
  configureGazeboHost(preview,player,allowed,replace);
  player.sendMessage('§aGazebo host ready. Use the host or registered floor block for Lottery & Auctions.');
 }catch(error){if(player.isValid)player.sendMessage(`§eGazebo host: ${String(error)}. Reopen setup to inspect the saved result before retrying.`);}
 finally{if(!callerOwnsSession&&SessionManager.isCurrent(player,token))SessionManager.release(player);}
}
