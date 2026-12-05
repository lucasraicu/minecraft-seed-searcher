import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ActionFormData,MockPlayer,system,world} from './mock_minecraft.js';
import {StallSelection} from '../../src/gameplay/stall_selection.js';
import {storefrontSlots} from '../../src/runtime/storefronts.js';
function fixture(){
 const bank:any={dimension:'minecraft:overworld',origin:{x:0,y:64,z:0},bounds:{min:{x:0,y:62,z:0},max:{x:34,y:90,z:38}}};
 const positions=storefrontSlots(bank).map(slot=>({slot,bay:1,legacy:false}));
 let tick!:()=>void,clears=0,occupants:any[]=[{}],builds=0;
 const shapes:any[]=[];
 system.runInterval=(fn:Function,period:number)=>{assert.equal(period,4);tick=()=>fn();return 91;};system.clearRun=()=>{clears++;};
 (world as any).primitiveShapesManager={addText:(shape:any)=>shapes.push(shape)};(world as any).getDimension=()=>({getEntities:()=>occupants});
 const platform:any={bank:{getState:()=>bank,isMaintenance:()=>false,canUseTeller:()=>true,canMutate:()=>true},engine:{getAccount:()=>({coins:50})},account:(player:any)=>player.id,services:{gateway:{ready:true},binding:()=>undefined}};
 const controller=new StallSelection(platform);controller.placement.reconcile=()=>{};controller.placement.positions=()=>positions;controller.placement.build=()=>{builds++;};
 const join=(id:string)=>{const p:any=new MockPlayer(id,id);p.location={...positions[0].slot.counter};p.isSneaking=false;p.particles=[];p.spawnParticle=(type:string,pos:any)=>p.particles.push(pos);p.playSound=()=>{};controller.start(p);return p;};
 return {controller,shapes,join,tick:()=>tick(),clear:()=>{occupants=[];},get builds(){return builds;},get clears(){return clears;}};
}
test('twenty simultaneous selectors see private hints, up to twelve labels each and at most forty particles per second',()=>{
 const f=fixture(),players=Array.from({length:20},(_,i)=>f.join('p'+i));
 f.tick();f.tick();
 for(const p of players){
  assert.equal(p.particles.length,40);const visible=f.shapes.filter(s=>!s.removed&&s.visibleTo.includes(p));
  assert.ok(visible.length>0&&visible.length<=12);assert.ok(visible.every(s=>s.visibleTo.length===1&&!s.defaultVisibleToAll));p.isValid=false;
 }
 f.tick();assert.equal(f.clears,1);assert.equal(f.builds,0);assert.ok(f.shapes.every(s=>s.removed));
});
test('two buyers accepting the same form can create one hold and one shop only after the cell clears',async()=>{
 const f=fixture(),a=f.join('a'),b=f.join('b'),original=ActionFormData.prototype.show;
 ActionFormData.prototype.show=async()=>({selection:0});
 try{
  f.tick();a.isSneaking=true;b.isSneaking=true;f.tick();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.builds,0);assert.ok(b.messagesSent.some((s:string)=>s.includes('no longer available')));
  f.tick();assert.equal(f.builds,0);f.clear();a.location.x+=1.5;f.tick();assert.equal(f.builds,1);assert.equal(f.clears,1);
 }finally{ActionFormData.prototype.show=original;}
});
test('selection and step-off deadlines, leaving the room and closing the form all stop without a purchase',async()=>{
 const time=Date.now,show=ActionFormData.prototype.show;let now=time();Date.now=()=>now;
 try{
  const f=fixture();f.join('timeout');now+=120000;f.tick();assert.equal(f.clears,1);
  const away=f.join('away');away.location.z=0;f.tick();assert.equal(f.clears,2);
  const close=f.join('close');f.tick();close.isSneaking=true;f.tick();await new Promise(resolve=>setImmediate(resolve));assert.equal(f.clears,3);
  ActionFormData.prototype.show=async()=>({selection:0});const hold=f.join('hold');f.tick();hold.isSneaking=true;f.tick();await new Promise(resolve=>setImmediate(resolve));
  now+=30000;f.clear();f.tick();assert.equal(f.clears,4);assert.equal(f.builds,0);
 }finally{Date.now=time;ActionFormData.prototype.show=show;}
});
