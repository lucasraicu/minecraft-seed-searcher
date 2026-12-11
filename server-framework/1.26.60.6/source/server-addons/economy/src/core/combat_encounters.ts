/** Server-only first-strike evidence; copied into the durable death receipt.
 * No per-hit financial commit. A restart clears live encounters, not saved deaths. */
export interface EncounterEvidence {initiator:string;defender:string;initiatorLife:number;defenderLife:number;startedAt:number;lastHitAt:number;huntEpisode?:number;}
export function validateEncounter(value:EncounterEvidence):EncounterEvidence {
 if(!value||(value.huntEpisode!==undefined&&(!Number.isSafeInteger(value.huntEpisode)||value.huntEpisode<1))||!value.initiator||!value.defender||value.initiator===value.defender||!Number.isSafeInteger(value.initiatorLife)||value.initiatorLife<1||!Number.isSafeInteger(value.defenderLife)||value.defenderLife<1||!Number.isSafeInteger(value.startedAt)||value.startedAt<0||!Number.isSafeInteger(value.lastHitAt)||value.lastHitAt<value.startedAt)throw Error('Invalid combat encounter evidence');return value;
}
export const COUNTER_WINDOW=60_000;
const duration=(event:EncounterEvidence)=>event.huntEpisode!==undefined?COUNTER_WINDOW:10_000;
const pair=(a:string,b:string)=>JSON.stringify([a,b].sort());
export class CombatEncounters {
 private readonly live=new Map<string,EncounterEvidence>();
 hit(attacker:string,target:string,attackerLife:number,targetLife:number,now:number,huntEpisode?:number):void {
  const incoming=validateEncounter({initiator:attacker,defender:target,initiatorLife:attackerLife,defenderLife:targetLife,startedAt:now,lastHitAt:now,...(huntEpisode===undefined?{}:{huntEpisode})}),key=pair(attacker,target);
  for(const [id,entry] of this.live)if(now>=entry.lastHitAt+duration(entry))this.live.delete(id);
  const old=this.live.get(key),sameLife=old&&(old.initiator===attacker?old.initiatorLife===attackerLife&&old.defenderLife===targetLife:old.initiatorLife===targetLife&&old.defenderLife===attackerLife);
  if(old&&sameLife&&now<old.lastHitAt)throw Error('Combat encounter clock regressed');
  if(old&&sameLife&&now>=old.lastHitAt){if(old.huntEpisode===undefined||old.initiator===attacker)this.live.set(key,{...old,lastHitAt:now});
    return;}
  if(!old&&this.live.size>=4096)throw Error('Live encounter capacity reached');this.live.set(key,incoming);
 }
 clear(account:string):void {for(const [key,event] of this.live)if(event.initiator===account||event.defender===account)this.live.delete(key);}
 counters(now:number,valid:(event:EncounterEvidence)=>boolean):EncounterEvidence[]{
  const result:EncounterEvidence[]=[];
  for(const [key,event] of this.live){
   if(now>=event.lastHitAt+duration(event)||(event.huntEpisode!==undefined&&!valid(event))){this.live.delete(key);continue;}
   if(event.huntEpisode!==undefined&&now>=event.lastHitAt)result.push({...event});
  }
  return result.sort((a,b)=>b.lastHitAt-a.lastHitAt||a.defender.localeCompare(b.defender));
 }
 evidence(a:string,b:string,now:number):EncounterEvidence|undefined {
  const record=this.live.get(pair(a,b));return record&&now>=record.lastHitAt&&now<record.lastHitAt+duration(record)?{...record}:undefined;
 }
}
