import {readFileSync} from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {test} from 'node:test';
const file=process.env.ENTRY;
function fixture(){
 const subs={},props=new Map(),runs=[],lines=[];
 const signal=n=>({subscribe:f=>(subs[n]??=[]).push(f)});
 const world={beforeEvents:new Proxy({},{get:(_,n)=>signal(n)}),getDynamicPropertyIds:()=>[...props.keys()],setDynamicProperty:(k,v)=>v===undefined?props.delete(k):props.set(k,v)};
 const system={runTimeout:f=>runs.push(f),runInterval:f=>{let live=true;const id={stop:()=>live=false};runs.push(()=>{for(let i=0;live&&i<9999;i++)f();});return id;},clearRun:id=>id.stop(),afterEvents:{scriptEventReceive:signal('script')}};
 const claims=[{baseId:1,owner:'Owner',members:['Friend','Banned'],banned:['Banned'],x:[10,20]},{owner:'Server',name:'Central Bank',x:[40,50]},{owner:'Old',members:[],flags:{interact:true},x:[60,70]}];
 const state={ready:true,throws:false};
 const ctx=vm.createContext({world,system,console:{warn:m=>lines.push(m)},Date,Map,Set,Proxy,PlayerPermissionLevel:{Operator:2},ALL_DATA:{claims},
  isStorageReady:()=>state.ready,getClaimAt:(l,d)=>{if(state.throws)throw Error('x');return d==='minecraft:overworld'?claims.find(c=>l.x>=c.x[0]&&l.x<c.x[1]+1):undefined;},
  ownsBase:(p,c)=>p.name===c.owner,mayUseBase:(p,c)=>p.name===c.owner||(!(c.banned??[]).includes(p.name)&&c.members.includes(p.name)),
  isAdmin:p=>!!p.admin,isBankClaim:c=>c.owner==='Server',
  combatPlayer:s=>s?.damagingEntity?.typeId==='minecraft:player'?s.damagingEntity:s?.damagingProjectile?.owner});
 vm.runInContext(readFileSync(file,'utf8').replace(/^import .*$/gm,'').replace(/^export /gm,''),ctx);
 const fire=(n,e)=>{for(const f of subs[n]??[])f(e);return e.cancel===true;};
 return {subs,props,runs,lines,state,fire};
}
const who=(name,o={})=>({typeId:'minecraft:player',name,playerPermissionLevel:1,getComponent:()=>undefined,...o});
const mob=(id,x,o={})=>({typeId:'minecraft:'+id,isValid:true,location:{x,y:64,z:0},dimension:{id:'minecraft:overworld'},matches:q=>q.families.includes('monster')&&id==='zombie',...o});
const hit=(f,p,v,o={})=>f.fire('entityHurt',{hurtEntity:v,damageSource:{cause:'entityAttack',damagingEntity:p,...o}});
test('outsiders cannot hurt entities in a private claim',()=>{const f=fixture();
 for(const id of ['cow','villager_v2','armor_stand','chest_boat','chest_minecart','wolf','horse'])assert.equal(hit(f,who('Guest'),mob(id,15)),true,id);
 assert.equal(hit(f,who('Banned'),mob('cow',15)),true,'banned member');
 assert.equal(hit(f,undefined,mob('cow',15),{cause:'projectile',damagingProjectile:{owner:who('Guest')}}),true,'arrow');});
test('controls: wilderness, owner, member, staff, monsters, bank, mobs and non-vanilla stay allowed',()=>{const f=fixture();
 assert.equal(hit(f,who('Guest'),mob('cow',5)),false,'wilderness');
 for(const n of ['Owner','Friend'])assert.equal(hit(f,who(n),mob('cow',15)),false,n);
 assert.equal(hit(f,who('A',{admin:true}),mob('cow',15)),false);assert.equal(hit(f,who('O',{playerPermissionLevel:2}),mob('cow',15)),false);
 assert.equal(hit(f,who('Guest'),mob('zombie',15)),false,'self defence');assert.equal(hit(f,who('Guest'),mob('zombie',15,{nameTag:'Pet'})),true,'named');
 assert.equal(hit(f,who('Guest'),mob('cow',45)),false,'bank keeps its own guard');
 assert.equal(hit(f,mob('zombie',15),mob('villager_v2',15)),false,'mob damage');
 assert.equal(hit(f,who('Guest'),{...mob('cow',15),typeId:'effect99:gravestone'}),false,'graves');});
test('explosions and unattributed magic are blocked only inside claims',()=>{const f=fixture();
 for(const cause of ['entityExplosion','blockExplosion','magic']){assert.equal(hit(f,undefined,mob('cow',15),{cause}),true,cause);assert.equal(hit(f,undefined,mob('cow',5),{cause}),false,cause);}
 for(const cause of ['fall','lava','drowning'])assert.equal(hit(f,undefined,mob('cow',15),{cause}),false,cause);});
test('buckets and fire check the clicked and the target cell',()=>{const f=fixture();
 const use=(name,x,face,id,o)=>f.fire('playerInteractWithBlock',{player:who(name,o),block:{location:{x,y:64,z:0},dimension:{id:'minecraft:overworld'}},blockFace:face,itemStack:{typeId:'minecraft:'+id}});
 for(const id of ['lava_bucket','water_bucket','bucket','powder_snow_bucket','cod_bucket','flint_and_steel'])assert.equal(use('Guest',9,'East',id),true,id);
 assert.equal(use('Guest',9,'West','lava_bucket'),false,'away from claim');assert.equal(use('Guest',8,'East','lava_bucket'),false,'one short');
 assert.equal(use('Guest',65,'Up','lava_bucket'),true,'open-interaction claim');
 assert.equal(use('Owner',9,'East','lava_bucket'),false);assert.equal(use('Guest',9,'East','milk_bucket'),false);assert.equal(use('Guest',9,'East','stone'),false);});
test('fails closed on storage loss and errors, without blocking self defence',()=>{const f=fixture();f.state.ready=false;
 assert.equal(hit(f,who('Guest'),mob('cow',5)),true);assert.equal(hit(f,who('Guest'),mob('zombie',5)),false);
 f.state.ready=true;f.state.throws=true;assert.equal(hit(f,who('Guest'),mob('cow',5)),true);hit(f,who('Guest'),mob('cow',5));
 assert.equal(f.lines.filter(l=>l.includes('damage access unavailable')).length,1,'rate limited');});
test('startup reports the guards and removes only old placement keys',()=>{const f=fixture();
 for(let i=0;i<950;i++)f.props.set(`log:minecraft:overworld:${i},64,-3`,'A|1');f.props.set('log:1,2,3','A|1');
 for(const k of ['landclaim_data_head','log:settings','catalog:1,2,3'])f.props.set(k,'keep');
 while(f.runs.length)f.runs.shift()();
 assert.deepEqual([...f.props.keys()],['landclaim_data_head','log:settings','catalog:1,2,3']);
 assert.ok(f.lines.some(l=>l.includes('[CLAIMS_RUNTIME]')&&l.includes('entityHurt')));assert.ok(f.lines.some(l=>l.includes('removed 951')));});
