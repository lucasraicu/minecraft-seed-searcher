// Node with mocked Bedrock calls. Measures script work only, not native call or tick cost.
import {readFileSync} from 'node:fs';import vm from 'node:vm';
const V=process.env.VENDOR,ENTRY=process.env.ENTRY,{hudClientPrelude}=await import(V+'/../../../tests/helpers/hud_client_inline.mjs');
function setup(vendor,n){
 const props=new Map(),sig=()=>new Proxy({},{get(t,k){return t[k]??={cb:[],subscribe(c){this.cb.push(c)}}}});let writes=0;
 const world={beforeEvents:sig(),afterEvents:sig(),getPlayers:()=>[],getDynamicPropertyIds:()=>[],getDynamicProperty:k=>props.get(k),setDynamicProperty:(k,v)=>{writes++;v===undefined?props.delete(k):props.set(k,v)}};
 const c=vm.createContext({world,console,Map,Set,Date,Math,PlayerPermissionLevel:{Operator:2},system:{run:f=>f(),runInterval(){},runTimeout(){},afterEvents:sig()},DATA_KEY:'claims',DEFAULT_CLAIM_LIMIT:3,DEFAULT_MAX_CLAIM_SIZE_X:50,DEFAULT_MAX_CLAIM_SIZE_Z:50,MAX_PLAYER_CLAIM_SIZE:64,DEFAULT_CLAIM_TOOL:'minecraft:feather',CLAIM_DEPTH:20,INSPECTOR_TOOL:'minecraft:stick',CLICK_DELAY_MS:0,PROTECTED_BLOCKS:new Set(),SHOW_BORDER_PARTICLES_ON_ENTRY:false,HEAL_IN_CLAIMS:false,isAdmin:()=>false,visualizeClaim(){}});
 for(const f of ['database.js','team-bases.js','civic-arena-combat.js','bank-bridge.js','combat-policy.js','protection-manager.js']){const s=readFileSync(`${vendor}/${f}`,'utf8').replace(/^import .*;\r?$/gm,'').replace(/^export /gm,'');vm.runInContext(f==='protection-manager.js'?hudClientPrelude()+s:s,c)}
 const a=vm.runInContext('loadAllData();({ALL_DATA,initializeProtection,saveAllDataIfChanged})',c);a.initializeProtection();
 for(let i=0;i<n;i++)a.ALL_DATA.claims.push({id:i+1,owner:'P'+i,name:'Base '+i,min:{x:i*70,z:0},max:{x:i*70+63,z:63},baseY:64,members:['A','B'],banned:[],flags:{},visitors:[],logs:Array.from({length:25},(_,k)=>({player:'P'+i,block:'deepslate_tiles',x:1234,y:-12,z:-5678,time:1766400000000+k}))});
 a.saveAllDataIfChanged();
 const g=vm.runInContext('(()=>{'+readFileSync(ENTRY,'utf8').replace(/^import .*$/gm,'').replace(/^export /gm,'')+';return {hurtGuard,bucketGuard}})()',c);
 return {world,g,writes:()=>writes};
}
const time=(n,f)=>{for(let i=0;i<Math.min(n,2000);i++)f(i);const t=performance.now();for(let i=0;i<n;i++)f(i);return +((performance.now()-t)/n*1000).toFixed(2)};
const dimension={id:'minecraft:overworld'},guest={typeId:'minecraft:player',name:'Guest',playerPermissionLevel:1};
for(const n of [10,60,120,300]){
 const s=setup(process.env.NEWVENDOR,n),o=setup(V,n);
 const victim={typeId:'minecraft:cow',location:{x:n*70-20,y:64,z:5},dimension,matches:()=>false},far={...victim,location:{x:-999,y:64,z:5}};
 const ev=i=>({player:{name:'P1'},block:{typeId:'minecraft:stone',location:{x:70+i%60,y:64,z:1},dimension},brokenBlockPermutation:{type:{id:'minecraft:stone'}}});
 const brk=w=>i=>{for(const f of w.afterEvents.playerBreakBlock.cb)f(ev(i))};
 console.log(JSON.stringify({claims:n,us:{hitInClaim:time(50000,()=>s.g.hurtGuard({hurtEntity:victim,damageSource:{cause:'entityAttack',damagingEntity:guest}})),hitWilderness:time(50000,()=>s.g.hurtGuard({hurtEntity:far,damageSource:{cause:'entityAttack',damagingEntity:guest}})),mobFallDamage:time(50000,()=>s.g.hurtGuard({hurtEntity:far,damageSource:{cause:'fall'}})),bucket:time(50000,()=>s.g.bucketGuard({player:guest,block:{location:{x:-999,y:64,z:1},dimension},blockFace:'East',itemStack:{typeId:'minecraft:lava_bucket'}})),otherClick:time(50000,()=>s.g.bucketGuard({player:guest,block:{location:{x:1,y:64,z:1},dimension},blockFace:'East',itemStack:{typeId:'minecraft:stone'}})),breakOld:time(400,brk(o.world)),breakNew:time(20000,brk(s.world))}}));
}
