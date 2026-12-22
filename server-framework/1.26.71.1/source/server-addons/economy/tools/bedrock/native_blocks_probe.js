import {world,system,BlockPermutation,ItemStack,GameMode,Direction} from '@minecraft/server';
import * as gt from '@minecraft/server-gametest';
const ids=["effect99:blackstone_grave", "effect99:golden_blackstone_grave", "effect99:golden_cross_netherite_grave", "effect99:golden_netherite_grave", "effect99:grave", "effect99:stone_cross_grave", "effect99:stone_grave", "effect99:stone_slab_grave", "effect99:wooden_grave", "economy:job_board", "economy:lottery_terminal", "economy:market_board", "economy:market_stall", "economy:wealth_board", "ba:advancement_lectern"];
const wait=n=>new Promise(r=>system.runTimeout(r,n));
const r={status:'FAIL',blocks:[],errors:[],maxStacks:{}};
system.run(async()=>{
 let p;
 try{
  const d=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('ctblocks',{dimension:d,from:{x:96,y:64,z:96},to:{x:143,y:110,z:143}});await wait(4);
  d.runCommand('fill 96 79 96 143 79 143 stone');
  p=gt.spawnSimulatedPlayer({dimension:d,x:100.5,y:80,z:99.5},'CTBlockMember',GameMode.Survival);await wait(7);
  const inv=p.getComponent('minecraft:inventory').container;
  for(const id of ['diamond','ender_pearl','snowball','egg','bucket','arrow','diamond_sword','potion']){
   try{
    const stack=new ItemStack('minecraft:'+id,1);
    stack.amount=256;
    inv.setItem(1,stack);
    r.maxStacks[id]={max:stack.maxAmount,source:stack.amount,written:inv.getItem(1).amount};
    if(inv.getItem(1).amount>stack.maxAmount)throw Error('excess inventory write');
   }catch(e){r.maxStacks[id]={error:String(e)}}
  }
  for(const [index,id] of ids.entries()){
   const x=100+(index%5)*8,z=100+Math.floor(index/5)*9,place={x,y:80,z};
   const b={id};r.blocks.push(b);
   try{
    const block=d.getBlock(place);block.setPermutation(BlockPermutation.resolve(id));await wait(2);
    b.placed=block.typeId;b.states=block.permutation.getAllStates();b.solid=block.isSolid;
    if(b.placed!==id)throw Error('lost block after placement');
    for(const [k,v] of Object.entries(b.states)){
     if(/direction|rotation|facing/.test(k)){
      const next=typeof v==='number'?(v+1)%4:({north:'east',east:'south',south:'west',west:'north'})[v];
      if(next!==undefined){block.setPermutation(block.permutation.withState(k,next));b.rotation=block.permutation.getState(k);if(b.rotation!==next)throw Error('bad rotation');}
     }
    }
    p.teleport({dimension:d,x:x+.5,y:82,z:z+.5},{dimension:d});await wait(15);
    b.landingY=Number(p.location.y.toFixed(3));
    p.teleport({x:x+.5,y:80,z:z-1.5},{dimension:d});
    p.setItem(new ItemStack('minecraft:diamond_pickaxe',1),0,true);await wait(2);
    b.breakStarted=p.breakBlock(place,Direction.North);
    const tick=system.currentTick;
    for(let i=0;i<75&&block.typeId===id;i++)await wait(1);
    b.ticks=system.currentTick-tick;b.broken=block.isAir;
    p.stopBreakingBlock();await wait(2);
    b.drops=d.getEntities({type:'minecraft:item',location:place,maxDistance:3}).map(e=>{const s=e.getComponent('item').itemStack;return [s.typeId,s.amount]});
   }catch(e){b.error=String(e);r.errors.push(id+' '+b.error)}
  }
  if(!r.errors.length)r.status='PASS';
 }catch(e){r.errors.push(String(e),e.stack)}finally{try{p?.disconnect()}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(r))}
});
