import {world,system,GameMode,ItemStack,EquipmentSlot} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {observeGrave,recoverGrave} from '../../../compatibility/vendor/grave/scripts/grave-recovery.js';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
const assert=(value,message)=>{if(!value)throw Error(message);};
const acknowledgements=new Map();
system.afterEvents.scriptEventReceive.subscribe(event=>{
 if(event.id!=='economy:arena_respawn_ack'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock)return;
 try{const packet=JSON.parse(event.message);acknowledgements.set(packet.requestId,packet);}catch{}
});
system.run(async()=>{
 const receipt={probe:'native-grave-round-trip-v1',status:'FAIL',checks:{},errors:[],liveWorldModified:false,clientFormsQualified:false};
 let player;
 try{
  const dimension=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('grave_round_trip',{dimension,from:{x:96,y:64,z:96},to:{x:143,y:110,z:143}});await wait(3);
  for(let x=118;x<=135;x++)for(let z=118;z<=123;z++)dimension.getBlock({x,y:79,z}).setType('minecraft:stone');
  assert(world.gameRules.keepInventory===true,'Actual Grave initialization did not enable its existing inventory retention rule');
  player=gameTest.spawnSimulatedPlayer({dimension,x:125,y:80,z:120},'ArenaGraveRoundTrip',GameMode.Survival);await wait(4);
  const inventory=()=>player.getComponent('minecraft:inventory').container;
  const entrance={dimension:dimension.id,x:120.5,y:80,z:120.5};
  const send=async(action,matchId,requestId)=>{
   dimension.runCommand('scriptevent economy:arena_respawn '+JSON.stringify({version:1,action,playerId:player.id,matchId,requestId,entrance}));
   await wait(5);const ack=acknowledgements.get(requestId);assert(ack?.ready===true,'Missing or negative actual Grave acknowledgement: '+JSON.stringify(ack));
  };
  player.setSpawnPoint({dimension,x:132,y:80,z:120});
  inventory().setItem(0,new ItemStack('minecraft:diamond',7));
  const sword=new ItemStack('minecraft:diamond_sword',1);sword.nameTag='Arena survivor';sword.getComponent('minecraft:durability').damage=31;
  inventory().setItem(1,sword);player.getComponent('minecraft:equippable').setEquipment(EquipmentSlot.Chest,new ItemStack('minecraft:diamond_chestplate',1));
  player.addExperience(137);const xpBefore=player.getTotalXp();
  await send('ARM','round_trip','arm1');assert(player.getSpawnPoint()?.x===120,'Actual temporary spawn did not change');
  receipt.checks.nativeGravePackAcknowledgesAdmission=true;
  await send('ACTIVATE','round_trip','activate1');
  const playerId=player.id;assert(player.kill()!==false,'Native player kill was rejected');await wait(8);
  const graves=dimension.getEntities({type:'entity:grave_inventory'}).filter(entity=>entity.hasTag(playerId));
  assert(graves.length===1,'Actual death did not create exactly one owned grave');
  const grave=graves[0],stored=grave.getComponent('minecraft:inventory').container;
  const stacks=[];for(let slot=0;slot<stored.size;slot++){const value=stored.getItem(slot);if(value)stacks.push(value);}
  assert(stacks.find(value=>value.typeId==='minecraft:diamond')?.amount===7,'Diamonds were not placed in the actual grave');
  assert(stacks.find(value=>value.typeId==='minecraft:diamond_sword')?.getComponent('minecraft:durability').damage===31,'Actual grave lost sword durability');
  assert(stacks.some(value=>value.typeId==='minecraft:diamond_chestplate'),'Actual grave lost equipped armor');
  assert(dimension.getEntities({type:'minecraft:xp_orb'}).length===0,'Arena death produced XP orbs');
  receipt.checks.nativeActualDeathPreservesXpAndGraveItems=true;
  assert(player.respawn()!==false,'Simulated player could not respawn');await wait(8);
  receipt.respawn={location:player.location,spawn:player.getSpawnPoint(),xpBefore,xpAfter:player.getTotalXp()};
  assert(player.getTotalXp()===xpBefore,'Arena respawn lost or duplicated fractional XP');
  assert(Math.abs(player.location.x-entrance.x)<0.1&&Math.abs(player.location.z-entrance.z)<0.1&&player.getSpawnPoint()?.x===132,'Arena return or prior home restoration failed');
  receipt.checks.nativeActualRespawnRestoresHome=true;
  const result=recoverGrave(grave,player,observeGrave(grave,player));assert(result.empty&&result.transferred===9,'Actual grave collection lost or duplicated items');
  let diamonds=0;for(let slot=0;slot<inventory().size;slot++){const value=inventory().getItem(slot);if(value?.typeId==='minecraft:diamond')diamonds+=value.amount;}
  assert(diamonds===7,'Actual native grave recovered incorrect diamond quantity');
  receipt.checks.nativeOriginalGraveContentsRecovered=true;
  grave.setDynamicProperty('economy:retrieving',true);dimension.setBlockType(grave.location,'minecraft:air');grave.remove();
  await send('ARM','survivor','arm2');await send('FINISH','survivor','finish2');await wait(3);assert(player.getSpawnPoint()?.x===132,'Survivor home spawn was not restored');
  player.setSpawnPoint(undefined);await send('ARM','unset','arm3');await send('FINISH','unset','finish3');await wait(3);assert(player.getSpawnPoint()===undefined,'Unset prior spawn was not restored');
  receipt.checks.nativeSurvivorAndUnsetSpawnRestore=true;receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{try{player?.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
