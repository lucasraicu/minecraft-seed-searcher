import {world,type Block} from '@minecraft/server';
import type {BankState} from './bank.js';
import {computeChecksum,utf8ByteLength} from '../core/storage.js';
import {readColumnSetup} from './player_columns.js';
import {BANK_SETUP_BAYS,BANK_SETUP_TEMPLATE_SHA256} from './bank_setup_layout.js';
import {STOREFRONT_OFFSETS} from './storefront_layout.js';
export interface FixturePoint {x:number;y:number;z:number;}
export interface StorefrontSlot {
  slotId:string;counter:FixturePoint;shelf:FixturePoint;approach:FixturePoint;facing:'east'|'west';
}
export interface StorefrontBinding {
  bayNumber:number;stallId:string;columnId:string;slotId:string;revision:number;linkedBy:string;linkedAt:number;
}
interface StorefrontRegistry {version:1;bankSignature:string;revision:number;bindings:StorefrontBinding[];}
const KEY='economy:storefront_registry';
const coord=(p:FixturePoint)=>`${p.x},${p.y},${p.z}`;
const stamp=(bank:BankState)=>computeChecksum(JSON.stringify([bank.dimension,bank.origin,bank.structureHash]));
export function storefrontSlots(bank:BankState):readonly StorefrontSlot[] {
  return STOREFRONT_OFFSETS.map(offset=>{
    const {slotId,facing}=offset,x=bank.origin.x+offset.x,y=bank.origin.y+offset.y,z=bank.origin.z+offset.z;
    return {slotId,counter:{x,y,z},shelf:{x,y:y+1,z},approach:{x:x+(facing==='east'?1:-1),y,z},facing};
  });
}
function bankBound(bank:BankState):void {
  if(bank.dimension!=='minecraft:overworld'||bank.structureHash!==BANK_SETUP_TEMPLATE_SHA256||![bank.origin.x,bank.origin.y,bank.origin.z].every(Number.isSafeInteger))throw Error('Storefronts require the current registered bank');
}
function read(bank:BankState):StorefrontRegistry {
  bankBound(bank);const raw=world.getDynamicProperty(KEY);
  if(raw===undefined)return {version:1,bankSignature:stamp(bank),revision:1,bindings:[]};
  if(typeof raw!=='string')throw Error('Invalid storefront registry');
  const value=JSON.parse(raw) as StorefrontRegistry;
  if(value.version!==1||value.bankSignature!==stamp(bank)||!Number.isSafeInteger(value.revision)||value.revision<1||!Array.isArray(value.bindings)||value.bindings.length>BANK_SETUP_BAYS.length)throw Error('Storefront registry belongs to another bank or is corrupt');
  const bays=new Set<number>(),slots=new Set<string>(),approved=storefrontSlots(bank);
  for(const row of value.bindings){
    const bay=BANK_SETUP_BAYS.find(b=>b.bayNumber===row.bayNumber);
    if(!bay||bay.stallId!==row.stallId||row.columnId!==`column_${row.bayNumber}`||!approved.some(s=>s.slotId===row.slotId)||bays.has(row.bayNumber)||slots.has(row.slotId)||
      !Number.isSafeInteger(row.revision)||row.revision<1||typeof row.linkedBy!=='string'||!row.linkedBy||!Number.isSafeInteger(row.linkedAt)||row.linkedAt<0)throw Error('Invalid, duplicate or stale storefront binding');
    bays.add(row.bayNumber);slots.add(row.slotId);
  }
  return value;
}
export function storefrontBindings(bank:BankState):readonly StorefrontBinding[] {return read(bank).bindings.map(row=>({...row}));}
export function storefrontRevision(bank:BankState):number {return read(bank).revision;}
export function inspectStorefrontSlot(bank:BankState,slotId:string,placed:boolean):StorefrontSlot {
  bankBound(bank);const slot=storefrontSlots(bank).find(s=>s.slotId===slotId);if(!slot)throw Error('Choose a reviewed storefront position');
  const dimension=world.getDimension(bank.dimension),counter=dimension.getBlock(slot.counter),shelf=dimension.getBlock(slot.shelf);
  for(const p of [slot.counter,slot.shelf,slot.approach])if(p.x<=bank.bounds.min.x||p.x>=bank.bounds.max.x||p.z<=bank.bounds.min.z||p.z>=bank.bounds.max.z||p.y>=bank.origin.y+6)throw Error('Storefront position is outside the approved downstairs area');
  if(!counter||!shelf)throw Error('Load this storefront before setup');
  if(placed){
    if(counter.typeId!=='economy:market_stall'||shelf.typeId!=='minecraft:birch_shelf')throw Error('Place economy:market_stall with a birch shelf directly above');
    if(shelf.permutation.getState('minecraft:cardinal_direction')!==slot.facing)throw Error(`Face the birch shelf ${slot.facing}, toward the middle aisle`);
  }else if((!counter.isAir&&counter.typeId!=='economy:market_stall')||(!shelf.isAir&&shelf.typeId!=='minecraft:birch_shelf'))throw Error('This target contains another fixture; setup does not remove it');
  if(!dimension.getBlock({...slot.counter,y:slot.counter.y-1})?.isSolid)throw Error('Counter floor support is missing');
  if(!dimension.getBlock({...slot.shelf,y:slot.shelf.y+1})?.isAir)throw Error('Keep the owner-label space above the shelf clear');
  if(!dimension.getBlock(slot.approach)?.isAir||!dimension.getBlock({...slot.approach,y:slot.approach.y+1})?.isAir||!dimension.getBlock({...slot.approach,y:slot.approach.y-1})?.isSolid)throw Error('The storefront aisle must remain clear and supported');
  return slot;
}
export function bindStorefront(bank:BankState,input:{bayNumber:number;slotId:string;expectedRevision:number;operatorId:string;now:number},
  assertAuthorized:()=>void,canRelink:(stallId:string)=>boolean):StorefrontBinding {
  assertAuthorized();const registry=read(bank),bay=BANK_SETUP_BAYS.find(b=>b.bayNumber===input.bayNumber);
  if(!bay||registry.revision!==input.expectedRevision)throw Error('Storefront mapping changed; reopen the preview');
  if(!input.operatorId||input.operatorId.length>160||!Number.isSafeInteger(input.now)||input.now<0)throw Error('Invalid linking identity or time');
  const columns=readColumnSetup(bank),column=columns.columns.find(c=>c.columnId===`column_${bay.bayNumber}`&&c.stallId===bay.stallId);
  if(columns.phase!=='READY'||column?.units.length!==4)throw Error('Finish the numbered upstairs bay before linking its storefront');
  inspectStorefrontSlot(bank,input.slotId,true);
  if(registry.bindings.some(b=>b.slotId===input.slotId&&b.bayNumber!==bay.bayNumber))throw Error('This fixture already belongs to another numbered bay');
  const previous=registry.bindings.find(b=>b.bayNumber===bay.bayNumber);
  if(previous&&previous.slotId===input.slotId)return {...previous};
  if(previous&&!canRelink(bay.stallId))throw Error('Return or resolve display samples before moving this storefront');
  assertAuthorized();const binding:StorefrontBinding={bayNumber:bay.bayNumber,stallId:bay.stallId,columnId:column.columnId,slotId:input.slotId,revision:(previous?.revision??0)+1,linkedBy:input.operatorId,linkedAt:input.now};
  const next:StorefrontRegistry={...registry,revision:registry.revision+1,bindings:[...registry.bindings.filter(b=>b.bayNumber!==bay.bayNumber),binding].sort((a,b)=>a.bayNumber-b.bayNumber)};
  const raw=JSON.stringify(next);if(utf8ByteLength(raw)>30000)throw Error('Storefront registry exceeds capacity');
  world.setDynamicProperty(KEY,raw);if(world.getDynamicProperty(KEY)!==raw)throw Error('Storefront link save could not be verified; inspect before retrying');
  return {...binding};
}
export function boundStorefrontAt(bank:BankState,block:Block):{binding:StorefrontBinding;slot:StorefrontSlot}|undefined {
  if(!block||block.dimension.id!==bank.dimension)return;
  const slots=storefrontSlots(bank),slot=slots.find(s=>(block.typeId==='economy:market_stall'&&coord(block.location)===coord(s.counter))||
    (block.typeId==='minecraft:birch_shelf'&&coord(block.location)===coord(s.shelf)));
  if(!slot)return;const binding=read(bank).bindings.find(b=>b.slotId===slot.slotId);if(!binding)return;
  try{inspectStorefrontSlot(bank,slot.slotId,true);}catch{return;}
  return {binding:{...binding},slot};
}

/** A physical removal can retire only the precise mapping it inspected. */
export function unbindStorefront(bank:BankState,expected:StorefrontBinding,revision:number,canRelease:()=>boolean):void {
  const registry=read(bank),current=registry.bindings.find(row=>row.bayNumber===expected.bayNumber);
  if(registry.revision!==revision||!current||current.slotId!==expected.slotId||current.revision!==expected.revision||
    current.linkedBy!==expected.linkedBy||current.linkedAt!==expected.linkedAt||!canRelease())throw Error('Storefront ownership or shelf custody changed');
  const raw=JSON.stringify({...registry,revision:registry.revision+1,bindings:registry.bindings.filter(row=>row!==current)});
  world.setDynamicProperty(KEY,raw);
  if(world.getDynamicProperty(KEY)!==raw)throw Error('Storefront unlink could not be verified');
}

export function storefrontLabel(slotId:string):string {
  const index=STOREFRONT_OFFSETS.findIndex(slot=>slot.slotId===slotId);
  if(index<0)throw Error('Unknown storefront position');
  return `Stall ${index+1} · ${['Left wall','Right wall','Island A','Island B'][Math.floor(index/10)]}`;
}
