import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,ItemStack} from '@minecraft/server';
import {shelfFixture} from './shelf_fixture.js';
import {MinecraftInventory} from '../../src/runtime/inventory.js';
import {EconomyEngine} from '../../src/core/engine.js';
function bind(player:any,account:string){const props=new Map<string,unknown>();player.getDynamicProperty=(key:string)=>props.get(key);player.setDynamicProperty=(key:string,value:unknown)=>props.set(key,value);player.setDynamicProperty('bedrock_econ:account_id',account);world.setDynamicProperty(`bedrock_econ:account_binding:${account}`,player.id);world.setDynamicProperty(`bedrock_econ:player_binding:${player.id}`,account);}
function fixture(){
 const f=shelfFixture(),buyerInventory=f.native(36),buyer:any={id:'buyer',isValid:true,dimension:f.player.dimension,location:{...f.player.location},getComponent:()=>({container:buyerInventory})};bind(f.player,'seller');bind(buyer,'buyer');world.getAllPlayers=()=>[f.player,buyer] as any;
 const inventory=new MinecraftInventory();let authorized=true;
 f.escrow.prepareNativeDelivery=(key:string,account:string)=>{const target=inventory.deliveryTarget(account);return f.prepareDelivery(key,target.container,{identity:(item:ItemStack)=>inventory.describeExactItem(item).identity,amount:(item:ItemStack)=>item.amount},()=>{if(!authorized)throw Error('Recipient session changed');assert.equal(inventory.deliveryTarget(account).playerId,target.playerId);});};
 const engine=new EconomyEngine(f.store,f.escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);engine.installCatalogQualification(()=>true);assert.equal(engine.claimStall('seller','s1','Pack Shop',{dimension:f.player.dimension.id,...f.player.location},{tier:20,skipFee:true}).ok,true);
 const arrow=new ItemStack('minecraft:arrow',64),shield=new ItemStack('minecraft:shield',1);shield.nameTag='Original native shield';shield.setLore(['Unchanged native payload']);shield.getComponent('minecraft:durability')!.damage=11;shield.setDynamicProperty('economy:opaque_fixture','original');f.inventory.setItem(0,arrow);f.inventory.setItem(1,shield);buyerInventory.setItem(35,new ItemStack('minecraft:diamond',10));assert.equal(engine.deposit('buyer',10).ok,true);
 const handles=inventory.selectStacks('seller',[0,1]),listed=engine.listPack('seller','s1','Pack',handles.map(item=>({item,count:item.amount})),20);assert.equal(listed.ok,true);if(!listed.ok)throw Error('Listing failed');
 const bought=engine.buyLot('buyer',listed.value.lotId);assert.equal(bought.ok,true);if(!bought.ok)throw Error('Purchase failed');
 f.escrow.withdraw=()=>{throw Error('Detached withdrawal must not be used for native catalog delivery');};inventory.addItem=()=>{throw Error('Detached inventory addition must not be used for native catalog delivery');};
 return {...f,buyerInventory,inventoryAdapter:inventory,engine,recoveryId:bought.value.recoveryId!,operationId:bought.value.opId,authorize:(value:boolean)=>{authorized=value;}};
}
function count(container:any,type:string){return Array.from({length:container.size},(_,slot)=>container.getItem(slot)).reduce((sum,item:any)=>sum+(item?.typeId===type?item.amount:0),0);}
test('production catalog delivery uses one native container transfer per component with no detached withdrawal/add gap',()=>{
 const f=fixture();try{
  const first=f.engine.claimRecoveryItem('buyer',f.recoveryId);assert.equal(first.ok,true,JSON.stringify(first));assert.equal(count(f.buyerInventory,'minecraft:arrow'),64);assert.equal(f.engine.getAccount('seller')!.pendingCoins,0);
  const claim=f.engine.getLedger().operations.find(op=>op.type==='RECOVERY_CLAIM')!;assert.equal(typeof claim.details.nativeDeliveryManifest,'string');
  assert.equal(f.engine.claimRecoveryItem('buyer',f.recoveryId).ok,true);const shield=Array.from({length:36},(_,slot)=>f.buyerInventory.getItem(slot)).find((item:any)=>item?.typeId==='minecraft:shield')!;
  assert.equal(shield.nameTag,'Original native shield');assert.equal(shield.getComponent('minecraft:durability')!.damage,11);assert.equal(shield.getDynamicProperty('economy:opaque_fixture'),'original');assert.equal(f.engine.getAccount('seller')!.pendingCoins,19);assert.equal(f.engine.isSaleCompleted(f.operationId),true);assert.equal(f.engine.claimRecoveryItem('buyer',f.recoveryId).ok,false);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
 }finally{f.cleanup();}
});
test('a lost reply after an actual native move leaves one physical original in the recipient and cannot replay across restart',()=>{
 const f=fixture();try{
  const source=f.physical[0],transfer=source.transferItem.bind(source);source.transferItem=(slot:number,target:any)=>{transfer(slot,target);throw Error('NATIVE_TRANSFER_REPLY_LOST');};
  assert.equal(f.engine.claimRecoveryItem('buyer',f.recoveryId).ok,false);assert.equal(count(f.buyerInventory,'minecraft:arrow'),64);assert.equal(f.physical.reduce((sum,c)=>sum+count(c,'minecraft:arrow'),0),0);
  f.cold();const cold=new EconomyEngine(f.store,f.escrow,f.inventoryAdapter,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);assert.equal(cold.claimRecoveryItem('buyer',f.recoveryId).ok,false);assert.equal(count(f.buyerInventory,'minecraft:arrow'),64);assert.equal(cold.getAccount('seller')!.pendingCoins,0);assert.equal(cold.getLedger().publicHolds.get(`sale:${f.operationId}`)!.coins,20);assert.equal(cold.getDiagnostics().invariantHolds,true);
 }finally{f.cleanup();}
});
test('a crash before the native move preserves its entire original source stack and never creates recipient goods',()=>{
 const f=fixture();try{
  f.physical[0].transferItem=()=>{throw Error('NATIVE_TRANSFER_NO_REPLY');};assert.equal(f.engine.claimRecoveryItem('buyer',f.recoveryId).ok,false);assert.equal(count(f.buyerInventory,'minecraft:arrow'),0);assert.equal(f.physical.reduce((sum,c)=>sum+count(c,'minecraft:arrow'),0),64);assert.equal(f.engine.getAccount('buyer')!.coins,80);assert.equal(f.engine.getAccount('seller')!.pendingCoins,0);
 }finally{f.cleanup();}
});
test('observed native partial transfer retains its real remainder in source storage and resumes without reconstructing it',()=>{
 const f=fixture();try{
  const source=f.physical[0],transfer=source.transferItem.bind(source);let partial=true;source.transferItem=(slot:number,target:any)=>{
   if(!partial)return transfer(slot,target);partial=false;const original=source.getItem(slot)!,delivered=original.clone(),remainder=original.clone();delivered.amount=16;remainder.amount=original.amount-16;target.addItem(delivered);source.setItem(slot,remainder);return remainder;
  };
  const first=f.engine.claimRecoveryItem('buyer',f.recoveryId);assert.equal(first.ok,true,JSON.stringify(first));if(!first.ok)return;assert.equal(first.value.count,16);assert.equal(count(f.buyerInventory,'minecraft:arrow'),16);assert.equal(f.physical.reduce((sum,c)=>sum+count(c,'minecraft:arrow'),0),48);assert.equal(f.engine.getRecoveryEntries('buyer')[0].count,49);
  assert.equal(f.engine.claimRecoveryItem('buyer',f.recoveryId).ok,true);assert.equal(f.engine.claimRecoveryItem('buyer',f.recoveryId).ok,true);assert.equal(count(f.buyerInventory,'minecraft:arrow'),64);assert.equal(f.engine.isSaleCompleted(f.operationId),true);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
 }finally{f.cleanup();}
});
test('a recipient-session change after intent but before the native call has a known no-effect result and leaves recovery usable',()=>{
 const f=fixture();try{
  const save=f.store.saveShard.bind(f.store);let final=0;f.store.saveShard=(key:string,raw:string)=>{save(key,raw);if(key==='econ_meta'&&JSON.parse(raw).phase==='FINAL'&&++final===1)f.authorize(false);};
  const result=f.engine.claimRecoveryItem('buyer',f.recoveryId);assert.equal(result.ok,true,JSON.stringify(result));if(!result.ok)return;assert.equal(result.value.count,0);assert.equal(result.value.moreRemaining,true);assert.equal(count(f.buyerInventory,'minecraft:arrow'),0);assert.equal(f.physical.reduce((sum,c)=>sum+count(c,'minecraft:arrow'),0),64);assert.equal(f.engine.getRecoveryEntries('buyer')[0].cargo!.pieces[0].phase,'PENDING');
  f.store.saveShard=save;f.authorize(true);assert.equal(f.engine.claimRecoveryItem('buyer',f.recoveryId).ok,true);assert.equal(f.engine.claimRecoveryItem('buyer',f.recoveryId).ok,true);assert.equal(f.engine.isSaleCompleted(f.operationId),true);
 }finally{f.cleanup();}
});
