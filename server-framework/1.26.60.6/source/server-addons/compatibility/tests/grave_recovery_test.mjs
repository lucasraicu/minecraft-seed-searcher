import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const code=fs.readFileSync(new URL('../vendor/grave/scripts/grave-recovery.js',import.meta.url),'utf8');
const {observeGrave,recoverGrave,discardGraveContents}=await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
function item(typeId,amount=1,extra={}){return {typeId,amount,isStackable:!typeId.includes('sword'),
 getLore:()=>[],isStackableWith(other){return this.isStackable&&this.typeId===other.typeId;},...extra};}
class Container{
 constructor(size=4){this.size=size;this.slots=new Map();}
 getItem(slot){const found=this.slots.get(slot);return found?{...found}:undefined;}
 setItem(slot,value){if(value)this.slots.set(slot,value);else this.slots.delete(slot);}
 transferItem(slot,to){
  const source=this.getItem(slot);if(!source)return;
  for(let i=0;i<to.size&&source.amount;i++){
   const target=to.getItem(i);
   if(target&&target.isStackableWith(source)){
    const amount=Math.min(64-target.amount,source.amount);
    to.setItem(i,{...target,amount:target.amount+amount});source.amount-=amount;
   }
  }
  for(let i=0;i<to.size&&source.amount;i++)if(!to.getItem(i)){to.setItem(i,{...source});source.amount=0;}
  this.setItem(slot,source.amount?source:undefined);return source.amount?source:undefined;
 }
}
function fixture(){
 const source=new Container(),destination=new Container(1),props=new Map();
 const grave={id:'grave1',hasTag:owner=>owner==='owner',getComponent:()=>({container:source}),
  getDynamicProperty:key=>props.get(key),setDynamicProperty:(key,value)=>props.set(key,value)};
 const player={id:'owner',typeId:'minecraft:player',getComponent:()=>({container:destination})};
 return {source,destination,grave,player,props};
}
test('partial transfer fills an existing stack and retains leftovers with no drops',()=>{
 const f=fixture();f.source.setItem(0,item('minecraft:carrot',16));f.destination.setItem(0,item('minecraft:carrot',60));
 const result=recoverGrave(f.grave,f.player,observeGrave(f.grave,f.player));
 assert.deepEqual(result,{transferred:4,empty:false});assert.equal(f.source.getItem(0).amount,12);assert.equal(f.destination.getItem(0).amount,64);
});
test('full inventory retains everything and a later attempt transfers a nonstackable original',()=>{
 const f=fixture(),sword=item('minecraft:diamond_sword',1,{nameTag:'My sword',customData:'native data'});
 f.source.setItem(2,sword);f.destination.setItem(0,item('minecraft:stone',64));
 assert.deepEqual(recoverGrave(f.grave,f.player,observeGrave(f.grave,f.player)),{transferred:0,empty:false});
 f.destination.setItem(0,undefined);
 assert.deepEqual(recoverGrave(f.grave,f.player,observeGrave(f.grave,f.player)),{transferred:1,empty:true});
 assert.equal(f.destination.getItem(0).customData,'native data');
});
test('only the owner can observe, recover or discard',()=>{
 const f=fixture();f.source.setItem(0,item('minecraft:diamond',3));const observed=observeGrave(f.grave,f.player),foreign={...f.player,id:'visitor'};
 assert.throws(()=>observeGrave(f.grave,foreign),/owner/);
 assert.throws(()=>recoverGrave(f.grave,foreign,observed),/owner/);
 assert.throws(()=>discardGraveContents(f.grave,foreign,observed),/owner/);assert.equal(f.source.getItem(0).amount,3);
});
test('stale forms and repeated recovery cannot transfer or discard new contents',()=>{
 const f=fixture();f.source.setItem(0,item('minecraft:diamond',3));const observed=observeGrave(f.grave,f.player);
 f.source.setItem(0,item('minecraft:diamond',4));assert.throws(()=>discardGraveContents(f.grave,f.player,observed),/changed/);
 const fresh=observeGrave(f.grave,f.player);recoverGrave(f.grave,f.player,fresh);
 assert.throws(()=>recoverGrave(f.grave,f.player,fresh),/changed/);assert.equal(f.destination.getItem(0).amount,4);
});
for(const afterWrite of [false,true])test(`failed native move ${afterWrite?'after':'before'} writing fences retry, including a new observation`,()=>{
 const f=fixture();f.source.setItem(0,item('minecraft:diamond',3));const move=f.source.transferItem.bind(f.source);
 f.source.transferItem=(...args)=>{if(afterWrite)move(...args);throw Error('native fault');};
 assert.throws(()=>recoverGrave(f.grave,f.player,observeGrave(f.grave,f.player)),/native fault/);
 assert.throws(()=>observeGrave(f.grave,f.player),/held/);
 assert.equal(f.destination.getItem(0)?.amount??0,afterWrite?3:0);
 assert.equal(f.source.getItem(0)?.amount??0,afterWrite?0:3);
});
test('confirmed discard empties only the grave, never grants inventory items',()=>{
 const f=fixture();f.source.setItem(0,item('minecraft:diamond',3));f.source.setItem(3,item('minecraft:diamond_sword'));
 assert.deepEqual(discardGraveContents(f.grave,f.player,observeGrave(f.grave,f.player)),{empty:true});
 assert.equal(f.source.slots.size,0);assert.equal(f.destination.slots.size,0);
});
test('failed discard leaves a durable fence and no blind retry',()=>{
 const f=fixture();f.source.setItem(0,item('minecraft:diamond',3));f.source.setItem=()=>{throw Error('write failed');};
 assert.throws(()=>discardGraveContents(f.grave,f.player,observeGrave(f.grave,f.player)),/write failed/);
 assert.throws(()=>observeGrave(f.grave,f.player),/held/);assert.equal(f.source.getItem(0).amount,3);
});
