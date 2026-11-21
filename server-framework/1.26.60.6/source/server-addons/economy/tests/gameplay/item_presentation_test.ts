import {test} from 'node:test';
import assert from 'node:assert/strict';
import {friendlyItemName,itemIcon,searchItemCatalog} from '../../src/gameplay/item_presentation.js';
const ids=['minecraft:oak_log','minecraft:dark_oak_log','minecraft:oak_planks','minecraft:diamond','minecraft:diamond_block'];
test('item search resolves exact names and canonical ids before ambiguous token results',()=>{
 assert.deepEqual(searchItemCatalog(ids,'Oak Log'),['minecraft:oak_log']);
 assert.deepEqual(searchItemCatalog(ids,'minecraft:oak_log'),['minecraft:oak_log']);
 assert.deepEqual(searchItemCatalog(ids,'log'),['minecraft:oak_log','minecraft:dark_oak_log']);
 assert.deepEqual(searchItemCatalog(ids,'oak diamond'),[]);
 assert.deepEqual(searchItemCatalog(ids,''),[]);
 assert.deepEqual(searchItemCatalog(ids,'x'.repeat(81)),[]);
});
test('item presentation preserves friendly names with an explicit generic icon fallback',()=>{
 assert.equal(friendlyItemName('minecraft:dark_oak_log'),'Dark Oak Log');
 assert.equal(itemIcon('minecraft:diamond'),'textures/items/diamond');
 assert.equal(itemIcon('minecraft:unknown_variant'),'textures/items/book_normal');
});
