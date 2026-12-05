import {qualifyPlaceableCache} from './placeable_cache_service.js';
import {world,system,GameMode,PlayerPermissionLevel,BlockPermutation,type Container,type Player} from '@minecraft/server';
// Engine GameTest API was observed in the pinned disposable image; it is not a product dependency.
// @ts-ignore no installed product GameTest SDK
import * as gameTest from '@minecraft/server-gametest';
import {createPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {configureBankLayout} from '../../server-addons/economy/src/runtime/bank.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {readColumnSetup} from '../../server-addons/economy/src/runtime/player_columns.js';
import {requestBankProtection,bankProtectionReady} from '../../server-addons/economy/src/runtime/bank_protection_bridge.js';
import {qualifyCatalogService,checkpointCatalogOriginals} from './catalog_service.js';
import {qualifyCatalogRecovery} from './catalog_recovery_service.js';
import {qualifyNative193} from './sample_sale_service.js';
import {qualifyNativeCaches} from './cache_service.js';
import {qualifyStaffReserve} from './staff_service.js';
import {assert,wait} from './native_support.js';
system.run(async()=>{
 const receipt:any={probe:'competitive-integrated-v1',phase:'competitive_market_capture',status:'FAIL',checks:{},errors:[],clientTested:false,fixtureOnly:true};const players:Player[]=[];
 try{
  const dimension=world.getDimension('minecraft:overworld');await world.tickingAreaManager.createTickingArea('competitive_market',{dimension,from:{x:-32,y:60,z:-32},to:{x:79,y:127,z:79}});await wait(3);
  configureBankLayout(BANK_LAYOUT);const platform=createPlatform(),bank=platform.bank.getState();assert(bank&&platform.engine.getBankCommission()?.commissioned,'Use the exact stopped commissioned disposable bank seed');
  const registry=readColumnSetup(bank);assert(registry.phase==='READY'&&registry.columns.length===40,'Disposable market seed lost its forty verified bays');
  for(let i=0;i<2;i++){const player=gameTest.spawnSimulatedPlayer({dimension,x:16+i*2,y:82,z:18},`CompetitiveMarket${i}`,GameMode.Creative) as Player;players.push(player);}
  await wait(3);const [seller,buyer]=players;assert(seller.playerPermissionLevel===PlayerPermissionLevel.Operator,'Native fixture operator permission missing');
  requestBankProtection(bank,false,BANK_LAYOUT);await wait(22);assert(bankProtectionReady(bank,BANK_LAYOUT),'Current native Land Claim/Grave bank acknowledgement missing');platform.bank.setMaintenance(seller,false);
  const witness=(x:number)=>{const point={x,y:82,z:48},block=dimension.getBlock(point);assert(block?.isAir,'Native witness would overwrite an existing block');block.setPermutation(BlockPermutation.resolve('minecraft:chest',{facing_direction:2}));const container=block.getComponent('minecraft:inventory')!.container!;assert(container.size===27&&container.emptySlotsCount===27,'Native witness is not an empty independent single chest');return {container,dimension:dimension.id,...point};};
  const catalog=witness(48),recovery=witness(51),cache=witness(54),sample=witness(57);await wait(2);
  receipt.stage='193-arrow';await qualifyNative193(platform,seller,buyer,registry.columns[2].stallId,{...sample,slot:0},receipt);
  receipt.stage='six-component-catalog';await qualifyCatalogService(platform,seller,buyer,receipt);checkpointCatalogOriginals(buyer,catalog,receipt,seller);
  receipt.stage='catalog-recovery';await qualifyCatalogRecovery(platform,seller,buyer,[registry.columns[3].stallId,registry.columns[4].stallId],recovery,receipt);
  receipt.stage='cache';qualifyNativeCaches(platform,seller,cache,receipt);
  receipt.stage='placeable-cache';await qualifyPlaceableCache(platform,seller,receipt);
  receipt.stage='staff-reserve';await qualifyStaffReserve(platform,seller,{x:bank.origin.x+13,y:bank.origin.y+20,z:bank.origin.z+17},{...sample,slot:1},receipt);
  const accounts={seller:platform.account(seller),buyer:platform.account(buyer)};world.setDynamicProperty('qualification:competitive_market_accounts',JSON.stringify(accounts));receipt.accounts=accounts;
  assert(platform.engine.getDiagnostics().invariantHolds,'Integrated native market failed financial conservation');receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));receipt.errorStack=(error as Error)?.stack;}
 finally{for(const player of players)try{(player as any).disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
