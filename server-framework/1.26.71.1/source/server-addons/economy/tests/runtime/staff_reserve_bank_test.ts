import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore shared native-shaped test fixture
import {system,mockControl,ItemStack} from '@minecraft/server';
import {fixture} from './bank_setup_fixture.js';
import {finishBankSetup} from '../../src/runtime/bank_setup.js';
import {inspectStaffReserveSite,prepareStaffReserveChest,createStaffReserveService} from '../../src/runtime/staff_reserve_bank.js';
import {requestBankProtection} from '../../src/runtime/bank_protection_bridge.js';
import {BANK_LAYOUT} from '../../src/runtime/layout.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
beforeEach(()=>mockControl.reset());
async function prepared(){
  const f=fixture();await finishBankSetup(f.state,f.port);f.engine.getOrCreateAccount('operator','Operator');
  f.dim.getEntities=()=>[];
  const point={x:117,y:77,z:120};
  for(const p of [point,{...point,x:point.x+1},{...point,x:point.x-1},{...point,z:point.z+1},{...point,z:point.z-1}])f.at({...p,y:p.y-1}).typeId='minecraft:stone';
  const platform:any={engine:f.engine,bank:{getState:()=>f.state,isMaintenance:()=>true},isNativeStaffReserveQualified:()=>true};
  requestBankProtection(f.state,false,BANK_LAYOUT);
  const packet=JSON.parse((system as any).sentScriptEvents.findLast((e:any)=>e.id==='economy:bank_protection').message);
  const ack=(addon:string,ready=true)=>mockControl.scriptEvent({id:'economy:bank_protection_ack',sourceType:'Server',sourceEntity:undefined,sourceBlock:undefined,
    message:JSON.stringify({version:1,addon,ready,zoneId:packet.zoneId,fixtureHash:packet.fixtureHash})});
  ack('landclaim');ack('grave');return {...f,get writes(){return f.writes;},point,platform,ack,gateway:new FinancialGateway(f.engine)};
}
test('one reviewed empty air cell becomes a verified27slot staff source without touching160customer chest blocks',async()=>{
  const f=await prepared(),writes=f.writes,source=await prepareStaffReserveChest(f.platform,f.gateway,'operator',f.point,()=>{});
  assert.equal(f.writes,writes+1);assert.equal(f.at(f.point).container.size,27);assert.equal(f.at(f.first).container.size,54);
  const reserve=createStaffReserveService(f.platform,f.gateway);reserve.configure('operator',source,0,Date.now(),()=>{});
  f.at(f.point).container.setItem(0,new ItemStack('minecraft:diamond',7));const refill=reserve.tick(Date.now());
  assert.equal(refill.diamonds,7);assert.equal(refill.freeCoins,70);assert.equal(f.at(f.point).container.emptySlotsCount,27);
  assert.equal(f.engine.getLedger().reserveDiamonds,7);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('staff site rejects customer storage, nonempty existing chests, extraction carts and revoked protection',async()=>{
  const f=await prepared(),writes=f.writes;
  assert.throws(()=>inspectStaffReserveSite(f.platform,f.first),/customer storage/);assert.equal(f.writes,writes);
  await prepareStaffReserveChest(f.platform,f.gateway,'operator',f.point,()=>{});f.at(f.point).container.setItem(0,new ItemStack('minecraft:diamond',1));
  await assert.rejects(prepareStaffReserveChest(f.platform,f.gateway,'operator',f.point,()=>{}),/empty staff chest first/);
  f.dim.getEntities=()=>[{typeId:'minecraft:hopper_minecart'}];assert.throws(()=>inspectStaffReserveSite(f.platform,f.point),/extraction carts/);
  f.dim.getEntities=()=>[];f.ack('landclaim',false);assert.throws(()=>inspectStaffReserveSite(f.platform,f.point),/protection/);
});
test('permission loss or a one-block placement failure leaves a durable hold and never repeats native construction',async()=>{
  const f=await prepared(),writes=f.writes;
  await assert.rejects(prepareStaffReserveChest(f.platform,f.gateway,'operator',f.point,()=>{throw Error('not OP');}),/not OP/);assert.equal(f.writes,writes);
  f.failWrite(writes+1);await assert.rejects(prepareStaffReserveChest(f.platform,f.gateway,'operator',f.point,()=>{}),/INJECTED_BLOCK_FAILURE/);
  f.failWrite(0);await assert.rejects(prepareStaffReserveChest(f.platform,f.gateway,'operator',f.point,()=>{}),/uncertain/);
  assert.equal(f.writes,writes+1);assert.equal(f.gateway.read<any>('royal:staff_chest_site').phase,'INTENT');assert.equal(f.engine.getLedger().reserveDiamonds,0);
});
test('source identity is derived from the current bank, not fields smuggled through a wider config object',async()=>{
  const f=await prepared();await prepareStaffReserveChest(f.platform,f.gateway,'operator',f.point,()=>{});
  const injected={...f.point,sourceId:'staff:other',dimension:'minecraft:nether'},actual=inspectStaffReserveSite(f.platform,injected);
  assert.notEqual(actual.source.sourceId,injected.sourceId);assert.equal(actual.source.dimension,'minecraft:overworld');
});
