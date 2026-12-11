import {ScriptEventSource,system} from '@minecraft/server';
import {computeCutoffEvidenceDigest,type HeldWeekRecoveryEvidence} from '../core/weekly_competition.js';
import type {HeldStandingsEvidenceProvider} from './teams_ui.js';

const EVENT_ID='economy:held_standings_evidence';
const MAX_PARTS=512;
const MAX_PART_LENGTH=650;
const TRANSFER_MS=5*60_000;
const MAX_EVIDENCE_WEEKS=8;

type Transfer={
  digest:string;manifest:string;weekKey:string;total:number;parts:string[];until:number;
};

function digest(evidence:HeldWeekRecoveryEvidence):string {
  const {evidenceDigest:_,...witness}=evidence.witness;
  return computeCutoffEvidenceDigest({...evidence,witness});
}

/** Trusted host console transport for read-only, verified stopped-backup evidence.
 * Only the operator menu can preview and confirm a ledger recovery. */
export class HostStandingsEvidence implements HeldStandingsEvidenceProvider {
  private transfer:Transfer|undefined;
  private readonly loaded=new Map<string,HeldWeekRecoveryEvidence>();

  accept(event:{id:string;sourceType:ScriptEventSource;sourceEntity?:unknown;sourceBlock?:unknown;message:string},now:number):boolean {
    if(event.id!==EVENT_ID||event.sourceType!==ScriptEventSource.Server||event.sourceEntity||event.sourceBlock)return false;
    if(event.message.length>1750)throw Error('Held standings packet is too long');
    const part=JSON.parse(event.message);
    if(part?.version!==1||typeof part.week!=='string'||!/^\d{4}-\d\d-\d\d$/.test(part.week)||
      typeof part.digest!=='string'||!/^[a-f0-9]{64}$/.test(part.digest)||
      typeof part.manifest!=='string'||!/^[a-f0-9]{64}$/.test(part.manifest)||
      !Number.isSafeInteger(part.total)||part.total<1||part.total>MAX_PARTS||
      !Number.isSafeInteger(part.index)||part.index<0||part.index>=part.total||
      typeof part.part!=='string'||part.part.length===0||part.part.length>MAX_PART_LENGTH){
      throw Error('Invalid held standings packet');
    }
    if(this.transfer&&now>=this.transfer.until)this.transfer=undefined;
    if(part.index===0&&(!this.transfer||this.transfer.digest!==part.digest)){
      this.transfer={digest:part.digest,manifest:part.manifest,weekKey:part.week,total:part.total,until:now+TRANSFER_MS,parts:[]};
    }
    const t=this.transfer;
    if(!t||t.weekKey!==part.week||t.manifest!==part.manifest||t.digest!==part.digest||t.total!==part.total||
      t.parts.length!==part.index)throw Error('Held standings packet is out of sequence or differs from its transfer');
    t.parts.push(part.part);
    if(t.parts.length<t.total)return false;
    this.transfer=undefined;
    const evidence=JSON.parse(t.parts.join('')) as HeldWeekRecoveryEvidence;
    if(evidence?.version!==1||evidence.weekKey!==t.weekKey||evidence.witness?.sourceId!==`backup_${t.manifest}`||
      evidence.witness.evidenceDigest!==t.digest||digest(evidence)!==t.digest)throw Error('Held standings backup or evidence digest differs');
    if(!this.loaded.has(t.weekKey)&&this.loaded.size>=MAX_EVIDENCE_WEEKS)throw Error('Held standings evidence cache is full; restart before importing further weeks');
    this.loaded.set(t.weekKey,evidence);
    return true;
  }

  loadPairedCutoffEvidence(weekKey:string):HeldWeekRecoveryEvidence|undefined {
    const saved=this.loaded.get(weekKey);
    return saved&&JSON.parse(JSON.stringify(saved));
  }

  verifyCutoffEvidence(evidence:HeldWeekRecoveryEvidence):{verified:true}|{verified:false;reason:string} {
    const saved=this.loaded.get(evidence.weekKey);
    return saved&&saved.witness.sourceId===evidence.witness.sourceId&&saved.witness.evidenceDigest===evidence.witness.evidenceDigest&&
      digest(evidence)===saved.witness.evidenceDigest?{verified:true}:{verified:false,reason:'Verified backup evidence changed or was never imported'};
  }

  install():()=>void {
    const signal=system.afterEvents.scriptEventReceive;
    if(!signal?.subscribe)return ()=>{};
    const callback=signal.subscribe(event=>{
      try{
        if(this.accept(event,Date.now()))console.log('[Held standings] Verified backup evidence loaded. Operator review is available.');
      }catch(error){console.warn(`[Held standings] ${String(error)}`);}
    });
    return ()=>signal.unsubscribe(callback);
  }
}
