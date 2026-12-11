import {system} from '@minecraft/server';
interface Effect {amplifier:number;duration:number;}
export interface EffectPlayer {
 readonly isValid:boolean;
 getEffect(id:string):Effect|undefined;
 addEffect(id:string,ticks:number,options:{amplifier:number;showParticles?:boolean}):unknown;
 removeEffect(id:string):unknown;
 getDynamicProperty(id:string):unknown;
 setDynamicProperty(id:string,value:string|undefined):void;
}
interface Lease {id:string;boot:string;status:'INTENT'|'APPLIED';amplifier:number;expires:number;baseline?:{amplifier:number;expires:number};}
const PROPERTY='economy:combat_effect_leases';
const BASE_EFFECTS:readonly string[]=['speed','night_vision','absorption','slowness'];
// Tier-7 Strength leases live under their own property. Earlier builds validate PROPERTY strictly
// and would refuse a lease list containing an unknown effect, so a rollback keeps reading its own
// leases; a leftover Strength lease is ignored there and its short effect simply expires.
const STRENGTH_PROPERTY='economy:combat_effect_leases_strength';
const BOOT=`combat_${Date.now()}_${Math.random().toString(36).slice(2)}`;
/** Only effects whose native observations still match our durable lease may be
 * removed. Ambiguous interrupted/restarted writes never authorize broad cleanup. */
export class OwnedCombatEffects {
 constructor(private readonly player:EffectPlayer,private readonly boot:string,private readonly tick:()=>number,
  private readonly property:string=PROPERTY,private readonly allowed:readonly string[]=BASE_EFFECTS){}
 private strengthStore?:OwnedCombatEffects;
 private routed(id:string):OwnedCombatEffects|undefined {
  if(id!=='strength'||this.property!==PROPERTY)return;
  return this.strengthStore??=new OwnedCombatEffects(this.player,this.boot,this.tick,STRENGTH_PROPERTY,['strength']);
 }
 private read():Lease[]{
  if(!this.player.isValid)throw Error('Combat effect owner is offline');
  const raw=this.player.getDynamicProperty(this.property);if(raw===undefined)return [];
  if(typeof raw!=='string'||raw.length>8000)throw Error('Invalid combat effect ownership');
  const state=JSON.parse(raw) as {version:number;leases:Lease[]};
  if(state.version!==1||!Array.isArray(state.leases)||state.leases.length>8||new Set(state.leases.map(v=>v.id)).size!==state.leases.length)throw Error('Invalid combat effect ownership');
  for(const lease of state.leases){if(!this.allowed.includes(lease.id)||!lease.boot||!['INTENT','APPLIED'].includes(lease.status)||!Number.isSafeInteger(lease.expires)||!Number.isSafeInteger(lease.amplifier)||lease.amplifier<0||lease.amplifier>255||lease.baseline&&(!Number.isSafeInteger(lease.baseline.expires)||!Number.isSafeInteger(lease.baseline.amplifier)||lease.baseline.amplifier<0||lease.baseline.amplifier>255))throw Error('Invalid combat effect lease');}
  return state.leases;
 }
 private save(leases:Lease[]):void {this.player.setDynamicProperty(this.property,leases.length?JSON.stringify({version:1,leases}):undefined);}
 private observation(id:string):Effect|undefined {
  const value=this.player.getEffect(id);if(value&&(!Number.isSafeInteger(value.amplifier)||!Number.isSafeInteger(value.duration)||value.duration<0))throw Error('Invalid native effect');return value;
 }
 private owns(lease:Lease,current:Effect|undefined,now:number):boolean {
  return lease.boot===this.boot&&lease.status==='APPLIED'&&!!current&&current.amplifier===lease.amplifier&&Math.abs(current.duration-Math.max(0,lease.expires-now))<=2;
 }
 apply(id:string,ticks:number,amplifier:number,refreshShield=false):void {
  const routed=this.routed(id);if(routed)return routed.apply(id,ticks,amplifier,refreshShield);
  if(!this.allowed.includes(id))throw Error('Unsupported owned combat effect');
  if(!Number.isSafeInteger(ticks)||ticks<=0||ticks>20000000||!Number.isSafeInteger(amplifier)||amplifier<0||amplifier>255)throw Error('Invalid requested combat effect');
  this.maintain();const now=this.tick(),leases=this.read(),old=leases.find(v=>v.id===id),current=this.observation(id);
  if(old&&(old.boot!==this.boot||old.status!=='APPLIED'))throw Error('Combat effect ownership needs recovery');
  if(old&&current?.amplifier===old.amplifier&&!this.owns(old,current,now)){old.status='INTENT';this.save(leases);throw Error('Combat effect duration changed; ownership needs recovery');}
  if(current&&(current.amplifier>amplifier||current.amplifier===amplifier&&current.duration>=ticks&&!refreshShield))return;
  const baseline=old&&this.owns(old,current,now)?old.baseline:current?{amplifier:current.amplifier,expires:now+current.duration}:undefined;
  const duration=Math.max(ticks,current?.amplifier===amplifier?current.duration:0);
  const lease:Lease={id,boot:this.boot,status:'INTENT',amplifier,expires:now+duration,...(baseline?{baseline}: {})};
  const next=leases.filter(v=>v.id!==id);next.push(lease);if(next.length>8)throw Error('Combat effect lease capacity exceeded');
  this.save(next); // Persist intent before the native effect can be changed.
  // Native reapplying absorption can add shield points without an effect event.
  // Reset our refresh explicitly so on-kill rewards cannot stack extra hearts.
  if(refreshShield&&id==='absorption'&&current){this.player.removeEffect(id);if(this.observation(id))throw Error('Absorption reset not observed');}
  this.player.addEffect(id,duration,{amplifier,showParticles:true});
  const observed=this.observation(id);if(!observed||observed.amplifier!==amplifier||Math.abs(observed.duration-duration)>2)throw Error('Combat effect write not observed');
  lease.status='APPLIED';this.save(next);
 }
 suppress(id:string):void {
  const routed=this.routed(id);if(routed)return routed.suppress(id);
  const leases=this.read(),lease=leases.find(v=>v.id===id);if(!lease)return;const current=this.observation(id),now=this.tick();
  if(lease.boot!==this.boot||lease.status!=='APPLIED'){
   if(current)throw Error('Combat effect ownership needs recovery before arena admission');
   this.save(leases.filter(v=>v!==lease));return;
  }
  if(current&&!this.owns(lease,current,now)){
   // A different amplifier is observably an external replacement. Same-amplifier
   // duration drift may also be an offline timer; preserve it and block admission.
   if(current.amplifier===lease.amplifier){lease.status='INTENT';this.save(leases);throw Error('Combat effect duration changed; ownership needs recovery');}
   this.save(leases.filter(v=>v!==lease));return;
  }
  // Write-ahead uncertain state fences a crash between removal and restoration.
  lease.status='INTENT';this.save(leases);
  if(current)this.player.removeEffect(id);
  if(lease.baseline&&lease.baseline.expires>now){
   const duration=lease.baseline.expires-now;this.player.addEffect(id,duration,{amplifier:lease.baseline.amplifier,showParticles:true});
   const restored=this.observation(id);if(!restored||restored.amplifier!==lease.baseline.amplifier||Math.abs(restored.duration-duration)>2)throw Error('External effect restoration not observed');
  }
  this.save(leases.filter(v=>v!==lease));
 }
 /** A confirmed native respawn starts a new life. Never resurrect old baselines. */
 forgetAfterDeath():void {this.save([]);this.routed('strength')?.forgetAfterDeath();}
 maintain():void {
  const now=this.tick();for(const lease of this.read()){
   if(lease.boot!==this.boot||lease.status!=='APPLIED'){
    // Boot-relative expiry cannot establish ownership after a restart. Wait
    // for natural disappearance and then retire the stale bookkeeping only.
    if(!this.observation(lease.id))this.suppress(lease.id);
    continue;
   }
   if(lease.expires<=now)this.suppress(lease.id);
  }
  this.routed('strength')?.maintain();
 }
}
const controllers=new WeakMap<object,OwnedCombatEffects>();
export function combatEffectsFor(player:EffectPlayer):OwnedCombatEffects {
 let controller=controllers.get(player);if(!controller){controller=new OwnedCombatEffects(player,BOOT,()=>system.currentTick);controllers.set(player,controller);}return controller;
}
