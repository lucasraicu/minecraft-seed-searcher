import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,system,ScriptEventSource} from './mock_minecraft.js';
import {requireCivicClaimClearance} from '../../src/runtime/civic_placement_claims.js';
import {civicPlacementZone} from '../../src/runtime/civic_structures.js';

test('placement clearance ignores forged, mismatched and late acknowledgements; timeout is fail-closed',async()=>{
 const get=(world as any).getDimension,timeout=system.runTimeout,clear=system.clearRun;
 const timers:Array<()=>void>=[];let request:any;
 (world as any).getDimension=()=>({runCommand:(command:string)=>{request=JSON.parse(command.slice(command.indexOf(' {')+1));}});
 (system as any).runTimeout=(fn:()=>void)=>{timers.push(fn);return timers.length;};system.clearRun=()=>{};
 const zone=civicPlacementZone({kind:'gazebo',origin:{x:0,y:4,z:0},rotation:0});
 const emit=(sourceType:any,data:any,sourceEntity?:any)=>{for(const fn of (system.afterEvents.scriptEventReceive as any).listeners)fn({id:'economy:civic_placement_check_ack',sourceType,sourceEntity,message:JSON.stringify(data)});};
 try{
  let settled=false;const promise=requireCivicClaimClearance(zone).then(()=>{settled=true;});const correct={requestId:request.requestId,bounds:request.bounds,ready:true};
  emit(ScriptEventSource.Entity,correct);emit(ScriptEventSource.Server,correct,{});emit(ScriptEventSource.Server,{...correct,bounds:'wrong'});emit(ScriptEventSource.Server,{...correct,requestId:'wrong'});
  await Promise.resolve();assert.equal(settled,false);emit(ScriptEventSource.Server,correct);await promise;assert(settled);
  const timed=requireCivicClaimClearance(zone);timers.at(-1)!();await assert.rejects(timed,/timed out.*no structure was placed/);
  emit(ScriptEventSource.Server,{requestId:request.requestId,bounds:request.bounds,ready:true});
  const fresh=requireCivicClaimClearance(zone);emit(ScriptEventSource.Server,{requestId:request.requestId,bounds:request.bounds,ready:false,error:'overlap'});await assert.rejects(fresh,/overlap/);
 }finally{(world as any).getDimension=get;system.runTimeout=timeout;system.clearRun=clear;}
});
