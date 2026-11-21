// Disposable qualification only; never part of the shipped entrypoint.
import {world,system,ItemStack} from '@minecraft/server';
import {BANK_LAYOUT} from '../../src/runtime/layout.js';
import {beginStorageConstruction,finishStorageConstruction,readStorageRegistry,pairContainer,storageReady} from '../../src/runtime/bank_storage.js';
const wait=(ticks:number)=>new Promise<void>(resolve=>system.runTimeout(resolve,ticks));
world.afterEvents.worldLoad.subscribe(()=>system.runTimeout(async()=>{
 const result:any={probe:'bank-empty-layout-v1',pairs:[],errors:[],legacyAck:undefined};
 const dimension=world.getDimension('overworld'),origin={x:4096,y:250,z:4096};
 const state={cx:4112,cz:4114,origin,dimension:'minecraft:overworld',bounds:{min:{x:4094,y:244,z:4094},max:{x:4130,y:283,z:4134}}};
 const area='bank_layout_probe';
 try {
  await world.tickingAreaManager.createTickingArea(area,{dimension,from:{x:4080,y:240,z:4080},to:{x:4143,y:290,z:4159}});
  const structure=world.structureManager.get(BANK_LAYOUT.name);if(!structure)throw new Error('Fresh template absent');
  result.structure={id:BANK_LAYOUT.name,size:structure.size};
  world.structureManager.place(structure,dimension,origin);await wait(5);
  for(const anchor of BANK_LAYOUT.registrationAnchors??[])if(dimension.getBlock({x:origin.x+anchor.x,y:origin.y+anchor.y,z:origin.z+anchor.z})?.typeId!==anchor.typeId)throw new Error('Structure anchor mismatch');
  beginStorageConstruction(state,BANK_LAYOUT.storagePairs!);await wait(5);finishStorageConstruction(state);
  const registry=readStorageRegistry(state,BANK_LAYOUT.storagePairs)!;
  for(const unit of registry.units){
   const container=pairContainer(registry,unit);
   if(container.emptySlotsCount!==54)throw new Error('Fresh pair not empty');
   const stack=new ItemStack('minecraft:paper',1);stack.nameTag=unit.unitId;
   container.setItem(53,stack);
   const other=dimension.getBlock({x:origin.x+unit.b.x,y:origin.y+unit.b.y,z:origin.z+unit.b.z})!.getComponent('inventory')!.container!;
   if(other.getItem(53)?.nameTag!==unit.unitId)throw new Error('Pair alias failed '+unit.unitId);
   result.pairs.push({unitId:unit.unitId,size:container.size,lastSlotAlias:true});container.setItem(53,undefined);
  }
  system.afterEvents.scriptEventReceive.subscribe(event=>{if(event.id==='bankprobe:legacy_ack')result.legacyAck={sourceType:event.sourceType,sourceEntity:!!event.sourceEntity,sourceBlock:!!event.sourceBlock,message:event.message};});
  system.sendScriptEvent('bankprobe:legacy_request','probe');await wait(10);
  result.ready=storageReady(state,BANK_LAYOUT.storagePairs);
  result.passed=result.ready && result.pairs.length===60 && result.legacyAck?.sourceType==='Server' && !result.legacyAck.sourceEntity && !result.legacyAck.sourceBlock;
 }catch(error){result.errors.push(String(error));result.passed=false;}
 finally{try{world.tickingAreaManager.removeTickingArea(area);}catch{}console.warn('[ECONOMY_RECEIPT] '+JSON.stringify(result));}
},20));
