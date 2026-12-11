import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';

const canonical=readFileSync(new URL('../shared/menu-inventory.js',import.meta.url),'utf8');
const {afterMenuInventoryChange}=await import('data:text/javascript;base64,'+Buffer.from(canonical).toString('base64'));

function fixture() {
    const queue=[], commands=[], slots=[{typeId:'minecraft:stone',amount:8},undefined];
    const inventory={size:slots.length,getItem:slot=>slots[slot]};
    const player={isValid:true,getComponent:()=>({container:inventory}),
        runCommand:command=>{commands.push(command);return {successCount:1};}};
    return {player,slots,commands,queue,run:change=>afterMenuInventoryChange(player,cb=>queue.push(cb),change)};
}
test('Grave ships the shared inventory helper byte for byte',()=>{
    const grave=readFileSync(new URL('../vendor/grave/scripts/menu-inventory.js',import.meta.url),'utf8');
    assert.equal(grave,canonical);
});
test('an inventory update cannot restore an item moved away before it sends',async()=>{
    const f=fixture();let performed=0;
    const pending=f.run(()=>{performed++;f.slots[1]={typeId:'minecraft:diamond',amount:3};return 'saved';});
    assert.equal(performed,0);f.queue.shift()();assert.equal(await pending,'saved');
    f.slots[1]=undefined;
    f.queue.shift()();assert.equal(f.commands.length,1);assert.equal(f.slots[1],undefined);
    assert.equal(f.slots[0].amount,8);assert.equal(performed,1);
});
test('a disconnect prevents a transfer; partial effects refresh without replay',async()=>{
    const f=fixture();let performed=0;
    const cancelled=f.run(()=>performed++);f.player.isValid=false;
    f.queue.shift()();await assert.rejects(cancelled,/left/);assert.equal(performed,0);
    f.player.isValid=true;
    const partial=f.run(()=>{performed++;f.slots[0].amount=7;throw Error('held');});
    f.queue.shift()();await assert.rejects(partial,/held/);f.queue.shift()();
    assert.equal(performed,1);assert.equal(f.commands.length,1);assert.equal(f.slots[0].amount,7);
});

test('a changed offhand triggers a sync without rewriting equipment',async()=>{
    const f=fixture(),inventory=f.player.getComponent();
    const slots=new Map([['Offhand',{typeId:'economy:bank_card',amount:1,getDynamicPropertyIds:()=>[]}]]);
    const refreshed=[];
    const equipment={getEquipment:slot=>slots.get(slot),setEquipment:(slot,item)=>refreshed.push([slot,item])};
    f.player.getComponent=id=>id==='minecraft:equippable'?equipment:inventory;
    const pending=f.run(()=>slots.set('Offhand',{typeId:'economy:bank_card',amount:1,
        getDynamicPropertyIds:()=>['owner'],getDynamicProperty:()=>'one'}));
    f.queue.shift()();await pending;
    slots.delete('Offhand');
    f.queue.shift()();assert.deepEqual(refreshed,[]);assert.equal(f.commands.length,1);
});
test('one unreadable fingerprint does not prevent a transfer or sync',async()=>{
    const f=fixture();
    f.slots[0].getLore=()=>{throw Error('unavailable');};
    const pending=f.run(()=>{f.slots[1]={typeId:'minecraft:paper',amount:1};return 7;});
    f.queue.shift()();assert.equal(await pending,7);f.queue.shift()();
    assert.equal(f.commands.length,1);
});

test('refresh begins before an asynchronous follow-up finishes and sends once',async()=>{
    const f=fixture();
    let finish;
    const displayWork=new Promise(resolve=>{finish=resolve;});
    const pending=f.run(async afterTransfer=>{
        f.slots[1]={typeId:'minecraft:diamond',amount:3};
        afterTransfer();
        await displayWork;
    });
    f.queue.shift()();
    await Promise.resolve();
    f.queue.shift()();
    assert.deepEqual(f.commands,['loot give @s loot "central_town/economy_inventory_refresh"']);
    finish();
    await pending;
    assert.equal(f.queue.length,0);
});
test('unchanged inventory issues no command',async()=>{
    const f=fixture();
    const pending=f.run(()=>42);
    f.queue.shift()();
    assert.equal(await pending,42);
    assert.equal(f.queue.length,0);
    assert.deepEqual(f.commands,[]);
});
