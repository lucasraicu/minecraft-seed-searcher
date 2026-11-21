import {evaluateEffectivePowers} from '../core/streak_powers.js';
import {combatEffectsFor,type EffectPlayer} from './owned_combat_effects.js';
/** Authoritative financial streaks drive passive entitlement. Short leases renew
 * near expiry, rather than rewriting player properties every heartbeat. */
interface CosmeticPlayer extends EffectPlayer {
 location?:{x:number;y:number;z:number};
 dimension?:{id:string;spawnParticle?(id:string,location:{x:number;y:number;z:number}):void};
}
export class StreakPassives {
 private readonly lastPosition=new WeakMap<object,{x:number;y:number;z:number;dimension:string}>();
 private cosmetics(player:CosmeticPlayer,streak:number,enabled:boolean):void {
  const previous=this.lastPosition.get(player),location=player.location,dimension=player.dimension;
  if(!enabled||!location||!dimension||![location.x,location.y,location.z].every(Number.isFinite)){this.lastPosition.delete(player);return;}
  this.lastPosition.set(player,{...location,dimension:dimension.id});
  if(!player.isValid||typeof dimension.spawnParticle!=='function')return;
  const powers=evaluateEffectivePowers(streak,false);
  const moved=previous?.dimension===dimension.id&&Math.hypot(location.x-previous.x,location.z-previous.z)>0.1;
  const emit=(id:string)=>{try{dimension.spawnParticle!(id,{x:location.x,y:location.y+0.1,z:location.z});}catch{/* Cosmetic failures never interrupt financial or effect processing. */}};
  if(powers.whiteWindTrail&&moved)emit('economy:white_wind_trail');
  if(powers.fieryAura)emit('minecraft:basic_flame_particle');
 }
 private readonly active=new WeakMap<object,boolean>();
 update(player:EffectPlayer,streak:number,inArena:boolean,zoneKnown:boolean):void {
  if(!Number.isSafeInteger(streak)||streak<0)throw Error('Invalid passive streak');
  this.cosmetics(player,streak,!inArena&&zoneKnown);
  const owned=combatEffectsFor(player);
  if(inArena||!zoneKnown){
   for(const effect of ['speed','night_vision','absorption','slowness'])owned.suppress(effect);
   this.active.set(player,false);return;
  }
  const entitled=streak>=5;
  if(!entitled){
   if(this.active.get(player)){owned.suppress('speed');owned.suppress('night_vision');}
   this.active.set(player,false);return;
  }
  for(const effect of ['speed','night_vision']){
   const existing=player.getEffect(effect);
   if(existing&&(existing.amplifier>0||existing.amplifier===0&&existing.duration>40))continue;
   owned.apply(effect,200,0);
  }
  this.active.set(player,true);
 }
}
