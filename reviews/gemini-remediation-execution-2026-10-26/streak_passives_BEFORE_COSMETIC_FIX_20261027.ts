import {combatEffectsFor,type EffectPlayer} from './owned_combat_effects.js';
/** Authoritative financial streaks drive passive entitlement. Short leases renew
 * near expiry, rather than rewriting player properties every heartbeat. */
export class StreakPassives {
 private readonly active=new WeakMap<object,boolean>();
 update(player:EffectPlayer,streak:number,inArena:boolean,zoneKnown:boolean):void {
  if(!Number.isSafeInteger(streak)||streak<0)throw Error('Invalid passive streak');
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
