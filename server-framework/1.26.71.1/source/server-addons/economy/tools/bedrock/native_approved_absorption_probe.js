// Installed listeners with explicit qualification readiness; no production gate bypass.
import {world,system,GameMode,ItemStack,EquipmentSlot,EntityDamageCause} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {EconomyEngine} from '../../src/core/engine.js';
import {WorldStoragePort} from '../../src/runtime/storage.js';
import {MinecraftInventory} from '../../src/runtime/inventory.js';
import {installFinancialGameplay,financialServices,resetFinancialGameplayForTesting} from '../../src/gameplay/financial_gameplay.js';
import {isCombatSubsystemOperational,installCombatAndBountySubsystem,createBedrockCombatEnvironmentPort,getCombatRuntime,resetCombatSubsystemForTesting} from '../../src/gameplay/combat_integration.js';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
const assert=(value,message)=>{if(!value)throw Error(message);};
const health=player=>player.getComponent('minecraft:health').currentValue;
system.run(async()=>{
 const receipt={probe:'native-approved-absorption-phoenix-v1',status:'FAIL',checks:{},errors:[],observations:[],physicalCheckpointInputQualified:false,
  fullSpectatorProtectionQualified:false,clientRenderingQualified:false,qualificationFixture:true,liveWorldModified:false};
 const players=[],ack=new Map(),baseNow=Date.now,start=baseNow();Date.now=()=>Date.parse('2026-10-26T17:00:00Z')+(baseNow()-start);
 const listen=event=>{if(event.id==='economy:arena_respawn_ack'&&event.sourceType==='Server'&&!event.sourceEntity&&!event.sourceBlock)try{const p=JSON.parse(event.message);ack.set(p.requestId,p);}catch{}};
 system.afterEvents.scriptEventReceive.subscribe(listen);
 try{
  const dimension=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('installed_wilderness',{dimension,from:{x:96,y:64,z:96},to:{x:191,y:110,z:143}});await wait(3);
  for(let x=116;x<=170;x++)for(let z=116;z<=126;z++)dimension.getBlock({x,y:79,z}).setType('minecraft:stone');
  const ids=['a','b','outside'];
  for(let i=0;i<ids.length;i++){
   const p=gameTest.spawnSimulatedPlayer({dimension,x:120+i*4,y:80,z:120},`ArenaCombat${i}`,GameMode.Survival);players.push(p);
   p.setDynamicProperty('bedrock_econ:account_id',ids[i]);world.setDynamicProperty(`bedrock_econ:player_binding:${p.id}`,ids[i]);world.setDynamicProperty(`bedrock_econ:account_binding:${ids[i]}`,p.id);
  }
  await wait(4);
  let engine=new EconomyEngine(new WorldStoragePort(),{},new MinecraftInventory(),{storageBackend:'cow'});assert(engine.initialize().ok,'Native engine failed');
  for(let i=0;i<players.length;i++){
   engine.getOrCreateAccount(ids[i],`Fighter ${ids[i]}`);engine.commit();players[i].getComponent('minecraft:inventory').container.setItem(0,new ItemStack('minecraft:diamond',10));
   assert(engine.deposit(ids[i],10).ok,'Actual backed participant deposit failed');players[i].setSpawnPoint({dimension,x:138,y:80,z:120});
  }
  players[2].getComponent('minecraft:inventory').container.setItem(0,new ItemStack('minecraft:diamond',64));
  assert(engine.depositRoyalDiamonds('outside',64,1).ok,'Actual Treasury backing for the accepted hunt failed');
  engine.getBankCommission=()=>({commissioned:true,dimension:dimension.id,bounds:{min:{x:-100,y:0,z:-100},max:{x:-90,y:100,z:-90}}});
  const platform={engine,bank:{isMaintenance:()=>false,getState:()=>({dimension:dimension.id})},account:player=>player.getDynamicProperty('bedrock_econ:account_id')};
  installFinancialGameplay(platform);
  let nonce=0;
  const send=async(action,matchId,entries)=>{
   for(const player of entries){
    const requestId=`installed_${++nonce}`;
    dimension.runCommand('scriptevent economy:arena_respawn '+JSON.stringify({version:1,action,playerId:player.id,matchId,requestId,entrance:{dimension:dimension.id,x:135.5,y:80,z:120.5}}));
    await wait(4);assert(ack.get(requestId)?.ready===true,'Actual Grave admission/cleanup not acknowledged');
   }
  };
  const resolver=id=>players.find((player,i)=>player.id===id||ids[i]===id);
  const native=createBedrockCombatEnvironmentPort(resolver);
  const deps={financialPort:{isQualified:true},nativeCustodyPort:{isQualified:true},combatEnvPort:{...native,isArenaCustodyQualified:()=>true},playerResolver:resolver,
   zoneConfig:{dimension:dimension.id,arenaBounds:{min:{x:118,y:80,z:118},max:{x:131,y:100,z:126}},
    arenaPublicBounds:{min:{x:96,y:64,z:96},max:{x:143,y:110,z:143}},plazaSafeBounds:{min:{x:133,y:79,z:118},max:{x:139,y:84,z:124}},
    arenaTeamSpawns:{team_a:[{x:120.5,y:80,z:120.5},{x:120.5,y:80,z:122.5}],team_b:[{x:126.5,y:80,z:120.5},{x:126.5,y:80,z:122.5}]},
    safePlazaSpawn:{x:135.5,y:80,z:120.5},arenaSpectatorSpawn:{x:135.5,y:80,z:120.5}},
   // Actual ARM/ACTIVATE/FINISH cross-pack acknowledgements, but scripted input
   // and countdown bypass here. The separate protocol probe proves600ticks.
   arenaCheckpointService:{prepare:(matchId,entries)=>send('ARM',matchId,entries),activate:(matchId,entries)=>send('ACTIVATE',matchId,entries),
    countdown:async()=>{},announceFight:()=>{},finish:(matchId,playerIds)=>{for(const playerId of playerIds)dimension.runCommand('scriptevent economy:arena_respawn '+JSON.stringify({version:1,action:'FINISH',playerId,matchId,requestId:`finish_${++nonce}`}));}},
  };
  const installed=installCombatAndBountySubsystem(platform,deps);assert(installed.operational,'Installed combat not operational: '+JSON.stringify(installed.readiness));
  let finance=financialServices();const now=Date.now();
  finance.combat.postBounty('outside','a',20,1,now);finance.combat.acceptHunt('outside','a',1,now);
  const [a,b,outside]=players,runtime=getCombatRuntime();
  for(let i=0;i<players.length;i++)players[i].teleport({x:154+i*4,y:80,z:120},{dimension});await wait(12);
  let before=health(a);a.applyDamage(2,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(3);
  assert(health(a)===before,'Unlicensed wilderness attacker dealt damage');
  a.applyDamage(2,{cause:EntityDamageCause.entityAttack,damagingEntity:outside});await wait(3);
  assert(health(a)<before,'Accepted bounty hunter could not deal wilderness damage');
  receipt.checks.nativeInstalledWildernessAuthorization=true;
  finance.gateway.transact({issuer:'native_installed_phoenix_fixture',sequence:1,body:{streak:7},now:Date.now()},draft=>{
    const profile=finance.combat.profile('a');profile.streak={...profile.streak,currentStreak:7,slayerKillsTotal:7,phoenixAvailable:true,phoenixConsumedThisStreak:false};draft.state('combat:profile:a',profile);return {ready:true};
  });
  await wait(25);assert(finance.phoenix.authorized('a'),'Installed financial heartbeat did not arm Phoenix');
  a.getComponent('minecraft:health').setCurrentValue(20);a.getComponent('minecraft:equippable').setEquipment(EquipmentSlot.Offhand,new ItemStack('minecraft:totem_of_undying',1));
  a.applyDamage(1000,{cause:EntityDamageCause.entityAttack,damagingEntity:outside});await wait(5);
  assert(health(a)>0&&!a.getComponent('minecraft:equippable').getEquipment(EquipmentSlot.Offhand)&&finance.phoenix.authorized('a'),'Installed Totem-first rule consumed Phoenix or allowed death');
  receipt.checks.nativeInstalledTotemFirst=true;
  a.getComponent('minecraft:health').setCurrentValue(20);await wait(12);
  a.applyDamage(25,{cause:EntityDamageCause.entityAttack,damagingEntity:outside});await wait(4);
  assert(health(a)>0&&health(a)<20&&finance.phoenix.authorized('a'),'Absorption survivor lost Phoenix or native damage did not resolve');
  assert(isCombatSubsystemOperational(),'Installed runtime fenced after native Absorption');
  receipt.checks.nativeAbsorptionSurvivalPreservesPhoenix=true;

  // Isolate the already qualified no-absorption Phoenix case. This is test setup,
  // not a production ban or a claim to support unknown remaining golden hearts.
  for(const effect of ['absorption','regeneration','fire_resistance'])a.removeEffect(effect);
  a.getComponent('minecraft:health').setCurrentValue(20);await wait(12);
  a.applyDamage(1000,{cause:EntityDamageCause.entityAttack,damagingEntity:outside});a.applyDamage(1000,{cause:EntityDamageCause.entityAttack,damagingEntity:outside});await wait(4);
  assert(health(a)===8&&!finance.phoenix.authorized('a')&&!finance.combat.profile('a').streak.phoenixAvailable,'Installed Phoenix did not restore8HP with durable spending and same-tick protection');
  receipt.checks.nativeInstalledPhoenixDurableFourHearts=true;
  await wait(12);a.applyDamage(1000,{cause:EntityDamageCause.entityAttack,damagingEntity:outside});await wait(5);
  assert(health(a)<=0&&finance.combat.profile('a').streak.currentStreak===0,'Actual wilderness death did not reset the authoritative streak');
  assert(dimension.getEntities({type:'entity:grave_inventory'}).some(grave=>grave.hasTag(a.id)),'Actual wilderness death did not create its owned grave');
  assert(engine.getDiagnostics().invariantHolds,'Installed wilderness path broke reserve accounting');
  resetCombatSubsystemForTesting();resetFinancialGameplayForTesting();
  const cold=new EconomyEngine(new WorldStoragePort(),{},new MinecraftInventory(),{storageBackend:'cow'});assert(cold.initialize().ok,'Installed wilderness cold root failed');
  assert(JSON.parse(cold.getLedger().publicHolds.get('combat:phoenix:a').payload).data.status==='CONSUMED','Installed spent Phoenix did not persist');
  receipt.checks.nativeInstalledConfirmedDeathAndSpentRecovery=true;
  receipt.absorptionRemainingShieldQualified=false;receipt.approvedPolicy='Vanilla damage/Totems while Absorption effect active; Phoenix waits until expiry';receipt.clientRenderingQualified=false;receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{resetCombatSubsystemForTesting();resetFinancialGameplayForTesting();Date.now=baseNow;system.afterEvents.scriptEventReceive.unsubscribe(listen);for(const player of players)try{player.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
