import {SessionManager} from '../../src/gameplay/validation.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ActionFormData,MessageFormData} from './mock_minecraft.js';
import {serviceUiFixture} from './service_fixture.js';
import {AutomaticRestock,type RestockCustodyPort} from '../../src/core/restock_engine.js';
import type {MockItemStack} from '../core/mock_ports.js';
import {openRestockMenu,openBufferReturns} from '../../src/gameplay/restock_ui.js';
function fixture(){
 const f=serviceUiFixture(),now=Date.now();SessionManager.release(f.player as any);SessionManager.acquire(f.player as any,'stall');
 f.services.enable(f.account,'MARKET',1,now,{stallId:f.services.registry()!.columns[0].stallId,displayName:'Shop',location:{dimension:f.player.dimension.id,...f.player.location}});
 const stall=[...f.engine.getLedger().stalls.values()][0],item:MockItemStack={id:'stock',typeId:'minecraft:carrot',amount:16};
 f.inventory.getOrCreateInventory(f.account).items.push(item);const listed=f.engine.listLot(f.account,stall.stallId,item,40,16);assert.equal(listed.ok,true);
 let writes=0;
 const custody:RestockCustodyPort<MockItemStack>={describeListing:()=>({ordinary:true,identity:'carrot'}),prepareBuffer:(owner,key,_item,count,t)=>({buffer:{owner,key,count,stallId:t.stallId,ordinary:true,identity:'carrot',fingerprint:'verified'},plan:{manifest:'buffer slots',execute:()=>{writes++;return 'COMPLETE';}}}),prepareReturn:()=>({manifest:'return slots',execute:()=>{writes++;return 'COMPLETE';}}),prepareRestock:()=>{throw Error('not needed');}};
 const restock=new AutomaticRestock(f.services.gateway,custody);f.platform.restock=restock as any;
 return {...f,stall,item,restock,writes:()=>writes};
}
test('owner restock menu creates an exact template from its active listing',async()=>{
 const f=fixture(),show=ActionFormData.prototype.show;
 try{
  ActionFormData.prototype.show=async()=>({canceled:false,selection:0} as any);
  await openRestockMenu(f.player as any,f.platform,f.stall);
  const template=f.restock.templates()[0];assert.equal(template.count,16);assert.equal(template.priceCoins,40);assert.equal(template.owner,f.account);assert.equal(f.writes(),0);
 }finally{ActionFormData.prototype.show=show;SessionManager.release(f.player as any);}
});
test('owner can pause future restocking without changing existing listing or coins',async()=>{
 const f=fixture(),show=ActionFormData.prototype.show;
 const template=f.restock.create(f.account,f.stall.lotIds[0],1,Date.now()),coins=f.engine.getAccount(f.account)!.coins;
 try{
  let step=0;ActionFormData.prototype.show=async()=>({canceled:false,selection:step++===0?1:1} as any);
  await openRestockMenu(f.player as any,f.platform,f.stall);
  assert.equal(f.restock.templates()[0].enabled,false);assert.equal(f.engine.getAccount(f.account)!.coins,coins);assert.equal(f.engine.getLedger().lots.get(template.currentLotId)!.status,'ACTIVE');
 }finally{ActionFormData.prototype.show=show;SessionManager.release(f.player as any);}
});
test('teller collects only the owner buffer and refuses a confirmation after access is lost',async()=>{
 const f=fixture(),show=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;
 const template=f.restock.create(f.account,f.stall.lotIds[0],1,Date.now());f.restock.addBuffer(f.account,template.id,f.item,16,1,Date.now());
 try{
  ActionFormData.prototype.show=async()=>({canceled:false,selection:0} as any);
  MessageFormData.prototype.show=async()=>{f.platform.bank.maintenance=true;return {canceled:false,selection:0} as any;};
  await openBufferReturns(f.player as any,f.platform);assert.equal(f.restock.buffers()[0].status,'STORED');assert.equal(f.writes(),1);
  f.platform.bank.maintenance=false;MessageFormData.prototype.show=async()=>({canceled:false,selection:0} as any);
  await openBufferReturns(f.player as any,f.platform);assert.equal(f.restock.buffers()[0].status,'CONSUMED');assert.equal(f.writes(),2);
 }finally{ActionFormData.prototype.show=show;MessageFormData.prototype.show=confirm;SessionManager.release(f.player as any);}
});

test('template deletion requires its own confirmation and leaves the original lot for sale',async()=>{
 const f=fixture(),show=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;
 const template=f.restock.create(f.account,f.stall.lotIds[0],1,Date.now());
 let decide=false;
 try{
  ActionFormData.prototype.show=async function(){
   const label=(this as any).titleText;
   return {canceled:false,selection:label==='Automatic Restocking'?1:2} as any;
  };
  MessageFormData.prototype.show=async function(){
   assert.match((this as any).bodyText,/already listed stay for sale/);
   return {canceled:false,selection:decide?0:1} as any;
  };
  await openRestockMenu(f.player as any,f.platform,f.stall);
  assert.equal(f.restock.templates().length,1);decide=true;
  await openRestockMenu(f.player as any,f.platform,f.stall);
  assert.equal(f.restock.templates().length,0);
  assert.equal(f.engine.getLedger().lots.get(template.currentLotId)?.status,'ACTIVE');
 }finally{ActionFormData.prototype.show=show;MessageFormData.prototype.show=confirm;SessionManager.release(f.player as any);}
});
