import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FormCancelationReason} from '@minecraft/server-ui';
import {ActionFormData,MessageFormData} from './mock_minecraft.js';
import {openPlayerServicesMenu} from '../../src/gameplay/player_services_ui.js';
import {openTellerMenu} from '../../src/gameplay/teller_ui.js';
import {openTemplateShop} from '../../src/gameplay/template_shop_ui.js';
import {SessionManager} from '../../src/gameplay/validation.js';
import {serviceUiFixture as fixture} from './service_fixture.js';
test('teller enables one free request and opens the five-listing stall in the same exclusive column',async()=>{
 const f=fixture(),show=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;
 try{
  ActionFormData.prototype.show=async()=>({canceled:false,selection:1} as any);
  MessageFormData.prototype.show=async()=>({canceled:false,selection:0} as any);
  await openPlayerServicesMenu(f.player as any,f.platform);
  const binding=f.services.binding(f.account)!;assert.equal(binding.requestTier,1);assert.equal(f.engine.getAccount(f.account)!.coins,100);
  ActionFormData.prototype.show=async()=>({canceled:false,selection:0} as any);
  await openPlayerServicesMenu(f.player as any,f.platform);
  assert.equal(f.services.binding(f.account)!.columnId,binding.columnId);assert.equal(f.engine.getAccount(f.account)!.coins,90);
  await openPlayerServicesMenu(f.player as any,f.platform);
  assert.equal(f.engine.getLedger().stalls.get(binding.stallId)!.tier,10);assert.equal(f.engine.getAccount(f.account)!.coins,80);
  assert.equal(f.services.binding(f.account)!.marketTier,10);
 }finally{ActionFormData.prototype.show=show;MessageFormData.prototype.show=confirm;}
});
test('teller service confirmation cannot charge after losing access',async()=>{
 const f=fixture(),show=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;
 try{
  ActionFormData.prototype.show=async()=>({canceled:false,selection:0} as any);
  MessageFormData.prototype.show=async()=>{f.platform.bank.maintenance=true;return {canceled:false,selection:0} as any;};
  await openPlayerServicesMenu(f.player as any,f.platform);
  assert.equal(f.services.binding(f.account),undefined);assert.equal(f.engine.getAccount(f.account)!.coins,100);
 }finally{ActionFormData.prototype.show=show;MessageFormData.prototype.show=confirm;}
});

test('services menu displays concise title, actual storage status, live prices, relevant icons and Back',async()=>{
 const f=fixture(),show=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;
 const seen:Array<{title:string;body:string;buttons:Array<{text:string;icon?:string}>}>=[];
 try{
  ActionFormData.prototype.show=async function(){
   const form=this as any;
   seen.push({title:form.titleText,body:form.bodyText,buttons:[...form.buttons]});
   return {canceled:false,selection:form.buttons.length-1} as any; // Back
  };
  await openPlayerServicesMenu(f.player as any,f.platform);
  assert.equal(seen[0].title,'Bank · Services');
  assert.match(seen[0].body,/assigned exclusively on first service/);
  assert.doesNotMatch(seen[0].body,/column_1/);
  assert.equal(seen[0].buttons[0].icon,'textures/blocks/chest_front');
  assert.match(seen[0].buttons[0].text,/Open market stall\n§710 coins · 5 listings/);
  assert.equal(seen[0].buttons[1].icon,'textures/items/map_empty');
  assert.match(seen[0].buttons[1].text,/Enable Item Requests\n§7Free · 1 active request/);
  assert.equal(seen[0].buttons[2].icon,'textures/items/minecart_chest');
  assert.match(seen[0].buttons[2].text,/Collect unused market stock/);
  assert.equal(seen[0].buttons[3].text,'Back');
  assert.equal(seen[0].buttons[3].icon,'textures/ui/arrow_left');

  // Enable requests, then verify assigned column is shown and maxed service omits dead upgrade row
  ActionFormData.prototype.show=async()=>({canceled:false,selection:1} as any);
  MessageFormData.prototype.show=async()=>({canceled:false,selection:0} as any);
  await openPlayerServicesMenu(f.player as any,f.platform); // enable requests (tier 1)
  await openPlayerServicesMenu(f.player as any,f.platform); // upgrade requests (tier 5, maxed)
  const binding=f.services.binding(f.account)!;
  assert.equal(binding.requestTier,5);

  ActionFormData.prototype.show=async function(){
   const form=this as any;
   seen.push({title:form.titleText,body:form.bodyText,buttons:[...form.buttons]});
   return {canceled:false,selection:form.buttons.length-1} as any;
  };
  await openPlayerServicesMenu(f.player as any,f.platform);
  assert.match(seen[1].body,new RegExp(`Assigned storage:.*${binding.columnId}`));
  assert.match(seen[1].body,/Item Requests: 5 active/);
  assert.equal(seen[1].buttons.some(b=>b.text.includes('Item Requests')),false);
  assert.equal(seen[1].buttons.some(b=>b.text.includes('Collect unused market stock')),true);
  assert.equal(seen[1].buttons[seen[1].buttons.length-1].text,'Back');
 }finally{ActionFormData.prototype.show=show;MessageFormData.prototype.show=confirm;}
});

test('template review shows one-item price, inventory space, remaining balance, purpose and explicit buy/Cancel',async()=>{
 const f=fixture(),confirm=MessageFormData.prototype.show;
 const dialogs:Array<{title:string;body:string;btn1:string;btn2:string}>=[];
 try{
  MessageFormData.prototype.show=async function(){
   const form=this as any;
   dialogs.push({title:form.titleText,body:form.bodyText,btn1:form.btn1,btn2:form.btn2});
   return {canceled:false,selection:1} as any; // Cancel
  };
  await openTemplateShop(f.player as any,f.platform);
  assert.equal(dialogs.length,1);
  assert.equal(dialogs[0].title,'Bank · Buy template');
  assert.match(dialogs[0].body,/Price:.*100 coins/);
  assert.match(dialogs[0].body,/Available balance: 100 coins/);
  assert.match(dialogs[0].body,/Remaining balance:.*0 coins/);
  assert.match(dialogs[0].body,/Inventory space: 35 empty slots \(1 required\)/);
  assert.match(dialogs[0].body,/smithing table/);
  assert.equal(dialogs[0].btn1,'Buy 1 for 100 coins');
  assert.equal(dialogs[0].btn2,'Cancel');
  assert.equal(f.engine.getAccount(f.account)!.coins,100);
 }finally{MessageFormData.prototype.show=confirm;}
});

test('services Back returns true to teller in the same session, while native close and access loss return false',async()=>{
 const f=fixture(),show=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;
 SessionManager.release(f.player as any);
 try{
  // Direct Services explicit Back returns true; native close returns false
  ActionFormData.prototype.show=async function(){return {canceled:false,selection:(this as any).buttons.length-1} as any;};
  assert.equal(await openPlayerServicesMenu(f.player as any,f.platform),true);
  ActionFormData.prototype.show=async()=>({canceled:true,cancelationReason:FormCancelationReason.UserClosed} as any);
  assert.equal(await openPlayerServicesMenu(f.player as any,f.platform),false);

  // Losing access while Services form is open prevents Back from returning true
  ActionFormData.prototype.show=async function(){
   f.platform.bank.maintenance=true;
   return {canceled:false,selection:(this as any).buttons.length-1} as any;
  };
  assert.equal(await openPlayerServicesMenu(f.player as any,f.platform),false);
  f.platform.bank.maintenance=false;

  // Teller -> Services -> Back reopens Teller once in the same active session
  const seen:Array<{title:string;token:number|undefined}>=[];
  let step=0;
  ActionFormData.prototype.show=async function(){
   const form=this as any;
   seen.push({title:form.titleText,token:SessionManager.token(f.player as any)});
   if(step===0){step++;return {canceled:false,selection:5} as any;} // Services
   if(step===1){step++;return {canceled:false,selection:form.buttons.length-1} as any;} // Back
   return {canceled:true,cancelationReason:FormCancelationReason.UserClosed} as any; // Close reopened Teller
  };
  await openTellerMenu(f.player as any,f.platform);
  assert.deepEqual(seen.map(s=>s.title),['Bank · Teller','Bank · Services','Bank · Teller']);
  assert.ok(seen[0].token!==undefined);
  assert.equal(seen[1].token,seen[0].token);
  assert.equal(seen[2].token,seen[0].token);
  assert.equal(f.services.binding(f.account),undefined);
  assert.equal(f.engine.getAccount(f.account)!.coins,100);
  assert.equal(SessionManager.isBusy(f.player as any),false);
 }finally{ActionFormData.prototype.show=show;MessageFormData.prototype.show=confirm;SessionManager.release(f.player as any);}
});
