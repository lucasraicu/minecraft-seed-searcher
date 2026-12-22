// Test-only. Calls the installed callback with live players and constructed targets.
// This does not exercise network delivery or the native cancellation path.
import {system,world} from '@minecraft/server';
import {guard} from './ct_claim_entry.js';
system.afterEvents.scriptEventReceive.subscribe(e=>{
 if(e.id!=='qualification:entity_policy'||e.sourceType!=='Server')return;
 const dimension=world.getDimension('minecraft:overworld'),rows=[];
 for(const name of ['CTGuest','CTPlot']){
  const player=world.getAllPlayers().find(p=>p.name===name);
  for(const x of [159,161]){
   for(const [id,tool] of [['sheep','shears'],['armor_stand','iron_chestplate'],['chest_boat','stick'],['oak_chest_boat','stick'],['chest_minecart','stick'],['hopper_minecart','stick'],['cow','lead'],['cow','name_tag'],['sheep','wheat']]){
    const event={player,target:{isValid:true,typeId:'minecraft:'+id,location:{x:x+.5,y:80,z:163.5},dimension},itemStack:{typeId:'minecraft:'+tool},cancel:false};
    guard(event);
    rows.push([name,x,id,tool,event.cancel]);
   }
  }
 }
 console.warn('[CT_POLICY]'+JSON.stringify(rows));
});
