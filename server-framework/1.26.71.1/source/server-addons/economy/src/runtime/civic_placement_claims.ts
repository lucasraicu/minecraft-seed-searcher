import {world,system,ScriptEventSource} from '@minecraft/server';
import type {CivicZone} from './civic_zones.js';

let installed=false;
const pending=new Map<string,{bounds:string;finish:(error?:string)=>void}>();
/** Read-only query to the authoritative claim pack, correlated to these exact bounds. */
export function requireCivicClaimClearance(zone:CivicZone,relocateArenaFrom?:CivicZone):Promise<void>{
 if(pending.size)throw Error('Another placement claim check is already running');
 if(!installed){installed=true;system.afterEvents.scriptEventReceive.subscribe(event=>{
  if(event.id!=='economy:civic_placement_check_ack'||event.sourceType!==ScriptEventSource.Server||event.sourceEntity||event.sourceBlock||event.message.length>2000)return;
  try{const data=JSON.parse(event.message),entry=pending.get(data.requestId);if(!entry||data.bounds!==entry.bounds)return;entry.finish(data.ready===true?undefined:String(data.error??'Claim overlap check rejected'));}catch{}
 });}
 const requestId=`placement_${Date.now()}_${Math.floor(Math.random()*1000000)}`;
 const bounds=JSON.stringify({dimension:zone.dimension,min:zone.min,max:zone.max});
 return new Promise((resolve,reject)=>{
  const timeout=system.runTimeout(()=>finish('Land Claim placement check timed out; no structure was placed'),100);
  const finish=(error?:string)=>{if(!pending.delete(requestId))return;system.clearRun(timeout);error?reject(Error(error)):resolve();};
  pending.set(requestId,{bounds,finish});
  try{world.getDimension('minecraft:overworld').runCommand('scriptevent economy:civic_placement_check '+JSON.stringify({version:1,requestId,bounds,...(relocateArenaFrom?{relocateArenaFrom}:{})}));}catch(error){finish(String(error));}
 });
}
