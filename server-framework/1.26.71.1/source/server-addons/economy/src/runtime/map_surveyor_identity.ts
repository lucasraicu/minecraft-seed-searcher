import {system,world,type Player} from '@minecraft/server';

import {MAP_SURVEYOR_NAME} from '../core/server_actor_names.js';

export const SURVEYOR_NAME = MAP_SURVEYOR_NAME;

function marker(player: Player): string {
  return 'economy:map_surveyor:' + player.id;
}

/** Other packs can verify the same actor-bound tag without sharing a property namespace. */
export function isMapSurveyor(player: Player): boolean {
  return player.name === SURVEYOR_NAME && player.hasTag(marker(player));
}

/** Call synchronously on the player returned by the native GameTest spawn. */
export function markMapSurveyor(player: Player): void {
  if (player.name !== SURVEYOR_NAME) throw Error('Unexpected map surveyor identity');
  player.addTag(marker(player));
  if (!isMapSurveyor(player)) throw Error('Map surveyor marking failed');
}

export function gameplayPlayers():Player[]{
  return world.getAllPlayers().filter(player=>!isMapSurveyor(player));
}

export function afterGameplaySpawn(player:Player,work:()=>void):void{
  // A player who spawns and disconnects in the same tick is already invalid here.
  if(!player?.isValid)return;
  if(player.name!==SURVEYOR_NAME){work();return;}
  system.run(()=>{if(player.isValid&&!isMapSurveyor(player))work();});
}

const departures=new Set<string>();
export function isSurveyorDeparture(id:string):boolean{return departures.has(id);}
export function installSurveyorProtection():void{
  world.beforeEvents.playerLeave.subscribe(({player})=>{
    if(!isMapSurveyor(player))return;
    departures.add(player.id);
    const id=player.id;system.runTimeout(()=>departures.delete(id),20);
  });
  world.beforeEvents.entityHurt.subscribe(event=>{
    const victim=event.hurtEntity,attacker=event.damageSource.damagingEntity;
    if((victim.typeId==='minecraft:player'&&isMapSurveyor(victim as Player))||
       (attacker?.typeId==='minecraft:player'&&isMapSurveyor(attacker as Player)))event.cancel=true;
  });
}
