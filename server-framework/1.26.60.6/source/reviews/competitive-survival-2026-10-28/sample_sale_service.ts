/** Exact 193-arrow acceptance against native shelf, sale and buffer adapters.
 * Fixture rights use a named native-persisted qualification namespace. */
import {world,ItemStack,type Player,type Container} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {EconomyEngine} from '../../server-addons/economy/src/core/engine.js';
import {FinancialGateway} from '../../server-addons/economy/src/core/financial_gateway.js';
import {AutomaticRestock} from '../../server-addons/economy/src/core/restock_engine.js';
import {BankChestEscrow,readStorageRegistry,pairContainer} from '../../server-addons/economy/src/runtime/bank_storage.js';
import {MinecraftInventory} from '../../server-addons/economy/src/runtime/inventory.js';
import {NativeRestockCustody} from '../../server-addons/economy/src/runtime/restock_custody.js';
import {NativeShelfDisplays,type ShelfDisplayContext} from '../../server-addons/economy/src/runtime/shelf_displays.js';
import {storefrontBindings,storefrontSlots} from '../../server-addons/economy/src/runtime/storefronts.js';
import {SHELF_WORKSPACE} from '../../server-addons/economy/src/runtime/shelf_workspace.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {displaySampleIdentity} from '../../server-addons/economy/src/runtime/display_sample_identity.js';
import {assert,QualificationStorage} from './native_support.js';
const CHECKPOINT='qualification:competitive_193',SCOPE='sample_sale_193';
interface Checkpoint {version:1;owner:string;buyer:string;stall:string;lotId:string;templateId:string;recoveryId:string;operationId:string;witness:{dimension:string;x:number;y:number;z:number;slot:number};identity:string;}
function context(platform:EconomyPlatform,owner:string,stallId:string):ShelfDisplayContext {
 const bank=platform.bank.getState()!,registry=readStorageRegistry(bank,BANK_LAYOUT.storagePairs)!,binding=storefrontBindings(bank).find(row=>row.stallId===stallId)!,slot=storefrontSlots(bank).find(row=>row.slotId===binding.slotId)!;
 const absolute=(p:{x:number;y:number;z:number})=>({x:p.x+bank.origin.x,y:p.y+bank.origin.y,z:p.z+bank.origin.z});
 return {bankId:registry.bankId,bank,owner,active:true,tier:5,stallId,binding,slot,workspace:{shelf:absolute(SHELF_WORKSPACE.shelf),input:absolute(SHELF_WORKSPACE.input)}};
}
function arrowCount(container:Container):number {return Array.from({length:container.size},(_,slot)=>container.getItem(slot)).reduce((sum,item)=>sum+(item?.typeId==='minecraft:arrow'?item.amount:0),0);}
export async function qualifyNative193(platform:EconomyPlatform,seller:Player,buyer:Player,stall:string,witness:{container:Container;dimension:string;x:number;y:number;z:number;slot:number},receipt:any):Promise<void>{
 const owner=platform.account(seller),customer=platform.account(buyer),state=platform.bank.getState()!,store=new QualificationStorage(SCOPE),inventory=new MinecraftInventory(),escrow=new BankChestEscrow(store,()=>state,BANK_LAYOUT.storagePairs,account=>inventory.deliveryTarget(account)),engine=new EconomyEngine(store,escrow,inventory,{storageBackend:'cow'});
 assert(engine.initialize().ok&&escrow.isStallEmpty(stall),'193-arrow fixture cannot use occupied storage');engine.installCatalogQualification(()=>true);engine.getOrCreateAccount(owner,'Native arrow owner');
 assert(engine.claimStall(owner,stall,'Native 193 arrows',{dimension:state.dimension,...seller.location},{tier:5,skipFee:true}).ok,'193-arrow fixture entitlement failed');receipt.sampleSaleEntitlementsSeeded=true;
 const source=seller.getComponent('minecraft:inventory')!.container!,target=buyer.getComponent('minecraft:inventory')!.container!;assert(source.emptySlotsCount===source.size&&target.emptySlotsCount===target.size&&!witness.container.getItem(witness.slot),'193-arrow actors and witness must be empty');
 const ctx=context(platform,owner,stall),samples=new NativeShelfDisplays(store,escrow,()=>ctx,()=>true,player=>platform.account(player));seller.teleport(ctx.slot.approach,{dimension:world.getDimension(state.dimension)});
 for(const [slot,count] of [[0,1],[1,64],[2,64],[3,64]])source.setItem(slot,new ItemStack('minecraft:arrow',count));target.setItem(35,new ItemStack('minecraft:diamond',5));assert(engine.deposit(customer,5).ok,'193-arrow fixture real funding failed');
 await samples.deposit(stall,seller,0);assert(samples.snapshot(stall).samples.length===1&&samples.snapshot(stall).samples[0].place==='SHELF','193-arrow original did not reach the real shelf');
 const listed=engine.listLot(owner,stall,inventory.selectStack(owner,1),20,64);assert(listed.ok,'193-arrow native LIST failed');
 const restock=new AutomaticRestock(new FinancialGateway(engine),new NativeRestockCustody(escrow,inventory),()=>true),template=restock.create(owner,listed.value.lotId,1,Date.now());
 for(const [slot,sequence] of [[2,1],[3,2]])restock.addBuffer(owner,template.id,inventory.selectStack(owner,slot),64,sequence,Date.now());
 const bought=engine.buyLot(customer,listed.value.lotId,{copies:1,expectedRevision:1,expectedPrice:20,expectedTotal:20});assert(bought.ok&&!restock.refill(template.id,Date.now()),'193-arrow undelivered sale was restocked or not reserved');
 const claim=engine.claimRecoveryItem(customer,bought.value.recoveryId!);assert(claim.ok&&claim.value.count===64&&restock.refill(template.id,Date.now()),'193-arrow native delivery or complete refill failed');
 const latest=restock.templates().find(row=>row.id===template.id)!,active=engine.getLedger().lots.get(latest.currentLotId)!,registry=readStorageRegistry(state,BANK_LAYOUT.storagePairs)!;
 const stock=registry.units.filter(unit=>unit.stallId===stall).reduce((sum,unit)=>sum+arrowCount(pairContainer(registry,unit)),0);
 assert(source.emptySlotsCount===source.size&&arrowCount(target)===64&&stock===128&&samples.snapshot(stall).samples.length===1&&escrow.peek(active.escrowSlotKey)?.amount===64&&restock.buffers().reduce((sum,row)=>sum+row.count,0)===64&&engine.getAccount(customer)!.coins===30&&engine.getAccount(owner)!.pendingCoins===19&&engine.getDiagnostics().invariantHolds,'193-arrow sample/sale/active-stock/buffer or money conservation failed');
 const arrowSlot=Array.from({length:target.size},(_,slot)=>slot).find(slot=>target.getItem(slot)?.typeId==='minecraft:arrow')!,identity=displaySampleIdentity(target.getItem(arrowSlot)!);target.moveItem(arrowSlot,witness.slot,witness.container);assert(!target.getItem(arrowSlot)&&displaySampleIdentity(witness.container.getItem(witness.slot)!)===identity,'193-arrow purchased original witness transfer failed');
 const checkpoint:Checkpoint={version:1,owner,buyer:customer,stall,lotId:active.lotId,templateId:template.id,recoveryId:bought.value.recoveryId!,operationId:bought.value.opId,witness:{dimension:witness.dimension,x:witness.x,y:witness.y,z:witness.z,slot:witness.slot},identity};world.setDynamicProperty(CHECKPOINT,JSON.stringify(checkpoint));receipt.sampleSaleCheckpoint=checkpoint;receipt.checks.native193ArrowConservation=true;
}
export async function verifyStoppedNative193(platform:EconomyPlatform,seller:Player,receipt:any):Promise<void>{
 const raw=world.getDynamicProperty(CHECKPOINT);assert(typeof raw==='string','Stopped 193-arrow checkpoint missing');const saved=JSON.parse(raw) as Checkpoint;assert(saved.version===1&&platform.account(seller)===saved.owner,'Stopped sample requires its original authenticated owner');
 const state=platform.bank.getState()!,store=new QualificationStorage(SCOPE),inventory=new MinecraftInventory(),escrow=new BankChestEscrow(store,()=>state,BANK_LAYOUT.storagePairs,account=>inventory.deliveryTarget(account)),engine=new EconomyEngine(store,escrow,inventory,{storageBackend:'cow'});assert(engine.initialize().ok,'Stopped 193-arrow financial root did not restore');
 const restock=new AutomaticRestock(new FinancialGateway(engine),new NativeRestockCustody(escrow,inventory),()=>true),ctx=context(platform,saved.owner,saved.stall),samples=new NativeShelfDisplays(store,escrow,()=>ctx,()=>true,player=>platform.account(player)),witness=world.getDimension(saved.witness.dimension).getBlock(saved.witness)!.getComponent('minecraft:inventory')!.container!;
 assert(displaySampleIdentity(witness.getItem(saved.witness.slot)!)===saved.identity&&escrow.peek(engine.getLedger().lots.get(saved.lotId)!.escrowSlotKey)?.amount===64&&restock.buffers().reduce((sum,row)=>sum+row.count,0)===64&&samples.snapshot(saved.stall).samples.length===1,'Stopped 193-arrow fixture lost original purchased/active/buffer/sample stock');
 assert(engine.getAccount(saved.buyer)!.coins===30&&engine.getAccount(saved.owner)!.pendingCoins===19&&engine.isSaleCompleted(saved.operationId)&&!engine.claimRecoveryItem(saved.buyer,saved.recoveryId).ok&&!restock.refill(saved.templateId,Date.now()),'Stopped 193-arrow fixture replayed money, goods or restock');
 seller.teleport(ctx.slot.approach,{dimension:world.getDimension(state.dimension)});await samples.returnAll(saved.stall,seller);const container=seller.getComponent('minecraft:inventory')!.container!;assert(arrowCount(container)===1&&samples.snapshot(saved.stall).samples.length===0,'Stopped loaded native shelf did not return exactly the original arrow');
 receipt.checks.native193ArrowStoppedConservation=true;
}
