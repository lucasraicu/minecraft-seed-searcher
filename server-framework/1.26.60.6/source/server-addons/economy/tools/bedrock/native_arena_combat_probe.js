import {world,system,GameMode,ItemStack,EquipmentSlot,EntityDamageCause,Potions} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {EconomyEngine} from '../../src/core/engine.js';
import {WorldStoragePort} from '../../src/runtime/storage.js';
import {MinecraftInventory} from '../../src/runtime/inventory.js';
import {installFinancialGameplay,financialServices,resetFinancialGameplayForTesting} from '../../src/gameplay/financial_gameplay.js';
import {installCombatAndBountySubsystem,createBedrockCombatEnvironmentPort,getCombatRuntime,resetCombatSubsystemForTesting} from '../../src/gameplay/combat_integration.js';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
const assert=(value,message)=>{if(!value)throw Error(message);};
const health=player=>player.getComponent('minecraft:health').currentValue;
const reloadResult=typeof __RELOAD_ARENA_RESULT__!=='undefined'&&__RELOAD_ARENA_RESULT__===true;
const captureResult=typeof __CAPTURE_ARENA_RESULT__!=='undefined'&&__CAPTURE_ARENA_RESULT__===true;
system.run(async()=>{
 const receipt={probe:captureResult?'native-arena-stopped-capture-v1':reloadResult?'native-installed-arena-result-recovery-v1':'native-installed-arena-combat-v1',status:'FAIL',checks:{},errors:[],observations:[],physicalCheckpointInputQualified:false,
  fullSpectatorProtectionQualified:false,clientRenderingQualified:false,qualificationFixture:true,liveWorldModified:false};
 const players=[],ack=new Map(),baseNow=Date.now,start=baseNow();Date.now=()=>Date.parse('2026-10-26T17:00:00Z')+(baseNow()-start);
 const listen=event=>{if(event.id==='economy:arena_respawn_ack'&&event.sourceType==='Server'&&!event.sourceEntity&&!event.sourceBlock)try{const p=JSON.parse(event.message);ack.set(p.requestId,p);}catch{}};
 system.afterEvents.scriptEventReceive.subscribe(listen);
 try{
  const dimension=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('installed_arena',{dimension,from:{x:96,y:64,z:96},to:{x:143,y:110,z:143}});await wait(3);
  for(let x=116;x<=139;x++)for(let z=116;z<=126;z++)dimension.getBlock({x,y:79,z}).setType('minecraft:stone');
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
  finance.combat.joinArena('a','1v1',10,1,now,owner=>finance.arena.eligible(owner));
  const queued=finance.combat.joinArena('b','1v1',10,1,now,owner=>finance.arena.eligible(owner));
  const match=finance.combat.matches().find(value=>value.matchId===queued.matchId);await finance.arena.admit(match);
  const runtime=getCombatRuntime();assert(runtime.getMatch(match.matchId).state==='ACTIVE','Actual staged match did not start');
  const [a,b,spectator]=players;await wait(12);
  b.applyDamage(3,{cause:EntityDamageCause.entityAttack,damagingEntity:a});await wait(4);
  assert(health(b)===17,'Actual installed damage guards blocked registered opponents');
  receipt.checks.nativeInstalledAdmissionAndOpponentDamage=true;
  for(const [target,attacker] of [[a,spectator],[spectator,a]]){
   const before=health(target);target.applyDamage(5,{cause:EntityDamageCause.entityAttack,damagingEntity:attacker});await wait(4);
   assert(health(target)===before,'Spectator or outside hunter damaged a protected player');
  }
  assert(finance.combat.isWanted('a',Date.now()),'Arena entry removed the player bounty');receipt.checks.nativeSpectatorAndWantedProtection=true;
  const potionCases=[];
  for(const id of ['weakness','harming','poison']){
    for(const effect of b.getEffects())b.removeEffect(effect.typeId);
    b.getComponent('minecraft:health').setCurrentValue(20);
    const effect=Potions.getEffectType(`minecraft:${id}`)??Potions.getEffectType(id);
    spectator.getComponent('minecraft:inventory').container.setItem(0,Potions.resolve(effect,'ThrownSplash'));
    spectator.lookAtLocation(b.location);await wait(2);assert(spectator.useItemInSlot(0),`Actual spectator ${id} throw failed`);await wait(35);
    const effects=b.getEffects().map(effect=>effect.typeId),hp=health(b);potionCases.push({id,hp,effects});
    if(id==='harming')assert(hp<20,'Spectator Instant Harming was incorrectly blocked');
    else assert(effects.some(effect=>effect.endsWith(id)),`Actual spectator ${id} effect was not applied`);
    assert(runtime.getMatch(match.matchId).state==='ACTIVE','Nonlethal spectator potion ended the match');
    spectator.stopUsingItem();
  }
  for(const effect of b.getEffects())b.removeEffect(effect.typeId);
  receipt.potionCases=potionCases;receipt.checks.nativeSpectatorPotionsAllowed=true;
  b.getComponent('minecraft:health').setCurrentValue(20);b.addEffect('absorption',200,{amplifier:1,showParticles:false});await wait(12);
  b.applyDamage(25,{cause:EntityDamageCause.entityAttack,damagingEntity:a});await wait(4);
  receipt.observations.push({case:'shield-survival',health:health(b),state:runtime.getMatch(match.matchId).state});
  assert(health(b)>0&&runtime.getMatch(match.matchId).state==='ACTIVE','Golden-heart survival incorrectly ended the match');
  b.removeEffect('absorption');b.getComponent('minecraft:health').setCurrentValue(20);
  b.getComponent('minecraft:equippable').setEquipment(EquipmentSlot.Offhand,new ItemStack('minecraft:totem_of_undying',1));await wait(12);
  b.applyDamage(1000,{cause:EntityDamageCause.entityAttack,damagingEntity:a});await wait(4);
  assert(health(b)>0&&runtime.getMatch(match.matchId).state==='ACTIVE'&&!b.getComponent('minecraft:equippable').getEquipment(EquipmentSlot.Offhand),'Vanilla Totem did not keep the native match active');
  receipt.checks.nativeTotemAndAbsorptionDoNotEndMatch=true;
  for(const effect of b.getEffects())b.removeEffect(effect.typeId);b.addExperience(137);const xp=b.getTotalXp();
  b.getComponent('minecraft:inventory').container.setItem(0,new ItemStack('minecraft:diamond',7));await wait(12);
  b.applyDamage(1000,{cause:EntityDamageCause.entityAttack,damagingEntity:a});await wait(5);
  assert(runtime.getMatch(match.matchId).outcome==='team_a','Confirmed actual death did not resolve the right winner');
  assert(dimension.getEntities({type:'entity:grave_inventory'}).some(grave=>grave.hasTag(b.id)),'Actual arena defeat did not create the owned grave');
  if(captureResult){
    const saved=finance.combat.matches().find(value=>value.matchId===match.matchId);
    assert(saved?.state==='GG'&&saved.outcome==='team_a','Actual winner is not saved for stopped restore');
    const grave=dimension.getEntities({type:'entity:grave_inventory'}).find(value=>value.hasTag(b.id)),stored=grave.getComponent('minecraft:inventory').container;
    const contents=[];
    for(let slot=0;slot<stored.size;slot++){const item=stored.getItem(slot);if(item)contents.push({slot,typeId:item.typeId,amount:item.amount,nameTag:item.nameTag??'',lore:item.getLore()});}
    assert(contents.some(item=>item.typeId==='minecraft:diamond'&&item.amount===7),'Actual pending grave lost its unique custody fixture');
    const snapshot={version:1,matchId:match.matchId,ggStartedAt:saved.ggStartedAt,dimension:dimension.id,
      winner:'a',loser:'b',winnerEntity:a.id,loserEntity:b.id,graveId:grave.id,gravePosition:grave.location,contents,
      winnerBalance:108,loserBalance:90,beforePaymentWinner:engine.getAccount('a').coins,beforePaymentLoser:engine.getAccount('b').coins};
    world.setDynamicProperty('qualification:arena_stopped_fixture',JSON.stringify(snapshot));
    assert(world.getDynamicProperty('qualification:arena_stopped_fixture')===JSON.stringify(snapshot),'Stopped fixture manifest failed readback');
    resetCombatSubsystemForTesting();resetFinancialGameplayForTesting();
    receipt.capture=snapshot;receipt.checks.nativeSavedWinnerAndGraveReadyForStoppedBackup=true;receipt.status='PASS';return;
  }
  assert(b.respawn()!==false,'Actual defeated fighter did not respawn');await wait(5);
  if(reloadResult){
    const saved=finance.combat.matches().find(value=>value.matchId===match.matchId);
    assert(saved?.state==='GG'&&saved.outcome==='team_a','Native final winner was not durably saved before payment');
    resetCombatSubsystemForTesting();resetFinancialGameplayForTesting();
    const commission=engine.getBankCommission;
    engine=new EconomyEngine(new WorldStoragePort(),{},new MinecraftInventory(),{storageBackend:'cow'});assert(engine.initialize().ok,'Fresh native engine reload failed');
    engine.getBankCommission=commission;platform.engine=engine;installFinancialGameplay(platform);finance=financialServices();
    assert(finance.combat.matches().find(value=>value.matchId===match.matchId)?.outcome==='team_a','Finance startup replaced the saved winner');
    assert(installCombatAndBountySubsystem(platform,deps).operational,'Fresh installed combat recovery did not initialize');
    receipt.checks.nativeSavedWinnerSurvivesFreshEngineReload=true;
  }
  await wait(145);
  assert(b.getTotalXp()===xp&&b.getSpawnPoint()?.x===138,'Actual defeat did not preserve XP/home spawn');
  assert(finance.combat.profile('a').arenaWins===1&&finance.combat.profile('b').arenaLosses===1,'Actual financial result was not committed exactly once');
  assert(engine.getAccount('a').coins===108&&engine.getAccount('b').coins===90,'Actual financial purse or losing stake incorrect');
  assert(finance.combat.profile('a').streak.currentStreak===0&&finance.combat.profile('b').streak.currentStreak===0,'Arena result changed wilderness streaks');
  assert(finance.combat.isWanted('a',Date.now())&&engine.getDiagnostics().invariantHolds,'Arena settlement removed bounty or broke conservation');
  assert(a.getSpawnPoint()?.x===138,'Durable settlement cleanup did not restore the surviving fighter home');
  receipt.checks.nativeConfirmedDeathGraveAndFinancialSettlement=true;receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{resetCombatSubsystemForTesting();resetFinancialGameplayForTesting();Date.now=baseNow;system.afterEvents.scriptEventReceive.unsubscribe(listen);for(const player of players)try{player.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
