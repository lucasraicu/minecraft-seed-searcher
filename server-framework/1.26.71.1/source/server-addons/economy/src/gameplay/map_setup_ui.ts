import {mapRefreshStatus,mapTpsLimits,refreshChangedNow,refreshNow,setMapTpsLimits} from '../runtime/map_survey_controller.js';
import {formatMapRefreshStatus} from '../core/map_dirty_tiles.js';
import {changeMenuInventory} from '../runtime/menu_inventory.js';
import {archiveMap,archiveTileSlot,mapCopy,townMapArchive} from '../runtime/map_archive.js';
import {PlayerPermissionLevel,type Player} from '@minecraft/server';
import {ActionFormData,ModalFormData} from '@minecraft/server-ui';
import {mapCommission,initializeMapCommission,recordMapObservation,mapFramePoint} from '../runtime/map_commissioning.js';
import {civicFixture} from '../runtime/civic_zones.js';
import {SessionManager,isPlayerInProximity} from './validation.js';
import {buildMenu} from './ui/menu.js';
export async function openMapSetupGuide(player:Player,anchor:{dimension:string;x:number;y:number;z:number}):Promise<void>{
 if(!player.isValid||!SessionManager.acquire(player,'world-map-guide'))return;const token=SessionManager.token(player);
 const valid=()=>{try{return player.isValid&&SessionManager.isCurrent(player,token)&&isPlayerInProximity(player,anchor,10)&&civicFixture(player.dimension.getBlock(anchor)!)==='map';}catch{return false;}};
 const operator=()=>valid()&&player.playerPermissionLevel===PlayerPermissionLevel.Operator;
 try{
  for(let step=0;step<80&&valid();step++){
   const record=mapCommission(),reports=record?.reports??[],filled=reports.filter(row=>row.filled).length,locked=reports.filter(row=>row.locked).length,mounted=reports.filter(row=>row.mounted).length,restarted=reports.filter(row=>row.restartObserved).length;
   const home=new ActionFormData().title('Town Map Wall').body(`Start at the top left with the northwest tile. Work west to east across each row, then south to the next row.\n\n${filled}/64 filled · ${mounted}/64 mounted · ${restarted}/64 checked after restart.${locked?'\nLocked maps to replace for live updates: '+locked+'.':''}`)
    .button('Preparation & Alignment').button('Mounting Grid');if(operator())home.button('Operator Setup').button('Refresh map now').button('Refresh status').button('Redraw changed tiles now');home.button('Close');
   const response=await home.show(player);if(response.canceled||response.selection===undefined||!valid())return;
   if(response.selection===0){
    await showMapGuide(player);continue;
   }
   if(response.selection===2&&operator()){
    const existing=mapCommission(),setup=await new ModalFormData().title('World Map Setup').dropdown('Monument clockwise rotation',['0°','90°','180°','270°'],{defaultValueIndex:(existing?.rotation??0)/90}).toggle('Final town placement is complete',{defaultValue:existing?.townFinalReported??false}).show(player);
    if(setup.canceled||!setup.formValues||!operator())continue;
    const rotation=([0,90,180,270] as const)[Number(setup.formValues[0])];if(rotation===undefined)throw Error('Choose a rotation');
    initializeMapCommission(player,rotation,existing?.revision??0,setup.formValues[1]===true);player.sendMessage('§aMap wall setup saved. Open Mounting Grid to record the tiles.');continue;
   }
   if(response.selection===3&&operator()){
    player.sendMessage('Checking the town map and server availability.');
    void refreshNow().then(()=>{if(player.isValid)player.sendMessage('Map refresh complete.');})
     .catch(error=>{if(player.isValid)player.sendMessage(String(error));});return;
   }
   if(response.selection===4&&operator()){
    // Changed tiles redraw every 30 minutes; there is no daily time to set.
    const view=await new ActionFormData().title('Map Refresh Status').body(formatMapRefreshStatus(mapRefreshStatus())+'\n\nChanged tiles redraw at :00 and :30.').button('Back').button('Change TPS limits').show(player);
    if(view.selection!==1||!operator()||!valid())continue;
    const current=mapTpsLimits();
    const form=await new ModalFormData().title('Map Refresh TPS Limits')
     .slider('Start a refresh at or above (TPS)',10,20,{defaultValue:current.start,valueStep:1})
     .slider('Stop a refresh below (TPS)',5,19,{defaultValue:current.abort,valueStep:1}).show(player);
    if(form.canceled||!form.formValues||!operator())continue;
    try{setMapTpsLimits({start:Number(form.formValues[0]),abort:Number(form.formValues[1])});player.sendMessage('§aMap refresh TPS limits saved.');}
    catch(error){player.sendMessage('§c'+String(error).replace(/^Error: /,''));}
    continue;
   }
   if(response.selection===5&&operator()){
    player.sendMessage('Checking changed map tiles and server availability.');
    void refreshChangedNow().then(()=>{if(player.isValid)player.sendMessage('Changed map tiles redrawn.');})
     .catch(error=>{if(player.isValid)player.sendMessage(String(error));});return;
   }
   if(response.selection!==1)return;
   if(!record){player.sendMessage('§eAsk an Operator to set up the registered monument before using its mounting grid.');continue;}
   const rowForm=new ActionFormData().title('Mounting Rows').body('Row 1 contains the northernmost map coverage. Columns run west→east within each row.');
   for(let row=1;row<=8;row++)rowForm.button(`Row ${row} · ${row===1?'Northern edge':row===8?'Southern edge':'continue south'} · ${reports.filter(cell=>cell.row===row&&cell.mounted).length}/8 mounted`);rowForm.button('Back');
   const rowResponse=await rowForm.show(player);if(rowResponse.canceled||rowResponse.selection===undefined||rowResponse.selection<0||rowResponse.selection>7||!valid())continue;
   const row=rowResponse.selection+1,columnForm=new ActionFormData().title(`Row ${row}: West → East`);
   for(let column=1;column<=8;column++){const report=record.reports.find(cell=>cell.row===row&&cell.column===column),point=mapFramePoint(record,row,column);columnForm.button(`Column ${column} · ${report?`Map ${report.mapId}`:'Unrecorded'}\nFrame ${point.x},${point.y},${point.z}`);}columnForm.button('Back');
   const cellResponse=await columnForm.show(player);if(cellResponse.canceled||cellResponse.selection===undefined||cellResponse.selection<0||cellResponse.selection>7||!valid())continue;
   const column=cellResponse.selection+1,cell=record.reports.find(cell=>cell.row===row&&cell.column===column),point=mapFramePoint(record,row,column);
   if(!operator()){await new ActionFormData().title(`Map Row ${row}, Column ${column}`).body(`Frame ${point.x},${point.y},${point.z}\n${cell?`Recorded map identity: ${cell.mapId}`:'This cell has no verified observation record.'}`).button('Back').show(player);continue;}
   const action=await new ActionFormData().title(`Row ${row}, Column ${column}`)
    .button('Record map observation').button('Archive held map').button('Collect mounting copy').button('Back').show(player);
   if(action.canceled||action.selection===3||!operator())continue;
   if(action.selection===1||action.selection===2){
    const tile=archiveTileSlot(row,column),inv=player.getComponent('minecraft:inventory')?.container;
    if(!inv)throw Error('Player inventory unavailable');
    if(action.selection===1){
     const heldSlot=player.selectedSlotIndex,held=inv.getItem(heldSlot);
     if(held?.typeId!=='minecraft:filled_map'||held.amount!==1)throw Error('Select one filled map before archiving');
     const confirm=await new ActionFormData().title('Archive held map?').body(`Your held map will move to the archive for row ${row}, column ${column}. You can collect a copy for the frame.`).button('Archive map').button('Back').show(player);
     if(confirm.canceled||confirm.selection!==0||!operator())continue;
     await changeMenuInventory(player,()=>{
     if(!operator())throw Error('Reopen map setup');
     if(player.selectedSlotIndex!==heldSlot)throw Error('Selected slot changed. Reopen this tile.');
     archiveMap(townMapArchive(record,true),tile,inv,heldSlot);
     });
     player.sendMessage('Map archived for this tile.');
    }else{
     await changeMenuInventory(player,()=>{
     if(!operator())throw Error('Reopen map setup');
     let empty=0;while(empty<inv.size&&inv.getItem(empty))empty++;
     if(empty===inv.size)throw Error('Free one inventory slot for the mounting copy');
     inv.setItem(empty,mapCopy(townMapArchive(record,false),tile));
     });
     player.sendMessage(`Mount this copy in row ${row}, column ${column}.`);
    }
    continue;
   }
   if(action.selection!==0)continue;
   const observation=await new ModalFormData().title(`Record Row ${row}, Column ${column}`).textField('Actual numeric map identity from world inspection (required; cancel until it is known)','Numeric map ID',{defaultValue:cell?.mapId??''})
    .toggle('Filled and aligned with neighbouring maps',{defaultValue:cell?.filled??false}).toggle('Locked map (needs replacement for updates)',{defaultValue:cell?.locked??false}).toggle(`Mounted in frame ${point.x},${point.y},${point.z}`,{defaultValue:cell?.mounted??false}).toggle('Same map observed in this frame after restart',{defaultValue:cell?.restartObserved??false}).show(player);
   if(observation.canceled||!observation.formValues||!operator())continue;
   recordMapObservation(player,record.revision,{row,column,mapId:String(observation.formValues[0]??''),filled:observation.formValues[1]===true,locked:observation.formValues[2]===true,mounted:observation.formValues[3]===true,restartObserved:observation.formValues[4]===true});
   player.sendMessage('§aMap observation recorded. Independent world-data and client verification is still required.');
  }
 }catch(error){if(player.isValid)player.sendMessage(`§eWorld Map: ${String(error).slice(0,300)}`);}
 finally{if(SessionManager.isCurrent(player,token))SessionManager.release(player);}
}

/** The final-map procedure, one step per screen so each fits on a phone. */
const MAP_GUIDE:readonly string[]=[
 'Finish the final town and register its boundaries and monument. Keep a paired world and pack backup.',
 'At the monument, choose Refresh map now. The surveyor crafts missing maps, fills each tile and keeps the originals in the archive.',
 'Fill every map completely. Compare neighbouring edges and check all 64 identities differ. Keep the saved town border; don\'t grow to a 9×9 grid to hide alignment errors.',
 'Open Mounting Grid, choose a tile and collect its mounting copy. Leave it unlocked. Mount rows north to south and columns west to east.',
 'On phone or iPad, check every frame\'s map identity, orientation, protection and pixels. Restart safely, then check all 64 again.',
 'An empty monument or a checklist does not finish the map. Record a map identity only from a real world inspection; leave a cell unrecorded until its identity is known.',
];
async function showMapGuide(player:Player):Promise<void>{
 let step=0;
 for(let guard=0;guard<40;guard++){
  const {form,ids}=buildMenu({area:'World Map',screen:`Step ${step+1} of ${MAP_GUIDE.length}`,body:[MAP_GUIDE[step]],buttons:[],
   pager:{page:step,pages:MAP_GUIDE.length}});
  const response=await form.show(player);const id=response.canceled?'exit':ids[response.selection??-1];
  if(id==='previous')step--;else if(id==='next')step++;else return;
 }
}
