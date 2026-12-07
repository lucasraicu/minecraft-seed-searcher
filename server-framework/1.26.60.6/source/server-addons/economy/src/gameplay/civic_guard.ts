import {world,system,type Entity,type EntityDamageSource} from '@minecraft/server';
import {civicZonesView,contains,broadcastCivicZones,installCivicAcknowledgements,type CivicZone} from '../runtime/civic_zones.js';
import {showScreenNotice} from '../runtime/hud_notice.js';
import {CIVIC_ENTRY_SOUND,CIVIC_EXIT_SOUND} from './bank_entry.js';
import {authorizedCivicArenaMagic,resolveAttackingPlayer} from './financial_gameplay.js';
import {isSafeCivicArenaCombatSource,isSafeCivicArenaMagicSource} from './civic_arena_combat.js';
export function hostileEntity(e:Pick<Entity,'typeId'|'matches'>):boolean{
 if(['minecraft:player','minecraft:villager','minecraft:villager_v2','minecraft:iron_golem','minecraft:snow_golem','minecraft:wolf','minecraft:cat','minecraft:parrot','minecraft:horse','minecraft:donkey','minecraft:mule','minecraft:llama','minecraft:trader_llama'].includes(e.typeId))return false;
 try{return e.matches({families:['monster']})||e.matches({families:['pntmc','mob']});}catch{return false;}
}
export function civicDamageDenied(zones:readonly CivicZone[],victim:{dimension:{id:string};location:{x:number;y:number;z:number};typeId:string},source?:{dimension:{id:string};location:{x:number;y:number;z:number};typeId:string},arenaAuthorized=false,arenaMagicAuthorized=false):boolean{
 const protectedAt=(e:typeof victim)=>zones.some(z=>contains(z,e.dimension.id,e.location));
 if(!protectedAt(victim)&&(!source||!protectedAt(source)))return false;
 if(victim.typeId==='minecraft:player'&&arenaMagicAuthorized)return false;
 return !(victim.typeId==='minecraft:player'&&source?.typeId==='minecraft:player'&&arenaAuthorized);
}
let installed=false;
const civicGuardCleanup:Array<()=>void>=[];
export function resetCivicGuardForTesting():void{
 for(const dispose of civicGuardCleanup.splice(0)){try{dispose();}catch{}}
 installed=false;
}
export function installCivicGuard(allowedArenaAttack:(attacker:Entity,victim:Entity)=>boolean,allowedArenaMagic:(victim:Entity,damageSource:EntityDamageSource)=>boolean=authorizedCivicArenaMagic):void{
 if(installed)return;installed=true;installCivicAcknowledgements();
 const known=new Map<string,Set<string>>(),noticeCooldown=new Map<string,number>();
 const removeHostile=(entity:Entity)=>{try{if(hostileEntity(entity)&&civicZonesView().some(z=>contains(z,entity.dimension.id,entity.location)))entity.remove();}catch{/* Entity may have despawned. */}};
 const subscribe=(signal:any,handler:(event:any)=>void)=>{civicGuardCleanup.push(()=>signal?.unsubscribe?.(handler));signal.subscribe(handler);};
 subscribe(world.afterEvents.entitySpawn,(event:any)=>removeHostile(event.entity));
 subscribe(world.beforeEvents.entityHurt,(event:any)=>{
  try{
   const victim=event.hurtEntity,damageSource=event.damageSource;
   const attacker=resolveAttackingPlayer(damageSource);
   const source=attacker??damageSource?.damagingEntity??damageSource?.damagingProjectile;
   const isMagic=isSafeCivicArenaMagicSource(damageSource);
   const arenaMagicAuthorized=isMagic&&allowedArenaMagic(victim,damageSource)===true;
   const arenaAuthorized=!isMagic&&isSafeCivicArenaCombatSource(damageSource)&&attacker?allowedArenaAttack(attacker,victim)===true:false;
   // No damage to villagers/passives in town, including projectiles or environmental hazards.
   if(civicDamageDenied(civicZonesView(),victim,source,arenaAuthorized,arenaMagicAuthorized))event.cancel=true;
  }catch{event.cancel=true;}
 });
 // Spawn and damage guards act immediately; survey walking arrivals every five ticks.
 // This is bounded to loaded registered areas and is not zero-tick pre-spawn cancellation.
 const hostileInterval=system.runInterval(()=>{
  try{for(const z of civicZonesView()){
   const dimension=world.getDimension(z.dimension),volume={x:z.max.x-z.min.x+1,y:z.max.y-z.min.y+1,z:z.max.z-z.min.z+1};
   for(const families of [['monster'],['pntmc','mob']])for(const e of dimension.getEntities({location:z.min,volume,families}))removeHostile(e);
  }}catch(error){console.warn(`[CIVIC_GUARD] ${String(error)}`);}
 },5);
 civicGuardCleanup.push(()=>system.clearRun(hostileInterval));
 const broadcastInterval=system.runInterval(()=>{try{broadcastCivicZones();}catch(error){console.warn(`[CIVIC_CLAIMS] ${String(error)}`);}},200);
 civicGuardCleanup.push(()=>system.clearRun(broadcastInterval));
 const noticeInterval=system.runInterval(()=>{
  try{
   const zones=civicZonesView(),players=world.getAllPlayers().filter(p=>p?.isValid),live=new Set(players.map(p=>p.id));
   for(const id of known.keys())if(!live.has(id))known.delete(id);
   for(const key of noticeCooldown.keys())if(!live.has(key.split('|')[0]))noticeCooldown.delete(key);
   for(const p of players){
    const current=new Set(zones.filter(z=>contains(z,p.dimension.id,p.location)).map(z=>z.id)),previous=known.get(p.id);known.set(p.id,current);if(!previous)continue;
    const changes=zones.filter(z=>current.has(z.id)!==previous.has(z.id));
    if(!changes.length)continue;
    const messages:string[]=[];let direction:'entry'|'exit'='exit';
    for(const z of changes){const enter=current.has(z.id),key=`${p.id}|${z.id}|${enter}`;if((noticeCooldown.get(key)??0)>Date.now())continue;noticeCooldown.set(key,Date.now()+5000);if(enter)direction='entry';messages.push(z.kind==='town'?(enter?'§aEntering Central Town — Safe zone':'§eLeaving Central Town — Wilderness ahead'):`§e${enter?'Entering':'Leaving'} §f${z.name}`);}
    if(!messages.length)continue;const sound=direction==='entry'?CIVIC_ENTRY_SOUND:CIVIC_EXIT_SOUND;
    try{p.playSound(sound.id,{pitch:sound.pitch,volume:sound.volume});}catch{}
    // Zone changes are events: briefly shown over standing directions such as trackers.
    showScreenNotice(p,messages.join('\n')+'§r',60,{priority:'event'});
   }
  }catch(error){console.warn(`[CIVIC_NOTICE] ${String(error)}`);}
 },5);
 civicGuardCleanup.push(()=>system.clearRun(noticeInterval));
}
