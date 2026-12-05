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
test('item icons show the real texture and never a misleading generic fallback',()=>{
 assert.equal(friendlyItemName('minecraft:dark_oak_log'),'Dark Oak Log');
 assert.equal(itemIcon('minecraft:diamond'),'textures/items/diamond');
 assert.equal(itemIcon('diamond_sword'),'textures/items/diamond_sword','bare ids resolve as vanilla');
 assert.equal(itemIcon('minecraft:cobblestone'),'textures/blocks/cobblestone');
 assert.equal(itemIcon('minecraft:oak_log'),'textures/blocks/log_oak');
 assert.equal(itemIcon('minecraft:water_bucket'),'textures/items/bucket_water');
 assert.equal(itemIcon('minecraft:golden_apple'),'textures/items/apple_golden');
 assert.equal(itemIcon('minecraft:red_dye'),'textures/items/dye_powder_red');
 assert.equal(itemIcon('minecraft:zombie_spawn_egg'),'textures/items/spawn_eggs/spawn_egg_zombie');
 assert.equal(itemIcon('minecraft:bow'),'textures/items/bow_standby');
 assert.equal(itemIcon('economy:bank_card'),'textures/items/bank_card');
 assert.equal(itemIcon('minecraft:unknown_variant'),'textures/items/paper','unknown ids use the generic item label');
 assert.equal(itemIcon('othermod:widget'),'textures/items/paper');
});
import {CROWN_LOTS} from '../../src/core/auction_calendar.js';
test('every Crown Auction lot item has a real icon',()=>{
 const missing=CROWN_LOTS.flatMap(lot=>lot.items.map(item=>item.typeId)).filter(id=>!itemIcon(id));
 assert.deepEqual(missing,[]);
});
