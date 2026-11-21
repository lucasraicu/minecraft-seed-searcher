// Disposable engine qualification only. Never ship this pack to players.
import { world, system, BlockPermutation, ItemStack } from '@minecraft/server';
const wait = ticks => new Promise(resolve => system.runTimeout(resolve, ticks));
world.afterEvents.worldLoad.subscribe(() => system.runTimeout(async () => {
  const result = { probe: 'native-double-chest-v1', pairs: [], errors: [] };
  const dimension = world.getDimension('overworld');
  const manager = world.tickingAreaManager;
  const area = 'economy_chest_probe';
  try {
    await manager.createTickingArea(area, { dimension, from: {x:4096,y:250,z:4096}, to: {x:4127,y:270,z:4111} });
    for (const [index, facing] of [2,3,4,5].entries()) {
      const a = {x:4098 + index*6,y:260,z:4098};
      const b = {...a, ...(facing < 4 ? {x:a.x+1} : {z:a.z+1})};
      for (const p of [a,b]) {
        dimension.getBlock({...p,y:p.y-1}).setType('minecraft:stone');
        dimension.getBlock({...p,y:p.y+1}).setType('minecraft:air');
        dimension.getBlock(p).setPermutation(BlockPermutation.resolve('minecraft:chest',{facing_direction:facing}));
      }
      await wait(4);
      const ca=dimension.getBlock(a).getComponent('inventory').container;
      const cb=dimension.getBlock(b).getComponent('inventory').container;
      const record={facing,a,b,sizes:[ca.size,cb.size],slots:[],method:'setPermutation'};
      for (const slot of [0,26,27,53]) {
        if(slot >= ca.size) continue;
        const stack=new ItemStack('minecraft:paper',1);stack.nameTag=`probe-${index}-${slot}`;
        ca.setItem(slot,stack);
        const aliases=[];
        for(let j=0;j<cb.size;j++) if(cb.getItem(j)?.nameTag===stack.nameTag) aliases.push(j);
        record.slots.push({slot,aliases,read:ca.getItem(slot)?.nameTag===stack.nameTag});
      }
      record.joined54=ca.size===54 && cb.size===54 && record.slots.every(r=>r.read && r.aliases.length===1 && r.aliases[0]===r.slot);
      result.pairs.push(record);
      ca.clearAll();cb.clearAll();
    }
    result.passed=result.pairs.length===4 && result.pairs.every(p=>p.joined54);
  } catch(error) { result.errors.push(String(error));result.passed=false; }
  finally {
    try { manager.removeTickingArea(area); } catch {}
    console.warn('[ECONOMY_RECEIPT] '+JSON.stringify(result));
  }
}, 20));
