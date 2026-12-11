// Seed and inspect two fixed disposable plots. Production Land Claim handles all title changes and expiry.
import {system} from '@minecraft/server';
import {ALL_DATA,getClaimAt,isStorageReady,saveAllData} from './database.js';
import {allocateBaseId} from './team-bases.js';

const dimension='minecraft:overworld';
const points=[{x:166,y:82,z:120},{x:176,y:82,z:120}];
system.afterEvents.scriptEventReceive.subscribe(event=>{
 if(event.id!=='qualification:grace_plots'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock||event.message.length>1024)return;
 try{
  const {action,owners,request}=JSON.parse(event.message);
  if(!isStorageReady()||typeof request!=='string'||request.length>60)return;
  if(action==='seed'){
   if(!Array.isArray(owners)||owners.length!==2||owners.some(o=>typeof o.id!=='string'||!o.id||typeof o.name!=='string'||!o.name))return;
   const plots=points.map((p,i)=>{
    for(let x=p.x-1;x<=p.x+1;x++)for(let z=p.z-1;z<=p.z+1;z++)if(getClaimAt({x,y:p.y,z},dimension))throw Error('Grace witness overlaps an existing claim');
    return {id:'qualification_sole_house_'+i,baseId:allocateBaseId(),basePlayerId:owners[i].id,owner:owners[i].name,
      name:'Disposable house '+i,dimension,members:[],banned:[],min:{x:p.x-1,z:p.z-1},max:{x:p.x+1,z:p.z+1},baseY:p.y,isPublished:true,flags:{pvp:false,tnt:false,interact:false}};
   });
   ALL_DATA.claims.push(...plots);
   if(!saveAllData(true))throw Error('Native solo houses could not be saved');
  }else if(action!=='inspect')return;
  const rows=points.map((point,i)=>{
   const claim=getClaimAt(point,dimension);
   if(!claim)return null;
   if(claim.id!=='qualification_sole_house_'+i)throw Error('Different claim occupies the witness');
   return {serial:claim.baseId,team:claim.baseTeam??0,published:!!claim.isPublished,owner:claim.basePlayerId};
  });
  system.sendScriptEvent('qualification:grace_report',JSON.stringify({request,rows}));
 }catch(error){console.warn('[QUALIFICATION_GRACE] '+String(error));}
});
