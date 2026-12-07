import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world} from './mock_minecraft.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort,type MockItemStack} from '../core/mock_ports.js';
import {pollSaleAnnouncement,shouldEnterSaleAnnouncement} from '../../src/gameplay/sale_notices.js';

/**
 * Performance fix 4: the 10-tick announcement poll enters financial readiness (checkReady ->
 * coordinator.beforeEntry, which also advances evening settlement) only when a durable completed sale is
 * unclaimed, or when the Bank is unavailable so the 20-tick financial gameplay interval is not advancing
 * settlement. Claim-before-send, at-most-once and restart behaviour are unchanged.
 */
function fixture(){
 const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort();
 const engine=new EconomyEngine<MockItemStack>(storage,escrow,inventory,{storageBackend:'cow'});
 assert.equal(engine.initialize().ok,true);
 engine.getOrCreateAccount('seller','Seller');engine.getOrCreateAccount('buyer','Buyer');
 inventory.getOrCreateInventory('buyer').diamonds=100;assert.equal(engine.deposit('buyer',100).ok,true);
 inventory.getOrCreateInventory('seller').diamonds=1;assert.equal(engine.deposit('seller',1).ok,true);
 assert.equal(engine.claimStall('seller','stall','Seller',{dimension:'minecraft:overworld',x:0,y:64,z:0}).ok,true);
 const list=(price=5)=>{const item:MockItemStack={id:`stock_${engine.getLedger().lots.size}`,typeId:'minecraft:carrot',amount:1};
  inventory.getOrCreateInventory('seller').items.push(item);const r=engine.listLot('seller','stall',item,price,1);
  assert.equal(r.ok,true);if(!r.ok)throw Error(r.error.message);return r.value.lotId;};
 // Coordinator stand-in: counts admissions and "settles" once the configured boundary has passed.
 // Times are offsets from fixture creation so the engine's real-clock records never see a regressed clock.
 const base=Date.now();let now=base,boundary=Number.POSITIVE_INFINITY,settledAt:number|undefined;const entries:number[]=[];
 engine.installFinancialCoordinator({beforeEntry:(at:number)=>{entries.push(at);if(settledAt===undefined&&at>=boundary)settledAt=at;return true;},beforeCommit:()=>{}},()=>now);
 let commissioned=true,maintenance=false;
 (engine as any).getBankCommission=()=>({commissioned});
 const platform:any={engine,bank:{isMaintenance:()=>maintenance}};
 const sent:string[]=[];
 return {engine,storage,escrow,inventory,list,platform,sent,entries,
  get settledAt(){return settledAt===undefined?undefined:settledAt-base;},
  setClock:(t:number)=>{now=base+t;},setBoundary:(t:number)=>{boundary=base+t;},
  setBank:(o:{commissioned?:boolean;maintenance?:boolean})=>{if(o.commissioned!==undefined)commissioned=o.commissioned;if(o.maintenance!==undefined)maintenance=o.maintenance;}};
}
function capture(sent:string[]){const saved=world.sendMessage;world.sendMessage=(m:string)=>{sent.push(m);};return ()=>{world.sendMessage=saved;};}

test('empty polls with an available Bank never enter financial readiness',()=>{
 const f=fixture(),restore=capture(f.sent);
 try{
  const before=f.entries.length;
  let audits=0;const real=f.engine.getDiagnostics.bind(f.engine);(f.engine as any).getDiagnostics=()=>{audits++;return real();};
  for(let i=0;i<20;i++)pollSaleAnnouncement(f.platform);
  assert.equal(f.entries.length,before);assert.equal(audits,0);assert.deepEqual(f.sent,[]);
 }finally{restore();}
});

test('a new sale is announced on the next poll, exactly once',()=>{
 const f=fixture(),restore=capture(f.sent);
 try{
  pollSaleAnnouncement(f.platform);
  assert.equal(f.engine.buyLot('buyer',f.list()).ok,true);
  assert.equal(f.engine.hasPendingSaleAnnouncement(),true);
  const before=f.entries.length;
  pollSaleAnnouncement(f.platform);
  assert.equal(f.sent.length,1);assert.match(f.sent[0],/Buyer bought 1× .* from Seller for 5 coins/);
  assert.equal(f.entries.length,before+1,'the pending claim used the authoritative readiness path');
  assert.equal(f.engine.hasPendingSaleAnnouncement(),false);
  const after=f.entries.length;pollSaleAnnouncement(f.platform);pollSaleAnnouncement(f.platform);
  assert.equal(f.sent.length,1);assert.equal(f.entries.length,after);
 }finally{restore();}
});

test('two pending sales drain one per poll, preserving the slice bound',()=>{
 const f=fixture(),restore=capture(f.sent);
 try{
  assert.equal(f.engine.buyLot('buyer',f.list()).ok,true);assert.equal(f.engine.buyLot('buyer',f.list(7)).ok,true);
  pollSaleAnnouncement(f.platform);assert.equal(f.sent.length,1);
  pollSaleAnnouncement(f.platform);assert.equal(f.sent.length,2);
  pollSaleAnnouncement(f.platform);assert.equal(f.sent.length,2);
 }finally{restore();}
});

test('a pending sale recovered after restart is announced; a claimed one stays silent after restart',()=>{
 const f=fixture(),restore=capture(f.sent);
 try{
  assert.equal(f.engine.buyLot('buyer',f.list()).ok,true);assert.equal(f.engine.buyLot('buyer',f.list()).ok,true);
  pollSaleAnnouncement(f.platform);assert.equal(f.sent.length,1);
  const cold=new EconomyEngine<MockItemStack>(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  (cold as any).getBankCommission=()=>({commissioned:true});
  const platform:any={engine:cold,bank:{isMaintenance:()=>false}};
  assert.equal(cold.hasPendingSaleAnnouncement(),true,'the unclaimed durable record survives restart');
  pollSaleAnnouncement(platform);assert.equal(f.sent.length,2);
  const colder=new EconomyEngine<MockItemStack>(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(colder.initialize().ok,true);
  assert.equal(colder.hasPendingSaleAnnouncement(),false,'both claims were saved before send');
 }finally{restore();}
});

test('a failed claim save is never retried after an uncertain broadcast window',()=>{
 const f=fixture(),restore=capture(f.sent);
 try{
  assert.equal(f.engine.buyLot('buyer',f.list()).ok,true);
  const saveAll=(f.storage as any).saveAll?.bind(f.storage);
  (f.engine as any).storageManager.saveAll=()=>{throw Error('disk full');};
  pollSaleAnnouncement(f.platform);
  assert.deepEqual(f.sent,[],'nothing is sent when the claim is not proven saved');
  assert.equal(f.engine.isFrozen(),true);
  assert.equal(f.engine.hasPendingSaleAnnouncement(),false,'the in-memory claim marker keeps it at-most-once');
  pollSaleAnnouncement(f.platform);assert.deepEqual(f.sent,[]);
  void saveAll;
 }finally{restore();}
});

test('unavailable Bank keeps the original call so the poll still advances settlement at the boundary',()=>{
 for(const bank of [{maintenance:true},{commissioned:false}]){
  const f=fixture(),restore=capture(f.sent);
  try{
   f.setBank(bank);f.setBoundary(5_000);
   f.setClock(4_999);pollSaleAnnouncement(f.platform);assert.equal(f.settledAt,undefined);
   f.setClock(5_000);pollSaleAnnouncement(f.platform);
   assert.equal(f.settledAt,5_000,`${JSON.stringify(bank)}: empty poll entered readiness at the boundary`);
   assert.deepEqual(f.sent,[]);
  }finally{restore();}
 }
});

test('available Bank: empty poll leaves the boundary to the scheduler, a pending sale still settles first',()=>{
 const f=fixture(),restore=capture(f.sent);
 try{
  f.setBoundary(5_000);f.setClock(5_000);
  pollSaleAnnouncement(f.platform);
  assert.equal(f.settledAt,undefined,'empty poll defers to the 20-tick evening.tick() owner');
  assert.equal(f.engine.buyLot('buyer',f.list()).ok,true,'any financial entry still settles before it proceeds');
  assert.equal(f.settledAt,5_000);
  pollSaleAnnouncement(f.platform);assert.equal(f.sent.length,1);
 }finally{restore();}
});

test('gate falls back to the original call when the Bank state cannot be read',()=>{
 const f=fixture();
 f.platform.bank.isMaintenance=()=>{throw Error('unreadable bank state');};
 assert.equal(shouldEnterSaleAnnouncement(f.platform),true);
});
