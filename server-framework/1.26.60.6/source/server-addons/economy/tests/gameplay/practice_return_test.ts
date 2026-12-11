import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world} from './mock_minecraft.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {CombatServices} from '../../src/core/combat_services.js';
import {beginProtectedCountdown,startCombat,startStaging} from '../../src/core/colosseum_engine.js';
import {returnPracticePlayer} from '../../src/gameplay/practice_return.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from '../core/mock_ports.js';
const T=1793500000000,ENTRANCE={dimension:'minecraft:overworld',x:35.5,y:3,z:20.5},VITALS={health:13,maxHealth:20,hunger:15,saturation:4};
function fixture(){
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort(),engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  for(const id of ['a','b'])engine.getOrCreateAccount(id,id);
  const gateway=new FinancialGateway(engine),combat=new CombatServices(gateway,2);combat.joinCasualArena('a','1v1',VITALS,1,T,()=>true);const matchId=combat.joinCasualArena('b','1v1',VITALS,1,T,()=>true).matchId!;
  const staged=startStaging(combat.matches()[0],T+1);
  combat.activateArenaAdmission(matchId,T+1);
  const active=startCombat(beginProtectedCountdown(staged,T+2),T+30_002);
  combat.savePracticeState(active,T+30_002);
  combat.withdrawPractice('a',1,T+30_003);
  const record=combat.pendingPracticeReturns()[0];
  let teleports=0,inventoryReads=0,teleportFails=false,healthFails=false,obstructed=false;
  const attribute=(value:number)=>({currentValue:value,effectiveMax:20,setCurrentValue(next:number){this.currentValue=next;return true;}});
  const health=attribute(5),hunger=attribute(8),saturation=attribute(0),writeHealth=health.setCurrentValue.bind(health);
  health.setCurrentValue=(next:number)=>healthFails?false:writeHealth(next);
  const dimension:any={id:ENTRANCE.dimension,getBlock:(p:any)=>obstructed?undefined:{typeId:p.y===2?'minecraft:stone':'minecraft:air',isSolid:p.y===2}};
  const player:any={id:'native_a',isValid:true,dimension,location:{x:20,y:3,z:20},
    getComponent:(id:string)=>{if(id==='minecraft:health')return health;if(id==='minecraft:player.hunger')return hunger;if(id==='minecraft:player.saturation')return saturation;inventoryReads++;throw Error('Inventory/equipment must not be touched by safe return');},
    teleport:(point:any)=>{teleports++;if(!teleportFails)player.location={...point};}};
  const run=()=>{const original=world.getDimension;(world as any).getDimension=()=>dimension;try{returnPracticePlayer(player,record,combat,ENTRANCE,()=>true,T+30_004);}finally{world.getDimension=original;}};
  return {combat,engine,player,health,hunger,saturation,run,record,inventoryReads:()=>inventoryReads,teleports:()=>teleports,failTeleport:()=>{teleportFails=true;},allowTeleport:()=>{teleportFails=false;},failHealth:()=>{healthFails=true;},allowHealth:()=>{healthFails=false;},obstruct:()=>{obstructed=true;}};
}
test('native safe return uses the automatic schematic entryway and restores separate recorded health/hunger/saturation without cloning gear',()=>{
  const f=fixture();f.run();assert.deepEqual(f.player.location,{x:ENTRANCE.x,y:ENTRANCE.y,z:ENTRANCE.z});
  assert.equal(f.health.currentValue,13);assert.equal(f.hunger.currentValue,15);assert.equal(f.saturation.currentValue,4);assert.equal(f.inventoryReads(),0);
  assert.equal(f.combat.isPracticeReturnPending('a'),false);assert.equal(f.combat.isArenaAdmitted('a'),false);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('a failed entryway teleport stays protected and pending, then resumes via verified setters rather than native death',()=>{
  const f=fixture();f.failTeleport();assert.throws(f.run,/teleport could not be verified/);assert.equal(f.health.currentValue,5);
  assert.equal(f.combat.isPracticeReturnPending('a'),true);assert.equal(f.combat.isArenaAdmitted('a'),true);
  f.allowTeleport();f.run();assert.equal(f.combat.isPracticeReturnPending('a'),false);assert.equal(f.inventoryReads(),0);assert.equal(f.teleports(),2);
});
test('uncertain health setter readback does not acknowledge completion; a verified retry cannot replay inventory or award effects',()=>{
  const f=fixture();f.failHealth();assert.throws(f.run,/restoration could not be verified/);assert.equal(f.combat.isPracticeReturnPending('a'),true);
  f.allowHealth();f.run();assert.equal(f.health.currentValue,13);assert.equal(f.combat.isPracticeReturnPending('a'),false);assert.equal(f.inventoryReads(),0);
});
test('obstructed return, already-dead player or a lowered native health maximum never triggers a fictional successful return',()=>{
  const obstructed=fixture();obstructed.obstruct();assert.throws(obstructed.run,/obstructed or unloaded/);assert.equal(obstructed.teleports(),0);
  const dead=fixture();dead.health.currentValue=0;assert.throws(dead.run,/cannot restore/);assert.equal(dead.health.currentValue,0);assert.equal(dead.teleports(),0);
  const changed=fixture();changed.health.effectiveMax=10;assert.throws(changed.run,/cannot restore/);assert.equal(changed.combat.isPracticeReturnPending('a'),true);assert.equal(changed.teleports(),0);
});
