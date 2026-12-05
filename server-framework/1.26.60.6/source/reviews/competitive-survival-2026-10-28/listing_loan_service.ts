/** Actual native listing originals, finance and stopped-process shelf loans. */
import {world,ItemStack,GameMode,type Player} from '@minecraft/server';
// @ts-ignore native fixture-only GameTest module
import * as gameTest from '@minecraft/server-gametest';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {BankChestEscrow} from '../../server-addons/economy/src/runtime/bank_storage.js';
import {WorldStoragePort} from '../../server-addons/economy/src/runtime/storage.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {storefrontBindings,storefrontSlots} from '../../server-addons/economy/src/runtime/storefronts.js';
import {displaySampleIdentity} from '../../server-addons/economy/src/runtime/display_sample_identity.js';
import {assert,wait} from './native_support.js';
import {captureListingAppend,verifyListingAppend} from './listing_append_witness.js';
const KEY='qualification:listing_stock_loan';
function fixture(platform:EconomyPlatform,player:Player){
 const bank=platform.bank.getState()!,account=platform.account(player),column=platform.services!.column(account)!,binding=storefrontBindings(bank).find(row=>row.stallId===column.stallId)!,slot=storefrontSlots(bank).find(row=>row.slotId===binding.slotId)!;
 return {bank,account,column,slot,inventory:player.getComponent('minecraft:inventory')!.container!,escrow:new BankChestEscrow(new WorldStoragePort(),()=>bank,BANK_LAYOUT.storagePairs)};
}
async function collect(platform:EconomyPlatform,account:string,id:string){
 for(let i=0;i<96;i++){const result=platform.engine.claimRecoveryItem(account,id);assert(result.ok,'Native loan sale collection failed '+JSON.stringify(result));if(!result.ok)return;if(!result.value.moreRemaining)return;await wait();}throw Error('Loan sale collection exceeded complete-purchase bound');
}
export async function qualifyListingLoans(platform:EconomyPlatform,owner:Player,receipt:any):Promise<void>{
 receipt.loanStage='fund';const state=platform.bank.getState()!,dimension=world.getDimension(state.dimension),services=platform.services!,seller=platform.account(owner),sellerColumn=services.column(seller)!,binding=storefrontBindings(state).find(row=>row.stallId===sellerColumn.stallId)!,sellerSlot=storefrontSlots(state).find(row=>row.slotId===binding.slotId)!,inventory=owner.getComponent('minecraft:inventory')!.container!;
 inventory.setItem(35,new ItemStack('minecraft:diamond',20));assert(platform.engine.deposit(seller,20).ok,'Loan seller native funding failed');
 services.enable(seller,'MARKET',services.gateway.nextSequence(`services:${seller}`),Date.now(),{stallId:sellerColumn.stallId,displayName:'Listing loan fixture',location:{dimension:state.dimension,...sellerSlot.counter}});
 while((platform.engine.getLedger().stalls.get(sellerColumn.stallId)!.tier??5)<20)assert(platform.engine.upgradeStall(seller,sellerColumn.stallId).ok,'Loan fixture20tier upgrade failed');
 owner.teleport(sellerSlot.approach,{dimension});platform.isNativeShelfDisplayQualified=()=>true;
 // Qualification overrides are fixture-only, toggled solely for synchronous finance;
 // automatic production display ticks stay disabled between the explicit checks.
 const catalog=<T>(action:()=>T)=>{platform.isNativeCatalogQualified=()=>true;try{return action();}finally{platform.isNativeCatalogQualified=()=>false;}};
 const buyer=gameTest.spawnSimulatedPlayer({dimension,x:18,y:82,z:18},'ListingLoanBuyer',GameMode.Creative) as Player;
 try{
  await wait(3);const customer=platform.account(buyer),target=buyer.getComponent('minecraft:inventory')!.container!;target.setItem(35,new ItemStack('minecraft:diamond',20));assert(platform.engine.deposit(customer,20).ok,'Native buyer funding failed');assert(platform.engine.activateBankCard(customer).ok,'Buyer card activation failed');
  const shield=new ItemStack('minecraft:shield',1);shield.nameTag='Saleable native display original';shield.getComponent('minecraft:durability')!.damage=7;shield.setDynamicProperty('economy:loan_original','preserved');const diamonds=new ItemStack('minecraft:diamond',16),identity=displaySampleIdentity(shield);
  inventory.setItem(30,shield);inventory.setItem(31,diamonds);
  const listed=catalog(()=>{const items=platform.inventory.selectStacks(seller,[30,31]);return platform.engine.listPack(seller,sellerColumn.stallId,'Native loan pack',items.map((item,index)=>({item,count:index?16:1})),20);});assert(listed.ok,'Native loan pack list failed '+JSON.stringify(listed));if(!listed.ok)return;
  const lot=platform.engine.getLedger().lots.get(listed.value.lotId)!,keys=lot.catalog!.stock[0].escrowSlotKeys,shelf=platform.shelfDisplays!,coordinator=platform.listingShelves!,nativeEscrow=()=>fixture(platform,owner).escrow;
  const template=catalog(()=>platform.restock!.create(seller,lot.lotId,platform.restock!.gateway.nextSequence(`restock_create:${seller}`),Date.now()));
  for(const [slot,item] of [[32,shield.clone()],[33,new ItemStack('minecraft:diamond',16)]] as const){inventory.setItem(slot,item);catalog(()=>{const actual=platform.inventory.selectStack(seller,slot);platform.restock!.addBuffer(seller,template.id,actual,item.amount,platform.restock!.gateway.nextSequence(`restock_buffer:${seller}`),Date.now(),true);});}
  receipt.loanStage='borrow-mixed-originals';await shelf.showListingStock(sellerColumn.stallId,[keys[0]]);
  receipt.appendTickFrames=await captureListingAppend(dimension,sellerSlot.shelf,state.origin,
   ()=>shelf.showListingStock(sellerColumn.stallId,keys),()=>shelf.snapshot(sellerColumn.stallId).samples.map(sample=>sample.identity));
  receipt.checks.nativePrivateAppendCapture=true;
  assert(nativeEscrow().stockLoans(sellerColumn.stallId).length===2,'Native complete pack did not retain two source loans');
  const before=platform.engine.getAccount(customer)!.coins;assert(!catalog(()=>platform.engine.buyLot(customer,lot.lotId)).ok&&platform.engine.getAccount(customer)!.coins===before,'Direct native sale bypassed the shelf recall fence');
  const bought=await coordinator.withStockReady(sellerColumn.stallId,()=>{},()=>catalog(()=>platform.engine.buyLot(customer,lot.lotId,{expectedRevision:lot.revision,expectedTotal:20,copies:1})));assert(bought.ok,'Native last displayed purchase failed '+JSON.stringify(bought));if(!bought.ok)return;await collect(platform,customer,bought.value.recoveryId!);
  assert(Array.from({length:target.size},(_,slot)=>target.getItem(slot)).filter(item=>item&&displaySampleIdentity(item)===identity).length===1,'Buyer did not receive exactly the displayed shield original');
  assert(platform.engine.getLedger().lots.get(lot.lotId)!.catalog!.stock.length===0&&nativeEscrow().stockLoans(sellerColumn.stallId).length===0,'Sold pack retained display loans or phantom available stock');receipt.checks.nativeListingLastDisplayedOriginalSale=true;
  const filled=await coordinator.withStockReady(sellerColumn.stallId,()=>{},()=>catalog(()=>platform.restock!.refill(template.id,Date.now())));assert(filled,'Native mixed pack did not restock from its actual approved buffer');
  const restocked=platform.engine.getLedger().lots.get(lot.lotId)!;await shelf.showListingStock(sellerColumn.stallId,restocked.catalog!.stock[0].escrowSlotKeys);await shelf.recallListingStock(sellerColumn.stallId);assert(nativeEscrow().stockLoans(sellerColumn.stallId).length===0,'Native restock recall did not finish');receipt.checks.nativeListingShelfMixedPackAndRestock=true;
  const second=catalog(()=>platform.engine.buyLot(customer,lot.lotId,{expectedRevision:restocked.revision,copies:1,expectedTotal:20}));assert(second.ok,'Restocked original pack purchase failed');if(!second.ok)return;await collect(platform,customer,second.value.recoveryId!);
  assert(Array.from({length:target.size},(_,slot)=>target.getItem(slot)).filter(item=>item&&displaySampleIdentity(item)===identity).length===2,'Native second complete pack lost or duplicated its real shield');receipt.checks.nativeListingStockLoanRecallConservation=true;
  const legacy=new ItemStack('minecraft:emerald',1);legacy.nameTag='Once-only legacy return';const legacyId=displaySampleIdentity(legacy);inventory.setItem(34,legacy);await shelf.deposit(sellerColumn.stallId,owner,34);await coordinator.migrateLegacy(sellerColumn.stallId,owner,()=>{});await coordinator.migrateLegacy(sellerColumn.stallId,owner,()=>{});
  assert(Array.from({length:inventory.size},(_,slot)=>inventory.getItem(slot)).filter(item=>item&&displaySampleIdentity(item)===legacyId).length===1,'Native legacy migration returned an original more than once');receipt.checks.nativeListingLegacySampleMigration=true;
  assert(platform.engine.abandonStall(seller,sellerColumn.stallId).ok,'Loan test seller closure failed');
  // A different real account leaves an actual borrowed last unit across stop.
  const free=services.registry()!.columns.find(column=>column.stallId!==sellerColumn.stallId&&!services.ownership().some(row=>row.columnId===column.columnId)&&!platform.engine.getLedger().stalls.has(column.stallId))!;assert(free,'No independent native stopped loan bay');
  const freeBinding=storefrontBindings(state).find(row=>row.stallId===free.stallId)!,freeSlot=storefrontSlots(state).find(row=>row.slotId===freeBinding.slotId)!;
  services.enable(customer,'MARKET',services.gateway.nextSequence(`services:${customer}`),Date.now(),{stallId:free.stallId,displayName:'Stopped last original',location:{dimension:state.dimension,...freeSlot.counter}});buyer.teleport(freeSlot.approach,{dimension});
  const last=new ItemStack('minecraft:shield',1);last.nameTag='Stopped borrowed original';last.getComponent('minecraft:durability')!.damage=13;last.setDynamicProperty('economy:stopped_loan','actual');target.setItem(34,last);
  const listing=catalog(()=>platform.engine.listStock(customer,free.stallId,platform.inventory.selectStockGroup(customer,[34]),1,5,1,'Stopped shield'));assert(listing.ok,'Stopped loan stock listing failed '+JSON.stringify(listing));if(!listing.ok)return;
  const savedLot=platform.engine.getLedger().lots.get(listing.value.lotId)!;await shelf.showListingStock(free.stallId,[savedLot.escrowSlotKey]);
  const checkpoint={version:1,owner:customer,stall:free.stallId,key:savedLot.escrowSlotKey,lot:savedLot.lotId,identity:displaySampleIdentity(last),coins:platform.engine.getAccount(customer)!.coins};world.setDynamicProperty(KEY,JSON.stringify(checkpoint));assert(world.getDynamicProperty(KEY)===JSON.stringify(checkpoint),'Native stopped loan checkpoint unverified');receipt.listingLoanCheckpoint=checkpoint;
  assert(platform.engine.getDiagnostics().invariantHolds,'Native loan checks changed monetary conservation');
 }finally{try{(buyer as any).disconnect();}catch{}platform.isNativeCatalogQualified=()=>false;}
}
export async function verifyStoppedListingLoan(platform:EconomyPlatform,receipt:any):Promise<void>{
 const raw=world.getDynamicProperty(KEY);assert(typeof raw==='string','Actual stopped loan checkpoint missing');const saved=JSON.parse(raw),shelf=platform.shelfDisplays!,state=platform.bank.getState()!,escrow=()=>new BankChestEscrow(new WorldStoragePort(),()=>state,BANK_LAYOUT.storagePairs);
 assert(shelf.snapshot(saved.stall).samples.length===1&&escrow().stockLoans(saved.stall).length===1,'Stopped actual display loan disappeared');platform.isNativeShelfDisplayQualified=()=>true;
 receipt.appendTickCounts=await verifyListingAppend(world.getDimension(state.dimension));
 receipt.checks.nativePrivateAppendStoppedContinuity=true;
 await shelf.recallListingStock(saved.stall);assert(escrow().stockLoans(saved.stall).length===0&&displaySampleIdentity(escrow().peek(saved.key)!)===saved.identity,'Stopped loan recall lost or changed its original');await shelf.recallListingStock(saved.stall);
 assert(displaySampleIdentity(escrow().peek(saved.key)!)===saved.identity&&platform.engine.getAccount(saved.owner)!.coins===saved.coins&&platform.engine.getDiagnostics().invariantHolds,'Repeated stopped loan recall duplicated stock or money');receipt.checks.nativeListingLoanStoppedRecovery=true;
}
