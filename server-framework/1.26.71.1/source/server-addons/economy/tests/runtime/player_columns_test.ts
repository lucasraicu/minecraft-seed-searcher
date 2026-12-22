import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
// The runtime runner injects this exact shared module for the production imports.
// @ts-ignore test-only fixture exports
import {world,mockControl} from '@minecraft/server';
import {NativeColumnWitness,linkPlacedColumnUnit,readColumnSetup} from '../../src/runtime/player_columns.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {PlayerServices} from '../../src/core/player_services.js';
import {MockStoragePort,MockEscrowPort,MockInventoryPort} from '../core/mock_ports.js';
import type {ColumnUnitRole} from '../../src/core/player_storage_columns.js';
import type {ColumnUnitSpec} from '../../src/core/player_storage_columns.js';
const dimension='minecraft:overworld';
const bank={cx:16,cz:16,dimension,origin:{x:0,y:60,z:0},bounds:{min:{x:0,y:60,z:0},max:{x:33,y:90,z:37}}};
beforeEach(()=>mockControl.reset());
function pair(unitId='unit_a',z=5,shared=true,x=5,y=70,role:ColumnUnitRole='market1'){
 const unit:ColumnUnitSpec={unitId,role,facing:2,a:{x,y,z},b:{x:x+1,y,z}};
 const slots:Array<any>=Array(54).fill(undefined),other:Array<any>=shared?slots:Array(54).fill(undefined);
 const handle=(items:Array<any>)=>({size:54,get emptySlotsCount(){return items.filter(i=>i===undefined).length;},getItem:(slot:number)=>items[slot],setItem:(slot:number,item:any)=>{items[slot]=item;}});
 const a=handle(slots),b=handle(other),dim=world.getDimension(dimension) as any;
 for(const p of [unit.a,unit.b]){
  for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]])dim.blocks.set(`${p.x+dx},${p.y},${p.z+dz}`,{typeId:'minecraft:air',isAir:true});
  dim.blocks.set(`${p.x},${p.y+1},${p.z}`,{typeId:'minecraft:air',isAir:true});
 }
 for(const [p,c] of [[unit.a,a],[unit.b,b]] as const)dim.blocks.set(`${p.x},${p.y},${p.z}`,{typeId:'minecraft:chest',permutation:{getState:()=>2},getComponent:()=>({container:c})});
 return {unit,a,b,slots};
}
test('pairing proves both native handles and removes the marker before saving READY',()=>{
 const {unit,slots}=pair(),witness=new NativeColumnWitness();
 assert.equal(witness.queryUnitWitness(dimension,unit).halvesMatched,false);
 witness.commission(dimension,unit);
 assert.equal(witness.queryUnitWitness(dimension,unit).halvesMatched,true);
 assert.equal(slots.filter(Boolean).length,0);
 witness.commission(dimension,unit); // same receipt is idempotent
});
test('unrelated54slot containers never qualify and interrupted pairing is not retried',()=>{
 const {unit,a}=pair('mismatch',5,false),witness=new NativeColumnWitness();
 assert.throws(()=>witness.commission(dimension,unit),/same inventory/);
 a.setItem(0,undefined);
 assert.throws(()=>witness.commission(dimension,unit),/interrupted/);
 assert.equal(witness.queryUnitWitness(dimension,unit).halvesMatched,false);
});
test('partial manual registration survives reload and rejects duplicate roles without touching items',()=>{
 const {unit,slots}=pair(),witness=new NativeColumnWitness();
 const registry=linkPlacedColumnUnit(bank,'stall_1','column_1',unit,witness);
 assert.equal(registry.phase,'BUILDING');assert.equal(registry.columns[0].units.length,1);
 assert.equal(readColumnSetup(bank).columns[0].units[0].unitId,unit.unitId);
 assert.throws(()=>linkPlacedColumnUnit(bank,'stall_1','column_1',unit,witness),/already linked/);
 assert.equal(slots.filter(Boolean).length,0);
});
test('occupied chests are rejected before any pairing intent or marker write',()=>{
 const {unit,a}=pair(),witness=new NativeColumnWitness();a.setItem(3,{typeId:'minecraft:diamond'});
 assert.throws(()=>witness.commission(dimension,unit),/Empty/);
 assert.equal(world.getDynamicProperty(`economy:column_pair:${unit.unitId}`),undefined);
 assert.equal(a.getItem(3).typeId,'minecraft:diamond');
});

test('all80 simulated native chest pairs register as20exclusive columns and survive financial cold reload',()=>{
 const witness=new NativeColumnWitness(),roles:ColumnUnitRole[]=['market1','market2','market3','job'];
 let registry=readColumnSetup(bank);
 for(let i=0;i<20;i++)for(let j=0;j<4;j++){
  const {unit}=pair(`unit_${i}_${j}`,3+Math.floor(i/5)*7,true,2+i%5*6,69+j*3,roles[j]);
  registry=linkPlacedColumnUnit(bank,`stall_${i}`,`column_${i}`,unit,witness);
 }
 assert.equal(registry.phase,'READY');assert.equal(registry.columns.length,20);
 const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort();
 const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
 for(const id of ['alice','bob']){engine.getOrCreateAccount(id,id);assert.equal(engine.activateBankCard(id).ok,true);}
 const gateway=new FinancialGateway(engine),services=new PlayerServices(gateway,witness);
 services.register(registry,'operator',1,1000);
 const a=services.enable('alice','REQUESTS',1,1000),b=services.enable('bob','REQUESTS',1,1000);
 assert.notEqual(a.columnId,b.columnId);assert.equal(services.column('alice').units.filter(u=>u.role==='job').length,1);
 const cold=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 const reloaded=new PlayerServices(new FinancialGateway(cold),new NativeColumnWitness());
 assert.equal(reloaded.binding('alice')!.columnId,a.columnId);assert.equal(reloaded.binding('bob')!.columnId,b.columnId);
 assert.equal(reloaded.registry()!.columns.length,20);
});
