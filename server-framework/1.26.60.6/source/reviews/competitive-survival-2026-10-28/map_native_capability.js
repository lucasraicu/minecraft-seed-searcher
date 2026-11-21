// Disposable native map-format research, never a final-town snapshot.
import {world,system,GameMode,ItemStack,BlockPermutation} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
system.run(async()=>{
 const receipt={probe:'native-map-item-capability-v1',status:'FAIL',checks:{},errors:[],fixtureOnly:true,clientTested:false,finalTownSnapshot:false};let player;
 try{
  const dimension=world.getDimension('minecraft:overworld');await world.tickingAreaManager.createTickingArea('map_capability',{dimension,from:{x:0,y:-64,z:0},to:{x:31,y:319,z:31}});await wait(3);
  const samples=[[4,4],[14,4],[4,14],[14,14],[8,8],[10,8]].map(([x,z])=>dimension.getTopmostBlock({x,z}));if(samples.some(block=>!block))throw Error('Native sample terrain is not loaded');const floor=Math.max(...samples.map(block=>block.location.y))+4;if(floor>314)throw Error('Native sample terrain is too high');
  for(let x=4;x<=14;x++)for(let z=4;z<=14;z++)dimension.getBlock({x,y:floor,z}).setType('minecraft:stone');
  player=gameTest.spawnSimulatedPlayer({dimension,x:8.5,y:floor+1,z:8.5},'NativeMapCapability',GameMode.Survival);await wait(3);
  player.setItem(new ItemStack('minecraft:empty_map',1),0,true);receipt.nativeUseAccepted=player.useItemInSlot(0);await wait(2);player.stopUsingItem();await wait(20);
  const inventory=player.getComponent('minecraft:inventory').container,items=Array.from({length:inventory.size},(_,slot)=>({slot,item:inventory.getItem(slot)})).filter(row=>row.item);receipt.observedItems=items.map(row=>({slot:row.slot,type:row.item.typeId,count:row.item.amount}));
  const filled=items.filter(row=>row.item.typeId==='minecraft:filled_map');if(filled.length!==1||filled[0].item.amount!==1)throw Error('Actual native empty-map use did not create exactly one filled map');
  const point={x:10,y:floor+1,z:8},block=dimension.getBlock(point);if(!block.isAir)throw Error('Native map witness cell occupied');block.setPermutation(BlockPermutation.resolve('minecraft:chest',{facing_direction:2}));
  const target=block.getComponent('minecraft:inventory').container;inventory.moveItem(filled[0].slot,0,target);if(inventory.getItem(filled[0].slot)||target.getItem(0)?.typeId!=='minecraft:filled_map')throw Error('Native original map witness transfer failed');
  receipt.witness={dimension:dimension.id,...point,slot:0};receipt.checks.nativeMapOriginalCreatedByUse=true;receipt.checks.nativeMapOriginalInWitness=true;receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{try{player?.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
