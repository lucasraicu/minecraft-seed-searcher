// Disposable native storage/custody/failure qualification; not a gameplay entry.
import {world,system,GameMode,ItemStack,ItemLockMode,BlockPermutation,EnchantmentTypes} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {EconomyEngine} from '../../src/core/engine.js';
import {WorldStoragePort} from '../../src/runtime/storage.js';
import {MinecraftInventory} from '../../src/runtime/inventory.js';
import {BankChestEscrow,registerColumnMarketStorage} from '../../src/runtime/bank_storage.js';
import {NativeColumnWitness} from '../../src/runtime/player_columns.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {PlayerServices} from '../../src/core/player_services.js';
import {SpecialRequests} from '../../src/core/special_requests_engine.js';
import {NativeRequestCustody} from '../../src/runtime/request_custody.js';
import {AutomaticRestock} from '../../src/core/restock_engine.js';
import {NativeRestockCustody} from '../../src/runtime/restock_custody.js';
import {computeChecksum} from '../../src/core/storage.js';
import {hasAccountBankCard,BANK_CARD_OWNER_PROPERTY} from '../../src/gameplay/bank_access.js';
import {prepareNativeCrownDelivery} from '../../src/runtime/crown_delivery.js';
import {MinecraftCrownItemFactory} from '../../src/runtime/crown_items.js';
import {crownAuctionWindow} from '../../src/core/auction_calendar.js';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
const assert=(value,message)=>{if(!value)throw Error(message);};
system.run(async()=>{
 const receipt={probe:'storage-claims-native-v1',status:'FAIL',checks:{},errors:[],liveWorldModified:false,clientAuthenticationQualified:false};
 let a,b;
 try{
  const dimension=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('storage_claims',{dimension,from:{x:96,y:64,z:96},to:{x:143,y:110,z:143}});await wait(5);
  for(let x=118;x<=124;x++)for(let z=118;z<=124;z++)dimension.getBlock({x,y:79,z}).setType('minecraft:stone');
  a=gameTest.spawnSimulatedPlayer({dimension,x:120,y:80,z:120},'StorageNativeA',GameMode.Survival);
  b=gameTest.spawnSimulatedPlayer({dimension,x:122,y:80,z:120},'StorageNativeB',GameMode.Survival);await wait(3);
  for(const [player,id] of [[a,'native_a'],[b,'native_b']]){
   player.setDynamicProperty('bedrock_econ:account_id',id);world.setDynamicProperty(`bedrock_econ:player_binding:${player.id}`,id);world.setDynamicProperty(`bedrock_econ:account_binding:${id}`,player.id);
   player.getComponent('minecraft:inventory').container.setItem(0,new ItemStack('minecraft:diamond',64));
  }
  const store=new WorldStoragePort(),inventory=new MinecraftInventory(),origin={x:99,y:70,z:99};
  const bank={origin,dimension:dimension.id,cx:115,cz:117,bounds:{min:{x:99,y:70,z:99},max:{x:132,y:101,z:136}}};
  const escrow=new BankChestEscrow(store,()=>bank);let failFinal=false;
  const faultStore={loadShard:key=>store.loadShard(key),saveShard:(key,value)=>{if(failFinal)throw Error('INJECTED_FINAL_SAVE_FAILURE');store.saveShard(key,value);},deleteShard:key=>store.deleteShard(key),listShardKeys:prefix=>store.listShardKeys(prefix)};
  const engine=new EconomyEngine(faultStore,escrow,inventory,{storageBackend:'cow'});assert(engine.initialize().ok,'Storage engine initialization failed');
  for(const id of ['native_a','native_b']){assert(engine.deposit(id,64).ok,'Backed deposit failed');assert(engine.activateBankCard(id).ok,'Card activation failed');}
  function card(owner){const item=new ItemStack('economy:bank_card',1);item.lockMode=ItemLockMode.inventory;item.keepOnDeath=true;item.setDynamicProperty(BANK_CARD_OWNER_PROPERTY,owner);return item;}
  const ac=a.getComponent('minecraft:inventory').container,bc=b.getComponent('minecraft:inventory').container;
  ac.setItem(0,card('native_a'));bc.setItem(0,card('native_a'));assert(!hasAccountBankCard(b,'native_b'),'Foreign card authorized another account');
  bc.setItem(0,card('native_b'));assert(hasAccountBankCard(a,'native_a')&&hasAccountBankCard(b,'native_b'),'Native paired card not recognized');
  receipt.checks.nativeCardsRejectForeignOwner=true;
  const roles=['market1','market2','market3','job'],columns=[];
  for(let i=0;i<20;i++){
   const units=[];
   for(let j=0;j<4;j++){
    const p={x:100+i%5*3,y:80+j*3,z:100+Math.floor(i/5)*3},q={x:p.x+1,y:p.y,z:p.z},approach={x:p.x,y:p.y,z:p.z-1};
    for(const point of [p,q,approach]){
     dimension.getBlock({...point,y:point.y-1}).setType('minecraft:stone');dimension.getBlock({...point,y:point.y+1}).setType('minecraft:air');
    }
    dimension.getBlock(approach).setType('minecraft:air');
    for(const point of [p,q])dimension.getBlock(point).setPermutation(BlockPermutation.resolve('minecraft:chest',{facing_direction:2}));
    units.push({unitId:`unit_${i}_${j}`,role:roles[j],a:p,b:q,facing:2});
   }
   columns.push({columnId:`column_${i}`,stallId:`stall_${i}`,units});
   if(i%5===4)await wait(1);
  }
  await wait(3);
  const registry={version:1,bankId:`bank_${computeChecksum(JSON.stringify({dimension:bank.dimension,origin}))}`,dimension:dimension.id,revision:1,phase:'READY',columns};
  const witness=new NativeColumnWitness();
  for(const column of columns)for(const unit of column.units){witness.commission(dimension.id,unit);const observed=witness.queryUnitWitness(dimension.id,unit);assert(observed.halvesMatched&&observed.size===54&&observed.emptySlotsCount===54,'Native double-chest alias proof failed');}
  world.setDynamicProperty('economy:column_setup',JSON.stringify(registry));
  const gateway=new FinancialGateway(engine),services=new PlayerServices(gateway,witness);services.register(registry,'native_operator',1,Date.now());
  registerColumnMarketStorage(bank,registry);
  const first=services.enable('native_a','REQUESTS',1,Date.now()),second=services.enable('native_b','REQUESTS',1,Date.now());
  assert(first.columnId!==second.columnId,'Two accounts shared a column');
  const opened=services.enable('native_a','MARKET',2,Date.now(),{stallId:first.stallId,displayName:'Native shop',location:{dimension:dimension.id,x:120,y:80,z:120}});
  assert(opened.columnId===first.columnId&&engine.getAccount('native_a').coins===630,'Market opening did not reuse the column/charge exactly10');
  receipt.checks.native80Pairs20ExclusiveColumns=true;
  let requests;
  requests=new SpecialRequests(gateway,services,new NativeRequestCustody(services,()=>requests.all()));
  const job=requests.post('native_a',{typeId:'minecraft:carrot',count:80},20,1,Date.now());
  bc.setItem(1,new ItemStack('minecraft:carrot',64));bc.setItem(2,new ItemStack('minecraft:carrot',64));
  requests.fulfill('native_b',job.id,job.revision,Date.now());
  assert(engine.getAccount('native_b').pendingCoins===20,'Request reward did not become pending earnings');
  for(let slot=1;slot<ac.size;slot++)ac.setItem(slot,new ItemStack('minecraft:stone',64));
  let fullRejected=false;try{requests.collect('native_a',job.id,requests.get(job.id).revision,Date.now());}catch{fullRejected=true;}
  assert(fullRejected&&requests.get(job.id).status==='COMPLETE','Full inventory did not preserve complete request delivery');
  for(let slot=1;slot<ac.size;slot++)ac.setItem(slot,undefined);
  requests.collect('native_a',job.id,requests.get(job.id).revision,Date.now());assert(requests.get(job.id).status==='COLLECTED','Native request collection failed');
  assert(ac.getItem(1).amount===64&&ac.getItem(2).amount===16,'Native request item count changed');
  receipt.checks.nativeRequestsExactPendingAndWholeCollection=true;
  const listed=engine.listLot('native_a',first.stallId,inventory.selectStack('native_a',1),40,16);assert(listed.ok,'Native market listing failed');
  const restock=new AutomaticRestock(gateway,new NativeRestockCustody(escrow,inventory)),template=restock.create('native_a',listed.value.lotId,1,Date.now());
  restock.addBuffer('native_a',template.id,inventory.selectStack('native_a',1),32,1,Date.now());
  const other=engine.listLot('native_a',first.stallId,inventory.selectStack('native_a',2),50,16);assert(other.ok,'Second protected native listing failed');
  assert(engine.buyLot('native_b',listed.value.lotId).ok,'Native whole-bundle sale failed');assert(restock.refill(template.id,Date.now()),'Native restock failed');
  const current=restock.templates()[0],replacement=engine.getLedger().lots.get(current.currentLotId);
  assert(replacement.count===16&&replacement.priceCoins===40&&escrow.peek(replacement.escrowSlotKey).amount===16,'Native refill changed bundle quantity/price');
  assert(escrow.peek(other.value.escrowSlotKey).amount===16,'Restock consumed a different listing');
  const buffer=restock.buffers()[0];assert(buffer.count===16,'Buffer remainder incorrect');restock.returnBuffer('native_a',buffer.key,1,Date.now());
  assert(restock.buffers()[0].status==='CONSUMED'&&escrow.peek(replacement.escrowSlotKey).amount===16,'Buffer return changed live listing stock');
  receipt.checks.nativeExactRestockAndIsolatedBufferReturn=true;
  function book(id,level){const item=new ItemStack('minecraft:enchanted_book',1);item.getComponent('minecraft:enchantable').addEnchantment({type:EnchantmentTypes.get(id),level});return item;}
  ac.setItem(3,book('fortune',3));
  const specialLot=engine.listLot('native_a',first.stallId,inventory.selectStack('native_a',3),30,1);assert(specialLot.ok,'Special listing failed');
  const specialTemplate=restock.create('native_a',specialLot.value.lotId,2,Date.now());
  ac.setItem(3,book('protection',4));let mismatch=false;
  try{restock.addBuffer('native_a',specialTemplate.id,inventory.selectStack('native_a',3),1,2,Date.now(),true);}catch{mismatch=true;}
  assert(mismatch&&ac.getItem(3),'A visibly different special item entered the queue');
  ac.setItem(3,book('fortune',3));restock.addBuffer('native_a',specialTemplate.id,inventory.selectStack('native_a',3),1,2,Date.now(),true);
  assert(engine.buyLot('native_b',specialLot.value.lotId).ok&&restock.refill(specialTemplate.id,Date.now()),'Approved special-item refill failed');
  const specialCurrent=restock.templates().find(t=>t.id===specialTemplate.id),specialStock=escrow.peek(engine.getLedger().lots.get(specialCurrent.currentLotId).escrowSlotKey);
  assert(specialStock.getComponent('minecraft:enchantable').getEnchantments().some(e=>e.type.id.replace('minecraft:','')==='fortune'&&e.level===3),'Special refill lost its visible enchantment');
  receipt.checks.nativeSpecialQueueVisibleIdentityAndApproval=true;

  assert(engine.getDiagnostics().invariantHolds,'Native storage monetary conservation failed');
  const firstDate='2026-10-26',window14=crownAuctionWindow(firstDate,14),window24=crownAuctionWindow(firstDate,24);
  assert(engine.configureCrownCalendar('operator','native_failure_claims',firstDate,window14.startEpochMs).ok,'Failure calendar unavailable');
  const claims=[];
  for(const [owner,window] of [['native_b',window14],['native_a',window24]]){
   const auction=engine.openCrownAuction(window.startEpochMs);assert(auction.ok&&auction.value,'Failure auction open failed');
   assert(engine.bidCrownAuction(owner,auction.value.id,10,1,auction.value.revision,window.startEpochMs+1).ok,'Failure auction bid failed');
   assert(engine.settleCrownAuction(auction.value.id,window.settlementEpochMs).ok,'Failure auction settlement failed');claims.push(engine.getLedger().auctionClaims.get(`claim:${auction.value.id}`));
  }
  let allowedCalls=0;const partial=prepareNativeCrownDelivery(b,14,()=>++allowedCalls<=2,true);
  const partialResult=engine.deliverCrownClaim('native_b',claims[0].id,partial,window14.settlementEpochMs);
  assert(!partialResult.ok&&engine.getLedger().auctionClaims.get(claims[0].id).status==='BLOCKED','Partial delivery was not blocked');
  const exact=prepareNativeCrownDelivery(a,24,()=>true,true),originalDeliver=exact.deliver;
  const interrupted={...exact,deliver:id=>{const outcome=originalDeliver(id);assert(outcome==='DELIVERED','Failure injection must follow actual physical delivery');failFinal=true;return outcome;}};
  const failure=engine.deliverCrownClaim('native_a',claims[1].id,interrupted,window24.settlementEpochMs);
  assert(!failure.ok&&engine.isFrozen(),'Post-delivery save failure did not freeze the original engine');
  const cold=new EconomyEngine(store,escrow,inventory,{storageBackend:'cow'});assert(cold.initialize().ok,'Native recovery root failed');
  let replayWrites=0;
  for(const [index,owner] of [[0,'native_b'],[1,'native_a']]){
   const replay=cold.deliverCrownClaim(owner,claims[index].id,{day:claims[index].day,manifest:'do not repeat',nativeQualified:true,hasCapacity:true,deliver:()=>{replayWrites++;return 'DELIVERED';}},claims[index].settledAt+1);
   assert(!replay.ok,'Uncertain native claim was allowed to replay');
  }
  assert(replayWrites===0&&cold.getDiagnostics().invariantHolds,'Uncertain native delivery duplicated items or money');
  const factory=new MinecraftCrownItemFactory();let swords=0;
  for(let slot=0;slot<ac.size;slot++){const item=ac.getItem(slot);if(item?.typeId==='minecraft:diamond_sword'){factory.inspect(item);swords+=item.amount;}}
  assert(swords===1,'Native save failure produced wrong reward count');
  receipt.checks.nativePartialAndInterruptedClaimNoReplay=true;
  receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{try{a?.disconnect();b?.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
