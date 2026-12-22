import {world,system,BlockPermutation,type Container} from '@minecraft/server';
import type {BankState} from './bank.js';
import {computeChecksum,utf8ByteLength} from '../core/storage.js';
import type {ColumnRegistry,ColumnUnitSpec} from '../core/player_storage_columns.js';
import {validateColumnRegistry} from '../core/player_storage_columns.js';
import {NativeColumnWitness,readColumnSetup,linkPlacedColumnUnit,beginColumnExpansion} from './player_columns.js';
import {readStorageRegistry,registerColumnMarketStorage,type Point} from './bank_storage.js';
import {BANK_SETUP_BAYS,BANK_SETUP_TEMPLATE_SHA256} from './bank_setup_layout.js';

const KEY='economy:finish_bank_setup';
type PairPhase='PLANNED'|'INTENT'|'PLACED'|'VERIFIED'|'LINKED';
interface SetupJournal {version:1;signature:string;phase:'BUILDING'|'STORAGE_READY';retainedPairs?:80;pairs:Array<{id:string;phase:PairPhase}>;}
export interface FinishBankSetupPort {
  /** Must recheck actual operator/session, current origin/hash and maintenance. */
  assertAuthorized():void;
  /** Publishes into PlayerServices using its existing financial gateway. */
  publishServices(registry:ColumnRegistry):void;
  verifyServices(registry:ColumnRegistry):boolean;
  progress?(completed:number,total:number):void;
}
const point=(p:Point)=>`${p.x},${p.y},${p.z}`;
const absolute=(state:BankState,p:Point):Point=>({x:state.origin.x+p.x,y:state.origin.y+p.y,z:state.origin.z+p.z});
const units=(state:BankState)=>BANK_SETUP_BAYS.flatMap(b=>b.units.map(unit=>({bay:b,unit:{...unit,a:absolute(state,unit.a),b:absolute(state,unit.b)}})));
const signature=(state:BankState)=>computeChecksum(JSON.stringify({state,template:BANK_SETUP_TEMPLATE_SHA256,bays:BANK_SETUP_BAYS}));
const legacySignature=(state:BankState)=>computeChecksum(JSON.stringify({state,template:BANK_SETUP_TEMPLATE_SHA256,bays:BANK_SETUP_BAYS.slice(0,20)}));
const nextTick=()=>new Promise<void>(resolve=>system.runTimeout(resolve,2));
function bound(state:BankState):void {
  if(state.dimension!=='minecraft:overworld'||state.structureHash!==BANK_SETUP_TEMPLATE_SHA256)throw Error('Register the current bank template before finishing setup');
  if(![state.origin.x,state.origin.y,state.origin.z].every(Number.isSafeInteger))throw Error('Invalid bank origin');
  for(const {unit} of units(state))for(const p of [unit.a,unit.b])if(p.x<=state.bounds.min.x||p.x>=state.bounds.max.x||p.z<=state.bounds.min.z||p.z>=state.bounds.max.z||p.y<state.origin.y+6||p.y+1>state.bounds.max.y)throw Error('Bay coordinates exceed protected upstairs bounds');
}
function readJournal(state:BankState):SetupJournal|undefined {
  const raw=world.getDynamicProperty(KEY);if(raw===undefined)return;
  if(typeof raw!=='string')throw Error('Invalid bank setup journal');
  const value=JSON.parse(raw) as SetupJournal,expected=units(state);
  const legacy=Array.isArray(value.pairs)&&value.pairs.length===80&&expected.length===160&&value.signature===legacySignature(state);
  if(value.version!==1||value.signature!==signature(state)&&!legacy||!['BUILDING','STORAGE_READY'].includes(value.phase)||!Array.isArray(value.pairs)||value.pairs.length!==expected.length&&!legacy||
    value.pairs.some((p,i)=>p.id!==expected[i].unit.unitId||!['PLANNED','INTENT','PLACED','VERIFIED','LINKED'].includes(p.phase))||
    (value.phase==='STORAGE_READY'&&value.pairs.some(p=>p.phase!=='LINKED'))||
    (value.retainedPairs!==undefined&&(value.retainedPairs!==80||legacy||value.pairs.slice(0,80).some(p=>p.phase!=='LINKED'))))throw Error('Bank setup journal does not match this placement; inspect before continuing');
  if(legacy)return {...value,...(value.phase==='STORAGE_READY'?{retainedPairs:80 as const}:{}),signature:signature(state),phase:'BUILDING',pairs:[...value.pairs,...expected.slice(80).map(({unit})=>({id:unit.unitId,phase:'PLANNED' as const}))]};
  return value;
}
function save(value:SetupJournal):void {
  const raw=JSON.stringify(value);if(utf8ByteLength(raw)>30000)throw Error('Bank setup journal exceeds persistence limit');
  world.setDynamicProperty(KEY,raw);if(world.getDynamicProperty(KEY)!==raw)throw Error('Bank setup journal write could not be verified');
}
function containers(state:BankState,unit:ColumnUnitSpec):[Container,Container] {
  return [unit.a,unit.b].map(p=>{
    const block=world.getDimension(state.dimension).getBlock(p),container=block?.getComponent('minecraft:inventory')?.container;
    if(block?.typeId!=='minecraft:chest'||block.permutation.getState('facing_direction')!==unit.facing||container?.size!==54)throw Error(`Pair ${unit.unitId} is missing, changed or not joined`);
    return container;
  }) as [Container,Container];
}
function identical(a:ColumnUnitSpec,b:ColumnUnitSpec):boolean {return JSON.stringify(a)===JSON.stringify(b);}
function expectedRegistry(state:BankState,current:ColumnRegistry):void {
  const expectedUnits=new Map(units(state).map(entry=>[entry.unit.unitId,entry.unit]));
  for(const column of current.columns){
    const bay=BANK_SETUP_BAYS.find(b=>`column_${b.bayNumber}`===column.columnId&&b.stallId===column.stallId);
    if(!bay)throw Error('Existing manual columns need inspection; they will not be replaced');
    for(const unit of column.units){const expected=expectedUnits.get(unit.unitId);if(!expected||!identical(expected,unit))throw Error('Existing manual chest coordinates need inspection');}
  }
}
function preflight(state:BankState,journal?:SetupJournal,onlyIndex?:number):void {
  bound(state);const dim=world.getDimension(state.dimension),all=units(state),cells=new Set(all.flatMap(({unit})=>[point(unit.a),point(unit.b)]));
  const current=readColumnSetup(state);if(onlyIndex===undefined)expectedRegistry(state,current);
  if(journal?.retainedPairs===80&&(current.columns.length<20||current.columns.slice(0,20).some(c=>c.units.length!==4)))throw Error('Retained original bays no longer match their complete registry');
  if(!journal&&(current.columns.length||readStorageRegistry(state)))throw Error('Existing storage has no matching setup journal; inspect rather than adopt it');
  for(const [index,{unit}] of all.entries()){
    if(onlyIndex!==undefined&&index!==onlyIndex)continue;
    const phase=journal?.pairs[index].phase??'PLANNED';
    if(phase==='INTENT')throw Error(`Pair ${unit.unitId} stopped during a block write. Inspect it before resuming; no automatic adoption`);
    if(phase!=='PLANNED'){
      const [a,b]=containers(state,unit);
      if(journal?.phase!=='STORAGE_READY'&&!(journal?.retainedPairs===80&&index<80)&&(a.emptySlotsCount!==54||b.emptySlotsCount!==54))throw Error(`Pair ${unit.unitId} contains items; setup remains closed`);
      if(phase==='VERIFIED'||phase==='LINKED'){
        const witness=new NativeColumnWitness().queryUnitWitness(state.dimension,unit);
        if(!witness.loaded||!witness.halvesMatched)throw Error(`Pair ${unit.unitId} lost its native pairing receipt`);
      }
    }
    for(const p of [unit.a,unit.b]){
      const block=dim.getBlock(p),above=dim.getBlock({...p,y:p.y+1}),below=dim.getBlock({...p,y:p.y-1});
      if(!block||!above||!below)throw Error('Load all upstairs bay cells before setup');
      if(phase==='PLANNED'&&!block.isAir)throw Error(`Bay target ${point(p)} is occupied; no blocks changed`);
      if(!cells.has(point({...p,y:p.y+1}))&&!above.isAir)throw Error(`Bay lid clearance changed at ${point(p)}`);
      if(!cells.has(point({...p,y:p.y-1}))&&!below.isSolid)throw Error(`Bay floor support changed at ${point(p)}`);
      for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const q={x:p.x+dx,y:p.y,z:p.z+dz};if(point(q)===point(unit.a)||point(q)===point(unit.b))continue;
        const neighbor=dim.getBlock(q);if(!neighbor||neighbor.typeId==='minecraft:chest')throw Error(`Bay pairing gap is blocked at ${point(q)}`);
      }
    }
  }
  // Standing and reach space in front of every four-high bay stays empty.
  for(const bay of BANK_SETUP_BAYS){
    if(onlyIndex!==undefined&&Math.floor(onlyIndex/4)+1!==bay.bayNumber)continue;
    const bottom=bay.units[0],front=bottom.facing===2?{x:0,z:-1}:bottom.facing===3?{x:0,z:1}:bottom.facing===4?{x:-1,z:0}:{x:1,z:0};
    for(const p of [bottom.a,bottom.b])for(let dy=0;dy<5;dy++){
      const q=absolute(state,{x:p.x+front.x,y:p.y+dy,z:p.z+front.z});
      if(!dim.getBlock(q)?.isAir)throw Error(`Bay ${bay.bayNumber} access or label space is obstructed`);
    }
  }
}
export function previewFinishBankSetup(state:BankState):Readonly<{bays:number;pairs:number;verifiedPairs:number;resuming:boolean}> {
  const journal=readJournal(state);preflight(state,journal);
  return {bays:BANK_SETUP_BAYS.length,pairs:units(state).length,verifiedPairs:journal?.pairs.filter(p=>p.phase==='LINKED').length??0,resuming:!!journal};
}
let organizedCache:{placement:string;journal:unknown;columns:unknown;ready:boolean}|undefined;
export function organizedBankSetupReady(state:BankState):boolean {
  const placement=JSON.stringify(state),raw=world.getDynamicProperty(KEY),columns=world.getDynamicProperty('economy:column_setup');
  const paged=typeof columns==='string'&&columns.includes('"pagedRegistry":1');
  if(!paged&&organizedCache?.placement===placement&&organizedCache.journal===raw&&organizedCache.columns===columns)return organizedCache.ready;
  let ready=false;
  try{bound(state);const journal=readJournal(state),registry=readColumnSetup(state);expectedRegistry(state,registry);ready=journal?.phase==='STORAGE_READY'&&registry.phase==='READY'&&registry.columns.length===BANK_SETUP_BAYS.length;}catch{}
  organizedCache={placement,journal:raw,columns,ready};return ready;
}
let building=false;
/** Whole-bank preflight precedes all writes. Unknown partial native operations
 * remain closed, while verified completed pairs can resume without recreation. */
export async function finishBankSetup(state:BankState,port:FinishBankSetupPort):Promise<ColumnRegistry> {
  if(building)throw Error('Bank setup is already running');port.assertAuthorized();
  let journal=readJournal(state);preflight(state,journal);
  if(journal?.phase==='STORAGE_READY'){
    const current=readColumnSetup(state);validateColumnRegistry(current);
    if(!port.verifyServices(current))throw Error('Published service registry changed; inspect before reopening');return current;
  }
  building=true;
  try{
    const all=units(state);
    journal??={version:1,signature:signature(state),phase:'BUILDING',pairs:all.map(({unit})=>({id:unit.unitId,phase:'PLANNED'}))};
    save(journal);beginColumnExpansion(state,BANK_SETUP_BAYS.length===40?40:20);const witness=new NativeColumnWitness();
    for(const [index,{bay,unit}] of all.entries()){
      port.assertAuthorized();const record=journal.pairs[index];
      if(record.phase==='PLANNED'){
        // Recheck all remaining targets, including targets reached after a yield.
        preflight(state,journal,index);record.phase='INTENT';save(journal);
        const dim=world.getDimension(state.dimension),permutation=BlockPermutation.resolve('minecraft:chest' as string,{facing_direction:unit.facing});
        for(const p of [unit.a,unit.b])dim.getBlock(p)!.setPermutation(permutation);
        record.phase='PLACED';save(journal);await nextTick();
      }
      port.assertAuthorized();
      if(record.phase==='PLACED'){containers(state,unit);witness.commission(state.dimension,unit);record.phase='VERIFIED';save(journal);}
      if(record.phase==='VERIFIED'){
        const registry=readColumnSetup(state),existing=registry.columns.find(c=>c.columnId===`column_${bay.bayNumber}`)?.units.find(u=>u.unitId===unit.unitId);
        if(existing){if(!identical(existing,unit))throw Error('Column changed during setup');}
        else linkPlacedColumnUnit(state,bay.stallId,`column_${bay.bayNumber}`,unit,witness);
        record.phase='LINKED';save(journal);
      }
      port.progress?.(index+1,all.length);
    }
    port.assertAuthorized();const registry=readColumnSetup(state);validateColumnRegistry(registry);
    if(registry.phase!=='READY')throw Error('Every declared pair must finish before publication');
    registerColumnMarketStorage(state,registry);port.publishServices(registry);
    if(!port.verifyServices(registry))throw Error('Service registration did not verify');
    journal.phase='STORAGE_READY';save(journal);return registry;
  }finally{building=false;}
}
