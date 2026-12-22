import {FinancialGateway,type FinancialDraft} from './financial_gateway.js';
import type {FinancialEntryCoordinator} from './engine.js';
import type {Ledger} from './ledger.js';
import {validatePublicHold} from './financial_state.js';
import {competitionWeek,eveningWindow} from './competitive_policy.js';
import {WeeklyCompetition,weekFromKey,type CompetitionWealthEntry} from './weekly_competition.js';
import {parseDateKey,utcEpochToChicagoCivil} from './lottery_schedule.js';
const STATE='evening:state',ACTIVITY='evening:activity';
export type EveningNoticeKind='HUNT_PAUSED'|'CENTER_INVITATION'|'WILDERNESS_PEACE'|'HUNT_RESUMED';
export interface EveningNotice {id:string;kind:EveningNoticeKind;dateKey:string;at:number;}
interface EveningState {
  version:1;dateKey:string;stage:0|1|2|3;activeWeek?:string;lastClosedWeek?:string;notices:EveningNotice[];
}
interface Activity {version:1;generation:number;observedAt:number;}
export interface EveningPort {
  now():number;
  /** Existing getVerifiedWealthRanking supplies this; no second wealth metric. */
  verifiedWealth():readonly CompetitionWealthEntry[];
}
function time(now:number):void {if(!Number.isSafeInteger(now)||now<0)throw Error('Invalid evening clock');}
function activity(value:Activity|undefined):Activity|undefined {
  if(value&&(value.version!==1||!Number.isSafeInteger(value.generation)||value.generation<1||!Number.isSafeInteger(value.observedAt)||value.observedAt<0))throw Error('Invalid evening commit witness');
  return value;
}
function state(value:EveningState|undefined,now:number):EveningState {
  const current=value??{version:1,dateKey:utcEpochToChicagoCivil(now).dateKey,stage:0,notices:[]};
  parseDateKey(current.dateKey);if(current.activeWeek)weekFromKey(current.activeWeek);if(current.lastClosedWeek)weekFromKey(current.lastClosedWeek);
  if(current.version!==1||![0,1,2,3].includes(current.stage)||!Array.isArray(current.notices)||current.notices.length>32||
    new Set(current.notices.map(n=>n.id)).size!==current.notices.length)throw Error('Invalid evening checkpoint');
  for(const notice of current.notices){parseDateKey(notice.dateKey);time(notice.at);if(!['HUNT_PAUSED','CENTER_INVITATION','WILDERNESS_PEACE','HUNT_RESUMED'].includes(notice.kind)||notice.id!==`${notice.dateKey}:${notice.kind}`)throw Error('Invalid evening notice');}
  return current;
}
/** One synchronous admission barrier shared by FinancialGateway and direct
 * engine mutations. It freezes standings only; payout owners run afterwards. */
export class EveningCoordinator<TItem=unknown> implements FinancialEntryCoordinator {
  private busy=false;
  private verifiedHeldDirectory=false;
  private activeEntryNow?:number;
  private readonly weekly:WeeklyCompetition<TItem>;
  private readonly uninstall:()=>void;
  constructor(readonly gateway:FinancialGateway<TItem>,private readonly port:EveningPort){
    this.weekly=new WeeklyCompetition(gateway);this.uninstall=gateway.engine.installFinancialCoordinator(this,()=>port.now());
  }
  dispose():void {this.uninstall();}
  /** Every committed root carries its own generation/time witness. An older
   * source writing without the guard cannot silently certify a missed cutoff. */
  beforeCommit(ledger:Ledger,now:number):void {
    if(!ledger.publicHolds.has('competition:launch'))return;
    let commitNow=this.activeEntryNow??now;
    time(commitNow);const previous=ledger.publicHolds.get(ACTIVITY),old=previous?.payload?activity(JSON.parse(previous.payload).data as Activity):undefined;
    if(previous&&(previous.kind!=='SERVICE_STATE'||previous.coins!==0||previous.status!=='HELD'||previous.ownerAccountId))throw Error('Evening commit witness identity changed');
    const eveningHold=ledger.publicHolds.get(STATE);
    const currentState=eveningHold?.payload?state(JSON.parse(eveningHold.payload).data as EveningState,commitNow):undefined;
    if(currentState?.activeWeek){
      const week=weekFromKey(currentState.activeWeek);
      if(commitNow>=week.cutoffAt&&old&&old.generation===ledger.generation&&old.observedAt>=week.startAt&&old.observedAt<week.cutoffAt){
        const safety=this.gateway.engine.getDepartureSafetyScope();
        if(safety&&safety.departedAt>=week.startAt&&safety.departedAt<week.cutoffAt&&safety.requestNow<=safety.departedAt+5000){
          commitNow=Math.max(old.observedAt,safety.departedAt);
        }else if(this.gateway.engine.shouldPreserveWitnessObservedAt()){
          commitNow=old.observedAt;
        }
      }
    }
    if(old&&commitNow<old.observedAt)throw Error('Evening clock regressed before commit');
    if(!previous&&ledger.publicHolds.size>=8192)throw Error('No capacity for the evening commit witness');
    const witness:Activity={version:1,generation:ledger.generation+1,observedAt:commitNow};
    ledger.publicHolds.set(ACTIVITY,validatePublicHold({holdId:ACTIVITY,kind:'SERVICE_STATE',coins:0,status:'HELD',
      revision:(previous?.revision??0)+1,createdAt:previous?.createdAt??commitNow,payload:JSON.stringify({version:1,data:witness})}));
  }
  private pendingPreCutoffDepartures(week:{startAt:number;cutoffAt:number},now:number):{canWait:boolean} {
    let hasPending=false,hasExpired=false;
    for(const id of this.gateway.engine.getLedger().publicHolds.keys()){
      if(!id.startsWith('combat:disconnect:'))continue;
      const departure=this.gateway.read<{counter?:object;departedAt?:number;phase?:string;safety?:{status?:string}}>(id);
      if(departure?.counter&&Number.isSafeInteger(departure.departedAt)&&departure.departedAt!>=week.startAt&&
        departure.departedAt!<week.cutoffAt&&departure.safety?.status==='PENDING'){
        hasPending=true;
        if((departure.phase!==undefined&&departure.phase!=='READY')||now>departure.departedAt!+5000)hasExpired=true;
      }
    }
    return {canWait:hasPending&&!hasExpired};
  }
  tick():void {this.gateway.engine.withFinancialScope(()=>this.advance(this.gateway.engine.financialNow(),false));}
  beforeEntry(now:number):boolean {return this.advance(now,true);}
  private advance(now:number,blockPendingSafety:boolean):boolean {
    if(this.busy)return false;
    time(now);const witness=activity(this.gateway.read<Activity>(ACTIVITY));
    if(witness&&now<witness.observedAt)throw Error('Evening clock regressed; admissions remain closed');
    if(!this.gateway.ready){
      const current=this.gateway.read<EveningState>(STATE);
      if(current?.activeWeek&&now>=weekFromKey(current.activeWeek).cutoffAt)throw Error('A due weekly cutoff must be reviewed after financial recovery; later transactions cannot change its standings');
      return false;
    }
    const launch=this.weekly.launch();if(!launch)return true;
    this.busy=true;this.activeEntryNow=now;
    try{
      let current=state(this.gateway.read<EveningState>(STATE),now);
      if(current.activeWeek&&now>=weekFromKey(current.activeWeek).cutoffAt){
        const week=weekFromKey(current.activeWeek);
        if(this.pendingPreCutoffDepartures(week,now).canWait){
          const safety=this.gateway.engine.getDepartureSafetyScope();
          const authorizedSafety=!!safety&&safety.departedAt>=week.startAt&&safety.departedAt<week.cutoffAt&&safety.requestNow<=safety.departedAt+5000;
          if(authorizedSafety)return true;
          if(blockPendingSafety)throw Error('A pre-cutoff hunter departure still needs its land-safety receipt before weekly cutoff can settle');
          return false;
        }
        const ledger=this.gateway.engine.getLedger();
        const verified=!!witness&&witness.generation===ledger.generation&&witness.observedAt>=week.startAt&&witness.observedAt<week.cutoffAt;
        this.closeWeek(current.activeWeek,now,verified?undefined:'Persisted pre-cutoff history cannot be verified. Review the paired historical snapshot; current balances cannot replace it.');
        current=state(this.gateway.read<EveningState>(STATE),now);
      }
      if(!this.verifiedHeldDirectory){
        this.weekly.reconcileHeldDirectory(now);
        this.verifiedHeldDirectory=true;
      }
      this.weekly.expireCharters(now);
      const window=eveningWindow(now),week=competitionWeek(now),next:EveningState={...current,notices:[...current.notices]};
      if(week.open&&now>=launch.firstWeekStartAt&&current.lastClosedWeek!==week.weekKey)next.activeWeek=week.weekKey;
      const stage:0|1|2|3=now>=window.cutoffAt?3:now>=window.warningAt?(current.dateKey===window.dateKey&&current.stage===2?2:1):0;
      if(window.dateKey<current.dateKey||(window.dateKey===current.dateKey&&stage<current.stage))throw Error('Evening stage clock regressed');
      if(window.dateKey!==current.dateKey||stage!==current.stage){
        const kind:EveningNoticeKind|undefined=stage===3?'WILDERNESS_PEACE':stage===1?'HUNT_PAUSED':current.stage===3?'HUNT_RESUMED':undefined;
        next.dateKey=window.dateKey;next.stage=stage;
        if(kind)next.notices.push({id:`${window.dateKey}:${kind}`,kind,dateKey:window.dateKey,at:now});
        // These are informational notices, not financial claims. Offline notices
        // older than the bounded window do not block settlement or trading.
        next.notices=next.notices.slice(-32);
      }
      if(JSON.stringify(next)!==JSON.stringify(current)||!this.gateway.read(STATE)){
        const issuer='evening_checkpoint';
        this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{date:next.dateKey,stage:next.stage,week:next.activeWeek??null},now},draft=>{
          draft.state(STATE,next);return {recorded:true};
        });
      }
    }finally{this.activeEntryNow=undefined;this.busy=false;}
    return true;
  }
  private closeWeek(weekKey:string,now:number,unverifiedReason?:string):void {
    const issuer=`weekly_cutoff:${weekKey}`,request={issuer,sequence:this.gateway.nextSequence(issuer),body:{weekKey},now};
    const close=(draft:FinancialDraft,reason?:string)=>{
      const result=reason?this.weekly.holdCutoff(draft,weekKey,now,reason):this.weekly.freezeCutoff(draft,weekKey,now,this.port.verifiedWealth());
      const checkpoint=state(draft.data<EveningState>(STATE),now);
      if(checkpoint.activeWeek!==weekKey)throw Error('Observed competition week changed before cutoff');
      delete checkpoint.activeWeek;checkpoint.lastClosedWeek=weekKey;draft.state(STATE,checkpoint);
      return {weekKey,status:result.status};
    };
    try{this.gateway.transact(request,draft=>close(draft,unverifiedReason));}
    catch(error){
      if(!this.gateway.ready)throw error;
      // A failed pure snapshot transition has published no partial roster or
      // awards. Preserve a review result instead of using incomplete rankings.
      this.gateway.transact(request,draft=>close(draft,`Cutoff snapshot unavailable: ${String(error).slice(0,250)}`));
    }
  }
  notices():readonly EveningNotice[] {return state(this.gateway.read<EveningState>(STATE),this.port.now()).notices;}
  acknowledgeNotices(ids:readonly string[],now:number):void {
    time(now);if(!Array.isArray(ids)||ids.length>8||ids.some(id=>typeof id!=='string'))throw Error('Acknowledge at most eight evening notices');
    const issuer='evening_notices';
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{ids},now},draft=>{
      const current=state(draft.data<EveningState>(STATE),now);current.notices=current.notices.filter(n=>!ids.includes(n.id));draft.state(STATE,current);return {acknowledged:true};
    });
  }
}
