import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,MockPlayer,TextPrimitive,PlayerPermissionLevel} from './mock_minecraft.js';
import {CivicBoardLabelController} from '../../src/gameplay/civic_board_labels.js';
import {CIVIC_KEY} from '../../src/runtime/civic_zones.js';
test('public bounty caption uses its own zone outside the bank and removes stale or empty audiences',()=>{
 const get=world.getDynamicProperty,dimension=world.getDimension,manager=world.primitiveShapesManager,shapes:TextPrimitive[]=[];
 const zone={id:'civic:bounty_native',kind:'bounty',name:'Bounties',dimension:'minecraft:overworld',min:{x:100,y:60,z:100},max:{x:110,y:70,z:110},fixtures:[{x:105,y:61,z:105,typeId:'minecraft:lectern',service:'bounty'}]};let fixture='minecraft:lectern';
 world.getDynamicProperty=(key:string)=>key===CIVIC_KEY?JSON.stringify([zone]):undefined;
 (world as any).getDimension=()=>({id:zone.dimension,getBlock:()=>({typeId:fixture})});(world as any).primitiveShapesManager={addText:(shape:TextPrimitive)=>shapes.push(shape)};
 const p=new MockPlayer('bounty-caption','Viewer');p.playerPermissionLevel=PlayerPermissionLevel.Member;p.location={x:105.5,y:62,z:105.5};const labels=new CivicBoardLabelController(()=>undefined);
 try{
  labels.refresh([p as any]);labels.refresh([p as any]);assert.equal(shapes.length,1);assert.deepEqual(shapes[0].visibleTo,[p]);assert.equal(shapes[0].defaultVisibleToAll,false);assert.match(shapes[0].text,/BOUNTIES/);assert.match(shapes[0].text,/Bounty board/);assert.match(shapes[0].text,/Use the board for details/);assert.doesNotMatch(shapes[0].text,/\bTap\b/);assert.ok(shapes[0].text.split('\n').length<=5,'label stays short');assert.doesNotMatch(shapes[0].text,/No targets/);
  p.location.x=111;labels.refresh([p as any]);assert.equal(shapes[0].removed,true);
  p.location.x=105.5;labels.refresh([p as any]);assert.equal(shapes.length,2);labels.refresh([]);assert.equal(shapes[1].removed,true);
  labels.refresh([p as any]);fixture='minecraft:stone';labels.refresh([p as any]);assert.equal(shapes[2].removed,true);
  fixture='minecraft:lectern';labels.refresh([p as any]);zone.fixtures[0].x=106;labels.refresh([p as any]);assert.equal(shapes[3].removed,true);assert.equal(shapes[4].location.x,106.5);
 }finally{labels.clear();world.getDynamicProperty=get;world.getDimension=dimension;world.primitiveShapesManager=manager;}
});
