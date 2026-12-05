import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Container,ItemStack,Potions} from '@minecraft/server';
import {WeeklyHuntingCaches,queueHuntingCache,cacheChestContents,type HuntingCacheRecord} from '../../src/core/weekly_cache.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {prepareHuntingCacheItems,prepareNativeHuntingCache,observeNativeHuntingCache} from '../../src/runtime/weekly_cache.js';
import {MockStoragePort,MockEscrowPort,MockInventoryPort} from '../core/mock_ports.js';
const T=1793500000000,ID='competition:cache:2026-11-01:team_1';
function fixture(){
  const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort(),engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);engine.getOrCreateAccount('leader','Leader');
  const gateway=new FinancialGateway(engine),service=new WeeklyHuntingCaches(gateway),container=new Container(36);
  gateway.transact({issuer:'test_cache_queue',sequence:1,body:{},now:T},draft=>{queueHuntingCache(draft,{weekKey:'2026-11-01',teamId:'team_1',teamName:'Alpha',leader:'leader',members:['leader'],createdAt:T});return {};});
  let allowed=true;
  const player:any={id:'native_leader',isValid:true,getComponent:(id:string)=>id==='minecraft:inventory'?{container}:undefined};
  const plan=()=>prepareNativeHuntingCache(player,service.record(ID),()=>allowed,true);
  return {storage,escrow,inventory,engine,gateway,service,container,player,plan,deny:()=>{allowed=false;}};
}
test('all19plain stacks and both exact3minute ordinary potion variants survive preparation, cloning and native-shaped readback',()=>{
  const items=prepareHuntingCacheItems();assert.equal(items.length,19);
  assert.equal(Potions.getEffectType('Swiftness'),undefined);assert.equal(Potions.getEffectType('FireResistance'),undefined);
  assert.equal(items[10].getComponent('minecraft:potion')!.potionEffectType.id,'minecraft:swiftness');assert.equal(items[14].getComponent('minecraft:potion')!.potionEffectType.id,'minecraft:fire_resistance');
  for(const item of items){assert.equal(item.nameTag,undefined);assert.equal(item.getLore().length,0);assert.equal(item.getDynamicPropertyIds().length,0);}
  const f=fixture(),plan=f.plan();assert.equal(plan.hasCapacity,true);assert.ok(plan.manifest.length<14000);
  assert.equal(f.service.claim('leader',ID,plan,T+1),'DELIVERED');assert.equal(f.container.emptySlotsCount,17);
  const held=f.service.record(ID);assert.equal(held.catalog.includes('SERVER_WEEKLY_PRIZE'),true);
  assert.equal(f.engine.getLedger().reserveDiamonds,0);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('insufficient whole-prize space makes no writes and does not consume the entitlement',()=>{
  const f=fixture();for(let i=0;i<18;i++)f.container.setItem(i,new ItemStack('minecraft:stone',64));
  const plan=f.plan();assert.equal(plan.hasCapacity,false);assert.equal(f.service.claim('leader',ID,plan,T+1),'PENDING');assert.equal(f.container.emptySlotsCount,18);
  f.container.setItem(17,undefined);assert.equal(f.service.claim('leader',ID,f.plan(),T+2),'DELIVERED');assert.equal(f.container.emptySlotsCount,0);
});
test('a disconnect or changed destination after preparation returns proved no-effect before the first write',()=>{
  const f=fixture(),plan=f.plan();f.deny();assert.equal(f.service.claim('leader',ID,plan,T+1),'PENDING');assert.equal(f.container.emptySlotsCount,36);
  const g=fixture(),other=g.plan();g.container.setItem(0,new ItemStack('minecraft:diamond',1));assert.equal(g.service.claim('leader',ID,other,T+1),'PENDING');assert.equal(g.container.emptySlotsCount,35);
});
test('partial write failure stays held across restart; observing an incomplete inventory cannot authorize replacement items',()=>{
  const f=fixture(),set=f.container.setItem.bind(f.container);let writes=0;
  f.container.setItem=(slot,item)=>{writes++;set(slot,item);if(writes===5)throw Error('Native write then throw');};
  assert.equal(f.service.claim('leader',ID,f.plan(),T+1),'HELD');assert.equal(writes,5);assert.equal(f.container.emptySlotsCount,31);
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const restored=new WeeklyHuntingCaches(new FinancialGateway(cold)),record=restored.record(ID);
  assert.equal(observeNativeHuntingCache(f.player,record,()=>true),undefined);
  assert.equal(restored.claim('leader',ID,prepareNativeHuntingCache(f.player,record,()=>true,true),T+2),'HELD');assert.equal(writes,5);
});
test('a fully completed native write with a lost final callback can be acknowledged read-only after cold load, without redelivery',()=>{
  const f=fixture(),set=f.container.setItem.bind(f.container);let writes=0;
  f.container.setItem=(slot,item)=>{writes++;set(slot,item);if(writes===19)throw Error('Last write then throw');};
  assert.equal(f.service.claim('leader',ID,f.plan(),T+1),'HELD');assert.equal(writes,19);
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const restored=new WeeklyHuntingCaches(new FinancialGateway(cold)),record=restored.record(ID),observed=observeNativeHuntingCache(f.player,record,()=>true);
  assert.equal(observed,record.deliveryManifest);restored.acknowledgeObserved('leader',ID,observed!,T+2);
  assert.equal(restored.record(ID).status,'DELIVERED');assert.equal(writes,19);assert.equal(f.container.emptySlotsCount,17);
});
test('wrong potion strength, duration or delivery metadata is refused instead of being reconstructed as an ordinary prize',()=>{
  const original=Potions.resolve;
  try{
    (Potions as any).resolve=(...args:any[])=>{const item=(original as any).apply(Potions,args);item._comps.get('potion').potionEffectType.durationTicks=9600;return item;};
    assert.throws(()=>prepareHuntingCacheItems(),/drinkable/);
  }finally{Potions.resolve=original;}
  const f=fixture(),plan=f.plan();assert.equal(f.service.claim('leader',ID,plan,T+1),'DELIVERED');
  const saved=f.service.record(ID),record:HuntingCacheRecord={...saved,status:'HELD'};
  const potion=f.container.getItem(10)!;(potion as any)._comps.get('potion').potionEffectType.durationTicks=9600;f.container.setItem(10,potion);
  assert.equal(observeNativeHuntingCache(f.player,record,()=>true),undefined);
});

test('a signed Hunting Cache uses one free slot, survives readback, and contains no loose prize stacks',()=>{
 const f=fixture(),week='2026-11-08',id='competition:cache:'+week+':team_1';
 f.gateway.transact({issuer:'token_recipe_fixture',sequence:1,body:{},now:T},draft=>{queueHuntingCache(draft,{format:'TEAM_CHEST',weekKey:week,teamId:'team_1',teamName:'Alpha',leader:'leader',members:['leader'],createdAt:T});return {};});
 for(let i=0;i<35;i++)f.container.setItem(i,new ItemStack('minecraft:stone',1));
 const record=f.service.record(id),plan=prepareNativeHuntingCache(f.player,record,()=>true,true);
 assert.equal(plan.hasCapacity,true);assert.equal(plan.deliver(),'DELIVERED');
 const token=f.container.getItem(35)!;assert.equal(token.typeId,'economy:hunting_cache');assert.equal(token.amount,1);assert.equal(token.maxAmount,1);assert.equal(token.getDynamicProperty('economy:cache_id'),id);
 assert.equal(observeNativeHuntingCache(f.player,{...record,status:'HELD',deliveryManifest:plan.manifest},()=>true),plan.manifest);
 assert.equal(prepareNativeHuntingCache(f.player,record,()=>true,true).hasCapacity,false);
});

test('a four-person award prepares 26 native-shaped items, including four ordinary drinkable Regeneration potions',()=>{
 const items=prepareHuntingCacheItems(cacheChestContents(4));
 assert.equal(items.length,26);
 const potions=items.flatMap(item=>{const potion=item.getComponent('minecraft:potion');return potion?[potion]:[];});
 const regeneration=potions.filter(potion=>potion.potionEffectType.id==='minecraft:regeneration');
 assert.equal(regeneration.length,4);
 for(const potion of regeneration){
  assert.equal(potion.potionEffectType.durationTicks,900);
  assert.match(potion.potionDeliveryType.id,/consume/i);
 }
});
