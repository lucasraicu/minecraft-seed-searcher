import {world,PlayerPermissionLevel,type Player} from '@minecraft/server';
import {ModalFormData,MessageFormData} from '@minecraft/server-ui';
import type {EconomyPlatform} from './types.js';
import {civicZones} from '../runtime/civic_zones.js';
import {placementOperation} from '../runtime/civic_placement.js';
import type {CivicPlacement} from '../runtime/civic_structures.js';
import {configureGazeboHosts,gazeboHostState,previewGazeboHosts,type GazeboHostRole} from '../runtime/gazebo_host.js';
import {SessionManager} from './validation.js';
const REPLACE:Array<GazeboHostRole|undefined>=[undefined,'lottery','bounties'];
const status=(role:GazeboHostRole,replace:GazeboHostRole|undefined,name:string)=>{
 const state=gazeboHostState(role);
 return replace===role?`${name}: retires only its saved identity, then creates one replacement.`:state?`${name}: reconnects the saved host; no second actor is created.`:`${name}: creates one protected host.`;
};
export async function openGazeboHostSetup(player:Player,platform:EconomyPlatform,prefill?:CivicPlacement,callerOwnsSession=false):Promise<void>{
 if(!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator)return;
 if(callerOwnsSession?!SessionManager.isBusy(player):!SessionManager.acquire(player,'gazebo-host-setup'))return;
 const token=SessionManager.token(player),allowed=()=>player.isValid&&player.playerPermissionLevel===PlayerPermissionLevel.Operator&&player.dimension.id==='minecraft:overworld'&&platform.bank.isMaintenance()&&SessionManager.isCurrent(player,token);
 try{
  if(!allowed())throw Error('Use an Overworld Operator in bank maintenance mode');
  const zone=civicZones().find(row=>row.kind==='gazebo');if(!zone)throw Error('Place and register the gazebo first');
  const state=gazeboHostState('lottery')??gazeboHostState('bounties'),saved=prefill??state?.placement??placementOperation('gazebo')?.placement;
  const choice=await new ModalFormData().title('Gazebo Hosts Setup').dropdown('Registered gazebo rotation',['0°','90°','180°','270°'],{defaultValueIndex:(saved?.rotation??0)/90})
   .dropdown('Replace a saved host (keeps all entries, balances, bounties and rewards)',['Keep both saved hosts','Replace Lottery & Auctions host','Replace Bounties host'],{defaultValueIndex:0}).show(player);
  if(choice.canceled||!choice.formValues||!allowed())return;
  const rotation=([0,90,180,270] as const)[Number(choice.formValues[0])];if(rotation===undefined)throw Error('Choose the registered rotation');
  const replaceIndex=Number(choice.formValues[1]);if(!Number.isInteger(replaceIndex)||replaceIndex<0||replaceIndex>=REPLACE.length)throw Error('Choose which host to keep or replace');
  const replace=REPLACE[replaceIndex],preview=previewGazeboHosts({kind:'gazebo',origin:{...zone.min},rotation});
  const at=(p:{x:number;y:number;z:number})=>`${p.x}, ${p.y}, ${p.z}`;
  const review=await new MessageFormData().title(replace?'Replace Gazebo Host?':'Set Up Gazebo Hosts?').body(`Lottery & Auctions feet: ${at(preview.lottery.point)}\nClear approach: ${at(preview.lottery.approach)}\n\nBounties feet: ${at(preview.bounties.point)}\nClear approach: ${at(preview.bounties.approach)}\n\nThe two stationary hosts stand opposite each other across the raised floor, each facing its approach. The center walkway stays clear.\n\n${status('lottery',replace,'Lottery & Auctions')}\n${status('bounties',replace,'Bounties')}\n\nLottery & Auctions opens the same Daily, Mega, Crown Auction, entries/rewards and rules menu as the registered floor block. Bounties opens the bounty board. No balances, tickets, bounties, calendar or rewards are reset.`)
   .button1(replace?'Replace Host':'Set Up Hosts').button2('Cancel').show(player);
  if(review.canceled||review.selection!==0||!allowed())return;
  configureGazeboHosts(preview,player,allowed,replace);
  player.sendMessage('§aGazebo hosts ready. Use the Lottery & Auctions host or the registered floor block for tickets and bids, and the Bounties host for the bounty board.');
 }catch(error){if(player.isValid)player.sendMessage(`§eGazebo hosts: ${String(error)}. Reopen setup to inspect the saved result before retrying.`);}
 finally{if(!callerOwnsSession&&SessionManager.isCurrent(player,token))SessionManager.release(player);}
}
