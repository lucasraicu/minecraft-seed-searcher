import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ActionFormData,MessageFormData,ModalFormData} from './mock_minecraft.js';
import {serviceUiFixture} from './service_fixture.js';
import {SpecialRequestError,SpecialRequests} from '../../src/core/special_requests_engine.js';
import {RequestCustodyError} from '../../src/runtime/request_custody.js';
import {openSpecialRequestsMenu} from '../../src/gameplay/special_requests_ui.js';
import {SessionManager} from '../../src/gameplay/validation.js';
function fixture(){
 const f=serviceUiFixture(),anchor={dimension:'minecraft:overworld',...f.player.location};
 const block={typeId:'economy:job_board',location:anchor,dimension:f.player.dimension};
 (f.player.dimension as any).getBlock=()=>block;(f.platform.bank as any).isTerminal=()=>true;
 let nativeEffects=0;
 const jobs=new SpecialRequests(f.services.gateway,f.services,{prepareFulfillment:()=>({manifest:'native delivery',execute:()=>{nativeEffects++;return 'COMPLETE';}}),prepareCollection:()=>({manifest:'native collection',execute:()=>{nativeEffects++;return 'COMPLETE';}})});
 f.platform.requests=jobs as any;
 return {...f,jobs,anchor,effects:()=>nativeEffects};
}
test('request menu posts a real funded request and preserves card/session checks',async()=>{
 const f=fixture(),show=ActionFormData.prototype.show,modal=ModalFormData.prototype.show,confirm=MessageFormData.prototype.show;
 f.services.enable(f.account,'REQUESTS',1,Date.now());
 try{
  ActionFormData.prototype.show=async()=>({canceled:false,selection:0} as any);
  ModalFormData.prototype.show=async function(){return {canceled:false,formValues:String((this as any).titleText).endsWith('Find an item')?['carrot']:['64','20']} as any;};
  MessageFormData.prototype.show=async()=>({canceled:false,selection:0} as any);
  await openSpecialRequestsMenu(f.player as any,f.platform,f.anchor);
  assert.equal(f.jobs.all().length,1);assert.equal(f.jobs.all()[0].item.typeId,'minecraft:carrot');assert.equal(f.jobs.all()[0].item.count,64);
  assert.equal(f.engine.getAccount(f.account)!.coins,80);assert.equal(f.engine.getLedger().monetary.jobHeldCoins,20);
  assert.equal(SessionManager.isBusy(f.player as any),false);
 }finally{ActionFormData.prototype.show=show;ModalFormData.prototype.show=modal;MessageFormData.prototype.show=confirm;}
});
test('request menu gives an explicit teller step when Special Requests are disabled',async()=>{
 const f=fixture();await openSpecialRequestsMenu(f.player as any,f.platform,f.anchor);
 assert.ok(f.player.messagesSent.some(m=>m.includes('not enabled')&&m.includes('teller')));assert.equal(f.jobs.all().length,0);
 assert.equal(SessionManager.isBusy(f.player as any),false);
});
test('request collection button completes the saved delivery once',async()=>{
 const f=fixture(),show=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;
 f.services.enable(f.account,'REQUESTS',1,Date.now());
 const job=f.jobs.post(f.account,{typeId:'minecraft:carrot',count:64},20,1,Date.now());
 f.engine.getOrCreateAccount('courier','Courier');f.engine.commit();f.jobs.fulfill('courier',job.id,job.revision,Date.now());
 try{
  let step=0;ActionFormData.prototype.show=async()=>({canceled:false,selection:step++===0?2:0} as any);
  MessageFormData.prototype.show=async()=>({canceled:false,selection:0} as any);
  await openSpecialRequestsMenu(f.player as any,f.platform,f.anchor);
  assert.equal(f.jobs.get(job.id).status,'COLLECTED');assert.equal(f.effects(),2);assert.equal(f.engine.getAccount('courier')!.pendingCoins,20);
  assert.equal(SessionManager.isBusy(f.player as any),false);
 }finally{ActionFormData.prototype.show=show;MessageFormData.prototype.show=confirm;}
});
test('leaving the board during confirmation never posts or charges',async()=>{
 const f=fixture(),show=ActionFormData.prototype.show,modal=ModalFormData.prototype.show,confirm=MessageFormData.prototype.show;
 f.services.enable(f.account,'REQUESTS',1,Date.now());
 try{
  ActionFormData.prototype.show=async()=>({canceled:false,selection:0} as any);
  ModalFormData.prototype.show=async function(){return {canceled:false,formValues:String((this as any).titleText).endsWith('Find an item')?['carrot']:['64','20']} as any;};
  MessageFormData.prototype.show=async()=>{f.player.location={x:1000,y:64,z:1000};return {canceled:false,selection:0} as any;};
  await openSpecialRequestsMenu(f.player as any,f.platform,f.anchor);
  assert.equal(f.jobs.all().length,0);assert.equal(f.engine.getAccount(f.account)!.coins,100);
 }finally{ActionFormData.prototype.show=show;ModalFormData.prototype.show=modal;MessageFormData.prototype.show=confirm;}
});

import {requestStatusLabel,timeLeft} from '../../src/gameplay/special_requests_ui.js';
test('request board explains status and time left in plain words',()=>{
 assert.equal(requestStatusLabel({status:'COMPLETE'},true),'Delivered: collect it');
 assert.equal(requestStatusLabel({status:'HELD'},false),'Held for operator review');
 const now=1_000_000;
 assert.equal(timeLeft(now+(2*24+5)*3_600_000+1,now),'2d 5h left');
 assert.equal(timeLeft(now+3*3_600_000+5,now),'3h left');
 assert.equal(timeLeft(now+90_000,now),'2m left');
 assert.equal(timeLeft(now,now),'Expired');
});
test('board pages hold 8 requests with a readable line each and blocks posting past the slot limit',async()=>{
 const f=fixture(),show=ActionFormData.prototype.show;
 f.services.enable(f.account,'REQUESTS',1,Date.now());
 const forms:any[]=[];
 try{
  let step=0;ActionFormData.prototype.show=async function(){forms.push(this);return {canceled:false,selection:step++===0?0:99} as any;};
  f.jobs.post(f.account,{typeId:'minecraft:carrot',count:64},20,1,Date.now());
  await openSpecialRequestsMenu(f.player as any,f.platform,f.anchor);
  assert.ok(f.player.messagesSent.some((m:string)=>/Upgrade to 5 at a teller/.test(m)),'clear next step when the free slot is used');
  assert.equal(forms[0].titleText,'Item Requests');
  assert.match(forms[0].bodyText,/Your open requests: 1 of 1/);
  assert.equal(forms[0].buttons.at(-1).text,'Close');
 }finally{ActionFormData.prototype.show=show;}
});

import {groupRequestExamples} from '../../src/gameplay/special_requests_ui.js';
test('Browse shows only active town requests from other posters',async()=>{
 const f=fixture(),show=ActionFormData.prototype.show,now=Date.now();
 f.services.enable(f.account,'REQUESTS',1,now);
 const base=f.jobs.post(f.account,{typeId:'minecraft:carrot',count:1},2,1,now);
 f.jobs.all=()=>[base,
  {...base,id:'expired',poster:'other',expiresAt:now,item:{typeId:'minecraft:apple',count:2}},
  {...base,id:'available',poster:'other',item:{typeId:'minecraft:potato',count:3}},
 ];
 const seen:ActionFormData[]=[];
 try{
  ActionFormData.prototype.show=async function(){seen.push(this);return seen.length===1?{canceled:false,selection:1}:{canceled:true};};
  await openSpecialRequestsMenu(f.player as any,f.platform,f.anchor);
  assert.equal(seen.length,2);
  assert.match(seen[1].titleText!,/Open requests/);
  assert.deepEqual(seen[1].buttons.map(row=>row.text.split('\n')[0]),['3 × Potato','Back']);
 }finally{ActionFormData.prototype.show=show;}
});
test('inventory examples collapse identical stacks but keep different damage and enchantments',()=>{
 const ex=(typeId:string,extra:any={})=>({spec:{typeId,count:1,...extra},label:typeId});
 const grouped=groupRequestExamples([
  ex('minecraft:cobblestone'),ex('minecraft:cobblestone'),ex('minecraft:cobblestone'),
  ex('minecraft:diamond_sword',{maxDamage:10,enchantments:{sharpness:3,looting:2}}),
  ex('minecraft:diamond_sword',{maxDamage:10,enchantments:{looting:2,sharpness:3}}),
  ex('minecraft:diamond_sword',{maxDamage:40,enchantments:{sharpness:3,looting:2}}),
  ex('minecraft:diamond_sword',{maxDamage:10,enchantments:{sharpness:4}}),
 ]);
 assert.deepEqual(grouped.map(g=>[g.spec.typeId,g.spec.maxDamage??null]),[
  ['minecraft:cobblestone',null],['minecraft:diamond_sword',10],['minecraft:diamond_sword',40],['minecraft:diamond_sword',10]]);
});

test('four fenced expiry attempts leave room for a later poster on the next sweep',()=>{
 const f=fixture(),seen:string[]=[];
 const jobs=Array.from({length:5},(_,i)=>({id:'request'+i,poster:'poster'+i,status:'OPEN',expiresAt:1,revision:1}));
 f.jobs.all=()=>jobs as any;
 f.jobs.cancel=(_,id)=>{seen.push(id);if(id!=='request4')throw Error('fenced');jobs[4].status='EXPIRED';};
 f.jobs.expire(2);assert.deepEqual(seen,jobs.slice(0,4).map(j=>j.id));
 f.jobs.expire(3);assert.equal(seen[4],'request4');assert.equal(jobs[4].status,'EXPIRED');
});

test('SpecialRequestError and RequestCustodyError preserve existing messages and Error formatting while exposing typed codes',()=>{
 const f=fixture();
 f.services.enable(f.account,'REQUESTS',1,Date.now());
 const job=f.jobs.post(f.account,{typeId:'minecraft:carrot',count:4},10,1,Date.now());

 assert.throws(()=>f.jobs.get('request:missing:1'),(err:unknown)=>{
  assert.ok(err instanceof SpecialRequestError);
  assert.equal(err.code,'REQUEST_UNAVAILABLE');
  assert.equal(String(err),'Error: Request unavailable or mismatched identity');
  return true;
 });
 assert.throws(()=>f.jobs.collect(f.account,job.id,job.revision,Date.now()),(err:unknown)=>{
  assert.ok(err instanceof SpecialRequestError);
  assert.equal(err.code,'REQUEST_NOT_COLLECTIBLE');
  assert.equal(String(err),'Error: Delivery changed or cannot be collected');
  return true;
 });
 const custodyErr=new RequestCustodyError('INSUFFICIENT_ITEM_SPACE','Make room for the entire delivery before collecting. Nothing was moved.');
 assert.equal(custodyErr.code,'INSUFFICIENT_ITEM_SPACE');
 assert.equal(String(custodyErr),'Error: Make room for the entire delivery before collecting. Nothing was moved.');
});
