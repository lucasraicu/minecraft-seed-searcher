// Only in a disposable Land Claim wrapper. A legacy plot already larger than
// current limits must retain its full extent and membership through migration.
import {world,system} from '@minecraft/server';
import {ALL_DATA,getClaimAt,isStorageReady,saveAllData} from './database.js';
const owner='CTLegacy',dimension='minecraft:overworld';
system.afterEvents.scriptEventReceive.subscribe(event=>{
 if(!['qualification:legacyseed','qualification:claims'].includes(event.id)||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock)return;
 const phase=event.message;
 if(!isStorageReady())throw Error('Claim store unavailable');
 if(event.id==='qualification:legacyseed'&&phase==='seed'){
  if(ALL_DATA.claims.length)throw Error('Require an empty isolated fixture');
  ALL_DATA.claims.push({id:1,owner,name:'Existing plot',dimension,
   min:{x:300,z:300},max:{x:395,z:371},baseY:79,
   flags:{interact:true,tnt:false,pvp:false},members:['LegacyMember'],banned:['LegacyBan'],
   visitors:[],logs:[],upvotes:[],downvotes:[],isPublished:false,tpPoint:null});
  if(!saveAllData(true))throw Error('Could not persist historical plot');
 }
 const c=getClaimAt({x:395,y:79,z:371},dimension);
 if(!c||c.owner!==owner||c.members[0]!=='LegacyMember'||c.banned[0]!=='LegacyBan'||
    getClaimAt({x:396,y:79,z:371},dimension)||
    (phase!=='seed'&&!(Number.isSafeInteger(c.baseId)&&c.baseId>0)))throw Error('Legacy boundary, membership or serial changed');
 if(phase==='seed')console.warn('[ECONOMY_RECEIPT]'+JSON.stringify({status:'PASS',phase,legacyIdMissing:c.baseId===undefined}));
 console.warn('[CT_LEGACY]'+JSON.stringify({phase,serial:c.baseId??null,owner:c.owner,size:[c.max.x-c.min.x+1,c.max.z-c.min.z+1],members:c.members,banned:c.banned}));
});
