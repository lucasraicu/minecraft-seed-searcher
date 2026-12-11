import {system,PlayerPermissionLevel} from '@minecraft/server';
import {ALL_DATA,isStorageReady,saveAllData} from './database.js';
import {CIVIC_ARENA_COMBAT_EVENT,handleCivicArenaCombatEvent} from './civic-arena-combat.js';

let verifiedBankZone = null;
const renovationLeases = new Map();

export function isAuthorizedBankRenovation(player,target,typeId) {
 const lease=renovationLeases.get(player?.id),zone=verifiedBankZone;
 if(!lease||!zone||!isStorageReady()||Date.now()>=lease.expiresAt||Date.now()<lease.expiresAt-120000||lease.zoneId!==zone.zoneId||
    player.playerPermissionLevel!==PlayerPermissionLevel.Operator||player.dimension?.id!==zone.dimension)return false;
 const claim=ALL_DATA.claims.find(c=>c.id===zone.claimId);
 if(!claim||claim.owner!=='Server'||claim.flags?.tnt!==false||claim.flags?.interact!==true)return false;
 if(ALL_DATA.claims.some(c=>c!==claim&&(c.dimension??'minecraft:overworld')===zone.dimension&&c.min.x<=target.x&&c.max.x>=target.x&&c.min.z<=target.z&&c.max.z>=target.z&&
    !(c.civicManaged===true&&c.civicKind==='town'&&c.min.x<=zone.bounds.min.x&&c.max.x>=zone.bounds.max.x&&c.min.z<=zone.bounds.min.z&&c.max.z>=zone.bounds.max.z)))return false;
 if(Math.hypot(player.location.x-target.x,player.location.y-target.y,player.location.z-target.z)>8)return false;
 return lease.cells.some(c=>c.x===target.x&&c.y===target.y&&c.z===target.z&&c.typeId===typeId);
}

export function getVerifiedBankZone() {
 return verifiedBankZone;
}

export function isVerifiedBankZone(loc, dim = 'minecraft:overworld') {
 if (!verifiedBankZone || !loc) return false;
 if ((dim || 'minecraft:overworld') !== (verifiedBankZone.dimension || 'minecraft:overworld')) return false;
 const b = verifiedBankZone.bounds;
 return (
  loc.x >= b.min.x && loc.x <= b.max.x &&
  loc.y >= b.min.y && loc.y <= b.max.y &&
  loc.z >= b.min.z && loc.z <= b.max.z
 );
}

const CIVIC_CLAIM_NAMES = [
 'Central Bank',
 'Central Town',
 'Town Square',
 'Capital Plaza',
 'Civic Center',
 'Lottery Gazebo',
 'Gazebo',
 'World Map Monument',
 'Map Board',
 'Colosseum',
 'Nether Hub',
 'Nether Portal Hub',
 'Bounty Board',
 'Bounty Board Monument'
];

export function isBankClaim(claim) {
 return Boolean(claim && claim.owner === 'Server' && typeof claim.name === 'string' && CIVIC_CLAIM_NAMES.includes(claim.name));
}

const ALLOWED_BOARDS = [
 'economy:market_board',
 'economy:wealth_board',
 'economy:job_board',
 'economy:lottery_terminal',
 'minecraft:cartography_table',
 'minecraft:lectern',
 'minecraft:frame',
 'minecraft:glow_frame',
 'minecraft:birch_shelf'
];

export function isAuthorizedBankFixtureBlock(block, claim) {
 if (!block?.typeId || !block.location) return false;
 if (!claim) return false;
 if(claim.civicManaged===true){
  if(block.dimension?.id!==claim.dimension)return false;
  return (claim.civicFixtures??[]).some(f=>f.x===block.location.x&&f.y===block.location.y&&f.z===block.location.z&&f.typeId===block.typeId);
 }

 const typeId = block.typeId;

 // Dedicated Server civic claims:
 if (claim.owner === 'Server') {
  // Unified Central Town / Civic Square claim:
  if (['Central Town', 'Town Square', 'Capital Plaza', 'Civic Center'].includes(claim.name)) {
   return (
    ALLOWED_BOARDS.includes(typeId) ||
    typeId === 'economy:market_stall' ||
    typeId.includes('shulker_box')
   );
  }
  if (claim.name === 'Lottery Gazebo' || claim.name === 'Gazebo') {
   return typeId === 'economy:lottery_terminal';
  }
  if (claim.name === 'World Map Monument' || claim.name === 'Map Board') {
   return ['minecraft:frame', 'minecraft:glow_frame', 'minecraft:cartography_table'].includes(typeId);
  }
  if (claim.name === 'Bounty Board' || claim.name === 'Bounty Board Monument') {
   return ['economy:job_board', 'minecraft:lectern', 'minecraft:frame', 'minecraft:glow_frame'].includes(typeId);
  }
 }

 // Central Bank claim checks against verifiedBankZone:
 if (!verifiedBankZone) return false;
 if (claim.id !== verifiedBankZone.claimId) return false;

 const dim = block.dimension?.id;
 if (!dim || dim !== verifiedBankZone.dimension) return false;

 const loc = block.location;
 const b = verifiedBankZone.bounds;
 if (
  loc.x < b.min.x || loc.x > b.max.x ||
  loc.y < b.min.y || loc.y > b.max.y ||
  loc.z < b.min.z || loc.z > b.max.z
 ) {
  return false;
 }

 const origin = verifiedBankZone.origin;
 if (!origin) return false;

 const relX = loc.x - origin.x;
 const relY = typeof loc.y === 'number' ? loc.y - origin.y : 0;
 const relZ = loc.z - origin.z;

 if (!verifiedBankZone.fixtures) {
  return false;
 }

 if (verifiedBankZone.fixtures.stalls && Array.isArray(verifiedBankZone.fixtures.stalls)) {
  const stallMatch = verifiedBankZone.fixtures.stalls.some(s =>
   s.x === relX && s.y === relY && s.z === relZ && (s.typeId ? s.typeId === typeId : typeId === 'economy:market_stall')
  );
  if (stallMatch) return true;
 }
 if (verifiedBankZone.fixtures.boards && Array.isArray(verifiedBankZone.fixtures.boards)) {
  const boardMatch = verifiedBankZone.fixtures.boards.some(bo =>
   bo.x === relX && bo.y === relY && bo.z === relZ && bo.typeId === typeId
  );
  if (boardMatch) return true;
 }
 return false;
}

function computeChecksum(str) {
 let h1 = 0x811c9dc5;
 let h2 = 0x9e3779b9;
 for (let i = 0; i < str.length; i++) {
  const code = str.charCodeAt(i);
  h1 = Math.imul(h1 ^ (code & 0xff), 0x01000193);
  h2 = Math.imul(h2 ^ ((code >> 8) & 0xff), 0x5bd1e995);
 }
 return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

function validateFixtures(fixtures, bounds, origin) {
 if (!fixtures || typeof fixtures !== 'object') return null;
 if (!Array.isArray(fixtures.stalls) || !Array.isArray(fixtures.boards)) return null;
 if (fixtures.stalls.length > 40 || fixtures.boards.length > 160) return null;

 const seenStalls = new Set();
 const normalizedStalls = [];
 for (const s of fixtures.stalls) {
  if (!s || typeof s !== 'object') return null;
  if (!Number.isSafeInteger(s.x) || !Number.isSafeInteger(s.y) || !Number.isSafeInteger(s.z)) return null;
  const ax = origin.x + s.x, ay = origin.y + s.y, az = origin.z + s.z;
  if (ax < bounds.min.x || ax > bounds.max.x || ay < bounds.min.y || ay > bounds.max.y || az < bounds.min.z || az > bounds.max.z) return null;
  if (typeof s.typeId !== 'string' || (!s.typeId.includes('market_stall') && !s.typeId.includes('shulker_box'))) return null;
  const key = `${s.x},${s.y},${s.z}`;
  if (seenStalls.has(key)) return null;
  seenStalls.add(key);
  normalizedStalls.push({ x: s.x, y: s.y, z: s.z, typeId: s.typeId });
 }

 const seenBoards = new Set();
 const normalizedBoards = [];
 for (const bo of fixtures.boards) {
  if (!bo || typeof bo !== 'object') return null;
  if (!Number.isSafeInteger(bo.x) || !Number.isSafeInteger(bo.y) || !Number.isSafeInteger(bo.z)) return null;
  const ax = origin.x + bo.x, ay = origin.y + bo.y, az = origin.z + bo.z;
  if (ax < bounds.min.x || ax > bounds.max.x || ay < bounds.min.y || ay > bounds.max.y || az < bounds.min.z || az > bounds.max.z) return null;
  if (!ALLOWED_BOARDS.includes(bo.typeId)) return null;
  const key = `${bo.x},${bo.y},${bo.z}`;
  if (seenBoards.has(key)) return null;
  seenBoards.add(key);
  normalizedBoards.push({ x: bo.x, y: bo.y, z: bo.z, typeId: bo.typeId });
 }

 normalizedStalls.sort((a, b) => a.x - b.x || a.y - b.y || a.z - b.z);
 normalizedBoards.sort((a, b) => a.x - b.x || a.y - b.y || a.z - b.z);
 return { stalls: normalizedStalls, boards: normalizedBoards };
}

function validZone(data) {
 const b=data?.bounds,o=data?.origin;
 return data?.version===1 && typeof data.zoneId==='string' && data.zoneId.length>0 && data.zoneId.length<=128 &&
  data.dimension==='minecraft:overworld' && b?.min && b?.max && o &&
  [b.min.x,b.min.y,b.min.z,b.max.x,b.max.y,b.max.z,o.x,o.y,o.z].every(Number.isSafeInteger) &&
  b.max.x-b.min.x===36 && b.max.z-b.min.z===40 && b.min.y>=-64 && b.max.y<=319 &&
  b.max.y>b.min.y && b.max.y-b.min.y<=128 && o.y>=b.min.y && o.y<=b.max.y &&
  o.x===b.min.x+2 && o.z===b.min.z+2;
}
function acknowledge(data,ready,fixtureHash) {
 const ack = {version:1,zoneId:data.zoneId,addon:'landclaim',ready};
 if(fixtureHash!==undefined)ack.fixtureHash=fixtureHash;
 system.sendScriptEvent('economy:bank_protection_ack',JSON.stringify(ack));
}
export function installBankBridge() {
 let persistenceFailed=false;
 system.afterEvents.scriptEventReceive.subscribe(event=>{
  if(event.id===CIVIC_ARENA_COMBAT_EVENT) {
   handleCivicArenaCombatEvent(event,system.currentTick,ALL_DATA.claims,isStorageReady());
   return;
  }
  if(event.id==='economy:bank_renovation') {
   if(event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock||event.message.length>2000)return;
   let data;
   try{
    data=JSON.parse(event.message);const zone=verifiedBankZone,now=Date.now();
    for(const [id,lease] of renovationLeases)if(now>=lease.expiresAt||now<lease.expiresAt-120000)renovationLeases.delete(id);
    if(data.version!==1||!zone||!isStorageReady()||data.zoneId!==zone.zoneId||typeof data.nonce!=='string'||data.nonce.length>100||
       typeof data.playerId!=='string'||!data.playerId||data.playerId.length>160||!Number.isSafeInteger(data.expiresAt)||data.expiresAt<=now||data.expiresAt>now+120000||
       !Array.isArray(data.cells)||data.cells.length!==2)throw Error('Invalid scoped renovation request');
    const [counter,shelf]=data.cells,o=zone.origin;
    if(![counter,shelf].every(c=>c&&[c.x,c.y,c.z].every(Number.isSafeInteger))||
       ![o.x+4,o.x+30].includes(counter.x)||counter.y!==o.y+1||counter.z<o.z+16||counter.z>o.z+25||counter.typeId!=='economy:market_stall'||
       shelf.x!==counter.x||shelf.y!==counter.y+1||shelf.z!==counter.z||shelf.typeId!=='minecraft:birch_shelf')throw Error('Renovation is limited to one approved downstairs unit');
    renovationLeases.set(data.playerId,{nonce:data.nonce,zoneId:data.zoneId,expiresAt:data.expiresAt,cells:data.cells});
    system.sendScriptEvent('economy:bank_renovation_ack',JSON.stringify({version:1,playerId:data.playerId,zoneId:data.zoneId,nonce:data.nonce,ready:true}));
   }catch(error){if(data?.playerId)renovationLeases.delete(data.playerId);}
   return;
  }
  if(event.id==='economy:civic_placement_check') {
   if(event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock||event.message.length>2000)return;
   let data;
   try{
    data=JSON.parse(event.message);const b=JSON.parse(data.bounds);
    if(data.version!==1||typeof data.requestId!=='string'||data.requestId.length>100||!isStorageReady())throw Error('Claim storage unavailable or invalid placement request');
    if(b.dimension!=='minecraft:overworld'||![b.min,b.max].every(p=>p&&[p.x,p.y,p.z].every(Number.isSafeInteger))||['x','y','z'].some(k=>b.min[k]>b.max[k])||b.max.x-b.min.x>64||b.max.z-b.min.z>64||b.min.y < -64||b.max.y>319||Math.max(Math.abs(b.min.x),Math.abs(b.min.z),Math.abs(b.max.x),Math.abs(b.max.z))>29999000)throw Error('Invalid placement footprint');
    let relocatingArena;
    if(data.relocateArenaFrom!==undefined){
     const old=data.relocateArenaFrom;
     if(old?.id!=='civic:arena'||old.kind!=='arena'||old.dimension!==b.dimension||!old.min||!old.max||![old.min.x,old.min.y,old.min.z,old.max.x,old.max.y,old.max.z].every(Number.isSafeInteger)||
       old.min.x!==b.min.x||old.max.x!==b.max.x||old.min.z!==b.min.z||old.max.z!==b.max.z||old.max.x-old.min.x!==42||old.max.z-old.min.z!==42||old.max.y-old.min.y!==23||b.max.y-b.min.y!==23||old.min.y < -64||old.max.y>319||Math.abs(old.min.y-b.min.y)>16||old.min.y===b.min.y)throw Error('Arena height change must retain the exact registered footprint');
     const matches=ALL_DATA.claims.filter(c=>c.id===old.id&&c.owner==='Server'&&c.civicManaged===true&&c.civicKind==='arena'&&(c.dimension??'minecraft:overworld')===old.dimension&&c.min.x===old.min.x&&c.min.z===old.min.z&&c.max.x===old.max.x&&c.max.z===old.max.z&&c.baseY===old.min.y+35);
     if(matches.length!==1)throw Error('Exact original arena claim is missing or changed');relocatingArena=matches[0];
    }
    const conflict=ALL_DATA.claims.find(c=>c!==relocatingArena&&(c.dimension??'minecraft:overworld')===b.dimension&&c.min.x<=b.max.x&&c.max.x>=b.min.x&&c.min.z<=b.max.z&&c.max.z>=b.min.z&&!(c.owner==='Server'&&c.civicManaged===true&&c.civicKind==='town'&&c.min.x<=b.min.x&&c.max.x>=b.max.x&&c.min.z<=b.min.z&&c.max.z>=b.max.z));
    if(conflict)throw Error('Placement overlaps an existing claim; choose a clear location');
    system.sendScriptEvent('economy:civic_placement_check_ack',JSON.stringify({requestId:data.requestId,bounds:data.bounds,ready:true}));
   }catch(error){if(data&&typeof data.requestId==='string'&&typeof data.bounds==='string')system.sendScriptEvent('economy:civic_placement_check_ack',JSON.stringify({requestId:data.requestId,bounds:data.bounds,ready:false,error:String(error)}));}
   return;
  }
  if(event.id==='economy:civic_zones') {
   if(event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock||!isStorageReady()||event.message.length>24000)return;
   let civicRequestId;
   try {
    const data=JSON.parse(event.message);civicRequestId=data.requestId;
    if(data.version!==1||!Array.isArray(data.zones)||data.zones.length>24)throw Error('Invalid civic claim payload');
    const ids=new Set();
    for(const z of data.zones){
     if(!/^civic:[a-z0-9_]+$/.test(z.id)||ids.has(z.id)||!['town','arena','gazebo','nether_hub','bounty','map'].includes(z.kind)||!['minecraft:overworld','minecraft:nether','minecraft:the_end'].includes(z.dimension)||
        ![z.min,z.max].every(p=>p&&[p.x,p.y,p.z].every(Number.isSafeInteger))||z.min.x>z.max.x||z.min.z>z.max.z||z.max.x-z.min.x>4095||z.max.z-z.min.z>4095||z.min.y < -64||z.max.y>319||typeof z.name!=='string'||!Array.isArray(z.fixtures)||z.fixtures.length>16)throw Error('Invalid civic bounds');
     ids.add(z.id);
     for(const f of z.fixtures)if(![f.x,f.y,f.z].every(Number.isSafeInteger)||f.x<z.min.x||f.x>z.max.x||f.y<z.min.y||f.y>z.max.y||f.z<z.min.z||f.z>z.max.z||!/^minecraft:[a-z_]+$/.test(f.typeId))throw Error('Invalid civic fixture');
     if(ALL_DATA.claims.some(c=>!c.civicManaged&&c.owner!=='Server'&&(c.dimension??'minecraft:overworld')===z.dimension&&c.min.x<=z.max.x&&c.max.x>=z.min.x&&c.min.z<=z.max.z&&c.max.z>=z.min.z))throw Error('Civic bounds overlap a player claim');
    }
    const before=JSON.stringify(ALL_DATA.claims);
    const next=ALL_DATA.claims.filter(c=>c.civicManaged!==true);
    for(const z of data.zones)next.push({id:z.id,owner:'Server',name:z.name,dimension:z.dimension,min:{x:z.min.x,z:z.min.z},max:{x:z.max.x,z:z.max.z},baseY:z.min.y+35,flags:{interact:true,tnt:false,pvp:false},members:[],banned:[],logs:[],civicManaged:true,civicKind:z.kind,civicFixtures:z.fixtures,muteMessages:true});
    if(JSON.stringify(next)!==before){ALL_DATA.claims=next;if(!saveAllData()){ALL_DATA.claims=JSON.parse(before);throw Error('Civic claims could not be saved');}}
    system.sendScriptEvent('economy:civic_zones_ack',JSON.stringify({ready:true,count:data.zones.length,requestId:data.requestId}));
   }catch(error){console.warn('[CIVIC_CLAIMS] '+String(error));system.sendScriptEvent('economy:civic_zones_ack',JSON.stringify({ready:false,error:String(error),requestId:civicRequestId}));}
   return;
  }
  if(event.id==='economy:civic_claim_audit') {
   if(event.sourceType!=='Server' || event.sourceEntity || event.sourceBlock)return;
   console.warn('[CIVIC_CLAIM_AUDIT] '+JSON.stringify({storageReady:isStorageReady(),defaultPlayerClaimSize:ALL_DATA.globalSettings.defaultMaxSize,claims:ALL_DATA.claims.filter(c=>c.owner==='Server').map(c=>({id:c.id,name:c.name,dimension:c.dimension??'minecraft:overworld',min:c.min,max:c.max,baseY:c.baseY,width:c.max.x-c.min.x+1,length:c.max.z-c.min.z+1,flags:c.flags}))}));
   return;
  }
  if(event.id!=='economy:bank_protection' || event.sourceType!=='Server' || event.sourceEntity || event.sourceBlock)return;
  let data;
  try {
   data=JSON.parse(event.message); const b=data?.bounds;
   if(!validZone(data)){
    if(verifiedBankZone && data?.zoneId===verifiedBankZone.zoneId){verifiedBankZone=null;}
    return;
   }
   if(persistenceFailed || !isStorageReady()){verifiedBankZone=null;acknowledge(data,false);return;}
   const overlap=ALL_DATA.claims.filter(c=>!(c.civicManaged===true&&c.civicKind==='town'&&c.min.x<=b.min.x&&c.max.x>=b.max.x&&c.min.z<=b.min.z&&c.max.z>=b.max.z)&&(c.dimension??'minecraft:overworld')===data.dimension && c.min.x<=b.max.x && c.max.x>=b.min.x && c.min.z<=b.max.z && c.max.z>=b.min.z);
   let claim=overlap.find(c=>c.owner==='Server' && c.min.x<=b.min.x && c.max.x>=b.max.x && c.min.z<=b.min.z && c.max.z>=b.max.z);
   if(!claim && overlap.length===0 && data.createClaim===true) {
    const ids=ALL_DATA.claims.filter(c=>c.owner==='Server').map(c=>Number(c.id)).filter(Number.isFinite);
    claim={id:Math.max(0,...ids)+1,owner:'Server',name:'Central Bank',dimension:data.dimension,min:{x:b.min.x,z:b.min.z},max:{x:b.max.x,z:b.max.z},baseY:b.min.y,flags:{interact:true,tnt:false,pvp:false},tpPoint:null,isPublished:false,welcomeMessage:'Welcome to the Central Bank. Trading is downstairs; storage is staff-only.',farewellMessage:null,muteMessages:false,visitors:[],members:[],banned:[],logs:[],upvotes:[],downvotes:[]};
    ALL_DATA.claims.push(claim);
    try { if(!saveAllData()){persistenceFailed=true;verifiedBankZone=null;acknowledge(data,false);return;} } catch(error){persistenceFailed=true;verifiedBankZone=null;throw error;}
   }
   if(!claim || overlap.some(c=>c!==claim) || claim.flags?.tnt!==false || claim.flags?.interact!==true || (claim.baseY!==undefined && (!Number.isSafeInteger(claim.baseY) || claim.baseY>b.min.y))){verifiedBankZone=null;acknowledge(data,false);return;}

   let validatedFixtures=null;
   let fixtureHash=undefined;
   if(data.fixtures!==undefined) {
    validatedFixtures=validateFixtures(data.fixtures,b,data.origin);
    if(!validatedFixtures) {
     verifiedBankZone=null;
     acknowledge(data,false);
     return;
    }
    fixtureHash=computeChecksum(JSON.stringify(validatedFixtures));
    if(data.fixtureHash!==undefined && data.fixtureHash!==fixtureHash) {
     verifiedBankZone=null;
     acknowledge(data,false);
     return;
    }
   }

   verifiedBankZone = { zoneId: data.zoneId, dimension: data.dimension, bounds: data.bounds, origin: data.origin, claimId: claim.id, fixtures: validatedFixtures, fixtureHash };
   acknowledge(data,true,fixtureHash);
  }catch(error){verifiedBankZone=null;if(validZone(data)){try{acknowledge(data,false);}catch(_){}}console.warn(`[Bank claim] Protection remains unverified: ${String(error)}`);}
 });
}
