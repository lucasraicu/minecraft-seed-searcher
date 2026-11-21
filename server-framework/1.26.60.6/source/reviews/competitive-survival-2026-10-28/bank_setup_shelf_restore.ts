import {world,system,GameMode,PlayerPermissionLevel} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {configureBankLayout} from '../../server-addons/economy/src/runtime/bank.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {createPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {readColumnSetup} from '../../server-addons/economy/src/runtime/player_columns.js';
import {readStorageRegistry} from '../../server-addons/economy/src/runtime/bank_storage.js';
import {requestBankProtection,bankProtectionReady} from '../../server-addons/economy/src/runtime/bank_protection_bridge.js';
import {storefrontBindings} from '../../server-addons/economy/src/runtime/storefronts.js';
import {qualifyShelfService} from './shelf_service.js';
const wait=(ticks:number)=>new Promise<void>(resolve=>system.runTimeout(resolve,ticks));
const assert=(condition:unknown,message:string)=>{if(!condition)throw Error(message);};
system.run(async()=>{
 const receipt:any={probe:'competitive-native-shelf-restored-v1',status:'FAIL',checks:{},errors:[],clientTested:false};let player:any;
 try{
  const dimension=world.getDimension('minecraft:overworld');await world.tickingAreaManager.createTickingArea('competitive_bank_restored',{dimension,from:{x:-32,y:60,z:-32},to:{x:79,y:127,z:79}});await wait(3);
  configureBankLayout(BANK_LAYOUT);const platform=createPlatform(),state=platform.bank.getState();assert(state,'Stopped paired bank registration was not restored');
  const registry=readColumnSetup(state!),market=readStorageRegistry(state!);assert(registry.phase==='READY'&&registry.columns.length===40&&market?.units.length===120&&storefrontBindings(state!).length===40,'Stopped paired bank lost its40bay/fixture mapping');
  assert(platform.engine.getBankCommission()?.commissioned&&platform.engine.getDiagnostics().invariantHolds,'Stopped paired bank lost commission or conservation');
  assert(dimension.getBlock(registry.columns[0].units[0].a)!.getComponent('minecraft:inventory')!.container!.getItem(0)?.amount===7,'Stopped paired bank lost occupied customer goods');receipt.checks.stoppedPairedFortyBayWorldRestored=true;
  player=gameTest.spawnSimulatedPlayer({dimension,x:16,y:82,z:18},'RestoredShelfOperator',GameMode.Creative);await wait(3);assert(player.playerPermissionLevel===PlayerPermissionLevel.Operator,'Restored test operator permission missing');
  requestBankProtection(state!,false,BANK_LAYOUT);await wait(22);assert(bankProtectionReady(state!,BANK_LAYOUT),'Restored bank did not obtain fresh real protection acknowledgements');platform.bank.setMaintenance(player,false);
  await qualifyShelfService(platform,player,receipt);receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));receipt.errorStack=(error as Error)?.stack;}
 finally{try{player?.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
