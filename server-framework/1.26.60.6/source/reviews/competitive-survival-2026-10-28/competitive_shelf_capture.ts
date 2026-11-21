import {world,system,GameMode,PlayerPermissionLevel,BlockPermutation,type Player} from '@minecraft/server';
// @ts-ignore engine-only GameTest module, observed in the pinned image
import * as gameTest from '@minecraft/server-gametest';
import {createPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {configureBankLayout} from '../../server-addons/economy/src/runtime/bank.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {requestBankProtection,bankProtectionReady} from '../../server-addons/economy/src/runtime/bank_protection_bridge.js';
import {displaySampleIdentity} from '../../server-addons/economy/src/runtime/display_sample_identity.js';
import {qualifyListingLoans} from './listing_loan_service.js';
import {qualifyShelfService} from './shelf_service.js';
import {prepareLoadedShelf} from './loaded_shelf_service.js';
import {assert,wait} from './native_support.js';
system.run(async()=>{
 const receipt:any={probe:'competitive-integrated-v1',phase:'competitive_shelf_capture',status:'FAIL',checks:{},errors:[],clientTested:false,fixtureOnly:true};let player:Player|undefined;
 try{
  const dimension=world.getDimension('minecraft:overworld');await world.tickingAreaManager.createTickingArea('competitive_shelf_capture',{dimension,from:{x:-32,y:60,z:-32},to:{x:79,y:127,z:79}});await wait(3);
  configureBankLayout(BANK_LAYOUT);const platform=createPlatform(),bank=platform.bank.getState();assert(bank&&platform.engine.getBankCommission()?.commissioned,'Use the exact verified stopped disposable bank seed');
  player=gameTest.spawnSimulatedPlayer({dimension,x:16,y:82,z:18},'CompetitiveShelfOwner',GameMode.Creative) as Player;await wait(3);assert(player!.playerPermissionLevel===PlayerPermissionLevel.Operator,'Native shelf fixture operator permission missing');
  requestBankProtection(bank,false,BANK_LAYOUT);await wait(22);assert(bankProtectionReady(bank,BANK_LAYOUT),'Current native bank protection acknowledgement missing');platform.bank.setMaintenance(player!,false);
  await qualifyShelfService(platform,player!,receipt);
  await qualifyListingLoans(platform,player!,receipt);
  const point={x:48,y:82,z:48},block=dimension.getBlock(point);assert(block?.isAir,'Earlier native originals witness would replace a block');block.setPermutation(BlockPermutation.resolve('minecraft:chest',{facing_direction:2}));await wait(2);
  const witness=block.getComponent('minecraft:inventory')!.container!,source=player!.getComponent('minecraft:inventory')!.container!;assert(witness.size===27&&witness.emptySlotsCount===27,'Earlier-original witness must be empty');let next=0;
  for(let slot=0;slot<source.size;slot++){const item=source.getItem(slot);if(!item)continue;const identity=displaySampleIdentity(item);source.moveItem(slot,next,witness);assert(!source.getItem(slot)&&displaySampleIdentity(witness.getItem(next)!)===identity,'Earlier sample original was not preserved');next++;}
  await prepareLoadedShelf(platform,player!,receipt);receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));receipt.errorStack=(error as Error)?.stack;}
 finally{try{(player as any)?.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
