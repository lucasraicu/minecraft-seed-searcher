import {world,system,GameMode} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {createBankRuntime} from '../../server-addons/economy/src/runtime/bank.js';
import {updateBankPresentation} from '../../server-addons/economy/src/runtime/bank_presentation.js';
import {requestBankProtection} from '../../server-addons/economy/src/runtime/bank_protection_bridge.js';
import {BankWallScreenController} from '../../server-addons/economy/src/gameplay/bank_wall_screens.js';
import {EconomyEngine} from '../../server-addons/economy/src/core/engine.js';
import {WorldStoragePort} from '../../server-addons/economy/src/runtime/storage.js';
import {MinecraftInventory} from '../../server-addons/economy/src/runtime/inventory.js';
const wait=(ticks:number)=>new Promise<void>(r=>system.runTimeout(r,ticks));
const assert=(value:unknown,message:string)=>{if(!value)throw Error(message);};
system.run(async()=>{
 const receipt:any={probe:'bank-wall-screens-v1',status:'FAIL',checks:{},errors:[],clientRenderingQualified:false};let player:any,controller:any;
 try{
  const dimension=world.getDimension('minecraft:overworld'),origin={x:10,y:80,z:10};
  await world.tickingAreaManager.createTickingArea('wall_screens',{dimension,from:{x:0,y:64,z:0},to:{x:63,y:127,z:63}});await wait(3);
  world.structureManager.place('migration:bank_before',dimension,origin,{includeEntities:false});
  const previous={cx:26,cz:28,origin,dimension:dimension.id,structureHash:'66b94034a582b124c6fd75f362f86b37d46251872d95e892b387a78b9edb44e2',bounds:{min:{x:8,y:74,z:8},max:{x:44,y:113,z:48}}};
  world.setDynamicProperty('bedrock_econ:bank_state',JSON.stringify(previous));world.setDynamicProperty('bedrock_econ:maintenance_mode',true);
  const state=updateBankPresentation(previous,BANK_LAYOUT.structureHash,dimension),runtime=createBankRuntime(BANK_LAYOUT);
  assert(BANK_LAYOUT.terminals.length===112,'Expected112screen cells');
  for(const cell of BANK_LAYOUT.terminals){const block=dimension.getBlock({x:origin.x+cell.x,y:origin.y+cell.y,z:origin.z+cell.z});assert(block?.typeId===cell.typeId&&runtime.isTerminal(block),'Every actual screen cell is interactive');}
  assert(!runtime.isTerminal(dimension.getBlock({x:0,y:80,z:0})),'Unregistered surface rejected');
  receipt.checks.actualScreenAsset112Cells=true;
  updateBankPresentation(state,BANK_LAYOUT.structureHash,dimension);runtime.refreshDisplays();assert(dimension.getEntities({type:'economy:teller'}).length===5,'Five tellers preserved');
  let claimReady=false;system.afterEvents.scriptEventReceive.subscribe(event=>{if(event.id==='economy:bank_protection_ack'){const data=JSON.parse(event.message);if(data.addon==='landclaim'&&data.ready)claimReady=true;}});
  requestBankProtection(state,true,BANK_LAYOUT);await wait(8);assert(claimReady,'Actual Land Claim bridge accepts112exactscreenfixtures');
  receipt.checks.screenMigrationAndReload=true;
  player=gameTest.spawnSimulatedPlayer({dimension,x:26,y:81,z:30},'ScreensViewer',GameMode.Creative);await wait(2);
  const engine=new EconomyEngine(new WorldStoragePort(),{} as any,new MinecraftInventory(),{storageBackend:'cow'});assert(engine.initialize().ok,'Screen engine initializes');
  const platform:any={engine,bank:runtime,account:()=>{throw Error('Read-only screen cannot create account');}};
  controller=new BankWallScreenController();controller.refresh(platform,[player]);controller.refresh(platform,[player]);
  const shapes:any[]=world.primitiveShapesManager.getShapes() as any;assert(shapes.length===3,'Exactly3nativewalltexts');
  for(const shape of shapes)assert(shape.useRotation&&shape.depthTest&&!shape.textBackfaceVisible&&shape.scale>0,'Nativewallfixedshapeproperties');
  receipt.observed=shapes.map(s=>({text:s.text,rotation:s.rotation,scale:s.scale,location:s.location}));
  controller.clear();assert(world.primitiveShapesManager.getShapes().length===0,'Owned shapes removed');
  controller.refresh(platform,[player]);assert(world.primitiveShapesManager.getShapes().length===3,'Reloadreconciles3shapes');
  receipt.checks.nativeWallFixedPrimitives=true;receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{try{controller?.clear();player?.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
