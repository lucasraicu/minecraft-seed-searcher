import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MockPlayer,createMockPlatform,ActionFormData} from './mock_minecraft.js';
import {openTellerMenu} from '../../src/gameplay/teller_ui.js';
test('Bank Teller title and card activation explain bank-wide maintenance without moving or issuing items',async()=>{
 const {platform}=createMockPlatform(),player=new MockPlayer('teller-copy','Visitor');platform.bank.maintenance=true;
 platform.engine.getBankCommission=()=>({commissioned:true} as any);
 platform.engine.getOrCreateAccount(platform.account(player as any),player.name);
 const show=ActionFormData.prototype.show;let calls=0;
 try{
  ActionFormData.prototype.show=async function(){calls++;
   if(calls===1){assert.equal(this.titleText,'Bank · Teller');assert.match(this.buttons[5].text,/More services/);return {selection:5} as any;}
   assert.match(this.buttons[0].text,/Activate or replace card/);return {selection:0} as any;};
  await openTellerMenu(player as any,platform);
  assert.equal(calls,2);assert(player.messagesSent.some(m=>m.includes('maintenance is enabled')&&m.includes('All five tellers')));
  assert.equal(platform.bank.maintenance,true,'Copy correction cannot disable maintenance');
 }finally{ActionFormData.prototype.show=show;}
});

test('registered but uncommissioned bank explains setup instead of blaming maintenance',async()=>{
 const {platform}=createMockPlatform(),player=new MockPlayer('uncommissioned','Visitor');
 platform.bank.maintenance=true;platform.engine.getOrCreateAccount(platform.account(player as any),player.name);
 const show=ActionFormData.prototype.show;
 try{
  let step=0;ActionFormData.prototype.show=async function(){return ({selection:step++===0?5:0}) as any;};
  await openTellerMenu(player as any,platform);
  assert(player.messagesSent.some(m=>m.includes('setup is incomplete')&&m.includes('turning maintenance off alone')));
  assert.equal(platform.engine.getBankCommission(),null);
 }finally{ActionFormData.prototype.show=show;}
});
