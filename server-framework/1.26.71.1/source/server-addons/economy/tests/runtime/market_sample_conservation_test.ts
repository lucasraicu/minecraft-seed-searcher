import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,ItemStack} from '@minecraft/server';
import {shelfFixture} from './shelf_fixture.js';
import {MinecraftInventory} from '../../src/runtime/inventory.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {AutomaticRestock} from '../../src/core/restock_engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {NativeRestockCustody} from '../../src/runtime/restock_custody.js';
import type {BankChestEscrow} from '../../src/runtime/bank_storage.js';
function bind(player:any,account:string){const props=new Map<string,unknown>();player.getDynamicProperty=(key:string)=>props.get(key);player.setDynamicProperty=(key:string,value:unknown)=>props.set(key,value);player.setDynamicProperty('bedrock_econ:account_id',account);world.setDynamicProperty(`bedrock_econ:account_binding:${account}`,player.id);world.setDynamicProperty(`bedrock_econ:player_binding:${player.id}`,account);}
function total(container:any,type='minecraft:arrow'){let count=0;for(let slot=0;slot<container.size;slot++){const item=container.getItem(slot);if(item?.typeId===type)count+=item.amount;}return count;}
test('193real arrows stay conserved through physical sample display,64arrow sale,128buffer stock, native-shaped delivery, automatic refill and cold restart',async()=>{
 const f=shelfFixture();try{
  const buyerInventory=f.native(36),buyer:any={id:'buyer',name:'Buyer',isValid:true,dimension:f.player.dimension,location:{...f.player.location},getComponent:()=>({container:buyerInventory})};bind(f.player,'a');bind(buyer,'b');world.getAllPlayers=()=>[f.player,buyer] as any;
  const inventory=new MinecraftInventory();f.escrow.prepareNativeDelivery=(key:string,account:string)=>{const target=inventory.deliveryTarget(account);return f.prepareDelivery(key,target.container,{identity:(item:ItemStack)=>inventory.describeExactItem(item).identity,amount:(item:ItemStack)=>item.amount},()=>{assert.equal(inventory.deliveryTarget(account).playerId,target.playerId);});};
  const engine=new EconomyEngine(f.store,f.escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);engine.installCatalogQualification(()=>true);
  assert.equal(engine.claimStall('a','s1','Arrows',{dimension:f.player.dimension.id,...f.player.location},{tier:5,skipFee:true}).ok,true);f.context.tier=5;
  for(const [slot,count] of [[0,1],[1,64],[2,64],[3,64]])f.inventory.setItem(slot,new ItemStack('minecraft:arrow',count));buyerInventory.setItem(35,new ItemStack('minecraft:diamond',5));assert.equal(engine.deposit('b',5).ok,true);
  await f.service.deposit('s1',f.player,0);assert.equal(total(f.shelfItems),1);assert.equal(f.service.snapshot('s1').samples.length,1);assert.equal(f.escrow.owns('display:s1:buffer:0','s1'),false,'Five-slot sample retains no hidden buffer');
  const listed=engine.listLot('a','s1',inventory.selectStack('a',1),20,64);assert.equal(listed.ok,true,JSON.stringify(listed));if(!listed.ok)return;
  const custody=new NativeRestockCustody(f.escrow as BankChestEscrow,inventory),restock=new AutomaticRestock(new FinancialGateway(engine),custody,()=>true),now=Date.now(),template=restock.create('a',listed.value.lotId,1,now);
  for(const [slot,sequence] of [[2,1],[3,2]])restock.addBuffer('a',template.id,inventory.selectStack('a',slot),64,sequence,now+sequence);
  assert.equal(total(f.inventory),0);assert.equal(f.containers.reduce((sum,c)=>sum+total(c),0),193);
  const bought=engine.buyLot('b',listed.value.lotId,{expectedRevision:1,expectedPrice:20,expectedTotal:20,copies:1});assert.equal(bought.ok,true,JSON.stringify(bought));if(!bought.ok)return;assert.equal(total(buyerInventory),0);assert.equal(restock.refill(template.id,now+3),false,'A funded but undelivered purchase is not restocked');
  const delivered=engine.claimRecoveryItem('b',bought.value.recoveryId!);assert.equal(delivered.ok,true,JSON.stringify(delivered));assert.equal(total(buyerInventory),64);assert.equal(engine.getAccount('b')!.coins,30);assert.equal(engine.getAccount('a')!.pendingCoins,19);assert.equal(engine.isSaleCompleted(bought.value.opId),true);
  assert.equal(restock.refill(template.id,now+4),true);const replacement=restock.templates()[0],active=engine.getLedger().lots.get(replacement.currentLotId)!;assert.equal(active.count,64);assert.equal(active.priceCoins,20);assert.equal(f.escrow.peek(active.escrowSlotKey).amount,64);assert.equal(restock.buffers().reduce((sum,b)=>sum+b.count,0),64);
  assert.equal(total(f.shelfItems),1);assert.equal(f.physical.slice(0,3).reduce((sum,c)=>sum+total(c),0),128);assert.equal(f.containers.reduce((sum,c)=>sum+total(c),0),193);assert.equal(engine.getDiagnostics().invariantHolds,true);
  f.cold();const cold=new EconomyEngine(f.store,f.escrow,inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);const restored=new AutomaticRestock(new FinancialGateway(cold),custody,()=>true);assert.equal(restored.templates()[0].currentLotId,active.lotId);assert.equal(restored.buffers().reduce((sum,b)=>sum+b.count,0),64);assert.equal(cold.getAccount('a')!.pendingCoins,19);assert.equal(cold.getAccount('b')!.coins,30);
  assert.equal(cold.claimRecoveryItem('b',bought.value.recoveryId!).ok,false);assert.equal(restored.refill(template.id,now+5),false);assert.equal(f.containers.reduce((sum,c)=>sum+total(c),0),193);
  await f.service.returnAll('s1',f.player);assert.equal(total(f.inventory),1);assert.equal(f.containers.reduce((sum,c)=>sum+total(c),0),193);assert.equal(cold.getDiagnostics().invariantHolds,true);
 }finally{f.cleanup();}
});
