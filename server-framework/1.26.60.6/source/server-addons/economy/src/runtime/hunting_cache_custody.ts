import type {Container,Player} from '@minecraft/server';
import type {WeeklyHuntingCaches,HuntingCacheRecord,CacheCustodyPort,CacheCustody} from '../core/weekly_cache.js';
import {cacheItemIdentity,cacheTokenId,cacheTokenForms,huntingCacheToken} from './weekly_cache.js';

export interface CacheCustodyContext {
  caches:Pick<WeeklyHuntingCaches,'record'>;
  account:(player:Player)=>string;
  teamOf:(account:string)=>string|undefined;
}
export interface CacheCustodyRefresh {upgraded:string[];retired:string[];skipped:Array<{id:string;reason:string}>;}
function inventory(player:Player):Container{
  const container=player.getComponent('minecraft:inventory')?.container;
  if(!container||container.size!==36)throw Error('A standard 36-slot player inventory is required');return container;
}
function tokenSlots(player:Player,id:string):number[]{
  const container=inventory(player),slots:number[]=[];
  for(let slot=0;slot<container.size;slot++)if(cacheTokenId(container.getItem(slot))===id)slots.push(slot);
  return slots;
}
/**
 * Inventory refresh for Hunting Cache tokens. Never issues a token.
 * - An unplaced token (COLLECTED/PLACING) in its issued legacy form, held by a current member of the winning team,
 *   is locked in the inventory and kept on death, then read back in its exact protected form.
 * - A token whose saved cache is DELIVERED with a verified placement is removed only from the placing owner or a
 *   current team member: the spent receipt is the evidence, so no entitlement can be lost.
 * - INTENT/HELD tokens wait for the existing delivery acknowledgement, which verifies their recorded form first.
 * Anything else (unknown record, altered token, holder outside the team) is reported and left untouched.
 */
export function refreshCacheTokens(player:Player,context:CacheCustodyContext):CacheCustodyRefresh{
  const result:CacheCustodyRefresh={upgraded:[],retired:[],skipped:[]};
  if(!player.isValid)return result;
  const container=inventory(player);
  for(let slot=0;slot<container.size;slot++){
    const item=container.getItem(slot),id=cacheTokenId(item);if(!item||!id)continue;
    const skip=(reason:string)=>{result.skipped.push({id,reason});};
    let record:HuntingCacheRecord;
    try{record=context.caches.record(id);}catch{skip('saved cache record unavailable');continue;}
    if(!record.format){skip('not a team cache token');continue;}
    const holder=context.account(player),team=context.teamOf(holder),forms=cacheTokenForms(record),identity=cacheItemIdentity(item);
    if(identity!==forms.locked&&identity!==forms.legacy){skip('token differs from its issued form');continue;}
    if(record.status==='DELIVERED'){
      if(!record.placement?.verified||holder!==record.placement.owner&&team!==record.teamId){skip('spent token held outside the winning team');continue;}
      container.setItem(slot,undefined);
      if(cacheTokenId(container.getItem(slot))===id)skip('spent token removal could not be verified');else result.retired.push(id);
      continue;
    }
    if(record.status!=='COLLECTED'&&record.status!=='PLACING'){skip(`awaiting ${record.status} delivery acknowledgement`);continue;}
    if(identity===forms.locked)continue;
    if(team!==record.teamId){skip('held outside the winning team; staff recovery required');continue;}
    container.setItem(slot,huntingCacheToken(record));
    const back=container.getItem(slot);
    if(back&&cacheItemIdentity(back)===forms.locked)result.upgraded.push(id);else skip('protection readback failed');
  }
  return result;
}
/**
 * Native custody for staff recovery. Every write is read back. Custody is three-state: PRESENT (exactly one token of
 * this id, in its issued locked or legacy form), ABSENT (the holder is online and readable and has no token of this id)
 * and UNKNOWN (offline, unreadable, altered or duplicated). `others` are further online players checked for the id.
 */
export function nativeCacheCustodyPort(record:HuntingCacheRecord,holder:Player|undefined,receiver:Player|undefined,others:readonly Player[]=[]):CacheCustodyPort{
  const forms=cacheTokenForms(record);
  const exact=(player:Player|undefined,accepted:string[])=>{
    if(!player?.isValid)return false;const container=inventory(player),slots=tokenSlots(player,record.id);
    return slots.length===1&&accepted.includes(cacheItemIdentity(container.getItem(slots[0])!));
  };
  const custody=():CacheCustody=>{
    try{
      if(!holder?.isValid)return {state:'UNKNOWN'};
      const container=inventory(holder),slots=tokenSlots(holder,record.id);
      if(!slots.length)return {state:'ABSENT'};
      if(slots.length!==1)return {state:'UNKNOWN'};
      const identity=cacheItemIdentity(container.getItem(slots[0])!);
      return identity===forms.locked?{state:'PRESENT',form:'LOCKED'}:identity===forms.legacy?{state:'PRESENT',form:'LEGACY'}:{state:'UNKNOWN'};
    }catch{return {state:'UNKNOWN'};}
  };
  return {
    custody,
    receiverHolds:()=>{try{return exact(receiver,[forms.locked]);}catch{return false;}},
    elsewhere:()=>{
      for(const player of [receiver,...others]){
        if(!player||player===holder)continue;
        try{if(player.isValid&&tokenSlots(player,record.id).length)return true;}catch{return true;}
      }
      return false;
    },
    remove:()=>{
      if(custody().state!=='PRESENT')return 'NOT_REMOVED';
      try{inventory(holder!).setItem(tokenSlots(holder!,record.id)[0],undefined);}catch{return 'AMBIGUOUS';}
      try{return tokenSlots(holder!,record.id).length===0?'REMOVED':'AMBIGUOUS';}catch{return 'AMBIGUOUS';}
    },
    deliver:()=>{
      if(!receiver?.isValid)return 'NOT_DELIVERED';
      let container:Container,slot=-1;
      try{container=inventory(receiver);if(tokenSlots(receiver,record.id).length)return 'AMBIGUOUS';for(let i=0;i<container.size;i++)if(!container.getItem(i)){slot=i;break;}}catch{return 'NOT_DELIVERED';}
      if(slot<0)return 'NOT_DELIVERED';
      try{container.setItem(slot,huntingCacheToken(record));const back=container.getItem(slot);return back&&cacheItemIdentity(back)===forms.locked?'DELIVERED':'AMBIGUOUS';}catch{return 'AMBIGUOUS';}
    },
  };
}
