import {COUNTER_WINDOW,type EncounterEvidence} from '../core/combat_encounters.js';
import type {CombatLogDeparture,CombatLogLocation} from '../core/combat_log_recovery.js';
interface Hit {opponent:string;at:number;}
interface Observation {accountId:string;sessionId:string;lifeSequence:number;location:CombatLogLocation;inArena:boolean;counter?:EncounterEvidence;}
/** Volatile accepted-hit evidence. Never restores tags from a previous boot or
 * treats absent players as departures. Before-leave only captures a read-only
 * observation; after-leave schedules confirm in writable execution. */
export class CombatLogDepartures {
 private readonly hits=new Map<string,Hit>();
 private readonly candidates=new Map<string,CombatLogDeparture>();
 private readonly scheduled=new Map<string,CombatLogDeparture>();
 private stopping=false;
 constructor(private readonly maximumPlayers=256) {
  if(!Number.isSafeInteger(maximumPlayers)||maximumPlayers<2||maximumPlayers>1024)throw Error('Invalid departure capture capacity');
 }
 acceptedHit(attacker:string,target:string,now:number):void {
  if(this.stopping)return;
  if(!attacker||!target||attacker===target||!Number.isSafeInteger(now)||now<0)throw Error('Invalid accepted combat hit');
  for(const [owner,hit] of this.hits)if(now>=hit.at+10000)this.hits.delete(owner);
  const additional=Number(!this.hits.has(attacker))+Number(!this.hits.has(target));
  if(this.hits.size+additional>this.maximumPlayers)throw Error('Combat tag capture capacity reached');
  if([attacker,target].some(owner=>(this.hits.get(owner)?.at??0)>now))throw Error('Combat tag clock regressed');
  this.hits.set(attacker,{opponent:target,at:now});this.hits.set(target,{opponent:attacker,at:now});
 }
 beforeLeave(entityId:string,observation:Observation,now:number):void {
  if(this.stopping)return;
  if(!entityId||!observation.accountId||!observation.sessionId||!Number.isSafeInteger(now)||now<0||
   !Number.isSafeInteger(observation.lifeSequence)||observation.lifeSequence<1)throw Error('Invalid departure observation');
  this.candidates.delete(entityId);
  if(observation.inArena)return;
  const counter=observation.counter;
  const hit=counter?{opponent:counter.defender,at:counter.lastHitAt}:this.hits.get(observation.accountId);
  if(!hit||now<hit.at||now>=hit.at+(counter?COUNTER_WINDOW:10000))return;
  if(this.candidates.size>=this.maximumPlayers)throw Error('Departure observation capacity reached');
  this.candidates.set(entityId,{accountId:observation.accountId,sessionId:observation.sessionId,lifeSequence:observation.lifeSequence,
   ...(counter?{counter:{...counter}}:{}),location:{...observation.location},departedAt:now,lastAcceptedHitAt:hit.at,opponentAccountId:hit.opponent});
 }
 afterLeave(entityId:string,schedule:(callback:()=>void)=>void,confirm:(departure:CombatLogDeparture)=>void):void {
  const departure=this.candidates.get(entityId);this.candidates.delete(entityId);
  if(!departure||this.stopping)return;
  this.scheduled.set(entityId,departure);
  schedule(()=>{
   if(this.stopping||this.scheduled.get(entityId)!==departure)return;
   this.scheduled.delete(entityId);
   // Remove the departed incarnation's tag after capture; reconnect cannot
   // generate a new penalty from an old boot/session's volatile evidence.
   this.hits.delete(departure.accountId);
   confirm({...departure,location:{...departure.location}});
  });
 }
 clearAfterDeath(accountId:string):void {
  this.hits.delete(accountId);
  for(const [entityId,departure] of this.candidates)if(departure.accountId===accountId)this.candidates.delete(entityId);
  for(const [entityId,departure] of this.scheduled)if(departure.accountId===accountId)this.scheduled.delete(entityId);
 }
 shutdown():void {this.stopping=true;this.hits.clear();this.candidates.clear();this.scheduled.clear();}
}
