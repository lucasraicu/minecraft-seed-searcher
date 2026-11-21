import fs from 'node:fs';
import assert from 'node:assert/strict';
const text=fs.readFileSync(new URL('./main.staged.js',import.meta.url),'utf8');
const a=text.indexOf('    world18.beforeEvents.playerBreakBlock.subscribe((event) => {');
const b=text.indexOf('    world18.beforeEvents.playerPlaceBlock.subscribe',a);
const state={dimension:'minecraft:overworld',origin:{x:0,y:0,z:0},bounds:{min:{x:0,y:0,z:0},max:{x:40,y:40,z:40}}};
let callback,maintenance=true,units=[];
new Function('world18','getState','getActiveLayout','readStorageRegistry','isOperator','isMaintenance','system14','showScreenNotice',text.slice(a,b))(
 {beforeEvents:{playerBreakBlock:{subscribe:f=>callback=f}}},()=>state,()=>({layoutVersion:2,storagePairs:[]}),()=>({units}),p=>p.operator,()=>maintenance,{run:()=>{}},()=>{});
const test=(label,opts,blocked)=>{
 maintenance=opts.maintenance??true;units=opts.registered?[{a:{x:5,y:5,z:5},b:{x:6,y:5,z:5}}]:[];
 const event={cancel:false,player:{operator:opts.operator??true,hasTag:()=>opts.tag??true},block:{dimension:{id:'minecraft:overworld'},location:{x:5,y:5,z:5},getComponent:()=>{if(opts.error)throw Error('unreadable');return opts.inventory;}}};
 callback(event);assert.equal(event.cancel,blocked,label);
};
test('tagged operator can break decoration',{},false);
test('ordinary player stays blocked',{operator:false},true);
test('untagged operator stays blocked',{tag:false},true);
test('open bank stays blocked',{maintenance:false},true);
test('registered storage stays blocked',{registered:true},true);
test('filled container stays blocked',{inventory:{container:{size:27,emptySlotsCount:26}}},true);
test('empty container can be removed',{inventory:{container:{size:27,emptySlotsCount:27}}},false);
test('unreadable inventory stays blocked',{error:true},true);
console.log('PASS: 8 bank demolition permission/custody cases');
const land=fs.readFileSync(new URL('./protection-manager.staged.js',import.meta.url),'utf8');
const la=land.indexOf('    world.beforeEvents.playerBreakBlock.subscribe(ev => {');
const lb=land.indexOf('    world.afterEvents.playerBreakBlock.subscribe',la);
let claim={owner:'Server',name:'Central Bank',members:[]};
new Function('world','unavailable','ALL_DATA','DEFAULT_CLAIM_TOOL','activeClaimingPlayers','adminsInClaimMode','getClaimAt','isAdmin','PlayerPermissionLevel','system','showHudNotice',land.slice(la,lb))(
 {beforeEvents:{playerBreakBlock:{subscribe:f=>callback=f}}},()=>false,{globalSettings:{}},'minecraft:wooden_axe',new Set(),new Set(),()=>claim,()=>false,{Operator:2},{run:()=>{}},()=>{});
for(const [name,owner,op,tag,blocked] of [['Central Bank','Server',2,true,false],['Central Bank','Server',1,true,true],['Central Bank','Server',2,false,true],['Private Home','OtherPlayer',2,true,true],['Central Town','Server',2,true,true]]){
 claim={name,owner,members:[]};const ev={cancel:false,player:{name:'ManualCoin7571',playerPermissionLevel:op,hasTag:()=>tag},block:{location:{x:5,y:5,z:5},dimension:{id:'minecraft:overworld'}}};callback(ev);assert.equal(ev.cancel,blocked,name);
}
console.log('PASS: 5 claim bypass scope/permission cases');
