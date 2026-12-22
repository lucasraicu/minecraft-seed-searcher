import {validateEncounter,COUNTER_WINDOW,type EncounterEvidence} from './combat_encounters.js';
import type {FinancialDraft} from './financial_gateway.js';
import type {KillCredit} from './weekly_competition.js';
import {FinancialGateway} from './financial_gateway.js';

export interface CombatLogLocation {dimension:string;x:number;y:number;z:number;}
export interface CombatLogDeparture {
 accountId:string;lifeSequence:number;opponentAccountId:string;sessionId:string;
 counter?:EncounterEvidence;departedAt:number;lastAcceptedHitAt:number;location:CombatLogLocation;
}
export interface CombatLogRecord extends CombatLogDeparture {
 counterResult?:{amount:number;credit:KillCredit};
 version:1;consequenceId:string;phase:'READY'|'EXECUTING'|'DEATH_CONFIRMED'|'HELD'|'COMPLETE'|'EXEMPT';
 safety?:{requestId:string;status:'PENDING'|'UNSAFE'|'SAFE';checkedAt?:number;claimId?:string};
 bootId?:string;executingAt?:number;graveId?:string;emptyCustody?:boolean;
 executionEntityId?:string;executionSessionId?:string;
 financialAcknowledged:boolean;deathAcknowledged:boolean;heldReason?:string;
}
const key=(owner:string)=>`combat:disconnect:${owner}`;
const token=(value:unknown,label:string,max=128):string=>{
 if(typeof value!=='string'||!value||value.length>max||/[\x00-\x1f\x7f]/.test(value))throw Error(`Invalid combat-log ${label}`);
 return value;
};
const integer=(value:number,label:string,min=0)=>{if(!Number.isSafeInteger(value)||value<min)throw Error(`Invalid combat-log ${label}`);};
function validateDeparture(value:CombatLogDeparture):void {
 token(value.accountId,'account');token(value.opponentAccountId,'opponent');token(value.sessionId,'session');
 if(value.accountId===value.opponentAccountId)throw Error('Combat-log requires a distinct opponent');
 integer(value.lifeSequence,'life',1);integer(value.departedAt,'departure');integer(value.lastAcceptedHitAt,'hit');
 if(value.counter){
  const hit=validateEncounter(value.counter);
  if(!hit.huntEpisode||hit.initiator!==value.accountId||hit.defender!==value.opponentAccountId||hit.initiatorLife!==value.lifeSequence||hit.lastHitAt!==value.lastAcceptedHitAt)throw Error('Invalid combat-log counter evidence');
 }
 if(value.departedAt<value.lastAcceptedHitAt||value.departedAt-value.lastAcceptedHitAt>=(value.counter?COUNTER_WINDOW:10000))throw Error('Combat-log tag expired or clock regressed');
 if(!value.location||!['minecraft:overworld','minecraft:nether','minecraft:the_end'].includes(value.location.dimension)||
  ![value.location.x,value.location.y,value.location.z].every(Number.isFinite)||
  Math.abs(value.location.x)>30000000||Math.abs(value.location.z)>30000000||value.location.y < -2048||value.location.y>2048)throw Error('Invalid combat-log location');
}
function validate(value:CombatLogRecord,owner:string):CombatLogRecord {
 if(!value||value.version!==1||value.accountId!==owner)throw Error('Invalid combat-log record identity');
 validateDeparture(value);token(value.consequenceId,'consequence',240);
 if(value.consequenceId!==`clog_${owner}_${value.lifeSequence}_${value.departedAt}`||
  !['READY','EXECUTING','DEATH_CONFIRMED','HELD','COMPLETE','EXEMPT'].includes(value.phase)||
  typeof value.financialAcknowledged!=='boolean'||typeof value.deathAcknowledged!=='boolean')throw Error('Invalid combat-log record state');
 if(value.bootId!==undefined)token(value.bootId,'boot');
 if(value.executionEntityId!==undefined)token(value.executionEntityId,'execution entity');
 if(value.executionSessionId!==undefined)token(value.executionSessionId,'execution session');
 if(!!value.executionEntityId!==!!value.executionSessionId)throw Error('Incomplete combat-log execution session');
 if(value.executingAt!==undefined){integer(value.executingAt,'execution');if(value.executingAt<value.departedAt)throw Error('Combat-log execution predates departure');}
 if(value.graveId!==undefined)token(value.graveId,'grave');
 if(value.emptyCustody!==undefined&&value.emptyCustody!==true)throw Error('Invalid empty custody receipt');
 if(value.graveId&&value.emptyCustody)throw Error('Conflicting combat-log custody receipts');
 if(['EXECUTING','DEATH_CONFIRMED','COMPLETE'].includes(value.phase)&&(!value.bootId||value.executingAt===undefined))throw Error('Combat-log execution identity missing');
 if(value.deathAcknowledged&&!value.bootId)throw Error('Uncorrelated combat-log death');
 if(value.phase==='DEATH_CONFIRMED'&&!value.deathAcknowledged)throw Error('Combat-log death proof missing');
 if(value.phase==='COMPLETE'&&(!value.deathAcknowledged||!value.financialAcknowledged||!value.graveId&&!value.emptyCustody))throw Error('Incomplete combat-log consequence');
 if(value.phase==='HELD'&&!value.heldReason)throw Error('Combat-log review reason missing');
 if(value.safety){
  token(value.safety.requestId,'safety request',240);if(!['PENDING','UNSAFE','SAFE'].includes(value.safety.status))throw Error('Invalid departure safety status');
  if(value.safety.status!=='PENDING'){integer(value.safety.checkedAt!,'safety observation');if(value.safety.checkedAt!<value.departedAt||value.safety.checkedAt!>value.departedAt+5000)throw Error('Departure safety observation is stale');}
  if(value.safety.status==='SAFE')token(value.safety.claimId,'protected claim',160);
 }
 if(value.counterResult){
  const result=value.counterResult;
  if(!value.counter||value.safety?.status!=='UNSAFE'||!Number.isSafeInteger(result.amount)||result.amount<0||result.amount>5||
    !result.credit||typeof result.credit.eligible!=='boolean'||typeof result.credit.teamPoint!=='boolean'||result.credit.teamPoint&&!result.credit.eligible)
    throw Error('Invalid settled hunter departure');
 }
 if(value.phase==='EXEMPT'&&(value.safety?.status!=='SAFE'||value.bootId||value.executingAt!==undefined||value.deathAcknowledged||value.financialAcknowledged||value.graveId||value.emptyCustody))throw Error('Safe departure cannot erase an executed consequence');
 return value;
}
/** Records only zero-coin service state. Native player/grave actions live in the
 * acknowledged adapter; a saved EXECUTING record is never permission to retry. */
export class CombatLogRecovery {
 constructor(readonly gateway:FinancialGateway){}
 read(owner:string):CombatLogRecord|undefined {
  const record=this.gateway.read<CombatLogRecord>(key(owner));return record?validate(record,owner):undefined;
 }
 blocksGameplay(owner:string):boolean {const record=this.read(owner);return !!record&&!['COMPLETE','EXEMPT'].includes(record.phase);}
 confirmDeparture(departure:CombatLogDeparture,now:number,safetyRequestId?:string):CombatLogRecord {
  validateDeparture(departure);integer(now,'confirmation');
  if(now<departure.departedAt)throw Error('Combat-log confirmation clock regressed');
  const existing=this.read(departure.accountId);
  if(safetyRequestId)token(safetyRequestId,'safety request',240);
  if(existing&&!['COMPLETE','EXEMPT'].includes(existing.phase)){
   if(existing.lifeSequence===departure.lifeSequence&&existing.departedAt===departure.departedAt&&
    JSON.stringify(existing.location)===JSON.stringify(departure.location)&&existing.sessionId===departure.sessionId&&
    existing.opponentAccountId===departure.opponentAccountId&&existing.lastAcceptedHitAt===departure.lastAcceptedHitAt&&JSON.stringify(existing.counter)===JSON.stringify(departure.counter))return existing;
   throw Error('Previous combat-log consequence unresolved');
  }
  if(existing&&(departure.lifeSequence<existing.lifeSequence||departure.lifeSequence===existing.lifeSequence&&!(existing.phase==='EXEMPT'&&departure.departedAt>existing.departedAt)))throw Error('Combat-log life already consumed');
  const issuer=`disconnect_capture:${departure.accountId}`;
  return this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{life:departure.lifeSequence,departure:departure.departedAt},now},draft=>{
   draft.account(departure.accountId);const life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${departure.accountId}`);
   if(!life||life.dead||life.sequence!==departure.lifeSequence||draft.data(`arena:respawn:${departure.accountId}`))throw Error('Combat-log departure life/arena state changed');
   const record:CombatLogRecord={...departure,location:{...departure.location},version:1,
    consequenceId:`clog_${departure.accountId}_${departure.lifeSequence}_${departure.departedAt}`,phase:'READY',financialAcknowledged:false,deathAcknowledged:false,
    ...(safetyRequestId?{safety:{requestId:safetyRequestId,status:'PENDING' as const}}:{})};
   validate(record,departure.accountId);draft.state(key(departure.accountId),record);return record;
  });
 }
 acknowledgeDepartureSafety(owner:string,consequenceId:string,requestId:string,receipt:{safe:boolean;claimId?:string;checkedAt:number},now:number,onCounter?:(draft:FinancialDraft,record:CombatLogRecord)=>void):CombatLogRecord {
  token(requestId,'safety request',240);integer(receipt.checkedAt,'safety observation');
  if(typeof receipt.safe!=='boolean')throw Error('Departure safety acknowledgement must be explicit');
  return this.change(owner,consequenceId,'safety',now,(record,draft)=>{
   if(record.phase!=='READY'||record.bootId||record.deathAcknowledged||record.financialAcknowledged||record.graveId||record.emptyCustody||record.safety?.status!=='PENDING'||record.safety.requestId!==requestId)throw Error('Departure safety request changed or a consequence already exists');
   if(receipt.checkedAt<record.departedAt||receipt.checkedAt>record.departedAt+5000||now<receipt.checkedAt||now>record.departedAt+5000)throw Error('Departure safety observation is stale');
   if(receipt.safe)token(receipt.claimId,'protected claim',160);
   record.safety={requestId,status:receipt.safe?'SAFE':'UNSAFE',checkedAt:receipt.checkedAt,...(receipt.safe?{claimId:receipt.claimId}:{})};
   if(receipt.safe)record.phase='EXEMPT';
   else if(record.counter){
     if(!onCounter)throw Error('Counter departure settlement unavailable');
     onCounter(draft,record);
   }
  },{accountId:owner,consequenceId,requestId});
 }
 beginExecution(owner:string,consequenceId:string,lifeSequence:number,bootId:string,now:number,session?:{entityId:string;sessionId:string}):CombatLogRecord {
  token(bootId,'boot');integer(now,'execution');
  if(session){token(session.entityId,'execution entity');token(session.sessionId,'execution session');}
  return this.change(owner,consequenceId,'begin',now,(record,draft)=>{
   if(record.phase!=='READY'||record.safety&&record.safety.status!=='UNSAFE')throw Error('Combat-log execution is not ready; never repeat an uncertain death or unverified departure');
   const life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${owner}`);
   if(record.lifeSequence!==lifeSequence||life?.sequence!==lifeSequence||life.dead||draft.data(`arena:respawn:${owner}`))throw Error('Combat-log reconnect life/arena state changed');
   record.phase='EXECUTING';record.bootId=bootId;record.executingAt=now;
   if(session){record.executionEntityId=session.entityId;record.executionSessionId=session.sessionId;}
  });
 }
 acknowledgeDeath(owner:string,consequenceId:string,lifeSequence:number,now:number):CombatLogRecord {
  return this.change(owner,consequenceId,'death',now,record=>{
   if(record.lifeSequence!==lifeSequence||!['EXECUTING','DEATH_CONFIRMED','HELD','COMPLETE'].includes(record.phase)||!record.bootId)throw Error('Combat-log death does not match execution');
   record.deathAcknowledged=true;if(record.phase==='EXECUTING')record.phase='DEATH_CONFIRMED';
  });
 }
 acknowledgeGrave(owner:string,consequenceId:string,receipt:{graveId?:string;emptyCustody?:true},now:number):CombatLogRecord {
  if(!!receipt.graveId===!!receipt.emptyCustody)throw Error('Exactly one verified combat-log custody receipt required');
  if(receipt.graveId)token(receipt.graveId,'grave');
  return this.change(owner,consequenceId,'grave',now,record=>{
   if(!record.bootId||record.phase==='READY')throw Error('Combat-log grave has no execution');
   if(record.graveId&&record.graveId!==receipt.graveId||record.emptyCustody&&!receipt.emptyCustody)throw Error('Combat-log custody identity changed');
   record.graveId=receipt.graveId;record.emptyCustody=receipt.emptyCustody;
  });
 }
 acknowledgeFinancial(owner:string,consequenceId:string,lifeSequence:number,now:number):CombatLogRecord {
  return this.change(owner,consequenceId,'finance',now,record=>{
   if(record.lifeSequence!==lifeSequence||!record.deathAcknowledged)throw Error('Combat-log payment must follow its verified death');
   record.financialAcknowledged=true;
  });
 }
 holdUncertainExecution(owner:string,currentBoot:string,now:number):CombatLogRecord|undefined {
  token(currentBoot,'boot');const record=this.read(owner);
  if(!record||record.phase==='READY'||record.phase==='COMPLETE'||record.phase==='EXEMPT'||record.bootId===currentBoot)return record;
  return this.change(owner,record.consequenceId,'hold',now,value=>{
   value.phase='HELD';value.heldReason='Execution interrupted; inspect actual death, grave and financial receipts before resolving. Do not repeat native death.';
  });
 }
 holdForReview(owner:string,consequenceId:string,reason:string,now:number):CombatLogRecord {
  token(reason,'review reason',512);const record=this.read(owner);
  if(record?.consequenceId===consequenceId&&(record.phase==='COMPLETE'||record.phase==='EXEMPT'||record.phase==='HELD'&&record.heldReason===reason))return record;
  return this.change(owner,consequenceId,'review',now,value=>{value.phase='HELD';value.heldReason=reason;});
 }
 private change(owner:string,id:string,action:string,now:number,edit:(record:CombatLogRecord,draft:import('./financial_gateway.js').FinancialDraft)=>void,departureSafety?:{readonly accountId:string;readonly consequenceId:string;readonly requestId:string}):CombatLogRecord {
  const record=this.read(owner);if(!record||record.consequenceId!==id)throw Error('Combat-log consequence identity changed');
  integer(now,'update');if(now<record.departedAt)throw Error('Combat-log update clock regressed');
  const issuer=`disconnect_${action}:${owner}`;
  return this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{consequenceId:id},now,...(departureSafety?{departureSafety}:{})},draft=>{
   const current=validate(draft.data<CombatLogRecord>(key(owner))!,owner);if(current.consequenceId!==id)throw Error('Combat-log consequence identity changed');
   edit(current,draft);
   if(current.deathAcknowledged&&current.financialAcknowledged&&(current.graveId||current.emptyCustody)){current.phase='COMPLETE';delete current.heldReason;}
   validate(current,owner);draft.state(key(owner),current);return current;
  });
 }
}
