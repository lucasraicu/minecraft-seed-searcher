// Stopped-world/root/native-grave proof. Does not impersonate the old player IDs.
import {world,system} from '@minecraft/server';
import {EconomyEngine} from '../../src/core/engine.js';
import {WorldStoragePort} from '../../src/runtime/storage.js';
import {MinecraftInventory} from '../../src/runtime/inventory.js';
import {CombatServices} from '../../src/core/combat_services.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
const assert=(value,message)=>{if(!value)throw Error(message);};
system.run(async()=>{
 const receipt={probe:'native-arena-stopped-restore-v1',status:'FAIL',checks:{},errors:[],liveWorldModified:false,
  authenticatedPlayerReturnQualified:false,physicalCheckpointInputQualified:false};
 const observed=new Map(),ack=new Map();let nonce=0;
 const listener=event=>{
  if(event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock)return;
  try{const packet=JSON.parse(event.message);if(event.id==='qualification:arena_observed')observed.set(packet.requestId,packet);
   if(event.id==='economy:arena_respawn_ack')ack.set(packet.requestId,packet);}catch{}
 };
 system.afterEvents.scriptEventReceive.subscribe(listener);
 try{
  const fixture=JSON.parse(String(world.getDynamicProperty('qualification:arena_stopped_fixture')));
  assert(fixture.version===1&&fixture.winner==='a'&&fixture.loser==='b','Stopped arena fixture identity missing');
  const dimension=world.getDimension(fixture.dimension);
  await world.tickingAreaManager.createTickingArea('arena_stopped_restore',{dimension,from:{x:96,y:64,z:96},to:{x:143,y:110,z:143}});await wait(6);
  const engine=new EconomyEngine(new WorldStoragePort(),{},new MinecraftInventory(),{storageBackend:'cow'});assert(engine.initialize().ok,'Stopped native ledger did not initialize');
  const finance=new CombatServices(new FinancialGateway(engine)),saved=finance.matches().find(match=>match.matchId===fixture.matchId);
  assert(saved?.state==='GG'&&saved.outcome==='team_a','Stopped restore lost or replaced the saved winner');
  assert(engine.getAccount('a').coins===fixture.beforePaymentWinner&&engine.getAccount('b').coins===fixture.beforePaymentLoser,'Snapshot was unexpectedly paid before stopped restore');
  const grave=dimension.getEntities({type:'entity:grave_inventory'}).find(entity=>entity.id===fixture.graveId);
  assert(grave?.hasTag(fixture.loserEntity),'Actual restored grave or owner identity missing');
  const container=grave.getComponent('minecraft:inventory').container,contents=[];
  for(let slot=0;slot<container.size;slot++){const item=container.getItem(slot);if(item)contents.push({slot,typeId:item.typeId,amount:item.amount,nameTag:item.nameTag??'',lore:item.getLore()});}
  assert(JSON.stringify(contents)===JSON.stringify(fixture.contents),'Actual stopped grave contents changed');receipt.checks.nativeStoppedGraveContentsAndOwnerPreserved=true;
  const inspect=async playerId=>{
   const requestId=`observe_${++nonce}`;
   dimension.runCommand('scriptevent qualification:arena_observe '+JSON.stringify({version:1,playerId,requestId}));await wait(4);
   const result=observed.get(requestId);assert(result?.record,'Test-only Grave context observer did not return the saved record');return result.record;
  };
  const beforeWinner=await inspect(fixture.winnerEntity),beforeLoser=await inspect(fixture.loserEntity);
  assert(beforeWinner.matchId===fixture.matchId&&beforeWinner.phase==='READY'&&beforeWinner.previous.x===138,'Survivor prior-home/entrance record not preserved');
  assert(beforeLoser.matchId===fixture.matchId&&beforeLoser.phase==='DEAD'&&beforeLoser.previous.x===138,'Loser pending entrance/home respawn not preserved');
  finance.settleSavedArenaOutcomes(fixture.ggStartedAt+6000);finance.settleSavedArenaOutcomes(fixture.ggStartedAt+6001);
  assert(engine.getAccount('a').coins===fixture.winnerBalance&&engine.getAccount('b').coins===fixture.loserBalance,'Stopped final winner was refunded or paid twice');
  assert(finance.profile('a').arenaWins===1&&finance.profile('b').arenaLosses===1&&engine.getDiagnostics().invariantHolds,'Stopped result/accounting incorrect');
  receipt.checks.nativeStoppedWinnerPaysExactlyOnce=true;
  for(const entry of finance.pendingArenaSpawnCleanup()){
   const playerId=entry.accountId==='a'?fixture.winnerEntity:fixture.loserEntity,requestId=`finish_${++nonce}`;
   dimension.runCommand('scriptevent economy:arena_respawn '+JSON.stringify({version:1,action:'FINISH',matchId:entry.matchId,playerId,requestId}));await wait(5);
   assert(ack.get(requestId)?.ready===true,'Offline cleanup did not receive an actual Grave acknowledgement');
   finance.acknowledgeArenaSpawnCleanup(entry.matchId,entry.accountId,fixture.ggStartedAt+6002);
  }
  const afterWinner=await inspect(fixture.winnerEntity),afterLoser=await inspect(fixture.loserEntity);
  assert(afterWinner.phase==='RESTORING'&&afterWinner.previous.x===138,'Offline survivor restoration was not kept for the actual owner');
  assert(afterLoser.phase==='DEAD'&&afterLoser.previous.x===138,'Offline cleanup discarded the loser entrance return');
  assert(finance.pendingArenaSpawnCleanup().length===0,'Acknowledged cleanup was not committed');
  receipt.checks.nativeStoppedOfflineSpawnRecordsAndAcknowledgements=true;receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{system.afterEvents.scriptEventReceive.unsubscribe(listener);console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
