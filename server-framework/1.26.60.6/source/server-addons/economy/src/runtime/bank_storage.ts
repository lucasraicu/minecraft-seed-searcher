import {itemFingerprint} from './item_fingerprint.js';
import {displaySampleIdentity} from './display_sample_identity.js';
export {itemFingerprint} from './item_fingerprint.js';
import {world, BlockPermutation, ItemStack, type Container, type Dimension} from '@minecraft/server';
import {RegisteredStorage, type StorageUnit} from '../core/registered_storage.js';
import {computeChecksum, utf8ByteLength} from '../core/storage.js';
import type {EscrowPort, StoragePort} from '../core/ports.js';
import type {BankState} from './bank.js';
import {readColumnSetup,NativeColumnWitness} from './player_columns.js';
import type {ColumnRegistry} from '../core/player_storage_columns.js';
import {columnCapacity} from '../core/player_storage_columns.js';
import {readNativeRegistry,writeNativeRegistry} from './native_registry_store.js';
export interface Point {x:number;y:number;z:number;}
export interface StoragePairSpec extends StorageUnit {a:Point;b:Point;facing:number;approach:Point;}
interface RegisteredPair extends StoragePairSpec {phase:'PLANNED'|'BUILDING'|'READY';}
export interface BankStorageRegistry {version:1;bankId:string;dimension:string;origin:Point;layoutHash:string;phase:'BUILDING'|'READY';units:RegisteredPair[];checksum?:string;columnRegistryHash?:string;capacity?:20|40;}
const KEY='bedrock_econ:bank_storage_registry';
const absolute=(origin:Point,point:Point):Point=>({x:origin.x+point.x,y:origin.y+point.y,z:origin.z+point.z});
const coord=(p:Point)=>`${p.x},${p.y},${p.z}`;
function registryChecksum(reg:BankStorageRegistry):string {
 const {checksum:_,...value}=reg;return computeChecksum(JSON.stringify(value));
}
function save(reg:BankStorageRegistry):void {
 reg.checksum=registryChecksum(reg);
 writeNativeRegistry(KEY,reg);
}
function validPoint(p:Point):boolean {return !!p && [p.x,p.y,p.z].every(Number.isSafeInteger);}
function validateUnits(units:readonly StoragePairSpec[],capacity:20|40=20):void {
 if(![20,40].includes(capacity)||!Array.isArray(units) || units.length!==capacity*3)throw new Error(`Exactly three storage units per ${capacity} stalls required`);
 const seen=new Set<string>();const owners=new Map<string,string>();const ids=new Set<string>();const counts=new Map<string,number>();
 for(const unit of units) {
  if(!unit || typeof unit.unitId!=='string' || !unit.unitId || unit.unitId.length>128 || typeof unit.stallId!=='string' || !unit.stallId || unit.stallId.length>128 || ids.has(unit.unitId))throw new Error('Invalid or duplicate storage unit');
  ids.add(unit.unitId);counts.set(unit.stallId,(counts.get(unit.stallId)??0)+1);
  for(const p of [unit.a,unit.b]) {
   if(!validPoint(p) || seen.has(coord(p)))throw new Error('Duplicate or invalid chest coordinates');
   if(p.y<6 || p.y>29 || p.x<1 || p.x>31 || p.z<1 || p.z>35)throw new Error('Storage coordinates must remain inside the upstairs bank');
   seen.add(coord(p));owners.set(coord(p),unit.unitId);
  }
  const adjacent=unit.a.y===unit.b.y && Math.abs(unit.a.x-unit.b.x)+Math.abs(unit.a.z-unit.b.z)===1;
  if(!adjacent || ![2,3,4,5].includes(unit.facing) || (unit.facing<4 ? unit.a.z!==unit.b.z : unit.a.x!==unit.b.x))throw new Error('Invalid chest pairing');
  const front=unit.facing===2?{x:0,z:-1}:unit.facing===3?{x:0,z:1}:unit.facing===4?{x:-1,z:0}:{x:1,z:0};
  if(!validPoint(unit.approach) || ![unit.a,unit.b].some(p=>unit.approach.x===p.x+front.x && unit.approach.y===p.y && unit.approach.z===p.z+front.z))throw new Error('Storage approach must face its pair');
 }
 if(counts.size!==capacity || [...counts.values()].some(n=>n!==3))throw new Error(`Three units per ${capacity} stalls required`);
 for(const unit of units) {
  if(seen.has(coord(unit.approach)))throw new Error('Storage blocks another unit approach');
  for(const rel of [unit.a,unit.b])for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
   const owner=owners.get(coord({x:rel.x+dx,y:rel.y,z:rel.z+dz}));if(owner!==undefined&&owner!==unit.unitId)throw new Error('Registered storage pairs must have a gap');
  }
 }
}
let expectedColumns:{market:string;columns:string}|undefined;
function validateExpected(reg:BankStorageRegistry,pairs?:readonly StoragePairSpec[]):void {
 if(reg.columnRegistryHash){
  const setup=readColumnSetup({origin:reg.origin,dimension:reg.dimension} as BankState);
  const market=JSON.stringify(reg),columns=JSON.stringify(setup);
  if(expectedColumns?.market===market&&expectedColumns.columns===columns)return;
  if(setup.phase!=='READY'||setup.bankId!==reg.bankId||computeChecksum(columns)!==reg.columnRegistryHash||JSON.stringify(reg.units)!==JSON.stringify(columnMarketPairs(reg.origin,setup)))throw new Error('Player column registry changed');
  expectedColumns={market,columns};return;
 }
 if(!pairs)return;
 validateUnits(pairs);
 if(reg.layoutHash!==computeChecksum(JSON.stringify(pairs)))throw new Error('Bank registry layout version mismatch');
 for(const unit of reg.units) {
  const expected=pairs.find(p=>p.unitId===unit.unitId);
  if(!expected || expected.stallId!==unit.stallId || expected.facing!==unit.facing)throw new Error('Storage unit ownership or facing differs from the authoritative layout');
 }
}
function validateMarketRegistry(reg:BankStorageRegistry):void {
 if(!reg || reg.version!==1 || typeof reg.bankId!=='string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(reg.bankId) || reg.dimension!=='minecraft:overworld' || !validPoint(reg.origin) || typeof reg.layoutHash!=='string' || !reg.layoutHash || !['BUILDING','READY'].includes(reg.phase) || !Array.isArray(reg.units))throw new Error('Invalid bank registry schema');
 if(reg.checksum!==registryChecksum(reg))throw new Error('Bank registry checksum mismatch');
 validateUnits(reg.units,reg.capacity??20);
 if(reg.units.some(u=>!['PLANNED','BUILDING','READY'].includes(u.phase)) || (reg.phase==='READY' && reg.units.some(u=>u.phase!=='READY')))throw new Error('Invalid storage readiness phases');
}
function parsedRegistry(state?:BankState):BankStorageRegistry|undefined {
 const reg=readNativeRegistry<BankStorageRegistry>(KEY,validateMarketRegistry);if(reg===undefined)return;
 if(state&&(reg.dimension!==state.dimension||coord(reg.origin)!==coord(state.origin)))throw Error('Bank registry location mismatch');return reg;
}
export function readStorageRegistry(state?:BankState,pairs?:readonly StoragePairSpec[]):BankStorageRegistry|undefined {
 const reg=parsedRegistry(state);if(reg)validateExpected(reg,pairs);return reg;
}
function columnMarketPairs(origin:Point,registry:ColumnRegistry):RegisteredPair[]{
 const relative=(p:Point)=>({x:p.x-origin.x,y:p.y-origin.y,z:p.z-origin.z});
 return registry.columns.flatMap(column=>column.units.filter(unit=>unit.role!=='job').map(unit=>{
  const front=unit.facing===2?{x:0,z:-1}:unit.facing===3?{x:0,z:1}:unit.facing===4?{x:-1,z:0}:{x:1,z:0};
  const a=relative(unit.a),b=relative(unit.b);
  return {unitId:unit.unitId,stallId:column.stallId,a,b,facing:unit.facing,approach:{x:a.x+front.x,y:a.y,z:a.z+front.z},phase:'READY' as const};
 }));
}
/** Publish only the verified market subset; request chests remain outside market escrow. */
export function registerColumnMarketStorage(state:BankState,registry:ColumnRegistry):void {
 const current=readColumnSetup(state);
 if(current.phase!=='READY'||JSON.stringify(current)!==JSON.stringify(registry))throw new Error('Finish registering every declared storage pair first');
 const capacity=columnCapacity(registry),units=columnMarketPairs(state.origin,registry);validateUnits(units,capacity);
 const candidate:BankStorageRegistry={version:1,bankId:registry.bankId,dimension:registry.dimension,origin:{...state.origin},layoutHash:computeChecksum(JSON.stringify(units)),phase:'READY',units,columnRegistryHash:computeChecksum(JSON.stringify(registry)),...(capacity===40?{capacity}:{})};
 const existing=parsedRegistry(state);
 if(existing&&existing.bankId!==candidate.bankId)throw new Error('Existing market storage requires an explicit migration before replacement');
 if(existing&&((existing.capacity??20)>capacity||existing.units.some((unit,index)=>JSON.stringify(unit)!==JSON.stringify(units[index]))))throw Error('Extending market storage must preserve every old unit and address');
 const existingStalls=new Set(existing?.units.map(unit=>unit.stallId)??[]);
 const witness=new NativeColumnWitness();
 for(const column of registry.columns)for(const unit of column.units){const w=witness.queryUnitWitness(registry.dimension,unit);if(!w.loaded||!w.halvesMatched||w.size!==54||!existingStalls.has(column.stallId)&&w.emptySlotsCount!==54)throw new Error('All new storage must be verified and empty; existing occupied units must remain intact');}
 for(const unit of units)pairContainer(candidate,unit);
 save(candidate);
}
function containerAt(dim:Dimension,p:Point):Container {
 const block=dim.getBlock(p);if(!block || block.typeId!=='minecraft:chest')throw new Error(`Native chest unavailable at ${coord(p)}`);
 const c=(block.getComponent('inventory') as {container?:Container}|undefined)?.container;
 if(!c || c.size!==54)throw new Error(`Chest at ${coord(p)} is not a joined54-slot pair`);
 return c;
}
export function pairContainer(reg:BankStorageRegistry,unit:StoragePairSpec):Container {
 const dim=world.getDimension(reg.dimension);const a=absolute(reg.origin,unit.a),b=absolute(reg.origin,unit.b);
 const approach=absolute(reg.origin,unit.approach);
 if(!dim.getBlock(approach)?.isAir || !dim.getBlock({...approach,y:approach.y+1})?.isAir)throw new Error('Storage approach is obstructed or unsupported');
 let standingY=approach.y;
 while(standingY>approach.y-3&&dim.getBlock({...approach,y:standingY-1})?.isAir)standingY--;
 if(!dim.getBlock({...approach,y:standingY-1})?.isSolid)throw new Error('Storage approach is obstructed or unsupported');
 if(standingY!==approach.y&&!reg.columnRegistryHash)throw new Error('Raised chest access requires a verified grouped column registry');
 for(const p of [a,b]) {
  const above=dim.getBlock({...p,y:p.y+1}),below=dim.getBlock({...p,y:p.y-1});
  const stackedAbove=!!reg.columnRegistryHash&&above?.typeId==='minecraft:chest';
  const stackedBelow=!!reg.columnRegistryHash&&below?.typeId==='minecraft:chest';
  if((!above?.isAir&&!stackedAbove)||(!below?.isSolid&&!stackedBelow))throw new Error('Storage support or lid clearance changed');
  const block=dim.getBlock(p);
  if(block?.permutation.getState('facing_direction')!==unit.facing)throw new Error('Storage chest facing changed');
  containerAt(dim,p);
  for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
   const other={x:p.x+dx,y:p.y,z:p.z+dz};if(coord(other)===coord(a)||coord(other)===coord(b))continue;
   const n=dim.getBlock(other);if(!n)throw new Error('Storage neighbour unloaded');
   if(n.typeId==='minecraft:chest')throw new Error('Unexpected adjacent chest; pair identity uncertain');
  }
 }
 return containerAt(dim,a);
}
export function storageReady(state:BankState,pairs?:readonly StoragePairSpec[]):boolean {
 try {const reg=readStorageRegistry(state,pairs);return !!reg && reg.phase==='READY' && reg.units.every(u=>u.phase==='READY' && pairContainer(reg,u).size===54);}
 catch (_) {return false;}
}
function preflightUnit(reg:BankStorageRegistry,unit:StoragePairSpec):void {
 const dim=world.getDimension(reg.dimension);
 const approach=absolute(reg.origin,unit.approach);
 if(!dim.getBlock(approach)?.isAir || !dim.getBlock({...approach,y:approach.y+1})?.isAir || !dim.getBlock({...approach,y:approach.y-1})?.isSolid)throw new Error('Storage approach is obstructed or unsupported');
 for(const rel of [unit.a,unit.b]) {
  const p=absolute(reg.origin,rel),block=dim.getBlock(p),above=dim.getBlock({...p,y:p.y+1}),below=dim.getBlock({...p,y:p.y-1});
  if(rel.y<6 || rel.x<1 || rel.x>31 || rel.z<1 || rel.z>35 || rel.y>29 || !block?.isAir || !above?.isAir || !below?.isSolid)throw new Error(`Storage needs clear supported upstairs space at ${coord(p)}`);
  for(const other of reg.units)if(other.unitId!==unit.unitId)for(const q of [other.a,other.b])if(q.y===rel.y && Math.abs(q.x-rel.x)+Math.abs(q.z-rel.z)<=1)throw new Error('Registered storage pairs must have a gap');
  for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
   const n=dim.getBlock({x:p.x+dx,y:p.y,z:p.z+dz});if(!n)throw new Error('Storage neighbour unloaded');
   if(n.typeId==='minecraft:chest')throw new Error('Existing adjacent chest prevents safe pairing');
  }
 }
}
function proposedRegistry(state:BankState,pairs:readonly StoragePairSpec[]):BankStorageRegistry {
 if(state.dimension!=='minecraft:overworld' || !validPoint(state.origin))throw new Error('Storage requires an integer Overworld bank origin');
 validateUnits(pairs);
 return {version:1,bankId:`bank-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,10)}`,dimension:state.dimension,origin:{...state.origin},layoutHash:computeChecksum(JSON.stringify(pairs)),phase:'BUILDING',units:pairs.map(p=>({...p,a:{...p.a},b:{...p.b},approach:{...p.approach},phase:'PLANNED'}))};
}
function registryForBuild(state:BankState,pairs:readonly StoragePairSpec[]):BankStorageRegistry {
 return readStorageRegistry(state,pairs) ?? proposedRegistry(state,pairs);
}
/** Validate every planned destination without journal or block effects. */
export function preflightStorageConstruction(state:BankState,pairs:readonly StoragePairSpec[]):void {
 const reg=registryForBuild(state,pairs);
 if(reg.units.some(u=>u.phase==='BUILDING'))throw new Error('Interrupted storage build held for inspection; no automatic retry');
 for(const unit of reg.units) {
  if(unit.phase==='PLANNED')preflightUnit(reg,unit);
  else pairContainer(reg,unit);
 }
}
function placeUnit(reg:BankStorageRegistry,unit:RegisteredPair):void {
 const dim=world.getDimension(reg.dimension);
 unit.phase='BUILDING';save(reg);
 for(const rel of [unit.a,unit.b])dim.getBlock(absolute(reg.origin,rel))!.setPermutation(BlockPermutation.resolve('minecraft:chest' as string,{facing_direction:unit.facing}));
}
/** Complete preflight precedes all block effects. No adoption or excavation. */
export function beginStorageConstruction(state:BankState,pairs:readonly StoragePairSpec[]):boolean {
 preflightStorageConstruction(state,pairs);
 const reg=registryForBuild(state,pairs);
 if(reg.phase==='READY')return true;
 save(reg);
 for(const unit of reg.units)if(unit.phase==='PLANNED')placeUnit(reg,unit);
 return false;
}
export function buildSelectedStorage(state:BankState,pairs:readonly StoragePairSpec[],unitId:string,target:Point):void {
 const reg=registryForBuild(state,pairs);
 if(reg.units.some(u=>u.phase==='BUILDING'))throw new Error('Interrupted storage build held for inspection; no automatic retry');
 const unit=reg.units.find(u=>u.unitId===unitId);if(!unit || unit.phase!=='PLANNED')throw new Error('This unit is already linked or held; a fourth chest pair is not allowed');
 if(!validPoint(target))throw new Error('Storage target must be an integer block location');
 const delta={x:unit.b.x-unit.a.x,y:0,z:unit.b.z-unit.a.z};
 const approachDelta={x:unit.approach.x-unit.a.x,y:0,z:unit.approach.z-unit.a.z};
 unit.a={x:target.x-state.origin.x,y:target.y-state.origin.y,z:target.z-state.origin.z};
 unit.b={x:unit.a.x+delta.x,y:unit.a.y,z:unit.a.z+delta.z};
 unit.approach={x:unit.a.x+approachDelta.x,y:unit.a.y,z:unit.a.z+approachDelta.z};
 validateUnits(reg.units);preflightUnit(reg,unit);save(reg);placeUnit(reg,unit);
}
export function finishStorageConstruction(state:BankState,unitId?:string):void {
 const reg=readStorageRegistry(state);if(!reg)throw new Error('No storage build journal');
 if(unitId && !reg.units.some(u=>u.unitId===unitId))throw new Error('Unknown storage unit');
 for(const unit of reg.units) {
  if(unitId && unit.unitId!==unitId)continue;
  if(unit.phase==='PLANNED')throw new Error('Storage unit has not been built');
  if(unit.phase==='READY') {pairContainer(reg,unit);continue;}
  const c=pairContainer(reg,unit);if(c.emptySlotsCount!==54)throw new Error('New storage must be empty; adoption refused');
  unit.phase='READY';
 }
 if(reg.units.every(u=>u.phase==='READY'))reg.phase='READY';save(reg);
}

export class BankChestEscrow implements EscrowPort<ItemStack> {
 private cached?:RegisteredStorage<ItemStack>;
 private bankId?:string;
 private registryStamp?:string;
 constructor(private readonly store:StoragePort,private readonly state:()=>BankState|undefined,private readonly expectedPairs?:readonly StoragePairSpec[],private readonly deliveryInventory?:(account:string)=>{container:Container;playerId:string}){}
 private active():RegisteredStorage<ItemStack> {
  const state=this.state();if(!state)throw new Error('Bank registration required');
  const reg=readStorageRegistry(state,this.expectedPairs);if(!reg || reg.phase!=='READY')throw new Error('Registered upstairs storage is not ready; legacy stock requires migration');
  if(this.bankId!==reg.bankId||this.registryStamp!==reg.checksum) {
   this.cached=new RegisteredStorage(this.store,reg.bankId,reg.units,u=>{
    const latestState=this.state();if(!latestState)throw new Error('Bank registration disappeared');
    const current=readStorageRegistry(latestState,this.expectedPairs);if(!current || current.bankId!==reg.bankId || current.phase!=='READY')throw new Error('Bank registry changed');
    const unit=current.units.find(p=>p.unitId===u.unitId && p.stallId===u.stallId && p.phase==='READY');
    if(!unit)throw new Error('Storage unit identity changed');return pairContainer(current,unit);
   },item=>item.clone(),itemFingerprint);this.bankId=reg.bankId;this.registryStamp=reg.checksum;
  }
  return this.cached!;
 }
 prepareNativeDelivery(key:string,account:string){
  if(!this.deliveryInventory)throw Error('Native recipient binding is unavailable');const target=this.deliveryInventory(account);
  const guard=()=>{const current=this.deliveryInventory!(account);if(current.playerId!==target.playerId)throw Error('Native recipient session changed');};
  return this.active().prepareNativeTransfer(key,target.container,{identity:item=>{const unit=item.clone();unit.amount=1;return displaySampleIdentity(unit);},amount:item=>item.amount},guard);
 }
 reserve(key:string,stall:string):void{this.active().reserve(key,stall);}
 private readonly loanItems={amount:(item:ItemStack)=>item.amount,withAmount:(item:ItemStack,count:number)=>{const copy=item.clone();copy.amount=count;return copy;},identity:(item:ItemStack)=>{const unit=item.clone();unit.amount=1;return displaySampleIdentity(unit);}};
 stockLoans(stall:string){return this.active().stockLoans(stall);}
 stockReady(stall:string):boolean{return this.active().stockReady(stall);}
 borrowStockUnit(key:string,buffer:string,id:string):ItemStack{return this.active().borrowStockUnit(key,buffer,id,this.loanItems);}
 reconcileStockBorrow(key:string,id:string){return this.active().reconcileStockBorrow(key,id);}
 returnStockUnit(key:string,id:string):void{this.active().returnStockUnit(key,id,this.loanItems);}
 reconcileStockReturn(key:string,id:string):void{this.active().returnStockUnit(key,id,this.loanItems);}
 reserveDisplayBuffers(stall:string,count:1|6=6):readonly string[]{return this.active().reserveDisplayBuffers(stall,count);}
 inspectDisplay(key:string){return this.active().inspectDisplay(key);}
 moveDisplayOut(key:string,target:Container,slot:number):void{this.active().moveDisplayOut(key,target,slot);}
 moveDisplayIn(key:string,source:Container,slot:number):void{this.active().moveDisplayIn(key,source,slot);}
 reconcileDisplayMove(key:string,other:Container,slot:number,fingerprint:string):'IN_BUFFER'|'IN_TRANSIT'{return this.active().reconcileDisplayMove(key,other,slot,fingerprint);}
 replaceOwned(key:string,fingerprint:string,item?:ItemStack):void{this.active().replaceOwned(key,fingerprint,item);}
 owns(key:string,stall:string):boolean{return this.active().owns(key,stall);}
 hasFreeSlot(stall:string):boolean{return this.active().hasFreeSlot(stall);}
 release(key:string):void{this.active().release(key);}
 deposit(key:string,item:ItemStack):void{this.active().deposit(key,item);}
 withdraw(key:string):ItemStack{return this.active().withdraw(key);}
 peek(key:string):ItemStack|undefined{return this.active().peek(key);}
 has(key:string):boolean{return this.active().has(key);}
 isStallEmpty(stall:string):boolean{return this.active().isStallEmpty(stall);}
 cloneItem(item:ItemStack):ItemStack{return item.clone();}
}
