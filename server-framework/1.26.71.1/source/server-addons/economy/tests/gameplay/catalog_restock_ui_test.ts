import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ActionFormData,MessageFormData,MockPlayer} from './mock_minecraft.js';
import {openRestockMenu} from '../../src/gameplay/restock_ui.js';
import {SessionManager} from '../../src/gameplay/validation.js';
function fixture(){
 const player=new MockPlayer('pack_buffer_owner','Owner'),stall:any={stallId:'stall',ownerAccountId:'owner',status:'ACTIVE',tier:20,location:{dimension:player.dimension.id,...player.location}},template:any={id:'template',owner:'owner',stallId:'stall',count:65,priceCoins:20,revision:1,enabled:true,status:'READY',ordinary:false,preview:{typeId:'minecraft:arrow',amount:65},catalog:{name:'Trail Pack',components:[{identity:'arrow',quantity:64,preview:{typeId:'minecraft:arrow',amount:64}},{identity:'shield',quantity:1,preview:{typeId:'minecraft:shield',amount:1,nameTag:'Original Shield'}}]},componentOrdinary:[true,false]};
 const shield:any={typeId:'minecraft:shield',amount:1,maxAmount:1,nameTag:'Original Shield',getComponent:()=>undefined,getLore:()=>['Original'],getDynamicPropertyIds:()=>[],getCanDestroy:()=>[],getCanPlaceOn:()=>[],getTags:()=>[]};player.inventoryItems[0]=shield;
 const buffers:any[]=[{owner:'owner',stallId:'stall',identity:'arrow',ordinary:true,count:128,status:'STORED'}],calls:any[]=[];
 const platform:any={account:()=> 'owner',bank:{canMutate:()=>true},engine:{getConfig:()=>({storageBackend:'legacy'}),getLedger:()=>({stalls:new Map([['stall',stall]])})},inventory:{describeExactItem:()=>({identity:'shield',count:1,nativeMaxStack:1}),selectStack:()=>shield},restock:{templates:()=>[template],buffers:()=>buffers,gateway:{nextSequence:()=>1},addBuffer:(...args:any[])=>{calls.push(args);}}};
 return {player,stall,template,buffers,platform,calls};
}
test('pack buffer menu displays complete-set availability and explicitly approves the selected exact special component',async()=>{
 const f=fixture(),action=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;let step=0,body='',approval='';SessionManager.acquire(f.player as any,'stall');
 ActionFormData.prototype.show=async function(){step++;if(step===1)return {selection:1};if(step===2){body=this.bodyText!;return {selection:0};}return {selection:0};};
 MessageFormData.prototype.show=async function(){approval=this.bodyText!;return {selection:0};};
 try{await openRestockMenu(f.player as any,f.platform,f.stall);}finally{ActionFormData.prototype.show=action;MessageFormData.prototype.show=confirm;SessionManager.release(f.player as any);}
 assert.match(body,/64 × Arrow/);assert.match(body,/1 × Original Shield/);assert.doesNotMatch(body,/minecraft:/);assert.match(body,/Complete copies available in your buffer: 0/);assert.match(body,/missing component/);assert.match(approval,/component of Trail Pack/);assert.match(approval,/specific item stack is approved/);assert.equal(f.calls.length,1);assert.equal(f.calls[0][6],true);
});
test('a replacement session during pack buffer confirmation cannot deposit the selected component',async()=>{
 const f=fixture(),action=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;let step=0;SessionManager.acquire(f.player as any,'stall');
 ActionFormData.prototype.show=async()=>({selection:++step===1?1:0});MessageFormData.prototype.show=async()=>{SessionManager.release(f.player as any);SessionManager.acquire(f.player as any,'other');return {selection:0};};
 try{await openRestockMenu(f.player as any,f.platform,f.stall);}finally{ActionFormData.prototype.show=action;MessageFormData.prototype.show=confirm;SessionManager.release(f.player as any);}
 assert.equal(f.calls.length,0);
});
