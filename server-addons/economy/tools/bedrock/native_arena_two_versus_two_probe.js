import {world,system,GameMode,ItemStack,EquipmentSlot,EntityDamageCause} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {EconomyEngine} from '../../src/core/engine.js';
import {WorldStoragePort} from '../../src/runtime/storage.js';
import {MinecraftInventory} from '../../src/runtime/inventory.js';
import {installFinancialGameplay,financialServices,resetFinancialGameplayForTesting} from '../../src/gameplay/financial_gameplay.js';
import {installCombatAndBountySubsystem,createBedrockCombatEnvironmentPort,getCombatRuntime,resetCombatSubsystemForTesting} from '../../src/gameplay/combat_integration.js';
const teamCase=typeof __ARENA_TEAM_CASE__==='undefined'?'standard':__ARENA_TEAM_CASE__;
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
const assert=(value,message)=>{if(!value)throw Error(message);};
const health=player=>player.getComponent('minecraft:health').currentValue;
system.run(async()=>{
 const receipt={probe:'native-installed-arena-2v2-v1',status:'FAIL',checks:{},errors:[],physicalCheckpointInputQualified:false,
  scriptedReadiness:true,countdownBypassed:true,qualificationFixture:true,teamCase,liveWorldModified:false};
 const players=[],ack=new Map(),originalNow=Date.now,start=originalNow();Date.now=()=>Date.parse('2026-10-26T17:00:00Z')+(originalNow()-start);
 const listener=event=>{if(event.id==='economy:arena_respawn_ack'&&event.sourceType==='Server'&&!event.sourceEntity&&!event.sourceBlock)try{const data=JSON.parse(event.message);ack.set(data.requestId,data);}catch{}};
 system.afterEvents.scriptEventReceive.subscribe(listener);
 try{
  const dimension=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('arena2v2',{dimension,from:{x:96,y:64,z:96},to:{x:143,y:110,z:143}});await wait(3);
  for(let x=116;x<=139;x++)for(let z=116;z<=126;z++)dimension.getBlock({x,y:79,z}).setType('minecraft:stone');
  const ids=['a','a2','b','b2'];
  for(let i=0;i<4;i++){
   const player=gameTest.spawnSimulatedPlayer({dimension,x:120+i*3,y:80,z:120},`TeamFighter${i}`,GameMode.Survival);players.push(player);
   player.setDynamicProperty('bedrock_econ:account_id',ids[i]);world.setDynamicProperty(`bedrock_econ:player_binding:${player.id}`,ids[i]);world.setDynamicProperty(`bedrock_econ:account_binding:${ids[i]}`,player.id);
   player.setSpawnPoint({dimension,x:138,y:80,z:120});
  }
  await wait(3);const engine=new EconomyEngine(new WorldStoragePort(),{},new MinecraftInventory(),{storageBackend:'cow'});assert(engine.initialize().ok,'Native engine initialization failed');
  for(let i=0;i<4;i++){engine.getOrCreateAccount(ids[i],ids[i]);engine.commit();players[i].getComponent('minecraft:inventory').container.setItem(0,new ItemStack('minecraft:diamond',10));assert(engine.deposit(ids[i],10).ok,'Actual participant deposit failed');}
  engine.getBankCommission=()=>({commissioned:true,dimension:dimension.id,bounds:{min:{x:-100,y:0,z:-100},max:{x:-90,y:100,z:-90}}});
  const platform={engine,bank:{isMaintenance:()=>false,getState:()=>({dimension:dimension.id})},account:player=>player.getDynamicProperty('bedrock_econ:account_id')};
  installFinancialGameplay(platform);let nonce=0;
  const send=async(action,matchId,entries)=>{for(const player of entries){const requestId=`team_${++nonce}`;dimension.runCommand('scriptevent economy:arena_respawn '+JSON.stringify({version:1,action,matchId,playerId:player.id,requestId,entrance:{dimension:dimension.id,x:135.5,y:80,z:120.5}}));await wait(3);assert(ack.get(requestId)?.ready===true,'Actual team respawn acknowledgement missing');}};
  const resolver=id=>players.find((player,i)=>player.id===id||ids[i]===id),native=createBedrockCombatEnvironmentPort(resolver);
  const report=installCombatAndBountySubsystem(platform,{financialPort:{isQualified:true},nativeCustodyPort:{isQualified:true},
   combatEnvPort:{...native,isArenaCustodyQualified:()=>true},playerResolver:resolver,
   zoneConfig:{dimension:dimension.id,arenaBounds:{min:{x:118,y:80,z:118},max:{x:131,y:100,z:126}},arenaPublicBounds:{min:{x:96,y:64,z:96},max:{x:143,y:110,z:143}},
    plazaSafeBounds:{min:{x:133,y:79,z:118},max:{x:139,y:84,z:124}},safePlazaSpawn:{x:135.5,y:80,z:120.5},arenaSpectatorSpawn:{x:135.5,y:80,z:120.5},
    arenaTeamSpawns:{team_a:[{x:120.5,y:80,z:120.5},{x:120.5,y:80,z:123.5}],team_b:[{x:126.5,y:80,z:120.5},{x:126.5,y:80,z:123.5}]}},
   arenaCheckpointService:{prepare:(matchId,entries)=>send('ARM',matchId,entries),activate:(matchId,entries)=>send('ACTIVATE',matchId,entries),countdown:async()=>{},announceFight:()=>{},
    finish:(matchId,playerIds)=>{for(const playerId of playerIds)dimension.runCommand('scriptevent economy:arena_respawn '+JSON.stringify({version:1,action:'FINISH',matchId,playerId,requestId:`finish_${++nonce}`}));}},
  });assert(report.operational,'Native team combat installation unavailable');
  const finance=financialServices(),now=Date.now();let queued;
  for(const id of ids)queued=finance.combat.joinArena(id,'2v2',10,1,now,owner=>finance.arena.eligible(owner));
  const match=finance.combat.matches().find(value=>value.matchId===queued.matchId);await finance.arena.admit(match);
  const runtime=getCombatRuntime(),[a,a2,b,b2]=players;
  const armor=new ItemStack('minecraft:diamond_chestplate',1);b.getComponent('minecraft:equippable').setEquipment(EquipmentSlot.Chest,armor);await wait(12);
  b.applyDamage(4,{cause:EntityDamageCause.entityAttack,damagingEntity:a});await wait(4);
  // Keep native stack/component lifetime handling in the actual production
  // adapter; a chained temporary ItemStack component read failed in BDS.
  const armorSnapshot=native.getArmorDurability('b');
  const wornPiece=armorSnapshot?.pieces.find(piece=>piece.typeId==='minecraft:diamond_chestplate');
  if(!wornPiece)throw Error('Production armor adapter did not return the equipped chestplate');
  const wear=wornPiece.damage;
  assert(wear>0,'Personal arena armor was not permitted to wear normally');receipt.armorDamage=wear;receipt.checks.nativePersonalArmorWearsNormally=true;
  if(teamCase==='simultaneous'){
    const tick=system.currentTick;for(const player of players)player.applyDamage(1000,{cause:EntityDamageCause.magic});
    await wait(5);assert(runtime.getMatch(match.matchId).outcome==='DRAW','Same-tick opposing final deaths were not a draw');
    assert(runtime.getMatch(match.matchId).participants.every(p=>p.isEliminated),'Simultaneous fixture did not eliminate every fighter');
    for(const player of players)assert(player.respawn()!==false,'Draw loser could not respawn');await wait(145);
    assert(ids.every(id=>engine.getAccount(id).coins===100&&finance.combat.profile(id).arenaDraws===1),'Draw did not fully refund every stake once');
    assert(players.every(player=>player.getSpawnPoint()?.x===138),'Draw failed home-spawn restoration');
    assert(engine.getDiagnostics().invariantHolds,'Draw changed reserve accounting');
    receipt.checks.nativeSimultaneousFinalsFullRefunds=true;receipt.deathTick=tick;receipt.status='PASS';return;
  }
  if(teamCase==='disconnect'){
    a.disconnect();await wait(5);
    assert(runtime.getMatch(match.matchId).state==='ACTIVE'&&runtime.getMatch(match.matchId).participants.find(p=>p.playerId==='a').isDisconnected,'Disconnect did not leave the teammate fighting');
    b.applyDamage(1000,{cause:EntityDamageCause.entityAttack,damagingEntity:a2});b2.applyDamage(1000,{cause:EntityDamageCause.entityAttack,damagingEntity:a2});await wait(5);
    assert(runtime.getMatch(match.matchId).outcome==='team_a','Solo teammate did not win');
    assert(b.respawn()!==false&&b2.respawn()!==false,'Defeated players could not respawn');await wait(145);
    assert(engine.getAccount('a').coins===90&&engine.getAccount('a2').coins===126&&engine.getAccount('b').coins===90&&engine.getAccount('b2').coins===90,'Disconnect/solo-clutch purse incorrect');
    assert(finance.combat.profile('a2').arenaWins===1&&finance.combat.profile('a').arenaWins===0,'Disconnected teammate received a win');
    assert(engine.getDiagnostics().invariantHolds,'Disconnect changed reserve accounting');
    receipt.checks.nativeDisconnectContinuesAndSoloClutchPays=true;receipt.status='PASS';return;
  }
  a.applyDamage(1000,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(5);
  assert(runtime.getMatch(match.matchId).state==='ACTIVE'&&runtime.getMatch(match.matchId).participants.filter(p=>p.isEliminated).length===1,'First team death ended the entire match');
  receipt.checks.nativeTeamContinuesAfterFirstDeath=true;assert(a.respawn()!==false,'Eliminated teammate could not respawn');await wait(5);
  a.teleport({x:122.5,y:80,z:120.5},{dimension});let before=health(a);a.applyDamage(4,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(3);assert(health(a)===before,'Respawned eliminated teammate was attacked');
  before=health(b2);b2.applyDamage(4,{cause:EntityDamageCause.entityAttack,damagingEntity:a});await wait(3);assert(health(b2)===before,'Eliminated teammate rejoined combat');
  receipt.checks.nativeEliminatedRespawnCannotFight=true;
  a2.applyDamage(1000,{cause:EntityDamageCause.entityAttack,damagingEntity:b2});await wait(5);
  assert(runtime.getMatch(match.matchId).outcome==='team_b','Whole-team defeat chose the wrong winning team');assert(a2.respawn()!==false,'Second defeated teammate could not respawn');await wait(145);
  assert(engine.getAccount('a').coins===90&&engine.getAccount('a2').coins===90&&engine.getAccount('b').coins===108&&engine.getAccount('b2').coins===108,'Native team purse split was incorrect');
  assert(finance.combat.profile('b').arenaWins===1&&finance.combat.profile('b2').arenaWins===1&&finance.combat.profile('a').arenaLosses===1&&finance.combat.profile('a2').arenaLosses===1,'Team result stats incorrect');
  receipt.checks.nativeWholeTeamDeathCorrectPayouts=true;
  const paid=engine.getAccount('b').coins;await wait(21);assert(engine.getAccount('b').coins===paid,'Team result paid twice');
  assert(ids.every(id=>finance.combat.profile(id).streak.currentStreak===0)&&engine.getDiagnostics().invariantHolds,'Team fight changed wilderness streaks or reserve accounting');
  assert(players.every(player=>player.getSpawnPoint()?.x===138),'Team home-spawn restoration incomplete');receipt.checks.nativeNoWildernessChangesOrDoublePayment=true;receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{resetCombatSubsystemForTesting();resetFinancialGameplayForTesting();Date.now=originalNow;system.afterEvents.scriptEventReceive.unsubscribe(listener);for(const player of players)try{player.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
