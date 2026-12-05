import {world,PlayerPermissionLevel,type Player} from '@minecraft/server';
import {ActionFormData,ModalFormData,MessageFormData} from '@minecraft/server-ui';
import {CIVIC_CATALOG} from '../runtime/civic_catalog.js';
import {saveCivicZone,civicZones,type CivicZone,type CivicPoint} from '../runtime/civic_zones.js';
const corners=new Map<string,{a?:CivicPoint;b?:CivicPoint}>();
export {civicTransform} from '../runtime/civic_structures.js';
import {civicTransform,civicOriginFromCenter,CIVIC_NAMES} from '../runtime/civic_structures.js';
import {waitForCivicRegistration} from '../runtime/civic_zones.js';
import {settlePlacementRegistration} from '../runtime/civic_placement.js';
export async function openCivicSetup(player:Player):Promise<void>{
 const allowed=()=>player.isValid&&player.playerPermissionLevel===PlayerPermissionLevel.Operator;
 if(!allowed())return;
 const choices=['Mark town corner 1 here','Mark town corner 2 here','Review and save town corners','Register placed civic structure','View current zones'];
 const form=new ActionFormData().title('Civic town setup').body('Town boundaries come from your two marked corners. Structures must already be placed before registration. No structures or currency are created here.');
 for(const label of choices)form.button(label);
 const result=await form.show(player);if(result.canceled||!allowed())return;
 if(result.selection===0||result.selection===1){
  if(player.dimension.id!=='minecraft:overworld')throw Error('Mark town corners in the Overworld');
  const marked=corners.get(player.id)??{};marked[result.selection===0?'a':'b']={x:Math.floor(player.location.x),y:Math.floor(player.location.y),z:Math.floor(player.location.z)};corners.set(player.id,marked);
  player.sendMessage(`§aTown corner ${result.selection+1} marked at ${Math.floor(player.location.x)}, ${Math.floor(player.location.z)}. Mark the other corner, then review and save.`);return;
 }
 if(result.selection===2){
  const {a,b}=corners.get(player.id)??{};if(!a||!b)throw Error('Mark both town corners first');
  const zone:CivicZone={id:'civic:town',kind:'town',name:'Central Town',dimension:'minecraft:overworld',min:{x:Math.min(a.x,b.x),y:-64,z:Math.min(a.z,b.z)},max:{x:Math.max(a.x,b.x),y:319,z:Math.max(a.z,b.z)},fixtures:[]};
  const response=await new MessageFormData().title('Save Central Town boundary').body(`X ${zone.min.x} to ${zone.max.x}\nZ ${zone.min.z} to ${zone.max.z}\n${zone.max.x-zone.min.x+1} × ${zone.max.z-zone.min.z+1} blocks, full world height.\n\nThis protects the town; it does not place buildings. Your marked corners should encompass the civic structures.`).button1('Save town boundary').button2('Cancel').show(player);
  if(!response.canceled&&response.selection===0&&allowed()){saveCivicZone(zone);player.sendMessage('§aTown boundary submitted. Protection activates after the Land Claim bridge confirms it; check server diagnostics for rejection.');}return;
 }
 if(result.selection===4){player.sendMessage(JSON.stringify(civicZones().map(z=>({name:z.name,min:z.min,max:z.max,dimension:z.dimension}))));return;}
 if(result.selection!==3)return;
 await registerExistingCivic(player);
}
export async function registerExistingCivic(player:Player,fixedKind?:keyof typeof CIVIC_CATALOG,prefill?:{origin:CivicPoint;rotation:number}):Promise<void>{
 const dimension=player.dimension.id,allowed=()=>player.isValid&&player.playerPermissionLevel===PlayerPermissionLevel.Operator&&player.dimension.id===dimension;
 if(!allowed())return;
 // The retired Bounty Board is registered only through its explicit recovery entry, never offered as a new structure.
 const kinds=(Object.keys(CIVIC_CATALOG) as Array<keyof typeof CIVIC_CATALOG>).filter(kind=>kind!=='bounty');
 const dimensions=fixedKind?CIVIC_CATALOG[fixedKind].dimensions:undefined;
 const center=prefill&&dimensions?{x:prefill.origin.x+Math.floor((prefill.rotation%180?dimensions[2]:dimensions[0])/2),y:prefill.origin.y,z:prefill.origin.z+Math.floor((prefill.rotation%180?dimensions[0]:dimensions[2])/2)}:undefined;
 const form=new ModalFormData().title('Register placed civic structure');
 if(!fixedKind)form.dropdown('Structure',kinds.map(k=>CIVIC_NAMES[k]));
 form.textField('Center X','Whole number',{defaultValue:center?String(center.x):''})
  .textField('Base Y — bottom layer','Whole number',{defaultValue:center?String(center.y):''})
  .textField('Center Z','Whole number',{defaultValue:center?String(center.z):''})
  .dropdown('Clockwise rotation',['0°','90°','180°','270°'],{defaultValueIndex:prefill?prefill.rotation/90:0});
 const m=await form.show(player);if(m.canceled||!m.formValues||!allowed())return;
 const offset=fixedKind?0:1,kind=fixedKind??kinds[Number(m.formValues[0])];if(!kind)throw Error('Choose a structure');
 const values=m.formValues.slice(offset,offset+3).map(v=>String(v).trim());if(values.length!==3||values.some(v=>! /^-?\d+$/.test(v)||!Number.isSafeInteger(Number(v))))throw Error('Use whole-number center coordinates and base Y');
 const rotation=[0,90,180,270][Number(m.formValues[offset+3])];if(rotation===undefined)throw Error('Choose a rotation');
 const profile=CIVIC_CATALOG[kind],[w,h,l]=profile.dimensions,dim=player.dimension;
 const origin=civicOriginFromCenter({x:Number(values[0]),y:Number(values[1]),z:Number(values[2])},rotation,w,l);
 const verify=()=>{for(const anchor of [...profile.anchors,...profile.fixtures]){const p=civicTransform(anchor,origin,rotation,w,l);if(dim.getBlock(p)?.typeId!==anchor.typeId)throw Error(`Structure landmark missing at ${p.x},${p.y},${p.z}; verify origin, rotation and loaded chunks`);}};
 verify();const zone:CivicZone={id:`civic:${kind}`,kind,name:kind==='nether_hub'?'Nether Portal Hub':CIVIC_NAMES[kind],dimension:dim.id,min:origin,max:{x:origin.x+(rotation%180?l:w)-1,y:origin.y+h-1,z:origin.z+(rotation%180?w:l)-1},fixtures:profile.fixtures.map(f=>({...civicTransform(f,origin,rotation,w,l),typeId:f.typeId,service:f.service}))};
 const confirm=await new MessageFormData().title(`Register ${zone.name}`).body(`${profile.asset}\nCenter X/Z: ${values[0]},${values[2]}; base Y ${values[1]}; rotation ${rotation}°\nFootprint: X ${zone.min.x} to ${zone.max.x}, Z ${zone.min.z} to ${zone.max.z}\nVerified existing structure. Save protection and entry/exit feedback?`).button1('Register structure').button2('Cancel').show(player);
 if(!confirm.canceled&&confirm.selection===0&&allowed()){
  verify();saveCivicZone(zone);await waitForCivicRegistration(zone);settlePlacementRegistration(zone);
  if(player.isValid)player.sendMessage('§aStructure registered: protection and entry/exit feedback are ready.');
 }
}
