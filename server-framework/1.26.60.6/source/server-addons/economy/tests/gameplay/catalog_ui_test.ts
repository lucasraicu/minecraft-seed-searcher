import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ActionFormData,MessageFormData,ModalFormData,MockPlayer,system} from './mock_minecraft.js';
import {openShopCatalog} from '../../src/gameplay/catalog_ui.js';
import {SessionManager} from '../../src/gameplay/validation.js';
function fixture(count=1){
 const player=new MockPlayer('catalog_buyer','Buyer'),location={dimension:player.dimension.id,...player.location},stall:any={stallId:'shop',ownerAccountId:'seller',status:'ACTIVE',displayName:'Trail Shop',lotIds:[],location},lots=new Map<string,any>(),calls:any[]=[];let coins=100;
 for(let i=0;i<count;i++){const id=`listing_${i}`,lot:any={lotId:id,stallId:'shop',sellerAccountId:'seller',status:'ACTIVE',revision:1,priceCoins:20,count:65,escrowSlotKey:`esc_${i}_0`,itemPreview:{typeId:'minecraft:arrow',amount:64},catalog:{version:1,kind:'PACK',name:`Pack ${i}`,components:[{quantity:64,nativeMaxStack:64,identity:'arrows',preview:{typeId:'minecraft:arrow',amount:64}},{quantity:1,nativeMaxStack:1,identity:'shield',preview:{typeId:'minecraft:shield',amount:1,nameTag:'Original shield',damage:7,lore:['Kept original']}}],stock:Array.from({length:3},(_,j)=>({copyId:`copy_${i}_${j}`,escrowSlotKeys:[`esc_${i}_${j}_a`,`esc_${i}_${j}_s`]})),offers:[{minimumCopies:2,totalCoins:38},{minimumCopies:3,totalCoins:54}]} };lots.set(id,lot);stall.lotIds.push(id);}
 const platform:any={account:()=> 'buyer',bank:{canMutate:()=>true,refreshDisplays:()=>{}},engine:{getConfig:()=>({storageBackend:'legacy'}),getLedger:()=>({stalls:new Map([['shop',stall]]),lots}),getAccount:()=>({displayName:'Seller'}),getBalance:()=>({ok:true,value:{coins}}),buyLot:(_buyer:string,id:string,options:any)=>{calls.push({id,options});lots.get(id).status='SOLD';return {ok:true,value:{opId:`buy_${id}`,buyerAccountId:'buyer',priceCoins:options.expectedTotal,count:195}};}}};
 return {player,location,stall,lots,platform,calls,balance:(value:number)=>{coins=value;}};
}
async function forms(f:ReturnType<typeof fixture>,action:(this:ActionFormData)=>Promise<any>,modal:(this:ModalFormData)=>Promise<any>,message:(this:MessageFormData)=>Promise<any>,preview=false){
 const old=[ActionFormData.prototype.show,ModalFormData.prototype.show,MessageFormData.prototype.show];ActionFormData.prototype.show=action;ModalFormData.prototype.show=modal;MessageFormData.prototype.show=message;SessionManager.acquire(f.player as any,'stall');
 try{await openShopCatalog(f.player as any,f.platform,f.stall,f.location,preview);}finally{[ActionFormData.prototype.show,ModalFormData.prototype.show,MessageFormData.prototype.show]=old;if(SessionManager.isBusy(f.player as any))SessionManager.release(f.player as any);}
}
test('five-row catalog keeps its page when returning from full listing details and never charges for browsing',async()=>{
 const f=fixture(11);let step=0;
 await forms(f,async function(){step++;if(step===1){assert.equal(this.buttons.filter(button=>button.text.startsWith('Pack ')).length,5);return {selection:5};}if(step===2){assert.match(this.bodyText!,/Page 2\/3/);return {selection:0};}if(step===3){assert.match(this.bodyText!,/64 × Arrow/);assert.match(this.bodyText!,/Original shield/);assert.match(this.bodyText!,/Damage: 7/);return {selection:1};}assert.match(this.bodyText!,/Page 2\/3/);return {canceled:true};},async()=>{throw Error('Browsing must not open quantity');},async()=>{throw Error('Browsing must not confirm payment');});assert.equal(f.calls.length,0);
});
test('three packs show every multiplied component, 60-coin total and 40-coin balance before explicit confirmation',async()=>{
 const f=fixture();let action=0,confirmation='';await forms(f,async function(){return ++action<=2?{selection:0}:{canceled:true};},async function(){assert.equal(this.controls[0].items.length,3);assert.match(this.controls[0].items[2],/60 coins/);return {formValues:[2]};},async function(){confirmation=this.bodyText!;return {selection:0};});assert.match(confirmation,/192 × Arrow/);assert.match(confirmation,/3 × Original shield/);assert.match(confirmation,/Total: 60 coins/);assert.match(confirmation,/Current balance: 100/);assert.match(confirmation,/Balance after purchase: 40/);assert.equal(f.calls.length,1);assert.deepEqual(f.calls[0].options,{copies:3,expectedRevision:1,expectedPrice:20,expectedTotal:60});
});
test('the last copy goes directly to purchase confirmation and only charges after approval',async()=>{
 const f=fixture();
 f.lots.get('listing_0').catalog.stock.length=1;
 let screens=0, confirmations=0;
 await forms(f,async function(){
  screens++;
  if(screens===2)assert.equal(this.buttons[0].text,'Review purchase');
  return screens<=2?{selection:0}:{canceled:true};
 },async()=>assert.fail('A single copy does not require a quantity form'),async function(){
  confirmations++;
  assert.match(this.bodyText!,/Total: 20 coins/);
  assert.equal(f.calls.length,0);
  return {selection:0};
 });
 assert.equal(confirmations,1);
 assert.deepEqual(f.calls,[{id:'listing_0',options:{copies:1,expectedRevision:1,expectedPrice:20,expectedTotal:20}}]);
});
test('a changed quote or wallet balance during confirmation requires a new review and cannot silently pay the updated amount',async()=>{
 for(const change of ['price','balance','owner','session']){const f=fixture();let action=0;await forms(f,async()=>++action<=2?{selection:0}:{canceled:true},async()=>({formValues:[0]}),async()=>{if(change==='price'){f.lots.get('listing_0').priceCoins=25;f.lots.get('listing_0').revision++;f.platform.engine.buyLot=(_buyer:string,_id:string,options:any)=>{assert.equal(options.expectedPrice,20);assert.equal(options.expectedRevision,1);return {ok:false,error:{message:'Stale revision'}};};}else if(change==='balance')f.balance(99);else if(change==='owner')f.stall.ownerAccountId='someone_else';else{SessionManager.release(f.player as any);SessionManager.acquire(f.player as any,'replacement');}return {selection:0};});assert.equal(f.calls.length,0);}
});
test('customer preview never exposes a purchase action, quantity entry or payment confirmation',async()=>{
 const f=fixture();let action=0;await forms(f,async function(){action++;if(action===1)return {selection:0};if(action===2){assert.equal(this.buttons.length,1);assert.equal(this.buttons[0].text,'Back');return {selection:0};}return {canceled:true};},async()=>{throw Error('Preview cannot choose quantity');},async()=>{throw Error('Preview cannot pay');},true);assert.equal(f.calls.length,0);
});
test('component delivery yields between durable claims and announces success only after the original sale settles',async()=>{
 const f=fixture(),timeout=system.runTimeout;let claims=0,yields=0,actions=0;const claimTicks:number[]=[];
 f.platform.engine.buyLot=()=>({ok:true,value:{opId:'pending_purchase',buyerAccountId:'buyer',priceCoins:20,count:65,deliveryPending:true,recoveryId:'recovery'}});
 f.platform.engine.claimRecoveryItem=()=>{claimTicks.push(yields);return {ok:true,value:{count:++claims===1?64:1,moreRemaining:claims===1,blockedRemainder:false}};};f.platform.engine.isSaleCompleted=()=>claims===2;
 system.runTimeout=(callback:Function)=>{yields++;callback();return 1;};
 try{await forms(f,async()=>++actions<=2?{selection:0}:{canceled:true},async()=>({formValues:[0]}),async()=>({selection:0}));}finally{system.runTimeout=timeout;}
 assert.equal(claims,2);assert.deepEqual(claimTicks,[2,3]);assert.ok(f.player.messagesSent.some(message=>message.includes('Purchased 1 complete pack')));
});

import {world} from './mock_minecraft.js';
import {CUSTOM_UI_KEY,FOOTER_TAG,LAYOUT_MARKERS,MARKER_PREFIX} from '../../src/gameplay/ui/menu.js';
const assertNoCustomMarkers=(text:string)=>{
 for(const marker of [...Object.values(LAYOUT_MARKERS),FOOTER_TAG,MARKER_PREFIX])assert.ok(!text.includes(marker),`unexpected marker in ${text}`);
};
test('legacy custom switch still renders five-row stock shop, preserves real lot details and page on Back',async()=>{
 const f=fixture(7),get=world.getDynamicProperty;let step=0;
 world.getDynamicProperty=key=>key===CUSTOM_UI_KEY?true:get(key);
 try{
  await forms(f,async function(){
   step++;
   assertNoCustomMarkers(this.titleText??'');
   assert.ok(this.buttons.every(b=>b.text!==''&&typeof b.icon==='string'&&b.icon.startsWith('textures/')),'no empty/phantom buttons');
   for(const b of this.buttons)assertNoCustomMarkers(b.text);
   if(step===1){
    assert.equal(this.titleText,'Shop · Trail Shop');
    assert.match(this.bodyText!,/Page 1 of 2/);
    assert.deepEqual(this.buttons.map(b=>b.text.split('\n')[0]),['Pack 0','Pack 1','Pack 2','Pack 3','Pack 4','Next page','Close']);
    assert.equal(this.buttons[0].icon,'textures/items/arrow');
    assert.match(this.buttons[4].text,/20 coins · 2 items in pack/);
    return {selection:5};
   }
   if(step===2){
    assert.match(this.bodyText!,/Page 2 of 2/);
    assert.deepEqual(this.buttons.map(b=>b.text.split('\n')[0]),['Pack 5','Pack 6','Previous page','Close']);
    return {selection:1};
   }
   if(step===3){
    assert.equal(this.titleText,'Shop · Pack 6');
    assert.match(this.bodyText!,/Pack 6/);
    assert.match(this.bodyText!,/64 × Arrow/);
    assert.match(this.bodyText!,/Original shield/);
    assert.match(this.bodyText!,/Damage: 7/);
    assert.match(this.bodyText!,/20 coins each/);
    assert.deepEqual(this.buttons.map(b=>b.text),['Choose quantity','Back']);
    assert.equal(this.buttons[0].icon,'textures/items/arrow');
    return {selection:1};
   }
   assert.match(this.bodyText!,/Page 2 of 2/);
   assert.deepEqual(this.buttons.map(b=>b.text.split('\n')[0]),['Pack 5','Pack 6','Previous page','Close']);
   return {selection:3};
  },async()=>assert.fail('Unexpected quantity'),async()=>assert.fail('Unexpected purchase'));
  assert.equal(step,4);assert.equal(f.calls.length,0);
 }finally{world.getDynamicProperty=get;}
});

import {PREVIEW_MARK} from '../../src/gameplay/catalog_ui.js';
test('stock shop and listing details keep a clear customer-preview label without purchase actions',async()=>{
 for(const custom of [true,false]){
  const f=fixture(),get=world.getDynamicProperty,bodies:string[]=[];let step=0;
  world.getDynamicProperty=key=>key===CUSTOM_UI_KEY?custom:get(key);
  try{
   await forms(f,async function(){step++;bodies.push(this.bodyText??'');
    assertNoCustomMarkers(this.titleText??'');
    assert.ok(this.buttons.every(b=>b.text!==''),'no phantom buttons');
    if(step===1){
     assert.deepEqual(this.buttons.map(b=>b.text.split('\n')[0]),['Pack 0','Close']);
     return {selection:0};
    }
    assert.equal(this.titleText,'Shop · Pack 0');
    assert.deepEqual(this.buttons.map(b=>b.text),['Back']);
    return {canceled:true};
   },async()=>assert.fail('Preview cannot choose quantity'),async()=>assert.fail('Preview cannot pay'),true);
  }finally{world.getDynamicProperty=get;}
  assert.equal(step,2);assert.equal(f.calls.length,0);
  assert.match(bodies[0],/Customer preview · Sold by Seller/);
  assert.match(bodies[1],new RegExp(PREVIEW_MARK));
  assert.match(bodies[1],/64 × Arrow/);
  assert.match(bodies[1],/Original shield/);
  assert.match(bodies[1],/20 coins each/);
 }
 // A live shop (not a preview) never shows the marker.
 const f=fixture(),get=world.getDynamicProperty;let body='';world.getDynamicProperty=key=>key===CUSTOM_UI_KEY?true:get(key);
 try{await forms(f,async function(){body=this.bodyText??'';return {canceled:true};},async()=>({canceled:true}),async()=>({canceled:true}));}finally{world.getDynamicProperty=get;}
 assert.doesNotMatch(body,/Customer preview/);assert.match(body,/Seller/);
});
