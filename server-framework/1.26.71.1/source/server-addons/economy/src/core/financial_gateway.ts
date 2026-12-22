import type {CollectedSource} from './weekly_fees.js';
import type { EconomyEngine } from './engine.js';
import type { AccountRecord, StallRecord, LotRecord } from './types.js';
import { checkedCoins, checkedCoinSum, jsonBytes, validateMonetaryState, validatePublicHold,
  type MonetaryState, type PublicHoldKind, type PublicHoldRecord } from './financial_state.js';
import { routeCollectedFee } from './fee_router.js';
import { PublicHolds } from './public_holds.js';

const clone=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
function identity(value:string):string {
  if(typeof value!=='string'||!value||value.length>240||!/^[-a-zA-Z0-9_:./]+$/.test(value))throw new Error('Invalid financial identity');
  return value;
}
export const ROYAL_FREE_HOLD='royal:free';
export interface FinancialRequest { readonly issuer:string; readonly sequence:number; readonly body:Record<string,unknown>; readonly now:number;
  readonly nativeDeathCapture?:{readonly victim:string;readonly lifeSequence:number};
  readonly combatLogRecovery?:{readonly accountId:string;readonly consequenceId:string;readonly lifeSequence:number};
  readonly departureSafety?:{readonly accountId:string;readonly consequenceId:string;readonly requestId:string}; }
interface Cursor { lastSequence:number; receipts:Array<{sequence:number;body:string;result:unknown}>; }
export interface PaymentResult { readonly paidCoins:number; readonly pendingCoins:number; readonly claimId?:string; }

/** Draft-only operations. No native items, timers, callbacks or independent persistence. */
export class FinancialDraft {
  readonly stalls:Map<string,StallRecord>;
  readonly lots:Map<string,LotRecord>;
  readonly accounts:Map<string,AccountRecord>;
  readonly holds:PublicHolds;
  readonly monetary:MonetaryState;
  constructor(private readonly engine:EconomyEngine<unknown>,readonly now:number,private readonly recoveryAccount?:string) {
    const ledger=engine.getLedger();
    this.lots=new Map([...ledger.lots].map(([key,value])=>[key,clone(value)]));
    this.stalls=new Map([...ledger.stalls].map(([key,value])=>[key,clone(value)]));
    this.accounts=new Map([...ledger.accounts].map(([key,value])=>[key,clone(value)]));
    this.holds=new PublicHolds([...ledger.publicHolds].map(([key,value])=>[key,clone(value)]));
    this.monetary=clone(ledger.monetary);
  }
  account(accountId:string):AccountRecord {
    identity(accountId);
    if(this.engine.isAccountFenced(accountId)&&accountId!==this.recoveryAccount)throw new Error('Account is fenced');
    const account=this.accounts.get(accountId);if(!account)throw new Error('Account not registered');return account;
  }
  debit(accountId:string,coins:number,expectedRevision?:number):void {
    checkedCoins(coins,'debit');const account=this.account(accountId);
    if(expectedRevision!==undefined&&account.revision!==expectedRevision)throw new Error('Stale account revision');
    if(account.coins<coins)throw new Error('Insufficient available coins');account.coins-=coins;
  }
  hold(holdId:string):PublicHoldRecord|undefined { return this.holds.get(identity(holdId)); }
  data<T>(holdId:string):T|undefined {
    const hold=this.hold(holdId);return hold?.payload?clone(JSON.parse(hold.payload).data as T):undefined;
  }
  put(holdId:string,kind:PublicHoldKind,coins:number,data?:object,ownerAccountId?:string,status:'HELD'|'SETTLED'='HELD'):PublicHoldRecord {
    identity(holdId);checkedCoins(coins,'hold');const old=this.holds.get(holdId);
    if(!old&&this.holds.size>=8192)throw new Error('Financial service record capacity reached; operator review required');
    if(old&&(old.kind!==kind||old.ownerAccountId!==ownerAccountId))throw new Error('Hold identity/ownership changed');
    if(old?.status==='SETTLED')throw new Error('Settled hold cannot be reopened');
    if(status==='SETTLED'&&coins!==0)throw new Error('Settled hold cannot hold coins');
    const hold=validatePublicHold({holdId,kind,coins,status,ownerAccountId,operationId:old?.operationId,
      revision:(old?.revision??0)+1,createdAt:old?.createdAt??this.now,
      ...(data!==undefined?{payload:JSON.stringify({version:1,data})}:old?.payload?{payload:old.payload}:{})});
    this.monetary.publicHeldCoins=checkedCoinSum([this.monetary.publicHeldCoins-(old?.status==='HELD'?old.coins:0),status==='HELD'?coins:0],'public hold total');
    this.holds.set(holdId,hold);return hold;
  }
  state(holdId:string,data:object):void { this.put(holdId,'SERVICE_STATE',0,data); }
  removeEmpty(holdId:string):void {
    const hold=this.hold(holdId);if(hold?.coins)throw new Error('Cannot delete funded liability');
    this.holds.delete(holdId);
  }
  reduce(holdId:string,coins:number):void {
    checkedCoins(coins,'hold debit');const hold=this.hold(holdId);
    if(!hold||hold.status!=='HELD'||hold.coins<coins)throw new Error('Insufficient protected funding');
    hold.coins-=coins;hold.revision++;this.monetary.publicHeldCoins-=coins;
  }
  move(from:string,to:string,kind:PublicHoldKind,coins:number,ownerAccountId?:string):void {
    if(from===to)throw new Error('Hold transfer must have distinct identities');
    this.reduce(from,coins);this.put(to,kind,(this.hold(to)?.coins??0)+coins,undefined,ownerAccountId);
  }
  pay(from:string,accountId:string,coins:number,claimId:string):PaymentResult {
    checkedCoins(coins,'award');if(!coins)return {paidCoins:0,pendingCoins:0};
    this.reduce(from,coins);
    const account=this.accounts.get(identity(accountId));
    if(account&&!this.engine.isAccountFenced(accountId)&&
      checkedCoinSum([account.coins,account.pendingCoins,coins],'recipient balance')<=this.engine.getConfig().maxBalanceCoins) {
      account.coins+=coins;return {paidCoins:coins,pendingCoins:0};
    }
    if(this.hold(claimId))throw new Error('Duplicate protected claim identity');
    this.put(claimId,'PROTECTED_REFUND',coins,{kind:'ACCOUNT_PAYMENT',accountId},accountId);
    return {paidCoins:0,pendingCoins:coins,claimId};
  }
  routeFee(coins:number,source:CollectedSource,when=this.now):void {
    routeCollectedFee({monetary:this.monetary,publicHolds:this.holds},coins,when,source);
  }
  validate(reserveDiamonds:number):void {
    validateMonetaryState(this.monetary);
    let circulating=0;
    for(const account of this.accounts.values()) {
      const wealth=checkedCoinSum([account.coins,account.pendingCoins],'account wealth');
      if(wealth>this.engine.getConfig().maxBalanceCoins)throw new Error('Account cap exceeded');
      circulating=checkedCoinSum([circulating,wealth],'circulating');
    }
    const held=checkedCoinSum([...this.holds.values()].map(h=>{validatePublicHold(h);return h.status==='HELD'?h.coins:0;}),'holds');
    if(held!==this.monetary.publicHeldCoins)throw new Error('Protected hold mismatch');
    if(checkedCoinSum([circulating,...Object.values(this.monetary)],'global conservation')!==10*reserveDiamonds)throw new Error('Unbacked financial transition');
  }
}

/** Uses the existing engine root/failure fence. Bounded receipts plus monotonic
 * per-issuer cursors reject ancient replay even after its detailed receipt retires. */
export class FinancialGateway<TItem=unknown> {
  private busy=false;
  private capturingEntryReady=false;
  private capturedEntryReady?:{result:boolean;generation:number;frozen:boolean;fencedCount:number;corrupted:boolean};
  constructor(readonly engine:EconomyEngine<TItem>) {}
  private consumeCapturedEntryReady(){
    const captured=this.capturedEntryReady;
    this.capturedEntryReady=undefined;
    return captured;
  }
  get ready():boolean {
    const d=this.engine.getDiagnostics();
    const result=this.engine.getConfig().storageBackend==='cow'&&!this.engine.isFrozen()&&
      this.engine.getFencedOpIds().length===0&&d.healthy&&d.invariantHolds&&d.discrepancyCoins===0;
    if(this.capturingEntryReady){
      const ledger=this.engine.getLedger();
      this.capturedEntryReady={result,generation:ledger.generation,frozen:this.engine.isFrozen(),
        fencedCount:this.engine.getFencedOpIds().length,corrupted:ledger.corrupted};
    }
    return result;
  }
  read<T>(holdId:string):T|undefined {
    const hold=this.engine.getLedger().publicHolds.get(identity(holdId));
    if(!hold)return undefined;validatePublicHold(hold);
    return hold.payload?clone(JSON.parse(hold.payload).data as T):undefined;
  }
  nextSequence(issuer:string):number { return checkedCoinSum([this.cursor(issuer).lastSequence,1],'request sequence'); }
  private cursor(issuer:string):Cursor {
    const cursor=this.read<Cursor>(`service:cursor:${identity(issuer)}`)??{lastSequence:0,receipts:[]};
    checkedCoins(cursor.lastSequence,'last request');
    if(!Array.isArray(cursor.receipts)||cursor.receipts.length>8||cursor.receipts.some(r=>
      !Number.isSafeInteger(r.sequence)||r.sequence<1||r.sequence>cursor.lastSequence||typeof r.body!=='string')||
      new Set(cursor.receipts.map(r=>r.sequence)).size!==cursor.receipts.length)throw new Error('Corrupt financial replay cursor');
    return cursor;
  }
  transact<T>(request:FinancialRequest,transition:(draft:FinancialDraft)=>T):Readonly<T> {
    if(request.nativeDeathCapture){
      const capture=request.nativeDeathCapture;
      if(request.issuer!==`death_capture:${capture.victim}`||request.body.life!==capture.lifeSequence||!Number.isSafeInteger(capture.lifeSequence)||capture.lifeSequence<1)throw Error('Native capture admission requires its exact death/life issuer');
      return this.engine.withNativeDeathCaptureTime(request.now,()=>this.performTransaction(request,transition));
    }
    if(request.departureSafety){
      const auth=request.departureSafety;
      if(request.issuer!==`disconnect_safety:${auth.accountId}`||request.body.consequenceId!==auth.consequenceId){
        throw Error('Departure safety acknowledgement does not match its issuer');
      }
      const record=this.read<{version:number;accountId:string;consequenceId:string;phase:string;departedAt:number;safety?:{requestId:string;status:string}}>(`combat:disconnect:${auth.accountId}`);
      if(record?.version===1&&record.accountId===auth.accountId&&record.consequenceId===auth.consequenceId&&
        record.phase==='READY'&&record.safety?.status==='PENDING'&&record.safety.requestId===auth.requestId&&
        Number.isSafeInteger(record.departedAt)&&request.now>=record.departedAt&&request.now<=record.departedAt+5000){
        return this.engine.withDepartureSafetyScope({accountId:auth.accountId,departedAt:record.departedAt,requestNow:request.now},
          ()=>this.performTransaction(request,transition));
      }
    }
    return this.performTransaction(request,transition);
  }
  private performTransaction<T>(request:FinancialRequest,transition:(draft:FinancialDraft)=>T):Readonly<T> {
    identity(request.issuer);checkedCoins(request.sequence,'request sequence');checkedCoins(request.now,'commit date');
    if(!request.sequence)throw new Error('Request sequence must be positive');
    if(this.busy)throw new Error('Financial gateway unavailable or busy');
    // The coordinator uses the actual shared clock, not an old saved death's
    // request timestamp. Cutoff snapshots precede delayed wallet payments.
    return this.engine.withFinancialScope(()=>{
    this.capturedEntryReady=undefined;
    this.capturingEntryReady=true;
    let reusable:boolean;
    try{reusable=this.engine.enterFinancial();}finally{this.capturingEntryReady=false;}
    const captured=this.consumeCapturedEntryReady();
    const currentLedger=this.engine.getLedger();
    const entryReady=reusable&&captured&&captured.generation===currentLedger.generation&&captured.frozen===this.engine.isFrozen()&&
      captured.fencedCount===this.engine.getFencedOpIds().length&&captured.corrupted===currentLedger.corrupted&&!this.busy
      ?captured.result:this.ready;
    if(!entryReady)throw new Error('Financial gateway unavailable or busy');
    const body=JSON.stringify(request.body);if(jsonBytes(body)>512)throw new Error('Request identity exceeds bound');
    const cursor=this.cursor(request.issuer);
    if(request.sequence<=cursor.lastSequence) {
      const receipt=cursor.receipts.find(r=>r.sequence===request.sequence);
      if(!receipt)throw new Error('Old request already retired; do not replay');
      if(receipt.body!==body)throw new Error('Request identity reused with different arguments');
      return Object.freeze(clone(receipt.result as T));
    }
    if(request.sequence!==cursor.lastSequence+1)throw new Error('Request sequence gap');
    let recoveryAccount:string|undefined;
    if(request.combatLogRecovery){
      const authorization=request.combatLogRecovery,record=this.read<{version:number;accountId:string;consequenceId:string;lifeSequence:number;phase:string;executionEntityId?:string}>(`combat:disconnect:${authorization.accountId}`);
      const death=this.read<{victim:string;lifeSequence:number;serverVerified:boolean;wilderness:boolean}>(`combat:pending_death:${authorization.accountId}`);
      if(request.issuer!==`death:${authorization.accountId}`||request.sequence!==authorization.lifeSequence||
        record?.version!==1||record.accountId!==authorization.accountId||record.consequenceId!==authorization.consequenceId||record.lifeSequence!==authorization.lifeSequence||!record.executionEntityId||
        !['EXECUTING','DEATH_CONFIRMED','HELD'].includes(record.phase)||death?.victim!==authorization.accountId||
        death.lifeSequence!==authorization.lifeSequence||death.serverVerified!==true||death.wilderness!==true)throw Error('Combat-log recovery transaction is not authorized by a verified pending death');
      recoveryAccount=authorization.accountId;
    }
    this.busy=true;
    try {
      const ledger=this.engine.getLedger(),generation=ledger.generation;
      const draft=new FinancialDraft(this.engine as unknown as EconomyEngine<unknown>,request.now,recoveryAccount);
      const result=transition(draft);
      if(result&&typeof result==='object'&&'then' in result)throw new Error('Financial transitions must be synchronous');
      const encoded=JSON.stringify(result);
      if(encoded===undefined||jsonBytes(encoded)>1600)throw new Error('Receipt must be bounded JSON');
      const stored=clone(result);
      if(request.nativeDeathCapture){
        if([...draft.accounts].some(([id,account])=>JSON.stringify(account)!==JSON.stringify(ledger.accounts.get(id)))||draft.accounts.size!==ledger.accounts.size||
          JSON.stringify([...draft.stalls])!==JSON.stringify([...ledger.stalls])||JSON.stringify([...draft.lots])!==JSON.stringify([...ledger.lots])||
          Object.keys(draft.monetary).some(key=>key!=='publicHeldCoins'&&draft.monetary[key as keyof MonetaryState]!==ledger.monetary[key as keyof MonetaryState]))throw Error('Native death capture cannot pay wallets, change goods or change request ownership before cutoff');
      }
      draft.state(`service:cursor:${request.issuer}`,{lastSequence:request.sequence,
        receipts:[...cursor.receipts,{sequence:request.sequence,body,result:stored}].slice(-8)} satisfies Cursor);
      if(ledger.generation!==generation||!this.ready)throw new Error('Financial generation changed during transition');
      for(const [key,account] of draft.accounts) {
        const old=ledger.accounts.get(key)!;
        if(JSON.stringify(account)!==JSON.stringify(old)){account.revision=old.revision+1;account.updatedAt=request.now;}
      }
      draft.validate(ledger.reserveDiamonds);
      ledger.accounts=new Map([...draft.accounts].map(([key,value])=>[key,clone(value)]));
      ledger.publicHolds=new PublicHolds([...draft.holds].map(([key,value])=>[key,clone(value)]));
      ledger.monetary=clone(draft.monetary);
      ledger.lots=new Map([...draft.lots].map(([key,value])=>[key,clone(value)]));
      ledger.stalls=new Map([...draft.stalls].map(([key,value])=>[key,clone(value)]));
      this.engine.commit();
      return Object.freeze(clone(stored));
    } finally { this.busy=false; }
    });
  }
  retryClaims(accountId:string,now:number):PaymentResult {
    if(![...this.engine.getLedger().publicHolds.values()].some(h=>h.kind==='PROTECTED_REFUND'&&h.ownerAccountId===accountId&&h.coins))
      return {paidCoins:0,pendingCoins:0};
    const issuer=`claim:${identity(accountId)}`;
    return this.transact({issuer,sequence:this.nextSequence(issuer),body:{accountId},now},draft=>{
      let paid=0;const account=draft.account(accountId);
      for(const hold of draft.holds.values()) {
        if(hold.kind!=='PROTECTED_REFUND'||hold.ownerAccountId!==accountId||!hold.coins)continue;
        const room=this.engine.getConfig().maxBalanceCoins-account.coins-account.pendingCoins;
        const amount=Math.min(room,hold.coins);if(!amount)break;
        draft.reduce(hold.holdId,amount);account.coins+=amount;paid+=amount;
      }
      return {paidCoins:paid,pendingCoins:[...draft.holds.values()].filter(h=>h.kind==='PROTECTED_REFUND'&&h.ownerAccountId===accountId).reduce((sum,h)=>sum+h.coins,0)};
    });
  }
}
