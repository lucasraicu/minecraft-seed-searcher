// Stopped native custody/financial/shutdown proof; no old account impersonation.
import {world,system} from '@minecraft/server';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {CombatServices} from '../../src/core/combat_services.js';
import {CombatLogRecovery} from '../../src/core/combat_log_recovery.js';
import {CombatRuntime} from '../../src/runtime/combat_runtime.js';
import {CombatLifecycle} from '../../src/runtime/combat_lifecycle.js';
import {WorldStoragePort} from '../../src/runtime/storage.js';
import {MinecraftInventory} from '../../src/runtime/inventory.js';
import {itemIdentity} from '../../src/runtime/item_fingerprint.js';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
const assert=(value,message)=>{if(!value)throw Error(message);};
system.run(async()=>{
 const receipt={probe:'native-combat-log-restore-v1',status:'FAIL',checks:{},errors:[],liveWorldModified:false,
  authenticatedReconnectQualified:false,offlineOriginalInventoryRestorationQualified:false};
 try{
  const fixture=JSON.parse(String(world.getDynamicProperty('qualification:combat_log_stopped_fixture')));assert(fixture.version===1,'Stopped combat-log fixture missing');
  const dimension=world.getDimension(fixture.dimension);await world.tickingAreaManager.createTickingArea('combat_log_restore',{dimension,from:{x:96,y:64,z:96},to:{x:191,y:110,z:143}});await wait(6);
  const engine=new EconomyEngine(new WorldStoragePort(),{},new MinecraftInventory(),{storageBackend:'cow'});assert(engine.initialize().ok,'Stopped financial root failed');
  const gateway=new FinancialGateway(engine),combat=new CombatServices(gateway),recovery=new CombatLogRecovery(gateway),saved=recovery.read(fixture.account);
  assert(saved?.phase==='COMPLETE'&&saved.consequenceId===fixture.consequenceId&&!engine.isAccountFenced(fixture.account),'Stopped consequence lost completion or account release');
  const grave=dimension.getEntities({type:'entity:grave_inventory'}).find(entity=>entity.id===fixture.graveId);assert(grave?.hasTag(fixture.ownerEntity),'Stopped owner grave missing');
  const container=grave.getComponent('minecraft:inventory').container,contents=[];
  for(let slot=0;slot<container.size;slot++){const item=container.getItem(slot);if(item)contents.push({slot,typeId:item.typeId,amount:item.amount,nameTag:item.nameTag??'',lore:item.getLore(),identity:itemIdentity(item)});}
  assert(JSON.stringify(contents)===JSON.stringify(fixture.contents),'Stopped actual items/metadata changed');receipt.checks.nativeStoppedCombatLogGraveAndOwner=true;
  const before=engine.getAccount(fixture.payoutAccount).coins;
  combat.wildernessDeath({victim:fixture.account,killer:fixture.payoutAccount,lifeSequence:saved.lifeSequence,now:saved.departedAt+1000,wilderness:true,serverVerified:true});
  assert(before===fixture.payoutBalance&&engine.getAccount(fixture.payoutAccount).coins===before,'Stopped death receipt paid again');
  assert(combat.profile(fixture.payoutAccount).streak.slayerKillsTotal===1&&engine.getDiagnostics().invariantHolds,'Stopped financial kill/accounting changed');receipt.checks.nativeStoppedCombatLogNoDuplicatePayment=true;
  assert(recovery.read(fixture.shutdownAccount)===undefined,'Clean server shutdown created a new penalty');
  const runtime=new CombatRuntime(),lifecycle=new CombatLifecycle(runtime,new WorldStoragePort());assert(lifecycle.healthy,'Stopped runtime consequence root corrupt');
  assert(runtime.exportRecoveryState().combatLogEvidences.every(record=>record.victimAccountId!==fixture.shutdownAccount&&record.victimAccountId!==fixture.account),'Shutdown or new receiver created duplicate legacy consequences');
  receipt.checks.nativeTaggedShutdownNoPenaltyOrLegacyFallback=true;receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
