/** Paired bank test. Only the disposable bank seed may run this entry. */
import {world,system,GameMode,ItemStack,PlayerPermissionLevel,type Player} from '@minecraft/server';
// @ts-ignore GameTest is available only in the isolated native test pack
import * as gameTest from '@minecraft/server-gametest';
import {createPlatform,type EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {configureBankLayout} from '../../server-addons/economy/src/runtime/bank.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {StallPlacement,type StallPosition} from '../../server-addons/economy/src/runtime/stall_placement.js';
import {storefrontBindings,storefrontRevision,unbindStorefront,inspectStorefrontSlot} from '../../server-addons/economy/src/runtime/storefronts.js';
import {requestBankProtection,bankProtectionReady} from '../../server-addons/economy/src/runtime/bank_protection_bridge.js';
import {captureGrace,restoreGrace} from './team_grace_service.js';
import {assert,wait} from './native_support.js';

const checkpointKey='qualification:self_serve_checkpoint';
function fund(platform:EconomyPlatform,player:Player) {
 const account=platform.account(player),inv=player.getComponent('minecraft:inventory')!.container!;
 assert(!inv.getItem(35),'Native stall funding slot occupied');
 inv.setItem(35,new ItemStack('minecraft:diamond',4));
 assert(platform.engine.deposit(account,4).ok&&platform.engine.activateBankCard(account).ok,'Native seller funding or card failed');
 return account;
}
function chooseEmpty(platform:EconomyPlatform,place:StallPlacement,account:string,receipt:any):StallPosition {
 const bank=platform.bank.getState()!,available=place.positions(bank,account);
 const empty=available.find(row=>!row.legacy);
 if(empty)return empty;
 // Older stopped seeds may include all forty operator fixtures. Retire only a
 // verified unassigned, stock-free fixture in this disposable research world.
 const first=available.find(row=>row.legacy);assert(first,'No unowned disposable fixture available');
 const link=storefrontBindings(bank).find(row=>row.slotId===first.slot.slotId)!;
 const guard=()=>!platform.engine.getLedger().stalls.has(link.stallId)&&
  !platform.services!.bindings().some(row=>row.stallId===link.stallId)&&platform.canRelinkStorefront?.(link.stallId)===true;
 assert(guard(),'Fixture still has storage or sample ownership');
 inspectStorefrontSlot(bank,link.slotId,true);
 unbindStorefront(bank,link,storefrontRevision(bank),guard);
 const dim=world.getDimension(bank.dimension);
 dim.getBlock(first.slot.shelf)!.setType('minecraft:air');dim.getBlock(first.slot.counter)!.setType('minecraft:air');
 receipt.disposableSeedFixtureRetired=link.slotId;
 const spot=place.positions(bank,account,{slotId:link.slotId})[0];
 assert(spot&&!spot.legacy,'Could not prepare bare native floor');
 return spot;
}
async function standInAisle(player:Player,spot:StallPosition,receipt:any){
 const {approach,counter}=spot.slot,dim=player.dimension;
 const dx=approach.x-counter.x,dz=approach.z-counter.z;
 player.teleport({x:approach.x+.5+dx,y:approach.y,z:approach.z+.5+dz},{dimension:dim});
 await wait(3);
 receipt.counterOccupants=dim.getEntities({location:counter,volume:{x:.999,y:1.999,z:.999}}).map(e=>({type:e.typeId,location:e.location}));
}
export function runStallProbe(phase:'capture'|'restore'):void {
 system.run(async()=>{
  const receipt:any={phase:'competitive_stall_'+phase,probe:'competitive-integrated-v1',status:'FAIL',checks:{},errors:[],clientTested:false,fixtureOnly:true};
  let actor:Player|undefined;
  try{
   const dim=world.getDimension('minecraft:overworld');
   await world.tickingAreaManager.createTickingArea('competitive_stall_'+phase,{dimension:dim,from:{x:-32,y:60,z:-32},to:{x:79,y:127,z:79}});
   await wait(3);configureBankLayout(BANK_LAYOUT);
   const p=createPlatform(),bank=p.bank.getState();assert(bank&&p.engine.getBankCommission()?.commissioned,'Verified disposable commissioned bank required');
   p.isNativeSelfServeQualified=()=>true;receipt.fixtureReadinessOverride=true;
   actor=gameTest.spawnSimulatedPlayer({dimension:dim,x:18,y:82,z:18},'NativeStall'+phase,GameMode.Creative);
   assert(actor,'Missing native buyer');await wait(3);
   const player=actor;assert(player.playerPermissionLevel===PlayerPermissionLevel.Operator,'Fixture needs a native operator');
   requestBankProtection(bank,false,BANK_LAYOUT);await wait(22);assert(bankProtectionReady(bank,BANK_LAYOUT),'Bank lacks current native protection');
   const place=new StallPlacement(p),service=p.services!,authority=()=>assert(player.isValid&&p.account(player)===account,'Buyer account changed');
   const account=p.account(player);
   if(phase==='capture'){
    p.bank.setMaintenance(player,false);await captureGrace(p,player,receipt);fund(p,player);
    const spot=chooseEmpty(p,place,account,receipt),balance=p.engine.getAccount(account)!.coins;
    await standInAisle(player,spot,receipt);
    const enable=service.enable.bind(service),release=p.canRelinkStorefront;
    let boundary=false;
    service.enable=()=>{boundary=true;throw Error('Injected interruption before debit');};
    p.canRelinkStorefront=()=>false; // retain exact partial state until a clean stop
    try{place.build(player,account,bank,spot,10,authority);}catch(error){receipt.buildError=String(error);}
    service.enable=enable;
    const link=storefrontBindings(bank).find(row=>row.slotId===spot.slot.slotId);
    assert(boundary&&link&&link.linkedBy===account,'Fixture did not reach the real link before debit: '+receipt.buildError);
    inspectStorefrontSlot(bank,link.slotId,true);
    assert(!p.engine.getLedger().stalls.has(link.stallId)&&p.engine.getAccount(account)!.coins===balance,'Incomplete native build charged or opened a shop');
    p.bank.setMaintenance(player,true);p.canRelinkStorefront=release;
    const checkpoint={slot:link.slotId,stall:link.stallId,account,balance};
    world.setDynamicProperty(checkpointKey,JSON.stringify(checkpoint));
    receipt.checks.nativeSelfServePrechargeInterrupted=true;
   }else{
    const raw=world.getDynamicProperty(checkpointKey);assert(typeof raw==='string','Missing original stopped checkpoint');
    const saved=JSON.parse(raw);
    assert(p.bank.isMaintenance(),'Stopped partial placement should remain in maintenance until inspection');
    inspectStorefrontSlot(bank,saved.slot,true);
    assert(storefrontBindings(bank).some(row=>row.slotId===saved.slot&&row.linkedBy===saved.account),'Stopped link missing');
    assert(p.engine.getAccount(saved.account)?.coins===saved.balance&&!p.engine.getLedger().stalls.has(saved.stall),'Cold pending build charged the buyer');
    p.bank.setMaintenance(player,false);place.reconcile(bank);place.reconcile(bank);
    const bare=()=>{const s=inspectStorefrontSlot(bank,saved.slot,false);return dim.getBlock(s.counter)?.isAir&&dim.getBlock(s.shelf)?.isAir&&!storefrontBindings(bank).some(row=>row.slotId===saved.slot);};
    assert(bare()&&p.engine.getAccount(saved.account)?.coins===saved.balance,'Cold rollback left fixture, link or debit');receipt.checks.nativeSelfServeStoppedRollback=true;
    fund(p,player);const before=p.engine.getAccount(account)!.coins;
    const open=()=>{const spot=place.positions(bank,account,{slotId:saved.slot})[0];assert(spot&&!spot.legacy,'No native bare spot');return spot;};
    const spot=open();await standInAisle(player,spot,receipt);
    place.build(player,account,bank,spot,10,authority);
    const link=storefrontBindings(bank).find(row=>row.slotId===saved.slot);
    assert(link&&p.engine.getLedger().stalls.get(link.stallId)?.ownerAccountId===account,'Native claimed shop has the wrong owner');inspectStorefrontSlot(bank,saved.slot,true);
    place.reconcile(bank);assert(p.engine.getAccount(account)!.coins===before-10,'Native shop charged other than ten coins');
    assert(p.engine.abandonStall(account,link.stallId).ok,'Native shop release failed');place.reconcile(bank);assert(bare(),'Released shop did not return to bare floor');
    const reopened=open();place.build(player,account,bank,reopened,0,authority);inspectStorefrontSlot(bank,saved.slot,true);
    assert(p.engine.getAccount(account)!.coins===before-10&&p.engine.getLedger().stalls.get(link.stallId)?.ownerAccountId===account,'Existing paid bay charged again or changed owner');
    receipt.checks.nativeSelfServeBuiltChargedAndReleased=true;
    await restoreGrace(p,receipt);
   }
   assert(p.engine.getDiagnostics().invariantHolds,'Native stall transaction broke conservation');receipt.status='PASS';
  }catch(error){receipt.errors.push(String(error));receipt.errorStack=(error as Error)?.stack;}
  finally{try{(actor as any)?.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
 });
}
