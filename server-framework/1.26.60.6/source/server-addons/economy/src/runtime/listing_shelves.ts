import type {EconomyEngine} from '../core/engine.js';
import type {StoragePort} from '../core/ports.js';
import type {ItemStack,Player} from '@minecraft/server';
import type {NativeShelfDisplays} from './shelf_displays.js';
import type {BankChestEscrow} from './bank_storage.js';
export const SHELF_BUSY_MESSAGE='This shop is updating its display. Reopen the shop in a moment.';
export interface ListingShelfChoice{lotId:string;component:number;label:string;}
interface Selection{version:1;owner:string;choices:Array<{lotId:string;component:number}>;cursor:number;nextRotationAt:number;}
/** One coordinator owns the bank's shared native workspace. Financial mutation
 * runs synchronously only after all displayed originals have been recalled. */
export class ListingShelves{
 private readonly busy=new Set<string>();
 private readonly mutating=new Set<string>();
 private readonly refreshFinished=new Map<string,Promise<void>>();
 private readonly waitingForRefresh=new Set<string>();
 // Every stall shares the bank's physical transfer blocks. Serialize only
 // calls that actually move originals through those blocks.
 private workspaceTail:Promise<void>=Promise.resolve();
 private async transfer(operation:()=>Promise<void>):Promise<void>{
  const previous=this.workspaceTail;
  let release!:()=>void;
  this.workspaceTail=new Promise<void>(resolve=>{release=resolve;});
  try{
   await previous;
   await operation();
  }finally{release();}
 }
 constructor(private readonly store:StoragePort,private readonly engine:EconomyEngine<ItemStack>,private readonly native:NativeShelfDisplays,private readonly escrow:BankChestEscrow,private readonly qualified:()=>boolean){}
 private key(stall:string){return `listing_shelf_v1_${stall}`;}
 private state(stall:string):Selection{
  const shop=this.engine.getLedger().stalls.get(stall);if(!shop)throw Error('Shop is unavailable');const raw=this.store.loadShard(this.key(stall));
  if(raw===null)return {version:1,owner:shop.ownerAccountId,choices:[],cursor:0,nextRotationAt:0};
  const value=JSON.parse(raw) as Selection;
  if(value.version!==1||typeof value.owner!=='string'||!Array.isArray(value.choices)||value.choices.length>9||new Set(value.choices.map(row=>`${row.lotId}:${row.component}`)).size!==value.choices.length||value.choices.some(row=>typeof row.lotId!=='string'||!row.lotId||!Number.isSafeInteger(row.component)||row.component<0||row.component>5)||!Number.isSafeInteger(value.cursor)||value.cursor<0||!Number.isSafeInteger(value.nextRotationAt)||value.nextRotationAt<0)throw Error('Listing shelf selection is invalid');
  if(value.owner!==shop.ownerAccountId){if(!this.native.canRelink(stall))throw Error('Old shelf custody still belongs to its original owner');return {version:1,owner:shop.ownerAccountId,choices:[],cursor:0,nextRotationAt:0};}return value;
 }
 private save(stall:string,value:Selection):void{const raw=JSON.stringify(value);this.store.saveShard(this.key(stall),raw);if(this.store.loadShard(this.key(stall))!==raw)throw Error('Shelf selection save unverified');}
 choices(stall:string):ListingShelfChoice[]{
  const shop=this.engine.getLedger().stalls.get(stall);if(!shop||shop.status!=='ACTIVE')return [];
  return shop.lotIds.flatMap(id=>{const lot=this.engine.getLedger().lots.get(id);if(!lot||lot.status!=='ACTIVE'||lot.sellerAccountId!==shop.ownerAccountId||lot.catalog&&!lot.catalog.stock.length)return [];
   return lot.catalog?lot.catalog.components.map((component,index)=>({lotId:id,component:index,label:`${lot.catalog!.name}: ${component.preview.nameTag||component.preview.typeId.replace('minecraft:','').replace(/_/g,' ')}`})):[{lotId:id,component:0,label:lot.itemPreview.nameTag||lot.itemPreview.typeId.replace('minecraft:','').replace(/_/g,' ')}];});
 }
 ready(stall:string,creating=false):boolean{
  try{if(this.native.isMoving(stall)||(this.busy.has(stall)&&!this.mutating.has(stall)))return false;const record=this.native.snapshot(stall);if(record.status!=='READY'||record.pending)return false;
   if(creating&&this.mutating.has(stall)&&record.samples.length&&this.qualified()){
    const loans=this.escrow.stockLoans(stall);
    return loans.length===record.samples.length&&record.samples.every(sample=>sample.place==='SHELF'&&loans.some(row=>row.key===sample.sourceKey&&row.loan.phase==='BORROWED'&&row.loan.id===sample.identity.sampleId));
   }
   return this.escrow.stockReady(stall)&&!record.samples.some(sample=>sample.sourceKey);}catch{return false;}
 }
 private async recall(stall:string):Promise<void>{
  const record=this.native.snapshot(stall);
  if(record.samples.some(sample=>!sample.sourceKey)){if(record.status!=='READY')throw Error('Legacy sample return needs owner recovery');return;}
  if(record.samples.length||record.pending||this.escrow.stockLoans(stall).length)await this.transfer(()=>this.native.recallListingStock(stall));
 }
 private async draw(stall:string,rotate=false):Promise<void>{
  if(!this.qualified())return;
  const shop=this.engine.getLedger().stalls.get(stall);if(!shop||shop.status!=='ACTIVE')return;
  const record=this.native.snapshot(stall);if(record.samples.some(sample=>!sample.sourceKey))return;
  if(record.pending)throw Error('Resolve the shelf transfer before redrawing');
  const state=this.state(stall),available=this.choices(stall),limit=(shop.tier??5)>=10?9:3;
  let pool=state.choices.length?state.choices.map(row=>available.find(choice=>choice.lotId===row.lotId&&choice.component===row.component)).filter((row):row is ListingShelfChoice=>!!row):available.slice(0,limit);
  if(!pool.length)pool=available.slice(0,limit);
  if(rotate&&pool.length>3)state.cursor=(state.cursor+3)%pool.length;
  const selected=Array.from({length:Math.min(3,pool.length)},(_,index)=>pool[(state.cursor+index)%pool.length]);
  const keys=selected.map(choice=>{const lot=this.engine.getLedger().lots.get(choice.lotId)!;return lot.catalog?lot.catalog.stock[0].escrowSlotKeys[choice.component]:lot.escrowSlotKey;});
  state.nextRotationAt=Date.now()+60000;this.save(stall,state);
  if(record.samples.length&&!record.samples.every((sample,i)=>sample.sourceKey===keys[i]))return;
  if(keys.length>record.samples.length)await this.transfer(()=>this.native.showListingStock(stall,keys));
 }
 async withStockReady<T>(stall:string,guard:()=>void,action:()=>T,creating=false):Promise<T>{
  // One foreground operation can reserve the next turn behind background IO.
  const refresh=this.refreshFinished.get(stall);
  if(refresh&&!this.waitingForRefresh.has(stall)){
   this.waitingForRefresh.add(stall);
   try{await refresh;}finally{this.waitingForRefresh.delete(stall);}
  }
  if(this.native.isMoving(stall)||this.busy.has(stall)||this.waitingForRefresh.has(stall))throw Error(SHELF_BUSY_MESSAGE);
  this.busy.add(stall);
  try{
   guard();
   const record=this.native.snapshot(stall);
   const append=creating&&this.qualified()&&record.status==='READY'&&!record.pending&&record.samples.length>0&&record.samples.every(s=>s.sourceKey&&s.place==='SHELF');
   if(!append)await this.recall(stall);
   guard();this.mutating.add(stall);
   if(!this.ready(stall,creating))throw Error('Shelf originals remain held; inspect their native custody');
   let result:T;
   try{result=action();}finally{this.mutating.delete(stall);}
   // Redraw failure must never turn a saved financial result into a retry prompt.
   try{await this.draw(stall);}catch(error){console.warn(`[LISTING_SHELF_DRAW] Saved transaction result retained; display requires recovery: ${String(error)}`);}
   return result;
  }finally{this.mutating.delete(stall);this.busy.delete(stall);}
 }
 async select(stall:string,choices:readonly {lotId:string;component:number}[],guard:()=>void):Promise<void>{
  if(this.busy.has(stall)||this.waitingForRefresh.has(stall))throw Error(SHELF_BUSY_MESSAGE);this.busy.add(stall);
  try{
   guard();const shop=this.engine.getLedger().stalls.get(stall),available=this.choices(stall),limit=(shop?.tier??5)>=10?9:3;
   if(!shop||choices.length>limit||new Set(choices.map(row=>`${row.lotId}:${row.component}`)).size!==choices.length||choices.some(row=>!available.some(option=>option.lotId===row.lotId&&option.component===row.component)))throw Error(`Choose up to ${limit} distinct available listing components`);
   await this.recall(stall);guard();const state=this.state(stall);state.choices=choices.map(row=>({...row}));state.cursor=0;state.nextRotationAt=0;this.save(stall,state);await this.draw(stall);
  }finally{this.busy.delete(stall);}
 }
 async migrateLegacy(stall:string,player:Player,guard:()=>void):Promise<void>{
  if(this.busy.has(stall)||this.waitingForRefresh.has(stall))throw Error(SHELF_BUSY_MESSAGE);this.busy.add(stall);
  try{guard();const record=this.native.snapshot(stall);if(record.samples.some(sample=>!sample.sourceKey))await this.transfer(()=>{guard();return this.native.returnAll(stall,player);});else await this.recall(stall);guard();await this.draw(stall);}finally{this.busy.delete(stall);}
 }
 async refresh(stall:string):Promise<void>{
  if(this.busy.has(stall)||this.waitingForRefresh.has(stall)||!this.qualified())return;
  const shop=this.engine.getLedger().stalls.get(stall);if(!shop||shop.status!=='ACTIVE')return;
  const state=this.state(stall),record=this.native.snapshot(stall);if(record.samples.some(sample=>!sample.sourceKey)||record.status!=='READY'||record.pending)return;
  if(record.samples.length&&((shop.tier??5)<10||Date.now()<state.nextRotationAt))return;
  let release!:()=>void;
  this.refreshFinished.set(stall,new Promise<void>(resolve=>{release=resolve;}));
  this.busy.add(stall);
  try{await this.recall(stall);await this.draw(stall,true);}
  finally{this.busy.delete(stall);this.refreshFinished.delete(stall);release();}
 }
}
