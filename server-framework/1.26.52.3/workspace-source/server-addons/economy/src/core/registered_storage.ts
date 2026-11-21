/** Real stock stays in native containers; this journal stores ownership and evidence only. */
import { EscrowCapacityError, type EscrowPort, type StoragePort } from './ports.js';
import { utf8ByteLength } from './storage.js';
export interface StorageUnit { readonly unitId: string; readonly stallId: string; }
export interface StockContainer<T> { readonly size: number; getItem(slot: number): T | undefined; setItem(slot: number, item?: T): void; }
type Phase = 'RESERVED' | 'WRITE_INTENT' | 'STORED' | 'TAKE_INTENT' | 'WITHDRAWN';
interface SlotRecord { key: string; slot: number; phase: Phase; fingerprint?: string; }
interface UnitJournal { version: 1; bankId: string; unitId: string; records: SlotRecord[]; }

export class RegisteredStorage<T> implements EscrowPort<T> {
  private readonly journals = new Map<string, UnitJournal>();
  private readonly bindings = new Map<string, {unit: StorageUnit; record: SlotRecord}>();
  private loaded = false;
  private failed = false;
  constructor(private readonly store: StoragePort, private readonly bankId: string,
    private readonly units: readonly StorageUnit[], private readonly container: (unit: StorageUnit) => StockContainer<T>,
    private readonly clone: (item:T)=>T, private readonly fingerprint: (item:T)=>string) {
    if (!bankId || units.length!==60 || new Set(units.map(u=>u.unitId)).size!==60) throw new Error('Bank requires 60 unique storage units');
    const counts=new Map<string,number>();
    for(const u of units) { if(!u.stallId || !u.unitId) throw new Error('Missing storage identity'); counts.set(u.stallId,(counts.get(u.stallId)??0)+1); }
    if(counts.size!==20 || [...counts.values()].some(n=>n!==3)) throw new Error('Bank requires three units per each of 20 stalls');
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
        if(!r || typeof r.key!=='string' || !r.key || keys.has(r.key) || !Number.isInteger(r.slot) || r.slot<0 || r.slot>=54 || slots.has(r.slot) || !['RESERVED','WRITE_INTENT','STORED','TAKE_INTENT','WITHDRAWN'].includes(r.phase)) throw new Error('Invalid or duplicate stock binding');
        if(['WRITE_INTENT','STORED','TAKE_INTENT'].includes(r.phase) && typeof r.fingerprint!=='string') throw new Error('Stock evidence missing');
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
  deposit(key:string,item:T):void {
    const {unit,record}=this.binding(key);const c=this.getContainer(unit);
    if(!['RESERVED','WITHDRAWN'].includes(record.phase) || c.getItem(record.slot)!==undefined)throw new Error('Stock deposit would overwrite occupied or uncertain slot');
    record.fingerprint=this.fingerprint(item);record.phase='WRITE_INTENT';this.save(unit);
    c.setItem(record.slot,this.clone(item));
    const written=c.getItem(record.slot);
    if(written===undefined || this.fingerprint(written)!==record.fingerprint)throw new Error('Stock write verification failed');
    record.phase='STORED';this.save(unit);
  }
  peek(key:string):T|undefined {
    this.load();const binding=this.bindings.get(key);if(!binding)return undefined;
    const {unit,record}=binding;const item=this.getContainer(unit).getItem(record.slot);
    if(record.phase==='STORED') {
      if(item===undefined || this.fingerprint(item)!==record.fingerprint)throw new Error('Missing or altered physical stock');
      return this.clone(item);
    }
    if(record.phase==='WRITE_INTENT' || record.phase==='TAKE_INTENT' || item!==undefined)throw new Error('Stock effect uncertain; reconciliation required');
    return undefined;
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
    record.phase=replacement===undefined?'TAKE_INTENT':'WRITE_INTENT';
    if(replacement!==undefined)record.fingerprint=this.fingerprint(replacement);
    this.save(unit);c.setItem(record.slot,replacement===undefined?undefined:this.clone(replacement));
    const actual=c.getItem(record.slot);
    if(replacement===undefined?actual!==undefined:actual===undefined||this.fingerprint(actual)!==record.fingerprint)throw new Error('Owned buffer replacement unverified');
    record.phase=replacement===undefined?'WITHDRAWN':'STORED';this.save(unit);
  }
  owns(key:string,stallId:string):boolean {this.load();return this.bindings.get(key)?.unit.stallId===stallId;}
  hasFreeSlot(stallId:string):boolean {
    this.load();const units=this.units.filter(u=>u.stallId===stallId);if(units.length!==3)throw new Error('Unknown stall storage domain');
    return units.some(unit=>{const reserved=new Set(this.journals.get(unit.unitId)!.records.map(r=>r.slot)),c=this.getContainer(unit);for(let slot=0;slot<54;slot++)if(!reserved.has(slot)&&c.getItem(slot)===undefined)return true;return false;});
  }
  release(key:string):void {
    const {unit,record}=this.binding(key);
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
