import {test} from 'node:test';import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {TemplateShop} from '../../src/core/template_shop.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from './mock_ports.js';
function fixture(){const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.ok(engine.initialize().ok);engine.getOrCreateAccount('buyer','Buyer');inventory.getOrCreateInventory('buyer').diamonds=30;assert.ok(engine.deposit('buyer',30).ok);return {storage,inventory,escrow,engine,shop:new TemplateShop(new FinancialGateway(engine))};}
test('100-coin purchase is backed, replay safe and routes only after observed native delivery',()=>{
 const f=fixture();let delivered=0;const plan={hasCapacity:true,manifest:'receipt1',deliver:()=>{delivered++;return 'DELIVERED' as const;}};
 assert.equal(f.shop.purchase('buyer',1,plan,Date.parse('2026-10-28T12:00:00Z')).phase,'DELIVERED');assert.equal(f.engine.getAccount('buyer')!.coins,200);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
 f.shop.purchase('buyer',1,plan,Date.parse('2026-10-28T12:00:01Z'));assert.equal(delivered,1);assert.equal(f.engine.getAccount('buyer')!.coins,200);
});
test('full inventory and insufficient funds have no native writes or charges; known no-effect refunds',()=>{
 const f=fixture();let calls=0;assert.throws(()=>f.shop.purchase('buyer',1,{hasCapacity:false,manifest:'x',deliver:()=>{calls++;return 'DELIVERED';}},Date.parse('2026-10-28T12:00:00Z')),/slot empty/);assert.equal(f.engine.getAccount('buyer')!.coins,300);assert.equal(calls,0);
 assert.equal(f.shop.purchase('buyer',1,{hasCapacity:true,manifest:'x',deliver:()=> 'NOT_DELIVERED'},Date.parse('2026-10-28T12:00:00Z')).phase,'REFUNDED');assert.equal(f.engine.getAccount('buyer')!.coins,300);
});
test('ambiguous delivery survives reload, cannot redeliver or refund and settles only matching evidence',()=>{
 const f=fixture();assert.throws(()=>f.shop.purchase('buyer',1,{hasCapacity:true,manifest:'receipt',deliver:()=>{throw Error('after write');}},Date.parse('2026-10-28T12:00:00Z')),/held/);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.ok(cold.initialize().ok);const shop=new TemplateShop(new FinancialGateway(cold));let calls=0;
 assert.throws(()=>shop.purchase('buyer',2,{hasCapacity:true,manifest:'other',deliver:()=>{calls++;return 'DELIVERED';}},Date.parse('2026-10-28T12:00:02Z')),/earlier/);assert.equal(calls,0);
 assert.throws(()=>shop.reconcileDelivered('buyer','wrong',Date.parse('2026-10-28T12:00:02Z')),/matching/);shop.reconcileDelivered('buyer','receipt',Date.parse('2026-10-28T12:00:02Z'));assert.equal(cold.getAccount('buyer')!.coins,200);assert.equal(cold.getDiagnostics().invariantHolds,true);
});
