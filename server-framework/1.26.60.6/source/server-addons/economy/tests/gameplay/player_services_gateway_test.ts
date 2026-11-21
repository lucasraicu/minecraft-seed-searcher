import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ActionFormData,MessageFormData} from './mock_minecraft.js';
import {openPlayerServicesMenu} from '../../src/gameplay/player_services_ui.js';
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
