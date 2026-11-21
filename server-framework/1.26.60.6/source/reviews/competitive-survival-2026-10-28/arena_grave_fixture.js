// APPENDED ONLY TO THE DISPOSABLE GRAVE ENTRY MODULE. Its existing world/system,
// grave marker list and navigation functions remain in the same pack authority.
// This simulates the owner's explicit Retrieve All / remove-empty choice through
// the actual production recovery functions; no occupied grave is cleared.
import {observeGrave as qualificationArenaObserve,recoverGrave as qualificationArenaRecover} from './grave-recovery.js';
system.afterEvents.scriptEventReceive.subscribe(event=>{
 if(event.id!=='qualification:arena_grave_retrieve'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock)return;
 let packet;
 try{
  if(event.message.length>1024)return;packet=JSON.parse(event.message);
  if(packet.version!==1||typeof packet.requestId!=='string'||!/^qualification_arena_grave_[a-z0-9_]{1,100}$/.test(packet.requestId)||typeof packet.playerId!=='string'||typeof packet.graveId!=='string')return;
  const player=world.getAllPlayers().find(value=>value.id===packet.playerId),grave=world.getEntity(packet.graveId);
  if(!player?.isValid||grave?.typeId!=='entity:grave_inventory'||!grave.hasTag(player.id))throw Error('Only the original native grave owner can retrieve');
  const point=grave.getDynamicProperty('coords')??grave.location,block=grave.dimension.getBlock(point);if(!block||!graves.includes(block.typeId))throw Error('Owned native grave marker is unavailable');
  const active=graveInventories(block);if(!active.length||active.some(value=>!value.hasTag(player.id)))throw Error('Grave marker includes another owner or unavailable custody');
  let transferred=0;
  for(const original of active){const result=qualificationArenaRecover(original,player,qualificationArenaObserve(original,player));transferred+=result.transferred;if(!result.empty)throw Error('Make room for all remaining original grave items');}
  for(const original of active){const container=original.getComponent('inventory')?.container;if(!original.hasTag(player.id)||!container)throw Error('Grave ownership changed');for(let slot=0;slot<container.size;slot++)if(container.getItem(slot))throw Error('Cannot remove an occupied native grave');}
  for(const original of active)original.setDynamicProperty('economy:retrieving',true);
  block.dimension.setBlockType(block.location,'minecraft:air');if(!block.dimension.getBlock(block.location)?.isAir)throw Error('Empty native grave marker removal failed');
  for(const original of active){const id=original.id;original.remove();forgetGrave(id);}markLegacyCleared(player.id,block.dimension.id,block.location.x,block.location.y,block.location.z);
  world.getDimension('minecraft:overworld').runCommand('scriptevent qualification:arena_grave_retrieved '+JSON.stringify({version:1,requestId:packet.requestId,ready:true,playerId:packet.playerId,graveId:packet.graveId,transferred}));
 }catch(error){if(packet?.requestId)world.getDimension('minecraft:overworld').runCommand('scriptevent qualification:arena_grave_retrieved '+JSON.stringify({version:1,requestId:packet.requestId,ready:false,reason:String(error)}));}
});
