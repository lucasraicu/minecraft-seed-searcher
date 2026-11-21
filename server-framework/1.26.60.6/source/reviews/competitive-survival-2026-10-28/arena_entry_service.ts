import {world,system,GameMode,type Player} from '@minecraft/server';
// @ts-ignore engine-only GameTest module, observed in the pinned image
import * as gameTest from '@minecraft/server-gametest';
import {createPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {configureBankLayout} from '../../server-addons/economy/src/runtime/bank.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {requestBankProtection,bankProtectionReady} from '../../server-addons/economy/src/runtime/bank_protection_bridge.js';
import {runNativeArenaCase} from './arena_case_service.js';
import {verifyNativePracticeExit,ARENA_RETURN_KEY} from './arena_return_service.js';
import {verifyStoppedNativeArenaCases} from './arena_restore_service.js';
import type {NativeArenaCase} from './arena_support_service.js';
import {assert,wait} from './native_support.js';
export function captureArenaFormat(name:NativeArenaCase,implementation:string):void {
 const phase=`competitive_arena_${name}_capture`;
 system.run(async()=>{
  const receipt:any={probe:'competitive-integrated-v1',phase,status:'FAIL',checks:{},errors:[],clientTested:false,fixtureOnly:true,arenaImplementationSha256:implementation};const players:Player[]=[];
  try{
   const dimension=world.getDimension('minecraft:overworld');await world.tickingAreaManager.createTickingArea('competitive_arena_bank',{dimension,from:{x:-32,y:60,z:-32},to:{x:79,y:127,z:79}});await wait(3);configureBankLayout(BANK_LAYOUT);const platform=createPlatform(),bank=platform.bank.getState();assert(bank&&platform.engine.getBankCommission()?.commissioned,'Arena needs its exact stopped commissioned bank seed');
   const count=name==='ffa'?9:name.endsWith('2v2')?5:3;for(let i=0;i<count;i++)players.push(gameTest.spawnSimulatedPlayer({dimension,x:16,y:82,z:18},`Q_${name}_${i}`,GameMode.Creative));await wait(3);
   requestBankProtection(bank,false,BANK_LAYOUT);await wait(22);assert(bankProtectionReady(bank,BANK_LAYOUT),'Native arena bank protection was not freshly acknowledged');platform.bank.setMaintenance(players[0],false);
   await runNativeArenaCase(platform,players,name,implementation,receipt,verifyNativePracticeExit);receipt.status='PASS';
  }catch(error){receipt.errors.push(String(error));receipt.errorStack=(error as Error)?.stack;}
  finally{for(const player of players)try{(player as any).disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
 });
}
export function restoreArenaFormats(implementation:string):void {
 system.run(async()=>{
  const receipt:any={probe:'competitive-integrated-v1',phase:'competitive_arena_restore',status:'FAIL',checks:{},errors:[],clientTested:false,fixtureOnly:true,arenaImplementationSha256:implementation};let player:Player|undefined;
  try{
   const dimension=world.getDimension('minecraft:overworld');await world.tickingAreaManager.createTickingArea('competitive_arena_restore',{dimension,from:{x:96,y:64,z:96},to:{x:159,y:111,z:159}});await world.tickingAreaManager.createTickingArea('competitive_arena_restore_bank',{dimension,from:{x:-32,y:60,z:-32},to:{x:79,y:127,z:79}});await wait(3);configureBankLayout(BANK_LAYOUT);const platform=createPlatform(),raw=world.getDynamicProperty(ARENA_RETURN_KEY);assert(typeof raw==='string','Stopped native pending return is missing');const pending=JSON.parse(raw);
   player=gameTest.spawnSimulatedPlayer({dimension,x:150,y:83,z:110},'Q_ArenaRestored',GameMode.Survival) as Player;await wait(3);player!.setDynamicProperty('bedrock_econ:account_id',pending.account);world.setDynamicProperty(`bedrock_econ:player_binding:${player!.id}`,pending.account);world.setDynamicProperty(`bedrock_econ:account_binding:${pending.account}`,player!.id);assert(platform.account(player!)===pending.account,'Stopped native practice account reauthentication failed');
   const bank=platform.bank.getState();assert(bank,'Stopped arena bank is missing');requestBankProtection(bank,false,BANK_LAYOUT);await wait(22);assert(bankProtectionReady(bank,BANK_LAYOUT),'Stopped arena bank did not obtain fresh protection acknowledgement');platform.bank.setMaintenance(player!,false);
   await verifyStoppedNativeArenaCases(platform,player!,implementation,receipt);receipt.status='PASS';
  }catch(error){receipt.errors.push(String(error));receipt.errorStack=(error as Error)?.stack;}
  finally{try{(player as any)?.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
 });
}
