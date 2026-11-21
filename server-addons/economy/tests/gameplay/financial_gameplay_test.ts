import { test,beforeEach,afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { world,system,ActionFormData,ModalFormData,MockPlayer,createMockPlatform } from './mock_minecraft.js';
import { EconomyEngine } from '../../src/core/engine.js';
import { MockStoragePort,MockEscrowPort,MockInventoryPort } from '../core/mock_ports.js';
import { installFinancialGameplay,resetFinancialGameplayForTesting,handleFinancialCommand,financialServices } from '../../src/gameplay/financial_gameplay.js';
import { BANK_CARD_OWNER_PROPERTY } from '../../src/gameplay/bank_access.js';
import { SessionManager } from '../../src/gameplay/validation.js';
const T=Date.parse('2026-10-26T17:00:00Z');
const originalNow=Date.now,originalShow=ActionFormData.prototype.show,originalModal=ModalFormData.prototype.show;
const originalPlayers=world.getAllPlayers,originalRunInterval=system.runInterval;
beforeEach(()=>{Date.now=()=>T;resetFinancialGameplayForTesting();system.runInterval=()=>0;});
afterEach(()=>{resetFinancialGameplayForTesting();Date.now=originalNow;ActionFormData.prototype.show=originalShow;ModalFormData.prototype.show=originalModal;world.getAllPlayers=originalPlayers;system.runInterval=originalRunInterval;});
function fixture(operator=false){
  const player=new MockPlayer('payer','Payer',operator),{platform}=createMockPlatform();platform.bank.maintenance=false;
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
  const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  const account=platform.account(player as any);inventory.getOrCreateInventory(account).diamonds=20;assert.equal(engine.deposit(account,20).ok,true);engine.activateBankCard(account);
  engine.getBankCommission=()=>({commissioned:true} as any);platform.engine=engine as any;
  let owned=true;
  player.getComponent=()=>({container:{size:1,getItem:()=>owned?{typeId:'economy:bank_card',getDynamicProperty:(key:string)=>key===BANK_CARD_OWNER_PROPERTY?account:undefined}:undefined}} as any);
  world.getAllPlayers=()=>[player] as any;installFinancialGameplay(platform);
  return {player,platform,engine,storage,inventory,account,removeCard:()=>{owned=false;}};
}
test('actual Daily command buys five tickets with a real account debit and durable quota instead of a fake success message',async()=>{
  const f=fixture();let formSeen=false;
  ActionFormData.prototype.show=async function(){assert.equal((this as any).buttons.length,6);assert.match((this as any).bodyText,/maximum5/);formSeen=true;return {canceled:false,selection:4};};
  assert.equal(await handleFinancialCommand(f.player as any,'!daily'),true);assert.equal(formSeen,true);
  assert.equal(f.engine.getAccount(f.account)!.coins,175);assert.equal(f.engine.getLedger().monetary.lotteryPotCoins,25);
  assert.equal(financialServices()!.lottery.dailyTicketsToday(f.account,T),5);assert.equal(SessionManager.isBusy(f.player as any),false);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('card removal or maintenance during a form blocks the actual financial callback without a debit',async()=>{
  for(const change of ['card','maintenance']){
    resetFinancialGameplayForTesting();const f=fixture();const before=f.engine.getAccount(f.account)!.coins;
    ActionFormData.prototype.show=async()=>{if(change==='card')f.removeCard();else f.platform.bank.maintenance=true;return {canceled:false,selection:0};};
    await handleFinancialCommand(f.player as any,'!lottery');assert.equal(f.engine.getAccount(f.account)!.coins,before);
    assert.equal(financialServices()!.lottery.dailyTicketsToday(f.account,T),0);assert.equal(SessionManager.isBusy(f.player as any),false);
  }
});
test('Mega without funded prize rejects purchase before charging the account',async()=>{
  const f=fixture();const before=f.engine.getAccount(f.account)!.coins;
  ActionFormData.prototype.show=async()=>({canceled:true});
  await handleFinancialCommand(f.player as any,'!mega');assert.equal(f.engine.getAccount(f.account)!.coins,before);
  assert.equal(financialServices()!.lottery.mega(),undefined);
});
test('operator-only Treasury command consumes actual native-port diamonds with no personal coin credit',async()=>{
  const f=fixture(true);f.inventory.getOrCreateInventory(f.account).diamonds=3;
  ModalFormData.prototype.show=async()=>({canceled:false,formValues:['3']});
  const before=f.engine.getAccount(f.account)!.coins;
  await handleFinancialCommand(f.player as any,'!treasury');assert.equal(f.inventory.getOrCreateInventory(f.account).diamonds,0);
  assert.equal(f.engine.getAccount(f.account)!.coins,before);assert.equal(f.engine.getLedger().publicHolds.get('royal:free')!.coins,30);
  assert.ok(f.player.messagesSent.some(m=>m.includes('No personal coins issued')));assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('ordinary player cannot open Royal deposit form or invoke a Treasury mutation',async()=>{
  const f=fixture(false);let shown=false;ModalFormData.prototype.show=async()=>{shown=true;return {canceled:true};};
  await handleFinancialCommand(f.player as any,'!treasury');assert.equal(shown,false);assert.equal(f.engine.getLedger().publicHolds.has('royal:free'),false);
  assert.ok(f.player.messagesSent.some(m=>m.includes('Operator')));
});
