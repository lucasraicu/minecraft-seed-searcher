import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';

const canonical=readFileSync(new URL('../shared/menu-inventory.js',import.meta.url),'utf8');
const {afterMenuInventoryChange}=await import('data:text/javascript;base64,'+Buffer.from(canonical).toString('base64'));

function fixture() {
    const queue=[], writes=[], slots=[{typeId:'minecraft:stone',amount:8},undefined];
    const inventory={size:slots.length,getItem:slot=>slots[slot],setItem:(slot,item)=>{writes.push(slot);slots[slot]=item;}};
    const player={isValid:true,getComponent:()=>({container:inventory})};
    return {player,slots,writes,queue,run:change=>afterMenuInventoryChange(player,cb=>queue.push(cb),change)};
}
test('Grave ships the shared inventory helper byte for byte',()=>{
    const grave=readFileSync(new URL('../vendor/grave/scripts/menu-inventory.js',import.meta.url),'utf8');
    assert.equal(grave,canonical);
});
test('a later redraw touches only changed slots and cannot restore an item moved away',async()=>{
    const f=fixture();let performed=0;
    const pending=f.run(()=>{performed++;f.slots[1]={typeId:'minecraft:diamond',amount:3};return 'saved';});
    assert.equal(performed,0);f.queue.shift()();assert.equal(await pending,'saved');
    f.slots[1]=undefined;
    f.queue.shift()();assert.deepEqual(f.writes,[1]);assert.equal(f.slots[1],undefined);
    assert.equal(f.slots[0].amount,8);assert.equal(performed,1);
});
test('a disconnect prevents a transfer; partial effects refresh without replay',async()=>{
    const f=fixture();let performed=0;
    const cancelled=f.run(()=>performed++);f.player.isValid=false;
    f.queue.shift()();await assert.rejects(cancelled,/left/);assert.equal(performed,0);
    f.player.isValid=true;
    const partial=f.run(()=>{performed++;f.slots[0].amount=7;throw Error('held');});
    f.queue.shift()();await assert.rejects(partial,/held/);f.queue.shift()();
    assert.equal(performed,1);assert.deepEqual(f.writes,[0]);assert.equal(f.slots[0].amount,7);
});

test('redraw reads fresh offhand equipment after a change to the bound item',async()=>{
    const f=fixture(),inventory=f.player.getComponent();
    const slots=new Map([['Offhand',{typeId:'economy:bank_card',amount:1,getDynamicPropertyIds:()=>[]}]]);
    const refreshed=[];
    const equipment={getEquipment:slot=>slots.get(slot),setEquipment:(slot,item)=>refreshed.push([slot,item])};
    f.player.getComponent=id=>id==='minecraft:equippable'?equipment:inventory;
    const pending=f.run(()=>slots.set('Offhand',{typeId:'economy:bank_card',amount:1,
        getDynamicPropertyIds:()=>['owner'],getDynamicProperty:()=>'one'}));
    f.queue.shift()();await pending;
    slots.delete('Offhand');
    f.queue.shift()();assert.deepEqual(refreshed,[['Offhand',undefined]]);assert.deepEqual(f.writes,[]);
});
test('one unreadable display fingerprint does not prevent a transfer or redraw other unchanged slots',async()=>{
    const f=fixture();
    f.slots[0].getLore=()=>{throw Error('unavailable');};
    const pending=f.run(()=>{f.slots[1]={typeId:'minecraft:paper',amount:1};return 7;});
    f.queue.shift()();assert.equal(await pending,7);f.queue.shift()();
    assert.deepEqual(f.writes,[1]);
});
