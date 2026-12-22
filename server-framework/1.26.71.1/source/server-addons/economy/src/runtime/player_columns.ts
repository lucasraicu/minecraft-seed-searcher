import { world, ItemStack, type Container } from '@minecraft/server';
import type { ColumnUnitSpec, NativeChestWitness, NativeColumnWitnessPort } from '../core/player_storage_columns.js';
import { validateColumnRegistry, validateChestPairing, columnCapacity, COLUMN_UNIT_ROLES, type ColumnRegistry } from '../core/player_storage_columns.js';
import {readNativeRegistry,writeNativeRegistry} from './native_registry_store.js';
import type { BankState } from './bank.js';
import { computeChecksum } from '../core/storage.js';

const DRAFT_KEY='economy:column_setup';
const pointKey=(p:{x:number;y:number;z:number})=>`${p.x},${p.y},${p.z}`;
const signature=(dimension:string,unit:ColumnUnitSpec)=>JSON.stringify({dimension,...unit});
const proofKey=(unit:ColumnUnitSpec)=>`economy:column_pair:${unit.unitId}`;
function container(dimension:string,p:{x:number;y:number;z:number}):Container {
 const block=world.getDimension(dimension).getBlock(p);
 if(block?.typeId!=='minecraft:chest')throw Error(`Place a normal double chest at ${pointKey(p)}`);
 const c=(block.getComponent('minecraft:inventory') as {container?:Container}|undefined)?.container;
 if(!c||c.size!==54)throw Error(`The chest at ${pointKey(p)} must be a loaded 54-slot double chest`);
 return c;
}
function inspectPair(dimension:string,unit:ColumnUnitSpec):[Container,Container] {
 const dimensionRef=world.getDimension(dimension);
 for(const p of [unit.a,unit.b]){
  const block=dimensionRef.getBlock(p);
  if(block?.permutation.getState('facing_direction')!==unit.facing)throw Error('Chest facing changed');
  const lid=dimensionRef.getBlock({...p,y:p.y+1});
  if(!lid?.isAir&&lid?.typeId!=='minecraft:chest')throw Error('Clear the space above both chest lids; only a normal chest may be stacked above');
  for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
   const q={x:p.x+dx,y:p.y,z:p.z+dz};
   if(pointKey(q)===pointKey(unit.a)||pointKey(q)===pointKey(unit.b))continue;
   const neighbor=dimensionRef.getBlock(q);
   if(!neighbor)throw Error('Chest neighbors are not loaded');
   if(neighbor.typeId==='minecraft:chest')throw Error('Leave a gap between different double chests');
  }
 }
 return [container(dimension,unit.a),container(dimension,unit.b)];
}
/** Read-only checks during assignment. Pair identity is proven once in maintenance,
 * with an empty-chest marker observed through both native handles and removed. */
export class NativeColumnWitness implements NativeColumnWitnessPort {
 queryUnitWitness(dimension:string,unit:ColumnUnitSpec):NativeChestWitness {
  try{
   const [a,b]=inspectPair(dimension,unit);
   const proof=JSON.stringify({status:'READY',signature:signature(dimension,unit)});
   return {unitId:unit.unitId,loaded:true,size:a.size,halvesMatched:world.getDynamicProperty(proofKey(unit))===proof&&a.emptySlotsCount===b.emptySlotsCount,emptySlotsCount:a.emptySlotsCount};
  }catch(error){return {unitId:unit.unitId,loaded:false,size:0,halvesMatched:false,emptySlotsCount:0,error:String(error)};}
 }
 commission(dimension:string,unit:ColumnUnitSpec):void {
  const [a,b]=inspectPair(dimension,unit);
  if(a.emptySlotsCount!==54||b.emptySlotsCount!==54)throw Error('Empty both halves before registering storage');
  const key=proofKey(unit),sig=signature(dimension,unit),previous=world.getDynamicProperty(key);
  if(previous!==undefined){
   const parsed=JSON.parse(String(previous));
   if(parsed.status==='INTENT')throw Error('An interrupted chest pairing probe needs operator inspection');
   if(parsed.status==='READY'&&parsed.signature===sig)return;
   throw Error('This unit was already registered at another location');
  }
  const marker=new ItemStack('minecraft:wooden_shovel',1),token=`pair:${unit.unitId}:${Date.now()}`;
  if(marker.maxAmount!==1)throw Error('Pair-probe marker must be nonstackable');
  marker.setDynamicProperty('economy:pair_probe',token);
  if(marker.getDynamicProperty('economy:pair_probe')!==token)throw Error('Pair-probe item properties unsupported');
  const intent=JSON.stringify({status:'INTENT',signature:sig});
  world.setDynamicProperty(key,intent);
  if(world.getDynamicProperty(key)!==intent)throw Error('Pairing intent could not be saved');
  // Any failure after this point leaves the persistent INTENT for inspection.
  a.setItem(0,marker);
  if(b.getItem(0)?.getDynamicProperty('economy:pair_probe')!==token)throw Error('Chest halves do not expose the same inventory');
  b.setItem(0,undefined);
  if(a.getItem(0)!==undefined||a.emptySlotsCount!==54||b.emptySlotsCount!==54)throw Error('Pair-probe removal could not be verified');
  const proof=JSON.stringify({status:'READY',signature:sig});
  world.setDynamicProperty(key,proof);
  if(world.getDynamicProperty(key)!==proof)throw Error('Pairing receipt could not be verified');
 }
}

function validateSetup(registry:ColumnRegistry):void {
 if(registry.phase==='READY'){validateColumnRegistry(registry);return;}
 validateColumnRegistry({...registry,columns:registry.columns.filter(c=>c.units.length===4)});
 const columns=new Set<string>(),stalls=new Set<string>(),units=new Set<string>(),coords=new Set<string>();
 if(registry.columns.length>columnCapacity(registry))throw Error('Storage setup exceeds its declared capacity');
 for(const column of registry.columns){
  if(!/^[a-zA-Z0-9_-]{1,64}$/.test(column.columnId)||!column.stallId||columns.has(column.columnId)||stalls.has(column.stallId)||!Array.isArray(column.units)||column.units.length>4)throw Error('Invalid pending storage column');
  columns.add(column.columnId);stalls.add(column.stallId);const roles=new Set<string>();
  for(const unit of column.units){
   if(!/^[a-zA-Z0-9_-]{1,128}$/.test(unit.unitId)||units.has(unit.unitId)||!COLUMN_UNIT_ROLES.includes(unit.role)||roles.has(unit.role))throw Error('Duplicate or invalid storage unit');
   units.add(unit.unitId);roles.add(unit.role);validateChestPairing(unit.a,unit.b,unit.facing);
   for(const p of [unit.a,unit.b]){const key=pointKey(p);if(coords.has(key))throw Error('Chest already belongs to another storage unit');coords.add(key);}
  }
 }
}
export function readColumnSetup(state:BankState):ColumnRegistry {
 const registry=readNativeRegistry<ColumnRegistry>(DRAFT_KEY,validateSetup);
 if(registry===undefined)return {version:1,bankId:`bank_${computeChecksum(JSON.stringify({dimension:state.dimension,origin:state.origin}))}`,dimension:state.dimension,revision:1,phase:'BUILDING',columns:[]};
 const expected=`bank_${computeChecksum(JSON.stringify({dimension:state.dimension,origin:state.origin}))}`;
 if(registry.bankId!==expected||registry.dimension!==state.dimension)throw Error('Storage setup belongs to a different bank placement');
 return registry;
}
export function beginColumnExpansion(state:BankState,capacity:20|40):ColumnRegistry {
 const current=readColumnSetup(state);if(columnCapacity(current)===capacity)return current;
 if(capacity<columnCapacity(current))throw Error('Registered storage capacity cannot shrink');
 const next:ColumnRegistry={...current,capacity,phase:'BUILDING',revision:current.revision+1};validateSetup(next);writeNativeRegistry(DRAFT_KEY,next);return next;
}
/** Coordinates describe already-placed chests. This never builds or moves blocks. */
export function linkPlacedColumnUnit(state:BankState,stallId:string,columnId:string,unit:ColumnUnitSpec,witness:NativeColumnWitness):ColumnRegistry {
 const current=readColumnSetup(state);
 if(current.phase==='READY')throw Error('The registered storage layout is locked');
 const inside=(p:{x:number;y:number;z:number})=>p.x>state.bounds.min.x&&p.x<state.bounds.max.x&&p.z>state.bounds.min.z&&p.z<state.bounds.max.z&&p.y>=state.origin.y+6&&p.y<=state.bounds.max.y;
 if(!inside(unit.a)||!inside(unit.b))throw Error('Register storage inside the upstairs bank');
 const columns=current.columns.map(c=>({...c,units:[...c.units]}));
 let column=columns.find(c=>c.columnId===columnId);
 if(!column){column={columnId,stallId,units:[]};columns.push(column);}
 if(column.stallId!==stallId||column.units.some(u=>u.role===unit.role))throw Error('This column role is already linked');
 column.units.push(unit);
 const ready=columns.length===columnCapacity(current)&&columns.every(c=>c.units.length===4);
 const next:ColumnRegistry={...current,revision:current.revision+1,phase:ready?'READY':'BUILDING',columns};
 validateSetup(next);
 witness.commission(state.dimension,unit);
 writeNativeRegistry(DRAFT_KEY,next);
 return next;
}

export function registeredColumnContainer(dimension:string,unit:ColumnUnitSpec):Container {
 const witness=new NativeColumnWitness().queryUnitWitness(dimension,unit);
 if(!witness.loaded||!witness.halvesMatched)throw Error('Assigned storage is unloaded, changed, or awaiting pairing verification');
 return container(dimension,unit.a);
}
