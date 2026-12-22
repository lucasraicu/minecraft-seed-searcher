import {openArenaHeightMove} from './arena_height_move_ui.js';
import {openGazeboHostSetup} from './gazebo_host_setup.js';
import {previewCivicRelocation,waitForCivicSettling} from '../runtime/civic_relocation.js';
import {PlayerPermissionLevel,type Player} from '@minecraft/server';
import {ActionFormData,ModalFormData,MessageFormData} from '@minecraft/server-ui';
import type {EconomyPlatform} from './types.js';
import {CIVIC_NAMES,civicPlacementZone,civicProfile,civicCenter,civicOriginFromCenter,civicPlacementFromGround,civicStandingOffset,type CivicPlacement,type PlaceableCivicKind} from '../runtime/civic_structures.js';
import {placeCivicStructure,surveyCivicPlacement,placementOperation,settlePlacementRegistration} from '../runtime/civic_placement.js';
import {waitForCivicRegistration,civicZones} from '../runtime/civic_zones.js';
import {ARENA_PROFILE} from '../runtime/arena_profile.js';
import {registerExistingCivic} from './civic_setup.js';
import {openArenaSetup,persistArenaPlacement} from './arena_setup_ui.js';

const placeable:PlaceableCivicKind[]=['arena','gazebo','nether_hub','map'];
/** The retired Bounty Board appears only to finish registering an interrupted older placement; never to place one. */
function bountyRecovery():boolean{try{const record=placementOperation('bounty');return !!record&&record.phase!=='REGISTERED'&&!civicZones().some(zone=>zone.kind==='bounty');}catch{return true;}}
const integer=(value:unknown)=>{const text=String(value??'').trim();if(!/^-?\d+$/.test(text)||!Number.isSafeInteger(Number(text)))throw Error('Use whole-number center X/Z coordinates and base Y');return Number(text);};
const arenaPlacement=(p:CivicPlacement)=>({version:1 as const,dimension:'minecraft:overworld',origin:p.origin,rotation:p.rotation,sourceSha256:ARENA_PROFILE.sourceSha256});

export async function openStructurePlacement(player:Player,platform:EconomyPlatform):Promise<void>{
 const allowed=()=>player.isValid&&player.playerPermissionLevel===PlayerPermissionLevel.Operator&&player.dimension.id==='minecraft:overworld'&&platform.bank.isMaintenance();
 if(!allowed()){player.sendMessage('§cEnable bank maintenance and use an Overworld operator account before structure setup.');return;}
 let selected:PlaceableCivicKind|undefined;
 try{
  const selector=new ActionFormData().title('Structure Placement').body('Choose the center X/Z and base Y for a saved structure, or register one you already loaded. Stand outside the proposed footprint.');
  const kinds=bountyRecovery()?[...placeable,'bounty' as const]:placeable;
  for(const kind of kinds)selector.button(kind==='bounty'?'Bounty Board (retired)\nFinish an earlier registration':CIVIC_NAMES[kind]);selector.button('Set Up Gazebo Hosts\nLottery & Auctions and Bounties').button('Close');
  const choice=await selector.show(player);if(choice.canceled||!allowed())return;
  if(choice.selection===kinds.length){await openGazeboHostSetup(player,platform,undefined,true);return;}
  const kind=kinds[choice.selection??-1];if(!kind)return;selected=kind;
  if(kind==='bounty'){const record=placementOperation('bounty');await registerExistingCivic(player,'bounty',record?.placement);return;}
  const record=placementOperation(kind),groundHint=kind==='arena'?'Ground / entrance Y is where players stand. On this flat world use Y=4; the reviewed arena origin is Y=1.':'Ground Y is the clear plane above the terrain. On this flat world use Y=4.';
  const savedCenter=record?civicCenter(record.placement):undefined;
  const modeForm=new ActionFormData().title(CIVIC_NAMES[kind]).body(groundHint+(savedCenter?`\n\nSaved center X/Z: ${savedCenter.x},${savedCenter.z}; base Y ${savedCenter.y}; ${record!.phase}. Use Register existing to recover; do not place it again.`:''))
   .button('Place new\nPreview, place and register').button('Register existing\nCheck a structure already in the world').button('Cancel');
  if(kind==='arena')modeForm.button('Change Saved Arena Height\nBacked-up exact relocation');
  const mode=await modeForm.show(player);
  if(mode.canceled||!allowed())return;
  if(mode.selection===3&&kind==='arena'){await openArenaHeightMove(player,platform);return;}
  if(mode.selection===1){
   if(kind==='arena'){
    const saved=await openArenaSetup(player,platform,record?arenaPlacement(record.placement):undefined);
    if(saved){const zone=civicPlacementZone({kind,origin:saved.origin,rotation:saved.rotation});await waitForCivicRegistration(zone);settlePlacementRegistration(zone);}
   }else await registerExistingCivic(player,kind,record?.placement);
   return;
  }
  if(mode.selection!==0)return;
  const result=await new ModalFormData().title(`Place ${CIVIC_NAMES[kind]}`)
   .textField('Center X','Whole number').textField('Ground / entrance Y (flat world: 4)','Whole number',{defaultValue:'4'})
   .textField('Center Z','Whole number').dropdown('Clockwise rotation',['0°','90°','180°','270°']).show(player);
  if(result.canceled||!result.formValues||!allowed())return;
  const rotation=([0,90,180,270] as const)[Number(result.formValues[3])];if(rotation===undefined)throw Error('Choose a rotation');
  const center={x:integer(result.formValues[0]),y:integer(result.formValues[1]),z:integer(result.formValues[2])},[w,,l]=civicProfile(kind).dimensions;
  const p=civicPlacementFromGround(kind,center,rotation);
  await waitForCivicSettling(civicPlacementZone(p),allowed);
  const zone=surveyCivicPlacement(p,platform.bank.getState(),{allowEntities:true}),profile=civicProfile(kind);
  const relocations=previewCivicRelocation(zone,platform.bank.getState());
  const relocationPreview=relocations.length?`\n\nMove ${relocations.length} original entities aside before placing blocks:\n`+relocations.map(row=>`${row.typeId.replace('minecraft:','')} (${row.id}): ${row.from.x.toFixed(1)},${row.from.y.toFixed(1)},${row.from.z.toFixed(1)} → ${row.to.x},${row.to.y},${row.to.z}`).join('\n'):'\nNo entities need relocation.';
  const confirm=await new MessageFormData().title(`Place ${CIVIC_NAMES[kind]}?`)
   .body(`Center X/Z: ${center.x}, ${center.z}\nGround / entrance Y: ${center.y}\nDerived structure origin Y: ${p.origin.y}\nRotation: ${rotation}°\nFootprint: X ${zone.min.x} to ${zone.max.x}, Z ${zone.min.z} to ${zone.max.z}\nHeight: Y ${zone.min.y} to ${zone.max.y}\n\n${profile.asset}\n\nPlaces the saved structure in this clear, level area, then registers protection and entry/exit feedback.${kind==='arena'?' The foundation replaces only reviewed grass, dirt, stone, gravel or sand up to the entrance support plane.':''} ${kind==='nether_hub'?'Its bottom layer replaces the grass/dirt surface. ':''}Claim conflicts and changed conditions are checked again before placement.${relocationPreview}`)
   .button1('Place and register').button2('Cancel').show(player);
  if(confirm.canceled||confirm.selection!==0||!allowed())return;
  player.sendMessage('§eChecking the footprint and claim permissions…');
  await placeCivicStructure(p,{player,allowed,relocations,bank:()=>platform.bank.getState(),afterVerification:kind==='arena'?q=>persistArenaPlacement(arenaPlacement(q)):undefined});
  if(player.isValid)player.sendMessage(`§a${CIVIC_NAMES[kind]} placed and registered: center X/Z ${center.x},${center.z}; ground / entrance Y ${center.y}; origin Y ${p.origin.y}. ${kind==='arena'?'Restart to load arena coordinates; match qualification is still required.':''}`);
 }catch(error){console.warn(`[CIVIC_PLACEMENT_UI] ${JSON.stringify({kind:selected,error:String(error)})}`);if(player.isValid)player.sendMessage(`§cStructure setup: ${String(error)}`);}
}
