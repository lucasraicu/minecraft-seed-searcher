import assert from 'node:assert/strict';
// @ts-ignore shared native-shaped runtime fixture
import {world,system,Container,ItemStack,BlockPermutation,mockControl} from '@minecraft/server';
import {RegisteredStorage} from '../../src/core/registered_storage.js';
import {MockStoragePort} from '../core/mock_ports.js';
import {NativeShelfDisplays} from '../../src/runtime/shelf_displays.js';
import {itemFingerprint} from '../../src/runtime/item_fingerprint.js';
import {displaySampleIdentity} from '../../src/runtime/display_sample_identity.js';
export function shelfFixture(){
 mockControl.reset();let clock=1793500000000,qualified=true,throwMove=false,throwRemove=false,created=0;const originals={now:Date.now,timeout:system.runTimeout,entity:(world as any).getEntity,dimension:world.getDimension,players:world.getAllPlayers};Date.now=()=>clock;
 const containers:any[]=[];
 const native=(size:number)=>{const value:any=new Container(size);value.moveItem=(from:number,to:number,target:any)=>{
  const actual=value.getItem(from);if(!actual||target.getItem(to))throw Error('Native move source or target changed');target.setItem(to,actual);value.setItem(from,undefined);
  if(throwMove&&target===top.container){throwMove=false;throw Error('NATIVE_MOVE_REPLY_LOST');}
 };containers.push(value);return value;};
 const shelfItems=native(3),inventory=native(36),blocks=new Map<string,any>(),entities:any[]=[],shelves=new Map<string,any>();let surfaceWrites=0;
 const at=(point:any)=>{const key=`${point.x}/${point.y}/${point.z}`;if(!blocks.has(key)){
  const block:any={typeId:'minecraft:air',permutation:new BlockPermutation('minecraft:air'),location:point,get isAir(){return block.typeId==='minecraft:air';},container:undefined,
   setPermutation(value:any){if(key==='4/3/16'&&value.type.id!=='minecraft:air')surfaceWrites++;if(block.typeId!==value.type.id){block.typeId=value.type.id;if(block.typeId==='minecraft:hopper')block.container=native(5);if(block.typeId==='minecraft:birch_shelf')shelves.set(key,native(3));}block.permutation=value;},
   setType(type:string){block.typeId=type;block.permutation=new BlockPermutation(type);block.container=undefined;if(type==='minecraft:air')shelves.delete(key);},getComponent:()=>block.container?{container:block.container}:undefined};blocks.set(key,block);
 }return blocks.get(key);};
 const counter={x:4,y:1,z:16},shelf={x:4,y:2,z:16},workspace={shelf:{x:18,y:24,z:21},input:{x:18,y:25,z:21}},top=at(workspace.input);shelves.set('4/2/16',shelfItems);at(counter).typeId='economy:market_stall';at(shelf).typeId='minecraft:birch_shelf';at(shelf).permutation=new BlockPermutation('minecraft:birch_shelf',{'minecraft:cardinal_direction':'east'});
 let failClone:string|undefined;
 const dimension:any={id:'minecraft:overworld',getBlock:at,runCommand:(command:string)=>{
  const args=command.split(' '),source={x:+args[1],y:+args[2],z:+args[3]},target={x:+args[7],y:+args[8],z:+args[9]};
  const mode=args.at(-1),from=shelves.get(`${source.x}/${source.y}/${source.z}`);
  assert.equal(args[0],'clone');assert.ok(mode==='move'||mode==='normal');assert.ok(from);
  at(target).setPermutation(at(source).permutation);
  const to=shelves.get(`${target.x}/${target.y}/${target.z}`);
  for(let slot=0;slot<from.size;slot++){to.setItem(slot,from.getItem(slot)?.clone());if(mode==='move')from.setItem(slot,undefined);}
  if(mode==='move')at(source).setType('minecraft:air');
  if(mode===failClone){failClone=undefined;throw Error('CLONE_REPLY_LOST');}
  return {successCount:1};
 },getEntities:(query:any)=>entities.filter(entity=>entity.isValid&&(!query.maxDistance||Math.hypot(entity.location.x-query.location.x,entity.location.y-query.location.y,entity.location.z-query.location.z)<=query.maxDistance)),
  spawnEntity:(type:string,location:any)=>{const dp=new Map(),tags=new Set(),entity:any={id:`cart_${++created}`,typeId:type,isValid:true,location,dimension,container:native(9),getComponent:()=>({container:entity.container}),
   getDynamicProperty:(key:string)=>dp.get(key),setDynamicProperty:(key:string,value:any)=>dp.set(key,value),addTag:(tag:string)=>tags.add(tag),teleport:(point:any)=>{entity.location={...point};},clearVelocity:()=>{},remove:()=>{entity.isValid=false;if(throwRemove){throwRemove=false;throw Error('NATIVE_REMOVE_REPLY_LOST');}}};entities.push(entity);return entity;}};
 const player:any={id:'owner',isValid:true,dimension,location:{x:5,y:1,z:16},getComponent:()=>({container:inventory})};world.getDimension=()=>dimension;world.getAllPlayers=()=>[player];(world as any).getEntity=(id:string)=>entities.find(e=>e.id===id&&e.isValid);
 const pulse=()=>{
  for(const cart of entities.filter(e=>e.isValid)){const actual=shelves.get(`${Math.floor(cart.location.x)}/${Math.floor(cart.location.y+.5)}/${Math.floor(cart.location.z)}`);if(!actual)continue;const from=Array.from({length:actual.size},(_,i)=>i).find(slot=>actual.getItem(slot)),to=Array.from({length:cart.container.size},(_,i)=>i).find(slot=>!cart.container.getItem(slot));if(from!==undefined&&to!==undefined)actual.moveItem(from,to,cart.container);}
  const workItems=shelves.get('18/24/21');if(workItems&&top.typeId==='minecraft:hopper'&&top.permutation.getState('toggle_bit')===false){const from=Array.from({length:5},(_,i)=>i).find(slot=>top.container.getItem(slot)),to=Array.from({length:3},(_,i)=>i).find(slot=>!workItems.getItem(slot));if(from!==undefined&&to!==undefined)top.container.moveItem(from,to,workItems);}
 };
 system.runTimeout=((callback:()=>void)=>{Promise.resolve().then(()=>{clock+=50;pulse();callback();});return 1;}) as any;
 const store=new MockStoragePort(),units=Array.from({length:60},(_,i)=>({unitId:`unit_${i}`,stallId:`s${Math.floor(i/3)+1}`})),physical=units.map(()=>native(54));
 const stock=()=>new RegisteredStorage<any>(store,'bank',units,unit=>physical[units.findIndex(u=>u.unitId===unit.unitId)],item=>item.clone(),itemFingerprint);
 let registered=stock();const escrow:any={reserveDisplayBuffers:(stall:string,count:1|6=6)=>registered.reserveDisplayBuffers(stall,count),inspectDisplay:(key:string)=>registered.inspectDisplay(key),
  moveDisplayIn:(...args:any[])=>registered.moveDisplayIn(args[0],args[1],args[2]),moveDisplayOut:(...args:any[])=>registered.moveDisplayOut(args[0],args[1],args[2]),
  replaceOwned:(...args:any[])=>registered.replaceOwned(args[0],args[1],args[2]),reconcileDisplayMove:(...args:any[])=>registered.reconcileDisplayMove(args[0],args[1],args[2],args[3]),release:(key:string)=>registered.release(key)};
 const loanItems={amount:(item:any)=>item.amount,withAmount:(item:any,count:number)=>{const copy=item.clone();copy.amount=count;return copy;},identity:(item:any)=>{const unit=item.clone();unit.amount=1;return displaySampleIdentity(unit);}};
 escrow.stockLoans=(stall:string)=>registered.stockLoans(stall);escrow.stockReady=(stall:string)=>registered.stockReady(stall);
 escrow.borrowStockUnit=(key:string,buffer:string,id:string)=>registered.borrowStockUnit(key,buffer,id,loanItems);escrow.reconcileStockBorrow=(key:string,id:string)=>registered.reconcileStockBorrow(key,id);
 escrow.returnStockUnit=(key:string,id:string)=>registered.returnStockUnit(key,id,loanItems);escrow.reconcileStockReturn=(key:string,id:string)=>registered.returnStockUnit(key,id,loanItems);
 escrow.owns=(key:string,stall:string)=>registered.owns(key,stall);
 for(const method of ['reserve','deposit','withdraw','peek','has','isStallEmpty','hasFreeSlot','cloneItem'] as const)escrow[method]=(...args:any[])=>(registered[method] as Function).apply(registered,args);
 const context:any={bankId:'bank',bank:{dimension:dimension.id},owner:'a',active:true,tier:10,stallId:'s1',binding:{revision:1,slotId:'slot_1'},slot:{counter,shelf,approach:{x:5,y:1,z:16},facing:'east'},workspace};
 const create=()=>new NativeShelfDisplays(store,escrow,()=>context,()=>qualified,p=>p.id==='owner'?'a':'other');let service=create();
 return {loseCloneReply:(mode:string)=>{failClone=mode;},service,player,inventory,shelfItems,store,escrow,entities,top,physical,context,containers,native,prepareDelivery:(key:string,target:any,evidence:any,guard:()=>void)=>registered.prepareNativeTransfer(key,target,evidence,guard),surfaceWrites:()=>surfaceWrites,advance:()=>{clock+=60001;},loseMoveReply:()=>{throwMove=true;},loseRemoveReply:()=>{throwRemove=true;},qualify:(value:boolean)=>{qualified=value;},
  cold:()=>{registered=stock();service=create();return service;},count:()=>containers.reduce((total,container)=>total+Array.from({length:container.size},(_,slot)=>container.getItem(slot)?.amount??0).reduce((a,b)=>a+b,0),0),
  cleanup:()=>{Date.now=originals.now;system.runTimeout=originals.timeout;(world as any).getEntity=originals.entity;world.getDimension=originals.dimension;world.getAllPlayers=originals.players;}};
}
