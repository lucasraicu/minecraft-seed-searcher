// Separate TEST ledger namespace; never used by gameplay or released packs.
import {ItemStack} from '@minecraft/server';
import {EconomyEngine} from '../../src/core/engine.js';
import {WorldStoragePort} from '../../src/runtime/storage.js';
import {MinecraftInventory} from '../../src/runtime/inventory.js';
import {crownAuctionWindow} from '../../src/core/auction_calendar.js';
import {prepareNativeCrownDelivery} from '../../src/runtime/crown_delivery.js';
const prefix='qualification_auction_faults:';
export function auctionFaultStore(){
 const port=new WorldStoragePort();
 return {loadShard:key=>port.loadShard(prefix+key),saveShard:(key,value)=>port.saveShard(prefix+key,value),deleteShard:key=>port.deleteShard(prefix+key),listShardKeys:filter=>port.listShardKeys(prefix+(filter??'')).map(key=>key.slice(prefix.length))};
}
export function runNativeAuctionFailureCases(a,b){
 const assert=(value,message)=>{if(!value)throw Error(message);};
 const base=auctionFaultStore(),inventory=new MinecraftInventory();let fail=false;
 const store={...base,saveShard:(key,value)=>{if(fail)throw Error('INJECTED_POST_DELIVERY_SAVE_FAILURE');base.saveShard(key,value);}};
 const engine=new EconomyEngine(store,{},inventory,{storageBackend:'cow'});assert(engine.initialize().ok,'Native fault namespace initialization failed');
 const ac=a.getComponent('minecraft:inventory').container,bc=b.getComponent('minecraft:inventory').container;
 for(const [player,owner] of [[a,'native_a'],[b,'native_b']]){
  const container=player.getComponent('minecraft:inventory').container;for(let slot=0;slot<container.size;slot++)container.setItem(slot,undefined);
  container.setItem(0,new ItemStack('minecraft:diamond',64));assert(engine.deposit(owner,64).ok&&engine.activateBankCard(owner).ok,'Actual fault fixture diamond funding failed');
 }
 const date='2026-10-26',first=crownAuctionWindow(date,14),last=crownAuctionWindow(date,24);
 assert(engine.configureCrownCalendar('operator','native_fault_requalification',date,first.startEpochMs).ok,'Native fault calendar failed');
 const claims=[];
 for(const [owner,window] of [['native_b',first],['native_a',last]]){
  const opened=engine.openCrownAuction(window.startEpochMs);assert(opened.ok&&opened.value,'Native fault lot failed to open');
  assert(engine.bidCrownAuction(owner,opened.value.id,10,1,opened.value.revision,window.startEpochMs+1).ok,'Native fault bid failed');
  assert(engine.settleCrownAuction(opened.value.id,window.settlementEpochMs).ok,'Native fault settlement failed');claims.push(engine.getLedger().auctionClaims.get(`claim:${opened.value.id}`));
 }
 let allowed=0;const partial=prepareNativeCrownDelivery(b,14,()=>++allowed<=2,true);
 assert(!engine.deliverCrownClaim('native_b',claims[0].id,partial,first.settlementEpochMs).ok&&engine.getLedger().auctionClaims.get(claims[0].id).status==='BLOCKED','Partial actual bundle delivery was not held');
 const exact=prepareNativeCrownDelivery(a,24,()=>true,true),deliver=exact.deliver;
 const interrupted={...exact,deliver:id=>{const result=deliver(id);assert(result==='DELIVERED','Failure must follow actual physical delivery');fail=true;return result;}};
 assert(!engine.deliverCrownClaim('native_a',claims[1].id,interrupted,last.settlementEpochMs).ok&&engine.isFrozen(),'Post-delivery persistence failure was not fenced');
 const cold=new EconomyEngine(base,{},inventory,{storageBackend:'cow'});assert(cold.initialize().ok,'Fault namespace cold root failed');
 let writes=0;
 for(const claim of claims)assert(!cold.deliverCrownClaim(claim.winnerAccountId,claim.id,{day:claim.day,manifest:'no replay',hasCapacity:true,nativeQualified:true,deliver:()=>{writes++;return 'DELIVERED';}},claim.settledAt+1).ok,'Uncertain actual claim replay was accepted');
 assert(writes===0&&cold.getDiagnostics().invariantHolds,'Native fault recovery wrote duplicate rewards or broke backing');
 let swords=0;for(let slot=0;slot<ac.size;slot++)if(ac.getItem(slot)?.typeId==='minecraft:diamond_sword')swords+=ac.getItem(slot).amount;
 assert(swords===1,'Native post-write failure did not leave exactly one original sword');
 return {claims:claims.map(claim=>({id:claim.id,day:claim.day,winnerAccountId:claim.winnerAccountId,settledAt:claim.settledAt})),nativeWritesOnReplay:writes,actualSwordCount:swords};
}
