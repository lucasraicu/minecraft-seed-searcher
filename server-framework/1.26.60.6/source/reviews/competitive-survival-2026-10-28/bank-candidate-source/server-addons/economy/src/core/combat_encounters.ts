/** Server-only first-strike evidence; copied into the durable death receipt.
 * No per-hit financial commit. A restart clears live encounters, not saved deaths. */
export interface EncounterEvidence {initiator:string;defender:string;initiatorLife:number;defenderLife:number;startedAt:number;lastHitAt:number;}
export function validateEncounter(value:EncounterEvidence):EncounterEvidence {
 if(!value||!value.initiator||!value.defender||value.initiator===value.defender||!Number.isSafeInteger(value.initiatorLife)||value.initiatorLife<1||!Number.isSafeInteger(value.defenderLife)||value.defenderLife<1||!Number.isSafeInteger(value.startedAt)||value.startedAt<0||!Number.isSafeInteger(value.lastHitAt)||value.lastHitAt<value.startedAt)throw Error('Invalid combat encounter evidence');return value;
}
const pair=(a:string,b:string)=>JSON.stringify([a,b].sort());
export class CombatEncounters {
 private readonly live=new Map<string,EncounterEvidence>();
 hit(attacker:string,target:string,attackerLife:number,targetLife:number,now:number):void {
  const incoming=validateEncounter({initiator:attacker,defender:target,initiatorLife:attackerLife,defenderLife:targetLife,startedAt:now,lastHitAt:now}),key=pair(attacker,target);
  for(const [id,entry] of this.live)if(now>=entry.lastHitAt+10000)this.live.delete(id);
  const old=this.live.get(key),sameLife=old&&(old.initiator===attacker?old.initiatorLife===attackerLife&&old.defenderLife===targetLife:old.initiatorLife===targetLife&&old.defenderLife===attackerLife);
  if(old&&sameLife&&now<old.lastHitAt)throw Error('Combat encounter clock regressed');
  if(old&&sameLife&&now>=old.lastHitAt){this.live.set(key,{...old,lastHitAt:now});return;}
  if(!old&&this.live.size>=4096)throw Error('Live encounter capacity reached');this.live.set(key,incoming);
 }
 evidence(a:string,b:string,now:number):EncounterEvidence|undefined {
  const record=this.live.get(pair(a,b));return record&&now>=record.lastHitAt&&now<record.lastHitAt+10000?{...record}:undefined;
 }
}
