// Disposable native inventory + authoritative-ledger qualification, not client/auth proof.
import {world,system,GameMode,ItemStack,EquipmentSlot} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {CombatServices} from '../../src/core/combat_services.js';
import {WorldStoragePort} from '../../src/runtime/storage.js';
import {MinecraftInventory} from '../../src/runtime/inventory.js';
import {deliverBountyCompass,installFinancialGameplay,financialServices,resetFinancialGameplayForTesting} from '../../src/gameplay/financial_gameplay.js';
import {getHeldBountyCompassIdentity,cleanupPlayerBountyCompasses,hasPlayerBountyCompass} from '../../src/runtime/tracker_compass.js';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
const assert=(value,message)=>{if(!value)throw Error(message);};
const inventory=player=>player.getComponent('minecraft:inventory').container;
const count=player=>{let total=0;const inv=inventory(player);for(let i=0;i<inv.size;i++)if(inv.getItem(i)?.typeId==='economy:bounty_compass')total++;return total;};
const fill=(player,full)=>{const inv=inventory(player);for(let i=0;i<inv.size;i++)inv.setItem(i,full?new ItemStack('minecraft:stone',64):undefined);};
system.run(async()=>{
 const receipt={probe:'native-compass-delivery-v1',status:'FAIL',checks:{},cases:[],errors:[],liveWorldModified:false,clientRenderingQualified:false};
 const players=[],originalNow=Date.now;
 // Pin an explicit non-grace financial fixture time; this is not a schedule/DST test.
 const now=Date.parse('2026-10-26T17:00:00Z');Date.now=()=>now;
 try{
  const dimension=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('compass_delivery',{dimension,from:{x:96,y:64,z:96},to:{x:143,y:110,z:143}});await wait(3);
  for(let x=118;x<=132;x++)for(let z=118;z<=124;z++)dimension.getBlock({x,y:79,z}).setType('minecraft:stone');
  const ids=['paid','automatic','throw_before','throw_after','interrupted','target'];
  for(let i=0;i<ids.length;i++){
   const p=gameTest.spawnSimulatedPlayer({dimension,x:120+i*2,y:80,z:120},`Compass${i}`,GameMode.Survival);players.push(p);
   p.setDynamicProperty('bedrock_econ:account_id',ids[i]);
   world.setDynamicProperty(`bedrock_econ:player_binding:${p.id}`,ids[i]);world.setDynamicProperty(`bedrock_econ:account_binding:${ids[i]}`,p.id);
  }
  await wait(3);
  const makeEngine=()=>new EconomyEngine(new WorldStoragePort(),{},new MinecraftInventory(),{storageBackend:'cow'});
  const engine=makeEngine();assert(engine.initialize().ok,'Native ledger initialization failed');
  for(let i=0;i<ids.length;i++){
   engine.getOrCreateAccount(ids[i],`Compass ${i}`);engine.commit();
   inventory(players[i]).setItem(0,new ItemStack('minecraft:diamond',64));
   assert(engine.deposit(ids[i],64).ok,`Backed deposit failed:${ids[i]}`);
  }
  // Actual physical admin reserve; no fixture-minted balances.
  for(let slot=0;slot<20;slot++)inventory(players[0]).setItem(slot,new ItemStack('minecraft:diamond',64));
  assert(engine.depositRoyalDiamonds('paid',1280,1).ok,'1280 physical diamond Treasury deposit failed');
  const gateway=new FinancialGateway(engine),combat=new CombatServices(gateway);
  combat.postBounty('paid','target',20,1,now);
  const state={combat};
  const accept=id=>combat.acceptHunt(id,'target',1,now);
  const deliver=(player,id,license,free=false)=>deliverBountyCompass(state,player,id,'target','Target',1,license,free);
  const paid=accept('paid'),paidBalance=engine.getAccount('paid').coins;
  fill(players[0],true);
  assert(deliver(players[0],'paid',paid.licenseId).spaceBlocked&&combat.getIssuance('paid','target',1).status==='PENDING_INVENTORY_SPACE','Full inventory did not remain safely pending');
  inventory(players[0]).setItem(0,undefined);
  assert(deliver(players[0],'paid',paid.licenseId).delivered&&count(players[0])===1,'Paid native delivery/readback failed');
  const item=inventory(players[0]).getItem(0);
  assert(item.lockMode==='inventory'&&item.keepOnDeath===true&&item.getDynamicProperty('economy:license_id')===paid.licenseId,'Native identity/lock/keepOnDeath missing');
  assert(engine.getAccount('paid').coins===paidBalance,'Delivery repeated the acceptance debit');
  receipt.checks.nativePaidFullInventoryLockAndIdentity=true;
  // Reload the authoritative root in a new engine object; real server-process restore remains separate.
  const cold=makeEngine();assert(cold.initialize().ok,'Cold ledger reload failed');
  state.combat=new CombatServices(new FinancialGateway(cold));
  assert(!deliver(players[0],'paid',paid.licenseId).delivered&&count(players[0])===1,'Cold ledger replay duplicated paid compass');
  state.combat=combat;
  receipt.checks.nativePaidColdLedgerNoDuplicate=true;
  for(const [index,mode] of [[2,'before'],[3,'after']]){
   const id=ids[index],p=players[index],accepted=accept(id);fill(p,false);
   let nativeWrites=0;
   const proxy={isValid:true,sendMessage:message=>p.sendMessage(message),getComponent:name=>name==='minecraft:inventory'?{container:{size:inventory(p).size,emptySlotsCount:inventory(p).emptySlotsCount,getItem:slot=>inventory(p).getItem(slot),addItem:value=>{nativeWrites++;if(mode==='after')inventory(p).addItem(value);throw Error(`injected ${mode} native write`);}}}:undefined};
   assert(deliver(proxy,id,accepted.licenseId).ambiguous,'Native write uncertainty was not held');
   const expected=mode==='after'?1:0;
   assert(count(p)===expected&&nativeWrites===1,'Native injected write count differs');
   assert(!deliver(proxy,id,accepted.licenseId).delivered&&nativeWrites===1&&count(p)===expected,'Uncertain write blindly replayed');
   receipt.cases.push({mode,nativeWrites,physicalCompasses:count(p),status:combat.getIssuance(id,'target',1).status});
  }
  receipt.checks.nativeThrowBeforeAfterNoBlindReplay=true;
  const interrupted=accept('interrupted');combat.beginIssuanceWrite('interrupted','target',1,now);
  const reload=makeEngine();assert(reload.initialize().ok,'Interrupted root reload failed');state.combat=new CombatServices(new FinancialGateway(reload));
  assert(!deliver(players[4],'interrupted',interrupted.licenseId).delivered&&count(players[4])===0,'Saved INTENT replayed native write');
  receipt.checks.nativeInterruptedIntentHeld=true;
  // Only the latest root owns writes from this point onward.
  const liveEngine=reload,liveGateway=new FinancialGateway(liveEngine),liveCombat=new CombatServices(liveGateway);
  liveGateway.transact({issuer:'native_rampage_profile',sequence:1,body:{},now},draft=>{const profile=liveCombat.profile('target');profile.streak={...profile.streak,currentStreak:5};draft.state('combat:profile:target',profile);return {ready:true};});
  const before=liveEngine.getAccount('automatic').coins;
  const platform={engine:liveEngine,bank:{isMaintenance:()=>false},account:p=>p.getDynamicProperty('bedrock_econ:account_id')};
  liveEngine.getBankCommission=()=>({commissioned:true,dimension:dimension.id,bounds:{min:{x:-100,y:0,z:-100},max:{x:-90,y:100,z:-90}}});
  installFinancialGameplay(platform);
  const automatic=financialServices().combat.getIssuance('automatic','target',1);
  resetFinancialGameplayForTesting();
  assert(automatic?.status==='DELIVERED'&&automatic.kind==='FREE_RAMPAGE'&&count(players[1])===1&&liveEngine.getAccount('automatic').coins===before,'Automatic login grant did not create free usable entitlement');
  assert(liveCombat.isAcceptedHunter('automatic','target',now),'Automatic native grant lacks tracking entitlement');
  receipt.checks.nativeAutomaticLoginEntitlementAndDelivery=true;
  const inv=inventory(players[1]);let slot=-1;for(let i=0;i<inv.size;i++)if(inv.getItem(i)?.typeId==='economy:bounty_compass'){slot=i;break;}
  const free=inv.getItem(slot),equipped=players[1].getComponent('minecraft:equippable');
  const accepted=equipped.setEquipment(EquipmentSlot.Offhand,free),observed=equipped.getEquipment(EquipmentSlot.Offhand);
  receipt.offhandObservation={accepted,typeId:observed?.typeId??null,hunter:observed?.getDynamicProperty('economy:hunter')??null,license:observed?.getDynamicProperty('economy:license_id')??null};
  assert(accepted===true&&observed?.typeId==='economy:bounty_compass','Native offhand placement rejected custom compass: '+JSON.stringify(receipt.offhandObservation));
  inv.setItem(slot,undefined);
  assert(getHeldBountyCompassIdentity(players[1])?.licenseId===automatic.licenseId&&hasPlayerBountyCompass(players[1],'target','automatic',1,automatic.licenseId),'Offhand native owner identity failed: '+JSON.stringify(receipt.offhandObservation));
  inv.setItem(0,new ItemStack('minecraft:compass',1));
  assert(cleanupPlayerBountyCompasses(players[1],{hunter:'automatic',episode:2})===0,'Stale cleanup removed current offhand compass');
  assert(cleanupPlayerBountyCompasses(players[1],{hunter:'automatic',episode:1,licenseId:automatic.licenseId})===1,'Exact cleanup failed');
  assert(inv.getItem(0)?.typeId==='minecraft:compass','Cleanup removed ordinary compass');
  receipt.checks.nativeOffhandAndExactRemoval=true;
  receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{resetFinancialGameplayForTesting();Date.now=originalNow;for(const p of players)try{p.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
