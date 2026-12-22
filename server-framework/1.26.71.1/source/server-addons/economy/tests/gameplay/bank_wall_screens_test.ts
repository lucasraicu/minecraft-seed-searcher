import {test} from 'node:test';import assert from 'node:assert/strict';
import {world,createMockPlatform,MockPlayer,TextPrimitive} from './mock_minecraft.js';
import {BankWallScreenController,wallScreenText} from '../../src/gameplay/bank_wall_screens.js';
import {BANK_LAYOUT} from '../../src/runtime/layout.js';
test('three owned wall-fixed screens reconcile without duplication, update real summaries and remove on leaving',()=>{
 const {platform}=createMockPlatform(),p=new MockPlayer('screens-viewer','Viewer');
 const get=(world as any).getDimension,manager=(world as any).primitiveShapesManager;
 const shapes:TextPrimitive[]=[];
 (world as any).getDimension=()=>({id:'minecraft:overworld'});(world as any).primitiveShapesManager={addText:(s:TextPrimitive)=>shapes.push(s)};
 platform.bank.state={...platform.bank.state,structureHash:BANK_LAYOUT.structureHash};p.location={x:0,y:65,z:0};
 const controller=new BankWallScreenController();
 try{
  const text=wallScreenText(platform);assert.match(text.market,/0 active listings/);assert.match(text.requests,/0 town requests/);
  controller.refresh(platform,[p as any]);controller.refresh(platform,[p as any]);assert.equal(shapes.length,3);
  for(const s of shapes){assert.equal(s.useRotation,true);assert.equal(s.depthTest,true);assert.equal(s.textBackfaceVisible,false);assert(s.rotation);assert.deepEqual(s.visibleTo,[p]);assert.equal(s.color.alpha,1);}
  const writes:string[]=[];
  for(const shape of shapes)shape.setText=text=>{writes.push(text);shape.text=text;};
  platform.engine.getLedger().lots.set('new-listing',{status:'ACTIVE',itemPreview:{typeId:'minecraft:stone'},priceCoins:2} as any);
  const other=new MockPlayer('screens-viewer-2','Other');other.location={...p.location};
  controller.refresh(platform,[p as any, other as any]);controller.refresh(platform,[other as any]);
  assert.equal(writes.length,1);assert.match(writes[0],/MARKET DIRECTORY/);
  assert.ok(shapes.every(shape=>shape.visibleTo.length===1&&shape.visibleTo[0]===other));
  controller.refresh(platform,[]);assert(shapes.every(s=>s.removed));
  controller.refresh(platform,[p as any]);assert.equal(shapes.length,6);
  platform.bank.state={...platform.bank.state,structureHash:'old'};controller.refresh(platform,[p as any]);assert(shapes.every(s=>s.removed));
 }finally{controller.clear();(world as any).getDimension=get;(world as any).primitiveShapesManager=manager;}
});

test('world screens separate item requests and use friendly item names beside their pictograms',()=>{
 const {platform}=createMockPlatform();platform.engine.getLedger().lots.set('friendly-oak',{status:'ACTIVE',itemPreview:{typeId:'minecraft:oak_log'},priceCoins:5} as any);
 (platform as any).requests={all:()=>[
  {status:'OPEN',expiresAt:100,item:{typeId:'minecraft:carrot',count:1},reward:2},
  {status:'OPEN',expiresAt:101,item:{typeId:'minecraft:gold_ingot',count:32},reward:10},
 ]};
 const text=wallScreenText(platform,100);assert.match(text.market,/Oak Log/);assert.match(text.requests,/ITEM REQUESTS/);assert.match(text.requests,/1 town request\n/);assert.match(text.requests,/Gold Ingot/);assert.doesNotMatch(text.market+text.requests,/Carrot|minecraft:|oak_log|gold_ingot|BOUNTIES|JOBS/);
});
