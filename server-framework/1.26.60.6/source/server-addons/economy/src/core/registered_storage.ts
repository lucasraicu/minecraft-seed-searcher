/** Real stock stays in native containers; this journal stores ownership and evidence only. */
import { EscrowCapacityError, type EscrowPort, type StoragePort,type NativeEscrowDeliveryPlan } from './ports.js';
import { utf8ByteLength,computeChecksum } from './storage.js';
export interface StorageUnit { readonly unitId: string; readonly stallId: string; }
export interface StockContainer<T> { readonly size: number; getItem(slot: number): T | undefined; setItem(slot: number, item?: T): void; moveItem?(fromSlot:number,toSlot:number,target:any):void; transferItem?(fromSlot:number,target:any):T|undefined; }
type Phase = 'RESERVED' | 'WRITE_INTENT' | 'STORED' | 'TAKE_INTENT' | 'WITHDRAWN';
export interface StockLoanEvidence {id:string;bufferKey:string;phase:'BORROWING'|'BORROWED'|'RETURNING';original:string;remainder:string|null;unit:string;}
export interface StockLoanItemPort<T>{amount(item:T):number;withAmount(item:T,count:number):T;identity(item:T):string;}
interface SlotRecord { key: string; slot: number; phase: Phase; fingerprint?: string; role?:'DISPLAY'; beforeFingerprint?:string;loan?:StockLoanEvidence; }
interface UnitJournal { version: 1; bankId: string; unitId: string; records: SlotRecord[]; }

export class RegisteredStorage<T> implements EscrowPort<T> {
  private readonly journals = new Map<string, UnitJournal>();
  private readonly bindings = new Map<string, {unit: StorageUnit; record: SlotRecord}>();
  private loaded = false;
  private failed = false;
  constructor(private readonly store: StoragePort, private readonly bankId: string,
    private readonly units: readonly StorageUnit[], private readonly container: (unit: StorageUnit) => StockContainer<T>,
    private readonly clone: (item:T)=>T, private readonly fingerprint: (item:T)=>string) {
    if (!bankId || ![60,120].includes(units.length) || new Set(units.map(u=>u.unitId)).size!==units.length) throw new Error('Bank requires three unique market units per declared20or40stalls');
    const counts=new Map<string,number>();
    for(const u of units) { if(!u.stallId || !u.unitId) throw new Error('Missing storage identity'); counts.set(u.stallId,(counts.get(u.stallId)??0)+1); }
    if(counts.size!==units.length/3 || ![20,40].includes(counts.size) || [...counts.values()].some(n=>n!==3)) throw new Error('Bank requires three units per each declared20or40stalls');
  }
  private journalKey(unit: StorageUnit): string { return `stock_${this.bankId}_${unit.unitId}`; }
  private load(): void {
    if(this.failed) throw new Error('Stock journal held after persistence failure');
    if(this.loaded)return;
    // Publish the cache only after all 60 journals validate. A retry after a
    // failed read must not inherit bindings from a partially loaded generation.
    const journals = new Map<string, UnitJournal>();
    const bindings = new Map<string, {unit: StorageUnit; record: SlotRecord}>();
    const keys=new Set<string>();
    for(const unit of this.units) {
      const raw=this.store.loadShard(this.journalKey(unit));
      if(raw!==null && utf8ByteLength(raw)>30000)throw new Error('Stock unit journal exceeds byte limit');
      const journal:UnitJournal=raw===null ? {version:1,bankId:this.bankId,unitId:unit.unitId,records:[]} : JSON.parse(raw);
      if(!journal || journal.version!==1 || journal.bankId!==this.bankId || journal.unitId!==unit.unitId || !Array.isArray(journal.records) || journal.records.length>54) throw new Error('Invalid stock journal identity');
      const slots=new Set<number>();
      for(const r of journal.records) {
        if(!r || typeof r.key!=='string' || !r.key || keys.has(r.key) || !Number.isInteger(r.slot) || r.slot<0 || r.slot>=54 || slots.has(r.slot) || !['RESERVED','WRITE_INTENT','STORED','TAKE_INTENT','WITHDRAWN'].includes(r.phase)||r.role!==undefined&&r.role!=='DISPLAY') throw new Error('Invalid or duplicate stock binding');
        if(r.role==='DISPLAY'&&!Array.from({length:6},(_,i)=>`display:${unit.stallId}:buffer:${i}`).includes(r.key))throw Error('Display slot is outside the six owned market buffers');
        if(r.beforeFingerprint!==undefined&&(r.role!=='DISPLAY'||r.phase!=='WRITE_INTENT'||typeof r.beforeFingerprint!=='string'))throw Error('Invalid display metadata intent evidence');
        if(['WRITE_INTENT','STORED','TAKE_INTENT'].includes(r.phase) && typeof r.fingerprint!=='string') throw new Error('Stock evidence missing');
        if(r.loan&&(r.role==='DISPLAY'||typeof r.loan.id!=='string'||!r.loan.id||!['BORROWING','BORROWED','RETURNING'].includes(r.loan.phase)||typeof r.loan.original!=='string'||typeof r.loan.unit!=='string'||r.loan.remainder!==null&&typeof r.loan.remainder!=='string'||!Array.from({length:6},(_,i)=>`display:${unit.stallId}:buffer:${i}`).includes(r.loan.bufferKey)))throw Error('Invalid stock display loan evidence');
        keys.add(r.key);slots.add(r.slot);bindings.set(r.key,{unit,record:r});
      }
      journals.set(unit.unitId,journal);
    }
    for(const [id,journal] of journals)this.journals.set(id,journal);
    for(const [key,binding] of bindings)this.bindings.set(key,binding);
    this.loaded=true;
  }
  private save(unit: StorageUnit): void {
    try {
      const raw=JSON.stringify(this.journals.get(unit.unitId));
      if(utf8ByteLength(raw)>30000)throw new Error('Stock unit journal exceeds byte limit');
      this.store.saveShard(this.journalKey(unit),raw);
      if(this.store.loadShard(this.journalKey(unit))!==raw)throw new Error('Stock journal read-back mismatch');
    } catch(error) { this.failed=true;throw error; }
  }
  private getContainer(unit: StorageUnit): StockContainer<T> {
    const result=this.container(unit);
    if(result.size!==54)throw new Error('Storage pair must expose one joined 54-slot container');
    return result;
  }
  private binding(key:string) {
    this.load();const value=this.bindings.get(key);
    if(!value)throw new Error(`Missing stock reservation ${key}`);
    return value;
  }
  reserve(key:string, stallId:string):void {
    if(!key || typeof key!=='string')throw new Error('Missing stock reservation key');
    if(key.startsWith('display:'))throw Error('Display buffers require their six-slot reservation');
    this.load();if(this.bindings.has(key))throw new Error('Duplicate stock reservation');
    const units=this.units.filter(u=>u.stallId===stallId);
    if(units.length!==3)throw new Error('Unknown stall storage domain');
    for(const unit of units) {
      const journal=this.journals.get(unit.unitId)!;const c=this.getContainer(unit);
      const reserved=new Set(journal.records.map(r=>r.slot));
      for(let slot=0;slot<54;slot++) {
        if(reserved.has(slot) || c.getItem(slot)!==undefined)continue;
        const record:SlotRecord={key,slot,phase:'RESERVED'};
        journal.records.push(record);this.save(unit);this.bindings.set(key,{unit,record});return;
      }
    }
    throw new EscrowCapacityError();
  }
  /** Six addresses inside the same three54-slot market units. Request chests
   * and other stalls are never eligible, and existing stock is never evicted. */
  reserveDisplayBuffers(stallId:string,count:1|6=6):readonly string[]{
    if(count!==1&&count!==6)throw Error('Display custody reserves one temporary or six pool addresses');
    this.load();const keys=Array.from({length:count},(_,i)=>`display:${stallId}:buffer:${i}`),units=this.units.filter(u=>u.stallId===stallId);
    if(units.length!==3)throw Error('Unknown display storage domain');
    for(const key of keys){const existing=this.bindings.get(key);if(existing&&(existing.unit.stallId!==stallId||existing.record.role!=='DISPLAY'))throw Error('Display buffer ownership changed');}
    const missing=keys.filter(key=>!this.bindings.has(key)),free:Array<{unit:StorageUnit;slot:number}>=[];
    for(const unit of units){const journal=this.journals.get(unit.unitId)!,reserved=new Set(journal.records.map(r=>r.slot)),container=this.getContainer(unit);
      for(let slot=0;slot<54;slot++)if(!reserved.has(slot)&&container.getItem(slot)===undefined)free.push({unit,slot});
    }
    if(free.length<missing.length)throw new EscrowCapacityError();
    for(let i=0;i<missing.length;i++){
      const {unit,slot}=free[i],record:SlotRecord={key:missing[i],slot,phase:'RESERVED',role:'DISPLAY'};
      this.journals.get(unit.unitId)!.records.push(record);this.save(unit);this.bindings.set(record.key,{unit,record});
    }
    return keys;
  }
  private displayBinding(key:string){const binding=this.binding(key);if(binding.record.role!=='DISPLAY')throw Error('This address is not an owned display buffer');return binding;}
  inspectDisplay(key:string):{phase:Phase;fingerprint?:string;item?:T}{
    const {unit,record}=this.displayBinding(key),item=this.getContainer(unit).getItem(record.slot);
    return {phase:record.phase,...(record.fingerprint?{fingerprint:record.fingerprint}:{}),...(item!==undefined?{item:this.clone(item)}:{})};
  }
  /** Native moveItem transfers the actual stack in one engine operation. The
   * caller persists transit-container identity before invoking this method. */
  moveDisplayOut(key:string,target:StockContainer<T>,targetSlot:number):void {
    const {unit,record}=this.displayBinding(key),source=this.getContainer(unit),item=this.peek(key);
    if(record.phase!=='STORED'||item===undefined||!source.moveItem||!Number.isSafeInteger(targetSlot)||targetSlot<0||targetSlot>=target.size||target.getItem(targetSlot)!==undefined)throw Error('Display transfer source, target or native move capability changed');
    record.phase='TAKE_INTENT';this.save(unit);source.moveItem(record.slot,targetSlot,target);
    const moved=target.getItem(targetSlot);if(source.getItem(record.slot)!==undefined||moved===undefined||this.fingerprint(moved)!==record.fingerprint)throw Error('Display native outbound transfer is uncertain');
    record.phase='WITHDRAWN';this.save(unit);
  }
  moveDisplayIn(key:string,source:StockContainer<T>,sourceSlot:number):void {
    const {unit,record}=this.displayBinding(key),target=this.getContainer(unit);
    if(!['RESERVED','WITHDRAWN'].includes(record.phase)||!source.moveItem||!Number.isSafeInteger(sourceSlot)||sourceSlot<0||sourceSlot>=source.size||target.getItem(record.slot)!==undefined)throw Error('Display return target, source or native move capability changed');
    const item=source.getItem(sourceSlot);if(item===undefined)throw Error('Display return has no actual source item');
    record.fingerprint=this.fingerprint(item);record.phase='WRITE_INTENT';this.save(unit);source.moveItem(sourceSlot,record.slot,target);
    const moved=target.getItem(record.slot);if(source.getItem(sourceSlot)!==undefined||moved===undefined||this.fingerprint(moved)!==record.fingerprint)throw Error('Display native inbound transfer is uncertain');
    record.phase='STORED';this.save(unit);
  }
  /** Read-only physical reconciliation, never reconstructing a missing item.
   * Exactly one side must contain the complete expected native stack. */
  reconcileDisplayMove(key:string,other:StockContainer<T>,otherSlot:number,expectedFingerprint:string):'IN_BUFFER'|'IN_TRANSIT' {
    const {unit,record}=this.displayBinding(key),home=this.getContainer(unit);
    if(!['TAKE_INTENT','WRITE_INTENT'].includes(record.phase)||record.fingerprint!==expectedFingerprint||!Number.isSafeInteger(otherSlot)||otherSlot<0||otherSlot>=other.size)throw Error('Display reconciliation intent changed');
    const here=home.getItem(record.slot),there=other.getItem(otherSlot),isHere=here!==undefined&&this.fingerprint(here)===expectedFingerprint,isThere=there!==undefined&&this.fingerprint(there)===expectedFingerprint;
    if((isHere||record.phase==='WRITE_INTENT'&&here!==undefined&&this.fingerprint(here)===record.beforeFingerprint)&&there===undefined){record.fingerprint=this.fingerprint(here!);record.phase='STORED';delete record.beforeFingerprint;this.save(unit);return 'IN_BUFFER';}
    if(isThere&&here===undefined){record.phase='WITHDRAWN';delete record.beforeFingerprint;this.save(unit);return 'IN_TRANSIT';}
    throw Error('Display custody remains held: neither a missing nor duplicated stack can be replayed');
  }
  deposit(key:string,item:T):void {
    const {unit,record}=this.binding(key);const c=this.getContainer(unit);
    if(record.loan)throw Error('Loaned stock cannot accept deposits');
    if(!['RESERVED','WITHDRAWN'].includes(record.phase) || c.getItem(record.slot)!==undefined)throw new Error('Stock deposit would overwrite occupied or uncertain slot');
    record.fingerprint=this.fingerprint(item);record.phase='WRITE_INTENT';this.save(unit);
    c.setItem(record.slot,this.clone(item));
    const written=c.getItem(record.slot);
    if(written===undefined || this.fingerprint(written)!==record.fingerprint)throw new Error('Stock write verification failed');
    record.phase='STORED';this.save(unit);
  }
  peek(key:string):T|undefined {
    this.load();const binding=this.bindings.get(key);if(!binding)return undefined;
    const {unit,record}=binding;if(record.loan)throw Error('Listing stock is loaned to its shelf; recall and reconcile the original before sale');const item=this.getContainer(unit).getItem(record.slot);
    if(record.phase==='STORED') {
      if(item===undefined || this.fingerprint(item)!==record.fingerprint)throw new Error('Missing or altered physical stock');
      return this.clone(item);
    }
    if(record.phase==='WRITE_INTENT' || record.phase==='TAKE_INTENT' || item!==undefined)throw new Error('Stock effect uncertain; reconciliation required');
    return undefined;
  }
  /** A complete sale component is already one native stack. Move it directly
   * into the recipient container in one engine call; do not clear into JS and
   * subsequently add a copied stack. Source/target evidence brackets the call. */
  prepareNativeTransfer(key:string,target:StockContainer<T>,evidence:{identity(item:T):string;amount(item:T):number},guard:()=>void):NativeEscrowDeliveryPlan {
    guard();const {unit,record}=this.binding(key),source=this.getContainer(unit),item=this.peek(key);
    if(record.role==='DISPLAY'||record.phase!=='STORED'||item===undefined||!source.transferItem)throw Error('Native sale transfer is unavailable or source ownership changed');
    const identity=evidence.identity(item),requested=evidence.amount(item),sourceFingerprint=this.fingerprint(item);
    if(!Number.isSafeInteger(requested)||requested<1||!Number.isSafeInteger(target.size)||target.size<1||target.size>256)throw Error('Native sale source or target is invalid');
    const snapshot=()=>Array.from({length:target.size},(_,slot)=>target.getItem(slot));
    const before=snapshot(),fingerprints=before.map(value=>value===undefined?null:this.fingerprint(value));
    const matching=(values:readonly (T|undefined)[])=>values.reduce((sum,value)=>sum+(value!==undefined&&evidence.identity(value)===identity?evidence.amount(value):0),0);
    const originalMatching=matching(before),manifest=JSON.stringify({version:1,bankId:this.bankId,unitId:unit.unitId,key,sourceSlot:record.slot,sourceFingerprint,identity:computeChecksum(identity),count:requested,targetBefore:fingerprints,originalMatching});
    if(utf8ByteLength(manifest)>12000)throw Error('Native sale transfer evidence exceeds its bound');
    return {manifest,execute:()=>{
      try{guard();}catch{return {status:'NO_EFFECT',deliveredCount:0,remainderCount:requested};}const current=this.getContainer(unit),actual=this.peek(key);
      if(record.loan||record.phase!=='STORED'||actual===undefined||this.fingerprint(actual)!==sourceFingerprint||JSON.stringify(snapshot().map(value=>value===undefined?null:this.fingerprint(value)))!==JSON.stringify(fingerprints))return {status:'NO_EFFECT',deliveredCount:0,remainderCount:requested};
      if(!current.transferItem)throw Error('Native transfer capability disappeared');
      record.phase='TAKE_INTENT';this.save(unit);
      const returned=current.transferItem(record.slot,target),after=snapshot(),remaining=current.getItem(record.slot),remainderCount=remaining===undefined?0:evidence.amount(remaining),deliveredCount=matching(after)-originalMatching;
      const otherItemsIntact=before.every((value,slot)=>value===undefined||evidence.identity(value)===identity||(after[slot]!==undefined&&this.fingerprint(after[slot]!)===fingerprints[slot]));
      const valid=otherItemsIntact&&Number.isSafeInteger(remainderCount)&&remainderCount>=0&&Number.isSafeInteger(deliveredCount)&&deliveredCount>=0&&deliveredCount+remainderCount===requested&&
        (remaining===undefined||evidence.identity(remaining)===identity)&&(returned===undefined||remaining!==undefined&&this.fingerprint(returned)===this.fingerprint(remaining));
      if(!valid)return {status:'AMBIGUOUS',deliveredCount:0,remainderCount:requested};
      if(remaining!==undefined){record.fingerprint=this.fingerprint(remaining);record.phase='STORED';}else record.phase='WITHDRAWN';this.save(unit);
      return {status:remainderCount===0?'DELIVERED':deliveredCount===0?'NO_EFFECT':'PARTIAL',deliveredCount,remainderCount};
    }};
  }
  withdraw(key:string):T {
    const {unit,record}=this.binding(key);const item=this.peek(key);
    if(item===undefined || record.phase!=='STORED')throw new Error('Stock is not available for withdrawal');
    const c=this.getContainer(unit);record.phase='TAKE_INTENT';this.save(unit);
    c.setItem(record.slot,undefined);
    if(c.getItem(record.slot)!==undefined)throw new Error('Stock removal verification failed');
    record.phase='WITHDRAWN';this.save(unit);return item;
  }
  /** Only a caller's persisted transfer intent may replace its explicitly owned
   * buffer. A partial write leaves the slot journal uncertain rather than reusable. */
  replaceOwned(key:string,expectedFingerprint:string,replacement?:T):void {
    const {unit,record}=this.binding(key),current=this.peek(key);
    if(record.phase!=='STORED'||current===undefined||this.fingerprint(current)!==expectedFingerprint)throw new Error('Owned buffer changed');
    const c=this.getContainer(unit);
    if(record.role==='DISPLAY'&&replacement!==undefined)record.beforeFingerprint=record.fingerprint;
    record.phase=replacement===undefined?'TAKE_INTENT':'WRITE_INTENT';
    if(replacement!==undefined)record.fingerprint=this.fingerprint(replacement);
    this.save(unit);c.setItem(record.slot,replacement===undefined?undefined:this.clone(replacement));
    const actual=c.getItem(record.slot);
    if(replacement===undefined?actual!==undefined:actual===undefined||this.fingerprint(actual)!==record.fingerprint)throw new Error('Owned buffer replacement unverified');
    record.phase=replacement===undefined?'WITHDRAWN':'STORED';delete record.beforeFingerprint;this.save(unit);
  }
  stockLoans(stallId:string):Array<{key:string;loan:StockLoanEvidence}>{
    this.load();return [...this.bindings].filter(([,binding])=>binding.unit.stallId===stallId&&binding.record.loan).map(([key,{record}])=>({key,loan:{...record.loan!}}));
  }
  stockReady(stallId:string):boolean{try{return this.stockLoans(stallId).length===0;}catch{return false;}}
  /** Split one actual unit into an owned display buffer. Both physical writes
   * are bracketed by persistent evidence; unknown effects stay inaccessible. */
  borrowStockUnit(key:string,bufferKey:string,id:string,items:StockLoanItemPort<T>):T{
    const source=this.binding(key),target=this.displayBinding(bufferKey),record=source.record;
    if(record.loan)throw Error('Source already has a display loan; reconcile it first');
    if(source.unit.stallId!==target.unit.stallId||!id||id.length>120)throw Error('Display loan ownership changed');
    const original=this.peek(key),buffer=this.getContainer(target.unit);
    if(!original||!Number.isSafeInteger(items.amount(original))||items.amount(original)<1||!['RESERVED','WITHDRAWN'].includes(target.record.phase)||buffer.getItem(target.record.slot)!==undefined)throw Error('Display loan requires verified original stock and an empty owned buffer');
    const unit=items.withAmount(this.clone(original),1),remainder=items.amount(original)>1?items.withAmount(this.clone(original),items.amount(original)-1):undefined;
    if(items.amount(unit)!==1||items.identity(unit)!==items.identity(original)||remainder&&(items.amount(remainder)!==items.amount(original)-1||items.identity(remainder)!==items.identity(original)))throw Error('Exact unit splitting capability is unavailable');
    record.loan={id,bufferKey,phase:'BORROWING',original:this.fingerprint(original),unit:this.fingerprint(unit),remainder:remainder?this.fingerprint(remainder):null};this.save(source.unit);
    target.record.phase='WRITE_INTENT';target.record.fingerprint=record.loan.unit;this.save(target.unit);
    buffer.setItem(target.record.slot,unit);
    if(!buffer.getItem(target.record.slot)||this.fingerprint(buffer.getItem(target.record.slot)!)!==record.loan.unit)throw Error('Borrowed unit write is uncertain');
    const native=this.getContainer(source.unit);native.setItem(record.slot,remainder);
    if((native.getItem(record.slot)?this.fingerprint(native.getItem(record.slot)!):null)!==record.loan.remainder)throw Error('Loan source reduction is uncertain');
    target.record.phase='STORED';this.save(target.unit);record.loan.phase='BORROWED';this.save(source.unit);return this.clone(unit);
  }
  /** Only exact target/source evidence authorizes resolving a split. No item is
   * created by reconciliation. A pre-reduction duplicate is removed from its
   * known owned buffer; modified/missing evidence remains fenced. */
  reconcileStockBorrow(key:string,id:string):'BORROWED'|'NO_EFFECT'{
    const source=this.binding(key),loan=source.record.loan;if(!loan||loan.id!==id||loan.phase==='RETURNING')throw Error('Borrow recovery identity changed');
    const target=this.displayBinding(loan.bufferKey);if(source.unit.stallId!==target.unit.stallId)throw Error('Borrow buffer owner changed');
    const sc=this.getContainer(source.unit),tc=this.getContainer(target.unit),a=sc.getItem(source.record.slot),b=tc.getItem(target.record.slot),af=a?this.fingerprint(a):null,bf=b?this.fingerprint(b):null;
    if(loan.phase==='BORROWED'){if(af!==loan.remainder||bf!==loan.unit||target.record.phase!=='STORED')throw Error('Borrowed unit is in transit or changed; recover its native shelf custody first');return 'BORROWED';}
    if(af===loan.original&&(bf===null||bf===loan.unit)){
      if(b){tc.setItem(target.record.slot,undefined);if(tc.getItem(target.record.slot)!==undefined)throw Error('Duplicate split rollback is uncertain');}
      target.record.phase='WITHDRAWN';this.save(target.unit);delete source.record.loan;this.save(source.unit);return 'NO_EFFECT';
    }
    if(af===loan.remainder&&bf===loan.unit){target.record.phase='STORED';target.record.fingerprint=loan.unit;this.save(target.unit);loan.phase='BORROWED';this.save(source.unit);return 'BORROWED';}
    throw Error('Stock split differs from saved pre/post evidence; retain original custody for review');
  }
  /** Return the exact unmarked original unit, available in its owned display
   * buffer, to its still-reserved sale address. Full source first, then remove
   * transit unit; a crash duplicate stays protected by RETURNING evidence. */
  returnStockUnit(key:string,id:string,items:StockLoanItemPort<T>):void{
    const source=this.binding(key),loan=source.record.loan;if(!loan||loan.id!==id)throw Error('Stock return identity changed');
    if(loan.phase==='BORROWING'){this.reconcileStockBorrow(key,id);if(!source.record.loan)return;}
    if(loan.phase==='RETURNING'){
      const target=this.displayBinding(loan.bufferKey),sourceItem=this.getContainer(source.unit).getItem(source.record.slot),returnedUnit=this.getContainer(target.unit).getItem(target.record.slot);
      if((sourceItem?this.fingerprint(sourceItem):null)===loan.remainder&&returnedUnit&&this.fingerprint(returnedUnit)===loan.unit){loan.phase='BORROWED';this.save(source.unit);}else{this.reconcileStockReturn(key,id);return;}
    }
    const target=this.displayBinding(loan.bufferKey),sc=this.getContainer(source.unit),tc=this.getContainer(target.unit),remainder=sc.getItem(source.record.slot),unit=tc.getItem(target.record.slot);
    if((remainder?this.fingerprint(remainder):null)!==loan.remainder||!unit||this.fingerprint(unit)!==loan.unit||target.record.phase!=='STORED')throw Error('Recall the exact original shelf unit into its saved buffer before returning stock');
    if(remainder&&items.identity(remainder)!==items.identity(unit)||items.amount(unit)!==1)throw Error('Recalled unit variant changed');
    const restored=items.withAmount(this.clone(remainder??unit),(remainder?items.amount(remainder):0)+1);
    if(this.fingerprint(restored)!==loan.original)throw Error('Recombined stock does not match its original native fingerprint');
    loan.phase='RETURNING';this.save(source.unit);sc.setItem(source.record.slot,restored);
    if(!sc.getItem(source.record.slot)||this.fingerprint(sc.getItem(source.record.slot)!)!==loan.original)throw Error('Returned stock write is uncertain');
    tc.setItem(target.record.slot,undefined);if(tc.getItem(target.record.slot)!==undefined)throw Error('Return transit removal is uncertain');
    this.reconcileStockReturn(key,id);
  }
  reconcileStockReturn(key:string,id:string):void{
    const source=this.binding(key),loan=source.record.loan;if(!loan||loan.id!==id||loan.phase!=='RETURNING')throw Error('Return recovery identity changed');
    const target=this.displayBinding(loan.bufferKey),sc=this.getContainer(source.unit),tc=this.getContainer(target.unit),a=sc.getItem(source.record.slot),b=tc.getItem(target.record.slot);
    if(!a||this.fingerprint(a)!==loan.original||b&&this.fingerprint(b)!==loan.unit)throw Error('Stock return differs from saved original evidence; no automatic replay');
    if(b){tc.setItem(target.record.slot,undefined);if(tc.getItem(target.record.slot)!==undefined)throw Error('Owned return duplicate cleanup is uncertain');}
    target.record.phase='WITHDRAWN';this.save(target.unit);source.record.phase='STORED';source.record.fingerprint=loan.original;delete source.record.loan;this.save(source.unit);
  }

  owns(key:string,stallId:string):boolean {this.load();return this.bindings.get(key)?.unit.stallId===stallId;}
  hasFreeSlot(stallId:string):boolean {
    this.load();const units=this.units.filter(u=>u.stallId===stallId);if(units.length!==3)throw new Error('Unknown stall storage domain');
    return units.some(unit=>{const reserved=new Set(this.journals.get(unit.unitId)!.records.map(r=>r.slot)),c=this.getContainer(unit);for(let slot=0;slot<54;slot++)if(!reserved.has(slot)&&c.getItem(slot)===undefined)return true;return false;});
  }
  release(key:string):void {
    const {unit,record}=this.binding(key);
    if(record.loan)throw Error('Loaned stock cannot be released');
    if(!['RESERVED','WITHDRAWN'].includes(record.phase) || this.getContainer(unit).getItem(record.slot)!==undefined)throw new Error('Cannot release occupied or uncertain stock');
    const journal=this.journals.get(unit.unitId)!;
    journal.records=journal.records.filter(r=>r.key!==key);this.save(unit);this.bindings.delete(key);
  }
  isStallEmpty(stallId:string):boolean {
    this.load();const units=this.units.filter(u=>u.stallId===stallId);
    if(units.length!==3)throw new Error('Unknown stall storage domain');
    for(const unit of units) {
      if(this.journals.get(unit.unitId)!.records.length)return false;
      const c=this.getContainer(unit);for(let slot=0;slot<54;slot++)if(c.getItem(slot)!==undefined)return false;
    }
    return true;
  }
  has(key:string):boolean {return this.peek(key)!==undefined;}
  cloneItem(item:T):T {return this.clone(item);}
}
