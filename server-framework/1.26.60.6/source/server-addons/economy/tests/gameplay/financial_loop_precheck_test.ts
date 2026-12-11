// Patch 06: the 20-tick financial gameplay loop skips the Crown auction, lottery and arena-queue
// audits when read-only prechecks show nothing is due, and still performs that work when it is due.
import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {world,system,MockPlayer,createMockPlatform} from './mock_minecraft.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {MockStoragePort,MockEscrowPort,MockInventoryPort} from '../core/mock_ports.js';
import {installFinancialGameplay,resetFinancialGameplayForTesting,financialServices} from '../../src/gameplay/financial_gameplay.js';
import {BANK_CARD_OWNER_PROPERTY} from '../../src/gameplay/bank_access.js';
import {crownAuctionWindow} from '../../src/core/auction_calendar.js';

const T=Date.parse('2026-10-26T17:00:00Z');
const saved={now:Date.now,players:world.getAllPlayers,send:world.sendMessage,interval:system.runInterval};
afterEach(()=>{resetFinancialGameplayForTesting();Date.now=saved.now;world.getAllPlayers=saved.players;world.sendMessage=saved.send;system.runInterval=saved.interval;});

function fixture(){
  Date.now=()=>T;
  const intervals:Array<{fn:()=>void;ticks:number}>=[];
  system.runInterval=((fn:()=>void,ticks:number)=>{intervals.push({fn,ticks});return intervals.length;}) as any;
  const player=new MockPlayer('payer','Payer'),{platform}=createMockPlatform();platform.bank.maintenance=false;
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
  const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  const account=platform.account(player as any);inventory.getOrCreateInventory(account).diamonds=20;assert.equal(engine.deposit(account,20).ok,true);engine.activateBankCard(account);
  engine.getBankCommission=()=>({commissioned:true} as any);platform.engine=engine as any;
  player.getComponent=()=>({container:{size:1,getItem:()=>({typeId:'economy:bank_card',getDynamicProperty:(key:string)=>key===BANK_CARD_OWNER_PROPERTY?account:undefined})}} as any);
  world.getAllPlayers=()=>[player] as any;world.sendMessage=()=>{};
  world.setDynamicProperty('bedrock_econ:town_notice_history_v1',undefined);
  installFinancialGameplay(platform);
  const state=financialServices()!;
  let qualifiedReads=0;
  state.arena={get qualified(){qualifiedReads++;return true;},eligible:()=>true,admit:()=>{}} as any;
  const loop=intervals.find(i=>i.ticks===20&&/openCrownAuction/.test(String(i.fn)));
  assert.ok(loop,'financial gameplay 20-tick loop installed');
  let audits=0,opens=0;
  const diagnostics=engine.getDiagnostics.bind(engine),open=engine.openCrownAuction.bind(engine);
  engine.getDiagnostics=(()=>{audits++;return diagnostics();}) as typeof engine.getDiagnostics;
  engine.openCrownAuction=((now?:number)=>{opens++;return open(now);}) as typeof engine.openCrownAuction;
  const pass=(at:number)=>{Date.now=()=>at;const before={audits,opens,qualifiedReads};loop!.fn();
    return {audits:audits-before.audits,opens:opens-before.opens,qualifiedReads:qualifiedReads-before.qualifiedReads};};
  return {engine,state,pass};
}

test('an idle pass skips the Crown auction, lottery and arena-queue audits',()=>{
  const f=fixture();
  f.pass(T);// first pass saves the Daily round and evening checkpoint
  const idle=f.pass(T+1000);
  assert.equal(idle.opens,0,'no Crown calendar: openCrownAuction is not entered');
  assert.equal(idle.qualifiedReads,0,'no lobby or queue: arena readiness is not evaluated');
  assert.equal(f.state.lottery.hasDueWork(T+1000),false);
  // Sealed #374 plus runs 42-52 measured 4 audits for this pass (availability, evening clock, lottery, Crown auction).
  assert.equal(idle.audits,2,'only availability and the evening clock audit an idle pass');
});

test('a due Crown auction still opens from the loop on its first pass in the window',()=>{
  const f=fixture();
  const window=crownAuctionWindow('2026-10-27',1,3);
  assert.equal(f.engine.configureCrownCalendar('operator','season1','2026-10-27',T).ok,true);
  assert.equal(f.pass(window.startEpochMs-1000).opens,0);
  assert.equal(f.engine.getLedger().auctions.size,0);
  const first=f.pass(window.startEpochMs+1000);
  assert.equal(first.opens,1);
  assert.equal(f.engine.getLedger().auctions.size,1);
  assert.equal(f.pass(window.startEpochMs+2000).opens,0,'an auction that already exists is not re-entered');
});

test('an open arena lobby is still evaluated and advanced by the loop',()=>{
  const f=fixture();
  f.pass(T);
  const joined=f.state.combat.joinArena(f.state.platform.account({id:'payer'} as any)!,'1v1',5,1,T,()=>true);
  assert.equal(joined.queued,true);
  assert.equal(f.state.combat.arenaQueueIdle(),false);
  assert.equal(f.pass(T+1000).qualifiedReads,1);
  const lobby=f.state.combat.arenaLobby(T+1000)!;
  f.pass(lobby.expiresAt+1000);
  assert.equal(f.state.combat.arenaLobby(lobby.expiresAt+2000),undefined,'the expired lobby was resolved by the loop');
  assert.equal(f.state.combat.arenaQueueIdle(),true);
});
