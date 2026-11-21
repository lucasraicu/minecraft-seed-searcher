import {PlayerPermissionLevel,type Player} from '@minecraft/server';
import {ActionFormData,ModalFormData} from '@minecraft/server-ui';
import {mapCommission,initializeMapCommission,recordMapObservation,mapFramePoint} from '../runtime/map_commissioning.js';
import {civicFixture} from '../runtime/civic_zones.js';
import {SessionManager,isPlayerInProximity} from './validation.js';
export async function openMapSetupGuide(player:Player,anchor:{dimension:string;x:number;y:number;z:number}):Promise<void>{
 if(!player.isValid||!SessionManager.acquire(player,'world-map-guide'))return;const token=SessionManager.token(player);
 const valid=()=>{try{return player.isValid&&SessionManager.isCurrent(player,token)&&isPlayerInProximity(player,anchor,10)&&civicFixture(player.dimension.getBlock(anchor)!)==='map';}catch{return false;}};
 const operator=()=>valid()&&player.playerPermissionLevel===PlayerPermissionLevel.Operator;
 try{
  for(let step=0;step<80&&valid();step++){
   const record=mapCommission(),reports=record?.reports??[],filled=reports.filter(row=>row.filled).length,locked=reports.filter(row=>row.locked).length,mounted=reports.filter(row=>row.mounted).length,restarted=reports.filter(row=>row.restartObserved).length;
   const home=new ActionFormData().title('Server Day 0 World Map').body(`8×8 final town snapshot. Viewed from the front: row1 is the northernmost row; each row runs west→east. Continue south down the wall. Northwest top-left, southeast bottom-right.\n\n${record?'Recorded observations':'Setup not yet started'}: ${filled}/64 filled · ${locked}/64 locked · ${mounted}/64 mounted · ${restarted}/64 checked after restart.\n\nThese are operator records. World data and client pixels still require independent verification. Do not freeze Day0 until final town placement is complete.`)
    .button('Preparation & Alignment').button('Mounting Grid');if(operator())home.button('Operator Setup');home.button('Close');
   const response=await home.show(player);if(response.canceled||response.selection===undefined||!valid())return;
   if(response.selection===0){
    await new ActionFormData().title('Prepare the Final 64 Maps').body('1. Finish final town construction and register its boundaries and monument. Preserve a paired world and pack backup.\n2. Survey64distinct real maps at one uniform zoom and orientation. Verify their actual native centers and edge continuity before locking; native map snapping determines the grid. Visiting waypoints alone does not fill map pixels.\n3. Fill every map completely, compare neighboring edges and check that all64identities differ. Keep the saved town border; do not expand to a9×9grid to hide alignment errors.\n4. Lock all64maps after the final survey. Mount north→south rows, west→east across each row.\n5. Check every frame’s map identity, orientation, protection and pixels on the phone/iPad. Restart safely, then recheck all64.\n\nAn empty monument or a checklist does not complete the map. Enter a map identity only from a real world inspection record; leave unknown cells unrecorded.').button('Back').show(player);continue;
   }
   if(response.selection===2&&operator()){
    const existing=mapCommission(),setup=await new ModalFormData().title('World Map Setup').dropdown('Monument clockwise rotation',['0°','90°','180°','270°'],{defaultValueIndex:(existing?.rotation??0)/90}).toggle('Final town placement is complete',{defaultValue:existing?.townFinalReported??false}).show(player);
    if(setup.canceled||!setup.formValues||!operator())continue;
    const rotation=([0,90,180,270] as const)[Number(setup.formValues[0])];if(rotation===undefined)throw Error('Choose a rotation');
    initializeMapCommission(player,rotation,existing?.revision??0,setup.formValues[1]===true);player.sendMessage('§aMap setup recorded. No world snapshot, map pixels or Day0 freeze was created.');continue;
   }
   if(response.selection!==1)return;
   if(!record){player.sendMessage('§eAsk an Operator to set up the registered monument before using its mounting grid.');continue;}
   const rowForm=new ActionFormData().title('Mounting Rows').body('Row1contains the northernmost map coverage. Columns run west→east within each row.');
   for(let row=1;row<=8;row++)rowForm.button(`Row ${row} · ${row===1?'Northern edge':row===8?'Southern edge':'continue south'} · ${reports.filter(cell=>cell.row===row&&cell.mounted).length}/8 mounted`);rowForm.button('Back');
   const rowResponse=await rowForm.show(player);if(rowResponse.canceled||rowResponse.selection===undefined||rowResponse.selection<0||rowResponse.selection>7||!valid())continue;
   const row=rowResponse.selection+1,columnForm=new ActionFormData().title(`Row ${row}: West → East`);
   for(let column=1;column<=8;column++){const report=record.reports.find(cell=>cell.row===row&&cell.column===column),point=mapFramePoint(record,row,column);columnForm.button(`Column ${column} · ${report?`Map ${report.mapId}`:'Unrecorded'}\nFrame ${point.x},${point.y},${point.z}`);}columnForm.button('Back');
   const cellResponse=await columnForm.show(player);if(cellResponse.canceled||cellResponse.selection===undefined||cellResponse.selection<0||cellResponse.selection>7||!valid())continue;
   const column=cellResponse.selection+1,cell=record.reports.find(cell=>cell.row===row&&cell.column===column),point=mapFramePoint(record,row,column);
   if(!operator()){await new ActionFormData().title(`Map Row ${row}, Column ${column}`).body(`Frame ${point.x},${point.y},${point.z}\n${cell?`Recorded map identity: ${cell.mapId}`:'This cell has no verified observation record.'}`).button('Back').show(player);continue;}
   const observation=await new ModalFormData().title(`Record Row ${row}, Column ${column}`).textField('Actual numeric map identity from world inspection','Leave blank if not yet known',{defaultValue:cell?.mapId??''})
    .toggle('Real map filled; zoom/orientation and adjacent edges checked',{defaultValue:cell?.filled??false}).toggle('Map locked after final survey',{defaultValue:cell?.locked??false}).toggle(`Mounted in frame ${point.x},${point.y},${point.z}`,{defaultValue:cell?.mounted??false}).toggle('Same map observed in this frame after restart',{defaultValue:cell?.restartObserved??false}).show(player);
   if(observation.canceled||!observation.formValues||!operator())continue;
   recordMapObservation(player,record.revision,{row,column,mapId:String(observation.formValues[0]??''),filled:observation.formValues[1]===true,locked:observation.formValues[2]===true,mounted:observation.formValues[3]===true,restartObserved:observation.formValues[4]===true});
   player.sendMessage('§aMap observation recorded. Independent world-data and client verification is still required.');
  }
 }catch(error){if(player.isValid)player.sendMessage(`§eWorld Map: ${String(error).slice(0,300)}`);}
 finally{if(SessionManager.isCurrent(player,token))SessionManager.release(player);}
}
