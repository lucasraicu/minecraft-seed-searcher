// Disposable market capture only. Seeds a private, bounded team claim in the
// real Land Claim DB. Only the ordinary pack can authorize a cache placement.
import {system} from '@minecraft/server';
import {ALL_DATA,getClaimAt,isStorageReady,saveAllData} from './database.js';
import {allocateBaseId} from './team-bases.js';
system.afterEvents.scriptEventReceive.subscribe(event=>{
 if(event.id!=='qualification:cache_plot'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock||event.message.length>512)return;
 try{
  const {team,owner}=JSON.parse(event.message);
  if(!Number.isSafeInteger(team)||team<1||typeof owner!=='string'||owner.length>64||!isStorageReady())return;
  const dimension='minecraft:overworld',id='qualification_team_cache_plot',point={x:166,y:82,z:120};
  if(ALL_DATA.claims.some(c=>c.id===id)||getClaimAt(point,dimension))throw Error('Cache fixture claim is already occupied');
  const claim={id,baseId:allocateBaseId(),baseTeam:team,name:'Native cache fixture',owner,members:[],banned:[],dimension,
   min:{x:164,z:118},max:{x:170,z:122},baseY:82,isPublished:false,flags:{pvp:false,tnt:false,interact:false}};
  ALL_DATA.claims.push(claim);
  if(!saveAllData(true)||getClaimAt(point,dimension)!==claim)throw Error('Cache fixture claim was not saved');
  system.sendScriptEvent('qualification:cache_plot_ready',JSON.stringify({id,team,baseId:claim.baseId}));
 }catch(error){console.warn('[QUALIFICATION_CACHE_PLOT] '+String(error));}
});
