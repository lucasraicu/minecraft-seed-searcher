import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const code=fs.readFileSync(new URL('../vendor/grave/scripts/combat-log-port.js',import.meta.url),'utf8');
const {createCombatLogPort}=await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const item=(typeId,amount=1,damage=0)=>({typeId,amount,nameTag:'Original',lockMode:'none',keepOnDeath:false,getLore:()=>['Original lore'],getDynamicPropertyIds:()=>[],getDynamicProperty:()=>undefined,getCanDestroy:()=>[],getCanPlaceOn:()=>[],getTags:()=>[],getComponent:id=>id==='durability'?{damage}:undefined});
function fixture(){
 const inventory=new Map(),equipment=new Map(),graveItems=new Map();
 const player={id:'owner',dimension:{id:'minecraft:overworld'},getComponent:id=>id==='inventory'?{container:{size:36,getItem:i=>inventory.get(i)}}:{getEquipment:slot=>equipment.get(slot)}};
 const grave={getComponent:()=>({container:{size:54,getItem:i=>graveItems.get(i)}})};
 const dimension={id:'minecraft:overworld',getBlock:p=>p.y===64?{isSolid:true,typeId:'minecraft:stone'}:{isAir:true,typeId:'minecraft:air'}};
 const world={getDimension:()=>dimension};
 const port=createCombatLogPort(world,{read:()=>undefined},()=>false,['head','chest','legs','feet','offhand'],new Set(['effect99:key']));
 return {port,player,grave,inventory,equipment,graveItems,dimension,world};
}
test('custody observation preserves original stack metadata/slot mapping, excludes portable key and detects missing equipment clears',()=>{
 const f=fixture();f.inventory.set(0,item('minecraft:carrot',16));f.inventory.set(1,item('effect99:key'));f.equipment.set('chest',item('minecraft:diamond_chestplate',1,17));
 const expected=f.port.captureCustody(f.player);assert.deepEqual(expected.map(value=>value.slot),[0,38]);
 f.graveItems.set(0,f.inventory.get(0));f.inventory.delete(0);f.graveItems.set(38,f.equipment.get('chest'));
 assert.equal(f.port.verifyCustody(f.player,f.grave,expected),false);
 f.equipment.clear();assert.equal(f.port.verifyCustody(f.player,f.grave,expected),true);
 f.graveItems.set(38,item('minecraft:diamond_chestplate',1,0));assert.equal(f.port.verifyCustody(f.player,f.grave,expected),false);
});
test('extra grave items or missing original stacks cannot acknowledge whole custody',()=>{
 const f=fixture();f.inventory.set(0,item('minecraft:carrot',16));const expected=f.port.captureCustody(f.player);f.inventory.clear();
 assert.equal(f.port.verifyCustody(f.player,f.grave,expected),false);f.graveItems.set(0,item('minecraft:carrot',16));f.graveItems.set(1,item('minecraft:diamond'));
 assert.equal(f.port.verifyCustody(f.player,f.grave,expected),false);
});
test('safe destination requires loaded air/headroom, solid nonhazardous floor and bank exclusion',()=>{
 const f=fixture(),location={dimension:'minecraft:overworld',x:10,y:65,z:20};assert.equal(f.port.safeLocation(location).y,65);
 f.dimension.getBlock=()=>{throw Error('Unloaded');};assert.equal(f.port.safeLocation(location),undefined);
 f.dimension.getBlock=p=>p.y===64?{isSolid:true,typeId:'minecraft:magma'}:{isAir:true,typeId:'minecraft:air'};assert.equal(f.port.safeLocation(location),undefined);
 const blocked=createCombatLogPort(f.world,{read:()=>undefined},()=>true,[],new Set());assert.equal(blocked.safeLocation(location),undefined);
});
test('stable Grave API without preview isSolid accepts known full cubes but refuses fences and unknown addon blocks',()=>{
 const f=fixture(),location={dimension:'minecraft:overworld',x:10,y:65,z:20};
 for(const typeId of ['minecraft:stone','minecraft:netherrack','minecraft:end_stone']){
  f.dimension.getBlock=p=>p.y===64?{typeId}:{isAir:true,typeId:'minecraft:air'};
  assert.equal(f.port.safeLocation(location)?.y,65);
 }
 for(const typeId of ['minecraft:oak_fence','minecraft:water','other:unknown_floor']){
  f.dimension.getBlock=p=>p.y===64?{typeId}:{isAir:true,typeId:'minecraft:air'};
  assert.equal(f.port.safeLocation(location),undefined);
 }
});
