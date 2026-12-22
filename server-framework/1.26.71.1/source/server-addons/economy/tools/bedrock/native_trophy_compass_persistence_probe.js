// Financial/native claim integration fixture, not proof of the bounty-kill producer.
import {world,system,GameMode,ItemStack} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {jsonBytes} from '../../src/core/financial_state.js';
import {CombatServices} from '../../src/core/combat_services.js';
import {CombatTrophies,queueTrophy} from '../../src/core/combat_trophies.js';
import {prepareTrophy,observeTrophyDelivery} from '../../src/runtime/combat_trophies.js';
import {itemIdentity} from '../../src/runtime/item_fingerprint.js';
import {WorldStoragePort} from '../../src/runtime/storage.js';
import {MinecraftInventory} from '../../src/runtime/inventory.js';
import {deliverBountyCompass,installFinancialGameplay,financialServices,resetFinancialGameplayForTesting} from '../../src/gameplay/financial_gameplay.js';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
const assert=(value,message)=>{if(!value)throw Error(message);};
const inventory=player=>player.getComponent('minecraft:inventory').container;
system.run(async()=>{
 const receipt={probe:'native-trophy-compass-capture-v1',status:'FAIL',checks:{},errors:[],liveWorldModified:false,
  bountyKillProducerQualified:false,authenticatedPlayerReturnQualified:false};
 const players=[],originalNow=Date.now,now=Date.parse('2026-10-26T17:00:00Z');Date.now=()=>now;
 try{
  const dimension=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('reward_capture',{dimension,from:{x:96,y:64,z:96},to:{x:143,y:110,z:143}});await wait(3);
  for(let x=118;x<=141;x++)for(let z=118;z<=124;z++)dimension.getBlock({x,y:79,z}).setType('minecraft:stone');
  const ids=['poster','automatic','target'];
  for(let i=0;i<ids.length;i++){
   const player=gameTest.spawnSimulatedPlayer({dimension,x:120+i*3,y:80,z:120},`RewardOwner${i}`,GameMode.Survival);players.push(player);
   player.setDynamicProperty('bedrock_econ:account_id',ids[i]);world.setDynamicProperty(`bedrock_econ:player_binding:${player.id}`,ids[i]);world.setDynamicProperty(`bedrock_econ:account_binding:${ids[i]}`,player.id);
  }
  await wait(3);const engine=new EconomyEngine(new WorldStoragePort(),{},new MinecraftInventory(),{storageBackend:'cow'});assert(engine.initialize().ok,'Claim ledger initialization failed');
  for(let i=0;i<ids.length;i++){engine.getOrCreateAccount(ids[i],ids[i]);engine.commit();inventory(players[i]).setItem(0,new ItemStack('minecraft:diamond',10));assert(engine.deposit(ids[i],10).ok,'Real participant deposit failed');}
  for(let slot=0;slot<20;slot++)inventory(players[0]).setItem(slot,new ItemStack('minecraft:diamond',64));assert(engine.depositRoyalDiamonds('poster',1280,1).ok,'Actual starting Treasury reserve deposit failed');
  const gateway=new FinancialGateway(engine),combat=new CombatServices(gateway),trophies=new CombatTrophies(gateway);
  const keys=['normal','observed','held','full'].map(kind=>`trophy:poster:target:${kind}`);
  gateway.transact({issuer:'native_trophy_fixture',sequence:1,body:{count:4},now},draft=>{for(const key of keys)queueTrophy(draft,{key,poster:'poster',target:'target',hunter:'automatic',streak:7,timestamp:now});return {queued:true};});
  const chestPosition={x:140,y:80,z:120};dimension.getBlock(chestPosition).setType('minecraft:chest');await wait(2);
  const chest=dimension.getBlock(chestPosition).getComponent('minecraft:inventory').container,stored=[];
  const store=(player,type,label)=>{
   const inv=inventory(player);let slot=-1;for(let i=0;i<inv.size;i++)if(inv.getItem(i)?.typeId===type){slot=i;break;}
   assert(slot>=0,'Expected actual reward item missing: '+label);const destination=stored.length,identity=itemIdentity(inv.getItem(slot));
   inv.transferItem(slot,chest);assert(!inv.getItem(slot),'Native reward source was not cleared');assert(itemIdentity(chest.getItem(destination))===identity,'Native reward transfer changed metadata');stored.push({slot:destination,label,identity});
  };
  const names={target:'長'.repeat(48),hunter:'狩'.repeat(48)};
  for(let i=0;i<3;i++){
   const record=trophies.records('poster').find(value=>value.key===keys[i]),plan=prepareTrophy(players[0],record,names,()=>true);
   const supplied=i===0?plan:{...plan,deliver:()=>{assert(plan.deliver()==='DELIVERED','Native head write/readback failed');throw Error('Injected exception after actual native write');}};
   assert(trophies.claim('poster',record.key,supplied,now)===(i===0?'DELIVERED':'HELD'),'Native trophy claim outcome incorrect');
   if(i===1){const saved=trophies.records('poster').find(value=>value.key===record.key),manifest=observeTrophyDelivery(players[0],saved,()=>true);assert(manifest&&jsonBytes(JSON.stringify({owner:'poster',manifest}))>512,'Long native manifest fixture did not exceed512bytes');trophies.acknowledgeObservedDelivery('poster',record.key,manifest,now);}
   store(players[0],'minecraft:player_head',keys[i]);
  }
  const inv=inventory(players[0]);for(let slot=0;slot<inv.size;slot++)inv.setItem(slot,new ItemStack('minecraft:stone',64));
  const full=trophies.records('poster').find(value=>value.key===keys[3]);assert(trophies.claim('poster',full.key,prepareTrophy(players[0],full,names,()=>true),now)==='PENDING','Full inventory trophy did not remain pending');
  for(let slot=0;slot<inv.size;slot++)inv.setItem(slot,undefined);
  receipt.checks.nativeFinancialTrophyCapacityAndObservedRecovery=true;
  combat.postBounty('poster','target',20,1,now);const paid=combat.acceptHunt('poster','target',1,now);
  assert(deliverBountyCompass({combat},players[0],'poster','target','Target',1,paid.licenseId,false).delivered,'Actual paid compass delivery failed');store(players[0],'economy:bounty_compass','paid');
  gateway.transact({issuer:'native_rampage_fixture',sequence:1,body:{streak:5},now},draft=>{const profile=combat.profile('target');profile.streak={...profile.streak,currentStreak:5};draft.state('combat:profile:target',profile);return {ready:true};});
  engine.getBankCommission=()=>({commissioned:true,dimension:dimension.id,bounds:{min:{x:-100,y:0,z:-100},max:{x:-90,y:100,z:-90}}});
  const before=engine.getAccount('automatic').coins;
  installFinancialGameplay({engine,bank:{isMaintenance:()=>false},account:player=>player.getDynamicProperty('bedrock_econ:account_id')});
  const automatic=financialServices().combat.getIssuance('automatic','target',1);resetFinancialGameplayForTesting();
  assert(automatic?.status==='DELIVERED'&&automatic.kind==='FREE_RAMPAGE'&&engine.getAccount('automatic').coins===before,'Actual automatic login issuance failed');store(players[1],'economy:bounty_compass','automatic');
  receipt.checks.nativePaidAndAutomaticCompassPersistenceFixture=true;
  const snapshot={version:1,dimension:dimension.id,chestPosition,stored,keys,statuses:trophies.records('poster').map(record=>({key:record.key,status:record.status,manifest:record.manifest})),paid:combat.getIssuance('poster','target',1),automatic,coins:ids.map(id=>[id,engine.getAccount(id).coins])};
  world.setDynamicProperty('qualification:reward_stopped_fixture',JSON.stringify(snapshot));assert(engine.getDiagnostics().invariantHolds,'Claim fixture accounting failed');receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{resetFinancialGameplayForTesting();Date.now=originalNow;for(const player of players)try{player.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
