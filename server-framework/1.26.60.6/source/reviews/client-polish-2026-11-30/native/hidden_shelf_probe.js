import { BlockPermutation, ItemStack, StructureSaveMode, system, world } from '@minecraft/server';

const wait = ticks => new Promise(resolve => system.runTimeout(resolve, ticks));
const check = (value, message) => { if (!value) throw Error(message); };
const shelf = {x:120,y:80,z:120};
const key = 'economy:hidden_shelf_checkpoint';
const snapshot = index => `economy:hidden_shelf_${index}`;
const inv = holder => holder.getComponent('minecraft:inventory').container;
const label = item => [item.typeId, item.amount, item.nameTag, item.getLore(),
    item.getComponent('minecraft:durability')?.damage ?? 0, item.getDynamicPropertyIds().includes('economy:witness') ? item.getDynamicProperty('economy:witness') : ''];

async function capture(d, receipt) {
    const block = d.getBlock(shelf), top = d.getBlock({...shelf,y:81});
    const source = d.getBlock({x:115,y:80,z:115});
    check(block.isAir && top.isAir && source.isAir,'Disposable fixture positions are occupied');
    d.getBlock({...shelf,y:78}).setType('minecraft:stone');
    d.getBlock({...shelf,y:79}).setType('minecraft:stone');
    source.setType('minecraft:chest');
    block.setType('minecraft:birch_shelf');
    const first = new ItemStack('minecraft:shield',1), second = new ItemStack('minecraft:diamond',1);
    first.nameTag='First original'; first.setLore(['Shelf witness A']); first.getComponent('minecraft:durability').damage=7;
    first.setDynamicProperty('economy:witness','survives restore');
    second.nameTag='Second original'; second.setLore(['Shelf witness B']);
    const originals=[label(first),label(second)];
    const stock=inv(source);stock.setItem(0,first);stock.setItem(1,second);
    const stage={x:117,y:80,z:117}, feeder=d.getBlock({...stage,y:81});
    check(d.getBlock(stage).isAir && feeder.isAir,'Private staging space occupied');
    d.getBlock({...stage,y:79}).setType('minecraft:stone');
    d.getBlock(stage).setType('minecraft:birch_shelf');
    function noDrops(){
        check(top.isAir && !d.getEntities({type:'minecraft:item',location:shelf,maxDistance:12}).length,'Visible hopper or dropped stock');
    }
    const hopper = locked => feeder.setPermutation(BlockPermutation.resolve('minecraft:hopper',{facing_direction:0,toggle_bit:locked}));
    let samples=0;
    function observe(){
        noDrops();
        check(block.typeId==='minecraft:birch_shelf','Public shelf disappeared');
        world.structureManager.createFromWorld(snapshot(samples++),d,shelf,shelf,{includeBlocks:true,includeEntities:false,saveMode:StructureSaveMode.World});
    }
    let hopperTicks=0;
    for(const index of [0,1]){
        check(top.isAir,'Unexpected equipment above shelf');
        if(index===1){
            observe();
            d.runCommand('clone 120 80 120 120 80 120 117 80 117 replace normal');
        }
        hopper(true);
        const input=inv(feeder);stock.moveItem(index,0,input);
        check(!stock.getItem(index) && input.getItem(0)?.nameTag===originals[index][2],'Source move mismatch');
        hopper(false);
        for(let tick=0;tick<40;tick++){
            if(index===1)observe();
            if(input.emptySlotsCount===input.size)break;
            if(index===1)hopperTicks++;
            await wait(1);
        }
        check(input.emptySlotsCount===input.size,'Native hopper retained an item');
        hopper(true);feeder.setType('minecraft:air');
        d.runCommand('clone 117 80 117 117 80 117 120 80 120 replace move');
        check(d.getBlock(stage).isAir,'Private shelf remained');
        noDrops();
        if(index===1)observe();
        for(let t=0;t<3;t++){await wait(1);noDrops();if(index===1)observe();}
    }
    check(stock.emptySlotsCount===stock.size && top.isAir,'Source or temporary hopper was left occupied');
    const state={samples,originals,hopperTicks};
    world.setDynamicProperty(key,JSON.stringify(state));receipt.capture=state;
}
async function restore(d, receipt, state) {
    check(d.getBlock({...shelf,y:81}).isAir,'Hopper survived capture');
    const source=inv(d.getBlock({x:115,y:80,z:115}));
    check(source.emptySlotsCount===source.size,'Source is no longer empty');
    check(d.getBlock({x:117,y:80,z:117}).isAir && d.getBlock({x:117,y:81,z:117}).isAir,'Private workspace survived restore');
    check(!d.getEntities({type:'minecraft:item',location:shelf,maxDistance:12}).length,'Loose stock survived restore');
    const witnessed=[];
    // Test-only snapshots go onto separate witness counters. The actual stopped
    // shelf is drained independently, after exactly one fresh BDS boot.
    for(let i=0;i<=state.samples;i++){
        const actual=i===state.samples;
        const point=actual?shelf:{x:125+i%8*2,y:80,z:125+Math.floor(i/8)*2};
        if(!actual){
            d.getBlock({...point,y:78}).setType('minecraft:stone');
            d.getBlock({...point,y:79}).setType('minecraft:stone');
            const saved=world.structureManager.get(snapshot(i));
            check(saved,'Stopped tick snapshot missing');
            world.structureManager.place(saved,d,point);
        }
        const pos={x:point.x+0.5,y:point.y-0.5,z:point.z+0.5};
        const cart=d.spawnEntity('minecraft:hopper_minecart',pos);
        witnessed.push({cart,pos});
    }
    for(let t=0;t<55;t++){
        for(const {cart,pos} of witnessed){cart.teleport(pos);cart.clearVelocity();}
        await wait(1);
    }
    const counts=[];
    for(const {cart} of witnessed){
        const container=inv(cart), items=[];
        for(let i=0;i<container.size;i++){const item=container.getItem(i);if(item)items.push(label(item));}
        // Order matters. The first original must still occupy the first shelf position.
        check(items.length>=1&&items.length<=2&&JSON.stringify(items)===JSON.stringify(state.originals.slice(0,items.length)),
            'Shelf lost, reordered, duplicated, or altered an original: '+JSON.stringify(items));
        counts.push(items.length);
    }
    check(counts[0]===1&&counts[counts.length-1]===2&&counts[counts.length-2]===2,'Before/after or live restored counts differ');
    check(counts.every((n,i)=>!i||n>=counts[i-1]),'An existing item disappeared during append');
    receipt.counts=counts;receipt.actualRestored=2;receipt.hopperTicks=state.hopperTicks;
}

system.run(async()=>{
    const receipt={probe:'isolated-hidden-shelf-v1',status:'FAIL',errors:[]};
    try{
        const d=world.getDimension('overworld');
        const state=world.getDynamicProperty(key);
        receipt.phase=state?'restore':'capture';
        await world.tickingAreaManager.createTickingArea('hidden_shelf_'+receipt.phase,
            {dimension:d,from:{x:112,y:75,z:112},to:{x:143,y:88,z:143}});
        await wait(4);
        if(state)await restore(d,receipt,JSON.parse(state));else await capture(d,receipt);
        receipt.status='PASS';
    }catch(error){receipt.errors.push(String(error));}
    console.warn('[ECONOMY_RECEIPT] '+JSON.stringify(receipt));
});
