import {PlayerPermissionLevel,type Player} from '@minecraft/server';
import type {BankState} from '../runtime/bank.js';
import {BANK_LAYOUT} from '../runtime/layout.js';
import {isInsideBank,classifyBankZone} from '../runtime/bank_access_policy.js';

/** Registered bank bounds are the outer boundary; nearby players outside never qualify. */
export function bankLabelViewers(bank:BankState,players:readonly Player[],area:'public'|'upstairs',fixture?:{x:number;y:number;z:number},radius=32):Player[]{
 return players.filter(player=>{
  if(!player.isValid||player.dimension.id!==bank.dimension||!isInsideBank(player.location,bank))return false;
  const zone=classifyBankZone(player.location,bank,BANK_LAYOUT.staffMinY??6);
  if(area==='public'&&zone!=='public_concourse')return false;
  if(area==='upstairs'&&(player.playerPermissionLevel!==PlayerPermissionLevel.Operator||player.location.y<bank.origin.y+(BANK_LAYOUT.staffMinY??6)||zone!=='staff_storage'))return false;
  return !fixture||Math.hypot(player.location.x-fixture.x,player.location.y-fixture.y,player.location.z-fixture.z)<=radius;
 });
}
