// DISPOSABLE ARENA PROBE ONLY. Loaded inside the actual Land Claim pack by
// arena_native.py, never copied into a production overlay. Read-only: reports
// Land Claim's own authoritative civic claim records, claim resolution at given
// points, and its current civic arena combat lease. It never writes claims.
import {system} from '@minecraft/server';
import {ALL_DATA,isStorageReady,getClaimAt} from './database.js';
import {getCivicArenaCombatLease} from './civic-arena-combat.js';
const DIMENSIONS=['minecraft:overworld','minecraft:nether','minecraft:the_end'];
const point=value=>value&&typeof value==='object'?{x:value.x,y:value.y,z:value.z}:null;
system.afterEvents.scriptEventReceive.subscribe(event=>{
 if(event.id!=='qualification:arena_claim_audit'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock||event.message.length>2048)return;
 let packet;
 try{
  packet=JSON.parse(event.message);
  if(packet?.version!==1||typeof packet.requestId!=='string'||!/^qualification_arena_claims_[a-z0-9_]{1,100}$/.test(packet.requestId)||!DIMENSIONS.includes(packet.dimension)||!Array.isArray(packet.points)||packet.points.length>8)return;
  const civic=(Array.isArray(ALL_DATA.claims)?ALL_DATA.claims:[]).filter(claim=>claim&&claim.owner==='Server'&&claim.civicManaged===true).map(claim=>({
   id:String(claim.id),owner:claim.owner,civicManaged:true,civicKind:claim.civicKind??null,baseId:claim.baseId??null,dimension:claim.dimension??'minecraft:overworld',
   min:{x:claim.min?.x,z:claim.min?.z},max:{x:claim.max?.x,z:claim.max?.z},baseY:claim.baseY,flags:{pvp:claim.flags?.pvp,tnt:claim.flags?.tnt,interact:claim.flags?.interact}}));
  const points=packet.points.map(row=>{
   if(typeof row?.label!=='string'||row.label.length>24||![row.x,row.y,row.z].every(Number.isFinite))throw Error('Invalid audit point');
   const claim=getClaimAt({x:row.x,y:row.y,z:row.z},packet.dimension);
   return {label:row.label,x:row.x,y:row.y,z:row.z,claimId:claim?String(claim.id):null,civicKind:claim?.civicKind??null,pvp:claim?.flags?.pvp??null};
  });
  const lease=getCivicArenaCombatLease();
  const leaseView=lease?{sessionId:lease.sessionId,matchId:lease.matchId,tick:lease.tick,expiresTick:lease.expiresTick,dimension:lease.dimension,
   bounds:{min:point(lease.bounds?.min),max:point(lease.bounds?.max)},sections:Array.isArray(lease.sections)?lease.sections.length:0,fighters:Array.from(lease.fighters?.entries?.()??[])}:null;
  system.sendScriptEvent('qualification:arena_claim_audit_ack',JSON.stringify({version:1,requestId:packet.requestId,ready:true,storageReady:isStorageReady(),tick:system.currentTick,civic,points,lease:leaseView}));
 }catch(error){
  console.warn('[QUALIFICATION_ARENA_CLAIM_AUDIT] '+String(error));
  if(typeof packet?.requestId==='string'&&packet.requestId.length<=128)try{system.sendScriptEvent('qualification:arena_claim_audit_ack',JSON.stringify({version:1,requestId:packet.requestId,ready:false,error:String(error).slice(0,300)}));}catch{}
 }
});
