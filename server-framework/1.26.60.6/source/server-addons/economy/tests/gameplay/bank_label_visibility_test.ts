import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PlayerPermissionLevel} from '@minecraft/server';
import {bankLabelViewers} from '../../src/gameplay/bank_label_visibility.js';
const bank={dimension:'minecraft:overworld',origin:{x:100,y:10,z:100},bounds:{min:{x:100,y:0,z:100},max:{x:134,y:30,z:130}}} as any;
function player(x:number,y:number,z:number,operator=false):any{return {isValid:true,dimension:{id:'minecraft:overworld'},location:{x,y,z},playerPermissionLevel:operator?PlayerPermissionLevel.Operator:PlayerPermissionLevel.Member};}
test('public labels require bank bounds and public floor; upstairs operators have a separate pool',()=>{
 const lobby=player(110,12,120),outside=player(99.9,12,120),staff=player(110,16,120,true),intruder=player(110,16,120),basement=player(110,9,120,true),counter=player(110,12,110,true);
 assert.deepEqual(bankLabelViewers(bank,[lobby,outside,staff,intruder,basement,counter],'public'),[lobby]);
 assert.deepEqual(bankLabelViewers(bank,[lobby,outside,staff,intruder,basement,counter],'upstairs'),[staff]);
});
test('viewer movement, permission changes, validity, dimension and local distance take effect on every refresh',()=>{
 const p=player(110,16,120,true);
 assert.deepEqual(bankLabelViewers(bank,[p],'upstairs'),[p]);
 p.playerPermissionLevel=PlayerPermissionLevel.Member;
 assert.deepEqual(bankLabelViewers(bank,[p],'upstairs'),[]);
 p.location.y=15.99;
 assert.deepEqual(bankLabelViewers(bank,[p],'public'),[p]);
 assert.deepEqual(bankLabelViewers(bank,[p],'public',{x:134,y:30,z:130},2),[]);
 p.dimension.id='minecraft:nether';assert.deepEqual(bankLabelViewers(bank,[p],'public'),[]);
 p.dimension.id=bank.dimension;p.isValid=false;assert.deepEqual(bankLabelViewers(bank,[p],'public'),[]);
});
