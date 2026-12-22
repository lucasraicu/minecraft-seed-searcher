import {world,system} from '@minecraft/server';
import {getClaimAt,isStorageReady} from './database.js';
import {baseTeam,baseScope} from './team-bases.js';

/** Resolve both endpoints with the live claim engine, including nested claims. */
export function installCachePlacement(){
 system.afterEvents.scriptEventReceive.subscribe(event=>{
  if(event.id!=='economy:cache_base_check'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock||event.message.length>2000)return;
  try{
   const q=JSON.parse(event.message),p=world.getAllPlayers().find(player=>player.id===q.player),t=q.target;
   if(q.version!==1||typeof q.id!=='string'||q.id.length>100||!p?.isValid||!isStorageReady()||!t||t.dimension!==p.dimension.id||
     ![t.x,t.y,t.z].every(Number.isSafeInteger)||Math.hypot(p.location.x-t.x,p.location.y-t.y,p.location.z-t.z)>7)return;
   const scope=baseScope(p),claim=getClaimAt(t,t.dimension),feet={x:Math.floor(p.location.x),y:Math.floor(p.location.y),z:Math.floor(p.location.z)};
   const standing=getClaimAt(feet,p.dimension.id);
   const allowed=!!scope?.team&&!!claim?.baseId&&standing?.baseId===claim.baseId&&scope.team===q.team&&baseTeam(claim)===q.team&&!(claim.banned??[]).includes(p.name);
   const auth=world.scoreboard.getObjective('lc_cache_auth');
   system.sendScriptEvent('economy:cache_base_ack',JSON.stringify({id:q.id,allowed,feet,boot:auth?.getScore('boot'),revision:auth?.getScore('revision')}));
  }catch{/* A missing claim answer leaves the cache in its owner's inventory. */}
 });
}
