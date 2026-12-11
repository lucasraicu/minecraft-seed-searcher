import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,system,MockPlayer,ActionFormData,ModalFormData,MessageFormData} from './mock_minecraft.js';
import {MinecraftInventory} from '../../src/runtime/inventory.js';
import {inventoryStockGroups} from '../../src/gameplay/inventory_stock.js';
import {openStockListing} from '../../src/gameplay/market_owner_ui.js';
import {SessionManager} from '../../src/gameplay/validation.js';
class ExactItem{
 maxAmount=64;nameTag:string|undefined;lockMode='none';keepOnDeath=false;
 constructor(public typeId:string,public amount:number,public variant=''){this.nameTag=variant||undefined;}
 clone(){return new ExactItem(this.typeId,this.amount,this.variant);}
 getComponent(){return undefined;}getLore(){return [];}getDynamicPropertyIds(){return [];}getDynamicProperty(){return undefined;}getCanDestroy(){return [];}getCanPlaceOn(){return [];}getTags(){return [];}
 isStackableWith(other:ExactItem){return this.typeId===other.typeId&&this.variant===other.variant;}
}
function nativeFixture(counts=[64,64]){
 const previous={players:world.getAllPlayers,get:world.getDynamicProperty,tick:system.currentTick};
 const items:Array<ExactItem|undefined>=new Array(36).fill(undefined);counts.forEach((count,i)=>items[i]=new ExactItem('minecraft:cobblestone',count));
 const container={size:36,getItem:(slot:number)=>items[slot]?.clone(),setItem:(slot:number,item?:ExactItem)=>{items[slot]=item?.clone();}},player:any={id:'native-stock',isValid:true,getDynamicProperty:()=> 'seller',getComponent:(name:string)=>name==='inventory'||name==='minecraft:inventory'?{container}:undefined};
 world.getAllPlayers=()=>[player];world.getDynamicProperty=()=>undefined;system.currentTick=100;
 return {items,container,port:new MinecraftInventory(),restore(){world.getAllPlayers=previous.players;world.getDynamicProperty=previous.get;system.currentTick=previous.tick;}};
}
test('native group binds two64stacks, removes eight exact16unit purchases, and never exceeds native stack limits',()=>{
 const f=nativeFixture();try{
  const handle=f.port.selectStockGroup('seller',[0,1]);assert.equal(f.port.describeExactItem(handle).count,128);let removed=0;
  for(let i=0;i<8;i++){assert(f.port.hasItem('seller',item=>item===handle,16));const result=f.port.removeItem('seller',item=>item===handle,16);assert.equal(result.success,true);assert.equal(result.item!.amount,16);removed+=result.item!.amount;}
  assert.equal(removed,128);assert.equal(f.items.filter(Boolean).length,0);assert.equal(f.port.hasItem('seller',item=>item===handle,1),false);
 }finally{f.restore();}
});
test('native group handles a purchase spanning fragmented20+12stacks and retains exact variant',()=>{
 const f=nativeFixture([20,12]);try{
  f.items[0]!.variant=f.items[1]!.variant='Builder stock';f.items[0]!.nameTag=f.items[1]!.nameTag='Builder stock';
  const handle=f.port.selectStockGroup('seller',[0,1]);
  assert.equal(f.port.removeItem('seller',item=>item===handle,16).item!.nameTag,'Builder stock');
  assert.equal(f.port.removeItem('seller',item=>item===handle,16).item!.amount,16);assert(f.items.every(item=>!item));
 }finally{f.restore();}
});
test('grouping keeps metadata variants apart and stale or changed selections cannot remove stock',()=>{
 const f=nativeFixture();try{
  f.items[1]=new ExactItem('minecraft:cobblestone',64,'Named');
  const groups=inventoryStockGroups(f.items.flatMap((item,slot)=>item?[{slot,item:item as any}]:[]));assert.equal(groups.length,2);
  assert.throws(()=>f.port.selectStockGroup('seller',[0,1]),/equivalent/);
  f.items[1]=new ExactItem('minecraft:cobblestone',64);const handle=f.port.selectStockGroup('seller',[0,1]);f.items[1]!.amount=63;
  assert.equal(f.port.hasItem('seller',item=>item===handle,128),false);assert.throws(()=>f.port.removeItem('seller',item=>item===handle,16),/changed/);assert.equal(f.items[0]!.amount,64);
  const fresh=f.port.selectStockGroup('seller',[0,1]);system.currentTick++;assert.equal(f.port.removeItem('seller',item=>item===fresh,16).success,false);assert.equal(f.items[0]!.amount,64);
 }finally{f.restore();}
});
test('stock picker confirms128units as eight16unit purchases using exactly one logical listing',async()=>{
 const player=new MockPlayer('stock-ui','Seller'),location={dimension:player.dimension.id,...player.location},stall:any={stallId:'stock',ownerAccountId:'seller',status:'ACTIVE',location,lotIds:[],tier:5};
 player.inventoryItems[0]=new ExactItem('minecraft:cobblestone',64) as any;player.inventoryItems[1]=new ExactItem('minecraft:cobblestone',64) as any;
 const calls:any[]=[],platform:any={account:()=> 'seller',isNativeCatalogQualified:()=>true,bank:{canMutate:()=>true,refreshDisplays(){}},engine:{getConfig:()=>({storageBackend:'legacy',maxPriceCoins:9999}),getLedger:()=>({stalls:new Map([['stock',stall]])}),listStock:(...args:any[])=>{calls.push(args);return {ok:true,value:{firstListingMilestonePending:false}};}},inventory:{isSupportedItem:()=>({supported:true}),createPreview:(item:any)=>({typeId:item.typeId,amount:item.amount}),selectStockGroup:(_owner:string,slots:number[])=>{assert.deepEqual(slots,[0,1]);return player.inventoryItems[0];}}};
 const old=[ActionFormData.prototype.show,ModalFormData.prototype.show,MessageFormData.prototype.show];let modal=0;
 ActionFormData.prototype.show=async function(){assert.ok(!this.buttons.some(b=>b.text==='Next page'));const choice=this.buttons.findIndex(b=>b.text.includes('128 available'));assert.ok(choice>=0);return {selection:choice} as any;};
 ModalFormData.prototype.show=async()=>({formValues:++modal===1?['16','5']:['128']} as any);
 MessageFormData.prototype.show=async function(){assert.match(this.bodyText!,/128 units stocked = 8 purchases/);assert.match(this.bodyText!,/Uses one listing slot/);return {selection:0} as any;};
 SessionManager.acquire(player as any,'stock');try{await openStockListing(player as any,platform,stall,location);assert.equal(calls.length,1);assert.deepEqual(calls[0].slice(3),[16,5,128,'Cobblestone']);}
 finally{[ActionFormData.prototype.show,ModalFormData.prototype.show,MessageFormData.prototype.show]=old;SessionManager.release(player as any);}
});
