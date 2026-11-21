import {qualifySetupUsability} from './setup_usability_native.js';
import {world,system,GameMode,PlayerPermissionLevel,ItemStack} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {createPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {configureBankLayout} from '../../server-addons/economy/src/runtime/bank.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {BANK_SETUP_BAYS} from '../../server-addons/economy/src/runtime/bank_setup_layout.js';
import {previewFinishBankSetup,finishBankSetup} from '../../server-addons/economy/src/runtime/bank_setup.js';
import {NativeColumnWitness,readColumnSetup} from '../../server-addons/economy/src/runtime/player_columns.js';
import {readStorageRegistry,storageReady} from '../../server-addons/economy/src/runtime/bank_storage.js';
import {requestBankProtection,bankProtectionReady} from '../../server-addons/economy/src/runtime/bank_protection_bridge.js';
import {EconomyEngine} from '../../server-addons/economy/src/core/engine.js';
import {WorldStoragePort} from '../../server-addons/economy/src/runtime/storage.js';
import {FinancialGateway} from '../../server-addons/economy/src/core/financial_gateway.js';
import {PlayerServices} from '../../server-addons/economy/src/core/player_services.js';
import {storefrontSlots,storefrontRevision,bindStorefront,storefrontBindings} from '../../server-addons/economy/src/runtime/storefronts.js';
import {grantBankRenovation,bankRenovationReady,allowsBankFixturePlacement} from '../../server-addons/economy/src/runtime/bank_renovation.js';
import {BankBayLabelController} from '../../server-addons/economy/src/gameplay/bank_bay_labels.js';
import {BlockPermutation} from '@minecraft/server';
import {readNativeRegistry,writeNativeRegistry} from '../../server-addons/economy/src/runtime/native_registry_store.js';
import {qualifyShelfService} from './shelf_service.js';
declare const __QUAL_BANK_FIXTURE__:boolean;
declare const __QUAL_SHELF_SERVICE__:boolean;
const wait=(ticks:number)=>new Promise<void>(resolve=>system.runTimeout(resolve,ticks));
const assert=(value:unknown,message:string)=>{if(!value)throw Error(message);};
system.run(async()=>{
 const receipt:any={probe:'competitive-native-bank-setup-v1',status:'FAIL',checks:{},errors:[],clientTested:false,stackedLidClientVisualPending:true};let player:any;
 try{
  const d=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('competitive_bank',{dimension:d,from:{x:-32,y:60,z:-32},to:{x:79,y:127,z:79}});await wait(3);
  const origin={x:0,y:80,z:0};world.structureManager.place(BANK_LAYOUT.name,d,origin);await wait(2);
  const waitingCells=[11,15,19,23,27].flatMap(x=>[x-1,x,x+1]).map(x=>({x,y:origin.y+1,z:17}));
  const furniture=waitingCells.map(p=>JSON.stringify(d.getBlock(p)!.permutation.getAllStates())+d.getBlock(p)!.typeId);
  player=gameTest.spawnSimulatedPlayer({dimension:d,x:16,y:82,z:18},'SetupOperator',GameMode.Creative);await wait(3);
  receipt.operatorPermissionLevel=player.playerPermissionLevel;
  assert(player.playerPermissionLevel===PlayerPermissionLevel.Operator,'Native simulated player did not receive scoped operator permission');
  configureBankLayout(BANK_LAYOUT);const platform=createPlatform();platform.bank.register(player,16,80,18);platform.bank.setMaintenance(player,true);
  const state=platform.bank.getState()!,operator=platform.account(player),services=platform.services!;
  const port={assertAuthorized:()=>{assert(player.isValid&&player.playerPermissionLevel===PlayerPermissionLevel.Operator&&platform.bank.isMaintenance(),'Native operator setup authorization changed');},
   publishServices:(r:any)=>services.register(r,operator,services.gateway.nextSequence(`columns_register:${operator}`),Date.now()),
   verifyServices:(r:any)=>JSON.stringify(services.registry())===JSON.stringify(r),progress:(_done:number)=>{}};
  const bad=BANK_SETUP_BAYS[39].units[3].b,target=d.getBlock({x:bad.x,y:origin.y+bad.y,z:bad.z})!;
  target.setType('minecraft:stone');let refused=false;
  try{previewFinishBankSetup(state);}catch{refused=true;}
  assert(refused&&world.getDynamicProperty('economy:finish_bank_setup')===undefined,'Occupied target wrote a setup journal or was adopted');
  const first=BANK_SETUP_BAYS[0].units[0].a;assert(d.getBlock({x:first.x,y:origin.y+first.y,z:first.z})!.isAir,'Occupied preflight changed another target');target.setType('minecraft:air');
  receipt.checks.occupiedPreflightNoWrites=true;
  let stop=false;
  try{await finishBankSetup(state,{...port,assertAuthorized:()=>{port.assertAuthorized();if(stop)throw Error('EXPECTED_INTERRUPT');},progress:done=>{if(done===1)stop=true;}});}catch(error){assert(String(error).includes('EXPECTED_INTERRUPT'),'Unexpected interruption failure');}
  assert(readColumnSetup(state).columns[0].units.length===1,'First verified pair did not persist');
  const registry=await finishBankSetup(state,port);
  assert(registry.phase==='READY'&&registry.columns.length===40&&registry.columns.every(c=>c.units.length===4),'Native160pair registry incomplete');
  assert(readStorageRegistry(state)?.units.length===120&&storageReady(state,BANK_LAYOUT.storagePairs),'Native market120view not ready');
  const witness=new NativeColumnWitness();
  for(const column of registry.columns)for(const unit of column.units){const w=witness.queryUnitWitness(state.dimension,unit);assert(w.size===54&&w.halvesMatched&&w.emptySlotsCount===54,'Native stacked-pair proof failed');}
  const large={...registry,columns:registry.columns.map(c=>({...c,units:c.units.map(u=>({...u,a:{x:u.a.x+29999000,y:u.a.y,z:u.a.z-29999000},b:{x:u.b.x+29999000,y:u.b.y,z:u.b.z-29999000}}))}))};
  writeNativeRegistry('economy:qualification_large_registry',large);assert(JSON.stringify(readNativeRegistry('economy:qualification_large_registry'))===JSON.stringify(large),'Large-coordinate native registry paging lost data');
  receipt.checks.nativeLargeCoordinatePagedRegistry=true;receipt.checks.native160StackedPairsAnd120Plus40Registry=true;receipt.checks.interruptedSetupReusesVerifiedPairs=true;
  const customer='native_setup_customer';platform.engine.getOrCreateAccount(customer,'Setup customer');assert(platform.engine.activateBankCard(customer).ok,'Card activation failed independently of shelves');
  const binding=services.enable(customer,'REQUESTS',1,Date.now());assert(binding.columnId===registry.columns[0].columnId,'First service column allocation failed');
  assert(services.registry()!.columns.filter(c=>c.columnId===binding.columnId).length===1,'Duplicate native column identity');
  receipt.checks.cardAndServiceIndependentOfShelves=true;
  requestBankProtection(state,true,BANK_LAYOUT);await wait(22);
  assert(bankProtectionReady(state,BANK_LAYOUT),'Actual Land Claim and Grave acknowledgements missing');
  receipt.checks.realClaimAndGraveAcknowledgements=true;
  if(__QUAL_BANK_FIXTURE__){
    const slots=storefrontSlots(state),first=slots[0];player.teleport(first.approach,{dimension:d});
    const lease=grantBankRenovation(state,player,first.slotId,port.assertAuthorized);await wait(5);
    assert(bankRenovationReady(player.id,lease.nonce),'Actual Land Claim renovation acknowledgement missing');
    assert(allowsBankFixturePlacement(state,player,first.counter,'economy:market_stall')&&allowsBankFixturePlacement(state,player,first.shelf,'minecraft:birch_shelf'),'Approved two-cell placement scope missing');
    assert(!allowsBankFixturePlacement(state,player,{...first.counter,x:first.counter.x+1},'economy:market_stall')&&!allowsBankFixturePlacement(state,player,first.counter,'minecraft:chest'),'Placement lease widened its scope');
    receipt.checks.realRenovationAckAndExactScope=true;
    for(let i=0;i<slots.length;i++){
      const slot=slots[i];d.getBlock(slot.counter)!.setType('economy:market_stall');
      d.getBlock(slot.shelf)!.setPermutation(BlockPermutation.resolve('minecraft:birch_shelf' as string,{'minecraft:cardinal_direction':slot.facing}));
      bindStorefront(state,{bayNumber:i+1,slotId:slot.slotId,expectedRevision:storefrontRevision(state),operatorId:operator,now:Date.now()},port.assertAuthorized,()=>false);
      assert(platform.bank.stallAt(d.getBlock(slot.counter)!)?.id===BANK_SETUP_BAYS[i].stallId&&platform.bank.stallAt(d.getBlock(slot.shelf)!)?.id===BANK_SETUP_BAYS[i].stallId,'Counter/shelf did not route to identical stable shop');
    }
    assert(storefrontBindings(state).length===40,'All40native bindings not persisted');
    const rogue=d.getBlock({x:6,y:81,z:20})!;assert(rogue.isAir,'Rogue-copy test cell changed');rogue.setType('economy:market_stall');assert(platform.bank.stallAt(rogue)===undefined,'Copied counter obtained service rights');rogue.setType('minecraft:air');
    const controller=new BankBayLabelController();controller.refresh(platform,[player]);await wait(1);
    let shapes=world.primitiveShapesManager.getShapes();assert(shapes.length>0&&shapes.length<=40&&!shapes.some(s=>/Market [ABC]|Item Requests|Setup customer/.test(String((s as any).text))),'Ground floor leaked private storage labels');
    const publicCount=shapes.length;player.teleport({x:16,y:94,z:20},{dimension:d});controller.refresh(platform,[player]);await wait(1);shapes=world.primitiveShapesManager.getShapes();
    assert(shapes.length===200&&shapes.some(s=>String((s as any).text).includes('Setup customer')),'Upstairs Operator did not receive the200storage labels/assigned owner');
    player.teleport({x:40,y:82,z:20},{dimension:d});controller.refresh(platform,[player]);await wait(1);assert(world.primitiveShapesManager.getShapes().length===0,'Outside bank viewer retained native labels');
    controller.refresh(platform,[]);assert(world.primitiveShapesManager.getShapes().length===0,'Empty native viewer pool became globally visible');
    receipt.labelShapes={publicCount,staffCount:200,outsideCount:0,maximum:world.primitiveShapesManager.maxShapes};receipt.checks.nativeBankFloorSeparatedLabels=true;controller.clear();player.teleport(first.approach,{dimension:d});
    receipt.checks.nativeFortyCounterShelfRoutesAndLabels=true;receipt.simulatedPlacementInputQualified=false;
    requestBankProtection(state,false,BANK_LAYOUT);await wait(5);assert(bankProtectionReady(state,BANK_LAYOUT),'Updated40shelf/counter fixture acknowledgements missing');
    receipt.checks.updatedFixtureProtection=true;
    assert(waitingCells.every((p,i)=>JSON.stringify(d.getBlock(p)!.permutation.getAllStates())+d.getBlock(p)!.typeId===furniture[i]),'Waiting chairs or armrests changed');receipt.checks.waitingChairsAndArmrestsPreserved=true;
  }
  if(__QUAL_BANK_FIXTURE__&&!__QUAL_SHELF_SERVICE__)await qualifySetupUsability(platform,player,receipt);
  platform.bank.refreshDisplays();
  for(const spec of BANK_LAYOUT.tellers){const location={x:spec.x,y:origin.y+spec.y,z:spec.z};assert(d.getEntities({type:spec.typeId,location,maxDistance:.5}).some(e=>platform.bank.isTeller(e)),'Native authorized teller missing');}
  const commissioned=platform.bank.commission(player,true);assert(commissioned==='ready'&&platform.engine.getBankCommission()?.commissioned&&!platform.bank.isMaintenance(),'Native commission did not open');
  receipt.checks.fiveAuthorizedTellersAndCommission=true;
  if(__QUAL_SHELF_SERVICE__)await qualifyShelfService(platform,player,receipt);
  platform.bank.setMaintenance(player,true);
  const unit=registry.columns[0].units[0],chest=d.getBlock(unit.a)!.getComponent('minecraft:inventory')!.container!;chest.setItem(0,new ItemStack('minecraft:diamond',7));
  const cold=new EconomyEngine(new WorldStoragePort(),{} as any,{} as any,{storageBackend:'cow'});assert(cold.initialize().ok,'Native financial root cold load failed');
  const restored=new PlayerServices(new FinancialGateway(cold),witness);
  await finishBankSetup(state,{...port,publishServices:()=>{throw Error('Occupied setup may not republish');},verifyServices:r=>JSON.stringify(restored.registry())===JSON.stringify(r)});
  assert(chest.getItem(0)?.amount===7&&restored.binding(customer)?.columnId===binding.columnId,'Cold reuse changed goods or ownership');
  receipt.checks.coldRegistryAndOccupiedReuse=true;receipt.sourceTemplate=BANK_LAYOUT.structureHash;receipt.clientNonOpServiceQualified=false;receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));receipt.errorStack=(error as Error)?.stack;}
 finally{try{player?.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
