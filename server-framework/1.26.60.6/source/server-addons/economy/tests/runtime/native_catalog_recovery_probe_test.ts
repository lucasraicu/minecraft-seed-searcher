import {test} from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore native-shaped runner fixture
import {world,Container,BlockPermutation,mockControl} from '@minecraft/server';
import {fixture} from './bank_setup_fixture.js';
import {finishBankSetup} from '../../src/runtime/bank_setup.js';
import {qualifyCatalogRecovery,verifyStoppedCatalogRecovery} from '../../../../reviews/competitive-survival-2026-10-28/catalog_recovery_service.js';
test('the exact future native recovery probe exercises capacity changes after durable TAKE_INTENT and fences a lost actual transfer reply',async()=>{
 mockControl.reset();const f=fixture();await finishBankSetup(f.state,f.port);
 const players=['native_seller','native_buyer'].map(id=>{
  const props=new Map<string,unknown>([['bedrock_econ:account_id',id]]),container=new Container(36),player:any={id,isValid:true,dimension:f.dim,location:{x:105,y:71,z:116},getComponent:()=>({container}),getDynamicProperty:(key:string)=>props.get(key)};
  container.moveItem=(from:number,to:number,target:any)=>{const item=container.getItem(from);assert.ok(item);assert.equal(target.getItem(to),undefined);target.setItem(to,item);container.setItem(from,undefined);};
  world.setDynamicProperty(`bedrock_econ:account_binding:${id}`,id);world.setDynamicProperty(`bedrock_econ:player_binding:${id}`,id);return player;
 });
 world.getAllPlayers=()=>players;const point={x:140,y:90,z:120},block=f.at(point);block.setPermutation(BlockPermutation.resolve('minecraft:chest',{facing_direction:2}));
 const platform:any={bank:{getState:()=>f.state},account:(player:any)=>player.id},receipt:any={checks:{}};
 const ids=f.services.registry()!.columns.slice(3,5).map(column=>column.stallId) as [string,string];
 await qualifyCatalogRecovery(platform,players[0],players[1],ids,{container:block.container,dimension:f.dim.id,...point},receipt);
 assert.equal(receipt.checks.nativeCatalogPartialDeliveryRecovery,true);assert.equal(receipt.catalogReplyLossInjected,true);
 assert.equal(receipt.catalogRecoveryCheckpoint.cases[0].pending,19);assert.equal(receipt.catalogRecoveryCheckpoint.cases[1].pending,0);
 verifyStoppedCatalogRecovery(platform,receipt);assert.equal(receipt.checks.nativeCatalogStoppedReplay,true);
 // Calling this helper offline verifies its recovery assertions and fixtures;
 // it is deliberately not evidence of an actual BDS stopped process restore.
 const arrow=block.container.getItem(0);arrow.amount--;block.container.setItem(0,arrow);
 assert.throws(()=>verifyStoppedCatalogRecovery(platform,receipt),/witness lost or changed/);
});
