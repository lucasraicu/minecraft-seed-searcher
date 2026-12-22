import {world,system,GameMode,ItemStack} from '@minecraft/server';
import * as gt from '@minecraft/server-gametest';
const wait=n=>new Promise(r=>system.runTimeout(r,n));
system.run(async()=>{
 const r={status:'FAIL',cases:[],errors:[]};let p;
 try{
  const d=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('stacks',{dimension:d,from:{x:96,y:64,z:96},to:{x:111,y:100,z:111}});await wait(3);
  d.runCommand('fill 96 79 96 111 79 111 stone');
  p=gt.spawnSimulatedPlayer({dimension:d,x:105,y:80,z:104},'CTStacks',GameMode.Survival);await wait(4);
  const inv=p.getComponent('minecraft:inventory').container;
  for(const id of ['diamond','ender_pearl','snowball','egg','bucket','arrow','diamond_sword','potion']){
   const row={id};r.cases.push(row);
   try{
    const s=new ItemStack('minecraft:'+id,1);
    row.max=s.maxAmount;s.amount=255;row.assigned=s.amount;
    inv.setItem(0,s);row.container=inv.getItem(0).amount;
    inv.getSlot(1).setItem(s);row.slot=inv.getItem(1).amount;
    if(row.container!==row.max||row.slot!==row.max)throw Error('clamping mismatch');
    const qty=193;let left=qty,i=2;
    if(row.max>=16){
      while(left){let howMany=Math.min(left,row.max);s.amount=howMany;inv.setItem(i++,s);left-=howMany}
      row.delivered=Array.from({length:i-2},(_,n)=>inv.getItem(n+2).amount).reduce((a,b)=>a+b,0);
      if(row.delivered!==qty)throw Error('quantity loss');
    }
    inv.clearAll();
   }catch(e){r.errors.push(id+': '+String(e))}
  }
  await wait(5); // Drain inventory-change events before disconnecting the simulated player.
  if(!r.errors.length)r.status='PASS';
 }catch(e){r.errors.push(String(e))}finally{try{p?.disconnect()}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(r))}
});
