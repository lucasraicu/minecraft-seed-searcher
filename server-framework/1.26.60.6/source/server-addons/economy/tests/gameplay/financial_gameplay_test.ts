import {ServerMilestonesCompanion} from '../../src/gameplay/advancements.js';
import {collectionRows,openReadyToCollect} from '../../src/gameplay/ready_to_collect.js';
import {openStartGuide} from '../../src/gameplay/start_guide.js';
import {openGazeboServices} from '../../src/gameplay/gazebo_service.js';
import {CIVIC_KEY} from '../../src/runtime/civic_zones.js';
import { test,beforeEach,afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { world,system,ActionFormData,ModalFormData,MessageFormData,MockPlayer,ItemStack,createMockPlatform } from './mock_minecraft.js';
import { EconomyEngine } from '../../src/core/engine.js';
import { MockStoragePort,MockEscrowPort,MockInventoryPort } from '../core/mock_ports.js';
import { announceArenaLive,announceCommittedArenaResult,installFinancialGameplay,resetFinancialGameplayForTesting,handleFinancialCommand,financialServices } from '../../src/gameplay/financial_gameplay.js';
import { BANK_CARD_OWNER_PROPERTY } from '../../src/gameplay/bank_access.js';
import { SessionManager } from '../../src/gameplay/validation.js';
import { PlayerPermissionLevel,ScriptEventSource } from './mock_minecraft.js';
import { FormCancelationReason } from '@minecraft/server-ui';
import { ROYAL_FREE_HOLD } from '../../src/core/financial_gateway.js';
import { beginProtectedCountdown,cancelMatch,startCombat,startStaging } from '../../src/core/colosseum_engine.js';
import { CombatServices } from '../../src/core/combat_services.js';
import { LotteryServices } from '../../src/core/lottery_services.js';
import { initializeChatAndBroadcasts } from '../../src/gameplay/chat_and_commands.js';
import { openCardUI } from '../../src/gameplay/card_ui.js';
import { isWealthHudVisible } from '../../src/gameplay/wealth_hud.js';
import { openRulesGuide, RULES_CHAPTERS } from '../../src/gameplay/rules_guide_ui.js';
import { buildTownScheduleSnapshot, buildFullCalendarLines, buildServerCardStatusLines } from '../../src/gameplay/town_schedule.js';
import { isPlayerAttackAllowed } from '../../src/core/pvp_policy.js';
const T=Date.parse('2026-10-26T17:00:00Z');
const originalMessage=MessageFormData.prototype.show;
const originalNow=Date.now,originalShow=ActionFormData.prototype.show,originalModal=ModalFormData.prototype.show;
const originalPlayers=world.getAllPlayers,originalRunInterval=system.runInterval,originalBroadcast=world.sendMessage;
beforeEach(()=>{Date.now=()=>T;MessageFormData.prototype.show=async()=>({canceled:false,selection:0} as any);resetFinancialGameplayForTesting();system.runInterval=()=>0;});
afterEach(()=>{resetFinancialGameplayForTesting();Date.now=originalNow;MessageFormData.prototype.show=originalMessage;ActionFormData.prototype.show=originalShow;ModalFormData.prototype.show=originalModal;world.getAllPlayers=originalPlayers;world.sendMessage=originalBroadcast;system.runInterval=originalRunInterval;});
function fixture(operator=false){
  const player=new MockPlayer('payer','Payer',operator),{platform}=createMockPlatform();platform.bank.maintenance=false;
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
  const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  const account=platform.account(player as any);inventory.getOrCreateInventory(account).diamonds=20;assert.equal(engine.deposit(account,20).ok,true);engine.activateBankCard(account);
  engine.getBankCommission=()=>({commissioned:true} as any);platform.engine=engine as any;
  let owned=true;
  player.getComponent=()=>({container:{size:1,getItem:()=>owned?{typeId:'economy:bank_card',getDynamicProperty:(key:string)=>key===BANK_CARD_OWNER_PROPERTY?account:undefined}:undefined}} as any);
  world.getAllPlayers=()=>[player] as any;
  world.sendMessage=text=>player.sendMessage(text);
  world.setDynamicProperty('bedrock_econ:town_notice_history_v1',undefined);
  installFinancialGameplay(platform);
  return {player,platform,engine,storage,escrow,inventory,account,removeCard:()=>{owned=false;}};
}
test('an unactivated Server Card exposes persistent personal HUD settings', async () => {
  const {platform, engine} = createMockPlatform();
  const player = new MockPlayer('hud-settings', 'Alex');
  const account = engine.getOrCreateAccount(platform.account(player as any), player.name);
  player.inventoryItems[0] = {typeId: 'economy:bank_card', amount: 1} as any;
  const titleAndButton = [
    ['Server Card', 'HUD Settings'],
    ['Server Card · HUD Settings', 'Turn off'],
    ['Server Card · HUD Settings', 'Back'],
    ['Server Card', 'Close'],
  ];
  ActionFormData.prototype.show = async function () {
    const [title, button] = titleAndButton.shift()!;
    assert.equal(this.titleText, title);
    if (button === 'Turn off') assert.match(this.bodyText ?? '', /Kill Streak: §aOn§r/);
    if (button === 'Back') assert.match(this.bodyText ?? '', /Kill Streak: §7Off§r/);
    const selection = this.buttons.findIndex(row => row.text.split('\n')[0] === button);
    assert.ok(selection >= 0, button);
    return {canceled: false, selection};
  };
  await openCardUI(player as any, platform);
  assert.equal(titleAndButton.length, 0);
  assert.equal(player.getDynamicProperty('economy:show_wealth_hud'), false);
  assert.equal(isWealthHudVisible(new MockPlayer('hud-settings-other', 'Sam') as any), true);
  assert.ok(!engine.getAccount(account.id)?.bankCardActivated);
  assert.equal(SessionManager.isBusy(player as any), false);
});

test('actual Daily command buys five tickets with a real account debit and durable quota instead of a fake success message',async()=>{
  const f=fixture();let formSeen=false;
  ActionFormData.prototype.show=async function(){assert.equal((this as any).buttons.length,9);assert.match((this as any).bodyText,/Bought today · 0\/5/);formSeen=true;return {canceled:false,selection:4};};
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

for(const change of ['cancel','card','balance','day','left gazebo'])test(`Daily purchase confirmation refuses ${change} without registering entries`,async()=>{
 const f=fixture();let atGazebo=true;ActionFormData.prototype.show=async()=>({canceled:false,selection:1});
 MessageFormData.prototype.show=async function(){
  assert.match((this as any).bodyText,/Cost: 10 coins/);assert.match((this as any).bodyText,/Balance after purchase: 190/);assert.match((this as any).bodyText,/automatically registers/);
  if(change==='card')f.removeCard();if(change==='balance')f.engine.getAccount(f.account)!.coins--;if(change==='day')Date.now=()=>T+86400000;if(change==='left gazebo')atGazebo=false;
  return {canceled:change==='cancel',selection:0} as any;
 };
 await handleFinancialCommand(f.player as any,'!daily',()=>atGazebo);assert.equal(financialServices()!.lottery.dailyTicketsToday(f.account,T),0);assert.equal(f.engine.getLedger().monetary.lotteryPotCoins,0);
});

test('registered gazebo backup routes Daily through the same single financial transaction and returns home',async()=>{
 const f=fixture(),anchor={dimension:f.player.dimension.id,...f.player.location},get=world.getDynamicProperty,block=(f.player.dimension as any).getBlock;
 const fixtureBlock={typeId:'minecraft:chiseled_quartz_block',dimension:f.player.dimension,location:{...f.player.location}};
 const zone={id:'civic:gazebo',kind:'gazebo',name:'Gazebo',dimension:anchor.dimension,min:{x:anchor.x-3,y:anchor.y-1,z:anchor.z-3},max:{x:anchor.x+3,y:anchor.y+4,z:anchor.z+3},fixtures:[{x:anchor.x,y:anchor.y,z:anchor.z,typeId:fixtureBlock.typeId,service:'lottery'}]};
 world.getDynamicProperty=(key:string)=>key===CIVIC_KEY?JSON.stringify([zone]):get(key);
 (f.player.dimension as any).getBlock=()=>fixtureBlock;
 let pages=0;ActionFormData.prototype.show=async function(){pages++;if(pages===1){assert.equal((this as any).titleText,'Crown & Lottery');assert.equal((this as any).buttons.length,3);assert.equal((this as any).buttons[2].text,'Close');}return {canceled:false,selection:pages<3?0:2} as any;};
 try{await openGazeboServices(f.player as any,f.platform,anchor);assert.equal(pages,3);assert.equal(f.engine.getAccount(f.account)!.coins,195);assert.equal(financialServices()!.lottery.dailyTicketsToday(f.account,T),1);assert.equal(SessionManager.isBusy(f.player as any),false);}
 finally{world.getDynamicProperty=get;(f.player.dimension as any).getBlock=block;}
});

test('player and team profiles read existing records, with private hunts visible only to their owner',async()=>{
 const f=fixture(),state=financialServices()!;
 const {readProfile}=await import('../../src/gameplay/profiles_ui.js');
 const before=f.engine.getLedger().generation,solo=readProfile(state,f.account,{kind:'player',id:f.account},T);
 assert.ok(solo.lines.includes('Independent player'));assert.ok(solo.lines.includes('Your accepted hunts: None'));
 assert.ok(solo.lines.includes('Advancements: Unavailable'));assert.equal(f.engine.getLedger().generation,before);
 const {TeamService}=await import('../../src/core/teams.js');
 state.teams=new TeamService(state.gateway,()=>true);
 const {teamId}=state.teams.create(f.account,'A Long Public Team Name','TEST',1,T);
 const baseline=f.engine.getLedger().generation;
 const privateRead=state.combat.acceptedHunts;
 state.combat.acceptedHunts=()=>{throw Error('Another player’s private hunts were inspected');};
 try{
  const progress=new Map([[f.account,{done:3,total:75}]]);
  const other=readProfile(state,'viewer',{kind:'player',id:f.account},T,progress);
  assert.ok(other.lines.includes('Advancements: 3 of 75'));assert.ok(other.lines.every(line=>!line.includes('accepted hunts')));
  const team=readProfile(state,'viewer',{kind:'team',id:teamId},T,progress);
  assert.ok(team.lines.includes('Combined Advancements: 3 of 75'));assert.ok(team.lines.some(line=>line.includes('owner')));
 }finally{state.combat.acceptedHunts=privateRead;}
 let opened=false;ActionFormData.prototype.show=async function(){opened=true;assert.match(this.titleText,/Player profile/);return {canceled:true} as any;};
 assert.equal(await handleFinancialCommand(f.player as any,'!profile'),true);
 assert.equal(opened,true);assert.equal(f.engine.getLedger().generation,baseline);
 assert.equal(SessionManager.isBusy(f.player as any),false);
});

test('starter guide retries a busy first visit, remembers a shown guide and permits manual reopening',async()=>{
 const saved=new Map<string,unknown>();
 const player=Object.assign(new MockPlayer('new-player','New Player'),{
  getDynamicProperty:(key:string)=>saved.get(key),
  setDynamicProperty:(key:string,value:unknown)=>saved.set(key,value)
 });
 let shown=0;
 ActionFormData.prototype.show=async function(){
  shown++;
  assert.match(this.titleText,/Start here/);
  assert.match(this.bodyText,/Coins, Pending & Kill Streak.*Server Card.*HUD Settings.*before bank activation/);
  return {canceled:true,cancelationReason:shown===1?'UserBusy':'UserClosed'} as any;
 };
 await openStartGuide(player as any,true);
 assert.equal(saved.size,0);assert.equal(player.messagesSent.length,1);
 await openStartGuide(player as any,true);
 await openStartGuide(player as any,true);
 assert.equal(shown,2);
 await openStartGuide(player as any);
 assert.equal(shown,3);assert.equal(SessionManager.isBusy(player as any),false);
});

test('collection list shows only the viewer’s pending winnings and directs a remote winner to the gazebo',async()=>{
 const {player,engine,platform,account}=fixture();
 const claims=engine.getLedger().auctionClaims;
 for(const [key,winner,status] of [['mine',account,'PENDING'],['other','stranger','PENDING'],['held',account,'BLOCKED']]){
  claims.set(key,{winnerAccountId:winner,status} as any);
 }
 const before=engine.getLedger().generation;
 const rows=collectionRows(platform,account);
 assert.deepEqual(rows.map(row=>row.id),['auction']);assert.match(rows[0].detail!,/^1 · Gazebo/);
 ActionFormData.prototype.show=async()=>({canceled:false,selection:0});
 await openReadyToCollect(player as any,platform);
 assert.ok(player.messagesSent.some(text=>text.includes('Visit the Lottery & Auctions host')));
 assert.equal(claims.get('mine')!.status,'PENDING');
 assert.equal(engine.getLedger().generation,before);assert.equal(SessionManager.isBusy(player as any),false);
});

function openFundedMegaFixture(){
 const f=fixture();
 f.inventory.getOrCreateInventory(f.account).diamonds=20;
 assert.equal(f.engine.depositRoyalDiamonds(f.account,20,1).ok,true);
 financialServices()!.lottery.tick(T);
 const mega=financialServices()!.lottery.mega();
 assert.equal(mega?.status,'OPEN');
 return {...f,mega:mega!};
}

test('opened/funded Mega direct integration presents exactly one confirm and debits once via real engine',async()=>{
 const f=openFundedMegaFixture();
 let actionShows=0,confirmCalls=0;
 ActionFormData.prototype.show=async function(){
  actionShows++;
  assert.equal(this.titleText,'Saturday Mega Lottery');
  assert.equal(this.buttons[this.buttons.length-1]?.text,'Close');
  return {canceled:false,selection:1} as any; // 2 tickets (20 coins)
 };
 MessageFormData.prototype.show=async function(){
  confirmCalls++;
  assert.equal(this.titleText,'Confirm Mega entries');
  assert.equal(this.btn1,'Pay and enter');
  assert.equal(this.btn2,'Cancel');
  assert.match(this.bodyText??'',new RegExp(`Round: ${f.mega.roundId}`));
  assert.match(this.bodyText??'',/Cost: 20 coins/);
  assert.match(this.bodyText??'',/Current balance: 200 coins/);
  assert.match(this.bodyText??'',/Balance after purchase: 180 coins/);
  assert.match(this.bodyText??'',/Your entries: 0\/3 → 2\/3/);
  return {canceled:false,selection:0} as any;
 };

 assert.equal(await handleFinancialCommand(f.player as any,'!mega'),true);
 assert.equal(actionShows,1);
 assert.equal(confirmCalls,1);
 assert.equal(f.engine.getAccount(f.account)!.coins,180);
 const after=financialServices()!.lottery.mega()!;
 assert.equal(after.accountTicketCounts[f.account],2);
 assert.equal(after.distinctBuyerCount,1);
 assert.equal(after.megaRefundLiabilities,20);
 assert.equal(f.engine.getLedger().publicHolds.get('mega:refunds')!.coins,20);
 assert.equal(f.engine.getDiagnostics().invariantHolds,true);
 assert.equal(SessionManager.isBusy(f.player as any),false);
 assert.ok(f.player.messagesSent.some(m=>m.includes('Successfully purchased 2 Mega Lottery tickets for 20 coins!')));
});

test('opened/funded Mega refuses Cancel, UserBusy, stale balance/entries/round, and lost access without charging',async()=>{
 const scenarios=['cancel','busy','balance','entries','closed_round','card','maintenance','left_service'] as const;
 for(const scenario of scenarios){
  resetFinancialGameplayForTesting();
  Date.now=()=>T;
  const f=openFundedMegaFixture();
  let atService=true,confirmCalls=0,actionShows=0;
  ActionFormData.prototype.show=async function(){
   actionShows++;
   const selection=actionShows===1?1:this.buttons.findIndex(b=>b.text==='Close');
   assert.ok(selection>=0,'the reopened Mega ticket menu offers Close');
   return {canceled:false,selection} as any;
  };
  MessageFormData.prototype.show=async()=>{
   confirmCalls++;
   if(scenario==='cancel')return {canceled:false,selection:1} as any;
   if(scenario==='busy')return {canceled:true,cancelationReason:'UserBusy'} as any;
   if(scenario==='balance')financialServices()!.lottery.buyDaily(f.account,1,1,T);
   if(scenario==='entries')financialServices()!.lottery.buyMega(f.account,1,financialServices()!.gateway.nextSequence(`mega:${f.account}`),T);
   if(scenario==='closed_round'){
    Date.now=()=>Date.parse('2026-11-01T04:00:00Z');
    financialServices()!.lottery.tick(Date.now());
   }
   if(scenario==='card')f.removeCard();
   if(scenario==='maintenance')f.platform.bank.maintenance=true;
   if(scenario==='left_service')atService=false;
   return {canceled:false,selection:0} as any;
  };

  assert.equal(await handleFinancialCommand(f.player as any,'!mega',()=>atService),true);
  assert.equal(confirmCalls,1);
  assert.equal(actionShows,scenario==='cancel'?2:1,'Cancel alone returns to the ticket choice');
  assert.equal(SessionManager.isBusy(f.player as any),false);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);

  const afterMega=financialServices()!.lottery.mega()!;
  if(scenario==='balance'){
   assert.equal(f.engine.getAccount(f.account)!.coins,195);
   assert.equal(afterMega.accountTicketCounts[f.account]??0,0);
   assert.equal(f.engine.getLedger().publicHolds.get('mega:refunds')!.coins,0);
  }else if(scenario==='entries'){
   // Only the external 1-ticket purchase succeeded; the stale 2-ticket quote was rejected.
   assert.equal(f.engine.getAccount(f.account)!.coins,190);
   assert.equal(afterMega.accountTicketCounts[f.account],1);
   assert.equal(f.engine.getLedger().publicHolds.get('mega:refunds')!.coins,10);
  }else if(scenario==='closed_round'){
   assert.equal(f.engine.getAccount(f.account)!.coins,200);
   assert.equal(afterMega.status,'CANCELLED');
  }else{
   assert.equal(f.engine.getAccount(f.account)!.coins,200);
   assert.equal(afterMega.accountTicketCounts[f.account]??0,0);
   assert.equal(f.engine.getLedger().publicHolds.get('mega:refunds')!.coins,0);
  }
 }
});

test('nested Daily -> Mega Back returns to Daily while X/closed and purchase exit without stacking forms',async()=>{
 // 1. Funded/open Mega: Daily -> Mega -> My entries -> Back -> Mega -> Back -> Daily -> Close
 {
  const f=openFundedMegaFixture();
  const visited:Array<{title:string;exit?:string}>=[];
  let step=0;
  ActionFormData.prototype.show=async function(){
   step++;
   visited.push({title:this.titleText??'',exit:this.buttons[this.buttons.length-1]?.text});
   if(step===1)return {canceled:false,selection:this.buttons.findIndex(b=>b.text.startsWith('Mega Lottery'))} as any;
   if(step===2)return {canceled:false,selection:this.buttons.findIndex(b=>b.text.startsWith('My entries'))} as any;
   if(step===3)return {canceled:false,selection:0} as any; // Back from My entries to Mega
   if(step===4)return {canceled:false,selection:this.buttons.findIndex(b=>b.text==='Back')} as any; // Back from Mega to Daily
   return {canceled:false,selection:this.buttons.findIndex(b=>b.text==='Close')} as any;
  };
  await handleFinancialCommand(f.player as any,'!daily');
  assert.deepEqual(visited,[
   {title:'Daily Lottery',exit:'Close'},
   {title:'Saturday Mega Lottery',exit:'Back'},
   {title:'Mega Lottery · My entries',exit:'Back'},
   {title:'Saturday Mega Lottery',exit:'Back'},
   {title:'Daily Lottery',exit:'Close'},
  ]);
  assert.equal(SessionManager.isBusy(f.player as any),false);
 }

 // 2. Funded/open Mega: X (UserClosed) on Mega or My entries closes without returning to Daily
 for(const target of ['mega_x','entries_x'] as const){
  resetFinancialGameplayForTesting();
  const f=openFundedMegaFixture();
  const titles:string[]=[];
  let step=0;
  ActionFormData.prototype.show=async function(){
   step++;
   titles.push(this.titleText??'');
   if(step===1)return {canceled:false,selection:this.buttons.findIndex(b=>b.text.startsWith('Mega Lottery'))} as any;
   if(target==='entries_x'&&step===2)return {canceled:false,selection:this.buttons.findIndex(b=>b.text.startsWith('My entries'))} as any;
   return {canceled:true,cancelationReason:'UserClosed'} as any;
  };
  await handleFinancialCommand(f.player as any,'!daily');
  assert.deepEqual(titles,target==='mega_x'?['Daily Lottery','Saturday Mega Lottery']:['Daily Lottery','Saturday Mega Lottery','Mega Lottery · My entries']);
  assert.equal(SessionManager.isBusy(f.player as any),false);
 }

 // 3. Funded/open Mega from Daily: single confirm purchase exits cleanly without stacking Daily
 {
  resetFinancialGameplayForTesting();
  const f=openFundedMegaFixture();
  const titles:string[]=[];
  let confirmCalls=0;
  ActionFormData.prototype.show=async function(){
   titles.push(this.titleText??'');
   if(titles.length===1)return {canceled:false,selection:this.buttons.findIndex(b=>b.text.startsWith('Mega Lottery'))} as any;
   return {canceled:false,selection:0} as any; // 1 ticket
  };
  MessageFormData.prototype.show=async()=>{confirmCalls++;return {canceled:false,selection:0} as any;};
  await handleFinancialCommand(f.player as any,'!daily');
  assert.deepEqual(titles,['Daily Lottery','Saturday Mega Lottery']);
  assert.equal(confirmCalls,1);
  assert.equal(f.engine.getAccount(f.account)!.coins,190);
  assert.equal(financialServices()!.lottery.mega()!.accountTicketCounts[f.account],1);
  assert.equal(SessionManager.isBusy(f.player as any),false);
 }

 // 4. Unfunded/closed Mega from Daily: Back returns to Daily, UserClosed exits without stacking Daily
 {
  resetFinancialGameplayForTesting();
  const f=fixture();
  const titles:string[]=[];
  ActionFormData.prototype.show=async function(){
   titles.push(this.titleText??'');
   if(titles.length===1)return {canceled:false,selection:this.buttons.findIndex(b=>b.text.startsWith('Mega Lottery'))} as any;
   if(titles.length===2)return {canceled:false,selection:this.buttons.findIndex(b=>b.text==='Back')} as any;
   if(titles.length===3)return {canceled:false,selection:this.buttons.findIndex(b=>b.text.startsWith('Mega Lottery'))} as any;
   return {canceled:true,cancelationReason:'UserClosed'} as any;
  };
  await handleFinancialCommand(f.player as any,'!daily');
  assert.deepEqual(titles,['Daily Lottery','Saturday Mega Lottery','Daily Lottery','Saturday Mega Lottery']);
  assert.equal(SessionManager.isBusy(f.player as any),false);
 }
});

function multiArenaFixture(){
 const alice=new MockPlayer('alice','Alice'),bob=new MockPlayer('bob','Bob'),carol=new MockPlayer('carol','Carol');
 const {platform}=createMockPlatform();platform.bank.maintenance=false;
 const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
 const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
 engine.getBankCommission=()=>({commissioned:true} as any);platform.engine=engine as any;
 const accounts:Record<string,string>={alice:'acc_alice',bob:'acc_bob',carol:'acc_carol'};
 platform.account=(p:any)=>accounts[p.id];
 for(const p of [alice,bob,carol]){
  const acc=accounts[p.id];
  engine.getOrCreateAccount(acc,p.name);
  inventory.getOrCreateInventory(acc).diamonds=20;
  assert.equal(engine.deposit(acc,20).ok,true);
  engine.activateBankCard(acc);
  let hasCard=true;
  (p as any).hasCard=true;
  p.getComponent=((id:string)=>{
   if(id==='minecraft:inventory')return {container:{size:1,getItem:()=>hasCard?{typeId:'economy:bank_card',getDynamicProperty:(key:string)=>key===BANK_CARD_OWNER_PROPERTY?acc:undefined}:undefined}};
   if(id==='minecraft:health')return {currentValue:20,effectiveMax:20};
   if(id==='minecraft:player.hunger')return {currentValue:20,effectiveMax:20};
   if(id==='minecraft:player.saturation')return {currentValue:10,effectiveMax:20};
   return undefined;
  }) as any;
  (p as any).setCard=(v:boolean)=>{hasCard=v;};
 }
 world.getAllPlayers=()=>[alice,bob,carol] as any;
 installFinancialGameplay(platform);
 const state=financialServices()!;
 let aliceEligible=true,bobEligible=true,practiceQual=true,admitted:any[]=[];
 state.arena={
  qualified:true,
  get practiceQualified(){return practiceQual;},
  eligible:(acc:string)=>acc==='acc_alice'?aliceEligible:acc==='acc_bob'?bobEligible:true,
  practiceEligible:()=>practiceQual,
  admit:(match:any)=>{admitted.push(match);},
  withdrawPractice:()=>{},
  returnPractice:()=>{},
 };
 return {alice,bob,carol,platform,engine,storage,escrow,inventory,state,admitted,setAliceEligible:(v:boolean)=>{aliceEligible=v;},setPracticeQual:(v:boolean)=>{practiceQual=v;}};
}

test('Stage 5C !arena/!colosseum wires live viewer stats, preset/custom/hosted ranked quotes, single debit, Back, and safe leave',async()=>{
 const f=multiArenaFixture();
 // Give Bob 1200 Elo via a prior settled match against Carol so Bob vs Alice quote uses real opponent Elo.
 const pre1=f.state.combat.joinArena('acc_bob','1v1',5,1,T,()=>true);
 assert.equal(pre1.queued,true);
 const pre2=f.state.combat.joinArena('acc_carol','1v1',5,1,T,()=>true);
 const preMatch=f.state.gateway.read<any>(`arena:match:${pre2.matchId}`)!;
 f.state.combat.settleArena({...preMatch,state:'GG',outcome:'team_a',ggStartedAt:T+1000,participants:preMatch.participants.map((p:any)=>p.team==='team_b'?{...p,isEliminated:true}:p)},T+7000);
 for(const acc of ['acc_bob','acc_carol'])f.state.combat.acknowledgeArenaSpawnCleanup(preMatch.matchId,acc,T+7000);
 // Carol had 1 match (1184 -> 984), Bob has 1016 Elo. Also verify Alice sees 0 ranked matches initially.

 let confirmTexts:string[]=[],menuBodies:string[]=[],titles:string[]=[];
 let step=0;
 // 1. Bob opens !arena -> Ranked 1v1 / 2v2 -> Back -> Ranked 1v1 / 2v2 -> 1v1 Duel (10c Stake) -> single confirm -> hosts lobby.
 ActionFormData.prototype.show=async function(){
  step++;
  titles.push(this.titleText??'');
  menuBodies.push(this.bodyText??'');
  const labels=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
  if(step===1)return {canceled:false,selection:labels.indexOf('Ranked 1v1 / 2v2')} as any;
  if(step===2)return {canceled:false,selection:labels.indexOf('Back')} as any;
  if(step===3)return {canceled:false,selection:labels.indexOf('Ranked 1v1 / 2v2')} as any;
  return {canceled:false,selection:labels.indexOf('1v1 Duel (10c Stake)')} as any;
 };
 MessageFormData.prototype.show=async function(){
  confirmTexts.push(this.bodyText??'');
  return {canceled:false,selection:0} as any;
 };
 const bobBalBefore=f.engine.getAccount('acc_bob')!.coins;
 assert.equal(await handleFinancialCommand(f.bob as any,'!arena'),true);
 assert.deepEqual(titles,['Colosseum','Imperial Colosseum','Colosseum','Imperial Colosseum']);
 assert.ok(menuBodies[1].includes(`Your Balance: §6${bobBalBefore} coins`));
 assert.ok(menuBodies[1].includes('Glory Elo: §61016'));
 assert.ok(menuBodies[1].includes('§a1W§7-§c0L§7-§e0D'));
 assert.equal(confirmTexts.length,1);
 assert.ok(confirmTexts[0].includes('equal-rating example at your 1016'));
 assert.equal(f.engine.getAccount('acc_bob')!.coins,bobBalBefore-10);
 assert.equal(f.state.combat.arenaLobby(T)?.host,'acc_bob');

 // 2. Alice opens !colosseum -> sees open lobby with host Bob (1016 Elo) -> Join current match -> confirms once -> match admits!
 confirmTexts=[];menuBodies=[];
 ActionFormData.prototype.show=async function(){
  menuBodies.push(this.bodyText??'');
  const labels=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
  return {canceled:false,selection:labels.indexOf('Join current match')} as any;
 };
 assert.equal(await handleFinancialCommand(f.alice as any,'!colosseum'),true);
 assert.ok(menuBodies[0].includes('Bob (1016 Elo)'));
 assert.ok(menuBodies[0].includes('1 of 2 joined'));
 assert.equal(confirmTexts.length,1);
 assert.ok(confirmTexts[0].includes('Available balance: 200 coins'));
 assert.ok(confirmTexts[0].includes('Remaining after stake: 190 coins'));
 assert.ok(confirmTexts[0].includes('your 1000 vs Bob 1016'));
 assert.equal(f.engine.getAccount('acc_alice')!.coins,190);
 assert.equal(f.admitted.length,1);
 assert.equal(f.state.combat.arenaBusy(),true);

 // 3. The ranked roster is reserved but awaiting entrance confirmation. Carol cannot leave it.
 menuBodies=[];
 let busyButtons:string[]=[];
 ActionFormData.prototype.show=async function(){
  menuBodies.push(this.bodyText??'');
  busyButtons=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
  return {canceled:true} as any;
 };
 assert.equal(await handleFinancialCommand(f.carol as any,'!arena'),true);
 assert.ok(menuBodies[0].includes('Waiting for confirmation: Ranked 1v1'));
 assert.ok(menuBodies[0].includes('Stay in the public Colosseum area and choose Ready'));
 assert.equal(busyButtons.includes('Leave match'),false);
 assert.equal(busyButtons.includes('Leave practice or queue'),false);

 // Settle Bob vs Alice as DRAW (timeout refund, 0 fee, 0 Elo) to clear arena and check custom duel + safe leave.
 f.state.combat.settleArena({...f.admitted[0],state:'GG',outcome:'DRAW',ggStartedAt:T+1000},T+7000);
 for(const acc of ['acc_bob','acc_alice'])f.state.combat.acknowledgeArenaSpawnCleanup(f.admitted[0].matchId,acc,T+7000);
 assert.equal(f.engine.getAccount('acc_bob')!.coins,bobBalBefore);
 assert.equal(f.engine.getAccount('acc_alice')!.coins,200);

 // 4. Custom duel modal -> 2v2 25c -> single confirm -> Carol hosts 2v2 25c lobby, then leaves lobby safely with refund.
 confirmTexts=[];
 ActionFormData.prototype.show=async function(){
  const labels=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
  if(labels.includes('Ranked 1v1 / 2v2'))return {canceled:false,selection:labels.indexOf('Ranked 1v1 / 2v2')} as any;
  if(labels.includes('Configure Custom Duel'))return {canceled:false,selection:labels.indexOf('Configure Custom Duel')} as any;
  return {canceled:false,selection:labels.indexOf('Leave lobby')} as any;
 };
 ModalFormData.prototype.show=async()=>({canceled:false,formValues:[1,2,true]} as any);
 assert.equal(await handleFinancialCommand(f.carol as any,'!arena'),true);
 assert.equal(confirmTexts.length,1);
 assert.ok(confirmTexts[0].includes('Stake: 25 coins'));
 assert.equal(f.engine.getAccount('acc_carol')!.coins,170);
 assert.equal(f.state.combat.arenaLobby(T)?.stake,25);

 // Carol leaves her open ranked lobby via attendant -> confirms -> stake refunded!
 assert.equal(await handleFinancialCommand(f.carol as any,'!arena'),true);
 assert.equal(f.engine.getAccount('acc_carol')!.coins,195);
 assert.equal(f.state.combat.arenaLobby(T),undefined);
 assert.equal(SessionManager.isBusy(f.alice as any),false);
 assert.equal(SessionManager.isBusy(f.bob as any),false);
 assert.equal(SessionManager.isBusy(f.carol as any),false);
});

test('Stage 5C !arena returns on Cancel and rejects native close, UserBusy, stale lobby, eligibility/card loss, and free-mode refusal without debiting',async()=>{
 for(const reason of ['cancel','closed','busy','lobby_closed','lobby_replaced','eligibility','card'] as const){
  resetFinancialGameplayForTesting();
  Date.now=()=>T;
  const f=multiArenaFixture();
  // Bob hosts a 1v1 10c lobby
  f.state.combat.joinArena('acc_bob','1v1',10,1,T,()=>true);
  const aliceBefore=f.engine.getAccount('acc_alice')!.coins;
  let confirmCalls=0,actionShows=0;
  ActionFormData.prototype.show=async function(){
   const labels=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
   const label=++actionShows===1?'Join current match':'Close';
   assert.ok(labels.includes(label));
   return {canceled:false,selection:labels.indexOf(label)} as any;
  };
  MessageFormData.prototype.show=async function(){
   confirmCalls++;
   if(reason==='cancel')return {canceled:false,selection:1} as any;
   if(reason==='closed')return {canceled:true,cancelationReason:'UserClosed'} as any;
   if(reason==='busy')return {canceled:true,cancelationReason:'UserBusy'} as any;
   if(reason==='lobby_closed')f.state.combat.cancelQueue('acc_bob',T+1000);
   if(reason==='lobby_replaced'){
    f.state.combat.cancelQueue('acc_bob',T+1000);
    f.state.combat.joinArena('acc_carol','1v1',10,1,T+1000,()=>true);
   }
   if(reason==='eligibility')f.setAliceEligible(false);
   if(reason==='card')(f.alice as any).setCard(false);
   return {canceled:false,selection:0} as any;
  };
  await handleFinancialCommand(f.alice as any,'!arena');
  assert.equal(actionShows,reason==='cancel'?2:1,reason);
  if(reason==='card'){
   // valid() stops cleanly; either 0 or 1 confirm, 0 debit.
   assert.equal(f.engine.getAccount('acc_alice')!.coins,aliceBefore);
  }else{
   assert.equal(confirmCalls,1);
   assert.equal(f.engine.getAccount('acc_alice')!.coins,aliceBefore);
  }
  assert.equal(SessionManager.isBusy(f.alice as any),false);
 }

 // Free practice cancel and unqualified practice never enroll
 resetFinancialGameplayForTesting();
 Date.now=()=>T;
 const f=multiArenaFixture();
 f.setPracticeQual(false);
 ActionFormData.prototype.show=async function(){
  const labels=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
  return {canceled:false,selection:labels.indexOf('Casual 1v1')} as any;
 };
 await handleFinancialCommand(f.alice as any,'!arena');
 assert.equal(f.state.combat.arenaLobby(T),undefined);
 assert.ok(f.alice.messagesSent.some(m=>m.includes('Casual and FFA need native qualification')));
});

test('offline bot records stay out of Glory, Slayer and Hall of Fame player lists', async () => {
 const f=multiArenaFixture();
 f.state.deathProducer=true;
 f.state.classify=()=>'WILDERNESS';
 const savedPlayers=[
  {id:'acc_saved_surveyor',name:'TownMapSurveyor',score:2000},
  {id:'acc_saved_town_setup',name:'TownSetup',score:2100},
  {id:'acc_saved_human',name:'TownMapSurveyorFan',score:1400},
  {id:'acc_similar_human',name:'TownSetupFan',score:1450},
 ];
 for(const {id,name} of savedPlayers) f.engine.getOrCreateAccount(id,name);
 f.state.gateway.transact({issuer:'standings_fixture',sequence:1,body:{},now:T},draft=>{
  for(const {id,name,score} of savedPlayers){
   const profile=f.state.combat.profile(id);
   profile.elo=score;
   profile.arenaWins=1;
   profile.streak={...profile.streak,slayerKillsTotal:score,killStreakBest:10};
   draft.state(`combat:profile:${id}`,profile);
   draft.state(`combat:hall:${id}`,{accountId:id,displayName:name,inductionId:`award:${id}`,
    timestamp:T,streakRetired:10,ascensionNumber:1,slayerKillsTotal:score,
    treasuryRewardCoins:100,civicBountySweptCoins:0,playerBountySweptCoins:0,totalCoinsAwarded:100});
  }
  return {saved:true};
 });

 for(const command of ['!glory','!slayer','!bounty']){
  const rows:string[]=[];
  ActionFormData.prototype.show=async function(){
   const buttons=(this.buttons||[]).map((button:any)=>button.text);
   if(this.titleText==='Bounties'){
    return {canceled:false,selection:buttons.findIndex(text=>text.startsWith('Hall of Fame'))} as any;
   }
   rows.push(...buttons);
   return {canceled:true} as any;
  };
  assert.equal(await handleFinancialCommand(f.alice as any,command),true);
  assert.ok(rows.some(text=>text.includes('TownMapSurveyorFan')),command);
  assert.ok(rows.some(text=>text.includes('TownSetupFan')),command);
  assert.ok(rows.every(text=>!/(?:TownMapSurveyor|TownSetup)(?!Fan)/.test(text)),command);
 }
 assert.equal(f.engine.getAccount('acc_saved_surveyor')?.displayName,'TownMapSurveyor');
});

test('Standalone !glory shows ranked draws and public cards while the attendant puts Rules first and keeps personal results',async()=>{
 const f=multiArenaFixture();
 // Match 1: Bob beats Carol (1v1, 5c) -> Bob 1016 (1W), Carol 984 (1L)
 const m1=f.state.combat.joinArena('acc_bob','1v1',5,1,T,()=>true);
 assert.equal(m1.queued,true);
 const m1Full=f.state.combat.joinArena('acc_carol','1v1',5,1,T,()=>true);
 const match1=f.state.gateway.read<any>(`arena:match:${m1Full.matchId}`)!;
 f.state.combat.settleArena({...match1,state:'GG',outcome:'team_a',ggStartedAt:T+1000,participants:match1.participants.map((p:any)=>p.team==='team_b'?{...p,isEliminated:true}:p)},T+7000);
 for(const acc of ['acc_bob','acc_carol'])f.state.combat.acknowledgeArenaSpawnCleanup(match1.matchId,acc,T+7000);

 // Match 2: Alice vs Bob (1v1, 10c) ends in DRAW -> Alice 1000 (0W-0L-1D), Bob 1016 (1W-0L-1D)
 f.state.combat.joinArena('acc_alice','1v1',10,f.state.gateway.nextSequence('arena:acc_alice'),T+8000,()=>true);
 const m2Full=f.state.combat.joinArena('acc_bob','1v1',10,f.state.gateway.nextSequence('arena:acc_bob'),T+8000,()=>true);
 const match2=f.state.gateway.read<any>(`arena:match:${m2Full.matchId}`)!;
 f.state.combat.settleArena({...match2,state:'GG',outcome:'DRAW',ggStartedAt:T+9000},T+15000);
 for(const acc of ['acc_alice','acc_bob'])f.state.combat.acknowledgeArenaSpawnCleanup(match2.matchId,acc,T+15000);

 // !glory shows Alice's actual draw record (0W-0L-1D), Bob's (1W-0L-1D), viewer standing, and opens public Glory card (NOT wealth profile)
 const seenBoards:Array<{title:string;body:string;buttons:string[]}>=[];
 let step=0;
 ActionFormData.prototype.show=async function(){
  step++;
  const buttons=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
  seenBoards.push({title:this.titleText??'',body:this.bodyText??'',buttons});
  if(step===1)return {canceled:false,selection:buttons.findIndex(b=>b.includes('Bob'))} as any;
  if(step===2)return {canceled:false,selection:buttons.indexOf('Back')} as any;
  return {canceled:true} as any;
 };
 assert.equal(await handleFinancialCommand(f.alice as any,'!glory'),true);
 assert.equal(seenBoards[0].title,'Glory Elo Standings');
 assert.ok(seenBoards[0].body.includes('Your Standing: §f#2 §7· §61000 Elo §7· §a0W-0L-1D'));
 assert.ok(seenBoards[0].buttons.some(b=>b.includes('► #2 Alice (You)')));
 assert.equal(seenBoards[1].title,'Glory Standings · Bob');
 assert.ok(seenBoards[1].body.includes('1W-0L-1D'));
 assert.equal(seenBoards[1].body.includes('Available balance'),false);

 // Attendant -> Recent results shows only Alice's persisted settled rankedHistory (Match 2 Draw, NOT Match 1 Bob vs Carol) and Back returns to Colosseum.
 seenBoards.length=0;step=0;
 ActionFormData.prototype.show=async function(){
  step++;
  const buttons=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
  seenBoards.push({title:this.titleText??'',body:this.bodyText??'',buttons});
  if(step===1)return {canceled:false,selection:buttons.indexOf('Recent results')} as any;
  if(step===2)return {canceled:false,selection:buttons.indexOf('Back')} as any;
  if(step===3)return {canceled:false,selection:buttons.indexOf('Rules & fee table')} as any;
  if(step===4)return {canceled:false,selection:buttons.indexOf('Back')} as any;
  return {canceled:true} as any;
 };
 assert.equal(await handleFinancialCommand(f.alice as any,'!arena'),true);
 assert.equal(seenBoards.length,5);
 assert.equal(seenBoards[0].buttons[0],'Rules & fee table');
 assert.equal(seenBoards[0].buttons.includes('Glory standings'),false);
 assert.match(seenBoards[0].body.replace(/§./g,''),/Glory Elo: 1000.*Record: 0W-0L-1D.*Balance: 200 coins/);
 assert.equal(seenBoards[1].title,'Colosseum · Audited results');
 assert.ok(seenBoards[1].body.includes('Ranked 1v1 · 10c: Draw (10c refund) · Alice vs Bob'));
 assert.equal(seenBoards[1].body.includes('Carol'),false);
 assert.equal(seenBoards[2].title,'Colosseum');
 assert.equal(seenBoards[3].title,'Colosseum · Rules & fee table');
 assert.equal(seenBoards[4].title,'Colosseum');
 assert.equal(SessionManager.isBusy(f.alice as any),false);
});

function bountyFixture(targetCount=10){
 const alice=new MockPlayer('alice','Alice',true),bob=new MockPlayer('bob','Bob');
 const extras=Array.from({length:targetCount},(_,i)=>new MockPlayer(`t${i}`,`Target${String(i).padStart(2,'0')}`));
 const players=[alice,bob,...extras];
 const {platform}=createMockPlatform();platform.bank.maintenance=false;
 const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
 const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
 engine.getBankCommission=()=>({commissioned:true} as any);platform.engine=engine as any;
 const accounts:Record<string,string>={alice:'acc_alice',bob:'acc_bob'};
 for(const p of extras)accounts[p.id]=`acc_${p.id}`;
 platform.account=(p:any)=>accounts[p.id];
 const cards=new Map<string,boolean>();
 const bags=new Map<string,Array<any>>();
 for(const p of players){
  const acc=accounts[p.id];
  engine.getOrCreateAccount(acc,p.name);
  inventory.getOrCreateInventory(acc).diamonds=30;
  assert.equal(engine.deposit(acc,30).ok,true);
  engine.activateBankCard(acc);
  cards.set(p.id,true);
  const bag:any[]=new Array(36).fill(undefined);
  bag[0]={typeId:'economy:bank_card',getDynamicProperty:(k:string)=>k===BANK_CARD_OWNER_PROPERTY&&cards.get(p.id)?acc:undefined};
  bags.set(p.id,bag);
  p.getComponent=((id:string)=>{
   if(id==='minecraft:inventory'||id==='inventory'){
    return {container:{
     size:36,
     get emptySlotsCount(){return bag.filter(x=>!x).length;},
     getItem:(slot:number)=>cards.get(p.id)||slot!==0?bag[slot]:undefined,
     setItem:(slot:number,item:any)=>{bag[slot]=item;},
     addItem:(item:any)=>{
      const idx=bag.findIndex((x,i)=>i>0&&!x);
      if(idx<0)return item;
      bag[idx]=item;
      return undefined;
     },
    }};
   }
   return undefined;
  }) as any;
 }
 inventory.getOrCreateInventory('acc_alice').diamonds=50;
 assert.equal(engine.depositRoyalDiamonds('acc_alice',50,1).ok,true);
 world.getAllPlayers=()=>players as any;
 const origSetDp=(ItemStack.prototype as any).setDynamicProperty;
 const origGetDp=(ItemStack.prototype as any).getDynamicProperty;
 (ItemStack.prototype as any).setDynamicProperty=function(k:string,v:unknown){this._dp=this._dp??new Map();this._dp.set(k,v);};
 (ItemStack.prototype as any).getDynamicProperty=function(k:string){return this._dp?.get(k);};
 installFinancialGameplay(platform);
 const state=financialServices()!;
 state.deathProducer=true;
 state.classify=()=>'WILDERNESS';
 return {
  alice,bob,extras,platform,engine,state,accounts,bags,
  setCard:(p:MockPlayer,owned:boolean)=>{cards.set(p.id,owned);},
  cleanup:()=>{
   (ItemStack.prototype as any).setDynamicProperty=origSetDp;
   (ItemStack.prototype as any).getDynamicProperty=origGetDp;
  },
 };
}

test('Stage 6A !bounty Board, paged Targets, Back to same page, Hunt detail, tracking license and Rules navigation',async()=>{
 const f=bountyFixture(10);
 try{
  const {bountyTime}=await import('../../src/gameplay/bounty_presentation.js');
  const {bountyScheduleForTerms}=await import('../../src/core/competitive_policy.js');
  for(let i=0;i<10;i++){
   f.state.combat.postBounty('acc_bob',`acc_t${i}`,10,f.state.gateway.nextSequence('bounty:acc_bob'),T-(10-i)*1000);
  }
  const earlier=T-48*3600*1000;
  f.state.combat.postBounty('acc_alice','acc_bob',10,f.state.gateway.nextSequence('bounty:acc_alice'),earlier);
  const expectedExpiry=bountyScheduleForTerms(T,f.state.combat.newTermsVersion).expires;

  const visited:Array<{title:string;body:string;buttons:string[];icons:(string|undefined)[]}>=[];
  let step=0;
  ActionFormData.prototype.show=async function(){
   step++;
   const buttons=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
   const icons=(this.buttons||[]).map((b:any)=>b.icon);
   visited.push({title:this.titleText??'',body:this.bodyText??'',buttons,icons});
   if(step===1)return {canceled:false,selection:buttons.indexOf('Rules & fees')} as any;
   if(step===2)return {canceled:false,selection:buttons.indexOf('Back')} as any;
   if(step===3)return {canceled:false,selection:buttons.indexOf('Browse targets')} as any;
   if(step===4)return {canceled:false,selection:buttons.indexOf('Next page')} as any;
   if(step===5)return {canceled:false,selection:buttons.indexOf('Target08')} as any;
   if(step===6)return {canceled:false,selection:buttons.indexOf('Back')} as any;
   if(step===7)return {canceled:false,selection:buttons.indexOf('Back')} as any;
   return {canceled:false,selection:buttons.indexOf('Close')} as any;
  };
  assert.equal(await handleFinancialCommand(f.alice as any,'!bounty'),true);
  assert.deepEqual(visited.map(v=>v.title),[
   'Bounties','Bounties · Rules & fees','Bounties','Bounties · Targets','Bounties · Targets','Bounties · Hunt Target08','Bounties · Targets','Bounties',
  ]);
  assert.match(visited[0].body,/10.*active bounties · 1 resolving/);
  assert.match(visited[0].body,/Tracking license: 2 coins.*Accept a wanted player's hunt to start tracking automatically/);
  assert.ok(visited[0].icons.includes('textures/items/iron_sword'));
  assert.ok(visited[0].icons.includes('textures/items/gold_ingot'));
  assert.ok(visited[0].icons.includes('textures/items/gold_nugget'));
  assert.ok(visited[0].icons.includes('textures/items/book_normal'));
  assert.ok(visited[4].buttons.includes('Target08'));
  assert.ok(visited[6].buttons.includes('Target08'));
  assert.ok(visited[6].body.includes('Page 2 of 2'));
  assert.ok(visited[5].body.includes('Active funded reward:'));
  assert.ok(visited[5].body.includes('10 coins'));
  assert.ok(visited[5].body.includes(bountyTime(expectedExpiry)));
  assert.ok(visited[5].body.includes('Original terms'));
  assert.ok(visited[5].buttons.includes('Accept hunt (2 coins)'));

  const aliceBefore=f.engine.getAccount('acc_alice')!.coins;
  step=0;
  ActionFormData.prototype.show=async function(){
   step++;
   const buttons=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
   if(step===1)return {canceled:false,selection:buttons.indexOf('Browse targets')} as any;
   if(step===2)return {canceled:false,selection:buttons.indexOf('Next page')} as any;
   if(step===3)return {canceled:false,selection:buttons.indexOf('Target08')} as any;
   return {canceled:false,selection:buttons.indexOf('Accept hunt (2 coins)')} as any;
  };
  assert.equal(await handleFinancialCommand(f.alice as any,'!bounty'),true);
  await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(f.engine.getAccount('acc_alice')!.coins,aliceBefore-2,JSON.stringify(f.alice.messagesSent));
  assert.equal(f.state.combat.isAcceptedHunter('acc_alice','acc_t8',T),true);
  assert.ok(!f.bags.get('alice')!.some(item=>item?.typeId==='economy:bounty_compass'),'no compass is issued');
  assert.equal(SessionManager.isBusy(f.alice as any),false);

  visited.length=0;step=0;
  ActionFormData.prototype.show=async function(){
   step++;
   const buttons=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
   const icons=(this.buttons||[]).map((b:any)=>b.icon);
   visited.push({title:this.titleText??'',body:this.bodyText??'',buttons,icons});
   if(step===1)return {canceled:false,selection:buttons.indexOf('Browse targets')} as any;
   if(step===2)return {canceled:false,selection:buttons.indexOf('Next page')} as any;
   if(step===3)return {canceled:false,selection:buttons.indexOf('Target08')} as any;
   return {canceled:true,cancelationReason:'UserClosed'} as any;
  };
  assert.equal(await handleFinancialCommand(f.alice as any,'!bounty'),true);
  assert.ok(visited[3].body.includes('Accepted hunt: active. Tracking this target in your HUD.'));
  assert.equal(visited[3].buttons.includes('Accept hunt (2 coins)'),false);
  assert.ok(visited[3].buttons.includes('Stop tracking'));
  assert.equal(f.engine.getAccount('acc_alice')!.coins,aliceBefore-2,JSON.stringify(f.alice.messagesSent));
  assert.equal(SessionManager.isBusy(f.alice as any),false);
 }finally{f.cleanup();}
});

test('Stage 6A !bounty Post modal, Confirm and stale/canceled/unaffordable/access-lost/new-target-identity guards',async()=>{
 {
  const f=bountyFixture(1);
  try{
   const aliceBefore=f.engine.getAccount('acc_alice')!.coins;
   let modalSeen=false,confirmBody='';
   ActionFormData.prototype.show=async function(){
    const buttons=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
    return {canceled:false,selection:buttons.indexOf('Post a bounty')} as any;
   };
   ModalFormData.prototype.show=async function(){
    modalSeen=true;
    assert.ok(this.controls[0].label.includes(`Balance: ${aliceBefore} coins`));
    assert.equal(this.controls[1].items[1],'20 + 2 fee = 22 coins');
    const bobIndex=this.controls[0].items.findIndex((label:string)=>label.startsWith('Bob'));
    assert.ok(bobIndex>=0);
    return {canceled:false,formValues:[bobIndex,1]} as any;
   };
   MessageFormData.prototype.show=async function(){
    confirmBody=this.bodyText??'';
    assert.equal(this.btn1,'Pay 22 coins');
    assert.equal(this.btn2,'Cancel');
    return {canceled:false,selection:0} as any;
   };
   assert.equal(await handleFinancialCommand(f.alice as any,'!bounty'),true);
   assert.equal(modalSeen,true);
   assert.match(confirmBody,/Reward 20 \+ fee 2/);
   assert.match(confirmBody,/Balance after:.*278 coins|Balance after: 278 coins/);
   assert.equal(f.engine.getAccount('acc_alice')!.coins,aliceBefore-22);
   assert.equal(f.state.combat.bounties().find(b=>b.target==='acc_bob')?.contributions[0].amount,20);
   assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  }finally{f.cleanup();}
 }

 const drainAlice=(f:ReturnType<typeof bountyFixture>,amount:number)=>{
  f.state.gateway.transact(
   {issuer:'test:drain',sequence:f.state.gateway.nextSequence('test:drain'),body:{amount},now:T},
   draft=>{draft.debit('acc_alice',amount);draft.account('acc_t0').coins+=amount;return true;}
  );
 };
 const scenarios=['cancel_modal','cancel_confirm','closed_confirm','busy_confirm','unaffordable_before','unaffordable_choice','pool_cap','stale_balance','stale_schedule','new_target_identity','access_lost','left_service'] as const;
 for(const scenario of scenarios){
  resetFinancialGameplayForTesting();
  Date.now=()=>T;
  const f=bountyFixture(1);
  try{
   let atService=true;
   if(scenario==='unaffordable_before')drainAlice(f,290);
   if(scenario==='unaffordable_choice')drainAlice(f,285);
   if(scenario==='pool_cap'){
    f.state.combat.postBounty('acc_t0','acc_bob',40,1,T);
   }
   const aliceBefore=f.engine.getAccount('acc_alice')!.coins;
   const bobContribsBefore=f.state.combat.bounties().find(b=>b.target==='acc_bob')?.contributions.length??0;
   let actionCalls=0,modalCalls=0,confirmCalls=0,chosenBobIndex=-1;
   ActionFormData.prototype.show=async function(){
    actionCalls++;
    const buttons=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
    return {canceled:false,selection:buttons.indexOf('Post a bounty')} as any;
   };
   ModalFormData.prototype.show=async function(){
    modalCalls++;
    if(scenario==='cancel_modal')return {canceled:true} as any;
    const bobIndex=this.controls[0].items.findIndex((label:string)=>label.startsWith('Bob'));
    if(scenario==='cancel_confirm'&&modalCalls===2){
     assert.equal(this.controls[0].options?.defaultValueIndex,chosenBobIndex);
     assert.equal(this.controls[1].options?.defaultValueIndex,1);
     return {canceled:true,cancelationReason:'UserClosed'} as any;
    }
    chosenBobIndex=bobIndex;
    return {canceled:false,formValues:[bobIndex,1]} as any;
   };
   MessageFormData.prototype.show=async function(){
    confirmCalls++;
    if(scenario==='cancel_confirm')return {canceled:false,selection:1} as any;
    if(scenario==='closed_confirm')return {canceled:true,cancelationReason:'UserClosed'} as any;
    if(scenario==='busy_confirm')return {canceled:true,cancelationReason:'UserBusy'} as any;
    if(scenario==='stale_balance')drainAlice(f,5);
    if(scenario==='stale_schedule')Date.now=()=>T+24*3600*1000;
    if(scenario==='new_target_identity'){
     f.state.combat.postBounty('acc_t0','acc_bob',10,1,T);
    }
    if(scenario==='access_lost')f.setCard(f.alice,false);
    if(scenario==='left_service')atService=false;
    return {canceled:false,selection:0} as any;
   };
   await handleFinancialCommand(f.alice as any,'!bounty',()=>atService);
   assert.equal(actionCalls,1,scenario);
   if(['unaffordable_before','unaffordable_choice','pool_cap','cancel_modal'].includes(scenario)){
    assert.equal(confirmCalls,0,scenario);
   }else{
    assert.equal(confirmCalls,1,scenario);
   }
   if(scenario==='cancel_confirm'){
    assert.equal(modalCalls,2,scenario);
   }else if(scenario==='unaffordable_before'){
    assert.equal(modalCalls,0,scenario);
   }else{
    assert.equal(modalCalls,1,scenario);
   }
   const expectedCoins=scenario==='stale_balance'?aliceBefore-5:aliceBefore;
   assert.equal(f.engine.getAccount('acc_alice')!.coins,expectedCoins,scenario);
   if(scenario!=='new_target_identity'){
    assert.equal(f.state.combat.bounties().find(b=>b.target==='acc_bob')?.contributions.length??0,bobContribsBefore,scenario);
   }else{
    assert.equal(f.state.combat.bounties().find(b=>b.target==='acc_bob')?.contributions.length??0,bobContribsBefore+1);
   }
   assert.equal(SessionManager.isBusy(f.alice as any),false);
  }finally{f.cleanup();}
 }

 {
  resetFinancialGameplayForTesting();
  Date.now=()=>T;
  const f=bountyFixture(2);
  try{
   let actionCalls=0,modalCalls=0,confirmCalls=0;
   const confirmBodies:string[]=[];
   ActionFormData.prototype.show=async function(){
    actionCalls++;
    const buttons=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
    return {canceled:false,selection:buttons.indexOf('Post a bounty')} as any;
   };
   ModalFormData.prototype.show=async function(){
    modalCalls++;
    const bobIndex=this.controls[0].items.findIndex((label:string)=>label.startsWith('Bob'));
    assert.ok(bobIndex>=0);
    if(modalCalls===1){
     assert.equal(bobIndex,0);
     assert.equal(this.controls[0].options?.defaultValueIndex,0);
     assert.equal(this.controls[1].options?.defaultValueIndex,0);
     return {canceled:false,formValues:[bobIndex,1]} as any;
    }
    assert.equal(modalCalls,2);
    assert.equal(bobIndex,2,'Bob moved after online Target00/Target01 in refreshed list');
    assert.ok(this.controls[0].label.includes('Balance: 290 coins'));
    assert.ok(this.controls[0].items[bobIndex].includes('10/50c pool'));
    assert.equal(this.controls[0].options?.defaultValueIndex,bobIndex,'preserved target by stable account ID');
    assert.equal(this.controls[1].options?.defaultValueIndex,1,'preserved amount when still valid');
    return {canceled:false,formValues:[bobIndex,2]} as any;
   };
   MessageFormData.prototype.show=async function(){
    confirmCalls++;
    confirmBodies.push(this.bodyText??'');
    if(confirmCalls===1){
     // Mutate online presence (reorders accounts), target pool, and viewer balance before Cancel.
     f.state.online.delete('bob');
     f.state.combat.postBounty('acc_t0','acc_bob',10,1,T);
     drainAlice(f,10);
     return {canceled:false,selection:1} as any;
    }
    return {canceled:false,selection:0} as any;
   };
   assert.equal(await handleFinancialCommand(f.alice as any,'!bounty'),true);
   assert.equal(actionCalls,1);
   assert.equal(modalCalls,2);
   assert.equal(confirmCalls,2);
   assert.match(confirmBodies[0],/Reward 20 \+ fee 2/);
   assert.match(confirmBodies[1],/current pool: 10\/50 coins/);
   assert.match(confirmBodies[1],/Reward 30 \+ fee 3/);
   assert.match(confirmBodies[1],/Current balance: 290 coins/);
   assert.match(confirmBodies[1],/Balance after:.*257 coins|Balance after: 257 coins/);
   assert.equal(f.engine.getAccount('acc_alice')!.coins,257);
   const bobContribs=f.state.combat.bounties().find(b=>b.target==='acc_bob')?.contributions??[];
   assert.deepEqual(bobContribs.map(c=>[c.poster,c.amount]),[['acc_t0',10],['acc_alice',30]]);
   assert.equal(f.engine.getDiagnostics().invariantHolds,true);
   assert.equal(SessionManager.isBusy(f.alice as any),false);
  }finally{f.cleanup();}
 }

 {
  // Invalidated access or unaffordable prior amount on Cancel never charges or reopens stale state.
  for(const kind of ['card_removed_on_cancel','unaffordable_amount_reset'] as const){
   resetFinancialGameplayForTesting();
   Date.now=()=>T;
   const f=bountyFixture(1);
   try{
    let modalCalls=0,confirmCalls=0;
    ActionFormData.prototype.show=async function(){
     const buttons=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
     return {canceled:false,selection:buttons.indexOf('Post a bounty')} as any;
    };
    ModalFormData.prototype.show=async function(){
     modalCalls++;
     const bobIndex=this.controls[0].items.findIndex((label:string)=>label.startsWith('Bob'));
     if(modalCalls===2){
      assert.equal(this.controls[0].options?.defaultValueIndex,bobIndex);
      assert.equal(this.controls[1].options?.defaultValueIndex,0,'unaffordable prior amount resets to default');
      return {canceled:true} as any;
     }
     return {canceled:false,formValues:[bobIndex,2]} as any; // 30 + 3 = 33 coins
    };
    MessageFormData.prototype.show=async function(){
     confirmCalls++;
     if(kind==='card_removed_on_cancel')f.setCard(f.alice,false);
     else drainAlice(f,285);
     return {canceled:false,selection:1} as any;
    };
    await handleFinancialCommand(f.alice as any,'!bounty');
    assert.equal(confirmCalls,1,kind);
    assert.equal(modalCalls,kind==='card_removed_on_cancel'?1:2,kind);
    assert.equal(f.engine.getAccount('acc_alice')!.coins,kind==='card_removed_on_cancel'?300:15,kind);
    assert.equal(f.state.combat.bounties().length,0,kind);
    assert.equal(SessionManager.isBusy(f.alice as any),false,kind);
   }finally{f.cleanup();}
  }
 }
});

test('Stage 6A !bounty paged My contributions, locked detail, Keep bounty back to same page, and Cancel and refund',async()=>{
 const f=bountyFixture(10);
 try{
  const unlockedPosted=T-5*3600*1000;
  for(let i=0;i<10;i++){
   f.state.combat.postBounty('acc_alice',`acc_t${i}`,10,f.state.gateway.nextSequence('bounty:acc_alice'),unlockedPosted);
  }
  f.state.combat.postBounty('acc_alice','acc_bob',20,f.state.gateway.nextSequence('bounty:acc_alice'),T);

  const visited:Array<{title:string;body:string;buttons:string[]}>=[];
  let confirmBody='';
  let step=0;
  ActionFormData.prototype.show=async function(){
   step++;
   const buttons=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
   visited.push({title:this.titleText??'',body:this.bodyText??'',buttons});
   if(step===1)return {canceled:false,selection:buttons.indexOf('My contributions')} as any;
   if(step===2)return {canceled:false,selection:buttons.indexOf('Next page')} as any;
   if(step===3)return {canceled:false,selection:buttons.indexOf('Target08')} as any;
   if(step===4)return {canceled:false,selection:buttons.indexOf('Target09')} as any;
   return {canceled:true} as any;
  };
  let msgStep=0;
  MessageFormData.prototype.show=async function(){
   msgStep++;
   confirmBody=this.bodyText??'';
   assert.equal(this.btn1,'§cCancel and refund§r');
   assert.equal(this.btn2,'Keep bounty');
   return {canceled:false,selection:msgStep===1?1:0} as any;
  };
  const beforeCancel=f.engine.getAccount('acc_alice')!.coins;
  assert.equal(await handleFinancialCommand(f.alice as any,'!bounty'),true);
  assert.deepEqual(visited.map(v=>v.title),['Bounties','Bounties · My contributions','Bounties · My contributions','Bounties · My contributions']);
  assert.ok(visited[3].body.includes('Page 2 of 2'));
  assert.ok(visited[3].buttons.includes('Target09'));
  assert.match(confirmBody,/Refund principal:.*10 coins/);
  assert.match(confirmBody,/Non-refundable fee kept: 1 coins/);
  assert.match(confirmBody,/Cancellation unlocked:/);
  assert.match(confirmBody,/Status: Cancellable now/);
  assert.equal(f.engine.getAccount('acc_alice')!.coins,beforeCancel+10);
  assert.equal(f.state.combat.bounties().find(b=>b.target==='acc_t9'),undefined);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);

  visited.length=0;step=0;
  let confirmCount=0;
  MessageFormData.prototype.show=async()=>{confirmCount++;return {canceled:false,selection:0} as any;};
  ActionFormData.prototype.show=async function(){
   step++;
   const buttons=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
   visited.push({title:this.titleText??'',body:this.bodyText??'',buttons});
   if(step===1)return {canceled:false,selection:buttons.indexOf('My contributions')} as any;
   if(step===2)return {canceled:false,selection:buttons.indexOf('Next page')} as any;
   if(step===3)return {canceled:false,selection:buttons.indexOf('Bob')} as any;
   if(step===4)return {canceled:false,selection:buttons.indexOf('Back')} as any;
   if(step===5)return {canceled:false,selection:buttons.indexOf('Back')} as any;
   return {canceled:false,selection:buttons.indexOf('Close')} as any;
  };
  const beforeLocked=f.engine.getAccount('acc_alice')!.coins;
  assert.equal(await handleFinancialCommand(f.alice as any,'!bounty'),true);
  assert.equal(confirmCount,0);
  assert.equal(visited[3].title,'Bounties · Contribution');
  assert.match(visited[3].body,/Pending unlock/);
  assert.match(visited[3].body,/Non-refundable fee paid: 2 coins/);
  assert.ok(visited[4].body.includes('Page 2 of 2'));
  assert.equal(f.engine.getAccount('acc_alice')!.coins,beforeLocked);
  assert.equal(SessionManager.isBusy(f.alice as any),false);

  // 3. Native X close and stale expiry during Cancel contribution do not refund
  for(const reason of ['native_x','stale_expired'] as const){
   step=0;
   let menuCalls=0;
   ActionFormData.prototype.show=async function(){
    step++;menuCalls++;
    const buttons=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
    if(step===1)return {canceled:false,selection:buttons.indexOf('My contributions')} as any;
    return {canceled:false,selection:buttons.indexOf('Target00')} as any;
   };
   MessageFormData.prototype.show=async()=>{
    if(reason==='native_x')return {canceled:true,cancelationReason:'UserClosed'} as any;
    Date.now=()=>T+48*3600*1000;
    return {canceled:false,selection:0} as any;
   };
   const before=f.engine.getAccount('acc_alice')!.coins;
   await handleFinancialCommand(f.alice as any,'!bounty');
   assert.equal(menuCalls,2,reason);
   assert.equal(f.engine.getAccount('acc_alice')!.coins,before,reason);
   assert.equal(SessionManager.isBusy(f.alice as any),false,reason);
   Date.now=()=>T;
  }
 }finally{f.cleanup();}
});

test('!treasury retries UserBusy with live authorization and prevents duplicate or unauthorized deposits',async()=>{
 const origTimeout=system.runTimeout;
 system.runTimeout=(fn:Function)=>{queueMicrotask(()=>fn());return 0;};
 try{
  // 1. Busy attempt 1 -> succeeds once on attempt 2 with live op auth
  {
   const f=fixture(true);f.inventory.getOrCreateInventory(f.account).diamonds=5;
   let attempts=0;
   ModalFormData.prototype.show=async()=>{
    attempts++;
    if(attempts===1)return {canceled:true,cancelationReason:FormCancelationReason.UserBusy} as any;
    return {canceled:false,formValues:['3']} as any;
   };
   await handleFinancialCommand(f.player as any,'!treasury');
   assert.equal(attempts,2);
   assert.equal(f.inventory.getOrCreateInventory(f.account).diamonds,2);
   assert.equal(f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins,30);
   assert.equal(f.engine.getAccount(f.account)?.lastRoyalDepositSequence,1);
   assert.equal(SessionManager.isBusy(f.player as any),false);
  }
  // 2. De-op during UserBusy retry stops cleanly before re-showing or depositing
  {
   resetFinancialGameplayForTesting();
   const f=fixture(true);f.inventory.getOrCreateInventory(f.account).diamonds=5;
   let attempts=0;
   ModalFormData.prototype.show=async()=>{
    attempts++;
    f.player.playerPermissionLevel=PlayerPermissionLevel.Member;
    return {canceled:true,cancelationReason:FormCancelationReason.UserBusy} as any;
   };
   await handleFinancialCommand(f.player as any,'!treasury');
   assert.equal(attempts,1);
   assert.equal(f.engine.getLedger().publicHolds.has(ROYAL_FREE_HOLD),false);
   assert.ok(f.player.messagesSent.some(m=>m.includes('Operator permission required')));
  }
  // 3. Sequence advanced concurrently during await blocks duplicate deposit
  {
   resetFinancialGameplayForTesting();
   const f=fixture(true);f.inventory.getOrCreateInventory(f.account).diamonds=5;
   ModalFormData.prototype.show=async()=>{
    assert.equal(f.engine.depositRoyalDiamonds(f.account,1,1).ok,true);
    return {canceled:false,formValues:['2']} as any;
   };
   await handleFinancialCommand(f.player as any,'!treasury');
   assert.equal(f.inventory.getOrCreateInventory(f.account).diamonds,4);
   assert.equal(f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins,10);
  }
 }finally{
  system.runTimeout=origTimeout;
 }
});

test('Mega status and !daily Last draw show 200c funding, Saturday 12:00 cutoff, skip, closed/paid rounds, and DST next timestamp',async()=>{
 const f=fixture(true);
 f.inventory.getOrCreateInventory(f.account).diamonds=25;
 assert.equal(f.engine.depositRoyalDiamonds(f.account,3,1).ok,true); // 30/200c backed

 // 1. Before Sat 12:00 with 30/200c backed -> AWAITING_FUNDING
 const monday=Date.parse('2026-10-26T17:00:00Z');
 Date.now=()=>monday;
 const seen:Array<{title:string;body:string}>=[];
 ActionFormData.prototype.show=async function(){
  seen.push({title:this.titleText??'',body:this.bodyText??''});
  return {canceled:true} as any;
 };
 await handleFinancialCommand(f.player as any,'!mega');
 assert.equal(seen[0].title,'Saturday Mega Lottery');
 assert.match(seen[0].body,/Awaiting 170 more coins in Royal Treasury \(30\/200c backed\) before Saturday 12:00 Chicago\./);
 assert.match(seen[0].body,/Next eligible draw: 2026-10-31 22:00 Chicago/);

 // 2. Saturday 13:00 Chicago after 12:00 cutoff -> MISSED_FUNDING_CUTOFF + !daily Draw results reflects skip & DST next Saturday
 seen.length=0;
 const sat13=Date.parse('2026-10-31T18:00:00Z'); // Sat 13:00 CDT
 Date.now=()=>sat13;
 await handleFinancialCommand(f.player as any,'!mega');
 assert.match(seen[0].body,/Skipped this week: 200c Royal Treasury backing missed the Saturday 12:00 Chicago cutoff/);
 assert.match(seen[0].body,/Next eligible draw: 2026-11-07 22:00 Chicago/);

 seen.length=0;
 let dailyStep=0;
 ActionFormData.prototype.show=async function(){
  dailyStep++;
  seen.push({title:this.titleText??'',body:this.bodyText??''});
  const btns=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
  if(dailyStep===1)return {canceled:false,selection:btns.indexOf('Last draw')} as any;
  return {canceled:true} as any;
 };
 await handleFinancialCommand(f.player as any,'!daily');
 const skipResults=seen.find(s=>s.title==='Daily Lottery · Draw results');
 assert.ok(skipResults);
 assert.match(skipResults.body,/Current Mega: Skipped this week \(missed Saturday 12:00 Chicago 200c funding cutoff\)/);
 // Nov 1 2026 is US DST fall-back: next Saturday 22:00 CST is 2026-11-07 22:00 Chicago (169h after Oct 31 22:00 CDT, not +168h).
 assert.match(skipResults.body,/Next Mega draw: 2026-11-07 22:00 Chicago/);

 // 3. Closed round waiting draw (SALES_CLOSED / CLOSED_WAITING_DRAW) -> not called skipped, retains ticket count
 resetFinancialGameplayForTesting();
 seen.length=0;
 const fOpen=fixture(true);
 fOpen.inventory.getOrCreateInventory(fOpen.account).diamonds=25;
 assert.equal(fOpen.engine.depositRoyalDiamonds(fOpen.account,20,1).ok,true);
 Date.now=()=>Date.parse('2026-10-26T17:00:00Z');
 financialServices()!.lottery.tick(Date.now());
 financialServices()!.lottery.buyMega(fOpen.account,1,financialServices()!.gateway.nextSequence(`mega:${fOpen.account}`),Date.now());
 const megaOpen=financialServices()!.lottery.mega()!;
 // Persist CLOSED_WAITING_DRAW right before drawTargetEpochMs to verify SALES_CLOSED presentation
 Date.now=()=>megaOpen.schedule.drawTargetEpochMs-1000;
 financialServices()!.gateway.transact({issuer:'test:close_mega',sequence:1,body:{},now:Date.now()},draft=>{
  draft.state('lottery:mega',{...megaOpen,status:'CLOSED_WAITING_DRAW',revision:megaOpen.revision+1});
  return true;
 });
 ActionFormData.prototype.show=async function(){
  seen.push({title:this.titleText??'',body:this.bodyText??''});
  return {canceled:true} as any;
 };
 await handleFinancialCommand(fOpen.player as any,'!mega');
 assert.match(seen[0].body,/Ticket sales are closed for this week’s draw \(Saturday 22:00 Chicago\)\./);
 assert.doesNotMatch(seen[0].body,/Skipped/);

 seen.length=0;
 dailyStep=0;
 ActionFormData.prototype.show=async function(){
  dailyStep++;
  seen.push({title:this.titleText??'',body:this.bodyText??''});
  const btns=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
  if(dailyStep===1)return {canceled:false,selection:btns.indexOf('Last draw')} as any;
  if(dailyStep===2)return {canceled:false,selection:btns.indexOf('My entries')} as any;
  return {canceled:true} as any;
 };
 await handleFinancialCommand(fOpen.player as any,'!daily');
 const closedResults=seen.find(s=>s.title==='Daily Lottery · Draw results');
 assert.ok(closedResults);
 assert.match(closedResults.body,/Sales closed · draw pending Saturday 22:00 Chicago/);
 assert.doesNotMatch(closedResults.body,/Skipped/);
 const closedEntries=seen.find(s=>s.title==='Daily Lottery · My entries');
 assert.ok(closedEntries);
 assert.match(closedEntries.body,/Mega \(mega-2026-10-31\): 1\/3 entries/);

 // 4. Closed paid round (DRAWN with 3 distinct buyers) -> shows winner/drawn, NEVER called skipped, next draw uses Chicago civil DST
 resetFinancialGameplayForTesting();
 seen.length=0;
 const fPaid=fixture(true);
 fPaid.inventory.getOrCreateInventory(fPaid.account).diamonds=25;
 assert.equal(fPaid.engine.depositRoyalDiamonds(fPaid.account,20,1).ok,true);
 fPaid.engine.getOrCreateAccount('acc_b2','BuyerTwo');
 fPaid.engine.getOrCreateAccount('acc_b3','BuyerThree');
 fPaid.engine.adminGiveCoins('op','acc_b2',50,'seed b2');
 fPaid.engine.adminGiveCoins('op','acc_b3',50,'seed b3');
 Date.now=()=>Date.parse('2026-10-26T17:00:00Z');
 financialServices()!.lottery.tick(Date.now());
 financialServices()!.lottery.buyMega(fPaid.account,1,1,Date.now());
 financialServices()!.lottery.buyMega('acc_b2',1,1,Date.now());
 financialServices()!.lottery.buyMega('acc_b3',1,1,Date.now());
 const drawTime=financialServices()!.lottery.mega()!.schedule.drawTargetEpochMs;
 Date.now=()=>drawTime+1000; // Sat Oct 31 22:00:01 CDT
 ActionFormData.prototype.show=async function(){
  seen.push({title:this.titleText??'',body:this.bodyText??''});
  return {canceled:true} as any;
 };
 await handleFinancialCommand(fPaid.player as any,'!mega');
 assert.match(seen[0].body,/This draw has finished \(200c prize\)/);
 assert.doesNotMatch(seen[0].body,/Skipped/);
 assert.match(seen[0].body,/Next eligible draw: 2026-11-07 22:00 Chicago/);

 seen.length=0;
 dailyStep=0;
 ActionFormData.prototype.show=async function(){
  dailyStep++;
  seen.push({title:this.titleText??'',body:this.bodyText??''});
  const btns=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
  if(dailyStep===1)return {canceled:false,selection:btns.indexOf('Last draw')} as any;
  return {canceled:true} as any;
 };
 await handleFinancialCommand(fPaid.player as any,'!daily');
 const drawnResults=seen.find(s=>s.title==='Daily Lottery · Draw results');
 assert.ok(drawnResults);
 assert.match(drawnResults.body,/Last Mega \(mega-2026-10-31\): .+ won 200 coins/);
 assert.doesNotMatch(drawnResults.body,/Skipped/);
 assert.match(drawnResults.body,/Next Mega draw: 2026-11-07 22:00 Chicago/);
});

test('unreadable paid Mega tickets keep the Card and Rules Guide calendar available',()=>{
  const f=fixture(true);
  const {gateway,lottery}=financialServices()!;
  f.inventory.getOrCreateInventory(f.account).diamonds=20;
  assert.equal(f.engine.depositRoyalDiamonds(f.account,20,1).ok,true);
  lottery.tick(T);
  lottery.buyMega(f.account,1,1,T);
  gateway.transact({issuer:'inject_lost_mega_chunk',sequence:1,body:{},now:T},draft=>{
    draft.removeEmpty('lottery:mega:tickets:0');
    return true;
  });
  assert.throws(()=>lottery.mega(),/Corrupt Mega ticket chunk/);
  const generation=f.engine.getLedger().generation;
  const snapshot=buildTownScheduleSnapshot(f.platform,f.account,T);
  assert.equal(snapshot.mega.phase,'UNAVAILABLE');
  assert.equal(snapshot.daily.open,true);
  assert.match(buildServerCardStatusLines(snapshot).join('\n'),/Mega.*Unavailable/);
  const chapter=RULES_CHAPTERS.find(row=>row.id==='events_rewards')!;
  const guide=chapter.lines(snapshot,true).join('\n');
  assert.match(guide,/Unavailable \(staff review\)/);
  assert.doesNotMatch(guide,/Next draw:/);
  assert.equal(f.engine.getLedger().generation,generation);
  assert.equal(f.engine.getLedger().publicHolds.get('mega:refunds')?.coins,10);
});

test('public arena lobby, confirmed live, and saved result announce once with exact ranked or free semantics',()=>{
  const callbacks:Array<()=>void>=[];
  system.runInterval=fn=>{callbacks.push(fn as ()=>void);return callbacks.length;};
  const f=multiArenaFixture(),{state}=f;
  world.setDynamicProperty('bedrock_econ:town_notice_history_v1',undefined);
  const seen:string[]=[];
  world.sendMessage=text=>seen.push(text);
  state.combat.joinArena('acc_alice','1v1',10,1,T,()=>true);
  callbacks.forEach(call=>call());
  callbacks.forEach(call=>call());
  assert.equal(seen.filter(line=>line.includes('opened Ranked 1v1')).length,1);
  assert.match(seen[0],/10 coins per fighter/);

  state.combat.joinArena('acc_bob','1v1',10,1,T+1,()=>true);
  const queued=state.combat.matches()[0];
  announceArenaLive(state,queued,T+1);
  assert.equal(seen.some(line=>line.includes('is live!')),false);
  const start=T+30_003;
  const active=startCombat(beginProtectedCountdown(startStaging(queued,T+2),T+3),start);
  state.combat.activateArenaAdmission(queued.matchId,T+2);
  announceArenaLive(state,active,start);
  announceArenaLive(state,active,start+1);
  assert.equal(seen.filter(line=>line.includes('is live!')).length,1);
  announceCommittedArenaResult(state,queued.matchId,start+1);
  assert.equal(seen.some(line=>line.includes('ended in a draw')),false);
  const gg={...active,state:'GG' as const,outcome:'DRAW' as const,ggStartedAt:start+5000};
  state.combat.saveArenaOutcome(gg,start+5000);
  state.combat.settleSavedArenaOutcomes(start+11_000);
  announceCommittedArenaResult(state,queued.matchId,start+11_000);
  announceCommittedArenaResult(state,queued.matchId,start+11_001);
  assert.equal(seen.filter(line=>line.includes('ended in a draw. Ranked stakes were refunded.')).length,1);
  assert.equal(f.engine.getAccount('acc_alice')?.coins,200);
  for(const id of ['acc_alice','acc_bob'])state.combat.acknowledgeArenaSpawnCleanup(queued.matchId,id,start+11_002);

  Date.now=()=>start+12_000;
  const vitals={health:20,maxHealth:20,hunger:20,saturation:10};
  state.combat.joinCasualArena('acc_alice','1v1',vitals,state.gateway.nextSequence('arena:acc_alice'),Date.now(),()=>true);
  callbacks.forEach(call=>call());
  assert.equal(seen.filter(line=>line.includes('opened Casual 1v1')&&line.includes('Free practice')).length,1);
  state.combat.joinCasualArena('acc_carol','1v1',vitals,1,start+12_001,()=>true);
  const waiting=state.combat.matches()[0],at=start+12_002;
  state.combat.settleArena(cancelMatch(waiting,'No entrance confirmation',at),at);
  announceCommittedArenaResult(state,waiting.matchId,at);
  announceCommittedArenaResult(state,waiting.matchId,at+1);
  const cancelled=seen.filter(line=>line.includes('Casual 1v1 closed before combat'));
  assert.equal(cancelled.length,1);
  assert.doesNotMatch(cancelled[0],/refund/);
});

test('two confirmed wilderness deaths share the Daily close scheduler pass with ordered durable notices',()=>{
  const callbacks:Array<()=>void>=[];
  system.runInterval=fn=>{callbacks.push(fn as ()=>void);return callbacks.length;};
  const f=multiArenaFixture(),{state}=f;
  const alice='acc_alice',bob='acc_bob',carol='acc_carol';
  world.setDynamicProperty('bedrock_econ:town_notice_history_v1',undefined);
  const observed:string[]=[];
  world.sendMessage=text=>observed.push('public:'+text);
  f.alice.sendMessage=text=>observed.push('private:'+text);
  const beforeWarning=Date.parse('2026-10-27T02:30:00Z');
  const due=Date.parse('2026-10-27T03:00:01Z');
  state.weekly.activate(alice,Date.parse('2026-10-24T17:00:00Z'),()=>{});
  state.combat=new CombatServices(state.gateway,2);
  Date.now=()=>beforeWarning;
  for(const id of [alice,bob,carol])state.combat.beginLife(id,true,beforeWarning);
  state.lottery.tick(beforeWarning);
  state.lottery.buyDaily(alice,1,1,beforeWarning);
  state.lottery.buyDaily(carol,1,1,beforeWarning);
  state.lottery=new LotteryServices(state.gateway,()=>0);
  state.gateway.transact({issuer:'fixture:earlier-kills',sequence:1,body:{},now:beforeWarning},draft=>{
    const profile=state.combat.profile(alice);
    profile.streak={...profile.streak,currentStreak:2,killStreakBest:2,slayerKillsTotal:2};
    draft.state(`combat:profile:${alice}`,profile);
    Object.assign(draft.account(alice),{hasListedBefore:true,firstListingMilestonePending:true});
    return {ok:true};
  });
  state.combat.postBounty(carol,bob,10,1,beforeWarning);
  state.combat.acceptHunt(alice,bob,1,beforeWarning);
  const record=(victim:string,at:number)=>state.combat.pendingDeath({
    victim,killer:alice,killerLifeSequence:1,lifeSequence:1,now:at,wilderness:true,serverVerified:true,
  });
  record(bob,beforeWarning);
  Date.now=()=>beforeWarning+1;
  record(carol,beforeWarning+1);
  assert.equal(state.combat.profile(alice).streak.currentStreak,4);
  assert.equal(state.lottery.pendingNotices().filter(n=>n.kind==='BOUNTY').length,0,'capture has not paid the bounty');
  resetFinancialGameplayForTesting();
  callbacks.length=0;
  Date.now=()=>due;
  const restoredEngine=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
  assert.equal(restoredEngine.initialize().ok,true);
  restoredEngine.getBankCommission=f.engine.getBankCommission;
  f.platform.engine=restoredEngine as any;
  installFinancialGameplay(f.platform);
  const restored=financialServices()!;
  restored.lottery=new LotteryServices(restored.gateway,()=>0);
  const mockAfter=world.afterEvents as any;
  const eventSignal=system.afterEvents.scriptEventReceive as any;
  const savedSignals={spawn:[...mockAfter.playerSpawn.listeners],scripts:[...eventSignal.listeners],
    block:mockAfter.playerInteractWithBlock,runInterval:system.runInterval};
  const properties=new Map<string,unknown>();
  Object.assign(f.alice,{getDynamicProperty:(key:string)=>properties.get(key),
    setDynamicProperty:(key:string,value:unknown)=>properties.set(key,value)});
  try{
    mockAfter.playerInteractWithBlock={subscribe:(callback:Function)=>callback};
    system.runInterval=()=>0;
    new ServerMilestonesCompanion(f.platform).initialize();
    const acknowledgement={id:'ba:completed',sourceType:ScriptEventSource.Server,
      message:JSON.stringify({id:'server_milestones:open_for_business',tab:'server_milestones',
        frame:'goal',playerId:f.alice.id,player:f.alice.name})};
    eventSignal.listeners.forEach((callback:Function)=>callback(acknowledgement));
    callbacks.forEach(call=>call());
    eventSignal.listeners.forEach((callback:Function)=>callback(acknowledgement));
  }finally{
    mockAfter.playerSpawn.listeners=savedSignals.spawn;
    mockAfter.playerInteractWithBlock=savedSignals.block;
    eventSignal.listeners=savedSignals.scripts;
    system.runInterval=savedSignals.runInterval;
  }
  assert.equal(observed.filter(line=>line.startsWith('private:')&&line.includes('Open for Business')).length,1);
  assert.equal(restoredEngine.getAccount(alice)?.firstListingMilestonePending,false);
  const privateAt=observed.findIndex(line=>line.startsWith('private:')&&line.includes('3-kill streak'));
  const publicAt=observed.findIndex(line=>line.startsWith('public:')&&line.includes('unlocked Wind Trail'));
  const infoAt=observed.findIndex(line=>line.startsWith('public:')&&line.includes('[Power-up Info]'));
  assert.ok(privateAt>=0&&privateAt<publicAt&&publicAt<infoAt,observed.join(' | '));
  assert.ok(observed.some(line=>line.startsWith('private:')&&line.includes('One eligible kill from Rampage')));
  assert.equal(observed.filter(line=>line.startsWith('public:')&&line.includes('claimed the 10-coin bounty')).length,1);
  assert.ok(observed.some(line=>line.startsWith('public:')&&line.includes('Daily Lottery')&&line.includes('won')));
  assert.equal(restored.combat.profile(alice).streak.currentStreak,4);
  const balance=restoredEngine.getAccount(alice)!.coins,count=observed.length;
  callbacks.forEach(call=>call());
  assert.equal(restoredEngine.getAccount(alice)!.coins,balance);
  assert.equal(observed.length,count);
  assert.equal(restoredEngine.getDiagnostics().invariantHolds,true);
});

test('Saturday heartbeat freezes first and keeps independent jobs moving after a paid Mega draw fault',()=>{
  const callbacks: Array<()=>void> = [];
  system.runInterval = (fn:()=>void) => { callbacks.push(fn); return 1; };
  const f = fixture(true);
  const services = financialServices()!;
  const properties = new Map<string,string>();
  Object.assign(f.player,{
    getDynamicProperty: (key:string) => properties.get(key),
    setDynamicProperty: (key:string,value:string|undefined) => value === undefined ? properties.delete(key) : properties.set(key,value),
  });
  const jobs: string[] = [];
  const week = '2026-10-25';
  const assertCutoff = () => assert.equal(services.weekly.result(week)?.status, 'FROZEN');
  services.lottery = new LotteryServices(services.gateway, () => {
    jobs.push('mega');
    assertCutoff();
    throw new Error('injected Mega draw fault');
  });
  f.inventory.getOrCreateInventory(f.account).diamonds = 20;
  assert.equal(f.engine.depositRoyalDiamonds(f.account,20,1).ok,true);
  services.weekly.activate(f.account,Date.parse('2026-10-24T17:00:00Z'),()=>{});
  services.evening.tick();
  services.lottery.tick(T);
  const buyers = [f.account, 'acc_mega2', 'acc_mega3'];
  for (const buyer of buyers.slice(1)) {
    f.inventory.getOrCreateInventory(buyer).diamonds = 5;
    assert.equal(f.engine.deposit(buyer,5).ok,true);
  }
  for (const buyer of buyers) services.lottery.buyMega(buyer,1,1,T);
  const combatAnnouncements:string[]=[];
  f.player.sendMessage=text=>combatAnnouncements.push('private:'+text);
  world.sendMessage=text=>combatAnnouncements.push('public:'+text);
  services.combat=new CombatServices(services.gateway,2);
  const originalDeathAt=Date.parse('2026-11-01T02:30:00Z');
  Date.now=()=>originalDeathAt;
  for(const id of buyers)services.combat.beginLife(id,true,originalDeathAt);
  services.gateway.transact({issuer:'fixture:before-mega-milestone',sequence:1,body:{},now:originalDeathAt},draft=>{
    const profile=services.combat.profile(f.account);
    profile.streak={...profile.streak,currentStreak:2,killStreakBest:2,slayerKillsTotal:2};
    draft.state(`combat:profile:${f.account}`,profile);
    return {ok:true};
  });
  services.combat.postBounty(buyers[2],buyers[1],10,1,originalDeathAt);
  services.combat.acceptHunt(f.account,buyers[1],1,originalDeathAt);
  services.combat.pendingDeath({
    victim:buyers[1],killer:f.account,killerLifeSequence:1,lifeSequence:1,now:originalDeathAt,
    wilderness:true,serverVerified:true,
  });
  const balanceBeforeJobs=f.engine.getAccount(f.account)!.coins;
  const schedule = buildTownScheduleSnapshot(f.platform,f.account,T);
  assert.match(schedule.mega.statusLabel, /3\/3 buyers · 1\/3 tickets/);
  const wrap = <TArgs extends unknown[], TResult>(key:string, call:(...args:TArgs)=>TResult) =>
    (...args:TArgs):TResult => { assertCutoff(); jobs.push(key); return call(...args); };
  services.combat.resolvePendingDeaths = wrap('deaths', services.combat.resolvePendingDeaths.bind(services.combat));
  services.combat.settleExpired = wrap('bounties', services.combat.settleExpired.bind(services.combat));
  // The loop reaches these steps through their read-only due checks; with nothing due it skips the
  // audited calls, so the checks mark that the independent jobs still ran after the Mega fault.
  f.engine.crownAuctionOpenDue = wrap('crown', f.engine.crownAuctionOpenDue.bind(f.engine));
  services.combat.arenaQueueIdle = wrap('arena', services.combat.arenaQueueIdle.bind(services.combat));
  services.arena = {qualified:true, eligible:()=>true, admit:()=>{}};
  const due = services.lottery.mega()!.schedule.drawTargetEpochMs;
  Date.now = () => due;
  const warn=console.warn;
  let lotteryWarnings=0;
  console.warn=(...args)=>{
    if(String(args[0]).includes('Lottery held:'))lotteryWarnings++;
    else warn(...args);
  };
  try {
    for (const call of callbacks) call();
    assert.deepEqual(jobs, ['mega','deaths','bounties','crown','arena']);
    for (const call of callbacks) call();
    assert.equal(lotteryWarnings,1);
  } finally {
    console.warn=warn;
  }
  assert.match(services.lastError ?? '', /injected Mega draw fault/);
  assert.equal(services.lottery.mega()?.status,'OPEN');
  assert.equal(f.engine.getLedger().publicHolds.get('mega:prize')?.coins,200);
  assert.equal(f.engine.getLedger().publicHolds.get('mega:refunds')?.coins,30);
  assert.equal(f.engine.getAccount(f.account)!.coins,balanceBeforeJobs+10);
  assert.equal(combatAnnouncements.filter(line=>line.startsWith('public:')&&line.includes('claimed the 10-coin bounty')).length,1);
  assert.equal(combatAnnouncements.filter(line=>line.startsWith('public:')&&line.includes('unlocked Wind Trail')).length,1);
  assert.ok(combatAnnouncements.findIndex(line=>line.startsWith('private:')&&line.includes('3-kill streak'))<
    combatAnnouncements.findIndex(line=>line.startsWith('public:')&&line.includes('unlocked Wind Trail')));

  resetFinancialGameplayForTesting();
  callbacks.length = 0;
  const cold = new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
  assert.equal(cold.initialize().ok,true);
  const before = cold.getAccount(f.account)!.coins;
  cold.getBankCommission = f.engine.getBankCommission;
  f.platform.engine = cold as any;
  installFinancialGameplay(f.platform);
  const restored = financialServices()!;
  restored.lottery = new LotteryServices(restored.gateway,()=>0);
  for (const call of callbacks) call();
  assert.equal(restored.lottery.mega()?.status,'DRAWN');
  assert.equal(cold.getAccount(f.account)!.coins,before + 200);
  for (const call of callbacks) call();
  assert.equal(cold.getAccount(f.account)!.coins,before + 200);
  assert.equal(restored.lastError,undefined);
  assert.equal(restored.combat.profile(f.account).streak.currentStreak,3);
  assert.equal(combatAnnouncements.filter(line=>line.startsWith('public:')&&line.includes('claimed the 10-coin bounty')).length,1);
  assert.equal(combatAnnouncements.filter(line=>line.startsWith('public:')&&line.includes('unlocked Wind Trail')).length,1);
  assert.equal(cold.getDiagnostics().invariantHolds,true);
});

test('Saturday evening emits unified 21:45 notice, drops stale 21:55 popup offline state, and enforces 22:00 wilderness peace with arena open',async()=>{
 // Case A: Active weekly competition (firstWeekStartAt Sun Oct 25 <= Sat Oct 31) -> roster locked until verified freeze
 {
  resetFinancialGameplayForTesting();
  const intervals:Array<()=>void>=[];
  system.runInterval=(fn:Function)=>{intervals.push(fn as any);return 1;};
  const f=fixture(false);
  (f.player as any).onScreenDisplay={setActionBar:()=>{}};

  const svc=financialServices()!;
  const priorWeekLaunch=Date.parse('2026-10-24T17:00:00Z'); // Sat Oct 24 -> firstWeekStartAt Sun Oct 25 00:00 CDT
  svc.weekly.activate(f.account,priorWeekLaunch,()=>{});
  resetFinancialGameplayForTesting();
  intervals.length=0;
  installFinancialGameplay(f.platform);
  const svc2=financialServices()!;
  assert.ok(intervals.length>=1);
  const tick=()=>{for(const fn of intervals)fn();};

  // Initialize activeWeek on Monday Oct 26, then advance to Sat Oct 31 21:46 CDT
  Date.now=()=>Date.parse('2026-10-26T17:00:00Z');
  tick();
  Date.now=()=>Date.parse('2026-11-01T02:46:00Z');
  tick();
  const satNotice=f.player.messagesSent.find(m=>m.includes('Bounties and Rampage tracking pause until midnight Chicago'));
  assert.ok(satNotice);
  assert.ok(satNotice.includes('Team rosters are locked until verified Saturday freeze'));
  assert.ok(satNotice.includes('wilderness peace begins at 10:00 p.m. Chicago'));
  assert.equal(satNotice.includes('Town Center'),false);

  // Offline saved stage-2 CENTER_INVITATION notice at 21:56 CDT -> suppressed popup & acknowledged cleanly
  svc2.gateway.transact({issuer:'test:stage2',sequence:svc2.gateway.nextSequence('test:stage2'),body:{action:'seed_stage2'},now:Date.now()},draft=>{
   draft.state('evening:state',{
    version:1,dateKey:'2026-10-31',stage:2,activeWeek:'2026-10-25',
    notices:[{id:'2026-10-31:CENTER_INVITATION',dateKey:'2026-10-31',kind:'CENTER_INVITATION',at:Date.parse('2026-11-01T02:55:00Z')}]
   });
   return {seeded:true};
  });
  const msgCountBefore2156=f.player.messagesSent.length;
  Date.now=()=>Date.parse('2026-11-01T02:56:00Z');
  tick();
  assert.equal(f.player.messagesSent.slice(msgCountBefore2156).some(m=>/Center|invitation|21:55/i.test(m)),false);
  assert.equal(svc2.evening.notices().length,0);

  // Sat 22:01 CDT -> WILDERNESS_PEACE notice emitted; wilderness PvP blocked while Colosseum Arena unaffected
  Date.now=()=>Date.parse('2026-11-01T03:01:00Z');
  tick();
  assert.ok(f.player.messagesSent.some(m=>m.includes('Wilderness peace is active until midnight Chicago. Colosseum matches can continue.')));
  assert.equal(isPlayerAttackAllowed({
   attacker:'acc_a',target:'acc_b',sameDimension:true,attackerProtected:false,targetProtected:false,
   competitive:true,wildernessPeace:true,targetWanted:false,acceptedHunt:false,gracePeriod:false,
   now:Date.now(),attackerInArena:false,targetInArena:false,sameActiveArena:false,arenaOpponent:false
  }),false);
  assert.equal(isPlayerAttackAllowed({
   attacker:'acc_a',target:'acc_b',sameDimension:true,attackerProtected:false,targetProtected:false,
   competitive:true,wildernessPeace:true,targetWanted:false,acceptedHunt:false,gracePeriod:false,
   now:Date.now(),attackerInArena:true,targetInArena:true,sameActiveArena:true,arenaOpponent:true
  }),true);
 }

 // Case B: Launched midweek before first competition Sunday (now < firstWeekStartAt) -> roster locked until 00:00, not freeze
 {
  resetFinancialGameplayForTesting();
  const intervals:Array<()=>void>=[];
  system.runInterval=(fn:Function)=>{intervals.push(fn as any);return 1;};
  const f=fixture(false);
  (f.player as any).onScreenDisplay={setActionBar:()=>{}};
  const svc=financialServices()!;
  Date.now=()=>Date.parse('2026-10-31T06:00:00Z'); // Sat Oct 31 01:00 CDT -> firstWeekStartAt Sun Nov 1 00:00 CDT
  svc.weekly.activate(f.account,Date.now(),()=>{});
  resetFinancialGameplayForTesting();
  intervals.length=0;
  installFinancialGameplay(f.platform);
  assert.ok(intervals.length>=1);
  const tick=()=>{for(const fn of intervals)fn();};
  Date.now=()=>Date.parse('2026-11-01T02:46:00Z');
  tick();
  const preWeekNotice=f.player.messagesSent.find(m=>m.includes('Bounties and Rampage tracking pause until midnight Chicago'));
  assert.ok(preWeekNotice);
  assert.ok(preWeekNotice.includes('Team rosters are locked until midnight Chicago'));
  assert.equal(preWeekNotice.includes('verified Saturday freeze'),false);
 }
});

test('Rules Guide (!rules, all chapters/Back/hand item, Add-ons & Packs, Server Card Status/Calendar, and prelaunch v1 vs Fri 22:00 clocks)',async()=>{
 const origTimeout=system.runTimeout;
 system.runTimeout=(fn:Function)=>{queueMicrotask(()=>fn());return 0;};
 const f=fixture(false);
 f.platform.bank.cardAllowed=()=>false;
 f.platform.bank.isMaintenance=()=>true;

 const beforeSubs=(world.beforeEvents.chatSend as any).listeners as Array<(ev:any)=>void>;
 const subLenBefore=beforeSubs.length;
 const beforeItemSubs=(world.beforeEvents.itemUse as any).listeners as Array<(ev:any)=>void>;
 const itemSubLenBefore=beforeItemSubs.length;
 initializeChatAndBroadcasts(f.platform);
 const sub=beforeSubs[beforeSubs.length-1];

 try{
  // 1. Prelaunch v1 must NOT advertise active competitive rules (21:45, wilderness peace, or active Weekly Crowns)
  const v1Snap=buildTownScheduleSnapshot(f.platform,f.account,T);
  assert.equal(v1Snap.competitiveCombat,false);
  assert.equal(v1Snap.weeklyLaunched,false);
  assert.match(v1Snap.whatsNext,/21:30 Chicago: Bounty hunting pauses until 00:00/);
  assert.equal(v1Snap.whatsNext.includes('21:45'),false);
  assert.equal(v1Snap.whatsNext.includes('Wilderness peace'),false);
  const v1FullCalendar=buildFullCalendarLines(v1Snap).join('\n');
  assert.match(v1FullCalendar,/21:30 — Original bounty grace pause/);
  assert.match(v1FullCalendar,/any prior 50c Sneak Peek expires at midnight/);
  assert.doesNotMatch(v1FullCalendar,/22:00 —[^\n]*Sneak Peek expires/);
  assert.match(v1FullCalendar,/Pre-competition \(Original terms active\): Weekly Crowns & Saturday standings freeze are not active yet/);
  assert.equal(v1FullCalendar.includes('Wilderness peace until 00:00'),false);

  // 2. Friday 22:30 Chicago -> Daily Lottery opens Sunday 00:00 (NOT Saturday 00:00) and blocks ticket purchases
  const fri2230=Date.parse('2026-10-31T03:30:00Z'); // Fri 2026-10-30 22:30 CDT
  Date.now=()=>fri2230;
  const friSnap=buildTownScheduleSnapshot(f.platform,f.account,fri2230);
  assert.equal(friSnap.daily.open,false);
  assert.equal(friSnap.daily.saturday,false);
  assert.equal(friSnap.daily.statusLabel,'Closed Fri 22:00 (reopens Sunday 00:00)');
  assert.match(friSnap.whatsNext,/Sun 00:00 Chicago: Daily Lottery opens|00:00 Chicago: Bounty hunts resume/);

  f.platform.bank.isMaintenance=()=>false;
  const dailyFriSeen:Array<{body:string;buttons:string[]}>=[];
  ActionFormData.prototype.show=async function(){
   dailyFriSeen.push({body:this.bodyText??'',buttons:(this.buttons||[]).map((b:any)=>b.text.split('\n')[0])});
   return {canceled:false,selection:this.buttons.length-1} as any;
  };
  await handleFinancialCommand(f.player as any,'!daily');
  assert.equal(dailyFriSeen[0].buttons.some(b=>b.includes('ticket')),false);
  assert.match(dailyFriSeen[0].body,/reopen Sunday 00:00/);
  f.platform.bank.isMaintenance=()=>true;
  Date.now=()=>T;

  // 3. !rules chat alias intercepts, retries UserBusy once, works outside 2048x2048/maintenance, visits all chapters + Back, and checks Add-ons & Packs
  const forms:Array<{title:string;body:string;buttons:string[];icons:string[]}>=[];
  let attempts=0;
  const chapterVisits:RulesChapterId[]=RULES_CHAPTERS.map(c=>c.id);
  let chapterIdx=0;
  let expectingChapter=false;
  let triedPrevious=false;
  ActionFormData.prototype.show=async function(){
   attempts++;
   if(attempts===1)return {canceled:true,cancelationReason:FormCancelationReason.UserBusy} as any;
   const btns=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
   forms.push({title:this.titleText??'',body:this.bodyText??'',buttons:btns,icons:(this.buttons||[]).map((b:any)=>b.icon)});
   if(this.titleText==='Rules Guide'){
    if(chapterIdx<chapterVisits.length){
     const targetLabel=RULES_CHAPTERS[chapterIdx++].label;
     expectingChapter=true;
     return {canceled:false,selection:btns.indexOf(targetLabel)} as any;
    }
    return {canceled:false,selection:btns.indexOf('Close')} as any;
   }
   if(expectingChapter){
    if(this.titleText==='Rules Guide · Voice chat (VCMC)'&&!triedPrevious&&btns.includes('Previous Page')){
     triedPrevious=true;
     return {canceled:false,selection:btns.indexOf('Previous Page')} as any;
    }
    if(btns.includes('Next Page'))return {canceled:false,selection:btns.indexOf('Next Page')} as any;
    expectingChapter=false;
    return {canceled:false,selection:btns.indexOf('Contents')} as any;
   }
   return {canceled:false,selection:btns.indexOf('Close')} as any;
  };
  const chatEv={sender:f.player,message:'!rules',cancel:false};
  sub(chatEv);
  assert.equal(chatEv.cancel,true);
  await new Promise(r=>setTimeout(r,30));
  assert.equal(chapterIdx,RULES_CHAPTERS.length);
  for(const ch of RULES_CHAPTERS){
   assert.ok(forms.some(x=>x.title===`Rules Guide · ${ch.label}`),`Missing chapter ${ch.label}`);
  }
  const chapterBody=(label:string)=>forms.filter(x=>x.title===`Rules Guide · ${label}`).map(x=>x.body).join('\n');
  assert.match(chapterBody('Getting started'),/First issue waits for an empty slot.*ask an operator to reissue it/);
  const firstContents=forms.find(x=>x.title==='Rules Guide')!;
  assert.deepEqual(firstContents.buttons.slice(0,2),['Getting started','Voice chat (VCMC)']);
  const voice=forms.filter(x=>x.title==='Rules Guide · Voice chat (VCMC)');
  assert.match(voice[0].body,/1 \/ 5/);
  assert.equal(voice[0].buttons.includes('Previous Page'),false);
  assert.match(voice[1].body,/2 \/ 5/);
  assert.match(voice[2].body,/1 \/ 5/);
  assert.equal(voice.at(-1)!.buttons.includes('Next Page'),false);
  // The arrow is the image beside the existing page label.
  for(const form of [voice[0],voice[1],voice.at(-1)!]){
   assert.ok(form.buttons.includes('Contents'));
   for(const label of form.buttons)assert.doesNotMatch(label,/[◀▶←→]/);
  }
  assert.deepEqual(voice[1].buttons,['Previous Page','Next Page','Contents']);
  assert.deepEqual(voice[1].icons,['textures/ui/arrow_left','textures/ui/arrow_right','textures/items/book_normal']);
  assert.match(voice.at(-1)!.body,/5 \/ 5/);
  assert.match(chapterBody('Voice chat (VCMC)'),/Server → Join a server/);
  for(const command of ['verify','menu','m','d','groups','groups-settings','book']){
   assert.ok(chapterBody('Voice chat (VCMC)').includes('/vcmc:'+command),command);
  }
  const combatPre=chapterBody('Combat & Colosseum');
  assert.match(combatPre,/The same opponent counts once every 30 minutes/);
  assert.match(combatPre,/Active mode \(Original\): bounty hunting & tracking pause 21:30–00:00 Chicago/);
  assert.match(combatPre,/existing contracts and cycles always keep their recorded Original/);
  assert.match(combatPre,/Colosseum Arena matches remain allowed at night/);
  assert.equal(combatPre.includes('21:45 Chicago combined warning'),false);
  const addons=chapterBody('Add-ons & Packs');
  assert.ok(addons);
  for(const required of [
   'Server Packs & Mechanics',
   'Central Bank & Player Economy: Bank, stalls, requests',
   'Land Claim: One solo base or two shared team bases, each up to 64 × 64 blocks.',
   'Gravestones: Hit/mine your own grave',
   'BedrockAdvancements: Milestones via Advancements book',
   'WorldBorder: Fixed 2048x2048 Overworld and 1024x1024 Nether',
   'VCMC Server: Proximity voice & groups',
   'Visual Packs: Clear Glass and Brewing Potion Guide.'
  ]){
   assert.ok(addons.includes(required),`Missing Add-ons & Packs line: ${required}`);
  }
  assert.doesNotMatch(addons, /Stalkers: Nighttime Overworld encounters/);
  assert.equal(SessionManager.isBusy(f.player as any),false);

  // 4. Hand item (economy:rules_guide) works outside card range & retries UserBusy via itemUse handler
  const { handleGameplayItemUse } = await import('../../src/gameplay/index.js');
  let handAttempts=0;
  ActionFormData.prototype.show=async function(){
   handAttempts++;
   if(handAttempts===1)return {canceled:true,cancelationReason:FormCancelationReason.UserBusy} as any;
   const btns=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
   if(this.titleText==='Rules Guide')return {canceled:false,selection:btns.indexOf('Close')} as any;
   return {canceled:true} as any;
  };
  const itemEv={source:f.player as any,itemStack:{typeId:'economy:rules_guide'},cancel:false};
  assert.equal(handleGameplayItemUse(itemEv,f.platform),true);
  assert.equal(itemEv.cancel,true);
  await new Promise(r=>setTimeout(r,20));
  assert.equal(handAttempts,2);
  assert.equal(SessionManager.isBusy(f.player as any),false);

  // 5. Out-of-range Server Card blocks cleanly; in-range renders live status & Calendar -> Full calendar -> Back -> Back -> Close
  let outOfRangeShown=false;
  ActionFormData.prototype.show=async()=>{outOfRangeShown=true;return {canceled:true} as any;};
  await openCardUI(f.player as any,f.platform);
  assert.equal(outOfRangeShown,false);
  assert.ok(f.player.messagesSent.some(m=>m.includes('Signal unreachable')));

  f.platform.bank.cardAllowed=()=>true;
  forms.length=0;
  let cardStep=0;
  ActionFormData.prototype.show=async function(){
   cardStep++;
   const btns=(this.buttons||[]).map((b:any)=>b.text.split('\n')[0]);
   forms.push({title:this.titleText??'',body:this.bodyText??'',buttons:btns});
   if(cardStep===1)return {canceled:false,selection:btns.indexOf('Calendar')} as any;
   if(cardStep===2)return {canceled:false,selection:btns.indexOf('Full calendar')} as any;
   if(cardStep===3)return {canceled:false,selection:btns.indexOf('Back')} as any;
   if(cardStep===4)return {canceled:false,selection:btns.indexOf('Back')} as any;
   return {canceled:false,selection:btns.indexOf('Close')} as any;
  };
  await openCardUI(f.player as any,f.platform);
  assert.match(forms[0].body,/Live Town Status \(Chicago\)/);
  assert.match(forms[0].body,/Daily Lottery:/);
  assert.match(forms[0].body,/Mega Lottery:/);
  assert.match(forms[0].body,/Crown Auction:/);
  assert.equal(forms[1].title,'Server Card · Calendar');
  assert.equal(forms[2].title,'Rules Guide · Full calendar');
  assert.equal(forms[3].title,'Server Card · Calendar');
  assert.equal(forms[4].title,'Server Card');
  assert.equal(SessionManager.isBusy(f.player as any),false);

  // 6. openRulesGuide safe closed return on invalid player
  assert.equal(await openRulesGuide({isValid:false} as any,f.platform),'closed');
 }finally{
  system.runTimeout=origTimeout;
  beforeSubs.length=subLenBefore;
  beforeItemSubs.length=itemSubLenBefore;
 }
});
