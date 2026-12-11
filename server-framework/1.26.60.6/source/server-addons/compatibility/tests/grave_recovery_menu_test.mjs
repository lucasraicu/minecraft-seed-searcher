import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const uri=source=>`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const recovery=uri(fs.readFileSync(new URL('../vendor/grave/scripts/grave-recovery.js',import.meta.url),'utf8'));
const ui={actions:[],confirmations:[],seen:[],actionHook:undefined,confirmHook:undefined};
globalThis.__graveRecoveryMenuTestUI=ui;
const forms=uri(`const ui=globalThis.__graveRecoveryMenuTestUI;
class Form{constructor(type='action'){this.formType=type;this.buttons=[];this.icons=[];}title(value){this.titleText=value;return this;}body(value){this.bodyText=value;return this;}button(text,icon){this.buttons.push(text);this.icons.push(icon);return this;}button1(text){this.btn1=text;return this;}button2(text){this.btn2=text;return this;}}
export class ActionFormData extends Form{constructor(){super('action');}async show(){ui.seen.push(this);if(ui.actionHook)await ui.actionHook();return ui.actions.shift()??{canceled:true};}}
export class MessageFormData extends Form{constructor(){super('message');}async show(){ui.seen.push(this);if(ui.confirmHook)await ui.confirmHook();return ui.confirmations.shift()??{canceled:true};}}
export const FormCancelationReason={UserBusy:'UserBusy',UserClosed:'UserClosed'};`);
const menuStyle=uri(fs.readFileSync(new URL('../vendor/grave/scripts/menu-style.js',import.meta.url),'utf8').replace("'@minecraft/server-ui'",JSON.stringify(forms)));
const inventoryHelper=uri(fs.readFileSync(new URL('../vendor/grave/scripts/menu-inventory.js',import.meta.url),'utf8'));
const scheduler=uri('export const system={runTimeout:callback=>queueMicrotask(callback)}');
// The real switch reader over a scoreboard the tests control (undefined score = off).
const board={score:undefined,throws:false};globalThis.__graveSwitchBoard=board;
const switchWorld=uri(`const b=globalThis.__graveSwitchBoard;export const world={get scoreboard(){if(b.throws)throw Error('no scoreboard');
 return {getObjective:id=>id==='economy_ui'&&b.score!==undefined?{getScore:p=>p==='custom_menus'?b.score:undefined}:undefined};}};`);
const customMenus=uri(fs.readFileSync(new URL('../vendor/grave/scripts/custom-menus.js',import.meta.url),'utf8').replace("'@minecraft/server'",JSON.stringify(switchWorld)));
const source=fs.readFileSync(new URL('../vendor/grave/scripts/grave-recovery-menu.js',import.meta.url),'utf8')
 .replace("'@minecraft/server'",JSON.stringify(scheduler)).replace("'./menu-inventory.js'",JSON.stringify(inventoryHelper))
 .replace("'@minecraft/server-ui'",JSON.stringify(forms)).replace("'./grave-recovery.js'",JSON.stringify(recovery)).replace("'./menu-style.js'",JSON.stringify(menuStyle))
 .replace("'./custom-menus.js'",JSON.stringify(customMenus));
const customMenusMod=await import(customMenus);
const {openGraveRecovery}=await import(uri(source));
function fixture(){
 ui.actions=[];ui.confirmations=[];ui.seen=[];ui.actionHook=ui.confirmHook=undefined;board.score=undefined;board.throws=false;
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

// Retired v3 cross-pack custom UI bridge: even with a legacy scoreboard mirror = 1,
// Gravestone recovery menus stay stock and emit no custom markers.
const CUSTOM_MARKER_RE=/§r§2§[679]/;
function assertNoCustomMarkers(form){
 for(const value of [form.titleText,form.bodyText,form.btn1,form.btn2,...form.buttons])
  if(value!==undefined)assert.equal(CUSTOM_MARKER_RE.test(value),false,`unexpected custom marker in ${value}`);
}
function stacks(f,n){f.container.size=n;for(let i=1;i<n;i++)f.contents.set(i,{typeId:'minecraft:iron_ingot',amount:i,isStackable:true,isStackableWith:()=>false});}

test('stale scoreboard 1, off, missing, other values and errors all keep the stock recovery screen byte-for-byte',async()=>{
 for(const setup of [b=>{b.score=undefined;},b=>{b.score=0;},b=>{b.score=1;},b=>{b.score=2;},b=>{b.throws=true;}]){
  const f=fixture();setup(board);
  assert.equal(customMenusMod.customMenusEnabled(),board.score===1&&!board.throws);
  ui.actions.push({selection:3});await f.open();
  const main=ui.seen[0];
  assertNoCustomMarkers(main);
  assert.equal(main.formType,'action');
  assert.equal(main.titleText,'Gravestone · Recover');
  assert.deepEqual(main.buttons,['Collect items','View contents (1)','§cRemove gravestone§r','Close']);
  assert.deepEqual(main.icons,['textures/items/paper','textures/items/paper','textures/items/paper','textures/ui/cancel']);
  assert.equal(main.bodyText,"§e3 items§r in 1 stack.\nCollect puts them in your inventory. Anything that doesn't fit stays safe here.");
  assert.equal(f.contents.size,1,'Close moves nothing');assert.equal(f.removed(),0);
 }
});
test('stale score 1: Collect uses stock slot 0 and unchanged recovery rules',async()=>{
 const f=fixture();board.score=1;ui.actions.push({selection:0});await f.open();
 assertNoCustomMarkers(ui.seen[0]);
 assert.equal(f.inventory.items[0].amount,3);assert.equal(f.removed(),1);assert.equal(f.retrieved(),3);
});
test('stale score 1: a full inventory still keeps the grave and its items',async()=>{
 const f=fixture();board.score=1;f.inventory.items.push({typeId:'minecraft:stone',amount:64});ui.actions.push({selection:0});await f.open();
 assertNoCustomMarkers(ui.seen[0]);
 assert.equal(f.contents.get(0).amount,3);assert.equal(f.removed(),0);assert.equal(f.retrieved(),0);
});
test('stale score 1: Remove gravestone uses stock confirm; only selection 0 discards',async()=>{
 for(const [response,discarded,reopens] of [[{selection:0},true,false],[{selection:1},false,true],[{selection:4},false,true],[{canceled:true},false,false]]){
  const f=fixture();board.score=1;ui.actions.push({selection:2},{selection:3});ui.confirmations.push(response);
  await f.open();
  const confirm=ui.seen[1];
  assertNoCustomMarkers(confirm);
  assert.equal(confirm.formType,'message');
  assert.equal(confirm.titleText,'Gravestone · Discard items');
  assert.equal(confirm.btn1,'§cDiscard 3 items§r');assert.equal(confirm.btn2,'Keep my gravestone');
  assert.equal(ui.seen.length,reopens?3:2);
  assert.equal(f.contents.size,discarded?0:1);assert.equal(f.removed(),discarded?1:0);assert.equal(f.retrieved(),0);
 }
});
test('stale score 1: View contents uses stock list pagination and icons, then returns to stock recovery',async()=>{
 const f=fixture();board.score=1;stacks(f,10);ui.actions.push({selection:1},{selection:0},{selection:0},{selection:1},{selection:3});await f.open();
 const [main,page1,page2,backToPage1,backToMain]=ui.seen;
 for(const form of ui.seen)assertNoCustomMarkers(form);
 assert.equal(main.titleText,'Gravestone · Recover');
 assert.equal(page1.titleText,'Gravestone · Contents');
 assert.match(page1.bodyText,/Page 1 of 2/);
 assert.deepEqual(page1.buttons,['Next page','Back']);
 assert.deepEqual(page1.icons,['textures/ui/arrow_right','textures/ui/arrow_left']);
 assert.equal(page2.titleText,'Gravestone · Contents');
 assert.match(page2.bodyText,/Page 2 of 2/);
 assert.deepEqual(page2.buttons,['Previous page','Back']);
 assert.deepEqual(page2.icons,['textures/ui/arrow_left','textures/ui/arrow_left']);
 assert.equal(backToPage1.titleText,'Gravestone · Contents');
 assert.match(backToPage1.bodyText,/Page 1 of 2/);
 assert.equal(backToMain.titleText,'Gravestone · Recover');
 assert.equal(f.contents.size,10);
});
test('busy guard blocks concurrent openings for the same player and releases after close',async()=>{
 const f=fixture();board.score=1;
 let resume;const waiting=new Promise(resolve=>{ui.actionHook=()=>new Promise(r=>{resume=r;resolve();});});
 const first=f.open();await waiting;
 await f.open();
 assert.equal(ui.seen.length,1,'concurrent opening ignored while busy');
 ui.actionHook=undefined;resume();await first;
 ui.actions.push({selection:3});await f.open();
 assert.equal(ui.seen.length,2,'player can reopen after previous menu closes');
});
