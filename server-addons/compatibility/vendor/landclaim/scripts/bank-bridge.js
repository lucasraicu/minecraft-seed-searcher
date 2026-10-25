import {system} from '@minecraft/server';
import {ALL_DATA,isStorageReady,saveAllData} from './database.js';
function validZone(data) {
 const b=data?.bounds,o=data?.origin;
 return data?.version===1 && typeof data.zoneId==='string' && data.zoneId.length>0 && data.zoneId.length<=128 &&
  data.dimension==='minecraft:overworld' && b?.min && b?.max && o &&
  [b.min.x,b.min.y,b.min.z,b.max.x,b.max.y,b.max.z,o.x,o.y,o.z].every(Number.isSafeInteger) &&
  b.max.x-b.min.x===36 && b.max.z-b.min.z===40 && b.min.y>=-64 && b.max.y<=319 &&
  b.max.y>b.min.y && b.max.y-b.min.y<=128 && o.y>=b.min.y && o.y<=b.max.y &&
  o.x===b.min.x+2 && o.z===b.min.z+2;
}
function acknowledge(data,ready) {
 system.sendScriptEvent('economy:bank_protection_ack',JSON.stringify({version:1,zoneId:data.zoneId,addon:'landclaim',ready}));
}
export function installBankBridge() {
 let persistenceFailed=false;
 system.afterEvents.scriptEventReceive.subscribe(event=>{
  if(event.id!=='economy:bank_protection' || event.sourceType!=='Server' || event.sourceEntity || event.sourceBlock)return;
  let data;
  try {
   data=JSON.parse(event.message); const b=data?.bounds;
   if(!validZone(data))return;
   if(persistenceFailed || !isStorageReady()){acknowledge(data,false);return;}
   const overlap=ALL_DATA.claims.filter(c=>(c.dimension??'minecraft:overworld')===data.dimension && c.min.x<=b.max.x && c.max.x>=b.min.x && c.min.z<=b.max.z && c.max.z>=b.min.z);
   let claim=overlap.find(c=>c.owner==='Server' && c.min.x<=b.min.x && c.max.x>=b.max.x && c.min.z<=b.min.z && c.max.z>=b.max.z);
   if(!claim && overlap.length===0 && data.createClaim===true) {
    const ids=ALL_DATA.claims.filter(c=>c.owner==='Server').map(c=>Number(c.id)).filter(Number.isFinite);
    claim={id:Math.max(0,...ids)+1,owner:'Server',name:'Central Bank',dimension:data.dimension,min:{x:b.min.x,z:b.min.z},max:{x:b.max.x,z:b.max.z},baseY:b.min.y,flags:{interact:true,tnt:false,pvp:false},tpPoint:null,isPublished:false,welcomeMessage:'Welcome to the Central Bank. Trading is downstairs; storage is staff-only.',farewellMessage:null,muteMessages:false,visitors:[],members:[],banned:[],logs:[],upvotes:[],downvotes:[]};
    ALL_DATA.claims.push(claim);
    try { if(!saveAllData()){persistenceFailed=true;acknowledge(data,false);return;} } catch(error){persistenceFailed=true;throw error;}
   }
   if(!claim || overlap.some(c=>c!==claim) || claim.flags?.tnt!==false || claim.flags?.interact!==true || (claim.baseY!==undefined && (!Number.isSafeInteger(claim.baseY) || claim.baseY>b.min.y))){acknowledge(data,false);return;}
   acknowledge(data,true);
  }catch(error){if(validZone(data)){try{acknowledge(data,false);}catch(_){}}console.warn(`[Bank claim] Protection remains unverified: ${String(error)}`);}
 });
}
