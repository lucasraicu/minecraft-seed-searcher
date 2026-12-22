// Agent E follow-up: lottery, Crown Auction and Colosseum custom screens, list facts and the
// Colosseum match clock. Rendering itself still needs the device checklist.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ActionFormData,MessageFormData,MockPlayer,ModalFormData,system} from './mock_minecraft.js';
import {buildConfirm,buildCustomConfirm,buildHeroConfirm,buildMenu,FACT_TAG,FOOTER_TAG,markedTitle,modalTitle,parseMarkedTitle} from '../../src/gameplay/ui/menu.js';
import {dailyConfirmFacts,dailyConfirmHero,dailyConfirmSpec,dailyLotterySpec,dailyRulesSpec,lotteryResultsSpec,myEntriesSpec,type DailyLotteryView} from '../../src/gameplay/lottery_ui.js';
import {DAILY_DRAW_HOUR,DAILY_DRAW_MINUTE,DAILY_OFF_DAY_OF_WEEK,DAILY_PRIZE_CAP,DAILY_QUORUM_ACCOUNTS,DAILY_TICKET_PRICE,DAILY_TICKETS_PER_ACCOUNT_PER_DAY} from '../../src/core/lottery_services.js';
import {LOTTERY_TIMEZONE} from '../../src/core/lottery_schedule.js';
import {MEGA_DRAW_TARGET_HOUR,MEGA_DRAW_TARGET_MINUTE,MEGA_MAX_TICKETS_PER_ACCOUNT,MEGA_PRIZE_COINS,MEGA_QUORUM_ACCOUNTS,MEGA_TICKET_PRICE_COINS} from '../../src/core/mega_lottery.js';
import {openCrownAuctionMenu,type CrownAuctionMenuPort,type CrownMenuSnapshot} from '../../src/gameplay/crown_auction_ui.js';
import {busySpec,lobbySpec,openArenaModes,type ArenaLobbyInfo} from '../../src/gameplay/arena_modes_ui.js';
import {MatchTimerHud,formatClock,liveMatchTimeLeftMs,matchTimeLeftMs,matchTimerText,setMatchClockSource} from '../../src/gameplay/colosseum_timer.js';
import {canTakeHud,hudNoticeOwner,showScreenNotice,releaseHudNotice,ECONOMY_HUD_SOURCE} from '../../src/runtime/hud_notice.js';
import {SessionManager} from '../../src/gameplay/validation.js';

const T=Date.UTC(2026,11,2,20,0);// 14:00 Chicago
const view:DailyLotteryView={pot:85,round:14,nextDraw:Date.UTC(2026,11,3,4,0),entries:2,bought:2,balance:148,limit:3,saturday:false,
 nextMegaDraw:Date.UTC(2026,11,6,4,0),last:{winner:'Rowan',prize:85,timestamp:Date.UTC(2026,11,2,4,0)},mega:{roundId:'mega_2026-11-28',status:'DRAWN',myTickets:0,winner:'Briar',drawnAtMs:Date.UTC(2026,11,29,4,0)}};
const texts=(form:any)=>form.buttons.map((b:any)=>b.text) as string[];

test('lottery: approved confirm shows quantity, cost, draw time and balance after with distinct Pay vs Cancel',()=>{
 assert.deepEqual(dailyConfirmFacts(view,2),[['Ticket cost','2 × 5 coins = 10 coins'],['Current balance','148 coins'],['Your entries today','2 → 4'],['Balance after purchase','138 coins',true]]);
 const spec=dailyConfirmHero(view,2);
 assert.deepEqual(spec.summary,{caption:'Daily round 14',headline:'2 tickets',note:'10 coins · Draw 22:00 Chicago'});
 assert.equal(spec.art,'textures/items/map_empty');assert.equal(spec.theme,'crown');
 const {form,confirmIndex}=buildHeroConfirm(spec),f=form as any;
 assert.ok(form instanceof MessageFormData);
 assert.equal(parseMarkedTitle(f.titleText),undefined);
 assert.equal(f.titleText,'Daily Lottery · Confirm Daily e…');
 assert.equal(confirmIndex,0);assert.equal(f.btn1,'Pay and enter');assert.equal(f.btn2,'Cancel');
 for(const line of [
  'Daily Lottery · Confirm Daily entries','Daily round 14','§e2 tickets§r','10 coins · Draw 22:00 Chicago',
  'Ticket cost: 2 × 5 coins = 10 coins','Current balance: 148 coins','Your entries today: 2 → 4','Balance after purchase: §e138 coins§r',
 ])assert.ok(f.bodyText.includes(line),`missing ${line}`);
 const stockConfirm=buildConfirm(dailyConfirmSpec(view,2)) as any;
 assert.equal(stockConfirm.titleText,'Confirm Daily entries');
 assert.equal(stockConfirm.btn1,'Pay and enter');assert.equal(stockConfirm.btn2,'Cancel');
 assert.match(stockConfirm.bodyText,/Tickets: 2/);assert.match(stockConfirm.bodyText,/Cost: 10 coins/);
 assert.match(stockConfirm.bodyText,/Balance after purchase: 138 coins/);
});

test('lottery: stock list, results, entries and rules use real round data in approved order',()=>{
 const list=buildMenu(dailyLotterySpec(view)),gf=list.form as any;
 assert.equal(parseMarkedTitle(gf.titleText),undefined);
 assert.equal(gf.titleText,'Daily Lottery');
 assert.deepEqual(list.ids,['tickets:1','tickets:2','tickets:3','results','mega','rules','exit']);
 assert.match(texts(gf)[3],/Last draw\n§7Rowan · 85 coins/);
 assert.equal(texts(gf).at(-1),'Close');
 assert.equal(gf.buttons[0].icon,'textures/items/map_empty');
 assert.ok(gf.buttons.every((b:any)=>b.text!==''&&typeof b.icon==='string'&&b.icon.startsWith('textures/')));
 assert.match(gf.bodyText,/85 coins§r in the draw/);
 assert.match(gf.bodyText,/Bought today · 2\/5 · Balance · 148 coins/);
 assert.equal(dailyLotterySpec({...view,limit:5}).buttons.filter(b=>b.id.startsWith('tickets:')).length,5,'preserves valid 4/5 ticket options');
 assert.equal(dailyLotterySpec({...view,limit:1}).buttons.filter(b=>b.id.startsWith('tickets:')).length,1,'only affordable ticket cards');
 assert.equal(dailyLotterySpec({...view,limit:0,saturday:true}).buttons.filter(b=>b.id.startsWith('tickets:')).length,0,'no phantom buy buttons');
 const results=lotteryResultsSpec(view),builtResults=buildMenu(results),rf=builtResults.form as any;
 assert.deepEqual(builtResults.ids,['entries','exit']);assert.equal(texts(rf).at(-1),'Back');
 assert.match(rf.bodyText,/Rowan won 85 coins/);assert.match(rf.bodyText,/Briar won 200 coins/);
 assert.match(rf.bodyText,/Next Daily draw:/);assert.match(rf.bodyText,/Next Mega draw:/);
 assert.doesNotMatch(rf.bodyText,/Auction winnings/);
 const none=buildMenu(lotteryResultsSpec({...view,last:undefined,mega:undefined})).form as any;
 assert.match(none.bodyText,/Last Daily: No draw yet/);assert.match(none.bodyText,/Last Mega: No round open/);
 const builtEntries=buildMenu(myEntriesSpec(view)),ef=builtEntries.form as any;
 assert.deepEqual(builtEntries.ids,['exit']);assert.equal(texts(ef)[0],'Back');
 assert.match(ef.bodyText,/Daily round 14: 2 registered entries/);
 assert.match(ef.bodyText,/Daily cap: 2\/5/);
 assert.match(ef.bodyText,/Mega: 0\/3 entries/);
 assert.match(ef.bodyText,/credit automatically/);
 const builtRules=buildMenu(dailyRulesSpec()),rulesForm=builtRules.form as any;
 assert.deepEqual(builtRules.ids,['exit']);
 assert.deepEqual(texts(rulesForm),['Back']);
 assert.equal(rulesForm.titleText,'Daily Lottery · How the draw wo…');
 assert.match(rulesForm.bodyText,/Daily Lottery · How the draw works/);
 assert.ok(rulesForm.bodyText.includes(`Schedule (${LOTTERY_TIMEZONE})`));
 const dailyClock=`${String(DAILY_DRAW_HOUR).padStart(2,'0')}:${String(DAILY_DRAW_MINUTE).padStart(2,'0')}`;
 const megaClock=`${String(MEGA_DRAW_TARGET_HOUR).padStart(2,'0')}:${String(MEGA_DRAW_TARGET_MINUTE).padStart(2,'0')}`;
 const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
 assert.ok(rulesForm.bodyText.includes(`Draws run at ${dailyClock} Chicago, ${weekdays[(DAILY_OFF_DAY_OF_WEEK+1)%7]}–${weekdays[(DAILY_OFF_DAY_OF_WEEK+6)%7]}.`));
 assert.ok(rulesForm.bodyText.includes(`${weekdays[DAILY_OFF_DAY_OF_WEEK]} is an off-day`));
 assert.ok(rulesForm.bodyText.includes(`${DAILY_TICKET_PRICE} coins per ticket · max ${DAILY_TICKETS_PER_ACCOUNT_PER_DAY} per Chicago day.`));
 assert.ok(rulesForm.bodyText.includes(`up to ${DAILY_PRIZE_CAP} coins`));
 assert.ok(rulesForm.bodyText.includes(`at least ${DAILY_QUORUM_ACCOUNTS} distinct buyers`));
 assert.ok(rulesForm.bodyText.includes('carry forward'));
 assert.ok(rulesForm.bodyText.includes(`${MEGA_TICKET_PRICE_COINS} coins/ticket · max ${MEGA_MAX_TICKETS_PER_ACCOUNT}/round · fixed ${MEGA_PRIZE_COINS}-coin prize at Saturday ${megaClock} Chicago.`));
 assert.ok(rulesForm.bodyText.includes(`Needs ${MEGA_QUORUM_ACCOUNTS} distinct buyers · 100% refund`));
});

test('lottery and Mega confirm titles map to the Crown & Lottery header, stock text unchanged',()=>{
 const daily=buildCustomConfirm({area:'Confirm Daily entries',screen:'',theme:'crown',lines:['x'],confirmLabel:'Pay and enter'}),df=daily.form as any;
 assert.equal(parseMarkedTitle(df.titleText),undefined);
 assert.equal(df.titleText,'Confirm Daily entries');
 assert.equal(df.bodyText,'x');
 assert.equal(daily.confirmIndex,0);assert.equal(df.btn1,'Pay and enter');assert.equal(df.btn2,'Cancel');
 assert.equal(modalTitle('Confirm Daily entries','Daily Lottery','Confirm Daily entries','crown',true),'Confirm Daily entries');
 assert.equal(parseMarkedTitle(markedTitle('confirm','Confirm Daily entries','','crown'))?.area,'crown');
 const megaSource=readFileSync('src/gameplay/combat_ui.ts','utf8');
 const lotterySource=readFileSync('src/gameplay/lottery_ui.ts','utf8');
 assert.ok(/area:\s*'Confirm Daily entries',\s*screen:\s*'',\s*theme:\s*'crown'/.test(lotterySource),'Confirm Daily entries');
 assert.ok(/area:\s*"Confirm Mega entries",\s*screen:\s*"",\s*theme:\s*"crown"/.test(megaSource),'Confirm Mega entries');
});

const snapshot:CrownMenuSnapshot={activated:true,availableCoins:148,maxBidCoins:148,nextBidSequence:1,claims:[],peek:{auctionId:'a9',unlocked:false},
 auction:{id:'a9',day:9,revision:3,currentBid:64,highBidderName:'QuarryFox',ownBidCoins:0,closesAt:Date.UTC(2026,11,3,4,0),settlesAt:Date.UTC(2026,11,3,4,5),status:'OPEN'}};
test('auction: stock lot shows actual bid and close, and Cancel on the exact review leaves funds untouched',async()=>{
 const originals=[ActionFormData.prototype.show,ModalFormData.prototype.show,MessageFormData.prototype.show] as const;
 let now=T,listing=snapshot,bids=0;
 const listed:{title:string;body:string;buttons:string[]}[]=[];
 const reviews:{body:string;confirm:string;cancel:string}[]=[];
 const port:CrownAuctionMenuPort={
  account:()=> 'crown-review-owner',access:()=>({allowed:true}),snapshot:()=>listing,now:()=>now,
  bid:()=>{bids++;return {ok:true,message:'Bid saved'};},claim:()=>({ok:false,message:'No claim'}),
 };
 ActionFormData.prototype.show=async function(this:any){
  const buttons=texts(this);
  listed.push({title:this.titleText,body:this.bodyText,buttons});
  const index=buttons.findIndex(label=>label.startsWith('Review a bid'));
  return {canceled:false,selection:index>=0?index:buttons.indexOf('Close')};
 };
 ModalFormData.prototype.show=async()=>({canceled:false,formValues:['70']});
 MessageFormData.prototype.show=async function(this:any){
  reviews.push({body:this.bodyText,confirm:this.btn1,cancel:this.btn2});
  return {canceled:false,selection:1};
 };
 try{
  const player=new MockPlayer('crown-review-owner','Rowan') as any;
  await openCrownAuctionMenu(player,port);
  assert.equal(listed[0].title,'Daily Crown Auction');
  assert.equal(parseMarkedTitle(listed[0].title),undefined);
  assert.match(listed[0].body,/Day 9/);
  assert.match(listed[0].body,/Leader · QuarryFox · 64 coins/);
  assert.match(listed[0].body,/Next valid bid: \d+ coins/);
  assert.match(listed[0].body,/Bidding closes: 2026-12-02 22:00 Chicago/);
  assert.match(listed[0].body,/Your held funds: 0 coins · Available: 148 coins/);
  assert.equal(reviews.length,1);
  assert.match(reviews[0].body,/Your total bid: 70 coins/);
  assert.match(reviews[0].body,/Additional coins held: 70\b/);
  assert.match(reviews[0].body,/Available after bid: 78 coins/);
  assert.match(reviews[0].body,/Outbid funds are returned to your account/);
  assert.deepEqual([reviews[0].confirm,reviews[0].cancel],['Confirm bid','Cancel']);
  now=snapshot.auction!.closesAt;
  await openCrownAuctionMenu(player,port);
  assert.ok(listed.at(-1)!.buttons.some(label=>label.startsWith('Refresh status')));
  assert.match(listed.at(-1)!.body,/Bidding is closed; awaiting settlement/);
  listing={...snapshot,auction:null};
  await openCrownAuctionMenu(player,port);
  assert.match(listed.at(-1)!.body,/No lot has been announced today/);
  assert.equal(reviews.length,1);
  assert.equal(bids,0);
 }finally{
  [ActionFormData.prototype.show,ModalFormData.prototype.show,MessageFormData.prototype.show]=originals;
 }
});

test('colosseum lobby: one Join row with live host rating, stake, roster and countdown',()=>{
 const lobby:ArenaLobbyInfo={kind:'RANKED',mode:'1v1',stake:10,hostName:'Rowan',hostElo:1040,joined:1,needed:2,secondsLeft:42,member:false};
 const spec=lobbySpec(lobby),{form,ids}=buildMenu(spec,true),f=form as any;
 assert.equal(parseMarkedTitle(f.titleText),undefined);
 assert.equal(f.titleText,'Colosseum · Open lobby');
 assert.equal(spec.summary?.caption,'Lobby closes in');
 assert.equal(spec.summary?.headline,'0:42');
 assert.match(spec.summary!.note!,/Rowan \(1040 Elo\)/);
 assert.deepEqual(spec.facts,[['Format','Ranked 1v1'],['Host','Rowan (1040 Elo)'],['Roster','1 of 2 joined'],['Stake · payout','10c stake · 20c pot · 1c/player fee (in pot) · 18c payout']]);
 assert.ok(!spec.facts!.some(([k])=>/Time left/.test(k)));
 assert.deepEqual(ids,['join','exit']);
 assert.deepEqual(texts(f),['Join current match\n§7Ranked 1v1 · 10 coin stake§r','Close']);
 assert.equal(f.buttons[0].icon,'textures/items/gold_sword');
 assert.ok(!texts(f).some(t=>t.includes(FACT_TAG)||t.includes(FOOTER_TAG)));
 assert.match(f.bodyText,/Lobby closes in 0:42/);
 assert.match(f.bodyText,/Host: Rowan \(1040 Elo\) · 1 of 2 joined/);
 assert.match(f.bodyText,/Stake · payout: 10c stake · 20c pot · 1c\/player fee/);
 assert.deepEqual(lobbySpec({...lobby,member:true}).buttons.map(b=>b.id),['leave']);
 const stock=buildMenu(spec);assert.ok(!texts(stock.form).some(t=>t.includes(FACT_TAG)),'stock forms never carry fact rows');
 assert.match((stock.form as any).bodyText,/Lobby closes in 0:42/);
 const ffa=lobbySpec({...lobby,kind:'FFA',mode:'ffa',stake:null,needed:8});assert.deepEqual(ffa.facts!.find(([label])=>label==='Stake · payout'),['Stake · payout','None · free']);
});

test('colosseum busy: Match in progress with time left and the timeout-draw rule',()=>{
 const spec=busySpec({label:'Casual 2v2',sides:[['Rowan','Briar'],['QuarryFox','NorthFern']],timeLeftMs:161000});
 assert.equal(spec.screen,'Match in progress');assert.deepEqual(spec.summary!.headline,'2:41 left');
 assert.match(spec.summary!.note!,/timeout at 5 minutes \(5:00\) is a draw\. This is free practice\./);
 assert.deepEqual(spec.facts,[['Format','Casual 2v2'],['Team 1','Rowan · Briar'],['Team 2','QuarryFox · NorthFern'],['Time left','2:41']]);
 assert.match(spec.body!.join('\n'),/Time left: 2:41/);
 const unknown=busySpec({label:'FFA Practice',sides:[['A'],['B'],['C']]});
 assert.equal(unknown.summary!.headline,'Fight running');assert.deepEqual(unknown.facts!.map(f=>f[0]),['Format','Fighter 1','Fighter 2','Fighter 3']);
});

function chooser(pick:(labels:string[])=>number){
 return async function(this:ActionFormData){const labels=this.buttons.map(b=>b.text.split('\n')[0]);return {canceled:false,selection:pick(labels)};};
}
test('attendant: busy arena shows only the match; an open lobby offers only Join; a free arena lets you host',async()=>{
 const action=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show,seen:string[][]=[];let ranked:any[]=[],practice:string[]=[],leaves=0,hosted=0;
 const reviews:{title:string;primary:string;cancel:string}[]=[];
 let accepted=false;
 const base={valid:()=>true,practiceAvailable:()=>true,ranked:async()=>{hosted++;},joinPractice:(f:string)=>{practice.push(f);},leavePractice:()=>{leaves++;},
  joinRanked:async(mode:string,stake:number)=>{ranked.push([mode,stake]);}};
 try{
  MessageFormData.prototype.show=async function(this:any){
   reviews.push({title:this.titleText,primary:this.btn1,cancel:this.btn2});
   return {canceled:false,selection:accepted?0:1};
  };
  let busyPickStep=0;
  ActionFormData.prototype.show=chooser(labels=>{
   seen.push(labels);
   if(!accepted){busyPickStep++;return busyPickStep===1?labels.indexOf('Leave practice or queue'):labels.indexOf('Close');}
   return labels.indexOf('Leave practice or queue');
  });
  const busy={...base,busy:()=>({label:'Casual 1v1',kind:'CASUAL' as const,sides:[['A'],['B']],timeLeftMs:60000,canLeave:true}),lobby:()=>{throw Error('busy wins');}};
  await openArenaModes(new MockPlayer('arena_busy','A') as any,busy);
  assert.equal(busyPickStep,2);
  assert.deepEqual(seen.at(-1),['Leave practice or queue','Close']);assert.equal(leaves,0);
  accepted=true;
  await openArenaModes(new MockPlayer('arena_busy','A') as any,busy);
  assert.equal(leaves,1);
  ActionFormData.prototype.show=chooser(labels=>{seen.push(labels);return labels.indexOf('Join current match');});
  await openArenaModes(new MockPlayer('arena_lobby','B') as any,{...base,viewer:{balance:100,elo:1000},busy:()=>undefined,lobby:()=>({kind:'RANKED',mode:'2v2',stake:25,hostName:'Rowan',joined:3,needed:4,secondsLeft:12,member:false})});
  assert.deepEqual(seen.at(-1),['Join current match','Close'],'no option to start a different match');assert.deepEqual(ranked,[['2v2',25]]);
  assert.equal(reviews.filter(r=>r.title==='Colosseum · Confirm Ranked 2v2').length,1,'joining ranked uses one confirmation');
  assert.deepEqual(reviews.at(-1),{title:'Colosseum · Confirm Ranked 2v2',primary:'Stake 25c & join 2v2',cancel:'Cancel'});
  await openArenaModes(new MockPlayer('arena_ffa','C') as any,{...base,busy:()=>undefined,lobby:()=>({kind:'FFA',mode:'ffa',stake:null,hostName:'Rowan',joined:1,needed:8,secondsLeft:50,member:false})});
  assert.deepEqual(practice,['ffa']);
  ActionFormData.prototype.show=chooser(labels=>{seen.push(labels);return labels.indexOf('Ranked 1v1 / 2v2');});
  await openArenaModes(new MockPlayer('arena_free','D') as any,{...base,busy:()=>undefined,lobby:()=>undefined});
  assert.equal(hosted,1);assert.ok(seen.at(-1)!.includes('Casual 1v1'));
  for(const id of ['arena_busy','arena_lobby','arena_ffa','arena_free'])assert.equal(SessionManager.isBusy({id} as any),false);
 }finally{ActionFormData.prototype.show=action;MessageFormData.prototype.show=confirm;}
});

test('match clock: formatting, ACTIVE only, the live source, and the 5-minute rule unchanged',()=>{
 assert.deepEqual([formatClock(300000),formatClock(161000),formatClock(160001),formatClock(999),formatClock(0),formatClock(-5)],['5:00','2:41','2:41','0:01','0:00','0:00']);
 assert.equal(matchTimerText(61000),'Colosseum · 1:01 left');
 const active={state:'ACTIVE' as const,combatStartedAt:T,createdAt:T-30000};
 assert.equal(matchTimeLeftMs(active,T+139000),161000);assert.equal(matchTimeLeftMs(active,T+400000),0);
 assert.equal(matchTimeLeftMs({...active,state:'STAGING'},T),undefined);assert.equal(matchTimeLeftMs({...active,state:'GG'},T),undefined);
 setMatchClockSource(id=>id==='m1'?active:undefined);
 try{assert.equal(liveMatchTimeLeftMs('m1',T+1000),299000);assert.equal(liveMatchTimeLeftMs('other',T),undefined);
  setMatchClockSource(()=>{throw Error('runtime down');});assert.equal(liveMatchTimeLeftMs('m1',T),undefined);}
 finally{setMatchClockSource(undefined);}
 const source=readFileSync('src/core/colosseum_engine.ts','utf8');assert.match(source,/MAX_MATCH_DURATION_MS = 300_000/);
});

test('match clock HUD: starts for fighters, refreshes, yields to higher-priority notices and clears when the match ends',()=>{
 const bars=new Map<string,string[]>();
 const fighter=(id:string)=>({id,isValid:true,onScreenDisplay:{setActionBar:(t:string)=>{(bars.get(id)??bars.set(id,[]).get(id)!).push(t);}}});
 const a=fighter('hud_a'),b=fighter('hud_b'),hud=new MatchTimerHud(),match={state:'ACTIVE' as const,combatStartedAt:T,createdAt:T};
 const tick=system.currentTick;
 try{
  hud.update([{player:a,match},{player:b,match}],T+1000);
  assert.deepEqual([bars.get('hud_a'),bars.get('hud_b')],[['Colosseum · 4:59 left'],['Colosseum · 4:59 left']]);assert.equal(hud.active,2);
  assert.deepEqual(hudNoticeOwner('hud_a'),{priority:'direction',source:ECONOMY_HUD_SOURCE});
  // A critical notice owns b's bar: the clock does not overwrite it, and does not clear it later.
  assert.equal(showScreenNotice(b as any,'Arena countdown',40,{priority:'critical'}),true);
  hud.update([{player:a,match},{player:b,match}],T+2000);
  assert.equal(bars.get('hud_a')!.at(-1),'Colosseum · 4:58 left');assert.equal(bars.get('hud_b')!.at(-1),'Arena countdown');
  // The match ends: a's clock is cleared; b's critical notice is left alone.
  hud.update([],T+3000);assert.equal(bars.get('hud_a')!.at(-1),'');assert.equal(bars.get('hud_b')!.at(-1),'Arena countdown');
  assert.equal(hud.active,0);assert.equal(canTakeHud('hud_a','event'),true);
  hud.update([{player:a,match:{...match,state:'GG' as const}}],T+4000);assert.equal(bars.get('hud_a')!.at(-1),'','a finished match never restarts the clock');
 }finally{releaseHudNotice('hud_b',ECONOMY_HUD_SOURCE);(system as any).currentTick=tick;}
});

test('colosseum stock MessageForm confirm: Cancel restores parent and native X exits cleanly with no state changes',async()=>{
 const action=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;
 let rankedJoins=0,practiceJoins=0,leaves=0;
 const base={
  valid:()=>true,
  practiceAvailable:()=>true,
  ranked:async()=>{},
  joinRanked:async()=>{rankedJoins++;},
  joinPractice:()=>{practiceJoins++;},
  leavePractice:()=>{leaves++;},
  viewer:{balance:100,elo:1000},
 };
 try{
  // 1. Ranked open-lobby stock MessageForm: Cancel restores Open lobby; X exits immediately
  const lobbyScreens:string[]=[];
  const rankedForms:{title:string;body:string;btn1:string;btn2:string}[]=[];
  let lobbyStep=0;
  ActionFormData.prototype.show=chooser(labels=>{
   lobbyStep++;
   lobbyScreens.push(labels.join('|'));
   return lobbyStep===1?labels.indexOf('Join current match'):labels.indexOf('Close');
  });
  MessageFormData.prototype.show=async function(this:any){
   rankedForms.push({title:this.titleText,body:this.bodyText,btn1:this.btn1,btn2:this.btn2});
   return {canceled:false,selection:1};
  };
  const rankedLobbyOpts={...base,busy:()=>undefined,lobby:()=>({kind:'RANKED' as const,mode:'2v2' as const,stake:25,hostName:'Rowan',joined:3,needed:4,secondsLeft:12,member:false})};
  await openArenaModes(new MockPlayer('b_ranked_cancel','B') as any,rankedLobbyOpts);
  assert.equal(lobbyStep,2);
  assert.equal(rankedForms.length,1);
  assert.equal(rankedForms[0].title,'Colosseum · Confirm Ranked 2v2');
  assert.equal(rankedForms[0].btn1,'Stake 25c & join 2v2');
  assert.equal(rankedForms[0].btn2,'Cancel');
  assert.match(rankedForms[0].body,/Available balance: 100 coins/);

  let closedLobbySteps=0;
  ActionFormData.prototype.show=chooser(labels=>{closedLobbySteps++;return labels.indexOf('Join current match');});
  MessageFormData.prototype.show=async()=>({canceled:true,cancelationReason:'UserClosed'});
  await openArenaModes(new MockPlayer('b_ranked_x','B') as any,rankedLobbyOpts);
  assert.equal(closedLobbySteps,1);

  // 2. Representative leave/practice path (busy leave + FFA practice): Cancel restores parent; X exits immediately
  const leaveForms:{title:string;btn1:string;btn2:string}[]=[];
  let leaveStep=0;
  ActionFormData.prototype.show=chooser(labels=>{
   leaveStep++;
   return leaveStep===1?labels.indexOf('Leave practice or queue'):labels.indexOf('Close');
  });
  MessageFormData.prototype.show=async function(this:any){
   leaveForms.push({title:this.titleText,btn1:this.btn1,btn2:this.btn2});
   return {canceled:false,selection:1};
  };
  const busyOpts={...base,busy:()=>({label:'Casual 1v1',kind:'CASUAL' as const,sides:[['A'],['B']],timeLeftMs:60000,canLeave:true})};
  await openArenaModes(new MockPlayer('b_leave_cancel','B') as any,busyOpts);
  assert.equal(leaveStep,2);
  assert.deepEqual(leaveForms,[{title:'Colosseum · Leave practice?',btn1:'Leave practice',btn2:'Cancel'}]);

  let ffaStep=0;
  const ffaForms:{title:string;btn1:string;btn2:string}[]=[];
  ActionFormData.prototype.show=chooser(labels=>{
   ffaStep++;
   return ffaStep===1?labels.indexOf('Join FFA Practice'):labels.indexOf('Close');
  });
  MessageFormData.prototype.show=async function(this:any){
   ffaForms.push({title:this.titleText,btn1:this.btn1,btn2:this.btn2});
   return {canceled:false,selection:1};
  };
  await openArenaModes(new MockPlayer('b_ffa_cancel','B') as any,{...base,busy:()=>undefined,lobby:()=>undefined});
  assert.equal(ffaStep,2);
  assert.deepEqual(ffaForms,[{title:'Join FFA Practice?',btn1:'Join Practice',btn2:'Cancel'}]);

  let closedPracticeSteps=0;
  ActionFormData.prototype.show=chooser(labels=>{closedPracticeSteps++;return labels.indexOf('Join FFA Practice');});
  MessageFormData.prototype.show=async()=>({canceled:true,cancelationReason:'UserClosed'});
  await openArenaModes(new MockPlayer('b_ffa_x','B') as any,{...base,busy:()=>undefined,lobby:()=>undefined});
  assert.equal(closedPracticeSteps,1);
  assert.equal(rankedJoins,0);
  assert.equal(practiceJoins,0);
  assert.equal(leaves,0);
  for(const id of ['b_ranked_cancel','b_ranked_x','b_leave_cancel','b_ffa_cancel','b_ffa_x'])assert.equal(SessionManager.isBusy({id} as any),false);
 }finally{ActionFormData.prototype.show=action;MessageFormData.prototype.show=confirm;}
});
