import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ItemStack,EquipmentSlot} from '@minecraft/server';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {CombatTrophies,queueTrophy} from '../../src/core/combat_trophies.js';
import {prepareTrophy,observeTrophyDelivery} from '../../src/runtime/combat_trophies.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from '../core/mock_ports.js';

const T=Date.parse('2026-10-27T17:00:00Z');
function fixture(){
 const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort();
 const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
 for(const owner of ['poster','other'])engine.getOrCreateAccount(owner,owner);engine.commit();
 const gateway=new FinancialGateway(engine),service=new CombatTrophies(gateway),slots:Array<ItemStack|undefined>=new Array(36);
 let writes=0,throwAfterWrite=false,offhand:ItemStack|undefined;
 const container={size:36,getItem:(slot:number)=>slots[slot],setItem:(slot:number,item:ItemStack|undefined)=>{writes++;slots[slot]=item;if(throwAfterWrite)throw Error('write then throw');}};
 const player:any={id:'native-poster',isValid:true,getComponent:(id:string)=>id==='minecraft:inventory'?{container}:id==='minecraft:equippable'?{getEquipment:(slot:string)=>slot===EquipmentSlot.Offhand?offhand:slots[0]}:undefined};
 const queue=(owner:string,key:string,sequence:number)=>gateway.transact({issuer:'fixture_trophies',sequence,body:{owner,key},now:T},draft=>{
  queueTrophy(draft,{key,poster:owner,target:'target',hunter:'hunter',streak:7,timestamp:T});return {queued:true};
 });
 queue('poster','trophy:poster:target:1',1);queue('other','trophy:other:target:1',2);
 return {storage,escrow,inventory,engine,gateway,service,player,slots,queue,writes:()=>writes,failAfterWrite:()=>{throwAfterWrite=true;},offhand:(item:ItemStack|undefined)=>{offhand=item;}};
}

test('write-before-throw trophy is acknowledged from one exact saved receipt after cold ledger reload, without another item',()=>{
 const f=fixture(),record=f.service.records('poster')[0],other=f.service.records('other')[0];
 assert.notEqual(record.receiptId,other.receiptId);
 const plan=prepareTrophy(f.player,record,{target:'Target',hunter:'Hunter'},()=>true);f.failAfterWrite();
 assert.equal(f.service.claim('poster',record.key,plan,T+1),'HELD');assert.equal(f.writes(),1);assert.ok(f.slots[0]);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 const resumed=new CombatTrophies(new FinancialGateway(cold)),held=resumed.records('poster')[0];
 const observed=observeTrophyDelivery(f.player,held,()=>true);assert.equal(observed,held.manifest);
 assert.throws(()=>resumed.acknowledgeObservedDelivery('other',held.key,observed!,T+2),/entitlement/);
 resumed.acknowledgeObservedDelivery('poster',held.key,observed!,T+2);
 resumed.acknowledgeObservedDelivery('poster',held.key,observed!,T+3);
 assert.throws(()=>resumed.acknowledgeObservedDelivery('other',held.key,observed!,T+3));
 assert.equal(resumed.records('poster')[0].status,'DELIVERED');
 assert.equal(resumed.claim('poster',held.key,plan,T+4),'DELIVERED');assert.equal(f.writes(),1);
 const final=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(final.initialize().ok,true);
 assert.equal(new CombatTrophies(new FinancialGateway(final)).records('poster')[0].status,'DELIVERED');
});

test('different entitlement, duplicates, stale player or missing receipt cannot acknowledge an uncertain trophy',()=>{
 const f=fixture(),record=f.service.records('poster')[0],other=f.service.records('other')[0];
 const plan=prepareTrophy(f.player,record,{target:'Target',hunter:'Hunter'},()=>true);
 f.failAfterWrite();assert.equal(f.service.claim('poster',record.key,plan,T+1),'HELD');
 const held=f.service.records('poster')[0],head=f.slots[0]!;
 assert.equal(observeTrophyDelivery(f.player,held,()=>false),undefined);
 f.slots[0]=undefined;assert.equal(observeTrophyDelivery(f.player,held,()=>true),undefined);
 f.offhand(head);assert.equal(observeTrophyDelivery(f.player,held,()=>true),held.manifest);
 f.slots[0]=head;assert.equal(observeTrophyDelivery(f.player,held,()=>true),undefined);
 f.offhand(undefined);f.slots[0]=head.clone();f.slots[0]!.amount=2;assert.equal(observeTrophyDelivery(f.player,held,()=>true),undefined);
 f.slots[0]=head;assert.equal(observeTrophyDelivery(f.player,{...held,receiptId:other.receiptId},()=>true),undefined);
 assert.equal(observeTrophyDelivery(f.player,{...held,receiptId:undefined},()=>true),undefined);
 f.player.isValid=false;assert.equal(observeTrophyDelivery(f.player,held,()=>true),undefined);
 assert.equal(f.writes(),1);assert.equal(f.service.records('poster')[0].status,'HELD');
});
