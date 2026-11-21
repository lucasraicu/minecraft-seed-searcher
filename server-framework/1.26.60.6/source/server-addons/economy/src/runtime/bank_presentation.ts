import {BlockPermutation,world,type Block,type Dimension} from '@minecraft/server';
import type {BankState} from './bank.js';
import {BANK_LAYOUT} from './layout.js';
import {BANK_SCREENS,BANK_FACADE_CLEANUP} from './bank_screens_layout.js';

const BEFORE_SCREENS='66b94034a582b124c6fd75f362f86b37d46251872d95e892b387a78b9edb44e2';
const BEFORE_FACADE='f422ba031a0e3ea617972f274add22061f24fbe19eb15af20da8fd71f5466253';
function cleanFacade(state:BankState,newHash:string,dimension:Dimension):BankState{
 if(newHash!==BANK_LAYOUT.structureHash)throw Error('Exterior target does not match active template');
 if(world.getDynamicProperty('bedrock_econ:commissioned')===true&&world.getDynamicProperty('bedrock_econ:maintenance_mode')!==true)throw Error('Enable maintenance before exterior cleanup');
 const changes=BANK_FACADE_CLEANUP.map(cell=>{
  const block=dimension.getBlock({x:state.origin.x+cell.x,y:state.origin.y+cell.y,z:state.origin.z+cell.z});
  if(!block||block.typeId!==cell.expected)throw Error(`Exterior fixture changed at ${cell.x},${cell.y},${cell.z}; no blocks changed`);
  const inventory=block.getComponent('minecraft:inventory')?.container;
  if(inventory&&inventory.emptySlotsCount!==inventory.size)throw Error('Exterior ATM contains items; remove them before cleanup');
  return {block,before:block.permutation,after:BlockPermutation.resolve(cell.replacement)};
 });
 const done:typeof changes=[];
 try{
  for(const change of changes){done.push(change);change.block.setPermutation(change.after);}
  const next={...state,structureHash:newHash};world.setDynamicProperty('bedrock_econ:bank_state',JSON.stringify(next));
  if(world.getDynamicProperty('bedrock_econ:bank_state')!==JSON.stringify(next))throw Error('Exterior template binding failed');return next;
 }catch(error){for(const change of done.reverse())try{change.block.setPermutation(change.before);}catch{}world.setDynamicProperty('bedrock_econ:bank_state',JSON.stringify(state));throw error;}
}
function installScreens(state:BankState,newHash:string,dimension:Dimension):BankState{
 if(world.getDynamicProperty('bedrock_econ:maintenance_mode')!==true)throw Error('Enable maintenance before installing wall screens');
 if(newHash!==BANK_LAYOUT.structureHash)throw Error('Screen target does not match active layout');
 const writes:Array<{block:Block;before:BlockPermutation;after:BlockPermutation}>=[];
 for(const screen of BANK_SCREENS)for(let row=0;row<screen.height;row++)for(let col=0;col<screen.width;col++){
  const x=screen.x+(screen.id==='requests'?col:0),y=screen.y+row,z=screen.z+(screen.id==='requests'?0:col);
  const block=dimension.getBlock({x:state.origin.x+x,y:state.origin.y+y,z:state.origin.z+z});
  const backing=dimension.getBlock({x:state.origin.x+x+(screen.direction==='east'?-1:screen.direction==='west'?1:0),y:state.origin.y+y,z:state.origin.z+z+(screen.direction==='south'?-1:0)});
  const legacy=screen.id==='requests'&&x===4&&y===3;
  if(!block||(!block.isAir&&!(legacy&&block.typeId===screen.typeId))||backing?.typeId!=='minecraft:quartz_block')throw Error(`Wall screen cell or backing changed at ${x},${y},${z}; no blocks changed`);
  const edge=(col===0?1:0)|(col===screen.width-1?2:0)|(row===0?4:0)|(row===screen.height-1?8:0);
  writes.push({block,before:block.permutation,after:BlockPermutation.resolve(screen.typeId,{'minecraft:cardinal_direction':screen.direction,'economy:screen_edge':edge})});
 }
 for(const [x,y,z,type] of [[3,2,22,'economy:market_board'],[31,2,22,'economy:wealth_board']] as const){
  const block=dimension.getBlock({x:state.origin.x+x,y:state.origin.y+y,z:state.origin.z+z});
  if(block?.typeId!==type)throw Error('Previous wall panel changed; no blocks changed');
  writes.push({block,before:block.permutation,after:BlockPermutation.resolve('minecraft:air')});
 }
 const done:typeof writes=[];
 try{
  for(const item of writes){done.push(item);item.block.setPermutation(item.after);}
  const next={...state,structureHash:newHash};world.setDynamicProperty('bedrock_econ:bank_state',JSON.stringify(next));
  if(world.getDynamicProperty('bedrock_econ:bank_state')!==JSON.stringify(next))throw Error('Screen presentation binding save failed');
  return next;
 }catch(error){for(const item of done.reverse())try{item.block.setPermutation(item.before);}catch{}world.setDynamicProperty('bedrock_econ:bank_state',JSON.stringify(state));throw error;}
}

export const PREVIOUS_BANK_PRESENTATION='88451233f56a096bce01d45979815906c7f0a95dc6c4d6fb87dc68a22054f982';
/** Explicit maintenance-only upgrade for the immediately preceding remodeled bank. */
export function updateBankPresentation(state:BankState,newHash:string,dimension:Dimension):BankState {
 if(state.structureHash===newHash)return state;
 if(state.structureHash===BEFORE_FACADE)return cleanFacade(state,newHash,dimension);
 if(state.structureHash===BEFORE_SCREENS)return installScreens(state,newHash,dimension);
 if(state.structureHash!==PREVIOUS_BANK_PRESENTATION)throw Error('Unsupported bank presentation; no blocks changed');
 if(world.getDynamicProperty('bedrock_econ:maintenance_mode')!==true)throw Error('Enable maintenance before updating bank presentation');
 const block=(x:number,y:number,z:number)=>{
  const b=dimension.getBlock({x:state.origin.x+x,y:state.origin.y+y,z:state.origin.z+z});
  if(!b)throw Error('Bank presentation chunk is unloaded');return b;
 };
 const pending:Array<{from:Block;to:Block;permutation:BlockPermutation}>=[];
 const matches=(b:Block,center:boolean,dx:number)=>b.typeId===(center?'minecraft:birch_stairs':'minecraft:wall_sign')&&
  b.permutation.getState(center?'weirdo_direction':'facing_direction')===(center?2:dx<0?4:5);
 // Verify all destinations and existing aligned chairs before making any changes.
 for(const x of [11,15,19,23,27]){
  for(const z of [11,12]){
   if(z===11&&block(x,1,z).typeId!=='minecraft:birch_stairs')throw Error('Staff chair changed');
   if(z===12&&(!block(x,1,z).isAir||!block(x,2,z).isAir||block(x,0,z).typeId!=='minecraft:quartz_block'))throw Error('Teller floor or clearance changed');
  }
  for(const dx of [-1,0,1]){
   const to=block(x+dx,1,17);
   if(x===15||x===23){if(!matches(to,dx===0,dx))throw Error('Aligned customer chair changed');continue;}
   const from=block(x+dx,1,16);
   if(matches(from,dx===0,dx)&&to.isAir)pending.push({from,to,permutation:from.permutation});
   else if(!(from.isAir&&matches(to,dx===0,dx)))throw Error('Customer chair source or destination changed; no blocks changed');
  }
 }
 const applied:typeof pending=[];
 try{
  for(const move of pending){
   applied.push(move);move.to.setPermutation(move.permutation);move.from.setPermutation(BlockPermutation.resolve('minecraft:air'));
  }
  const next={...state,structureHash:newHash};
  world.setDynamicProperty('bedrock_econ:bank_state',JSON.stringify(next));
  return next;
 }catch(error){
  for(const move of applied.reverse())try{move.from.setPermutation(move.permutation);move.to.setPermutation(BlockPermutation.resolve('minecraft:air'));}catch{}
  throw error;
 }
}
