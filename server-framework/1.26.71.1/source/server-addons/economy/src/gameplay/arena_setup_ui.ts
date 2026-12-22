import {gameplayPlayers} from '../runtime/map_surveyor_identity.js';
import {saveCivicZone} from '../runtime/civic_zones.js';
import {world,PlayerPermissionLevel,type Player} from '@minecraft/server';
import {ModalFormData,MessageFormData} from '@minecraft/server-ui';
import type {EconomyPlatform} from './types.js';
import {ARENA_PROFILE} from '../runtime/arena_profile.js';
import {arenaPoint,arenaPlacementGeometry,type ArenaPlacement,type ArenaRotation} from '../runtime/arena_geometry.js';
import {saveCommissionedZoneConfig} from './combat_integration.js';
import {civicOriginFromCenter} from '../runtime/civic_structures.js';

function integer(value:unknown):number {
 const text=String(value??'').trim();if(!/^-?\d+$/.test(text)||!Number.isSafeInteger(Number(text)))throw Error('Enter whole-number placement coordinates');return Number(text);
}
/** Read-only world survey. This does not place, clear or remodel anything. */
export function verifyPlacedArena(placement:ArenaPlacement):void {
 const geometry=arenaPlacementGeometry(placement),dimension=world.getDimension(placement.dimension);
 for(const anchor of ARENA_PROFILE.anchors){
  const center=arenaPoint(placement.origin,placement.rotation,{x:anchor.x+.5,y:anchor.y,z:anchor.z+.5});
  const point={x:Math.floor(center.x),y:center.y,z:Math.floor(center.z)};
  if(dimension.getBlock(point)?.typeId!==anchor.typeId)throw Error(`Arena structure does not match at ${point.x},${point.y},${point.z}; check center X/Z, base Y and rotation`);
 }
 for(const point of [geometry.safePlazaSpawn,...geometry.arenaTeamSpawns!.team_a,...geometry.arenaTeamSpawns!.team_b,...geometry.arenaFfaSpawns!]){
  const p={x:Math.floor(point.x),y:Math.floor(point.y),z:Math.floor(point.z)};
  if(!dimension.getBlock(p)?.isAir||!dimension.getBlock({...p,y:p.y+1})?.isAir||!dimension.getBlock({...p,y:p.y-1})?.isSolid)throw Error('A fighter or entryway standing position is unloaded, obstructed or unsupported');
 }
 // Bound the read-only survey to the43×43structure footprint and its height.
 for(const player of gameplayPlayers())if(player.dimension.id===placement.dimension&&player.location.x>=placement.origin.x&&player.location.x<placement.origin.x+43&&player.location.z>=placement.origin.z&&player.location.z<placement.origin.z+43&&player.location.y>=placement.origin.y&&player.location.y<placement.origin.y+ARENA_PROFILE.dimensions[1])throw Error('Everyone must leave the arena footprint before commissioning');
}
export function persistArenaPlacement(placement:ArenaPlacement):void{
 const geometry=arenaPlacementGeometry(placement);
 saveCommissionedZoneConfig({...geometry,arenaCheckpoint:{x:Math.floor(geometry.safePlazaSpawn.x),y:geometry.safePlazaSpawn.y-1,z:Math.floor(geometry.safePlazaSpawn.z)}});
}
export async function openArenaSetup(player:Player,platform:EconomyPlatform,prefill?:ArenaPlacement):Promise<ArenaPlacement|undefined>{
 const valid=()=>player.isValid&&player.playerPermissionLevel===PlayerPermissionLevel.Operator&&platform.bank.isMaintenance()&&player.dimension.id==='minecraft:overworld';
 if(!valid()){player.sendMessage('§cEnable bank maintenance and use an Overworld operator account before arena setup.');return;}
 let attempted:ArenaPlacement|undefined,stage='placement form';
 try{
  const response=await new ModalFormData().title('Register placed arena').textField('Center X','Whole number',{defaultValue:prefill?String(prefill.origin.x+21):''}).textField('Base Y — bottom layer','Whole number',{defaultValue:prefill?String(prefill.origin.y):''}).textField('Center Z','Whole number',{defaultValue:prefill?String(prefill.origin.z+21):''})
   .dropdown('Clockwise structure rotation',['0°','90°','180°','270°'],{defaultValueIndex:prefill?prefill.rotation/90:0}).show(player);
  if(response.canceled||!response.formValues||!valid())return;
  const rotation=[0,90,180,270][Number(response.formValues[3])];if(rotation===undefined)throw Error('Choose a valid structure rotation');
  const center={x:integer(response.formValues[0]),y:integer(response.formValues[1]),z:integer(response.formValues[2])};
  const placement:ArenaPlacement={version:1,dimension:'minecraft:overworld',origin:civicOriginFromCenter(center,rotation,43,43),rotation:rotation as ArenaRotation,sourceSha256:ARENA_PROFILE.sourceSha256};
  attempted=placement;stage='derive geometry';
  const baseGeometry=arenaPlacementGeometry(placement);
  // Use the reviewed entrance floor, transformed by the same placement/rotation.
  const geometry={...baseGeometry,arenaCheckpoint:{x:Math.floor(baseGeometry.safePlazaSpawn.x),y:baseGeometry.safePlazaSpawn.y-1,z:Math.floor(baseGeometry.safePlazaSpawn.z)}};
  const verifyCheckpoint=()=>{
   const block=world.getDimension(placement.dimension).getBlock(geometry.arenaCheckpoint);
   if(!block||(!block.isSolid&&block.typeId!=='minecraft:bed'))throw Error(`The automatic entrance floor checkpoint at ${geometry.arenaCheckpoint.x},${geometry.arenaCheckpoint.y},${geometry.arenaCheckpoint.z} is unloaded or missing (found ${block?.typeId??'unloaded'}); check center X/Z, base Y and rotation`);
  };
  stage='entrance checkpoint';
  verifyCheckpoint();
  stage='placed structure survey';
  verifyPlacedArena(placement);
  const confirm=await new MessageFormData().title('Confirm arena geometry').body(`Reviewed structure:43×24×43\nCenter X/Z: ${center.x}, ${center.z}\nBase Y: ${center.y}\nRotation: ${rotation}°\n\nThe fighting area follows the sand/gravel pit. Four duel starts and eight FFA starts are clear. Spectators and returns use the schematic entryway, adjusted for rotation. Fighters accept by interacting with its floor block at ${geometry.arenaCheckpoint.x}, ${geometry.arenaCheckpoint.y}, ${geometry.arenaCheckpoint.z}. Personal gear wears normally.\n\nThis registers the existing arena only. Native death/grave/respawn qualification is still required; saving does not open the arena. Restart the server to load these coordinates.`).button1('Save reviewed placement').button2('Cancel').show(player);
  if(confirm.canceled||confirm.selection!==0||!valid())return;
  stage='confirmation survey';
  verifyPlacedArena(placement);verifyCheckpoint();persistArenaPlacement(placement);
  stage='civic registration';
  saveCivicZone({id:'civic:arena',kind:'arena',name:'Colosseum',dimension:placement.dimension,min:placement.origin,max:{x:placement.origin.x+42,y:placement.origin.y+23,z:placement.origin.z+42},fixtures:[]});
  player.sendMessage(`§aArena coordinates saved. Entrance checkpoint: ${geometry.arenaCheckpoint.x}, ${geometry.arenaCheckpoint.y}, ${geometry.arenaCheckpoint.z}. Restart to load them. Arena play stays disabled until native qualification passes.`);
  return placement;
 }catch(error){console.warn(`[ARENA_SETUP] ${JSON.stringify({status:'FAIL',stage,placement:attempted,error:String(error)})}`);if(player.isValid)player.sendMessage(`§cArena setup: ${String(error)}`);}
}
