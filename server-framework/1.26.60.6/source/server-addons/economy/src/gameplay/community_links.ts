import type {Player} from '@minecraft/server';
import {handleFinancialCommand} from './financial_gameplay.js';

export const communityLinks=[
 {id:'teams',label:'Teams',icon:'textures/items/book_normal'},
 {id:'claims',label:'Land claims',icon:'textures/items/feather'},
 {id:'bounties',label:'Bounties',icon:'textures/items/iron_sword'}
] as const;
export type CommunityLink=typeof communityLinks[number]['id'];

export async function openCommunityLink(player:Player,id:CommunityLink):Promise<void>{
 if(!player.isValid)return;
 if(id==='claims'){
  try{player.runCommand('scriptevent nasa:claims');}
  catch{player.sendMessage('Open Land claims with a compass or stick.');}
 }else await handleFinancialCommand(player,id==='teams'?'!teams':'!bounty');
}
