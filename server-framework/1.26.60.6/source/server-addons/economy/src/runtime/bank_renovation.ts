import {system,PlayerPermissionLevel,ScriptEventSource,type Player} from '@minecraft/server';
import type {BankState} from './bank.js';
import {bankZoneId} from './bank_protection_bridge.js';
import {inspectStorefrontSlot,type FixturePoint} from './storefronts.js';
interface Lease {nonce:string;playerId:string;zoneId:string;expiresAt:number;cells:Array<FixturePoint&{typeId:string}>;ready:boolean;assertAuthorized:()=>void;}
const leases=new Map<string,Lease>();let sequence=0,installed=false;
function install():void {
  if(installed)return;installed=true;
  system.afterEvents.scriptEventReceive.subscribe(event=>{
    if(event.id!=='economy:bank_renovation_ack'||event.sourceType!==ScriptEventSource.Server||event.sourceEntity||event.sourceBlock)return;
    try{
      const data=JSON.parse(event.message),lease=leases.get(data.playerId);
      if(data.version===1&&lease&&data.nonce===lease.nonce&&data.zoneId===lease.zoneId&&Date.now()<lease.expiresAt)lease.ready=data.ready===true;
    }catch{}
  });
}
export function grantBankRenovation(bank:BankState,player:Player,slotId:string,assertAuthorized:()=>void):Readonly<{nonce:string;expiresAt:number}> {
  assertAuthorized();if(player.playerPermissionLevel!==PlayerPermissionLevel.Operator)throw Error('Operator permission required');
  const slot=inspectStorefrontSlot(bank,slotId,false);install();
  const now=Date.now();for(const [id,old] of leases)if(now>=old.expiresAt||now<old.expiresAt-120000)leases.delete(id);
  const lease:Lease={nonce:`renovation_${now}_${++sequence}`,playerId:player.id,zoneId:bankZoneId(bank),expiresAt:now+120000,
    cells:[{...slot.counter,typeId:'economy:market_stall'},{...slot.shelf,typeId:'minecraft:birch_shelf'}],ready:false,assertAuthorized};
  leases.set(player.id,lease);
  try{system.sendScriptEvent('economy:bank_renovation',JSON.stringify({version:1,nonce:lease.nonce,playerId:lease.playerId,zoneId:lease.zoneId,expiresAt:lease.expiresAt,cells:lease.cells}));}
  catch(error){leases.delete(player.id);throw error;}
  return {nonce:lease.nonce,expiresAt:lease.expiresAt};
}
export function bankRenovationReady(playerId:string,nonce:string):boolean {
  const lease=leases.get(playerId);return !!lease&&lease.nonce===nonce&&lease.ready&&Date.now()<lease.expiresAt&&Date.now()>=lease.expiresAt-120000;
}
export function allowsBankFixturePlacement(bank:BankState,player:Player,target:FixturePoint,typeId:string):boolean {
  const lease=leases.get(player.id);if(!lease)return false;
  if(Date.now()>=lease.expiresAt||Date.now()<lease.expiresAt-120000){leases.delete(player.id);return false;}
  try{
    lease.assertAuthorized();
    return lease.ready&&player.isValid&&player.playerPermissionLevel===PlayerPermissionLevel.Operator&&player.dimension.id===bank.dimension&&
      lease.zoneId===bankZoneId(bank)&&Math.hypot(player.location.x-target.x,player.location.y-target.y,player.location.z-target.z)<=8&&
      lease.cells.some(c=>c.x===target.x&&c.y===target.y&&c.z===target.z&&c.typeId===typeId);
  }catch{return false;}
}
export function revokeBankRenovation(playerId:string):void {leases.delete(playerId);}
