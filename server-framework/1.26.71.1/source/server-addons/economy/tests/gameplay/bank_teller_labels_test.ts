import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,createMockPlatform,MockPlayer,TextPrimitive} from './mock_minecraft.js';
import {BankTellerLabelController} from '../../src/gameplay/bank_teller_labels.js';
test('teller text is bank-bound, floor-bound and local, removed on exit or unauthenticated fixture',()=>{
 const {platform}=createMockPlatform(),p=new MockPlayer('teller-label','Viewer');
 platform.bank.state={...platform.bank.state,origin:{x:0,y:60,z:0},bounds:{min:{x:0,y:56,z:0},max:{x:34,y:92,z:36}}};p.location={x:17,y:62,z:18};
 const teller={id:'teller',isValid:true,location:{x:17,y:62,z:15}},shapes:TextPrimitive[]=[];
 const get=(world as any).getDimension,manager=(world as any).primitiveShapesManager,authenticate=platform.bank.isTeller;
 (world as any).getDimension=()=>({getEntities:()=>[teller]});(world as any).primitiveShapesManager={addText:(shape:TextPrimitive)=>shapes.push(shape)};platform.bank.isTeller=()=>true;
 const controller=new BankTellerLabelController();
 try{
  controller.refresh(platform,[p as any]);assert.equal(shapes.length,1);assert.deepEqual(shapes[0].visibleTo,[p]);assert.equal(shapes[0].defaultVisibleToAll,false);
  p.location.y=66;controller.refresh(platform,[p as any]);assert(shapes[0].removed);
  p.location.y=62;controller.refresh(platform,[p as any]);assert.equal(shapes.length,2);
  p.location.x=-.1;controller.refresh(platform,[p as any]);assert(shapes.every(s=>s.removed));
  p.location.x=17;platform.bank.isTeller=()=>false;controller.refresh(platform,[p as any]);assert.equal(shapes.length,2);
 }finally{controller.clear();(world as any).getDimension=get;(world as any).primitiveShapesManager=manager;platform.bank.isTeller=authenticate;}
});
