import {system,ScriptEventSource} from '@minecraft/server';
import {computeChecksum} from '../core/storage.js';
import type {BankState} from './bank.js';
const acknowledgements=new Map<string,{landclaim?:number;grave?:number}>();
let installed=false;
export function bankZoneId(state:BankState):string{return computeChecksum(JSON.stringify([state.dimension,state.origin,state.bounds]));}
export function installBankProtectionBridge():void {
 if(installed)return;installed=true;
 system.afterEvents.scriptEventReceive.subscribe(event=>{
  if(event.id!=='economy:bank_protection_ack' || event.sourceType!==ScriptEventSource.Server || event.sourceEntity || event.sourceBlock)return;
  try {const data=JSON.parse(event.message);
   if(data.version!==1 || !['landclaim','grave'].includes(data.addon) || typeof data.zoneId!=='string' || typeof data.ready!=='boolean')return;
   const record=acknowledgements.get(data.zoneId);if(!record)return;
   if(data.ready)record[data.addon as 'landclaim'|'grave']=Date.now();
   else delete record[data.addon as 'landclaim'|'grave'];
  }catch (_){}
 });
}
export function requestBankProtection(state:BankState,createClaim=false):void {
 installBankProtectionBridge();const zoneId=bankZoneId(state);
 if(!acknowledgements.has(zoneId))acknowledgements.set(zoneId,{});
 system.sendScriptEvent('economy:bank_protection',JSON.stringify({version:1,zoneId,dimension:state.dimension,bounds:state.bounds,origin:state.origin,createClaim}));
}
export function bankProtectionReady(state:BankState):boolean {
 const a=acknowledgements.get(bankZoneId(state));const now=Date.now(),cutoff=now-90000;
 return !!a && a.landclaim!==undefined && a.grave!==undefined && a.landclaim>cutoff && a.landclaim<=now && a.grave>cutoff && a.grave<=now;
}
