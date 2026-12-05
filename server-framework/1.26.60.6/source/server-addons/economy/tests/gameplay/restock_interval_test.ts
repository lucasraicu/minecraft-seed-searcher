import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {AutomaticRestock,type RestockCustodyPort,type RestockTemplate} from '../../src/core/restock_engine.js';
import {runRestockCycle} from '../../src/runtime/platform.js';
import {MockStoragePort,MockEscrowPort,MockInventoryPort,type MockItemStack} from '../core/mock_ports.js';

test('restock interval reuses a stable shortlist and never treats a queued observation as custody authority',()=>{
  const engine=new EconomyEngine<MockItemStack>(new MockStoragePort(),new MockEscrowPort(),new MockInventoryPort(),{storageBackend:'cow'});
  assert.equal(engine.initialize().ok,true);
  const gateway=new FinancialGateway(engine);
  const service=new AutomaticRestock(gateway,{} as RestockCustodyPort<MockItemStack>);
  const ids=Array.from({length:4},(_,i)=>`restock:template:test:${i}`);
  const buffers=Array.from({length:40},(_,i)=>`restock:buffer:test:${i}`);
  gateway.transact({issuer:'test:restock-observation',sequence:1,body:{},now:100},draft=>{
    for(const [i,id] of ids.entries())draft.state(id,{
      id,owner:'owner',stallId:'stall',currentLotId:`lot${i}`,identity:'exact-test-item',ordinary:true,
      count:1,priceCoins:10,preview:{typeId:'minecraft:iron_ingot',amount:1},revision:1,generation:0,
      enabled:true,status:'READY',completedRestockedSales:0,countedLotRestocks:0,lastCountedCompletionSequence:0,
    } satisfies RestockTemplate);
    for(const [i,id] of buffers.entries())draft.state(id,{
      key:id,owner:'owner',stallId:'stall',identity:'exact-test-item',fingerprint:`known${i}`,
      count:0,ordinary:true,status:'CONSUMED',
    });
    draft.state('restock:index',{ids});
    draft.state('restock:buffers',{ids:buffers});
    return {inserted:true};
  });
  service.recordCompletedSales=()=>{};
  for(const i of ids.keys())engine.getLedger().lots.set(`lot${i}`,{status:'SOLD'} as any);
  const read=gateway.read.bind(gateway);
  let scans=0, refinements=0;
  gateway.read=((key:string)=>{
    if(key.startsWith('restock:buffer:'))scans++;
    return read(key);
  }) as typeof gateway.read;
  service.refill=()=>{refinements++;throw Error('A consumed row is never an eligible restock');};
  const deps={bank:{isMaintenance:()=>false},services:{gateway},engine,restock:service,
    shelfDisplays:{isMoving:()=>false},cursor:0,now:()=>101,onError:(_scope:string,error:unknown)=>{throw error;}};
  assert.equal(runRestockCycle(deps as unknown as Parameters<typeof runRestockCycle>[0]),4);
  assert.equal(scans,40);
  assert.equal(refinements,0);
});
