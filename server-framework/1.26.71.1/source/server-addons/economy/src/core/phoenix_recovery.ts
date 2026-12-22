import {FinancialGateway} from './financial_gateway.js';
import type {CombatProfile} from './combat_services.js';
export interface PhoenixLease {owner:string;id:number;lifeSequence:number;ascensions:number;boot:string;status:'ARMED'|'CONSUMED'|'HELD';spentReason?:'USED'|'UNCERTAIN_RESTART';changedAt?:number;}
const key=(owner:string)=>`combat:phoenix:${owner}`;
function valid(value:PhoenixLease,owner:string):PhoenixLease {
 if(!value||value.owner!==owner||!Number.isSafeInteger(value.id)||value.id<1||!Number.isSafeInteger(value.lifeSequence)||value.lifeSequence<1||!Number.isSafeInteger(value.ascensions)||value.ascensions<0||!value.boot||!['ARMED','CONSUMED','HELD'].includes(value.status)||value.spentReason!==undefined&&!['USED','UNCERTAIN_RESTART'].includes(value.spentReason))throw Error('Invalid Phoenix recovery state');
 if(value.changedAt!==undefined&&(!Number.isSafeInteger(value.changedAt)||value.changedAt<0))throw Error('Invalid Phoenix recovery time');return value;
}
/** Arm in writable execution before fatal-hit admission. An interrupted server
 * cannot prove whether an armed charge intercepted a hit, so old-boot leases are
 * treated as spent by the user-approved recovery policy, never rearmed. */
export class PhoenixRecovery {
 constructor(readonly gateway:FinancialGateway,readonly boot:string){if(!boot)throw Error('Phoenix session required');}
 current(owner:string):PhoenixLease|undefined {const value=this.gateway.read<PhoenixLease>(key(owner));return value?valid(value,owner):undefined;}
 arm(owner:string,now:number):PhoenixLease|undefined {
  const profile=this.gateway.read<CombatProfile>(`combat:profile:${owner}`),life=this.gateway.read<{sequence:number;dead:boolean}>(`combat:life:${owner}`);
  if(!profile||profile.arenaMatch||profile.streak.currentStreak<7||!profile.streak.phoenixAvailable||profile.streak.phoenixConsumedThisStreak||!life||life.dead)return;
  const existing=this.current(owner);
  if(existing?.lifeSequence===life.sequence&&existing.ascensions===profile.streak.totalAscensions&&existing.status==='ARMED'&&existing.boot===this.boot)return existing;
  const issuer=`phoenix_arm:${owner}`;
  return this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{life:life.sequence,boot:this.boot},now},draft=>{
   draft.account(owner);const p=draft.data<CombatProfile>(`combat:profile:${owner}`),l=draft.data<{sequence:number;dead:boolean}>(`combat:life:${owner}`);
   if(!p||p.arenaMatch||p.streak.currentStreak<7||!p.streak.phoenixAvailable||p.streak.phoenixConsumedThisStreak||!l||l.dead||l.sequence!==life.sequence)throw Error('Phoenix eligibility changed');
   const previous=draft.data<PhoenixLease>(key(owner));if(previous)valid(previous,owner);
   const lease:PhoenixLease=previous?.lifeSequence===life.sequence&&previous.ascensions===p.streak.totalAscensions&&(previous.status==='CONSUMED'||previous.status==='HELD'||previous.status==='ARMED'&&previous.boot!==this.boot)?{...previous,status:'CONSUMED',spentReason:previous.spentReason??'UNCERTAIN_RESTART',changedAt:now}:
    {owner,id:(previous?.id??0)+1,lifeSequence:l.sequence,ascensions:p.streak.totalAscensions,boot:this.boot,status:'ARMED',changedAt:now};
   if(lease.status==='CONSUMED'){p.streak={...p.streak,phoenixAvailable:false,phoenixConsumedThisStreak:true};draft.state(`combat:profile:${owner}`,p);}
   draft.state(key(owner),lease);return lease;
  });
 }
 authorized(owner:string):boolean {
  const lease=this.current(owner),life=this.gateway.read<{sequence:number;dead:boolean}>(`combat:life:${owner}`),p=this.gateway.read<CombatProfile>(`combat:profile:${owner}`);
  return !!lease&&lease.status==='ARMED'&&lease.boot===this.boot&&life?.sequence===lease.lifeSequence&&!life.dead&&!!p&&!p.arenaMatch&&p.streak.totalAscensions===lease.ascensions&&p.streak.currentStreak>=7&&p.streak.phoenixAvailable&&!p.streak.phoenixConsumedThisStreak;
 }
 consume(owner:string,id:number,now:number):void {
  const previous=this.current(owner);if(previous?.status==='CONSUMED'&&previous.id===id)return;
  const issuer=`phoenix_use:${owner}`;
  this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{id,boot:this.boot},now},draft=>{
   draft.account(owner);const lease=valid(draft.data<PhoenixLease>(key(owner))!,owner),p=draft.data<CombatProfile>(`combat:profile:${owner}`),life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${owner}`);
   if(lease.id!==id||lease.boot!==this.boot||lease.status!=='ARMED'||!p||p.arenaMatch||!life||life.dead||life.sequence!==lease.lifeSequence||p.streak.totalAscensions!==lease.ascensions||!p.streak.phoenixAvailable||p.streak.phoenixConsumedThisStreak)throw Error('Phoenix use is not authorized');
   p.streak={...p.streak,phoenixAvailable:false,phoenixConsumedThisStreak:true};lease.status='CONSUMED';lease.spentReason='USED';lease.changedAt=now;
   draft.state(`combat:profile:${owner}`,p);draft.state(key(owner),lease);return {consumed:true};
  });
 }
}
