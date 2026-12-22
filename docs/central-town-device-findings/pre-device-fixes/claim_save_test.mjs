import assert from 'node:assert/strict';import {test} from 'node:test';import {readFileSync} from 'node:fs';import vm from 'node:vm';
const V=process.env.VENDOR;const {hudClientPrelude}=await import(V+'/../../../tests/helpers/hud_client_inline.mjs');
test('breaking and placing blocks in a claim writes nothing at once, and the periodic save keeps the log',()=>{
 const props=new Map();let writes=0;const sig=()=>new Proxy({},{get(t,k){return t[k]??={cb:[],subscribe(c){this.cb.push(c)}}}});
 const world={beforeEvents:sig(),afterEvents:sig(),getPlayers:()=>[],getDynamicProperty:k=>props.get(k),setDynamicProperty:(k,v)=>{writes++;v===undefined?props.delete(k):props.set(k,v)}};
 const c=vm.createContext({world,console,Map,Set,Date,Math,system:{run:f=>f(),runInterval(){}},DATA_KEY:'claims',DEFAULT_CLAIM_LIMIT:3,DEFAULT_MAX_CLAIM_SIZE_X:50,DEFAULT_MAX_CLAIM_SIZE_Z:50,MAX_PLAYER_CLAIM_SIZE:64,DEFAULT_CLAIM_TOOL:'minecraft:feather',CLAIM_DEPTH:20,INSPECTOR_TOOL:'minecraft:stick',CLICK_DELAY_MS:0,PROTECTED_BLOCKS:new Set(),SHOW_BORDER_PARTICLES_ON_ENTRY:false,HEAL_IN_CLAIMS:false,isAdmin:()=>false,visualizeClaim(){}});
 for(const n of ['database.js','team-bases.js','civic-arena-combat.js','bank-bridge.js','combat-policy.js','protection-manager.js']){const s=readFileSync(`${V}/${n}`,'utf8').replace(/^import .*;\r?$/gm,'').replace(/^export /gm,'');vm.runInContext(n==='protection-manager.js'?hudClientPrelude()+s:s,c)}
 const a=vm.runInContext('loadAllData();({ALL_DATA,initializeProtection,saveAllDataIfChanged,loadAllData})',c);a.initializeProtection();
 a.ALL_DATA.claims.push({id:1,owner:'Owner',name:'H',min:{x:0,z:0},max:{x:9,z:9},baseY:64,flags:{},members:[],visitors:[]});a.saveAllDataIfChanged();writes=0;
 const player={name:'Owner'},ev=i=>({player,block:{typeId:'minecraft:stone',location:{x:i%9,y:64,z:1},dimension:{id:'minecraft:overworld'}},brokenBlockPermutation:{type:{id:'minecraft:stone'}}});
 for(let i=0;i<40;i++){for(const f of world.afterEvents.playerPlaceBlock.cb)f(ev(i));for(const f of world.afterEvents.playerBreakBlock.cb)f(ev(i));}
 assert.equal(writes,0,`${writes} world writes for 80 block events`);
 assert.equal(a.saveAllDataIfChanged(),true);assert.ok(writes>0);a.loadAllData();
 assert.equal(vm.runInContext('ALL_DATA.claims[0].logs.length',c),25);
});
