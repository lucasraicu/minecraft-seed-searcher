import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ActionFormData,MessageFormData,ModalFormData,MockPlayer} from './mock_minecraft.js';
import {openPackListing,openQuantityOffers} from '../../src/gameplay/market_owner_ui.js';
import {SessionManager} from '../../src/gameplay/validation.js';
function item(typeId:string,amount:number,nameTag?:string):any{return {typeId,amount,nameTag,maxAmount:typeId==='minecraft:shield'?1:64,getLore:()=>nameTag?['Original lore']:[],getComponent:(id:string)=>id.includes('durability')&&nameTag?{damage:7}:undefined,getDynamicPropertyIds:()=>[],getCanDestroy:()=>[],getCanPlaceOn:()=>[],getTags:()=>[]};}
function fixture(tier=20){
 const player=new MockPlayer('pack_owner','Owner'),location={dimension:player.dimension.id,...player.location},stall:any={stallId:'shop',ownerAccountId:'owner',status:'ACTIVE',tier,location,lotIds:['listing']},calls:any[]=[];let qualified=true;
 player.inventoryItems[0]=item('minecraft:arrow',64);player.inventoryItems[1]=item('minecraft:shield',1,'Original shield');
 const lot:any={lotId:'listing',stallId:'shop',sellerAccountId:'owner',status:'ACTIVE',revision:1,priceCoins:20,count:64,escrowSlotKey:'esc_original',itemPreview:{typeId:'minecraft:arrow',amount:64}};
 const platform:any={account:()=> 'owner',isNativeCatalogQualified:()=>qualified,bank:{canMutate:()=>true,refreshDisplays:()=>{}},inventory:{isSupportedItem:()=>({supported:true}),createPreview:(item:any)=>({typeId:item.typeId,amount:item.amount,nameTag:item.nameTag,...(item.nameTag?{damage:7,lore:['Original lore']}:{})}),selectStacks:(_owner:string,slots:number[])=>{calls.push({type:'select',slots});return slots.map(slot=>player.inventoryItems[slot]);}},engine:{getConfig:()=>({storageBackend:'legacy',maxPriceCoins:9999}),getLedger:()=>({stalls:new Map([['shop',stall]]),lots:new Map([['listing',lot]])}),listPack:(owner:string,id:string,name:string,components:any[],price:number)=>{calls.push({type:'list',owner,id,name,components,price});return {ok:true,value:{firstListingMilestonePending:false}};},setQuantityOffers:(owner:string,id:string,offers:any[],revision:number)=>{calls.push({type:'offers',owner,id,offers,revision});return {ok:true,value:{}};}}};
 return {player,location,stall,lot,platform,calls,revoke:()=>{qualified=false;}};
}
async function forms(f:ReturnType<typeof fixture>,modal:(this:ModalFormData)=>Promise<any>,message:(this:MessageFormData)=>Promise<any>,action:(this:ActionFormData)=>Promise<any>=async()=>({selection:0}),offers=false){
 const old=[ActionFormData.prototype.show,ModalFormData.prototype.show,MessageFormData.prototype.show];ActionFormData.prototype.show=action;ModalFormData.prototype.show=modal;MessageFormData.prototype.show=message;SessionManager.acquire(f.player as any,'stall');
 try{if(offers)await openQuantityOffers(f.player as any,f.platform,f.stall,f.location);else await openPackListing(f.player as any,f.platform,f.stall,f.location);}finally{[ActionFormData.prototype.show,ModalFormData.prototype.show,MessageFormData.prototype.show]=old;if(SessionManager.isBusy(f.player as any))SessionManager.release(f.player as any);}
}
test('pack owner explicitly confirms every exact component before one fresh same-tick multi-slot selection and one listing call',async()=>{
 const f=fixture();let modal=0,body='';await forms(f,async function(){modal++;return {formValues:modal===1?['Hunting Pack','20',1]:[modal===2?'64':'1']};},async function(){body=this.bodyText!;return {selection:0};});assert.match(body,/64 × arrow/);assert.match(body,/1 × Original shield/);assert.match(body,/Damage: 7/);assert.match(body,/Original lore/);assert.match(body,/one listing position/);assert.match(body,/Shelf originals remain accounted/);assert.deepEqual(f.calls[0],{type:'select',slots:[0,1]});assert.equal(f.calls[1].type,'list');assert.deepEqual(f.calls[1].components.map((component:any)=>component.count),[64,1]);assert.equal(f.calls[1].price,20);
});
test('a changed component, owner, tier, qualification or session during pack confirmation cannot take any item',async()=>{
 for(const change of ['item','owner','tier','qualification','session']){const f=fixture();let modal=0;await forms(f,async()=>({formValues:++modal===1?['Pack','20',1]:[modal===2?'64':'1']}),async()=>{if(change==='item')f.player.inventoryItems[0]!.amount=63;else if(change==='owner')f.stall.ownerAccountId='new_owner';else if(change==='tier')f.stall.tier=10;else if(change==='qualification')f.revoke();else{SessionManager.release(f.player as any);SessionManager.acquire(f.player as any,'other');}return {selection:0};});assert.equal(f.calls.length,0,change);}
});
test('locked pack selection discloses the remaining30coin upgrades and never buys capacity or opens item selection',async()=>{
 const f=fixture(5);let body='';await forms(f,async()=>{throw Error('Locked feature must not choose items');},async function(){body=this.bodyText!;return {selection:1};});assert.match(body,/Requires twenty listing slots/);assert.match(body,/30 coins total/);assert.match(body,/does not buy an upgrade/);assert.equal(f.calls.length,0);
});
test('quantity offers keep the captured listing revision and require an explicit no-charge configuration confirmation',async()=>{
 const f=fixture();let body='';await forms(f,async()=>({formValues:['2','38','3','54','','']}),async function(){body=this.bodyText!;f.lot.revision=2;return {selection:0};},async()=>({selection:0}),true);assert.match(body,/38 coins for 2/);assert.match(body,/54 coins for 3/);assert.match(body,/no charge/);assert.deepEqual(f.calls[0],{type:'offers',owner:'owner',id:'listing',offers:[{minimumCopies:2,totalCoins:38},{minimumCopies:3,totalCoins:54}],revision:1});
});
