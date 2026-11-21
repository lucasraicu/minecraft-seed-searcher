// Current production engine transfer timing. Not the older synthetic COW matrix.
import {world,system,GameMode,ItemStack} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {EconomyEngine} from '../../src/core/engine.js';
import {WorldStoragePort} from '../../src/runtime/storage.js';
import {MinecraftInventory} from '../../src/runtime/inventory.js';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
const assert=(value,message)=>{if(!value)throw Error(message);};
system.run(async()=>{
 const receipt={probe:'native-current-finance-timing-v1',status:'FAIL',checks:{},errors:[],liveWorldModified:false,
  fixture:{accounts:16,warmups:8,samples:64,operationMix:'100% one-coin two-account transfers',storageBackend:'cow',yield:'One native tick between completed transactions; none inside transaction'},
  qualificationLimits:['Single run/small transfer fixture, not a load or memory-leak certificate','Not comparable to the older synthetic mixed-workflow fixture','No claim that this is integrated server tick overhead or a final release performance pass']};
 let player;
 try{
  const dimension=world.getDimension('minecraft:overworld');await world.tickingAreaManager.createTickingArea('finance_timing',{dimension,from:{x:112,y:64,z:112},to:{x:143,y:100,z:143}});await wait(3);
  dimension.getBlock({x:120,y:79,z:120}).setType('minecraft:stone');player=gameTest.spawnSimulatedPlayer({dimension,x:120,y:80,z:120},'FinanceTimer',GameMode.Survival);
  const ids=Array.from({length:16},(_,i)=>`bench_${i}`),expected=new Map(ids.map(id=>[id,0]));
  player.setDynamicProperty('bedrock_econ:account_id',ids[0]);world.setDynamicProperty(`bedrock_econ:player_binding:${player.id}`,ids[0]);world.setDynamicProperty(`bedrock_econ:account_binding:${ids[0]}`,player.id);await wait(3);
  const engine=new EconomyEngine(new WorldStoragePort(),{},new MinecraftInventory(),{storageBackend:'cow'});assert(engine.initialize().ok,'Timing ledger initialization failed');
  for(const id of ids)engine.getOrCreateAccount(id,id);engine.commit();
  player.getComponent('minecraft:inventory').container.setItem(0,new ItemStack('minecraft:diamond',64));assert(engine.deposit(ids[0],64).ok,'Physical timing fixture deposit failed');expected.set(ids[0],640);
  const transfer=(from,to,request)=>{
   const start=Date.now(),result=engine.transferCoins(from,to,1,String(request)),elapsed=Date.now()-start;
   assert(result.ok,'Measured transfer failed: '+JSON.stringify(result));expected.set(from,expected.get(from)-1);expected.set(to,expected.get(to)+1);return elapsed;
  };
  for(let i=1;i<ids.length;i++){assert(engine.transferCoins(ids[0],ids[i],10,String(i)).ok,'Fixture funding failed');expected.set(ids[0],expected.get(ids[0])-10);expected.set(ids[i],10);await wait(1);}
  for(let i=0;i<8;i++){transfer(ids[i%16],ids[(i+1)%16],100+i);await wait(1);}
  receipt.samples=[];
  for(let i=0;i<64;i++){receipt.samples.push(transfer(ids[i%16],ids[(i+1)%16],1000+i));await wait(1);}
  const sorted=[...receipt.samples].sort((a,b)=>a-b),quantile=q=>sorted[Math.ceil(q*sorted.length)-1];
  receipt.transactionMs={p50:quantile(.5),p95:quantile(.95),max:sorted.at(-1)};receipt.releaseP95TargetMs=25;receipt.meetsP95Target=receipt.transactionMs.p95<=25;
  for(const id of ids)assert(engine.getAccount(id).coins===expected.get(id),'Measured transfer balance mismatch');assert(engine.getDiagnostics().invariantHolds,'Measured transfers broke reserve accounting');
  const cold=new EconomyEngine(new WorldStoragePort(),{},new MinecraftInventory(),{storageBackend:'cow'});assert(cold.initialize().ok,'Measured root cold readback failed');
  for(const id of ids)assert(cold.getAccount(id).coins===expected.get(id),'Cold transfer balance mismatch');
  assert(cold.transferCoins(ids[15],ids[0],1,'1063').ok&&cold.getAccount(ids[0]).coins===expected.get(ids[0]),'Cold request replay duplicated a payment');
  receipt.checks.nativeTransferAccountingAndColdReplay=true;receipt.status='PASS_MEASURED';
 }catch(error){receipt.errors.push(String(error));}
 finally{if(player)try{player.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
