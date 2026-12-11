import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeListing,quoteListing,validateListingCatalog,validateQuantityOffers,type ListingCatalog} from '../../src/core/market_listing.js';
import type {LotRecord} from '../../src/core/types.js';
const lot:LotRecord={lotId:'lot',stallId:'stall',sellerAccountId:'seller',priceCoins:20,count:64,escrowSlotKey:'esc_legacy',itemPreview:{typeId:'minecraft:arrow',amount:64},revision:7,status:'ACTIVE',createdAt:1,updatedAt:1};
function catalog():ListingCatalog{return {version:1,name:'Hunting Pack',components:[{quantity:64,nativeMaxStack:64,identity:'arrow-native',preview:{typeId:'minecraft:arrow',amount:64}},{quantity:1,nativeMaxStack:1,identity:'named-shield-native',preview:{typeId:'minecraft:shield',amount:1,nameTag:'Original shield',damage:7}}],stock:Array.from({length:16},(_,i)=>({copyId:`copy_${i}`,escrowSlotKeys:[`esc_arrow_${i}`,`esc_shield_${i}`]})),offers:[{minimumCopies:2,totalCoins:38},{minimumCopies:3,totalCoins:54}]};}
test('legacy normalization retains its one real slot and whole-lot price without inventing restock or samples',()=>{
 const before=JSON.stringify(lot),normalized=normalizeListing(lot);assert.equal(normalized.stock.length,1);assert.deepEqual(normalized.stock[0].escrowSlotKeys,['esc_legacy']);assert.equal(quoteListing(lot,1).priceCoins,20);assert.equal(quoteListing(lot,1).components[0].quantity,64);assert.throws(()=>quoteListing(lot,2),/complete/);assert.equal(JSON.stringify(lot),before);
});
test('one exact listing quote multiplies every component and charges the saved base price for every copy despite legacy offers',()=>{
 const c=catalog();validateListingCatalog(c,20);const quote=quoteListing(lot,3,c);assert.equal(quote.priceCoins,60);assert.equal(quote.savingCoins,0);assert.deepEqual(quote.components.map(c=>c.quantity),[192,3]);assert.equal(quote.components[1].preview.damage,7);assert.equal(quote.stock.length,3);assert.equal(quoteListing(lot,4,c).priceCoins,80);
 c.offers=[{minimumCopies:2,totalCoins:39}];assert.equal(quoteListing(lot,3,c).priceCoins,60);assert.equal(quoteListing(lot,16,c).priceCoins,320);assert.throws(()=>quoteListing(lot,17,c),/quantity/);
});
test('offers reject excess tiers, stale non-discounts, duplicate quantities and a price drop at any checkout boundary',()=>{
 for(const offers of [[{minimumCopies:2,totalCoins:40}],[{minimumCopies:2,totalCoins:38},{minimumCopies:2,totalCoins:37}],[{minimumCopies:3,totalCoins:21}],[{minimumCopies:2,totalCoins:38},{minimumCopies:3,totalCoins:54},{minimumCopies:4,totalCoins:72},{minimumCopies:5,totalCoins:90}]])assert.throws(()=>validateQuantityOffers(20,offers));
});
test('six component entries may repeat item types but must retain their own real native stack and custody identity',()=>{
 const c=catalog();c.components=Array.from({length:6},(_,i)=>({quantity:1,nativeMaxStack:1,identity:`shield_${i}`,preview:{typeId:'minecraft:shield',amount:1,damage:i}}));c.stock=[{copyId:'one',escrowSlotKeys:Array.from({length:6},(_,i)=>`esc_component_${i}`)}];validateListingCatalog(c,20);assert.equal(quoteListing(lot,1,c).components.length,6);
 c.components.push(c.components[0]);assert.throws(()=>validateListingCatalog(c,20),/six/);c.components.pop();c.components[0].quantity=2;assert.throws(()=>validateListingCatalog(c,20),/quantity/);
});
test('incomplete packs, shared slots, display addresses and contradictory quantities cannot become sale stock',()=>{
 for(const mutate of [(c:ListingCatalog)=>{c.stock[0].escrowSlotKeys.pop();},(c:ListingCatalog)=>{c.stock[1].escrowSlotKeys[0]=c.stock[0].escrowSlotKeys[0];},(c:ListingCatalog)=>{c.stock[0].escrowSlotKeys[0]='display_sample_1';},(c:ListingCatalog)=>{c.components[0].preview={...c.components[0].preview,amount:1};}]){const c=catalog();mutate(c);assert.throws(()=>validateListingCatalog(c,20));}
 const c=catalog(),quote=quoteListing(lot,1,c);quote.stock[0].escrowSlotKeys[0]='changed';quote.components[0].preview={...quote.components[0].preview,typeId:'changed'};assert.equal(c.stock[0].escrowSlotKeys[0],'esc_arrow_0');assert.equal(c.components[0].preview.typeId,'minecraft:arrow');
});

import {EconomyEngine} from '../../src/core/engine.js';
import {LegacyStorageManager} from '../../src/core/storage.js';
import {DEFAULT_ECONOMY_CONFIG} from '../../src/core/types.js';
import {MockStoragePort,MockEscrowPort,MockInventoryPort} from './mock_ports.js';
test('existing financial-root cold load preserves exact pack catalog metadata and still reads unmodified legacy lots',()=>{
 const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort(),engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
 engine.getOrCreateAccount('seller','Seller');
 const c=catalog(),pack:LotRecord={...lot,lotId:'pack',count:65,escrowSlotKey:c.stock[0].escrowSlotKeys[0],catalog:c};
 engine.getLedger().lots.set(pack.lotId,pack);engine.getLedger().lots.set(lot.lotId,{...lot});engine.getOrCreateAccount('checkpoint','Checkpoint');
 const cold=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 assert.deepEqual(cold.getLedger().lots.get('pack')!.catalog,c);assert.equal(cold.getLedger().lots.get('lot')!.catalog,undefined);assert.equal(quoteListing(cold.getLedger().lots.get('pack')!,3,cold.getLedger().lots.get('pack')!.catalog).priceCoins,60);
 assert.equal(cold.getDiagnostics().invariantHolds,true);
});
test('the existing storage validator rejects incomplete pack records instead of silently dropping new custody fields',()=>{
 const validator=new LegacyStorageManager(new MockStoragePort(),DEFAULT_ECONOMY_CONFIG),c=catalog(),pack={...lot,count:65,escrowSlotKey:c.stock[0].escrowSlotKeys[0],catalog:c};
 const valid=validator.validateCowRecord('econ_lot',pack) as LotRecord;assert.deepEqual(valid.catalog,c);valid.catalog!.stock[0].escrowSlotKeys[0]='changed';assert.equal(c.stock[0].escrowSlotKeys[0],'esc_arrow_0');
 assert.throws(()=>validator.validateCowRecord('econ_lot',{...pack,count:64}),/quantities/);
 assert.throws(()=>validator.validateCowRecord('econ_lot',{...pack,escrowSlotKey:'esc_wrong'}),/custody/);
 c.stock[0].escrowSlotKeys.pop();assert.throws(()=>validator.validateCowRecord('econ_lot',pack),/custody/);
});
