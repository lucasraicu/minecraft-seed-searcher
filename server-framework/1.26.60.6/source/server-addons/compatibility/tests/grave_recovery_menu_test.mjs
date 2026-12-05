import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const uri=source=>`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const recovery=uri(fs.readFileSync(new URL('../vendor/grave/scripts/grave-recovery.js',import.meta.url),'utf8'));
const ui={actions:[],confirmations:[],seen:[],actionHook:undefined,confirmHook:undefined};
globalThis.__graveRecoveryMenuTestUI=ui;
const forms=uri(`const ui=globalThis.__graveRecoveryMenuTestUI;
class Form{constructor(){this.buttons=[];}title(value){this.titleText=value;return this;}body(value){this.bodyText=value;return this;}button(text){this.buttons.push(text);return this;}button1(text){this.btn1=text;return this;}button2(text){this.btn2=text;return this;}}
export class ActionFormData extends Form{async show(){ui.seen.push(this);if(ui.actionHook)await ui.actionHook();return ui.actions.shift()??{canceled:true};}}
export class MessageFormData extends Form{async show(){ui.seen.push(this);if(ui.confirmHook)await ui.confirmHook();return ui.confirmations.shift()??{canceled:true};}}
export const FormCancelationReason={UserBusy:'UserBusy',UserClosed:'UserClosed'};`);
const menuStyle=uri(fs.readFileSync(new URL('../vendor/grave/scripts/menu-style.js',import.meta.url),'utf8').replace("'@minecraft/server-ui'",JSON.stringify(forms)));
const inventoryHelper=uri(fs.readFileSync(new URL('../vendor/grave/scripts/menu-inventory.js',import.meta.url),'utf8'));
const scheduler=uri('export const system={runTimeout:callback=>queueMicrotask(callback)}');
const source=fs.readFileSync(new URL('../vendor/grave/scripts/grave-recovery-menu.js',import.meta.url),'utf8')
 .replace("'@minecraft/server'",JSON.stringify(scheduler)).replace("'./menu-inventory.js'",JSON.stringify(inventoryHelper))
 .replace("'@minecraft/server-ui'",JSON.stringify(forms)).replace("'./grave-recovery.js'",JSON.stringify(recovery)).replace("'./menu-style.js'",JSON.stringify(menuStyle));
const {openGraveRecovery}=await import(uri(source));
function fixture(){
 ui.actions=[];ui.confirmations=[];ui.seen=[];ui.actionHook=ui.confirmHook=undefined;
 const contents=new Map([[0,{typeId:'minecraft:diamond',amount:3,isStackable:true,isStackableWith:other=>other.typeId==='minecraft:diamond'}]]),properties=new Map(),messages=[];
 const inventory={size:1,items:[],getItem(){return this.items[0];},setItem(slot,item){this.items[slot]=item;}};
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
 return {player,grave,container,contents,inventory,messages,hooks,removed:()=>removed,retrieved:()=>retrieved,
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
 const f=fixture();ui.actions.push({selection:2});ui.confirmations.push({selection:0});await f.open();
 assert.equal(f.removed(),1);assert.equal(f.contents.size,0);assert.equal(f.inventory.items.length,0);assert.equal(f.retrieved(),0);
 assert.match(ui.seen[1].bodyText,/3 × Diamond/);assert.match(ui.seen[1].bodyText,/cannot be undone/);
 assert.equal(ui.seen[1].titleText,'Gravestone · Discard items');assert.equal(ui.seen[1].btn1,'§cDiscard 3 items§r');assert.equal(ui.seen[1].btn2,'Keep my gravestone');
});
test('cancelled discard retains all items and marker',async()=>{
 const f=fixture();ui.actions.push({selection:2});ui.confirmations.push({selection:1});await f.open();
 assert.equal(f.contents.size,1);assert.equal(f.removed(),0);
});
test('changed contents during the confirmation cannot be discarded',async()=>{
 const f=fixture();ui.actions.push({selection:2});ui.confirmations.push({selection:0});
 ui.confirmHook=()=>{f.contents.get(0).amount=4;};await f.open();
 assert.equal(f.contents.get(0).amount,4);assert.equal(f.removed(),0);assert.match(f.messages.join(' '),/changed/);
});
test('leaving during a form prevents item movement',async()=>{
 const f=fixture();ui.actions.push({selection:0});ui.actionHook=()=>{f.player.location={x:50,y:64,z:0};};await f.open();
 assert.equal(f.contents.size,1);assert.equal(f.inventory.items.length,0);assert.equal(f.removed(),0);
});

test('the first screen leads with Collect and the leftovers rule, not the item list',async()=>{
 const f=fixture();ui.actions.push({selection:3});await f.open();
 const main=ui.seen[0];
 assert.equal(main.titleText,'Gravestone · Recover');
 assert.deepEqual(main.buttons,['Collect items','View contents (1)','§cRemove gravestone§r','Close']);
 assert.match(main.bodyText,/3 items.* in 1 stack/);assert.match(main.bodyText,/stays safe here/);
 assert.doesNotMatch(main.bodyText,/minecraft:/);
 assert.equal(f.contents.size,1);assert.equal(f.removed(),0);
});
test('View contents shows readable names on pages and returns to the main screen',async()=>{
 const f=fixture();f.container.size=11;
 for(let i=1;i<10;i++)f.contents.set(i,{typeId:'minecraft:iron_ingot',amount:i,isStackable:true,isStackableWith:()=>false});
 f.contents.set(10,{typeId:'minecraft:diamond_sword',nameTag:'§bExcalibur',amount:1});
 ui.actions.push({selection:1},{selection:0},{selection:1},{selection:0});
 await f.open();
 const [, page1, page2, back]=ui.seen;
 assert.equal(page1.titleText,'Gravestone · Contents');
 assert.match(page1.bodyText,/3 × Diamond\n1 × Iron Ingot/);assert.match(page1.bodyText,/Page 1 of 2/);
 assert.deepEqual(page1.buttons,['Next page','Back']);
 assert.match(page2.bodyText,/1 × Excalibur/);assert.deepEqual(page2.buttons,['Previous page','Back']);
 assert.equal(back.titleText,'Gravestone · Recover','Back returns to the main screen');
});

test('Keep my gravestone returns to the recovery screen, where contents can be reviewed',async()=>{
 const f=fixture();ui.actions.push({selection:2},{selection:3});ui.confirmations.push({selection:1});await f.open();
 assert.equal(ui.seen[1].titleText,'Gravestone · Discard items');
 assert.equal(ui.seen[2].titleText,'Gravestone · Recover','back on the recovery screen');
 assert.equal(f.contents.size,1);assert.equal(f.removed(),0);
});
test('closing the discard dialog exits without deleting anything',async()=>{
 const f=fixture();ui.actions.push({selection:2});ui.confirmations.push({canceled:true});await f.open();
 assert.equal(ui.seen.length,2);assert.equal(f.contents.size,1);assert.equal(f.removed(),0);
});
