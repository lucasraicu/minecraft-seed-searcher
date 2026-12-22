import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cargoFromListing,cargoRemaining,cargoClaimable,validateRecoveryCargo} from '../../src/core/market_recovery.js';
import type {ListingCatalog} from '../../src/core/market_listing.js';
function listing():ListingCatalog{return {version:1,name:'Six-component Pack',offers:[],components:Array.from({length:6},(_,i)=>({quantity:1,nativeMaxStack:1,identity:`exact-${i}`,preview:{typeId:'minecraft:shield',amount:1,nameTag:`Shield ${i}`,damage:i}})),stock:Array.from({length:16},(_,i)=>({copyId:`copy_${i}`,escrowSlotKeys:Array.from({length:6},(_,j)=>`esc_copy_${i}_component_${j}`)}))};}
test('one bounded recovery represents all96pieces without multiplying six metadata definitions',()=>{
 const original=listing(),cargo=cargoFromListing(original);assert.equal(cargo.pieces.length,96);assert.equal(cargo.components.length,6);assert.equal(cargoRemaining(cargo),96);assert.equal(cargoClaimable(cargo),true);cargo.components[0].preview={...cargo.components[0].preview,nameTag:'Changed copy'};assert.equal(original.components[0].preview.nameTag,'Shield 0');
});
test('confirmed components are never claimable again while untouched or blocked components retain separate evidence',()=>{
 const cargo=cargoFromListing(listing());cargo.pieces[0].phase='CLAIMED';cargo.pieces[0].delivered=1;cargo.pieces[1].phase='BLOCKED';cargo.pieces[2].phase='INTENT';assert.equal(cargoRemaining(cargo),95);assert.equal(cargoClaimable(cargo),true);
 for(const piece of cargo.pieces.slice(3)){piece.phase='CLAIMED';piece.delivered=piece.count;}assert.equal(cargoRemaining(cargo),2);assert.equal(cargoClaimable(cargo),false);validateRecoveryCargo(cargo);
});
test('duplicated custody, fabricated completed quantities and display addresses cannot be recovered as sale stock',()=>{
 for(const mutate of [(c:ReturnType<typeof cargoFromListing>)=>{c.pieces[1].escrowSlotKey=c.pieces[0].escrowSlotKey;},(c:ReturnType<typeof cargoFromListing>)=>{c.pieces[0].phase='CLAIMED';},(c:ReturnType<typeof cargoFromListing>)=>{c.pieces[0].delivered=2;},(c:ReturnType<typeof cargoFromListing>)=>{c.pieces[0].escrowSlotKey='display:sample';}]){const cargo=cargoFromListing(listing());mutate(cargo);assert.throws(()=>validateRecoveryCargo(cargo));}
});
