import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,createMockPlatform,MockPlayer,TextPrimitive,PlayerPermissionLevel} from './mock_minecraft.js';
import {BankBayLabelController} from '../../src/gameplay/bank_bay_labels.js';
import {BANK_SETUP_BAYS,BANK_SETUP_TEMPLATE_SHA256} from '../../src/runtime/bank_setup_layout.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {PlayerServices} from '../../src/core/player_services.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from '../core/mock_ports.js';
import type {ColumnRegistry} from '../../src/core/player_storage_columns.js';
test('bay labels use persisted request-first ownership/offline names, update after rename and clear without touching goods',()=>{
 const {platform}=createMockPlatform(),p=new MockPlayer('bay-viewer','Viewer');
 const engine=new EconomyEngine(new MockStoragePort(),new MockEscrowPort(),new MockInventoryPort(),{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
 const gateway=new FinancialGateway(engine),services=new PlayerServices(gateway,{queryUnitWitness:(_dimension,unit)=>({unitId:unit.unitId,loaded:true,size:54,halvesMatched:true,emptySlotsCount:54})});
 platform.engine=engine as any;platform.services=services;
 const origin={x:0,y:60,z:0};platform.bank.state={...platform.bank.state,origin,bounds:{min:{x:0,y:56,z:0},max:{x:34,y:92,z:36}},structureHash:BANK_SETUP_TEMPLATE_SHA256};p.location={x:17,y:67,z:18};p.playerPermissionLevel=PlayerPermissionLevel.Operator;
 const absolute=(p:{x:number;y:number;z:number})=>({x:origin.x+p.x,y:origin.y+p.y,z:origin.z+p.z});
 const registry:ColumnRegistry={version:1,capacity:40,bankId:'bay_labels',dimension:'minecraft:overworld',revision:1,phase:'READY',columns:BANK_SETUP_BAYS.map(b=>({columnId:`column_${b.bayNumber}`,stallId:b.stallId,units:b.units.map(u=>({...u,a:absolute(u.a),b:absolute(u.b)}))}))};
 services.register(registry,'operator',1,1000);
 engine.getOrCreateAccount('offline_owner','§cOffline owner');assert.equal(engine.activateBankCard('offline_owner').ok,true);services.enable('offline_owner','REQUESTS',1,1000);
 const shapes:TextPrimitive[]=[],get=(world as any).getDimension,manager=(world as any).primitiveShapesManager;
 let loaded=true;
 (world as any).getDimension=()=>({id:'minecraft:overworld',getBlock:()=>loaded?{typeId:'minecraft:chest'}:undefined});
 (world as any).primitiveShapesManager={addText:(s:TextPrimitive)=>shapes.push(s)};
 const controller=new BankBayLabelController();
 try{
  controller.refresh(platform,[p as any]);controller.refresh(platform,[p as any]);assert.equal(shapes.length,200);
  assert(shapes.filter(s=>!s.removed).every(s=>s.defaultVisibleToAll===false&&s.visibleTo.length===1));
  assert(shapes.some(s=>s.text==='Stall 01\nOffline owner'));assert(shapes.some(s=>s.text==='Stall 02\nUnassigned'));
  assert.equal(engine.updateDisplayName('offline_owner','Renamed owner').ok,true);controller.refresh(platform,[p as any]);assert(shapes.some(s=>s.text==='Stall 01\nRenamed owner'));assert.equal(shapes.length,200);
  assert.equal(engine.getLedger().stalls.size,0,'Request ownership does not invent a paid market stall');
  assert.equal(services.binding('offline_owner')!.columnId,'column_1');assert.equal(engine.getDiagnostics().invariantHolds,true);
  p.playerPermissionLevel=PlayerPermissionLevel.Member;controller.refresh(platform,[p as any]);assert(shapes.every(s=>s.removed),'permission loss removes staff labels');
  p.playerPermissionLevel=PlayerPermissionLevel.Operator;controller.refresh(platform,[p as any]);assert.equal(shapes.length,400);
  loaded=false;controller.refresh(platform,[p as any]);assert(shapes.every(s=>s.removed));
  loaded=true;controller.refresh(platform,[p as any]);assert.equal(shapes.length,600);
  controller.refresh(platform,[]);assert(shapes.every(s=>s.removed));
 }finally{controller.clear();(world as any).getDimension=get;(world as any).primitiveShapesManager=manager;}
});
