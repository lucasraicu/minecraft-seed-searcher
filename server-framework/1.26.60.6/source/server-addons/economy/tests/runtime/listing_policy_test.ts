import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ListingGuardedInventory} from '../../src/runtime/listing_guarded_inventory.js';
import {listingBlockReason} from '../../src/core/listing_policy.js';

const BLOCKED=[
 'effect99:key','effect99:admin_key','effect99:grave','effect99:stone_grave','effect99:golden_netherite_grave',
 'ba:advancements_book','ba:definitions_placeholder',
 'economy:bank_card','economy:bounty_compass','economy:storage_builder','economy:admin_tool',
];

test('grave items, the advancements book and economy items can never be listed',()=>{
 const inventory=new ListingGuardedInventory();
 for(const typeId of BLOCKED){
  assert.ok(listingBlockReason(typeId),`${typeId} has a reason`);
  const check=inventory.isSupportedItem({typeId,amount:1} as any);
  assert.equal(check.supported,false,`${typeId} is rejected by the listing gate`);
  assert.equal(check.reason,listingBlockReason(typeId),'players see the plain-language reason');
 }
 assert.ok(listingBlockReason(' Effect99:Key '),'case and whitespace do not bypass the rule');
});

test('ordinary items stay listable',()=>{
 const inventory=new ListingGuardedInventory();
 for(const typeId of ['minecraft:diamond','minecraft:enchanted_book','minecraft:compass','minecraft:book']){
  assert.equal(listingBlockReason(typeId),undefined);
  assert.equal(inventory.isSupportedItem({typeId,amount:1} as any).supported,true,typeId);
 }
});
