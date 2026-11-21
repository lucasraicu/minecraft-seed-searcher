// Disposable protocol qualification; authenticated reconnect is explicitly excluded.
// Installed listeners with explicit qualification readiness; no production gate bypass.
import {world,system,GameMode,ItemStack,EquipmentSlot,EntityDamageCause} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {EconomyEngine} from '../../src/core/engine.js';
import {itemIdentity} from '../../src/runtime/item_fingerprint.js';
import {WorldStoragePort} from '../../src/runtime/storage.js';
import {MinecraftInventory} from '../../src/runtime/inventory.js';
import {installFinancialGameplay,financialServices,resetFinancialGameplayForTesting} from '../../src/gameplay/financial_gameplay.js';
import {installCombatAndBountySubsystem,createBedrockCombatEnvironmentPort,getCombatRuntime,resetCombatSubsystemForTesting} from '../../src/gameplay/combat_integration.js';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
const assert=(value,message)=>{if(!value)throw Error(message);};
const health=player=>player.getComponent('minecraft:health').currentValue;
system.run(async()=>{
 const receipt={probe:'native-combat-log-capture-v1',status:'FAIL',checks:{},errors:[],observations:[],physicalCheckpointInputQualified:false,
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
  const deps={combatLogPort:{isQualified:true},financialPort:{isQualified:true},nativeCustodyPort:{isQualified:true},combatEnvPort:{...native,isArenaCustodyQualified:()=>true},playerResolver:resolver,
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
  const [departing,b,outside]=players;
  assert(finance.combatLog?.qualified()===true,'Installed native departure/shutdown capabilities unavailable');
  for(let i=0;i<players.length;i++)players[i].teleport({x:154+i*4,y:80,z:120},{dimension});await wait(12);
  departing.applyDamage(2,{cause:EntityDamageCause.entityAttack,damagingEntity:outside});await wait(3);
  const departurePoint={...departing.location},oldEntityId=departing.id;departing.disconnect();await wait(5);
  const saved=finance.combatLog.recovery.read('a');assert(saved?.phase==='READY'&&saved.executionEntityId===undefined,'Actual leave did not save a pending consequence without killing offline inventory');
  assert(Math.abs(saved.location.x-departurePoint.x)<.1&&engine.isAccountFenced('a'),'Actual departure position/account fence missing');
  receipt.checks.nativeActualLeaveCaptureAndFence=true;
  // Explicit fixture binding of a fresh native actor to the account. This tests
  // the server protocol and actual custody, NOT authenticated/offline inventory
  // restoration. The disconnected actor had no reward items in its inventory.
  const replacement=gameTest.spawnSimulatedPlayer({dimension,x:168,y:80,z:120},'CombatLogRebound',GameMode.Survival);players[0]=replacement;
  replacement.setDynamicProperty('bedrock_econ:account_id','a');world.setDynamicProperty(`bedrock_econ:player_binding:${replacement.id}`,'a');world.setDynamicProperty('bedrock_econ:account_binding:a',replacement.id);
  replacement.setSpawnPoint({dimension,x:138,y:80,z:120});
  const inventory=replacement.getComponent('minecraft:inventory').container;inventory.setItem(0,new ItemStack('minecraft:diamond',9));
  const sword=new ItemStack('minecraft:diamond_sword',1);sword.nameTag='Reconnect original sword';sword.getComponent('minecraft:durability').damage=19;inventory.setItem(1,sword);
  replacement.getComponent('minecraft:equippable').setEquipment(EquipmentSlot.Chest,new ItemStack('minecraft:diamond_chestplate',1));
  await wait(30);
  const completed=finance.combatLog.recovery.read('a');assert(completed?.phase==='COMPLETE','Actual native reconnect protocol did not complete: '+JSON.stringify(completed));
  const grave=dimension.getEntities({type:'entity:grave_inventory'}).find(entity=>entity.id===completed.graveId);assert(grave?.hasTag(replacement.id),'Actual correlated owner grave missing');
  assert(Math.hypot(grave.location.x-saved.location.x,grave.location.y-saved.location.y,grave.location.z-saved.location.z)<3,'Grave was not at the recorded disconnect location');
  const stored=grave.getComponent('minecraft:inventory').container,contents=[];
  for(let slot=0;slot<stored.size;slot++){const item=stored.getItem(slot);if(item)contents.push({slot,typeId:item.typeId,amount:item.amount,nameTag:item.nameTag??'',lore:item.getLore(),identity:itemIdentity(item)});}
  assert(contents.some(item=>item.typeId==='minecraft:diamond'&&item.amount===9)&&contents.some(item=>item.nameTag==='Reconnect original sword')&&contents.some(item=>item.typeId==='minecraft:diamond_chestplate'),'Actual native inventory/equipment custody incomplete');
  assert(engine.getAccount('outside').coins===96&&finance.combat.profile('outside').streak.slayerKillsTotal===1,'Deferred actual death failed its normal bounty settlement');
  assert(!engine.isAccountFenced('a')&&engine.getDiagnostics().invariantHolds,'Finished recovery did not release account safely');
  const beforeCoins=engine.getAccount('outside').coins;
  finance.combatLog.coordinator.reconnect(replacement.id);await wait(3);assert(engine.getAccount('outside').coins===beforeCoins,'Reconnect duplicated the bounty payout');
  receipt.checks.nativeReboundProtocolActualGraveAndSinglePayment=true;
  finance.combat.postBounty('outside','b',10,2,Date.now());finance.combat.acceptHunt('outside','b',2,Date.now());
  b.applyDamage(2,{cause:EntityDamageCause.entityAttack,damagingEntity:outside});await wait(3);
  assert(getCombatRuntime().isCombatTagged(b.id,Date.now()),'Shutdown fixture was not combat tagged');
  const snapshot={version:1,account:'a',consequenceId:completed.consequenceId,graveId:grave.id,ownerEntity:replacement.id,oldEntityId,contents,dimension:dimension.id,
   payoutAccount:'outside',payoutBalance:engine.getAccount('outside').coins,shutdownAccount:'b'};
  world.setDynamicProperty('qualification:combat_log_stopped_fixture',JSON.stringify(snapshot));
  receipt.authenticatedReconnectQualified=false;receipt.offlineOriginalInventoryRestorationQualified=false;receipt.simulatedAccountRebinding=true;
  receipt.checks.nativeTaggedShutdownFixtureReady=true;receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{
  // Keep tagged players and handlers active for the clean-stop collector. Do not
  // disconnect them/reset callbacks or restore the pinned clock before shutdown.
  console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));
 }
});
