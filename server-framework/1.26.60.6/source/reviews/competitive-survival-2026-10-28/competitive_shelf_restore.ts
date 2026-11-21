import {world,system,GameMode,PlayerPermissionLevel,type Player} from '@minecraft/server';
// @ts-ignore engine-only GameTest module, observed in the pinned image
import * as gameTest from '@minecraft/server-gametest';
import {createPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {configureBankLayout} from '../../server-addons/economy/src/runtime/bank.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {requestBankProtection,bankProtectionReady} from '../../server-addons/economy/src/runtime/bank_protection_bridge.js';
import {verifyStoppedListingLoan} from './listing_loan_service.js';
import {verifyStoppedLoadedShelf} from './loaded_shelf_service.js';
import {assert,wait} from './native_support.js';
system.run(async()=>{
 const receipt:any={probe:'competitive-integrated-v1',phase:'competitive_shelf_restore',status:'FAIL',checks:{},errors:[],clientTested:false,fixtureOnly:true};let player:Player|undefined;
 try{
  const dimension=world.getDimension('minecraft:overworld');await world.tickingAreaManager.createTickingArea('competitive_shelf_restore',{dimension,from:{x:-32,y:60,z:-32},to:{x:79,y:127,z:79}});await wait(3);
  const raw=world.getDynamicProperty('qualification:competitive_loaded_shelf');assert(typeof raw==='string','Loaded native shelf capture checkpoint missing');const saved=JSON.parse(raw);
  configureBankLayout(BANK_LAYOUT);const platform=createPlatform(),bank=platform.bank.getState();assert(bank&&platform.engine.getBankCommission()?.commissioned,'Stopped shelf bank commission missing');
  player=gameTest.spawnSimulatedPlayer({dimension,x:16,y:82,z:18},'CompetitiveShelfRestoredOwner',GameMode.Creative) as Player;await wait(3);assert(player!.playerPermissionLevel===PlayerPermissionLevel.Operator,'Restored native operator permission missing');
  player!.setDynamicProperty('bedrock_econ:account_id',saved.owner);world.setDynamicProperty(`bedrock_econ:player_binding:${player!.id}`,saved.owner);world.setDynamicProperty(`bedrock_econ:account_binding:${saved.owner}`,player!.id);assert(platform.account(player!)===saved.owner,'Restored native sample owner authentication failed');
  requestBankProtection(bank,false,BANK_LAYOUT);await wait(22);assert(bankProtectionReady(bank,BANK_LAYOUT),'Stopped shelf did not obtain fresh native protection acknowledgement');platform.bank.setMaintenance(player!,false);
  await verifyStoppedLoadedShelf(platform,player!,receipt);await verifyStoppedListingLoan(platform,receipt);receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));receipt.errorStack=(error as Error)?.stack;}
 finally{try{(player as any)?.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
