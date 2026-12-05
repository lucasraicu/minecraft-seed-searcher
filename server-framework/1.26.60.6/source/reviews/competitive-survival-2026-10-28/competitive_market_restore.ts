import {verifyPlaceableCache} from './placeable_cache_service.js';
import {world,system,GameMode,PlayerPermissionLevel,type Player} from '@minecraft/server';
// @ts-ignore engine-only GameTest module, independently observed in the pinned image
import * as gameTest from '@minecraft/server-gametest';
import {createPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {configureBankLayout} from '../../server-addons/economy/src/runtime/bank.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {requestBankProtection,bankProtectionReady} from '../../server-addons/economy/src/runtime/bank_protection_bridge.js';
import {verifyStoppedCatalogOriginals} from './catalog_service.js';
import {verifyStoppedCatalogRecovery} from './catalog_recovery_service.js';
import {verifyStoppedNative193} from './sample_sale_service.js';
import {verifyStoppedNativeCaches} from './cache_service.js';
import {verifyStoppedStaffReserve} from './staff_service.js';
import {assert,wait} from './native_support.js';
system.run(async()=>{
 const receipt:any={probe:'competitive-integrated-v1',phase:'competitive_market_restore',status:'FAIL',checks:{},errors:[],clientTested:false,fixtureOnly:true};let owner:Player|undefined;
 try{
  const dimension=world.getDimension('minecraft:overworld');await world.tickingAreaManager.createTickingArea('competitive_market_restore',{dimension,from:{x:-32,y:60,z:-32},to:{x:79,y:127,z:79}});await wait(3);
  const raw=world.getDynamicProperty('qualification:competitive_market_accounts');assert(typeof raw==='string','Stopped native market actor checkpoint missing');const accounts=JSON.parse(raw);
  configureBankLayout(BANK_LAYOUT);const platform=createPlatform(),bank=platform.bank.getState();assert(bank&&platform.engine.getBankCommission()?.commissioned,'Stopped native market commission missing');
  owner=gameTest.spawnSimulatedPlayer({dimension,x:16,y:82,z:18},'CompetitiveMarketRestoredOwner',GameMode.Creative) as Player;await wait(3);assert(owner!.playerPermissionLevel===PlayerPermissionLevel.Operator,'Restored native operator permission missing');
  // Simulated-player IDs are process local. Reauthenticate the saved fixture
  // account with the same bidirectional binding checked by the production port.
  owner!.setDynamicProperty('bedrock_econ:account_id',accounts.seller);world.setDynamicProperty(`bedrock_econ:player_binding:${owner!.id}`,accounts.seller);world.setDynamicProperty(`bedrock_econ:account_binding:${accounts.seller}`,owner!.id);assert(platform.account(owner!)===accounts.seller,'Restored sample owner authentication failed');
  requestBankProtection(bank,false,BANK_LAYOUT);await wait(22);assert(bankProtectionReady(bank,BANK_LAYOUT),'Stopped market did not receive fresh native protection acknowledgements');platform.bank.setMaintenance(owner!,false);
  verifyStoppedCatalogOriginals(platform,receipt);verifyStoppedCatalogRecovery(platform,receipt);verifyStoppedNativeCaches(platform,receipt);await verifyPlaceableCache(platform,receipt);verifyStoppedStaffReserve(platform,receipt);await verifyStoppedNative193(platform,owner!,receipt);
  assert(platform.engine.getDiagnostics().invariantHolds,'Stopped native market conservation failed');receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));receipt.errorStack=(error as Error)?.stack;}
 finally{try{(owner as any)?.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
