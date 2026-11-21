import {world,system,BlockPermutation,ItemStack} from '@minecraft/server';
import {prepareDisplaySampleIdentity,markDisplaySample,restoreDisplaySample,displaySampleIdentity} from '../../server-addons/economy/src/runtime/display_sample_identity.js';
const wait=(ticks:number)=>new Promise<void>(resolve=>system.runTimeout(resolve,ticks));
system.run(async()=>{
 const receipt:any={probe:'competitive-nine-native-samples-v1',status:'FAIL',observationsOnly:true,checks:{},errors:[]},entities:any[]=[];
 try{
  const dimension=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('competitive_shelf_rotation',{dimension,from:{x:112,y:64,z:112},to:{x:143,y:100,z:143}});await wait(3);
  for(let x=123;x<=132;x++)for(let z=119;z<=121;z++)dimension.getBlock({x,y:78,z})!.setType('minecraft:stone');
  const shelf=dimension.getBlock({x:130,y:80,z:120})!,counter=dimension.getBlock({x:130,y:79,z:120})!,hopper=dimension.getBlock({x:130,y:81,z:120})!;
  counter.setType('minecraft:stone');shelf.setType('minecraft:birch_shelf');
  const toggle=(disabled:boolean)=>hopper.setPermutation(BlockPermutation.resolve('minecraft:hopper',{facing_direction:0,toggle_bit:disabled}));toggle(true);
  const storageBlock=dimension.getBlock({x:125,y:79,z:120})!,returnBlock=dimension.getBlock({x:123,y:79,z:120})!;
  storageBlock.setType('minecraft:chest');returnBlock.setType('minecraft:chest');await wait(3);
  const stored=storageBlock.getComponent('minecraft:inventory')!.container!,returned=returnBlock.getComponent('minecraft:inventory')!.container!,input=hopper.getComponent('minecraft:inventory')!.container!;
  const samples=Array.from({length:9},(_,i)=>{
   const item=new ItemStack(i<6?'minecraft:diamond':'minecraft:shield',1);if(i===6){item.nameTag='Original named shield';item.getComponent('minecraft:durability')!.damage=7;item.setDynamicProperty('economy:original','retained');}
   if(i===7)item.setLore(['Original lore']);const evidence=prepareDisplaySampleIdentity(item,`native_${i}`);return {evidence,original:displaySampleIdentity(item),marked:markDisplaySample(item,evidence)};
  });
  const id=(item:ItemStack|undefined)=>{if(!item)throw Error('Missing actual native sample');const matches=samples.filter(s=>item.getLore().includes(s.evidence.marker));if(matches.length!==1)throw Error('Ambiguous native sample identity');return samples.indexOf(matches[0]);};
  for(let i=0;i<9;i++)stored.setItem(i,samples[i].marked);
  const push=async(indices:number[])=>{
   toggle(true);for(let i=0;i<indices.length;i++){if(input.getItem(i))throw Error('Input transit slot is occupied');stored.moveItem(indices[i],i,input);}toggle(false);
   for(let tick=0;tick<40&&input.emptySlotsCount!==input.size;tick++)await wait(1);toggle(true);
   if(input.emptySlotsCount!==input.size)throw Error('Shelf did not receive all three real samples');
  };
  const extract=async(expected:number[])=>{
   const cart=dimension.spawnEntity('minecraft:hopper_minecart',{x:130.5,y:79.5,z:120.5});entities.push(cart);const output=cart.getComponent('minecraft:inventory')!.container!;
   for(let tick=0;tick<50;tick++){cart.teleport({x:130.5,y:79.5,z:120.5});cart.clearVelocity();await wait(1);if(output.size-output.emptySlotsCount===3)break;}
   const observed=Array.from({length:output.size},(_,slot)=>({slot,item:output.getItem(slot)})).filter(entry=>entry.item);
   const ids=observed.map(entry=>id(entry.item)).sort((a,b)=>a-b);
   if(JSON.stringify(ids)!==JSON.stringify([...expected].sort((a,b)=>a-b))||observed.some(entry=>entry.item!.amount!==1))throw Error('Three shelf samples were missing, merged or changed');
   return {cart,output,observed};
  };
  await push([0,1,2]);let displayed=[0,1,2];const rounds:any[]=[];
  for(const desired of [[3,4,5],[6,7,8],[0,1,2]]){
   const slots=desired.map(sample=>{for(let slot=0;slot<stored.size;slot++)if(stored.getItem(slot)&&id(stored.getItem(slot))===sample)return slot;throw Error('Hidden native sample missing');});
   toggle(true);for(let i=0;i<3;i++)stored.moveItem(slots[i],i,input);
   const pulled=await extract(displayed);
   for(let i=0;i<3;i++)pulled.output.moveItem(pulled.observed[i].slot,slots[i],stored);
   if(pulled.output.emptySlotsCount!==pulled.output.size)throw Error('Extraction transit still contains owned items');pulled.cart.remove();
   toggle(false);for(let tick=0;tick<40&&input.emptySlotsCount!==input.size;tick++)await wait(1);toggle(true);
   if(input.emptySlotsCount!==input.size)throw Error('Rotation insertion incomplete');
   const hidden=Array.from({length:stored.size},(_,slot)=>stored.getItem(slot)).filter(Boolean);if(hidden.length!==6)throw Error('Rotation used more or fewer than six hidden sample addresses');
   displayed=desired;rounds.push({displayed,hidden:hidden.map(item=>id(item)).sort((a,b)=>a-b)});
  }
  const final=await extract(displayed),sources=[{container:stored,entries:Array.from({length:stored.size},(_,slot)=>({slot,item:stored.getItem(slot)})).filter(entry=>entry.item)},
   {container:final.output,entries:final.observed}];
  const recovered:number[]=[];for(const source of sources)for(const entry of source.entries){const index=id(entry.item),restored=restoreDisplaySample(entry.item!,samples[index].evidence);source.container.setItem(entry.slot,restored);
   if(displaySampleIdentity(source.container.getItem(entry.slot)!)!==samples[index].original)throw Error('Restored native metadata differs');source.container.moveItem(entry.slot,index,returned);recovered.push(index);}
  if(final.output.emptySlotsCount!==final.output.size)throw Error('Final native extraction not empty');final.cart.remove();
  receipt.rounds=rounds;receipt.recovered=recovered.sort((a,b)=>a-b);
  receipt.checks.nineDistinctNativeSamples=recovered.length===9&&new Set(recovered).size===9;
  receipt.checks.sixHiddenThreeDisplayed=rounds.length===3&&rounds.every(r=>r.hidden.length===6&&new Set([...r.hidden,...r.displayed]).size===9);
  receipt.checks.stackableLoreMarkerPreventsMerging=returned.getItem(0)?.typeId==='minecraft:diamond'&&returned.getItem(1)?.amount===1;
  receipt.checks.originalMetadataRestored=samples.every((sample,i)=>displaySampleIdentity(returned.getItem(i)!)===sample.original);
  receipt.checks.emptyTransitWithoutShelfDestruction=input.emptySlotsCount===input.size&&stored.emptySlotsCount===stored.size&&shelf.typeId==='minecraft:birch_shelf';
  receipt.status=Object.values(receipt.checks).every(v=>v===true)?'PASS':'FAIL';
 }catch(error){receipt.errors.push(String(error));}
 finally{for(const entity of entities)try{if(entity.isValid)entity.remove();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
