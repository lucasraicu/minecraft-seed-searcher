import type {EncounterEvidence} from '../core/combat_encounters.js';
import type {CombatLogDeparture,CombatLogRecord,CombatLogRecovery} from '../core/combat_log_recovery.js';
import {CombatLogDepartures} from '../runtime/combat_log_departures.js';

export interface CombatLogPlayerObservation {
 entityId:string;accountId:string;sessionId:string;lifeSequence:number;
 location:CombatLogDeparture['location'];inArena:boolean;counter?:EncounterEvidence;
}
export interface CombatLogNativeRequest {
 version:1;consequenceId:string;accountId:string;entityId:string;sessionId:string;
 lifeSequence:number;location:CombatLogDeparture['location'];
}
export interface CombatLogCoordinatorPort {
 readonly qualified:boolean;
 observe(entityId:string):CombatLogPlayerObservation|undefined;
 writable(callback:()=>void):void;
 requestExecution(request:CombatLogNativeRequest):void;
 departureSafety?:{nonce():string;request(record:CombatLogRecord,entityId:string):void};
 notifyPending(entityId:string,message:string):void;
 now():number;
}
/** Coordinates records and native requests. Native qualification is explicit;
 * missing proof leaves existing records fenced and never invokes execution. */
export class CombatLogCoordinator {
 private readonly departures=new CombatLogDepartures();
 private stopping=false;
 constructor(readonly recovery:CombatLogRecovery,private readonly port:CombatLogCoordinatorPort,private readonly bootId:string){}
 acceptedHit(attackerAccount:string,targetAccount:string):void {
  if(this.port.qualified&&!this.stopping)this.departures.acceptedHit(attackerAccount,targetAccount,this.port.now());
 }
 beforeLeave(entityId:string):void {
  if(!this.port.qualified||this.stopping)return;
  const observation=this.port.observe(entityId);if(!observation)return;
  this.departures.beforeLeave(entityId,observation,this.port.now());
 }
 afterLeave(entityId:string):void {
  this.departures.afterLeave(entityId,callback=>this.port.writable(callback),departure=>{
   if(!this.stopping&&this.port.qualified){
    const record=this.recovery.confirmDeparture(departure,this.port.now(),this.port.departureSafety?.nonce());
    if(record.safety?.status==='PENDING')this.port.departureSafety?.request(record,entityId);
   }
  });
 }
 shutdown():void {this.stopping=true;this.departures.shutdown();}
 confirmedOrdinaryDeath(accountId:string):void {this.departures.clearAfterDeath(accountId);}
 reconnect(entityId:string):void {
  if(this.stopping)return;
  const player=this.port.observe(entityId);if(!player)return;
  let record=this.recovery.holdUncertainExecution(player.accountId,this.bootId,this.port.now());
  if(!record||record.phase==='COMPLETE'||record.phase==='EXEMPT')return;
  if(record.safety?.status==='PENDING'){
   this.port.notifyPending(entityId,'Your captured departure location is awaiting protected-base verification. No native consequence can execute until verified.');return;
  }
  if(!this.port.qualified||record.phase!=='READY'||player.inArena||player.lifeSequence!==record.lifeSequence){
   this.port.notifyPending(entityId,'Your saved combat-log consequence needs verified recovery. Items remain protected; contact an operator if held.');return;
  }
  const originalSession=player.sessionId;
  // Schedule only after the authenticated spawn has been observed. A replacement
  // entity/session cannot receive a previously queued native execution request.
  this.port.writable(()=>{
   if(this.stopping||!this.port.qualified)return;
   const current=this.port.observe(entityId);
   if(!current||current.accountId!==player.accountId||current.sessionId!==originalSession||current.lifeSequence!==record!.lifeSequence||current.inArena)return;
   record=this.recovery.read(current.accountId);
   if(record?.phase!=='READY')return;
   this.recovery.beginExecution(current.accountId,record.consequenceId,current.lifeSequence,this.bootId,this.port.now(),{entityId,sessionId:current.sessionId});
   // A throw may occur after the native side received the request. Never reset
   // EXECUTING or retry it from here; correlated observations/operator review
   // must resolve the uncertainty.
   this.port.requestExecution({version:1,consequenceId:record.consequenceId,accountId:current.accountId,entityId,
    sessionId:current.sessionId,lifeSequence:record.lifeSequence,location:{...record.location}});
  });
 }
 acknowledge(request:CombatLogNativeRequest,receipt:{death?:boolean;graveId?:string;emptyCustody?:true;financial?:boolean;heldReason?:string}):CombatLogRecord {
  const record=this.recovery.read(request.accountId),{accountId,consequenceId}=request;
  if(!record||record.consequenceId!==consequenceId||record.lifeSequence!==request.lifeSequence||
   record.executionEntityId!==request.entityId||record.executionSessionId!==request.sessionId)throw Error('Combat-log receipt identity mismatch');
  if(receipt.heldReason)return this.recovery.holdForReview(accountId,consequenceId,receipt.heldReason,this.port.now());
  // Death advances the financial life only after its receipt is committed. The
  // native adapter must authenticate its server-only source/session separately.
  if(receipt.death)this.recovery.acknowledgeDeath(accountId,consequenceId,record.lifeSequence,this.port.now());
  if(receipt.graveId||receipt.emptyCustody)this.recovery.acknowledgeGrave(accountId,consequenceId,receipt,this.port.now());
  if(receipt.financial)this.recovery.acknowledgeFinancial(accountId,consequenceId,record.lifeSequence,this.port.now());
  return this.recovery.read(accountId)!;
 }
}
