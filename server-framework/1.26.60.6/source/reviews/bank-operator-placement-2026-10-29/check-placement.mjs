import fs from 'node:fs';import assert from 'node:assert/strict';
const s=fs.readFileSync(new URL('./main.staged.js',import.meta.url),'utf8');
const a=s.indexOf('    world18.beforeEvents.playerPlaceBlock.subscribe((event) => {'),b=s.indexOf('    world18.beforeEvents.explosion.subscribe',a);
let cb,maintenance=true;const state={dimension:'minecraft:overworld',bounds:{min:{x:0,y:0,z:0},max:{x:40,y:40,z:40}}};
new Function('world18','getState','getActiveLayout','isOperator','isMaintenance','isExtractionHazard','isDestructiveItem',s.slice(a,b))({beforeEvents:{playerPlaceBlock:{subscribe:f=>cb=f}}},()=>state,()=>({layoutVersion:2}),p=>p.operator,()=>maintenance,t=>/hopper|piston|rail/.test(t),t=>t==='minecraft:tnt');
for(const [label,opts,blocked] of [['barrel',{},false],['quartz',{type:'minecraft:quartz_block'},false],['shelf',{type:'minecraft:birch_shelf'},false],['untagged',{tag:false},true],['nonoperator',{op:false},true],['open bank',{maint:false},true],['hopper',{type:'minecraft:hopper'},true],['piston',{type:'minecraft:piston'},true],['rail',{type:'minecraft:rail'},true],['no bypass outside bank',{edge:true,type:'minecraft:barrel'},true]]){
 maintenance=opts.maint??true;const e={cancel:false,face:'East',player:{operator:opts.op??true,hasTag:()=>opts.tag??true},block:{dimension:{id:'minecraft:overworld'},location:{x:opts.edge?40:5,y:5,z:5}},permutationToPlace:{type:{id:opts.type??'minecraft:barrel'}}};cb(e);assert.equal(e.cancel,blocked,label);
}
console.log('PASS: 10 placement permissions, barrel/shelf/quartz and boundary/hazard cases');
const l=fs.readFileSync(new URL('./protection-manager.staged.js',import.meta.url),'utf8');const la=l.indexOf('    world.beforeEvents.playerPlaceBlock.subscribe'),lb=l.indexOf('    world.beforeEvents.explosion.subscribe',la);let claim;
new Function('world','unavailable','getClaimAt','isAdmin','PlayerPermissionLevel','system',l.slice(la,lb))({beforeEvents:{playerPlaceBlock:{subscribe:f=>cb=f}}},()=>false,()=>claim,()=>false,{Operator:2},{run:()=>{}});
for(const [name,owner,op,tag,blocked] of [['Central Bank','Server',2,true,false],['Central Bank','Server',1,true,true],['Central Bank','Server',2,false,true],['Private Home','OtherPlayer',2,true,true]]){claim={name,owner,members:[]};const e={cancel:false,player:{name:'ManualCoin7571',playerPermissionLevel:op,hasTag:()=>tag},block:{location:{x:5,y:5,z:5},dimension:{id:'minecraft:overworld'}}};cb(e);assert.equal(e.cancel,blocked,name);}
console.log('PASS: 4 claim placement permission/scope cases');
