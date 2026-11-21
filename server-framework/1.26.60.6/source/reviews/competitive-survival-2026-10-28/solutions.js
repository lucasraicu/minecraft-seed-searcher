// Explore native transfers without cloning/reconstructing customer items.
import {world,system,BlockPermutation,ItemStack,EntityDamageCause,GameMode} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
const attempt=fn=>{try{return fn()??null;}catch(error){return {error:String(error)};}};
system.run(async()=>{
 const receipt={probe:'competitive-native-solutions-v1',status:'FAIL',checks:{},errors:[],observationsOnly:true};
 const entities=[];
 try{
  const dimension=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('competitive_solutions',{dimension,from:{x:96,y:64,z:96},to:{x:143,y:100,z:143}});await wait(3);
  for(let x=118;x<=135;x++)for(let z=118;z<=123;z++)dimension.getBlock({x,y:78,z}).setType('minecraft:stone');
  const shelf=dimension.getBlock({x:130,y:80,z:120}),counter=dimension.getBlock({x:130,y:79,z:120});
  counter.setType('minecraft:stone');shelf.setType('minecraft:birch_shelf');
  const hopper=dimension.getBlock({x:131,y:80,z:120});hopper.setPermutation(BlockPermutation.resolve('minecraft:hopper',{facing_direction:4,toggle_bit:false}));await wait(3);
  receipt.replaceCommand=attempt(()=>dimension.runCommand('replaceitem block 130 80 120 slot.container 0 arrow 1'));
  // Restore the disposable shelf to known empty state after the command experiment.
  shelf.setType('minecraft:air');shelf.setType('minecraft:birch_shelf');await wait(2);
  const native=hopper.getComponent('minecraft:inventory')?.container;
  if(!native)throw Error('Native hopper inventory missing');
  const sample=new ItemStack('minecraft:shield',1);sample.nameTag='Actual custody witness';sample.setLore(['Exact original sample']);
  sample.setDynamicProperty('economy:sample_probe','original');sample.getComponent('minecraft:durability').damage=7;
  native.setItem(0,sample);await wait(14);
  receipt.hopperInsert={remaining:native.getItem(0)?.typeId??null,shelfComponents:shelf.getComponents().map(c=>c.typeId)};
  const stack=shelf.getItemStack(1,true);
  receipt.shelfItemWithData={typeId:stack?.typeId??null,components:stack?.getComponents().map(c=>c.typeId)??[],inventorySize:stack?.getComponent('minecraft:inventory')?.container?.size??null};
  const cart=dimension.spawnEntity('minecraft:hopper_minecart',{x:130.5,y:79.5,z:120.5});entities.push(cart);
  const output=cart.getComponent('minecraft:inventory')?.container;
  if(!output)throw Error('Hopper minecart inventory unavailable');
  for(let i=0;i<24;i++){cart.teleport({x:130.5,y:79.5,z:120.5});cart.clearVelocity();await wait(1);if(output.emptySlotsCount<output.size)break;}
  let observed;
  for(let i=0;i<output.size;i++)if(output.getItem(i)){const item=output.getItem(i);observed={typeId:item.typeId,amount:item.amount,name:item.nameTag,lore:item.getLore(),marker:item.getDynamicProperty('economy:sample_probe'),damage:item.getComponent('minecraft:durability')?.damage};}
  receipt.minecartExtraction={observed:observed??null,location:cart.location,inputEmpty:native.emptySlotsCount===native.size};
  receipt.checks.nativeShelfCustodyRoundTrip=!!observed&&observed.typeId==='minecraft:shield'&&observed.amount===1&&observed.name==='Actual custody witness'&&observed.marker==='original'&&observed.damage===7&&native.emptySlotsCount===native.size;
  // Query actual available health attributes rather than infer remaining shield.
  const player=gameTest.spawnSimulatedPlayer({dimension,x:120.5,y:79,z:120.5},'HealthAttributeProbe',GameMode.Survival);entities.push(player);await wait(3);
  player.addEffect('absorption',600,{amplifier:1});await wait(2);
  receipt.playerComponents=player.getComponents().map(c=>c.typeId);
  receipt.absorptionQueries=Object.fromEntries(['minecraft:absorption','minecraft:absorption_health','minecraft:absorption_amount','minecraft:attributes'].map(id=>[id,attempt(()=>{const c=player.getComponent(id);return c?{value:c.currentValue,type:c.typeId}:null;})]));
  const health=player.getComponent('minecraft:health');receipt.health={min:health.effectiveMin,max:health.effectiveMax};
  receipt.minHealthEntity=attempt(()=>{
   const test=dimension.spawnEntity('qualification:minimum_health',{x:122,y:79,z:120});entities.push(test);
   const hp=test.getComponent('minecraft:health');const min=hp.effectiveMin;test.applyDamage(100,{cause:EntityDamageCause.entityAttack});return {min,after:hp.currentValue,valid:test.isValid};
  });
  receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{for(const e of entities)try{if(e.typeId==='minecraft:player')e.disconnect();else e.remove();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
