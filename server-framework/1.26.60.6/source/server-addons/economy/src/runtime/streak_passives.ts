import {evaluateEffectivePowers,passiveStrengthLevel,STREAK_TIER_RAMPAGE_MIN,STREAK_TIER_THUNDERCLAP_MIN} from '../core/streak_powers.js';
import {combatEffectsFor,type EffectPlayer} from './owned_combat_effects.js';
/** Authoritative financial streaks drive passive entitlement. Short leases renew
 * near expiry, rather than rewriting player properties every heartbeat. */
interface CosmeticPlayer extends EffectPlayer {
 name?:string;
 id?:string;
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
 }
 private readonly previousStreak=new WeakMap<object,number>();
 update(player:EffectPlayer,streak:number,inArena:boolean,zoneKnown:boolean):void {
  if(!Number.isSafeInteger(streak)||streak<0)throw Error('Invalid passive streak');
  this.cosmetics(player,streak,!inArena&&zoneKnown);
  const owned=combatEffectsFor(player),previous=this.previousStreak.get(player)??0;
  if(inArena||!zoneKnown){
   for(const effect of ['speed','night_vision','strength','absorption','slowness'])owned.suppress(effect);
   this.previousStreak.delete(player);return;
  }
  this.previousStreak.set(player,streak);
  // Strength I is held only at 7+ kills; it is removed as soon as the streak falls below 7.
  if(streak<STREAK_TIER_THUNDERCLAP_MIN&&previous>=STREAK_TIER_THUNDERCLAP_MIN)owned.suppress('strength');
  if(streak<STREAK_TIER_RAMPAGE_MIN){
   // 'absorption' also retires any on-kill shield lease left by an earlier build.
   if(previous>=STREAK_TIER_RAMPAGE_MIN){owned.suppress('night_vision');owned.suppress('absorption');}
   if(previous>=STREAK_TIER_RAMPAGE_MIN||(previous>=3&&streak<3))owned.suppress('speed');
   return;
  }
  // Speed II and Night Vision from 5 kills; Strength I from 7 kills.
  const powers=evaluateEffectivePowers(streak,false),strength=passiveStrengthLevel(streak,false);
  const passive:Array<[string,number]>=[['speed',powers.speedBuffLevel-1],['night_vision',0],...(strength>0?[['strength',strength-1] as [string,number]]:[])];
  for(const [effect,amplifier] of passive){
   const existing=player.getEffect(effect);
   if(existing&&(existing.amplifier>amplifier||existing.amplifier===amplifier&&existing.duration>40))continue;
   try{
    owned.apply(effect,200,amplifier);
    const observed=player.getEffect(effect);
    if(!observed||observed.amplifier!==amplifier||observed.duration<199)throw Error('Passive effect write not observed');
    console.log(`[STREAK_POWERS] ${JSON.stringify({player:(player as CosmeticPlayer).name??(player as CosmeticPlayer).id,streak,
      applied:[{id:effect,amplifier:observed.amplifier,duration:observed.duration}]})}`);
   }catch(error){
    console.warn(`[STREAK_POWERS] ${JSON.stringify({player:(player as CosmeticPlayer).name??(player as CosmeticPlayer).id,streak,effect,error:String(error)})}`);
    throw error;
   }
  }
 }
}
