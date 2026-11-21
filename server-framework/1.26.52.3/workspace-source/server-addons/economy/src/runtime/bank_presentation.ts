import {BlockPermutation,world,type Block,type Dimension} from '@minecraft/server';
import type {BankState} from './bank.js';

export const PREVIOUS_BANK_PRESENTATION='88451233f56a096bce01d45979815906c7f0a95dc6c4d6fb87dc68a22054f982';
/** Explicit maintenance-only upgrade for the immediately preceding remodeled bank. */
export function updateBankPresentation(state:BankState,newHash:string,dimension:Dimension):BankState {
 if(state.structureHash===newHash)return state;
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
