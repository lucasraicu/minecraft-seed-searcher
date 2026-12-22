import {system,type Entity,type Player} from '@minecraft/server';
import {bountyHostAvailable,isBountyHost} from '../runtime/gazebo_host.js';
import {handleFinancialCommand} from './financial_gameplay.js';
export const RETIRED_MONUMENT_NOTICE='§eThe Bounty Board moved to the Bounties NPC in the gazebo, across from the Lottery & Auctions NPC.';
export const BOUNTY_HOST_UNAVAILABLE='§eStand next to the Bounties NPC in the gazebo and try again.';
type Dispatch=(player:Player,command:string)=>Promise<unknown>|unknown;
/**
 * Before-event routing for the gazebo Bounties host. Only the saved, proof-bound READY actor is claimed here;
 * the deferred tick re-resolves the identity, gazebo, floor/approach and player reach before opening the same
 * production `!bounty` handler as the retired monument, so bounty access and financial rules are unchanged.
 */
export function routeBountyHostInteraction(event:{player:Player;target:Entity;cancel:boolean},dispatch:Dispatch=handleFinancialCommand,defer:(fn:()=>void)=>unknown=fn=>system.run(fn)):boolean{
 if(!isBountyHost(event.target))return false;
 event.cancel=true;const {player,target}=event;
 defer(()=>{
  if(bountyHostAvailable(player,target)){void Promise.resolve().then(()=>dispatch(player,'!bounty')).catch(()=>{});return;}
  try{if(player.isValid)player.sendMessage(BOUNTY_HOST_UNAVAILABLE);}catch{}
 });
 return true;
}
/** The old monument keeps its blocks and protection; its lectern only points players to the Bounties NPC. */
export function retiredMonumentInteraction(player:Player):void{try{if(player.isValid)player.sendMessage(RETIRED_MONUMENT_NOTICE);}catch{}}
