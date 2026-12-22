import {combatEffectsFor,type EffectPlayer} from './owned_combat_effects.js';
import type {CombatEffectPort,CombatEffectRecord,CombatEffectPlan} from '../core/combat_effects.js';
interface Attribute {currentValue:number;effectiveMax:number;setCurrentValue(value:number):void;}
interface Effect {amplifier:number;duration:number;}
export interface RewardPlayer extends EffectPlayer {
 readonly id:string;readonly isValid:boolean;readonly name?:string;
 getComponent(id:string):unknown;
 getEffect(id:string):Effect|undefined;
 addEffect(id:string,ticks:number,options:{amplifier:number;showParticles:boolean}):unknown;
}
/** The resolver must authenticate the online account and reject active arena fighters.
 * Preparation performs no writes. A partially executed native plan is never retried. */
export class NativeCombatEffects implements CombatEffectPort {
 constructor(private readonly resolve:(owner:string)=>RewardPlayer|undefined){}
 prepare(record:Readonly<CombatEffectRecord>,now:number):CombatEffectPlan|undefined {
  if(!Number.isSafeInteger(now)||now<record.createdAt)return;
  const player=this.resolve(record.owner);if(!player?.isValid)return;
  const attributes:Array<{id:string;before:number;after:number}>=[];
  const effects:Array<{id:string;amplifier:number;ticks:number}>=[];
  const attribute=(id:string,heal?:number)=>{
   const component=player.getComponent(id) as Attribute|undefined;
   if(!component||typeof component.setCurrentValue!=='function'||!Number.isFinite(component.currentValue)||!Number.isFinite(component.effectiveMax)||component.effectiveMax<=0)return false;
   if(id==='minecraft:health'&&component.currentValue<=0)return false;
   attributes.push({id,before:component.currentValue,after:Math.min(component.effectiveMax,heal===undefined?component.effectiveMax:component.currentValue+heal)});return true;
  };
  const effect=(id:string,amplifier:number,seconds:number)=>{
   const ticks=Math.ceil((record.createdAt+seconds*1000-now)/50);if(ticks<=0)return;
   const existing=player.getEffect(id);
   if(existing&&(!Number.isSafeInteger(existing.amplifier)||!Number.isFinite(existing.duration)))throw Error('Invalid native effect observation');
   // Preserve stronger external buffs and longer same-level durations.
   if(existing&&(existing.amplifier>amplifier||(id!=='absorption'&&existing.amplifier===amplifier&&existing.duration>=ticks)))return;
   if(existing&&existing.amplifier<amplifier&&record.kind!=='ADRENALINE')throw Error('Higher-level overlay requires qualified restoration');
   effects.push({id,amplifier,ticks:existing?.amplifier===amplifier?Math.max(ticks,existing.duration):ticks});
  };
  if(record.kind==='COUNTER_HEAL'){if(!attribute('minecraft:health',record.healHp))return;}
  else if(record.kind==='ADRENALINE'){
   const health=player.getComponent('minecraft:health') as Attribute|undefined;
   if(!health||!Number.isFinite(health.currentValue)||health.currentValue<=0)return;
   effect('speed',1,5);
  }
  else {
   const rewards=record.rewards;
   if(rewards.hungerRefilled&&!attribute('minecraft:player.hunger'))return;
   if(rewards.saturationRefilled&&!attribute('minecraft:player.saturation'))return;
   if(rewards.speedGranted)effect('speed',Math.max(0,rewards.speedLevel-1),rewards.speedDurationSeconds);
   if(rewards.absorptionGranted)effect('absorption',Math.max(0,rewards.absorptionHearts/2-1),rewards.absorptionDurationSeconds);
  }
  return {manifest:JSON.stringify({player:player.id,life:record.lifeSequence,attributes,effects}),execute:()=>{
   if(this.resolve(record.owner)!==player||!player.isValid)return 'NO_EFFECT';
   for(const write of attributes){const current=player.getComponent(write.id) as Attribute|undefined;if(!current||current.currentValue!==write.before)return 'NO_EFFECT';}
   try {
    // All checks above precede the first write; any exception after it is ambiguous.
    for(const write of attributes){const component=player.getComponent(write.id) as Attribute;component.setCurrentValue(write.after);if(component.currentValue!==write.after)throw Error('Native attribute write not observed');}
    for(const write of effects){combatEffectsFor(player).apply(write.id,write.ticks,write.amplifier,write.id==='absorption');const observed=player.getEffect(write.id);if(!observed||observed.amplifier!==write.amplifier||observed.duration<write.ticks-1)throw Error('Native effect write not observed');}
    if(record.kind==='KILL_REWARDS')console.log(`[STREAK_POWERS] ${JSON.stringify({player:player.name??player.id,
     streak:record.streak,applied:[...attributes.map(({id,after})=>({id,value:after})),...effects.map(({id})=>{const observed=player.getEffect(id);return {id,amplifier:observed?.amplifier,duration:observed?.duration};})]})}`);
   }catch(error){
    if(record.kind==='KILL_REWARDS')console.warn(`[STREAK_POWERS] ${JSON.stringify({player:player.name??player.id,streak:record.streak,error:String(error)})}`);
    throw error;
   }
   return 'APPLIED';
  }};
 }
}
