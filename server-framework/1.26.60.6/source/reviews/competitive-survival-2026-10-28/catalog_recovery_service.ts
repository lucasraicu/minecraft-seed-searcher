/** Native interruption acceptance with independent, native-persisted fixture
 * roots. Engine and custody adapters are production code; only failure timing,
 * fixture entitlements and capacity blockers are supplied by this probe. */
import {world,ItemStack,type Player,type Container} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import type {StoragePort} from '../../server-addons/economy/src/core/ports.js';
import {EconomyEngine} from '../../server-addons/economy/src/core/engine.js';
import {BankChestEscrow} from '../../server-addons/economy/src/runtime/bank_storage.js';
import {MinecraftInventory} from '../../server-addons/economy/src/runtime/inventory.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {displaySampleIdentity} from '../../server-addons/economy/src/runtime/display_sample_identity.js';
import {assert,QualificationStorage} from './native_support.js';
const CHECKPOINT='qualification:competitive_catalog_recovery';
const BLOCKER='Native qualification capacity blocker';
interface SavedCase {scope:string;owner:string;customer:string;stallId:string;lotId:string;operationId:string;recoveryId:string;coins:number;pending:number;fences:string[];sourceKey:string;sourceCount:number;}
interface Checkpoint {version:1;cases:SavedCase[];witness:{dimension:string;x:number;y:number;z:number};items:Array<{slot:number;identity:string}>;}
function inventory(player:Player):Container {return player.getComponent('minecraft:inventory')!.container!;}
function count(container:Container,type:string):number {return Array.from({length:container.size},(_,slot)=>container.getItem(slot)).reduce((sum,item)=>sum+(item?.typeId===type?item.amount:0),0);}
function free(container:Container):number {for(let slot=0;slot<container.size;slot++)if(!container.getItem(slot))return slot;throw Error('Native recovery fixture inventory is full');}
export async function qualifyCatalogRecovery(platform:EconomyPlatform,seller:Player,buyer:Player,stallIds:readonly [string,string],witness:{container:Container;dimension:string;x:number;y:number;z:number},receipt:any):Promise<void>{
 const state=platform.bank.getState()!,owner=platform.account(seller),customer=platform.account(buyer),nativeInventory=new MinecraftInventory(),buyerInventory=inventory(buyer),sellerInventory=inventory(seller);
 assert(buyerInventory.emptySlotsCount===buyerInventory.size&&sellerInventory.emptySlotsCount===sellerInventory.size,'Native interruption fixtures require fresh empty actors');
 assert(witness.container.emptySlotsCount===witness.container.size&&witness.container.size>=8,'Native recovery witness must be empty');
 const checkpoint:Checkpoint={version:1,cases:[],witness:{dimension:witness.dimension,x:witness.x,y:witness.y,z:witness.z},items:[]};
 const preserve=(container:Container)=>{for(let slot=0;slot<container.size;slot++){const item=container.getItem(slot);if(!item)continue;const destination=checkpoint.items.length,identity=displaySampleIdentity(item);container.moveItem(slot,destination,witness.container);assert(!container.getItem(slot)&&displaySampleIdentity(witness.container.getItem(destination)!)===identity,'Native interruption witness changed or duplicated an original');checkpoint.items.push({slot:destination,identity});}};
 for(const [index,scope] of ['catalog_partial','catalog_reply_loss'].entries()){
  const storage=new QualificationStorage(scope);let afterIntent:(()=>void)|undefined;
  const hooked:StoragePort={loadShard:key=>storage.loadShard(key),deleteShard:key=>storage.deleteShard(key),listShardKeys:prefix=>storage.listShardKeys(prefix),saveShard:(key,raw)=>{
   storage.saveShard(key,raw);if(!afterIntent)return;const parsed=JSON.parse(raw);if(Array.isArray(parsed?.records)&&parsed.records.some((record:any)=>record.phase==='TAKE_INTENT')){const effect=afterIntent;afterIntent=undefined;effect();}
  }};
  let loseReply=false;
  const escrow=new BankChestEscrow(hooked,()=>state,BANK_LAYOUT.storagePairs,account=>nativeInventory.deliveryTarget(account)),prepare=escrow.prepareNativeDelivery.bind(escrow);
  escrow.prepareNativeDelivery=(key,account)=>{const plan=prepare(key,account);return {...plan,execute:()=>{const result=plan.execute();if(loseReply){loseReply=false;throw Error('EXPECTED_NATIVE_CATALOG_REPLY_LOSS');}return result;}};};
  const engine=new EconomyEngine(hooked,escrow,nativeInventory,{storageBackend:'cow'});assert(engine.initialize().ok,'Native interruption fixture failed to initialize');engine.installCatalogQualification(()=>true);
  engine.getOrCreateAccount(owner,'Native recovery seller');
  buyerInventory.setItem(free(buyerInventory),new ItemStack('minecraft:diamond',10));assert(engine.deposit(customer,10).ok,'Native interruption fixture funding failed');
  assert(escrow.isStallEmpty(stallIds[index]),'Native interruption fixture may not adopt occupied customer storage');
  assert(engine.claimStall(owner,stallIds[index],'Native recovery fixture',{dimension:state.dimension,...seller.location},{tier:20,skipFee:true}).ok,'Native interruption fixture entitlement failed');receipt.catalogRecoveryEntitlementsSeeded=true;
  const arrowSlot=free(sellerInventory);sellerInventory.setItem(arrowSlot,new ItemStack('minecraft:arrow',64));
  const shieldSlot=free(sellerInventory),shield=new ItemStack('minecraft:shield',1);shield.nameTag=`Original ${scope} shield`;shield.getComponent('minecraft:durability')!.damage=13;shield.setDynamicProperty('economy:recovery_original',scope);sellerInventory.setItem(shieldSlot,shield);
  const selected=nativeInventory.selectStacks(owner,[arrowSlot,shieldSlot]),listed=engine.listPack(owner,stallIds[index],'Native interruption pack',selected.map(item=>({item,count:item.amount})),20);assert(listed.ok,'Native interruption pack LIST failed');
  const bought=engine.buyLot(customer,listed.value.lotId);assert(bought.ok,'Native interruption fixture BUY failed');
  const sourceKey=engine.getRecoveryEntries(customer).find(record=>record.recoveryId===bought.value.recoveryId)!.cargo!.pieces[0].escrowSlotKey;
  if(index===0){
   buyerInventory.setItem(0,new ItemStack('minecraft:arrow',60));
   // The admission proof saw sufficient space. Change actual capacity only
   // after both financial and native TAKE_INTENT writes, immediately before
   // Container.transferItem. This exercises real native partial semantics.
   afterIntent=()=>{for(let slot=1;slot<buyerInventory.size;slot++){assert(!buyerInventory.getItem(slot),'Capacity fixture would overwrite an original');const blocker=new ItemStack('minecraft:stone',64);blocker.nameTag=BLOCKER;buyerInventory.setItem(slot,blocker);}};
   const partial=engine.claimRecoveryItem(customer,bought.value.recoveryId!);
   assert(partial.ok&&partial.value.count===4&&escrow.peek(sourceKey)?.amount===60&&count(buyerInventory,'minecraft:arrow')===64&&engine.getAccount(owner)!.pendingCoins===0,'Actual native partial transfer did not preserve source remainder and unpaid sale');
   assert(!engine.claimRecoveryItem(customer,bought.value.recoveryId!).ok&&escrow.peek(sourceKey)?.amount===60,'Full native inventory changed the saved recovery');
   for(let slot=1;slot<buyerInventory.size;slot++){const item=buyerInventory.getItem(slot);assert(item?.typeId==='minecraft:stone'&&item.nameTag===BLOCKER,'Capacity cleanup would remove an unrelated original');buyerInventory.setItem(slot,undefined);}
   const remainder=engine.claimRecoveryItem(customer,bought.value.recoveryId!),last=engine.claimRecoveryItem(customer,bought.value.recoveryId!);
   assert(remainder.ok&&remainder.value.count===60&&last.ok&&last.value.count===1&&count(buyerInventory,'minecraft:arrow')===124&&engine.getAccount(owner)!.pendingCoins===19&&engine.isSaleCompleted(bought.value.opId),'Native partial continuation lost originals or settled the wrong payment');
   receipt.checks.nativeCatalogPartialDeliveryRecovery=true;
  }else{
   loseReply=true;assert(!engine.claimRecoveryItem(customer,bought.value.recoveryId!).ok&&count(buyerInventory,'minecraft:arrow')===64&&engine.getAccount(owner)!.pendingCoins===0&&engine.getFencedOpIds().length===1,'Native transfer with lost reply did not preserve one original and hold payment');
   assert(!engine.claimRecoveryItem(customer,bought.value.recoveryId!).ok&&count(buyerInventory,'minecraft:arrow')===64,'Native reply-loss recovery replayed a component');receipt.catalogReplyLossInjected=true;
  }
  preserve(buyerInventory);
  const remaining=(()=>{try{return escrow.peek(sourceKey)?.amount??0;}catch{return 0;}})();
  checkpoint.cases.push({scope,owner,customer,stallId:stallIds[index],lotId:listed.value.lotId,operationId:bought.value.opId,recoveryId:bought.value.recoveryId!,coins:engine.getAccount(customer)!.coins,pending:engine.getAccount(owner)!.pendingCoins,fences:engine.getFencedOpIds(),sourceKey,sourceCount:remaining});
  assert(engine.getDiagnostics().invariantHolds,'Native catalog interruption changed coin conservation');
 }
 world.setDynamicProperty(CHECKPOINT,JSON.stringify(checkpoint));assert(world.getDynamicProperty(CHECKPOINT)===JSON.stringify(checkpoint),'Native interruption checkpoint did not persist');receipt.catalogRecoveryCheckpoint=checkpoint;
}
export function verifyStoppedCatalogRecovery(platform:EconomyPlatform,receipt:any):void {
 const raw=world.getDynamicProperty(CHECKPOINT);assert(typeof raw==='string','Stopped catalog interruption checkpoint missing');const saved=JSON.parse(raw) as Checkpoint,state=platform.bank.getState()!;
 assert(saved.version===1&&saved.cases.length===2,'Stopped catalog interruption checkpoint malformed');const witness=world.getDimension(saved.witness.dimension).getBlock(saved.witness)!.getComponent('minecraft:inventory')!.container!;
 assert(saved.items.every(row=>{const item=witness.getItem(row.slot);return item&&displaySampleIdentity(item)===row.identity;}),'Stopped catalog interruption witness lost or changed an original');
 for(const record of saved.cases){
  const store=new QualificationStorage(record.scope),escrow=new BankChestEscrow(store,()=>state,BANK_LAYOUT.storagePairs),engine=new EconomyEngine(store,escrow,new MinecraftInventory(),{storageBackend:'cow'});assert(engine.initialize().ok,'Stopped catalog interruption economy failed to load');
  assert(engine.getAccount(record.customer)?.coins===record.coins&&engine.getAccount(record.owner)?.pendingCoins===record.pending&&JSON.stringify(engine.getFencedOpIds())===JSON.stringify(record.fences),'Stopped catalog interruption changed money or lost its hold');
  assert(!engine.claimRecoveryItem(record.customer,record.recoveryId).ok,'Stopped interrupted or completed purchase replayed');
  if(record.scope==='catalog_reply_loss'){
   const held=engine.getRecoveryEntries(record.customer).find(entry=>entry.recoveryId===record.recoveryId)!;
   assert(held.cargo!.pieces[0].phase==='BLOCKED'&&engine.getLedger().publicHolds.get(`sale:${record.operationId}`)?.coins===20,'Stopped ambiguous native delivery released payment or became retryable');
   const pendingShield=escrow.peek(held.cargo!.pieces[1].escrowSlotKey);assert(pendingShield?.nameTag==='Original catalog_reply_loss shield'&&pendingShield.getDynamicProperty('economy:recovery_original')==='catalog_reply_loss','Stopped held component lost its untouched native metadata');
  }else assert(engine.isSaleCompleted(record.operationId),'Stopped proven partial continuation lost completion');
  assert(engine.getDiagnostics().invariantHolds,'Stopped catalog interruption changed conservation');
 }
 receipt.checks.nativeCatalogStoppedReplay=true;
}
