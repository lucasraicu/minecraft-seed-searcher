import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore shared runner fixture
import {world,mockControl,Container,ItemStack,BlockPermutation} from '@minecraft/server';
import {BANK_SETUP_BAYS,BANK_SETUP_TEMPLATE_SHA256} from '../../src/runtime/bank_setup_layout.js';
import {previewFinishBankSetup,finishBankSetup} from '../../src/runtime/bank_setup.js';
import {NativeColumnWitness,readColumnSetup,linkPlacedColumnUnit} from '../../src/runtime/player_columns.js';
import {readStorageRegistry,storageReady,registerColumnMarketStorage} from '../../src/runtime/bank_storage.js';
import {computeChecksum} from '../../src/core/storage.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {PlayerServices} from '../../src/core/player_services.js';
import {MockStoragePort,MockEscrowPort,MockInventoryPort} from '../core/mock_ports.js';
const JOURNAL='economy:finish_bank_setup';
beforeEach(()=>mockControl.reset());
import {fixture} from './bank_setup_fixture.js';

test('all160pairs publish one exact120+40mapping; completed setup reopens without moving occupied customer stock',async()=>{
 const f=fixture();assert.equal(previewFinishBankSetup(f.state).pairs,160);assert.equal(f.writes,0);
 const registry=await finishBankSetup(f.state,f.port);
 assert.equal(registry.phase,'READY');assert.equal(registry.columns.length,40);assert.equal(f.writes,320);
 assert.equal(readStorageRegistry(f.state)!.units.length,120);assert.equal(storageReady(f.state),true);
 assert.equal(f.services.registry()!.columns.flatMap(c=>c.units.filter(u=>u.role==='job')).length,40);
 f.at(f.first).container.setItem(0,new ItemStack('minecraft:diamond',7));
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 const restored=new PlayerServices(new FinancialGateway(cold),new NativeColumnWitness());
 const result=await finishBankSetup(f.state,{...f.port,publishServices:()=>{throw Error('Do not republish occupied storage');},verifyServices:r=>JSON.stringify(restored.registry())===JSON.stringify(r)});
 assert.deepEqual(result,registry);assert.equal(f.writes,320);assert.equal(f.at(f.first).container.getItem(0).amount,7);assert.equal(cold.getDiagnostics().invariantHolds,true);
});
test('an occupied legacy20bay setup extends to40without touching its80verified pairs, owner, paid tier or request goods',async()=>{
 const f=fixture(),witness=new NativeColumnWitness();
 for(const bay of BANK_SETUP_BAYS.slice(0,20))for(const unit of bay.units){
  const absolute=(p:{x:number;y:number;z:number})=>({x:p.x+f.state.origin.x,y:p.y+f.state.origin.y,z:p.z+f.state.origin.z}),real={...unit,a:absolute(unit.a),b:absolute(unit.b)};
  for(const point of [real.a,real.b])f.at(point).setPermutation(BlockPermutation.resolve('minecraft:chest',{facing_direction:unit.facing}));
  linkPlacedColumnUnit(f.state,bay.stallId,`column_${bay.bayNumber}`,real,witness);
 }
 const original=readColumnSetup(f.state);assert.equal(original.columns.length,20);assert.equal(original.phase,'READY');registerColumnMarketStorage(f.state,original);f.port.publishServices(original);
 f.inventory.getOrCreateInventory('alice').diamonds=10;assert.equal(f.engine.deposit('alice',10).ok,true);assert.equal(f.engine.activateBankCard('alice').ok,true);
 const now=Date.UTC(2026,9,26),assigned=f.services.enable('alice','REQUESTS',1,now);f.services.enable('alice','MARKET',2,now+1,{stallId:assigned.stallId,displayName:'Alice',location:{dimension:f.state.dimension,x:104,y:71,z:116}});
 const before=f.services.binding('alice')!,coins=f.engine.getAccount('alice')!.coins,market=original.columns[0].units[0],job=original.columns[0].units[3];
 f.at(market.a).container.setItem(0,new ItemStack('minecraft:diamond',7));const shield=new ItemStack('minecraft:shield',1);shield.nameTag='Old request cargo';shield.getComponent('minecraft:durability')!.damage=7;f.at(job.a).container.setItem(0,shield);
 world.setDynamicProperty(JOURNAL,JSON.stringify({version:1,signature:computeChecksum(JSON.stringify({state:f.state,template:BANK_SETUP_TEMPLATE_SHA256,bays:BANK_SETUP_BAYS.slice(0,20)})),phase:'STORAGE_READY',pairs:original.columns.flatMap(column=>column.units.map(unit=>({id:unit.unitId,phase:'LINKED'})))}));
 assert.equal(previewFinishBankSetup(f.state).verifiedPairs,80);const result=await finishBankSetup(f.state,f.port);
 assert.equal(result.columns.length,40);assert.equal(f.writes,320,'Only the80newpairs are placed after the old80');assert.deepEqual(result.columns.slice(0,20),original.columns);
 assert.equal(f.at(market.a).container.getItem(0).amount,7);assert.equal(f.at(job.a).container.getItem(0).nameTag,'Old request cargo');assert.equal(f.at(job.a).container.getItem(0).getComponent('minecraft:durability').damage,7);
 assert.deepEqual(f.services.binding('alice'),before);assert.equal(f.engine.getAccount('alice')!.coins,coins);assert.equal(f.services.registry()!.capacity,40);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('occupied target anywhere and unloaded gaps fail before journal or first block write',async()=>{
 const f=fixture(),last=BANK_SETUP_BAYS[39].units[3].b,p={x:f.state.origin.x+last.x,y:f.state.origin.y+last.y,z:f.state.origin.z+last.z};
 f.at(p).typeId='minecraft:barrel';assert.throws(()=>previewFinishBankSetup(f.state),/occupied/);
 await assert.rejects(finishBankSetup(f.state,f.port),/occupied/);assert.equal(f.writes,0);assert.equal(world.getDynamicProperty(JOURNAL),undefined);
 f.at(p).typeId='minecraft:air';f.unloaded.add(`${p.x+1},${p.y},${p.z}`);
 await assert.rejects(finishBankSetup(f.state,f.port),/loaded|gap/);assert.equal(f.writes,0);
});
test('interrupted half-pair writes remain held and are never silently completed or adopted',async()=>{
 const f=fixture();f.failWrite(2);await assert.rejects(finishBankSetup(f.state,f.port),/INJECTED_BLOCK_FAILURE/);
 assert.equal(JSON.parse(String(world.getDynamicProperty(JOURNAL))).pairs[0].phase,'INTENT');
 assert.equal(f.writes,2);f.failWrite(0);
 await assert.rejects(finishBankSetup(f.state,f.port),/Inspect/);assert.equal(f.writes,2);
 assert.equal(f.services.registry(),undefined);
});
test('operator/session revocation after a verified pair stops the next write and safe resume reuses that pair',async()=>{
 const f=fixture();f.port.progress=(done:number)=>{if(done===1)f.revoke();};
 await assert.rejects(finishBankSetup(f.state,f.port),/changed/);assert.equal(f.writes,2);
 assert.equal(readColumnSetup(f.state).columns[0].units.length,1);assert.equal(f.services.registry(),undefined);
 f.authorize();f.port.progress=()=>{};await finishBankSetup(f.state,f.port);assert.equal(f.writes,320);
});
test('publication failure resumes with no duplicated containers, pairing markers or money',async()=>{
 const f=fixture();await assert.rejects(finishBankSetup(f.state,{...f.port,publishServices:()=>{throw Error('INJECTED_PUBLICATION_FAILURE');}}),/PUBLICATION/);
 assert.equal(f.writes,320);assert.equal(JSON.parse(String(world.getDynamicProperty(JOURNAL))).phase,'BUILDING');
 await finishBankSetup(f.state,f.port);assert.equal(f.writes,320);
 for(const column of readColumnSetup(f.state).columns)for(const unit of column.units)assert.equal(f.at(unit.a).container.emptySlotsCount,54);
 assert.equal(f.engine.getLedger().reserveDiamonds,0);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('changed template and unrelated manual registries cannot be adopted through automatic setup',async()=>{
 const f=fixture();await assert.rejects(finishBankSetup({...f.state,structureHash:'older-template'},f.port),/current bank/);assert.equal(f.writes,0);
 const pending=readColumnSetup(f.state);pending.columns.push({columnId:'manual',stallId:'manual',units:[]} as never);
 world.setDynamicProperty('economy:column_setup',JSON.stringify(pending));
 await assert.rejects(finishBankSetup(f.state,f.port),/manual/);assert.equal(f.writes,0);
});
