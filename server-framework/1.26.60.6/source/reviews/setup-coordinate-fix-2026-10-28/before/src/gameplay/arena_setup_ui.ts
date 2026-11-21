import {world,PlayerPermissionLevel,type Player} from '@minecraft/server';
import {ModalFormData,MessageFormData} from '@minecraft/server-ui';
import type {EconomyPlatform} from './types.js';
import {ARENA_PROFILE} from '../runtime/arena_profile.js';
import {arenaPoint,arenaPlacementGeometry,type ArenaPlacement,type ArenaRotation} from '../runtime/arena_geometry.js';
import {saveCommissionedZoneConfig} from './combat_integration.js';

function integer(value:unknown):number {
 const text=String(value??'').trim();if(!/^-?\d+$/.test(text)||!Number.isSafeInteger(Number(text)))throw Error('Enter whole-number placement coordinates');return Number(text);
}
/** Read-only world survey. This does not place, clear or remodel anything. */
export function verifyPlacedArena(placement:ArenaPlacement):void {
 const geometry=arenaPlacementGeometry(placement),dimension=world.getDimension(placement.dimension);
 for(const anchor of ARENA_PROFILE.anchors){
  const center=arenaPoint(placement.origin,placement.rotation,{x:anchor.x+.5,y:anchor.y,z:anchor.z+.5});
  const point={x:Math.floor(center.x),y:center.y,z:Math.floor(center.z)};
  if(dimension.getBlock(point)?.typeId!==anchor.typeId)throw Error(`Arena structure does not match at ${point.x},${point.y},${point.z}; check the minimum corner and rotation`);
 }
 for(const point of [geometry.safePlazaSpawn,...geometry.arenaTeamSpawns!.team_a,...geometry.arenaTeamSpawns!.team_b]){
  const p={x:Math.floor(point.x),y:Math.floor(point.y),z:Math.floor(point.z)};
  if(!dimension.getBlock(p)?.isAir||!dimension.getBlock({...p,y:p.y+1})?.isAir||!dimension.getBlock({...p,y:p.y-1})?.isSolid)throw Error('A fighter or entryway standing position is unloaded, obstructed or unsupported');
 }
 // Bound the read-only survey to the43×43structure footprint and its height.
 for(const player of world.getAllPlayers())if(player.dimension.id===placement.dimension&&player.location.x>=placement.origin.x&&player.location.x<placement.origin.x+43&&player.location.z>=placement.origin.z&&player.location.z<placement.origin.z+43&&player.location.y>=placement.origin.y&&player.location.y<placement.origin.y+27)throw Error('Everyone must leave the arena footprint before commissioning');
}
export async function openArenaSetup(player:Player,platform:EconomyPlatform):Promise<void>{
 const valid=()=>player.isValid&&player.playerPermissionLevel===PlayerPermissionLevel.Operator&&platform.bank.isMaintenance()&&player.dimension.id==='minecraft:overworld';
 if(!valid()){player.sendMessage('§cEnable bank maintenance and use an Overworld operator account before arena setup.');return;}
 try{
  const response=await new ModalFormData().title('Register placed arena').textField('Minimum bounding-box X','Whole number').textField('Minimum bounding-box Y','Whole number').textField('Minimum bounding-box Z','Whole number')
   .dropdown('Clockwise structure rotation',['0°','90°','180°','270°'])
   .textField('Entrance checkpoint block X','Block or bed that fighters will use')
   .textField('Entrance checkpoint block Y','Whole number')
   .textField('Entrance checkpoint block Z','Whole number').show(player);
  if(response.canceled||!response.formValues||!valid())return;
  const rotation=[0,90,180,270][Number(response.formValues[3])];if(rotation===undefined)throw Error('Choose a valid structure rotation');
  const placement:ArenaPlacement={version:1,dimension:'minecraft:overworld',origin:{x:integer(response.formValues[0]),y:integer(response.formValues[1]),z:integer(response.formValues[2])},rotation:rotation as ArenaRotation,sourceSha256:ARENA_PROFILE.sourceSha256};
  const geometry={...arenaPlacementGeometry(placement),arenaCheckpoint:{x:integer(response.formValues[4]),y:integer(response.formValues[5]),z:integer(response.formValues[6])}};
  const verifyCheckpoint=()=>{
   const block=world.getDimension(placement.dimension).getBlock(geometry.arenaCheckpoint);
   if(!block||(!block.isSolid&&block.typeId!=='minecraft:bed'))throw Error('Select a loaded solid entrance block or bed for the checkpoint');
  };
  verifyCheckpoint();
  verifyPlacedArena(placement);
  const confirm=await new MessageFormData().title('Confirm arena geometry').body(`Reviewed structure:43×27×43\nMinimum corner: ${placement.origin.x}, ${placement.origin.y}, ${placement.origin.z}\nRotation: ${rotation}°\n\nThe fighting area follows the sand/gravel pit. Four fighter starts are clear. Spectators and returns use the east entryway. Personal gear wears normally.\n\nThis saves placement only. Native death/grave/respawn qualification is still required; saving does not open the arena. Restart the server to load these coordinates.`).button1('Save reviewed placement').button2('Cancel').show(player);
  if(confirm.canceled||confirm.selection!==0||!valid())return;
  verifyPlacedArena(placement);verifyCheckpoint();saveCommissionedZoneConfig(geometry);
  player.sendMessage('§aArena coordinates saved. Restart to load them. Arena play stays disabled until native qualification passes.');
 }catch(error){if(player.isValid)player.sendMessage(`§cArena setup: ${String(error)}`);}
}
