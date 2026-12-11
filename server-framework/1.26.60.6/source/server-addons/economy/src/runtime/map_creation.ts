import {BlockPermutation,ItemStack,world,type Container,type Dimension,type Vector3} from '@minecraft/server';
import type {SurveyActor} from './map_refresh.js';
import {loadTerrain,SURVEY_TERRAIN_AREA} from './map_tile_terrain.js';
import {archiveMap} from './map_archive.js';

const stationKey='economy:map_crafter_station_v1';
const parts=[
  {dx:0,dy:0,dz:-1,type:'minecraft:barrel'},
  {dx:0,dy:0,dz:0,type:'minecraft:crafter'},
  {dx:0,dy:1,dz:0,type:'minecraft:hopper'},
  {dx:1,dy:0,dz:0,type:'minecraft:redstone_block'},
] as const;

function blocks(d:Dimension,p:Vector3){
  return parts.map(part=>{
    const b=d.getBlock({x:p.x+part.dx,y:p.y+part.dy,z:p.z+part.dz});
    if(!b)throw Error('Map crafting station chunk unavailable');
    return b;
  });
}
export function stationPosition(frame:Vector3):Vector3{
  return {x:Math.floor(frame.x/16)*16+8,y:314,z:Math.floor(frame.z/16)*16+8};
}
export function savedMapStation():Vector3|undefined{
  const raw=world.getDynamicProperty(stationKey);
  if(raw===undefined)return;
  if(typeof raw!=='string')throw Error('Invalid map crafting station record');
  const pos=JSON.parse(raw);
  if(!pos||pos.y!==314||![pos.x,pos.z].every(n=>Number.isSafeInteger(n)&&Math.abs(n)<30000000&&((n%16)+16)%16===8))throw Error('Invalid map crafting station coordinates');
  return {x:pos.x,y:314,z:pos.z};
}
// The marker is written before placement. A crash midway can leave any subset of these four blocks.
export function clearMapStation(dimension:Dimension,position:Vector3):void{
  const marker=world.getDynamicProperty(stationKey);
  if(marker===undefined)return;
  if(marker!==JSON.stringify(position))throw Error('Map crafting station is bound to another location');
  const cells=blocks(dimension,position);
  if(cells.some((cell,i)=>!cell.isAir&&cell.typeId!==parts[i].type))throw Error('Map crafting station was modified; inspect it before recovery');
  for(const b of cells.reverse())if(!b.isAir)b.setType('minecraft:air');
  world.setDynamicProperty(stationKey,undefined);
}

export async function createArchivedMap(actor:SurveyActor,dimension:Dimension,archive:Container,slot:number,
  tile:{x:number;z:number},station:Vector3,wait:(t:number)=>Promise<void>,check:()=>void):Promise<void>{
  check();
  if(archive.getItem(slot))throw Error('Map tile is already archived');
  const areas=world.tickingAreaManager;
  await loadTerrain(dimension,tile.x,tile.z,0);
  let original:ItemStack;
  try{
    check();
    const top=dimension.getTopmostBlock(tile);if(!top)throw Error('Map origin unavailable');
    actor.teleport({x:tile.x+.5,y:Math.min(319,top.location.y+2),z:tile.z+.5},{dimension});
    actor.setItem(new ItemStack('minecraft:empty_map',1),0,true);
    actor.useItemInSlot(0);await wait(5);actor.stopUsingItem();await wait(20);
    check();
    const bag=actor.getComponent('minecraft:inventory')?.container;
    if(!bag)throw Error('Surveyor inventory unavailable');
    const slots=Array.from({length:bag.size},(_,i)=>i).filter(i=>bag.getItem(i)?.typeId==='minecraft:filled_map');
    if(slots.length!==1)throw Error('Expected exactly one generated map');
    original=bag.getItem(slots[0])!;bag.setItem(slots[0],undefined);
  }finally{await areas.removeTickingArea(SURVEY_TERRAIN_AREA);}
  check();
  const [out,machine,hopper,power]=blocks(dimension,station);
  if(world.getDynamicProperty(stationKey)!==undefined||[out,machine,hopper,power].some(b=>!b.isAir))throw Error('Map crafting space is occupied');
  world.setDynamicProperty(stationKey,JSON.stringify(station));
  try{
    out.setType('minecraft:barrel');machine.setPermutation(BlockPermutation.resolve('minecraft:crafter',{orientation:'north_up'}));
    hopper.setType('minecraft:hopper');
    const input=hopper.getComponent('minecraft:inventory')?.container,output=out.getComponent('minecraft:inventory')?.container;
    if(!input||!output)throw Error('Map crafting containers unavailable');
    input.setItem(0,new ItemStack('minecraft:paper',4));input.setItem(1,original);input.setItem(2,new ItemStack('minecraft:paper',4));
    for(let i=0;i<30&&input.emptySlotsCount!==input.size;i++){await wait(5);check();}
    if(input.emptySlotsCount!==input.size)throw Error('Map crafter did not accept nine ingredients');
    power.setType('minecraft:redstone_block');await wait(25);check();
    archiveMap(archive,slot,output,0);
  }finally{clearMapStation(dimension,station);}
}
