import {world,type Container,type ItemStack} from '@minecraft/server';
import {mapCommission,mapFramePoint,type MapCommissionRecord} from './map_commissioning.js';

export const MAP_ARCHIVE_KEY='economy:town_map_archive_v1';
const TYPE='economy:map_archive';

export function archiveTileSlot(row:number,column:number):number{
  if(!Number.isInteger(row)||row<1||row>8||!Number.isInteger(column)||column<1||column>8)throw Error('Choose a tile on the map wall');
  return (row-1)*8+column-1;
}
const tileName=(slot:number)=>`row ${Math.floor(slot/8)+1}, column ${slot%8+1}`;
/**
 * Map identity as far as the Script API allows. @minecraft/server 2.12 exposes no map ID, scale,
 * centre or lock state for filled maps (no map item component). What it does expose is
 * ItemStack.isStackableWith, which compares type plus item data; filled maps carry their map ID
 * in that data, so two maps that stack are the same map. Unreadable means "not provably distinct".
 */
export function sameMap(a:ItemStack|undefined,b:ItemStack|undefined):boolean{
  if(a?.typeId!=='minecraft:filled_map'||b?.typeId!=='minecraft:filled_map')return false;
  try{return a.isStackableWith(b)||b.isStackableWith(a);}catch{return true;}
}
/** The archive slot already holding this map, if any (ignoring `exceptSlot`). */
export function duplicateArchiveSlot(archive:Container,item:ItemStack,exceptSlot?:number):number|undefined{
  for(let i=0;i<archive.size;i++)if(i!==exceptSlot&&sameMap(archive.getItem(i),item))return i;
  return undefined;
}
/**
 * The archived original for a tile, checked before it may be copied, mounted or counted as redrawn:
 * exactly one filled map, not the same map as any other tile. Lock state, level-one scale and the
 * map centre are not readable from script; maps the surveyor creates are made at the tile centre,
 * and operator-archived maps still need the world inspection recorded in the map checklist.
 */
export function validateArchivedMap(archive:Container,slot:number):ItemStack{
  const item=archive.getItem(slot);
  if(item?.typeId!=='minecraft:filled_map'||item.amount!==1)throw Error(`Tile ${tileName(slot)} needs one archived filled map`);
  const other=duplicateArchiveSlot(archive,item,slot);
  if(other!==undefined)throw Error(`Tile ${tileName(slot)} holds the same map as ${tileName(other)}. Replace one of them with that tile's own map.`);
  return item;
}
export function mapCopy(archive:Container,slot:number):ItemStack{
  return validateArchivedMap(archive,slot).clone();
}
/** Keep all native map metadata; the supplied map may also be an existing original with framed copies. */
export function archiveMap(archive:Container,slot:number,source:Container,sourceSlot:number):void{
  if(archive.getItem(slot))throw Error('This tile already has an archived map');
  const item=source.getItem(sourceSlot);
  if(item?.typeId!=='minecraft:filled_map'||item.amount!==1)throw Error('Hold one filled map for this tile');
  const other=duplicateArchiveSlot(archive,item);
  if(other!==undefined)throw Error(`This map is already archived for ${tileName(other)}. Hold this tile's own map.`);
  source.moveItem(sourceSlot,slot,archive);
  if(source.getItem(sourceSlot)||archive.getItem(slot)?.typeId!=='minecraft:filled_map')throw Error('Inspect the tile and source slot before retrying');
}

export function townMapArchive(record:MapCommissionRecord,create:boolean):Container{
  const current=mapCommission();
  if(!current?.townFinalReported||current.zoneSignature!==record.zoneSignature||current.rotation!==record.rotation||current.revision!==record.revision)throw Error('Map setup changed. Reopen the wall.');
  const dimension=world.getDimension('minecraft:overworld');
  const frame=mapFramePoint(current,1,1),location={x:frame.x+.5,y:frame.y+.5,z:frame.z+.5};
  if(!dimension.getBlock(frame))throw Error('Load the map monument before opening its archive');
  const raw=world.getDynamicProperty(MAP_ARCHIVE_KEY);
  let entity;
  if(raw!==undefined){
    if(typeof raw!=='string')throw Error('Map archive binding needs operator review');
    const binding=JSON.parse(raw);
    if(!binding||binding.zone!==current.zoneSignature||binding.rotation!==current.rotation||typeof binding.id!=='string')throw Error('Map archive is bound to another monument layout');
    entity=world.getEntity(binding.id);
    if(!entity?.isValid||entity.typeId!==TYPE||entity.dimension.id!==dimension.id||Math.hypot(entity.location.x-location.x,entity.location.y-location.y,entity.location.z-location.z)>.25)throw Error('Original map archive is unavailable. Inspect the monument.');
  }else{
    if(!create)throw Error('The town map archive has not been created');
    if(dimension.getEntities({type:TYPE,location,maxDistance:2}).length)throw Error('An unbound archive needs inspection before setup');
    entity=dimension.spawnEntity<string>(TYPE,location);
    const value=JSON.stringify({zone:current.zoneSignature,rotation:current.rotation,id:entity.id});
    world.setDynamicProperty(MAP_ARCHIVE_KEY,value);
    if(world.getDynamicProperty(MAP_ARCHIVE_KEY)!==value)throw Error('Map archive binding did not save');
  }
  const container=entity.getComponent('minecraft:inventory')?.container;
  if(container?.size!==64)throw Error('Map archive inventory unavailable');
  return container;
}
