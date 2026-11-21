import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const uri=source=>`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const recovery=uri(fs.readFileSync(new URL('../vendor/grave/scripts/grave-recovery.js',import.meta.url),'utf8'));
const ui={actions:[],confirmations:[],seen:[],actionHook:undefined,confirmHook:undefined};
globalThis.__graveRecoveryMenuTestUI=ui;
const forms=uri(`const ui=globalThis.__graveRecoveryMenuTestUI;
class Form{title(value){this.titleText=value;return this;}body(value){this.bodyText=value;return this;}button(){return this;}button1(){return this;}button2(){return this;}}
export class ActionFormData extends Form{async show(){ui.seen.push(this);if(ui.actionHook)await ui.actionHook();return ui.actions.shift()??{canceled:true};}}
export class MessageFormData extends Form{async show(){ui.seen.push(this);if(ui.confirmHook)await ui.confirmHook();return ui.confirmations.shift()??{canceled:true};}}`);
const source=fs.readFileSync(new URL('../vendor/grave/scripts/grave-recovery-menu.js',import.meta.url),'utf8')
 .replace("'@minecraft/server-ui'",JSON.stringify(forms)).replace("'./grave-recovery.js'",JSON.stringify(recovery));
const {openGraveRecovery}=await import(uri(source));
function fixture(){
 ui.actions=[];ui.confirmations=[];ui.seen=[];ui.actionHook=ui.confirmHook=undefined;
 const contents=new Map([[0,{typeId:'minecraft:diamond',amount:3,isStackable:true,isStackableWith:other=>other.typeId==='minecraft:diamond'}]]),properties=new Map(),messages=[];
 const inventory={size:1,items:[],getItem(){return this.items[0];}};
 const container={size:1,getItem:slot=>{const value=contents.get(slot);return value?{...value}:undefined;},
  setItem:(slot,value)=>value?contents.set(slot,value):contents.delete(slot),
  transferItem(slot,to){if(!to.items.length){to.items.push(contents.get(slot));contents.delete(slot);}}};
 const dimension={id:'minecraft:overworld'},location={x:0,y:64,z:0};
 const player={id:'owner',typeId:'minecraft:player',dimension,location,isValid:true,
  getComponent:()=>({container:inventory}),sendMessage:value=>messages.push(value)};
 const grave={id:'grave',hasTag:value=>value==='owner',getComponent:()=>({container}),
  getDynamicProperty:key=>properties.get(key),setDynamicProperty:(key,value)=>properties.set(key,value)};
 let removed=0,retrieved=0;
 const hooks={getGraves:()=>[grave],removeEmpty:()=>removed++,retrieved:(_grave,amount)=>retrieved+=amount};
 return {player,grave,contents,inventory,messages,hooks,removed:()=>removed,retrieved:()=>retrieved,
  open:()=>openGraveRecovery(player,{dimension,location},[grave],hooks)};
}
test('collect puts items into inventory and removes only a verified empty grave',async()=>{
 const f=fixture();ui.actions.push({selection:0});await f.open();
 assert.equal(f.inventory.items[0].amount,3);assert.equal(f.removed(),1);assert.equal(f.retrieved(),3);
});
test('full inventory keeps the grave and items intact',async()=>{
 const f=fixture();f.inventory.items.push({typeId:'minecraft:stone',amount:64});ui.actions.push({selection:0});await f.open();
 assert.equal(f.contents.get(0).amount,3);assert.equal(f.removed(),0);assert.equal(f.retrieved(),0);
});
test('discard needs explicit confirmation and never grants retrieval evidence',async()=>{
 const f=fixture();ui.actions.push({selection:1});ui.confirmations.push({selection:0});await f.open();
 assert.equal(f.removed(),1);assert.equal(f.contents.size,0);assert.equal(f.inventory.items.length,0);assert.equal(f.retrieved(),0);
 assert.match(ui.seen[1].bodyText,/3 × minecraft:diamond/);assert.match(ui.seen[1].bodyText,/cannot be undone/);
});
test('cancelled discard retains all items and marker',async()=>{
 const f=fixture();ui.actions.push({selection:1});ui.confirmations.push({selection:1});await f.open();
 assert.equal(f.contents.size,1);assert.equal(f.removed(),0);
});
test('changed contents during the confirmation cannot be discarded',async()=>{
 const f=fixture();ui.actions.push({selection:1});ui.confirmations.push({selection:0});
 ui.confirmHook=()=>{f.contents.get(0).amount=4;};await f.open();
 assert.equal(f.contents.get(0).amount,4);assert.equal(f.removed(),0);assert.match(f.messages.join(' '),/changed/);
});
test('leaving during a form prevents item movement',async()=>{
 const f=fixture();ui.actions.push({selection:0});ui.actionHook=()=>{f.player.location={x:50,y:64,z:0};};await f.open();
 assert.equal(f.contents.size,1);assert.equal(f.inventory.items.length,0);assert.equal(f.removed(),0);
});
