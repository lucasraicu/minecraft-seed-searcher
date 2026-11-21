// Read restored real stacks and financial records without impersonating old owners.
import {world,system} from '@minecraft/server';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {CombatServices} from '../../src/core/combat_services.js';
import {CombatTrophies} from '../../src/core/combat_trophies.js';
import {itemIdentity} from '../../src/runtime/item_fingerprint.js';
import {WorldStoragePort} from '../../src/runtime/storage.js';
import {MinecraftInventory} from '../../src/runtime/inventory.js';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
const assert=(value,message)=>{if(!value)throw Error(message);};
system.run(async()=>{
 const receipt={probe:'native-trophy-compass-restore-v1',status:'FAIL',checks:{},errors:[],liveWorldModified:false,
  authenticatedPlayerReturnQualified:false,bountyKillProducerQualified:false};
 try{
  const fixture=JSON.parse(String(world.getDynamicProperty('qualification:reward_stopped_fixture')));assert(fixture.version===1,'Stopped reward fixture missing');
  const dimension=world.getDimension(fixture.dimension);await world.tickingAreaManager.createTickingArea('reward_restore',{dimension,from:{x:96,y:64,z:96},to:{x:143,y:110,z:143}});await wait(6);
  const engine=new EconomyEngine(new WorldStoragePort(),{},new MinecraftInventory(),{storageBackend:'cow'});assert(engine.initialize().ok,'Restored claim ledger initialization failed');
  const gateway=new FinancialGateway(engine),trophies=new CombatTrophies(gateway),combat=new CombatServices(gateway);
  const chest=dimension.getBlock(fixture.chestPosition).getComponent('minecraft:inventory').container;
  assert(fixture.stored.length===5,'Wrong reward custody fixture');
  for(const entry of fixture.stored)assert(itemIdentity(chest.getItem(entry.slot))===entry.identity,'Stopped native reward properties changed: '+entry.label);
  receipt.checks.nativeStoppedRewardStacksAndIdentities=true;
  let nativeWrites=0;
  for(const expected of fixture.statuses){
   const saved=trophies.records('poster').find(record=>record.key===expected.key);assert(saved?.status===expected.status&&saved.manifest===expected.manifest,'Stopped trophy intent/status changed');
   const result=trophies.claim('poster',expected.key,{manifest:expected.manifest??'no-space',hasCapacity:false,deliver:()=>{nativeWrites++;throw Error('Forbidden native replay');}},Date.now());
   assert(result===expected.status,'Stopped trophy claim replay changed state');
  }
  assert(nativeWrites===0,'Stopped trophy claim duplicated a native item');receipt.checks.nativeStoppedTrophiesNoReplay=true;
  for(const [owner,expected] of [['poster',fixture.paid],['automatic',fixture.automatic]]){
   const issuance=combat.getIssuance(owner,'target',1);assert(issuance?.status==='DELIVERED'&&issuance.licenseId===expected.licenseId&&issuance.kind===expected.kind,'Stopped compass issuance/entitlement changed');
  }
  for(const [owner,coins] of fixture.coins)assert(engine.getAccount(owner).coins===coins,'Stopped reward fixture changed balances');
  assert(engine.getDiagnostics().invariantHolds,'Stopped rewards broke reserve accounting');receipt.checks.nativeStoppedCompassEntitlementsAndAccounting=true;receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
