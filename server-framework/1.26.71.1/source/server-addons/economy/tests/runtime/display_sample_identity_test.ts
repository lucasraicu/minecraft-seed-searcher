import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ItemStack} from '@minecraft/server';
import {prepareDisplaySampleIdentity,markDisplaySample,restoreDisplaySample,displaySampleIdentity} from '../../src/runtime/display_sample_identity.js';
test('unique reversible lore separates identical stackable display samples without unsupported item dynamic properties',()=>{
 const original=new ItemStack('minecraft:diamond',1),a=prepareDisplaySampleIdentity(original,'sample_a'),b=prepareDisplaySampleIdentity(original,'sample_b'),markedA=markDisplaySample(original,a),markedB=markDisplaySample(original,b);
 assert.notDeepEqual(markedA.getLore(),markedB.getLore());assert.equal(markedA.getDynamicPropertyIds().length,0);
 assert.equal(displaySampleIdentity(restoreDisplaySample(markedA,a)),displaySampleIdentity(original));assert.deepEqual(original.getLore(),[]);
});
test('return preserves existing names, lore, durability and dynamic properties rather than reconstructing an item',()=>{
 const original=new ItemStack('minecraft:shield',1);original.nameTag='Original owner shield';original.setLore(['Original lore']);original.getComponent('minecraft:durability')!.damage=7;original.setDynamicProperty('economy:original','retained');
 const identity=prepareDisplaySampleIdentity(original,'sample_shield'),restored=restoreDisplaySample(markDisplaySample(original,identity),identity);
 assert.equal(displaySampleIdentity(restored),displaySampleIdentity(original));assert.equal(restored.nameTag,'Original owner shield');assert.equal(restored.getDynamicProperty('economy:original'),'retained');
});
test('changed metadata, marker or count refuses return rather than creating an original replacement',()=>{
 const original=new ItemStack('minecraft:diamond',1),identity=prepareDisplaySampleIdentity(original,'sample');
 const count=markDisplaySample(original,identity);count.amount=2;assert.throws(()=>restoreDisplaySample(count,identity),/marker changed/);
 const name=markDisplaySample(original,identity);name.nameTag='Changed';assert.throws(()=>restoreDisplaySample(name,identity),/metadata changed/);
 const lore=markDisplaySample(original,identity);lore.setLore(['Foreign']);assert.throws(()=>restoreDisplaySample(lore,identity),/marker changed/);
 const stack=new ItemStack('minecraft:diamond',2);assert.throws(()=>prepareDisplaySampleIdentity(stack,'sample'),/Split one/);
 original.setLore(Array.from({length:20},(_,i)=>String(i)));const full=prepareDisplaySampleIdentity(original,'full'),marked=markDisplaySample(original,full);
 assert.equal(marked.getLore().length,20);assert.equal(displaySampleIdentity(restoreDisplaySample(marked,full)),displaySampleIdentity(original));
});
