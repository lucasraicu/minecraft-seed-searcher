import {safeBaseDeparture} from './team-bases.js';
import {system} from '@minecraft/server';
import {getClaimAt,isStorageReady} from './database.js';
/** Read the existing claim authority at the exact native before-leave position.
 * This bridge never creates a claim, trusts client events or changes a roster. */
export function installDepartureSafety(){
 system.afterEvents.scriptEventReceive.subscribe(event=>{
  if(event.id!=='economy:departure_safety'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock)return;
  try{
   if(event.message.length>3072)return;const packet=JSON.parse(event.message),now=Date.now(),point=packet.location;
   if(packet.version!==1||typeof packet.requestId!=='string'||!packet.requestId||packet.requestId.length>240||
    typeof packet.accountId!=='string'||!packet.accountId||packet.accountId.length>160||typeof packet.consequenceId!=='string'||!packet.consequenceId||packet.consequenceId.length>240||
    typeof packet.playerName!=='string'||!packet.playerName||packet.playerName.length>64||
    !Number.isSafeInteger(packet.departedAt)||now<packet.departedAt||now>packet.departedAt+5000||!isStorageReady()||
    !point||!['minecraft:overworld','minecraft:nether','minecraft:the_end'].includes(point.dimension)||
    ![point.x,point.y,point.z].every(Number.isFinite)||Math.abs(point.x)>30000000||Math.abs(point.z)>30000000||Math.abs(point.y)>2048)return;
   const claim=getClaimAt(point,point.dimension),member=!!claim&&(claim.owner===packet.playerName||Array.isArray(claim.members)&&claim.members.includes(packet.playerName)),
    safe=!!claim&&(claim.flags?.pvp===false||Boolean(claim.baseId))&&(claim.baseId?safeBaseDeparture(claim,packet):member&&!(claim.banned??[]).includes(packet.playerName)),claimId=safe?String(claim.id??''):undefined;
   if(safe&&(!claimId||claimId.length>160))return;
   system.sendScriptEvent('economy:departure_safety_ack',JSON.stringify({version:1,requestId:packet.requestId,accountId:packet.accountId,consequenceId:packet.consequenceId,
    location:point,departedAt:packet.departedAt,checkedAt:now,safe,...(safe?{claimId}:{})}));
  }catch{/* Missing/corrupt authority never grants a safe exemption or execution. */}
 });
}
