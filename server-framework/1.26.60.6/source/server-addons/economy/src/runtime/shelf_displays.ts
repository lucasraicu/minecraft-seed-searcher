import {gameplayPlayers} from './map_surveyor_identity.js';
import {world,system,BlockPermutation,type Container,type Player,type Entity,type ItemStack} from '@minecraft/server';
import type {StoragePort} from '../core/ports.js';
import {utf8ByteLength} from '../core/storage.js';
import type {BankChestEscrow} from './bank_storage.js';
import type {BankState} from './bank.js';
import type {StorefrontBinding,StorefrontSlot} from './storefronts.js';
import {prepareDisplaySampleIdentity,markDisplaySample,restoreDisplaySample,displaySampleIdentity,type DisplaySampleIdentity} from './display_sample_identity.js';
import {itemFingerprint} from './item_fingerprint.js';
type Point={x:number;y:number;z:number};
export interface ShelfDisplayContext {bankId:string;bank:BankState;owner:string;active:boolean;tier:5|10|20;stallId:string;binding:StorefrontBinding;slot:StorefrontSlot;workspace:{shelf:Point;input:Point};}
interface Sample {identity:DisplaySampleIdentity;place:'SHELF'|'BUFFER';buffer?:string;sourceKey?:string;sourceOriginal?:string;}
interface Pending {appendPhase?:'COPYING'|'STAGED'|'SWAPPING';kind:'DEPOSIT'|'ROTATE'|'RETURN'|'BORROW'|'RECALL';nonce:string;hopper:boolean;workspace:string;workShelf?:boolean;workEmpty?:boolean;surfaceEmpty?:boolean;cloning?:boolean;cartId?:string;cartEmpty?:boolean;destinations?:Array<{id:string;slot:number}>;
 added?:{id:string;sourceSlot:number;buffer:string};restoring?:{id:string;buffer?:string;kind?:'INPUT'|'CART';cartSlot?:number};}
export interface ShelfDisplayRecord {version:1;bankId:string;stallId:string;owner:string;fixtureRevision:number;fixtureSlot:string;revision:number;nextSample:number;
 status:'READY'|'INTENT'|'HELD';cursor:number;nextRotationAt:number;samples:Sample[];pending?:Pending;reason?:string;}
interface Reference {id:string;item:ItemStack;buffer?:string;container?:Container;slot?:number;kind?:'INPUT'|'CART';delivered?:boolean;}
const wait=()=>new Promise<void>(resolve=>system.runTimeout(resolve,1)),entityProperty='economy:display_transit';
/** Nonfinancial custody journal. The six hidden addresses belong to the same
 * RegisteredStorage as market stock. Every item moves through native moveItem;
 * neither recovery nor rotation reconstructs an item from this evidence. */
export class NativeShelfDisplays {
 private readonly busy=new Set<string>();private readonly failed=new Set<string>();
 private rotatingLoaded=false;
 constructor(private readonly store:StoragePort,private readonly escrow:BankChestEscrow,
  private readonly context:(stallId:string)=>ShelfDisplayContext,private readonly qualified:()=>boolean,private readonly account:(player:Player)=>string){}
 private key(stall:string){return `shelf_samples_${stall}`;}
 private workKey(ctx:ShelfDisplayContext){return `shelf_workspace_${ctx.bankId}`;}
 private buffers(stall:string){return Array.from({length:6},(_,i)=>`display:${stall}:buffer:${i}`);}
 private ownedBuffers(stall:string){return this.buffers(stall).filter(key=>this.escrow.owns(key,stall));}
 private load(ctx:ShelfDisplayContext):ShelfDisplayRecord {
  const raw=this.store.loadShard(this.key(ctx.stallId));if(raw===null)return {version:1,bankId:ctx.bankId,stallId:ctx.stallId,owner:ctx.owner,fixtureRevision:ctx.binding.revision,fixtureSlot:ctx.binding.slotId,
   revision:1,nextSample:1,status:'READY',cursor:0,nextRotationAt:0,samples:[]};
  if(utf8ByteLength(raw)>30000)throw Error('Display custody evidence exceeds its bound');const value=JSON.parse(raw) as ShelfDisplayRecord;
  if(value.version!==1||value.bankId!==ctx.bankId||value.stallId!==ctx.stallId||value.owner!==ctx.owner&&(value.samples?.length||value.pending)||
   !Number.isSafeInteger(value.revision)||value.revision<1||!Number.isSafeInteger(value.nextSample)||value.nextSample<1||!Number.isSafeInteger(value.cursor)||value.cursor<0||
   !Number.isSafeInteger(value.nextRotationAt)||value.nextRotationAt<0||!['READY','INTENT','HELD'].includes(value.status)||!Array.isArray(value.samples)||value.samples.length>9||
   new Set(value.samples.map(s=>s.identity?.sampleId)).size!==value.samples.length||value.samples.some(s=>s.identity?.version!==1||typeof s.identity.original!=='string'||!s.identity.original||
    !Array.isArray(s.identity.originalLore)||s.identity.originalLore.length>20||typeof s.identity.marker!=='string'||s.identity.marker!==`§0[economy-display:${s.identity.sampleId}]`||
    s.sourceKey!==undefined&&(!s.sourceKey.startsWith('esc_')||typeof s.sourceOriginal!=='string')||!['SHELF','BUFFER'].includes(s.place)||s.place==='BUFFER'&&!this.buffers(ctx.stallId).includes(s.buffer??'')))throw Error('Display ownership or custody journal is invalid');
  if(value.samples.length||value.pending){if(value.fixtureRevision!==ctx.binding.revision||value.fixtureSlot!==ctx.binding.slotId)throw Error('The display fixture changed while it still owns items');}
  if(value.status!=='READY'&&!value.pending||value.pending&&(!['DEPOSIT','ROTATE','RETURN','BORROW','RECALL'].includes(value.pending.kind)||typeof value.pending.nonce!=='string'||!value.pending.nonce||typeof value.pending.hopper!=='boolean'))throw Error('Display transfer evidence is missing');
  if(value.pending?.appendPhase&&(value.pending.kind!=='BORROW'||!['COPYING','STAGED','SWAPPING'].includes(value.pending.appendPhase)||!value.pending.workShelf))
   throw Error('Invalid private shelf append journal');
  if(value.pending&&value.pending.workspace!==JSON.stringify(ctx.workspace))throw Error('The saved private workspace changed; inspect existing custody');
  if(value.status==='READY'&&(value.pending||value.samples.filter(s=>s.place==='SHELF').length>3||value.samples.filter(s=>s.place==='BUFFER').length>6||
   new Set(value.samples.filter(s=>s.place==='BUFFER').map(s=>s.buffer)).size!==value.samples.filter(s=>s.place==='BUFFER').length))throw Error('Ready display positions are inconsistent');
  if(!value.samples.length&&!value.pending){value.owner=ctx.owner;value.fixtureRevision=ctx.binding.revision;value.fixtureSlot=ctx.binding.slotId;}return value;
 }
 private save(record:ShelfDisplayRecord):void {
  if(this.failed.has(record.stallId))throw Error('Display journal is fenced after a persistence failure');
  try{const raw=JSON.stringify(record);if(utf8ByteLength(raw)>30000)throw Error('Display custody evidence exceeds its bound');this.store.saveShard(this.key(record.stallId),raw);if(this.store.loadShard(this.key(record.stallId))!==raw)throw Error('Display journal readback failed');}
  catch(error){this.failed.add(record.stallId);throw error;}
 }
 isMoving(stall:string):boolean{return this.busy.has(stall);}
 snapshot(stall:string):Readonly<ShelfDisplayRecord>{return this.load(this.context(stall));}
 canRelink(stall:string):boolean {try{const record=this.load(this.context(stall));return record.status==='READY'&&!record.samples.length&&!record.pending;}catch{return false;}}
 releaseEmptyBuffers(stall:string):void {
  const record=this.load(this.context(stall));if(record.status!=='READY'||record.samples.length||record.pending||this.busy.has(stall))throw Error('Return or resolve all display custody before releasing its addresses');
  for(const key of this.buffers(stall))if(this.escrow.owns(key,stall)){
   const evidence=this.escrow.inspectDisplay(key);if(evidence.item||!['RESERVED','WITHDRAWN'].includes(evidence.phase))throw Error('Display buffer is not proven empty');this.escrow.release(key);
  }
 }
 private guard(ctx:ShelfDisplayContext,player?:Player):void {
  if(!this.qualified())throw Error('Native shelf custody is awaiting qualification');const current=this.context(ctx.stallId);
  if(![5,10,20].includes(ctx.tier))throw Error('The saved market tier is unavailable');
  if(!ctx.owner)throw Error('This stall does not have an active sample owner');
  if(current.bankId!==ctx.bankId||current.owner!==ctx.owner||current.binding.revision!==ctx.binding.revision||current.binding.slotId!==ctx.binding.slotId||
   JSON.stringify(current.slot)!==JSON.stringify(ctx.slot)||JSON.stringify(current.workspace)!==JSON.stringify(ctx.workspace))throw Error('Display ownership, bank or fixture changed');
  if(player&&(!player.isValid||!gameplayPlayers().some(p=>p===player)||this.account(player)!==ctx.owner||player.dimension.id!==ctx.bank.dimension||Math.hypot(player.location.x-ctx.slot.approach.x,player.location.y-ctx.slot.approach.y,player.location.z-ctx.slot.approach.z)>8))throw Error('Return to your own storefront before managing samples');
  const dimension=world.getDimension(ctx.bank.dimension),counter=dimension.getBlock(ctx.slot.counter),shelf=dimension.getBlock(ctx.slot.shelf);
  if(counter?.typeId!=='economy:market_stall'||shelf?.typeId!=='minecraft:birch_shelf'||shelf.permutation.getState('minecraft:cardinal_direction')!==ctx.slot.facing)throw Error('The linked counter and birch shelf are unavailable');
 }
 private inventory(player:Player):Container {const value=player.getComponent('minecraft:inventory')?.container;if(!value||value.size!==36)throw Error('Native player inventory is unavailable');return value;}
 private top(ctx:ShelfDisplayContext){return world.getDimension(ctx.bank.dimension).getBlock(ctx.workspace.input);}
 private work(ctx:ShelfDisplayContext){return world.getDimension(ctx.bank.dimension).getBlock(ctx.workspace.shelf);}
 private acquireWorkspace(ctx:ShelfDisplayContext,record:ShelfDisplayRecord):void {
  const expected=JSON.stringify({bankId:ctx.bankId,stallId:ctx.stallId,nonce:record.pending!.nonce,workspace:ctx.workspace}),key=this.workKey(ctx),saved=this.store.loadShard(key);
  if(saved!==null&&saved!==expected)throw Error('Another display owns the private transfer workspace; complete its saved recovery first');
  if(saved===null){this.store.saveShard(key,expected);if(this.store.loadShard(key)!==expected)throw Error('Private workspace ownership could not be verified');}
 }
 private prepareWorkShelf(ctx:ShelfDisplayContext,record:ShelfDisplayRecord):void {
  const block=this.work(ctx);if(!block)throw Error('The private transfer workspace is unloaded');
  if(!record.pending!.workShelf){if(!block.isAir)throw Error('The private workspace is occupied; no block will be replaced');record.pending!.workShelf=true;record.pending!.workEmpty=true;this.save(record);}
  if(block.isAir){
   if(record.pending!.workEmpty===false&&!record.pending!.cloning)throw Error('The owned private shelf disappeared while it may contain samples');
   record.pending!.workEmpty=true;this.save(record);block.setPermutation(BlockPermutation.resolve('minecraft:birch_shelf',{'minecraft:cardinal_direction':ctx.slot.facing}));
  }
  if(block.typeId!=='minecraft:birch_shelf'||block.permutation.getState('minecraft:cardinal_direction')!==ctx.slot.facing)throw Error('The owned private shelf changed');
 }
 private hopper(ctx:ShelfDisplayContext,record:ShelfDisplayRecord):Container {
  const block=this.top(ctx);if(!block)throw Error('Load the storefront before moving samples');
  this.prepareWorkShelf(ctx,record);
  if(!record.pending!.hopper){if(!block.isAir)throw Error('Keep the space above the shelf clear');record.pending!.hopper=true;this.save(record);}
  if(block.isAir)block.setPermutation(BlockPermutation.resolve('minecraft:hopper',{facing_direction:0,toggle_bit:true}));
  if(block.typeId!=='minecraft:hopper')throw Error('Display transit block changed');
  block.setPermutation(BlockPermutation.resolve('minecraft:hopper',{facing_direction:0,toggle_bit:true}));
  const container=block.getComponent('minecraft:inventory')?.container;if(!container||container.size!==5)throw Error('Display transit inventory is unavailable');return container;
 }
 private cart(ctx:ShelfDisplayContext,record:ShelfDisplayRecord,create:boolean):Entity|undefined {
  const pending=record.pending!,dimension=world.getDimension(ctx.bank.dimension),proof=JSON.stringify([ctx.bankId,ctx.stallId,pending.nonce]);
  let entity=pending.cartId?world.getEntity(pending.cartId):undefined;
  if(!entity){const matches=dimension.getEntities({type:'economy:display_extractor'}).filter(e=>e.getDynamicProperty(entityProperty)===proof);
   if(matches.length>1)throw Error('Duplicate display transit identity needs review');entity=matches[0];}
  if(entity){if(entity.typeId!=='economy:display_extractor'||entity.dimension.id!==ctx.bank.dimension||entity.getDynamicProperty(entityProperty)!==proof)throw Error('Display extraction identity changed');return entity;}
  if(pending.cartId){if(!pending.cartEmpty)throw Error('A recorded display extraction entity is missing; never replace its contents');delete pending.cartId;delete pending.cartEmpty;this.save(record);}if(!create)return;
  if(dimension.getEntities({location:ctx.slot.counter,maxDistance:3}).some(entity=>['minecraft:hopper_minecart','economy:display_extractor'].includes(entity.typeId)))throw Error('Another extraction cart is near the storefront');
  entity=dimension.spawnEntity<string>('economy:display_extractor',{x:ctx.slot.counter.x+.5,y:ctx.slot.counter.y+.5,z:ctx.slot.counter.z+.5});
  entity.setDynamicProperty(entityProperty,proof);entity.addTag('economy:bank');pending.cartId=entity.id;this.save(record);return entity;
 }
 private cartInventory(entity:Entity):Container {if(!entity.isValid)throw Error('The owned display extraction entity disappeared; native custody needs review');const value=entity.getComponent('minecraft:inventory')?.container;if(!value||value.size!==9)throw Error('Display extraction inventory is unavailable');return value;}
 private sampleFor(record:ShelfDisplayRecord,item:ItemStack):Sample|undefined {const matches=record.samples.filter(s=>item.getLore().includes(s.identity.marker));if(matches.length>1)throw Error('A sample contains conflicting display markers');return matches[0];}
 private references(ctx:ShelfDisplayContext,record:ShelfDisplayRecord,player?:Player):Reference[]{
  const refs:Reference[]=[];
  const add=(item:ItemStack|undefined,location:Omit<Reference,'id'|'item'>)=>{
   if(!item)return;let sample=this.sampleFor(record,item);
   if(sample){restoreDisplaySample(item,sample.identity);}
   else{
    const pending=record.pending!,added=pending.added,restoring=pending.restoring;
    const expected=added&&location.buffer===added.buffer?added.id:restoring&&location.buffer&&location.buffer===restoring.buffer?restoring.id:
      restoring&&location.container&&location.kind===restoring.kind&&location.slot===restoring.cartSlot?restoring.id:undefined;
    sample=record.samples.find(s=>s.identity.sampleId===expected&&s.identity.original===displaySampleIdentity(item));
   }
   if(!sample)throw Error('Unrecognized native item in display custody; it cannot be assigned or replaced');
   if(refs.some(r=>r.id===sample!.identity.sampleId))throw Error('Duplicate physical sample identity needs review');refs.push({id:sample.identity.sampleId,item,...location});
  };
  for(const key of this.ownedBuffers(ctx.stallId)){const inspected=this.escrow.inspectDisplay(key);add(inspected.item,{buffer:key});}
  if(record.pending?.hopper){const block=this.top(ctx);if(block?.typeId==='minecraft:hopper'){const container=block.getComponent('minecraft:inventory')?.container;if(!container)throw Error('Display input inventory unavailable');for(let slot=0;slot<container.size;slot++)add(container.getItem(slot),{container,slot,kind:'INPUT'});}else if(!block?.isAir)throw Error('Display input block is altered');}
  const cart=this.cart(ctx,record,false);if(cart){const container=this.cartInventory(cart);for(let slot=0;slot<container.size;slot++)add(container.getItem(slot),{container,slot,kind:'CART'});}
  if(player){const owner=this.inventory(player);
   for(const destination of record.pending?.destinations??[]){const sample=record.samples.find(s=>s.identity.sampleId===destination.id),item=owner.getItem(destination.slot);if(sample&&item&&displaySampleIdentity(item)===sample.identity.original){
    if(refs.some(r=>r.id===destination.id))throw Error('A delivered sample also exists in native custody');refs.push({id:destination.id,item,container:owner,slot:destination.slot,delivered:true});}}
   const added=record.pending?.added,sample=record.samples.find(s=>s.identity.sampleId===added?.id),item=added?owner.getItem(added.sourceSlot):undefined;
   if(added&&sample&&item&&!refs.some(r=>r.id===added.id)&&displaySampleIdentity(item)===sample.identity.original)refs.push({id:added.id,item,container:owner,slot:added.sourceSlot,delivered:true});
  }
  return refs;
 }
 private async drain(ctx:ShelfDisplayContext,record:ShelfDisplayRecord,expected:number,player?:Player,site:'SURFACE'|'WORKSPACE'='SURFACE'):Promise<void>{
  if(expected<0||expected>3)throw Error('Native shelf evidence exceeds three physical positions');const entity=this.cart(ctx,record,true)!;let container=this.cartInventory(entity);const before=container.size-container.emptySlotsCount;
  if(container.emptySlotsCount<expected)throw Error('Extraction capacity is unavailable');
  let quiet=0,previous=before;
  for(let tick=0;tick<50;tick++){
   const point=site==='SURFACE'?ctx.slot.shelf:ctx.workspace.shelf;
   this.guard(ctx,player);entity.teleport({x:point.x+.5,y:point.y-.5,z:point.z+.5});entity.clearVelocity();await wait();
   container=this.cartInventory(entity);const count=container.size-container.emptySlotsCount;quiet=count===previous?quiet+1:0;previous=count;
   if(count-before>expected)throw Error('Unexpected extra shelf contents remain protected for review');
   if(count-before===expected&&quiet>=16)break;
  }
  if(container.size-container.emptySlotsCount-before!==expected)throw Error('The shelf contents differ from saved custody; native items remain held');
  if(site==='WORKSPACE')record.pending!.workEmpty=true;else record.pending!.surfaceEmpty=true;this.save(record);
 }
 private cleanup(ctx:ShelfDisplayContext,record:ShelfDisplayRecord):void {
  const entity=this.cart(ctx,record,false);if(entity){const contents=this.cartInventory(entity);if(contents.emptySlotsCount!==contents.size)throw Error('Cannot remove extraction with items');record.pending!.cartEmpty=true;this.save(record);entity.remove();delete record.pending!.cartId;delete record.pending!.cartEmpty;this.save(record);}
  if(record.pending!.hopper){const block=this.top(ctx);if(block?.typeId==='minecraft:hopper'){const contents=block.getComponent('minecraft:inventory')?.container;if(!contents||contents.emptySlotsCount!==contents.size)throw Error('Cannot remove transit with items');block.setType('minecraft:air');}else if(!block?.isAir)throw Error('Transit block changed');record.pending!.hopper=false;this.save(record);}
  if(record.pending!.workShelf){const block=this.work(ctx);if(block?.typeId==='minecraft:birch_shelf'){if(!record.pending!.workEmpty)throw Error('Private shelf contents are not proven empty');block.setType('minecraft:air');}else if(!block?.isAir)throw Error('The private shelf changed');record.pending!.workShelf=false;this.save(record);}
  const key=this.workKey(ctx),lease=this.store.loadShard(key),expected=JSON.stringify({bankId:ctx.bankId,stallId:ctx.stallId,nonce:record.pending!.nonce,workspace:ctx.workspace});
  if(lease!==null&&lease!==expected)throw Error('Private workspace ownership changed');
  if(lease!==null){this.store.deleteShard(key);if(this.store.loadShard(key)!==null)throw Error('Private workspace release could not be verified');}
 }
 private async push(ctx:ShelfDisplayContext,record:ShelfDisplayRecord,player?:Player):Promise<void>{
  const input=this.hopper(ctx,record),block=this.top(ctx)!;record.pending!.workEmpty=false;this.save(record);block.setPermutation(BlockPermutation.resolve('minecraft:hopper',{facing_direction:0,toggle_bit:false}));
  for(let tick=0;tick<40&&input.emptySlotsCount!==input.size;tick++){this.guard(ctx,player);await wait();}
  block.setPermutation(BlockPermutation.resolve('minecraft:hopper',{facing_direction:0,toggle_bit:true}));if(input.emptySlotsCount!==input.size)throw Error('Display insertion did not finish; samples remain protected');
 }
 private begin(ctx:ShelfDisplayContext,record:ShelfDisplayRecord,kind:Pending['kind']):void {
  if(record.status!=='READY'||record.pending)throw Error('Resolve the saved display transfer before another action');
  if(this.store.loadShard(this.workKey(ctx))!==null)throw Error('Another display is using the private transfer workspace. Try again after it finishes.');
  const dimension=world.getDimension(ctx.bank.dimension);
  for(const point of [ctx.workspace.shelf,ctx.workspace.input,{...ctx.workspace.shelf,y:ctx.workspace.shelf.y-1}])if(!dimension.getBlock(point)?.isAir)throw Error('The private transfer workspace is occupied or unloaded; no existing block will be replaced');
  if(dimension.getEntities({type:'economy:display_extractor',location:ctx.workspace.shelf,maxDistance:3}).length)throw Error('A previous private extraction still needs review');
  record.status='INTENT';record.fixtureRevision=ctx.binding.revision;record.fixtureSlot=ctx.binding.slotId;record.pending={kind,nonce:`${ctx.stallId}_${Date.now()}_${record.revision}`,hopper:false,workspace:JSON.stringify(ctx.workspace)};this.save(record);this.acquireWorkspace(ctx,record);
 }
 private async cycle(ctx:ShelfDisplayContext,record:ShelfDisplayRecord,desired:Sample[],player?:Player):Promise<void>{
  const input=this.hopper(ctx,record);let next=0;
  for(const sample of desired)if(sample.place==='BUFFER')this.escrow.moveDisplayOut(sample.buffer!,input,next++);
  await this.drain(ctx,record,record.samples.filter(sample=>sample.place==='SHELF').length,player);
  const entity=this.cart(ctx,record,false)!,cart=this.cartInventory(entity);
  for(let slot=0;slot<cart.size;slot++){const item=cart.getItem(slot);if(!item)continue;const sample=this.sampleFor(record,item);if(!sample)throw Error('Unknown item extracted from shelf');
   if(desired.includes(sample))cart.moveItem(slot,next++,input);
   else{const key=this.ownedBuffers(ctx.stallId).find(k=>!this.escrow.inspectDisplay(k).item&&['RESERVED','WITHDRAWN'].includes(this.escrow.inspectDisplay(k).phase));if(!key)throw Error('No owned hidden display address available');this.escrow.moveDisplayIn(key,cart,slot);sample.place='BUFFER';sample.buffer=key;}
  }
  if(cart.emptySlotsCount!==cart.size)throw Error('Shelf extraction is not empty');record.pending!.cartEmpty=true;this.save(record);entity.remove();delete record.pending!.cartId;delete record.pending!.cartEmpty;this.save(record);
  await this.push(ctx,record,player);this.guard(ctx,player);
  if(!record.pending!.surfaceEmpty||this.work(ctx)?.typeId!=='minecraft:birch_shelf')throw Error('Native shelf move source or emptied surface changed');
  const source=ctx.workspace.shelf,target=ctx.slot.shelf;
  if(![source.x,source.y,source.z,target.x,target.y,target.z].every(Number.isSafeInteger))throw Error('Native display transfer coordinates are invalid');
  record.pending!.cloning=true;this.save(record);
  const moved=world.getDimension(ctx.bank.dimension).runCommand(`clone ${source.x} ${source.y} ${source.z} ${source.x} ${source.y} ${source.z} ${target.x} ${target.y} ${target.z} replace move`);
  if(moved.successCount!==1||!this.work(ctx)?.isAir||world.getDimension(ctx.bank.dimension).getBlock(target)?.typeId!=='minecraft:birch_shelf')throw Error('The complete native shelf move could not be verified; do not repeat it');
  record.pending!.workEmpty=true;record.pending!.workShelf=false;this.save(record);
  for(const sample of desired){sample.place='SHELF';delete sample.buffer;}this.finish(ctx,record);
 }
 private finish(ctx:ShelfDisplayContext,record:ShelfDisplayRecord):void {
  this.cleanup(ctx,record);record.status='READY';delete record.pending;delete record.reason;record.revision++;record.nextRotationAt=Date.now()+60000;this.save(record);
 }
 private async run(stall:string,action:(ctx:ShelfDisplayContext,record:ShelfDisplayRecord)=>Promise<void>,player?:Player):Promise<void>{
  if(this.busy.has(stall))throw Error('This shelf is already moving samples');this.busy.add(stall);let record:ShelfDisplayRecord|undefined;
  try{const ctx=this.context(stall);this.guard(ctx,player);record=this.load(ctx);await action(ctx,record);}
  catch(error){if(record?.pending&&!this.failed.has(stall)){record.status='HELD';record.reason=String(error instanceof Error?error.message:error).slice(0,400);this.save(record);}throw error;}
  finally{this.busy.delete(stall);}
 }
 private cloneShelf(ctx:ShelfDisplayContext,from:Point,to:Point,mode:'normal'|'move'):void {
  if(![from.x,from.y,from.z,to.x,to.y,to.z].every(Number.isSafeInteger))throw Error('Invalid display transfer coordinates');
  const dim=world.getDimension(ctx.bank.dimension),source=dim.getBlock(from);
  if(source?.typeId!=='minecraft:birch_shelf'||source.permutation.getState('minecraft:cardinal_direction')!==ctx.slot.facing)throw Error('Display stage source changed');
  const result=dim.runCommand(`clone ${from.x} ${from.y} ${from.z} ${from.x} ${from.y} ${from.z} ${to.x} ${to.y} ${to.z} replace ${mode}`);
  if(result.successCount!==1||dim.getBlock(to)?.typeId!=='minecraft:birch_shelf'||mode==='move'&&!dim.getBlock(from)?.isAir)
   throw Error('Display stage transfer needs recovery');
 }
 /** Only the public shelf can be recalled. Collapse any private stage before
  * allowing the ordinary loan journal to examine or return physical items. */
 private settleAppend(ctx:ShelfDisplayContext,record:ShelfDisplayRecord):void {
  const pending=record.pending!,work=this.work(ctx);
  if(!pending.appendPhase)return;
  if(!work)throw Error('Private shelf stage is unloaded');
  if(work.typeId==='minecraft:birch_shelf'){
   pending.appendPhase='SWAPPING';this.save(record);
   this.cloneShelf(ctx,ctx.workspace.shelf,ctx.slot.shelf,'move');
  }else if(!work.isAir||pending.appendPhase==='STAGED')throw Error('Private shelf stage disappeared before cutover');
  pending.workEmpty=true;pending.workShelf=false;delete pending.appendPhase;this.save(record);
 }
 /** Borrowed display originals remain part of the exact listing stock. */
 async showListingStock(stall:string,keys:readonly string[]):Promise<void>{await this.run(stall,async(ctx,record)=>{
  if(!ctx.active)throw Error('Only active shops can display listing stock');
  const existing=record.samples.length;
  if(record.pending||record.status!=='READY'||record.samples.some((sample,i)=>!sample.sourceKey||sample.place!=='SHELF'||sample.sourceKey!==keys[i]))
   throw Error('Recall listing originals or return legacy samples before changing the display');
  if(!Array.isArray(keys)||keys.length>3||new Set(keys).size!==keys.length)throw Error('Choose up to three distinct listing components');
  if(keys.length===existing)return;
  this.escrow.reserveDisplayBuffers(stall);
  // Read every source before starting any effect. Old/ineligible selections fail before borrowing.
  const selected=keys.slice(existing).map(key=>{if(!key.startsWith('esc_')||!this.escrow.owns(key,stall))throw Error('Choose stock owned by this storefront');const item=this.escrow.peek(key);if(!item)throw Error('Selected listing is sold out');const unit=item.clone();unit.amount=1;return {key,item,unit};});
  this.begin(ctx,record,'BORROW');
  for(const selectedItem of selected){
   this.guard(ctx);const buffer=this.ownedBuffers(stall).find(key=>!this.escrow.inspectDisplay(key).item&&['RESERVED','WITHDRAWN'].includes(this.escrow.inspectDisplay(key).phase));if(!buffer)throw Error('No owned stock-display transit address is free');
   const identity=prepareDisplaySampleIdentity(selectedItem.unit,`${stall}_${record.nextSample++}`),sample:Sample={identity,place:'BUFFER',buffer,sourceKey:selectedItem.key,sourceOriginal:itemFingerprint(selectedItem.item)};
   record.samples.push(sample);record.pending!.added={id:identity.sampleId,sourceSlot:-1,buffer};this.save(record);
   this.escrow.borrowStockUnit(selectedItem.key,buffer,identity.sampleId);
   const actual=this.escrow.inspectDisplay(buffer).item;if(!actual||displaySampleIdentity(actual)!==identity.original)throw Error('Borrowed stock identity differs from the listing');
   this.escrow.replaceOwned(buffer,itemFingerprint(actual),markDisplaySample(actual,identity));
   delete record.pending!.added;this.save(record);
  }
  if(!existing){await this.cycle(ctx,record,[...record.samples]);return;}
  const pending=record.pending!;
  if(!this.work(ctx)?.isAir)throw Error('Private shelf stage is occupied');
  pending.appendPhase='COPYING';pending.workShelf=true;pending.workEmpty=false;this.save(record);
  this.cloneShelf(ctx,ctx.slot.shelf,ctx.workspace.shelf,'normal');
  pending.appendPhase='STAGED';this.save(record);
  const input=this.hopper(ctx,record);
  if(input.emptySlotsCount!==input.size)throw Error('Private input already contains an item');
  for(const [slot,sample] of record.samples.slice(existing).entries())this.escrow.moveDisplayOut(sample.buffer!,input,slot);
  await this.push(ctx,record);this.guard(ctx);
  this.settleAppend(ctx,record);
  for(const sample of record.samples){sample.place='SHELF';delete sample.buffer;}
  this.finish(ctx,record);
 });}
 /** Recall all displayed sale originals before finance/restock. Legacy inventory
  * samples use their separate original-owner return flow and are never converted. */
 async recallListingStock(stall:string):Promise<void>{await this.run(stall,async(ctx,record)=>{
  if(record.samples.some(sample=>!sample.sourceKey))throw Error('Legacy display samples must return to their original owner first');
  if(record.status==='READY'){if(!record.samples.length)return;this.begin(ctx,record,'RECALL');}
  else if(!record.pending)throw Error('Saved stock recall evidence is missing');
  this.acquireWorkspace(ctx,record);
  this.settleAppend(ctx,record);
  // Recover target-first split/return boundaries using only the original native addresses.
  for(const sample of [...record.samples]){
   const loan=this.escrow.stockLoans(stall).find(row=>row.key===sample.sourceKey&&row.loan.id===sample.identity.sampleId);
   if(loan?.loan.phase==='BORROWING'){
    const result=this.escrow.reconcileStockBorrow(sample.sourceKey!,sample.identity.sampleId);
    if(result==='NO_EFFECT'){record.samples=record.samples.filter(row=>row!==sample);this.save(record);}
   }else if(loan?.loan.phase==='RETURNING'){
    this.escrow.reconcileStockReturn(sample.sourceKey!,sample.identity.sampleId);record.samples=record.samples.filter(row=>row!==sample);this.save(record);
   }else if(!loan){
    // A confirmed return may have committed just before the shelf journal write failed.
    const original=this.escrow.peek(sample.sourceKey!);
    if(!original||itemFingerprint(original)!==sample.sourceOriginal||record.pending!.restoring?.id!==sample.identity.sampleId&&!(record.pending!.added?.id===sample.identity.sampleId&&!this.escrow.inspectDisplay(record.pending!.added.buffer).item))throw Error('Missing stock loan cannot be inferred or recreated');
    record.samples=record.samples.filter(row=>row!==sample);this.save(record);
   }
  }
  const fromWork=record.pending!.surfaceEmpty===true&&record.pending!.workEmpty!==true&&this.work(ctx)?.typeId==='minecraft:birch_shelf';
  const input=this.hopper(ctx,record);let refs=this.references(ctx,record),missing=record.samples.length-refs.length;
  if(missing>0){await this.drain(ctx,record,missing,undefined,fromWork?'WORKSPACE':'SURFACE');refs=this.references(ctx,record);}
  if(fromWork)await this.drain(ctx,record,0,undefined,'SURFACE');else if(record.pending!.workEmpty===false)await this.drain(ctx,record,0,undefined,'WORKSPACE');
  if(refs.length!==record.samples.length)throw Error('Some original listing display units are missing; retain custody for review');
  for(const ref of refs){
   const sample=record.samples.find(row=>row.identity.sampleId===ref.id)!;
   const loan=this.escrow.stockLoans(stall).find(row=>row.key===sample.sourceKey&&row.loan.id===ref.id);if(!loan)throw Error('Original listing loan identity changed');
   const buffer=loan.loan.bufferKey;
   const evidence=this.escrow.inspectDisplay(buffer);
   if(['WRITE_INTENT','TAKE_INTENT'].includes(evidence.phase)){
    if(ref.container&&ref.slot!==undefined)this.escrow.reconcileDisplayMove(buffer,ref.container,ref.slot,evidence.fingerprint!);
    else if(evidence.item){const empty=Array.from({length:input.size},(_,slot)=>slot).find(slot=>!input.getItem(slot));if(empty===undefined)throw Error('No recall reconciliation position is free');this.escrow.reconcileDisplayMove(buffer,input,empty,evidence.fingerprint!);}
    else throw Error('Uncertain listing-display transit needs review');
   }
   record.pending!.restoring={id:ref.id,buffer,...(ref.container?{cartSlot:ref.slot,kind:ref.kind}:{})};this.save(record);
   const restored=ref.item.getLore().includes(sample.identity.marker)?restoreDisplaySample(ref.item,sample.identity):ref.item;
   if(displaySampleIdentity(restored)!==sample.identity.original)throw Error('Exact original listing unit changed');
   if(ref.buffer){if(ref.buffer!==buffer)throw Error('Recalled stock buffer changed');if(itemFingerprint(ref.item)!==itemFingerprint(restored))this.escrow.replaceOwned(buffer,itemFingerprint(ref.item),restored);}
   else{
    ref.container!.setItem(ref.slot!,restored);if(displaySampleIdentity(ref.container!.getItem(ref.slot!)!)!==sample.identity.original)throw Error('Native unmark readback failed');
    this.escrow.moveDisplayIn(buffer,ref.container!,ref.slot!);
   }
   this.escrow.returnStockUnit(sample.sourceKey!,ref.id);record.samples=record.samples.filter(row=>row!==sample);this.save(record);
  }
  this.cleanup(ctx,record);record.samples=[];record.cursor=0;this.finish(ctx,record);
 });}

 async deposit(stall:string,player:Player,slot:number):Promise<void>{await this.run(stall,async(ctx,record)=>{
  if(!ctx.active)throw Error('A closed shop can only return its remaining display samples');
  const maximum=ctx.tier>=10?9:3;if(record.samples.length>=maximum)throw Error(`This storefront permits ${maximum} samples; nine-sample rotation requires ten listing slots`);
  this.escrow.reserveDisplayBuffers(stall,ctx.tier>=10?6:1);let inventory=this.inventory(player);const item=inventory.getItem(slot);
  if(!item||!Number.isSafeInteger(slot)||slot<0||slot>=36||item.typeId.includes('shulker_box')||item.typeId.includes('bundle'))throw Error('Choose one supported actual item in your inventory');
  const key=this.ownedBuffers(stall).find(key=>!this.escrow.inspectDisplay(key).item&&['RESERVED','WITHDRAWN'].includes(this.escrow.inspectDisplay(key).phase));if(!key)throw Error('No hidden display transit address is free');
  const identity=prepareDisplaySampleIdentity(item,`${ctx.stallId}_${record.nextSample++}`),sample:Sample={identity,place:'BUFFER',buffer:key};this.begin(ctx,record,'DEPOSIT');
  record.pending!.added={id:identity.sampleId,sourceSlot:slot,buffer:key};record.samples.push(sample);this.save(record);
  this.guard(ctx,player);inventory=this.inventory(player);const current=inventory.getItem(slot);if(!current||displaySampleIdentity(current)!==identity.original)throw Error('Selected inventory sample changed');
  this.escrow.moveDisplayIn(key,inventory,slot);this.escrow.replaceOwned(key,itemFingerprint(current),markDisplaySample(current,identity));
  if(record.samples.filter(s=>s.place==='SHELF').length<3)await this.cycle(ctx,record,[...record.samples.filter(s=>s.place==='SHELF'),sample],player);
  else this.finish(ctx,record);
  if(ctx.tier===5)for(const key of this.ownedBuffers(stall)){const evidence=this.escrow.inspectDisplay(key);if(evidence.item||!['RESERVED','WITHDRAWN'].includes(evidence.phase))throw Error('Manual display transport is not empty');this.escrow.release(key);}
 },player);}
 async rotate(stall:string):Promise<void>{const snapshot=this.snapshot(stall);if(snapshot.samples.some(sample=>sample.sourceKey))throw Error('Listing stock rotation requires the shared shelf coordinator');if(snapshot.status!=='READY'||snapshot.samples.length<=3||Date.now()<snapshot.nextRotationAt)return;await this.run(stall,async(ctx,record)=>{
  if(!ctx.active||ctx.tier<10||record.status!=='READY'||record.samples.length<=3||Date.now()<record.nextRotationAt)return;
  this.escrow.reserveDisplayBuffers(stall);
  const desired=Array.from({length:Math.min(3,record.samples.length)},(_,i)=>record.samples[(record.cursor+3+i)%record.samples.length]);this.begin(ctx,record,'ROTATE');record.cursor=(record.cursor+3)%record.samples.length;await this.cycle(ctx,record,desired);
 });}
 /** One bounded pass over the registered bank's loaded displays. Do not spend
  * forty seconds polling forty not-yet-due shelves, or overlap native workspace
  * operations when several shelves become due together. rotate() retains each
  * shelf's own60second deadline and all current ownership/custody checks. */
 async rotateLoaded(stalls:readonly string[],isLoaded:(stall:string)=>boolean):Promise<void>{
  if(stalls.length>40)throw Error('Rotating displays exceed the reviewed forty-stall capacity');
  if(this.rotatingLoaded||!this.qualified())return;this.rotatingLoaded=true;
  try{
   for(const stall of stalls){
    if(!this.qualified())return;
    if(!isLoaded(stall))continue;
    try{
     const ctx=this.context(stall);
     // An owner's manual move or held recovery owns this same workspace.
     // Wait for its verified completion; never enqueue competing native moves.
     if(this.store.loadShard(this.workKey(ctx))!==null)return;
     await this.rotate(stall);
    }catch(error){console.warn(`[Display ${stall}] ${String(error)}`);}
   }
  }finally{this.rotatingLoaded=false;}
 }
 async returnAll(stall:string,player:Player):Promise<void>{const before=this.snapshot(stall);if(before.samples.some(sample=>sample.sourceKey)){await this.recallListingStock(stall);return;}if(before.status==='READY'){const inventory=this.inventory(player);if(inventory.emptySlotsCount<before.samples.length)throw Error(`Keep ${before.samples.length} inventory slots empty before returning legacy samples`);}await this.run(stall,async(ctx,record)=>{
  if(record.status==='READY')this.begin(ctx,record,'RETURN');else if(!record.pending)throw Error('Display recovery evidence is missing');
  this.acquireWorkspace(ctx,record);
  const fromWork=record.pending!.surfaceEmpty===true&&record.pending!.workEmpty!==true&&this.work(ctx)?.typeId==='minecraft:birch_shelf';
  const owner=this.inventory(player),input=this.hopper(ctx,record);let refs=this.references(ctx,record,player),missing=record.samples.length-refs.length;
  if(missing>0){await this.drain(ctx,record,missing,player,fromWork?'WORKSPACE':'SURFACE');refs=this.references(ctx,record,player);}
  if(fromWork)await this.drain(ctx,record,0,player,'SURFACE');
  else if(record.pending!.workEmpty===false)await this.drain(ctx,record,0,player,'WORKSPACE');
  if(refs.length!==record.samples.length)throw Error('Not every real sample could be located; never replace missing items');
  for(const key of this.ownedBuffers(stall)){const evidence=this.escrow.inspectDisplay(key);if(!['WRITE_INTENT','TAKE_INTENT'].includes(evidence.phase))continue;
   const matching=refs.find(r=>itemFingerprint(r.item)===evidence.fingerprint&&!r.delivered),empty=Array.from({length:input.size},(_,i)=>i).find(slot=>!input.getItem(slot));
   if(evidence.item&&empty!==undefined)this.escrow.reconcileDisplayMove(key,input,empty,evidence.fingerprint!);
   else if(matching?.container&&matching.slot!==undefined)this.escrow.reconcileDisplayMove(key,matching.container,matching.slot,evidence.fingerprint!);
   else throw Error('An uncertain sample transfer still needs native review');
  }
  const waiting=refs.filter(r=>!r.delivered),empty=Array.from({length:owner.size},(_,i)=>i).filter(slot=>!owner.getItem(slot));
  if(empty.length<waiting.length)throw Error(`Keep ${waiting.length} inventory slots empty to return every sample`);
  const retained=(record.pending!.destinations??[]).filter(d=>refs.some(r=>r.id===d.id&&r.delivered));record.pending!.destinations=[...retained,...waiting.map((r,i)=>({id:r.id,slot:empty[i]}))];this.save(record);
  for(const ref of waiting){this.guard(ctx,player);const sample=record.samples.find(s=>s.identity.sampleId===ref.id)!,destination=record.pending!.destinations!.find(d=>d.id===ref.id)!.slot;
   if(owner.getItem(destination))throw Error('Return inventory destination changed');record.pending!.restoring={id:ref.id,...(ref.buffer?{buffer:ref.buffer}:{cartSlot:ref.slot,kind:ref.kind})};this.save(record);
   const restored=ref.item.getLore().includes(sample.identity.marker)?restoreDisplaySample(ref.item,sample.identity):ref.item;
   if(displaySampleIdentity(restored)!==sample.identity.original)throw Error('Original sample metadata could not be verified');
   if(ref.buffer){this.escrow.replaceOwned(ref.buffer,itemFingerprint(ref.item),restored);this.escrow.moveDisplayOut(ref.buffer,owner,destination);}
   else{ref.container!.setItem(ref.slot!,restored);if(displaySampleIdentity(ref.container!.getItem(ref.slot!)!)!==sample.identity.original)throw Error('Native restored sample readback failed');ref.container!.moveItem(ref.slot!,destination,owner);}
   const actual=owner.getItem(destination);if(!actual||displaySampleIdentity(actual)!==sample.identity.original)throw Error('Returned sample could not be verified');
  }
  this.cleanup(ctx,record);record.samples=[];record.cursor=0;this.finish(ctx,record);
  for(const key of this.ownedBuffers(stall)){const evidence=this.escrow.inspectDisplay(key);if(evidence.item||!['RESERVED','WITHDRAWN'].includes(evidence.phase))throw Error('Display buffer is not proven empty');this.escrow.release(key);}
 },player);}
}
