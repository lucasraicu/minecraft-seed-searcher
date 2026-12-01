import {world,system,GameMode,type Player} from '@minecraft/server';
// @ts-ignore observed engine-only GameTest module
import * as gameTest from '@minecraft/server-gametest';
import {createPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {configureBankLayout} from '../../server-addons/economy/src/runtime/bank.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {requestBankProtection,bankProtectionReady} from '../../server-addons/economy/src/runtime/bank_protection_bridge.js';
import {qualifyNativePolicyFinance} from './policy_finance_service.js';
import {qualifyNativePolicyWorld} from './policy_world_service.js';
import {assert,wait} from './native_support.js';
system.run(async()=>{
 const receipt:any={probe:'competitive-integrated-v1',phase:'competitive_policy_capture',status:'FAIL',checks:{},errors:[],clientTested:false,fixtureOnly:true};const players:Player[]=[];
 try{
  const dimension=world.getDimension('minecraft:overworld');await world.tickingAreaManager.createTickingArea('competitive_policy_bank',{dimension,from:{x:-32,y:60,z:-32},to:{x:79,y:127,z:79}});await wait(3);configureBankLayout(BANK_LAYOUT);const platform=createPlatform(),bank=platform.bank.getState();assert(bank&&platform.engine.getBankCommission()?.commissioned,'Policy probe needs its verified stopped disposable bank seed');
  for(let i=0;i<3;i++)players.push(gameTest.spawnSimulatedPlayer({dimension,x:16+i*2,y:82,z:18},`CompetitivePolicy${i}`,GameMode.Creative));await wait(3);
  requestBankProtection(bank,false,BANK_LAYOUT);await wait(22);assert(bankProtectionReady(bank,BANK_LAYOUT),'Native policy bank protection was not acknowledged');platform.bank.setMaintenance(players[2],false);
  const actors=players as [Player,Player,Player];receipt.stage='finance';await qualifyNativePolicyFinance(platform,actors,receipt);receipt.stage='native-world';await qualifyNativePolicyWorld(platform,actors,receipt);assert(platform.engine.getDiagnostics().invariantHolds,'Native policy producer broke financial conservation');receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));receipt.errorStack=(error as Error)?.stack;}
 finally{for(const player of players)try{(player as any).disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
