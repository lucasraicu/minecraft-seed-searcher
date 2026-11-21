// Disposable BDS only. This module is never imported by the gameplay pack.
import { world,system,GameMode,EntityDamageCause,ItemStack,EquipmentSlot } from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import { MinecraftCrownItemFactory,prepareMinecraftCrownReward } from '../../src/runtime/crown_items.js';
import {prepareNativeCrownDelivery} from '../../src/runtime/crown_delivery.js';
import { CROWN_LOTS,crownAuctionWindow } from '../../src/core/auction_calendar.js';
import { CombatRuntime } from '../../src/runtime/combat_runtime.js';
import { createBedrockCombatEnvironmentPort } from '../../src/gameplay/combat_integration.js';
import { createMatch } from '../../src/core/colosseum_engine.js';
import { EconomyEngine } from '../../src/core/engine.js';
import { WorldStoragePort } from '../../src/runtime/storage.js';
import { MinecraftInventory } from '../../src/runtime/inventory.js';
import { FinancialGateway } from '../../src/core/financial_gateway.js';
import { LotteryServices } from '../../src/core/lottery_services.js';

const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
let emitted=false;
function emit(receipt){if(emitted)return;emitted=true;console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
function assert(value,message){if(!value)throw Error(message);}
function inventory(player){
  const c=player.getComponent('minecraft:inventory')?.container;if(!c)throw Error('Native player inventory unavailable');
  const rows=[];for(let slot=0;slot<c.size;slot++){const item=c.getItem(slot);if(item)rows.push({slot,typeId:item.typeId,amount:item.amount,
    name:item.nameTag??'',lore:item.getLore(),dp:item.getDynamicPropertyIds().map(key=>[key,item.getDynamicProperty(key)])});}
  return rows;
}
system.run(async()=>{
  const receipt={probe:'combat-finance-native-capabilities-v1',checks:{},rewards:[],errors:[],
    liveWorldModified:false,clientRenderingQualified:false,graveLogoutCustodyQualified:false,silentStalkerQualified:false};
  let a,b;const subscriptions=[];
  try{
    const factory=new MinecraftCrownItemFactory();
    for(const lot of CROWN_LOTS)try{const items=prepareMinecraftCrownReward(lot.day);receipt.rewards.push({day:lot.day,prepared:true,observed:items.map(i=>factory.inspect(i))});}
      catch(error){receipt.rewards.push({day:lot.day,prepared:false,error:String(error)});}
    receipt.checks.nativeRewardPreparationAttempted=receipt.rewards.length===24;
    if(typeof gameTest.spawnSimulatedPlayer!=='function'){
      receipt.errors.push('Pinned BDS has no global GameTest.spawnSimulatedPlayer; real player combat/inventory checks remain unqualified.');
      receipt.status='UNQUALIFIED_PLAYER_CAPABILITY';emit(receipt);return;
    }
    const dimension=world.getDimension('minecraft:overworld');
    await world.tickingAreaManager.createTickingArea('finance_capabilities',{dimension,from:{x:96,y:64,z:96},to:{x:143,y:100,z:143}});await wait(10);
    for(let x=108;x<=116;x++)for(let z=108;z<=116;z++)dimension.getBlock({x,y:79,z})?.setType('minecraft:stone');
    a=gameTest.spawnSimulatedPlayer({dimension,x:110,y:80,z:110},'FinanceProbeA',GameMode.Survival);
    b=gameTest.spawnSimulatedPlayer({dimension,x:112,y:80,z:110},'FinanceProbeB',GameMode.Survival);
    await wait(10);assert(a&&b,'Simulated native players unavailable');
    for(const [player,account] of [[a,'native_a'],[b,'native_b']]){
      player.setDynamicProperty('bedrock_econ:account_id',account);
      world.setDynamicProperty(`bedrock_econ:player_binding:${player.id}`,account);
      world.setDynamicProperty(`bedrock_econ:account_binding:${account}`,player.id);
      player.getComponent('minecraft:inventory').container.setItem(0,new ItemStack('minecraft:diamond',2));
    }
    const engine=new EconomyEngine(new WorldStoragePort(),{},new MinecraftInventory(),{storageBackend:'cow'});
    assert(engine.initialize().ok,'Native financial initialization failed');
    assert(engine.deposit('native_a',2).ok&&engine.deposit('native_b',2).ok,'Real player diamond deposit failed');
    for(let slot=0;slot<20;slot++)a.getComponent('minecraft:inventory').container.setItem(slot,new ItemStack('minecraft:diamond',64));
    assert(engine.depositRoyalDiamonds('native_a',1280,1).ok,'Real1280diamond Treasury replenishment failed');
    assert(engine.getLedger().publicHolds.get('royal:free')?.coins===12800,'Starting Treasury must be12800backedcoins');
    const gateway=new FinancialGateway(engine),lottery=new LotteryServices(gateway,()=>0.5);
    const date=Date.parse('2026-10-26T17:00:00Z');lottery.tick(date);
    lottery.buyDaily('native_a',1,1,date);lottery.buyDaily('native_b',1,1,date);lottery.tick(Date.parse('2026-10-27T03:00:00Z'));
    assert(engine.getDiagnostics().invariantHolds,'Native financial conservation failed');
    const cold=new EconomyEngine(new WorldStoragePort(),{},new MinecraftInventory(),{storageBackend:'cow'});
    assert(cold.initialize().ok&&cold.getDiagnostics().invariantHolds,'Cold native property readback failed');
    assert(new LotteryServices(new FinancialGateway(cold)).daily(date).lastDraw?.prize===10,'Native lottery winner not persisted');
    receipt.checks.realDiamondDepositAndTreasury=true;receipt.checks.nativeCOWLotteryAtomicReadback=true;
    // Qualify the same exact native delivery adapter used by player claims.
    const nativeInventory=a.getComponent('minecraft:inventory').container;
    for(let slot=0;slot<nativeInventory.size;slot++)nativeInventory.setItem(slot,undefined);
    nativeInventory.setItem(0,new ItemStack('minecraft:diamond',64));
    assert(engine.deposit('native_a',64).ok,'Claim campaign real diamond funding failed');
    assert(engine.activateBankCard('native_a').ok,'Claim campaign activation failed');
    const firstDate='2026-10-26',firstWindow=crownAuctionWindow(firstDate,1);
    assert(engine.configureCrownCalendar('native_operator','native_claims',firstDate,firstWindow.startEpochMs).ok,'Native auction calendar failed');
    const custodyPositions=[{x:108,y:80,z:108},{x:110,y:80,z:108}];
    await wait(2);
    for(const point of custodyPositions){const block=dimension.getBlock(point);assert(block,'Native reward chest chunk is not loaded');block.setType('minecraft:chest');}
    await wait(2);
    const custodyContainers=custodyPositions.map(point=>dimension.getBlock(point).getComponent('minecraft:inventory').container);
    const custody=[];let custodyIndex=0;
    receipt.claims=[];
    for(let day=1;day<=24;day++){
      const window=crownAuctionWindow(firstDate,day),opened=engine.openCrownAuction(window.startEpochMs);
      assert(opened.ok&&opened.value,'Native day'+day+' auction open failed');
      const auction=opened.value;
      assert(engine.bidCrownAuction('native_a',auction.id,10,day,auction.revision,window.startEpochMs+1).ok,'Native bid failed');
      assert(engine.settleCrownAuction(auction.id,window.settlementEpochMs).ok,'Native settlement failed');
      const claim=engine.getLedger().auctionClaims.get('claim:'+auction.id);assert(claim,'Native claim missing');
      for(let slot=0;slot<nativeInventory.size;slot++)nativeInventory.setItem(slot,undefined);
      if(day===1){
        for(let slot=0;slot<nativeInventory.size;slot++)nativeInventory.setItem(slot,new ItemStack('minecraft:stone',64));
        const full=prepareNativeCrownDelivery(a,day,()=>true,true);
        assert(full.hasCapacity===false&&!engine.deliverCrownClaim('native_a',claim.id,full,window.settlementEpochMs).ok,'Full inventory was accepted');
        assert(engine.getLedger().auctionClaims.get(claim.id).status==='PENDING','Full inventory changed claim');
        for(let slot=0;slot<nativeInventory.size;slot++)nativeInventory.setItem(slot,undefined);
        receipt.checks.nativeFullInventoryClaimUnchanged=true;
      }
      const prepared=prepareNativeCrownDelivery(a,day,()=>a.isValid,true);
      const delivered=engine.deliverCrownClaim('native_a',claim.id,prepared,window.settlementEpochMs);assert(delivered.ok,'Native delivery failed for day'+day+': '+(delivered.ok?'':delivered.error.message)+'; diagnostics='+JSON.stringify(engine.getDiagnostics()));
      const observations=JSON.parse(prepared.manifest);
      let itemIndex=0;
      for(let slot=0;slot<nativeInventory.size;slot++)if(nativeInventory.getItem(slot)){
        const containerIndex=Math.floor(custodyIndex/27),targetSlot=custodyIndex%27;
        nativeInventory.moveItem(slot,targetSlot,custodyContainers[containerIndex]);
        const observed=factory.inspect(custodyContainers[containerIndex].getItem(targetSlot));
        assert(JSON.stringify(observed)===JSON.stringify(observations[itemIndex]),'Physical reward transfer changed native payload');
        custody.push({day,position:custodyPositions[containerIndex],slot:targetSlot,observed});custodyIndex++;itemIndex++;
      }
      receipt.claims.push({day,claimId:claim.id,delivered:true,manifest:prepared.manifest});
      await wait(2); // Independent player transactions use separate script ticks.
    }
    const fresh=new EconomyEngine(new WorldStoragePort(),{},new MinecraftInventory(),{storageBackend:'cow'});
    const loaded=fresh.initialize();assert(loaded.ok,'Cold claim root failed: '+JSON.stringify(loaded));
    const lastInventory=JSON.stringify(inventory(a));
    for(const saved of receipt.claims){
      let replayWrites=0;
      const replay=fresh.deliverCrownClaim('native_a',saved.claimId,{day:saved.day,manifest:saved.manifest,hasCapacity:true,nativeQualified:true,deliver:()=>{replayWrites++;return 'DELIVERED';}},crownAuctionWindow(firstDate,saved.day).settlementEpochMs+1);
      assert(replay.ok&&replayWrites===0&&JSON.stringify(inventory(a))===lastInventory,'Cold claim replay failed: '+JSON.stringify(replay));
      saved.coldRootReplayBlocked=true;
    }
    receipt.checks.nativeAll24ClaimsDeliveredAndColdRootReplayBlocked=receipt.claims.length===24;
    world.setDynamicProperty('economy:qualification_reward_custody',JSON.stringify(custody));
    receipt.checks.nativeRewardCustodyManifestSaved=true;
    for(let slot=0;slot<nativeInventory.size;slot++)nativeInventory.setItem(slot,undefined);
    const marker=new ItemStack('economy:bounty_compass');marker.nameTag='Native inventory evidence';marker.setLore(['Preserve this exact evidence']);
    marker.setDynamicProperty('economy:probe_evidence','unchanged');a.getComponent('minecraft:inventory').container.setItem(2,marker);
    a.getComponent('minecraft:health').setCurrentValue(20);b.getComponent('minecraft:health').setCurrentValue(20);
    const base=createBedrockCombatEnvironmentPort(id=>id===a.id?a:id===b.id?b:undefined);
    let inBefore=false,synchronousWrites=0,deathCount=0,interceptions=0;
    const env={...base,isArenaCustodyQualified:()=>true,restoreHealthAndSaturation:(...args)=>{
      if(inBefore)synchronousWrites++;base.restoreHealthAndSaturation(...args);
    }};
    const runtime=new CombatRuntime({dimension:dimension.id,plazaSafeBounds:{min:{x:10,y:70,z:10},max:{x:20,y:90,z:20}},
      arenaBounds:{min:{x:100,y:70,z:100},max:{x:130,y:90,z:130}},safePlazaSpawn:{x:15,y:80,z:15},
      arenaSpectatorSpawn:{x:125,y:80,z:125},combatTagDurationMs:10000,ggDurationMs:6000,maxMatchDurationMs:300000,allowEquipmentWear:true},env);
    const now=Date.now();runtime.registerMatch(createMatch({matchId:'native_ko',mode:'1v1',stakeTier:5,createdAt:now,
      participants:[{playerId:a.id,team:'team_a',initialRating:1000},{playerId:b.id,team:'team_b',initialRating:1000}]}));
    runtime.startStagingMatch('native_ko',now+1);runtime.startCombatMatch('native_ko',now+2);runtime.processDeferredMutations();
    const before=world.beforeEvents.entityHurt;assert(typeof before?.subscribe==='function','Native cancellable player pre-hurt absent');
    const hurt=event=>{
      if(event.hurtEntity.id!==a.id&&event.hurtEntity.id!==b.id)return;
      const translated={hurtEntityId:event.hurtEntity.id,damage:event.damage,healthPhase:'POST_DAMAGE',absorptionUnresolved:!!event.hurtEntity.getEffect('absorption'),observedHealthAfterDamage:event.hurtEntity.getComponent('minecraft:health').currentValue,damageSource:{cause:event.damageSource.cause,
        damagingEntityId:event.damageSource.damagingEntity?.id},hurtLocation:event.hurtEntity.location,hurtDimension:dimension.id,
        resolutionTick:system.currentTick,cancel:false};
      inBefore=true;let result;try{result=runtime.handleEntityHurtBefore(translated);}finally{inBefore=false;}
      if(result.cancelled){event.cancel=true;interceptions++;}system.run(()=>runtime.processDeferredMutations());
    };
    before.subscribe(hurt);subscriptions.push(()=>before.unsubscribe(hurt));
    const died=event=>{if(event.deadEntity.id===a.id||event.deadEntity.id===b.id)deathCount++;};
    world.afterEvents.entityDie.subscribe(died);subscriptions.push(()=>world.afterEvents.entityDie.unsubscribe(died));
    const originalInventory=JSON.stringify(inventory(a));
    a.applyDamage(2,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(4);
    assert(a.getComponent('minecraft:health').currentValue===18,'Nonlethal native damage was applied incorrectly/doubled');
    a.getComponent('minecraft:health').setCurrentValue(20);await wait(12);
    a.applyDamage(11,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(4);
    assert(a.getComponent('minecraft:health').currentValue===9&&runtime.getMatch('native_ko').state==='ACTIVE','Nonfatal11damage incorrectly became a knockout');
    receipt.checks.nativePostDamageHealthNoFalseKnockout=true;
    a.getComponent('minecraft:health').setCurrentValue(20);await wait(12);
    a.getComponent('minecraft:equippable').setEquipment(EquipmentSlot.Head,new ItemStack('minecraft:diamond_helmet'));
    a.applyDamage(100,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(8);
    assert(interceptions>0&&synchronousWrites===0,'Restricted callback interception/world-write isolation failed');
    assert(deathCount===0&&a.getComponent('minecraft:health').currentValue>0,'Arena KO caused a real native player death');
    assert(JSON.stringify(inventory(a))===originalInventory,'Arena KO changed inventory identity/count/lore/dynamic properties');
    assert(a.getComponent('minecraft:equippable').getEquipment(EquipmentSlot.Head)?.typeId==='minecraft:diamond_helmet','Arena KO lost equipped item');
    receipt.checks.actualPlayerPreHurtIntercepted=true;receipt.checks.zeroSynchronousWorldWrites=true;
    receipt.checks.noDoubleNativeNonlethalDamage=true;receipt.checks.nativeInventoryAndEquipmentRetained=true;
    receipt.checks.ordinaryEquipmentWearPermitted=true;
    try{receipt.biome=dimension.getBiome(a.location)?.id;receipt.checks.nativeBiomeAvailable=typeof receipt.biome==='string';}
    catch(error){receipt.biomeError=String(error);receipt.checks.nativeBiomeAvailable=false;}
    receipt.status='PASS_TESTED_CAPABILITIES';
  }catch(error){receipt.errors.push(String(error));receipt.status='FAIL';}
  finally{
    for(const unsubscribe of subscriptions)try{unsubscribe();}catch{}
    try{a?.disconnect();b?.disconnect();}catch{}
    emit(receipt);
  }
});
