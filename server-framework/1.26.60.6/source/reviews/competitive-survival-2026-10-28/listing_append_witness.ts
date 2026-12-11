/** Disposable integration witness. Saved one-block structures are observed on the next boot. */
import {StructureSaveMode, world, type Dimension, type Vector3} from '@minecraft/server';
import {restoreDisplaySample, type DisplaySampleIdentity} from '../../server-addons/economy/src/runtime/display_sample_identity.js';
import {SHELF_WORKSPACE} from '../../server-addons/economy/src/runtime/shelf_workspace.js';
import {assert,wait} from './native_support.js';

const checkpointKey = 'qualification:listing_append_frames';
const structureName = (index:number) => 'qualification:listing_append_' + index;
const maxFrames = 48;

export async function captureListingAppend(dimension:Dimension, shelf:Vector3, origin:Vector3,
 append:()=>Promise<void>, identities:()=>DisplaySampleIdentity[]):Promise<number> {
 let frames = 0;
 function observe() {
  assert(frames < maxFrames, 'Native append exceeded the tick witness bound');
  assert(dimension.getBlock(shelf)?.typeId === 'minecraft:birch_shelf', 'Public shelf disappeared');
  assert(dimension.getBlock({...shelf,y:shelf.y+1})?.isAir, 'Unexpected block above the public shelf');
  assert(!dimension.getEntities({type:'minecraft:item', location:shelf, maxDistance:3}).length, 'Loose stock at the public shelf');
  const name = structureName(frames);
  assert(!world.structureManager.get(name), 'A named tick witness already exists');
  world.structureManager.createFromWorld(name, dimension, shelf, shelf, {includeBlocks:true,includeEntities:false,saveMode:StructureSaveMode.World});
  frames++;
 }
 observe();
 let done = false;
 const running = append().then(()=>({ok:true as const}), error=>({ok:false as const,error})).finally(()=>{done=true;});
 try {
  while (!done) { await wait(1); observe(); }
 } finally {
  const outcome = await running;
  if (!outcome.ok) throw outcome.error;
 }
 observe();
 for (const offset of [SHELF_WORKSPACE.shelf,SHELF_WORKSPACE.input]) {
  const point = {x:origin.x+offset.x,y:origin.y+offset.y,z:origin.z+offset.z};
  assert(dimension.getBlock(point)?.isAir, 'Private staging equipment remained after append');
 }
 const originals=identities();
 assert(originals.length===2 && originals[0].sampleId!==originals[1].sampleId, 'Expected two independently borrowed originals');
 const raw=JSON.stringify({frames,originals});
 world.setDynamicProperty(checkpointKey,raw);
 assert(world.getDynamicProperty(checkpointKey)===raw,'Failed to persist native shelf witnesses');
 return frames;
}

export async function verifyListingAppend(dimension:Dimension):Promise<number[]> {
 const raw = world.getDynamicProperty(checkpointKey);
 assert(typeof raw === 'string', 'Stopped append tick witnesses are missing');
 const {frames,originals} = JSON.parse(raw) as {frames:number;originals:DisplaySampleIdentity[]};
 assert(Number.isSafeInteger(frames)&&frames>=3&&frames<=maxFrames&&originals.length===2,'Invalid native append witness checkpoint');
 const witnesses = [];
 for (let i=0;i<frames;i++) {
  const point = {x:-30+2*(i%8), y:120, z:-30+2*Math.floor(i/8)};
  const cells = [point,{...point,y:119},{...point,y:118}].map(p=>dimension.getBlock(p));
  assert(cells.every(cell=>cell?.isAir),'Disposable witness would replace an occupied cell');
  const saved=world.structureManager.get(structureName(i));
  assert(saved,'Stopped structure missing for tick '+i);
  cells[1]!.setType('minecraft:stone');cells[2]!.setType('minecraft:stone');
  world.structureManager.place(saved,dimension,point);
  const position={x:point.x+.5,y:point.y-.5,z:point.z+.5};
  witnesses.push({cart:dimension.spawnEntity('minecraft:hopper_minecart',position),position,cells});
 }
 for(let tick=0;tick<55;tick++){
  for(const {cart,position} of witnesses){cart.teleport(position);cart.clearVelocity();}
  await wait(1);
 }
 const counts=witnesses.map(({cart})=>{
  const inventory=cart.getComponent('minecraft:inventory')!.container!;
  const items=Array.from({length:inventory.size},(_,i)=>inventory.getItem(i)).filter(item=>item!==undefined);
  assert(items.length>=1&&items.length<=2,'A tick lost or duplicated an original');
  items.forEach((item,i)=>restoreDisplaySample(item,originals[i]));
  return items.length;
 });
 assert(counts[0]===1&&counts.at(-1)===2&&counts.every((n,i)=>!i||n>=counts[i-1]),'Tick witnesses show a disappearing or missing item');
 for(const [i,{cart,cells}] of witnesses.entries()){
  cart.getComponent('minecraft:inventory')!.container!.clearAll();cart.remove();
  for(const cell of cells)cell!.setType('minecraft:air');
  world.structureManager.delete(structureName(i));
 }
 return counts;
}
