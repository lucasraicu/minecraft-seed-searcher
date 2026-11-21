import {world,system} from '@minecraft/server';
import {createPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {configureBankLayout} from '../../server-addons/economy/src/runtime/bank.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {requestBankProtection,bankProtectionReady} from '../../server-addons/economy/src/runtime/bank_protection_bridge.js';
import {verifyStoppedNativePolicyFinance} from './policy_finance_service.js';
import {verifyStoppedNativePolicyWorld} from './policy_world_service.js';
import {assert,wait} from './native_support.js';
system.run(async()=>{
 const receipt:any={probe:'competitive-integrated-v1',phase:'competitive_policy_restore',status:'FAIL',checks:{},errors:[],clientTested:false,fixtureOnly:true};
 try{
  const dimension=world.getDimension('minecraft:overworld');await world.tickingAreaManager.createTickingArea('competitive_policy_restore',{dimension,from:{x:-32,y:60,z:-32},to:{x:79,y:127,z:79}});await wait(3);configureBankLayout(BANK_LAYOUT);const platform=createPlatform(),bank=platform.bank.getState();assert(bank&&platform.engine.getBankCommission()?.commissioned,'Stopped policy commission missing');
  requestBankProtection(bank,false,BANK_LAYOUT);await wait(22);assert(bankProtectionReady(bank,BANK_LAYOUT),'Stopped policy bank protection was not freshly acknowledged');verifyStoppedNativePolicyWorld(platform,receipt);verifyStoppedNativePolicyFinance(platform,receipt);receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));receipt.errorStack=(error as Error)?.stack;}
 finally{console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
