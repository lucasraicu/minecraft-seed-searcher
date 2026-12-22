import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyEngine } from '../../src/core/engine.js';
import { computeChecksum, utf8ByteLength } from '../../src/core/storage.js';
import { EscrowCapacityError, type ItemDeliveryResult } from '../../src/core/ports.js';
import { RegisteredStorage, type StorageUnit } from '../../src/core/registered_storage.js';
import { MockStoragePort, MockEscrowPort, MockInventoryPort, type MockItemStack } from './mock_ports.js';

function setup() {
  const storage = new MockStoragePort(), escrow = new MockEscrowPort(), inventory = new MockInventoryPort();
  const engine = new EconomyEngine(storage, escrow, inventory);
  assert.ok(engine.initialize().ok);
  engine.getOrCreateAccount('seller', 'Seller');
  assert.ok(engine.adminGiveCoins('op', 'buyer', 100, 'test reserve').ok);
  assert.ok(engine.claimStall('seller', 'stall', 'Shop', {dimension:'overworld',x:0,y:64,z:0}).ok);
  const item: MockItemStack = {id:'stock',typeId:'minecraft:iron_ingot',amount:8};
  inventory.getOrCreateInventory('seller').items.push(item);
  const listing = engine.listLot('seller', 'stall', item, 70, 8);
  assert.ok(listing.ok);
  return {storage, escrow, inventory, engine, listing: listing.value};
}
function rewriteCategory(storage: MockStoragePort, prefix: string, edit: (r: any) => void) {
  const meta = JSON.parse(storage.shards.get('econ_meta')!);
  for (const desc of meta.shards) {
    if (!desc.key.startsWith(prefix)) continue;
    const records = JSON.parse(storage.shards.get(desc.key)!); records.forEach(edit);
    const raw = JSON.stringify(records); storage.shards.set(desc.key, raw);
    desc.checksum = computeChecksum(raw); desc.byteLength = utf8ByteLength(raw);
  }
  meta.metaChecksum = computeChecksum(JSON.stringify(meta.shards));
  storage.shards.set('econ_meta', JSON.stringify(meta));
}

describe('Bank settlement and turnover safety', () => {
  const bad: Array<[string, ItemDeliveryResult<MockItemStack>]> = [
    ['ambiguous success', {success:true,overflowCount:0,ambiguous:true}],
    ['short success', {success:true,overflowCount:0,deliveredCount:1}],
    ['contradictory overflow', {success:false,overflowCount:1,deliveredCount:4,remainderCount:4,remainderItem:{id:'stock',typeId:'minecraft:iron_ingot',amount:4}}],
    ['success with a remainder item', {success:true,overflowCount:0,deliveredCount:8,remainderItem:{id:'stock',typeId:'minecraft:iron_ingot',amount:8}}],
    ['failure with zero remainder', {success:false,overflowCount:0,deliveredCount:8}],
  ];
  for (const operation of ['buy','delist','recovery']) for (const [label, result] of bad) {
    it(`${operation} fences ${label} without releasing the original reservation or recreating stock`, () => {
      const f=setup(); let recoveryId='';
      if(operation==='recovery') {assert.ok(f.engine.abandonStall('seller','stall').ok);recoveryId=f.engine.getRecoveryEntries('seller')[0].recoveryId;}
      f.inventory.addItem=()=>result;
      if(operation==='buy') f.engine.buyLot('buyer',f.listing.lotId);
      else if(operation==='delist') f.engine.delistLot('seller',f.listing.lotId);
      else assert.equal(f.engine.claimRecoveryItem('seller',recoveryId).ok,false);
      const who=operation==='buy'?'buyer':'seller';
      assert.equal(f.engine.getRecoveryEntries(who)[0]?.status,'BLOCKED');
      assert.equal(f.engine.isAccountFenced(who),true);
      assert.equal(f.escrow.domains.get(f.listing.escrowSlotKey),'stall');
      assert.equal(f.escrow.storage.size,0);
      assert.equal(f.engine.getDiagnostics().invariantHolds,true);
      const reload = new EconomyEngine(f.storage,f.escrow,f.inventory);
      assert.ok(reload.initialize().ok);assert.equal(reload.isAccountFenced(who),true);
    });
  }
  it('retains buyer-owned remainder through seller abandonment/restart and releases only after buyer collects',()=>{
    const f=setup();f.inventory.partialAddCount=3;
    assert.ok(f.engine.buyLot('buyer',f.listing.lotId).ok);
    const rec=f.engine.getRecoveryEntries('buyer')[0];
    assert.equal(rec.escrowSlotKey,f.listing.escrowSlotKey);assert.equal(rec.count,5);
    assert.ok(f.engine.abandonStall('seller','stall').ok);
    const reload=new EconomyEngine(f.storage,f.escrow,f.inventory);assert.ok(reload.initialize().ok);
    assert.equal(reload.getLedger().stalls.get('stall')?.status,'DRAINING');
    assert.equal(reload.claimStall('next','stall','New',{dimension:'overworld',x:0,y:64,z:0}).ok,false);
    f.inventory.partialAddCount=undefined;
    assert.ok(reload.claimRecoveryItem('buyer',rec.recoveryId).ok);
    assert.equal(reload.getLedger().stalls.has('stall'),false);
    assert.ok(reload.claimStall('next','stall','New',{dimension:'overworld',x:0,y:64,z:0}).ok);
    assert.equal(reload.getAccount('seller')?.pendingCoins,70);
    assert.ok(reload.collectEarnings('seller').ok);
    assert.equal(reload.getAccount('seller')?.coins,70);
  });
  it('keeps an ambiguous abandon stock inspection quarantined',()=>{
    const f=setup();f.escrow.has=()=>{throw new Error('unloaded physical storage');};
    f.engine.abandonStall('seller','stall');
    assert.equal(f.engine.getRecoveryEntries('seller')[0].status,'BLOCKED');
    assert.equal(f.engine.isAccountFenced('seller'),true);
    const reload=new EconomyEngine(f.storage,f.escrow,f.inventory);assert.ok(reload.initialize().ok);
    assert.equal(reload.isAccountFenced('seller'),true);
  });
});

describe('Strict persisted bank state',()=>{
  for (const [category,field,value] of [
    ['econ_stl_','status','BROKEN'],['econ_stl_','revision',-1],['econ_lot_','status','BROKEN'],
    ['econ_op_','status','BROKEN'],['econ_op_','type','UNKNOWN'],
  ] as const) it(`rejects malformed ${category}${field} before persistence`,()=>{
    const f=setup();rewriteCategory(f.storage,category,r=>{r[field]=value;});
    const before=Array.from(f.storage.shards);
    assert.equal(new EconomyEngine(f.storage,f.escrow,f.inventory).initialize().ok,false);
    assert.deepEqual(Array.from(f.storage.shards),before);
  });
  it('refuses checksummed descriptor omission instead of loading an unchecked fallback shard',()=>{
    const f=setup();const meta=JSON.parse(f.storage.shards.get('econ_meta')!);
    meta.shards=meta.shards.filter((d:any)=>!d.key.startsWith('econ_stl_'));
    meta.metaChecksum=computeChecksum(JSON.stringify(meta.shards));f.storage.shards.set('econ_meta',JSON.stringify(meta));
    assert.equal(new EconomyEngine(f.storage,f.escrow,f.inventory).initialize().ok,false);
  });
  it('rejects version1 corrupted original data before applying normalization',()=>{
    const f=setup();const meta=JSON.parse(f.storage.shards.get('econ_meta')!);meta.schemaVersion=1;
    f.storage.shards.set('econ_meta',JSON.stringify(meta));
    const key=meta.shards.find((d:any)=>d.key.startsWith('econ_acc_')).key;
    const accounts=JSON.parse(f.storage.shards.get(key)!);delete accounts[0].pendingCoins;
    f.storage.shards.set(key,JSON.stringify(accounts));const before=Array.from(f.storage.shards);
    assert.equal(new EconomyEngine(f.storage,f.escrow,f.inventory).initialize().ok,false);
    assert.deepEqual(Array.from(f.storage.shards),before);
  });
});


describe('Full-domain no-effect rejection',()=>{
 it('fails a listing before removal without fencing an account, then permits retry when a slot becomes free',()=>{
  const store=new MockStoragePort(), inventory=new MockInventoryPort();
  const units:StorageUnit[]=[];const items=new Map<string,Map<number,MockItemStack>>();
  for(let i=1;i<=20;i++)for(const label of ['A','B','C']){const unitId=`s${i}${label}`;units.push({unitId,stallId:`s${i}`});items.set(unitId,new Map());}
  const escrow=new RegisteredStorage(store,'capacity',units,u=>({size:54,getItem:n=>items.get(u.unitId)!.get(n),setItem(n,item){if(item)items.get(u.unitId)!.set(n,{...item});else items.get(u.unitId)!.delete(n);}}),item=>({...item}),JSON.stringify);
  const engine=new EconomyEngine(store,escrow,inventory);assert.ok(engine.initialize().ok);
  assert.ok(engine.claimStall('seller','s1','Shop',{dimension:'overworld',x:0,y:0,z:0}).ok);
  for(const label of ['A','B','C'])for(let n=0;n<54;n++)items.get(`s1${label}`)!.set(n,{id:`${label}${n}`,typeId:'minecraft:stone',amount:1});
  assert.throws(()=>escrow.reserve('overflow','s1'),EscrowCapacityError);
  const item={id:'seller-item',typeId:'minecraft:iron_ingot',amount:1};inventory.getOrCreateInventory('seller').items.push(item);
  const result=engine.listLot('seller','s1',item,10,1);assert.equal(result.ok,false);
  assert.equal(inventory.getOrCreateInventory('seller').items[0],item);
  assert.equal(engine.isAccountFenced('seller'),false);assert.equal(engine.isFrozen(),false);
  assert.equal(engine.getLedger().operations.filter(op=>op.type==='LIST')[0].status,'FAILED');
  items.get('s1C')!.delete(53);
  assert.ok(engine.listLot('seller','s1',item,10,1).ok);
  assert.equal(items.get('s1C')!.get(53)?.id,'seller-item');
 });
 it('retains a reservation error with unknown effect as quarantined',()=>{
  const f=setup();const second={id:'second',typeId:'minecraft:gold_ingot',amount:1};
  f.inventory.getOrCreateInventory('seller').items.push(second);
  f.escrow.reserve=(key,stallId)=>{f.escrow.domains.set(key,stallId);throw new Error('reply lost after journal update');};
  assert.equal(f.engine.listLot('seller','stall',second,10,1).ok,false);
  assert.equal(f.engine.isAccountFenced('seller'),true);
  assert.equal(f.inventory.getOrCreateInventory('seller').items[0],second);
 });
});


describe('Ledger persistence proof before inventory effects',()=>{
 for(const drop of ['category','meta'])it(`refuses a silently dropped ${drop} intent write before listing removes an item`,()=>{
  const f=setup();const item={id:'unremoved',typeId:'minecraft:gold_ingot',amount:1};
  f.inventory.getOrCreateInventory('seller').items.push(item);
  const save=f.storage.saveShard.bind(f.storage);
  f.storage.saveShard=(key,data)=>{if(drop==='meta'?key==='econ_meta':key.startsWith('econ_acc_'))return;save(key,data);};
  assert.equal(f.engine.listLot('seller','stall',item,10,1).ok,false);
  assert.equal(f.engine.isFrozen(),true);
  assert.equal(f.inventory.getOrCreateInventory('seller').items[0],item);
  assert.equal(f.escrow.storage.size,1);
  assert.equal(f.escrow.domains.size,1);
 });
 it('rejects duplicate persisted account identity instead of overwriting the map on load',()=>{
  const f=setup();rewriteCategory(f.storage,'econ_acc_',r=>{r.accountId='duplicate';});
  const before=Array.from(f.storage.shards);
  assert.equal(new EconomyEngine(f.storage,f.escrow,f.inventory).initialize().ok,false);
  assert.deepEqual(Array.from(f.storage.shards),before);
 });
 it('rejects an oversized record even when it follows a completed shard',()=>{
  const store=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort();
  const engine=new EconomyEngine(store,escrow,inventory,{maxShardBytes:500});assert.ok(engine.initialize().ok);
  engine.getOrCreateAccount('small','Small');engine.getOrCreateAccount('large','Large').displayName='X'.repeat(1000);
  assert.throws(()=>engine.commit(),/maxShardBytes/);
  for(const [key,raw] of store.shards)if(key!=='econ_meta')assert.ok(utf8ByteLength(raw)<=500);
 });
});
