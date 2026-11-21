import {world,type Player,type EntityAttributeComponent} from '@minecraft/server';
import type {ArenaEntryVitals,CombatServices,PracticeReturn} from '../core/combat_services.js';
export interface PracticeEntrance {dimension:string;x:number;y:number;z:number;}
export function readPracticeEntry(player:Player):ArenaEntryVitals {
  const health=player.getComponent('minecraft:health'),hunger=player.getComponent('minecraft:player.hunger'),saturation=player.getComponent('minecraft:player.saturation');
  if(!player.isValid||!health||!hunger||!saturation)throw Error('Native health and food are unavailable for practice admission');
  const value={health:health.currentValue,maxHealth:health.effectiveMax,hunger:hunger.currentValue,saturation:saturation.currentValue};
  if(!Object.values(value).every(Number.isFinite)||value.health<=0||value.health>value.maxHealth||value.maxHealth>2048||value.hunger<0||value.hunger>20||value.saturation<0||value.saturation>20)throw Error('Native practice entry health or food is invalid');
  return value;
}
/** Writable native return only. Neither inventory nor equipment is read/written:
 * actual wear and consumed items remain native. Unknown writes stay protected. */
export function returnPracticePlayer(player:Player,record:PracticeReturn,combat:CombatServices,entrance:PracticeEntrance,valid:()=>boolean,now:number):void {
  const current=()=>{
    if(!player.isValid||!valid()||!combat.isPracticeReturnPending(record.accountId))throw Error('Casual return player/session changed');
    const saved=combat.gateway.read<PracticeReturn>(`arena:practice_return:${record.accountId}`),life=combat.gateway.read<{sequence:number;dead:boolean}>(`combat:life:${record.accountId}`);
    if(JSON.stringify(saved)!==JSON.stringify(record)||life?.sequence!==record.lifeSequence||life.dead)throw Error('Casual return belongs to another incarnation');
  };
  current();const dimension=world.getDimension(entrance.dimension),feet={x:Math.floor(entrance.x),y:Math.floor(entrance.y),z:Math.floor(entrance.z)},
    below=dimension.getBlock({...feet,y:feet.y-1}),at=dimension.getBlock(feet),head=dimension.getBlock({...feet,y:feet.y+1});
  if(!below?.isSolid||at?.typeId!=='minecraft:air'||head?.typeId!=='minecraft:air')throw Error('The automatic arena entryway return is obstructed or unloaded');
  const health=player.getComponent('minecraft:health'),hunger=player.getComponent('minecraft:player.hunger'),saturation=player.getComponent('minecraft:player.saturation');
  if(!health||!hunger||!saturation||health.currentValue<=0||record.health>health.effectiveMax||record.hunger>hunger.effectiveMax||record.saturation>saturation.effectiveMax)throw Error('Native health/food cannot restore the valid entry snapshot');
  player.teleport({x:entrance.x,y:entrance.y,z:entrance.z},{dimension});current();
  const arrived=()=>player.dimension.id===entrance.dimension&&Math.hypot(player.location.x-entrance.x,player.location.y-entrance.y,player.location.z-entrance.z)<=0.2;
  if(!arrived())throw Error('Casual entryway teleport could not be verified');
  const restore=(component:EntityAttributeComponent,value:number)=>{component.setCurrentValue(value);if(Math.abs(component.currentValue-value)>0.01)throw Error('Casual health/food restoration could not be verified');};
  restore(health,record.health);restore(hunger,record.hunger);restore(saturation,record.saturation);
  combat.acknowledgePracticeReturn(record.accountId,record.matchId,record.lifeSequence,now,()=>{
    current();if(!arrived()||Math.abs(health.currentValue-record.health)>0.01||Math.abs(hunger.currentValue-record.hunger)>0.01||Math.abs(saturation.currentValue-record.saturation)>0.01)throw Error('Casual return readback changed before acknowledgement');
  });
}
