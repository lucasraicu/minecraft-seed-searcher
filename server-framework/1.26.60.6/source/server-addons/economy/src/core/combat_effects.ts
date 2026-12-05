import {FinancialGateway,type FinancialDraft} from './financial_gateway.js';
import type {KillRewards} from './streak_powers.js';
export type CombatEffectPayload={id:string;kind:'COUNTER_HEAL';healHp:number;createdAt:number}|{id:string;kind:'KILL_REWARDS';rewards:KillRewards;createdAt:number;streak?:number}|{id:string;kind:'ADRENALINE';createdAt:number};
export type CombatEffectRecord=CombatEffectPayload&{key:string;owner:string;lifeSequence:number;status:'PENDING'|'INTENT'|'APPLIED'|'HELD'|'EXPIRED';manifest?:string};
export interface CombatEffectPlan {manifest:string;execute():'APPLIED'|'NO_EFFECT'|'AMBIGUOUS';}
export interface CombatEffectPort {prepare(record:Readonly<CombatEffectRecord>,now:number):CombatEffectPlan|undefined;}
const indexKey=(owner:string)=>`combat:effects:${owner}`;
function validate(record:CombatEffectRecord):CombatEffectRecord {
 if(!record||!record.key||!record.owner||!record.id||!Number.isSafeInteger(record.lifeSequence)||record.lifeSequence<0||!Number.isSafeInteger(record.createdAt)||record.createdAt<0||!['PENDING','INTENT','APPLIED','HELD','EXPIRED'].includes(record.status))throw Error('Invalid combat effect record');
 if(record.kind==='COUNTER_HEAL'){if(record.healHp!==6)throw Error('Invalid counterkill heal');}
 else if(record.kind==='KILL_REWARDS'){
  const rewards=record.rewards;if(!rewards)throw Error('Missing kill rewards');
  if(record.streak!==undefined&&(!Number.isSafeInteger(record.streak)||record.streak<3||record.streak>9))throw Error('Invalid kill-reward streak');
  for(const key of ['speedLevel','speedDurationSeconds','absorptionHearts','absorptionHp','absorptionDurationSeconds'] as const)if(!Number.isFinite(rewards[key])||rewards[key]<0||rewards[key]>1200)throw Error('Invalid effect parameter');
  for(const key of ['speedGranted','hungerRefilled','saturationRefilled','absorptionGranted','absorptionRefreshOnly'] as const)if(typeof rewards[key]!=='boolean')throw Error('Invalid reward flag');
 }else if(record.kind!=='ADRENALINE')throw Error('Unknown combat effect');
 return record;
}
/** Called in the same financial draft as the confirmed death. Per-event records
 * prevent a second kill from overwriting a pending heal or reward. */
export function queueCombatEffect(draft:FinancialDraft,owner:string,payload:CombatEffectPayload):void {
 const key=`combat:queued_effect:${owner}:${payload.id}`,existing=draft.data<CombatEffectRecord>(key);
 if(existing){validate(existing);if(existing.owner!==owner||existing.id!==payload.id)throw Error('Combat effect identity conflict');return;}
 const index=indexKey(owner),ids=draft.data<{ids:string[]}>(index)?.ids??[];
 if(!Array.isArray(ids)||ids.length>128||new Set(ids).size!==ids.length)throw Error('Invalid effect queue');
 const retained:string[]=[];
 for(const id of ids){
  const previous=validate(draft.data<CombatEffectRecord>(id)!);
  if(ids.length>=64&&['APPLIED','EXPIRED'].includes(previous.status))draft.removeEmpty(id);else retained.push(id);
 }
 if(retained.length>=128)throw Error('Unresolved combat effect capacity reached; preserve pending death for recovery');
 const life=draft.data<{sequence:number}>(`combat:life:${owner}`);
 const record=validate({...payload,key,owner,lifeSequence:life?.sequence??0,status:'PENDING'});
 draft.state(key,record);draft.state(index,{ids:[...retained,key]});
}
export class CombatEffects {
 constructor(readonly gateway:FinancialGateway,private readonly port:CombatEffectPort){}
 records(owner:string):CombatEffectRecord[]{
  const ids=this.gateway.read<{ids:string[]}>(indexKey(owner))?.ids??[];
  if(!Array.isArray(ids)||ids.length>128||new Set(ids).size!==ids.length)throw Error('Invalid effect queue');
  return ids.map(key=>{const record=validate(this.gateway.read<CombatEffectRecord>(key)!);if(record.key!==key||record.owner!==owner)throw Error('Effect ownership mismatch');return record;});
 }
 pump(owner:string,now:number):void {
  for(const record of this.records(owner).filter(record=>record.status==='PENDING').slice(0,4)){
   const life=this.gateway.read<{sequence:number;dead:boolean}>(`combat:life:${owner}`);if(!life)continue;
   const issuer=`combat_effect:${record.key}`,sequence=this.gateway.nextSequence(issuer);
   const staleKillReward=record.kind==='KILL_REWARDS'&&record.streak!==undefined&&
    (this.gateway.read<{streak:{currentStreak:number}}>(`combat:profile:${owner}`)?.streak.currentStreak??0)<record.streak;
   if(life.dead||life.sequence!==record.lifeSequence||staleKillReward||(record.kind==='ADRENALINE'&&now>=record.createdAt+5000)){
    this.gateway.transact({issuer,sequence,body:{expired:true},now},draft=>{const current=validate(draft.data<CombatEffectRecord>(record.key)!);if(current.status!=='PENDING')throw Error('Effect changed');current.status='EXPIRED';draft.state(current.key,current);return {expired:true};});continue;
   }
   const plan=this.port.prepare(record,now);if(!plan)continue;
   if(!plan.manifest||plan.manifest.length>4000)throw Error('Effect plan is unverified or too large');
   this.gateway.transact({issuer,sequence,body:{intent:true,lifeSequence:record.lifeSequence},now},draft=>{
    const current=validate(draft.data<CombatEffectRecord>(record.key)!),currentLife=draft.data<{sequence:number;dead:boolean}>(`combat:life:${owner}`);
    if(current.status!=='PENDING'||currentLife?.sequence!==record.lifeSequence||currentLife.dead)throw Error('Effect life or state changed');
    draft.account(owner);current.status='INTENT';current.manifest=plan.manifest;draft.state(current.key,current);return {intent:true};
   });
   let outcome:'APPLIED'|'NO_EFFECT'|'AMBIGUOUS'='AMBIGUOUS';try{outcome=plan.execute();}catch{}
   this.gateway.transact({issuer,sequence:sequence+1,body:{outcome},now},draft=>{
    const current=validate(draft.data<CombatEffectRecord>(record.key)!);if(current.status!=='INTENT'||current.manifest!==plan.manifest)throw Error('Effect intent changed');
    current.status=outcome==='APPLIED'?'APPLIED':outcome==='NO_EFFECT'?'PENDING':'HELD';draft.state(current.key,current);return {status:current.status};
   });
  }
 }
}
