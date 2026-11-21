// DISPOSABLE PROBE ONLY. Loaded inside the actual Land Claim pack by the native
// runner, never copied into a production overlay. Seeds bounded private claims
// in the real authoritative database; production protection/departure listeners
// remain unchanged and must supply the native observations under test.
import {system} from '@minecraft/server';
import {ALL_DATA,isStorageReady,saveAllData,getClaimAt} from './database.js';
system.afterEvents.scriptEventReceive.subscribe(event=>{
 if(event.id!=='qualification:private_claim_fixture'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock)return;
 try{
  if(event.message.length>1024||!isStorageReady())return;const packet=JSON.parse(event.message);
  if(packet.version!==1||typeof packet.requestId!=='string'||!/^qualification_policy_[a-z0-9_]{1,80}$/.test(packet.requestId)||
   !['minecraft:overworld','minecraft:nether','minecraft:the_end'].includes(packet.dimension)||typeof packet.owner!=='string'||!packet.owner||packet.owner.length>64)return;
  const id=`qualification_policy_claim_${packet.dimension.split(':')[1]}`,existing=ALL_DATA.claims.find(claim=>claim.id===id);
  if(existing){
   if(existing.owner!==packet.owner||existing.flags?.pvp!==false)throw Error('Existing private fixture claim changed');
  }else{
   if(getClaimAt({x:166,y:80,z:120},packet.dimension))throw Error('Private fixture would overlap an existing authoritative claim');
   ALL_DATA.claims.push({id,name:'Disposable private claim fixture',owner:packet.owner,members:[],banned:[],dimension:packet.dimension,min:{x:164,z:118},max:{x:168,z:122},baseY:80,flags:{pvp:false,tnt:false,interact:false}});
   if(!saveAllData())throw Error('Private fixture did not persist');
  }
  const actual=getClaimAt({x:166,y:80,z:120},packet.dimension);if(actual?.id!==id||actual.owner!==packet.owner||actual.flags?.pvp!==false)throw Error('Authoritative private fixture readback changed');
  system.sendScriptEvent('qualification:private_claim_fixture_ack',JSON.stringify({version:1,requestId:packet.requestId,dimension:packet.dimension,id,owner:actual.owner,ready:true}));
 }catch(error){console.warn('[QUALIFICATION_PRIVATE_CLAIM] '+String(error));}
});
