/**
 * Stock Bedrock Daily Lottery screens (chooser, Daily list, confirm, Draw results, My entries,
 * and How the draw works). These are pure spec builders: purchase validation, revalidation,
 * session guards and receipts stay in financial_gameplay.ts.
 */
import {chicagoTime} from './crown_auction_ui.js';
import {
 DAILY_DRAW_HOUR,
 DAILY_DRAW_MINUTE,
 DAILY_OFF_DAY_OF_WEEK,
 DAILY_PRIZE_CAP,
 DAILY_QUORUM_ACCOUNTS,
 DAILY_TICKET_PRICE,
 DAILY_TICKETS_PER_ACCOUNT_PER_DAY,
} from '../core/lottery_services.js';
import {
 LOTTERY_TIMEZONE,
 utcEpochToChicagoCivil,
} from '../core/lottery_schedule.js';
import {
 MEGA_DRAW_TARGET_HOUR,
 MEGA_DRAW_TARGET_MINUTE,
 MEGA_MAX_TICKETS_PER_ACCOUNT,
 MEGA_PRIZE_COINS,
 MEGA_QUORUM_ACCOUNTS,
 MEGA_TICKET_PRICE_COINS,
 SATURDAY_DAY_OF_WEEK,
 type MegaWeekPhase,
} from '../core/mega_lottery.js';
import {tone,truncate,type ConfirmSpec,type HeroSpec,type MenuButton,type MenuSpec} from './ui/menu.js';
const WEEKDAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'] as const;
const hhmm=(hour:number,minute:number)=>`${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}`;
const clock=(epoch:number)=>{const c=utcEpochToChicagoCivil(epoch);return `${hhmm(c.hour,c.minute)} Chicago`;};
const DAILY_DRAW_CLOCK=hhmm(DAILY_DRAW_HOUR,DAILY_DRAW_MINUTE);
const DAILY_OFF_DAY_NAME=WEEKDAYS[DAILY_OFF_DAY_OF_WEEK];
const DAILY_REOPEN_DAY_NAME=WEEKDAYS[(DAILY_OFF_DAY_OF_WEEK+1)%7];
const DAILY_LAST_DRAW_DAY_NAME=WEEKDAYS[(DAILY_OFF_DAY_OF_WEEK+6)%7];
const MEGA_DRAW_DAY_NAME=WEEKDAYS[SATURDAY_DAY_OF_WEEK];
const MEGA_DRAW_CLOCK=hhmm(MEGA_DRAW_TARGET_HOUR,MEGA_DRAW_TARGET_MINUTE);

export interface DailyLotteryView {
 pot:number;
 round:number;
 nextDraw:number;
 /** Entries in the current round. */
 entries:number;
 /** Tickets bought today (of 5). */
 bought:number;
 balance:number;
 /** Tickets the player may buy now (0 on Saturday, after 22:00, at the daily cap or without funds). */
 limit:number;
 saturday:boolean;
 eveningClosed?:boolean;
 fridayEvening?:boolean;
 /** Next eligible Saturday Mega draw epoch, when known. */
 nextMegaDraw?:number;
 /** DailyRound.lastDraw with the winner's display name. */
 last?:{winner:string;prize:number;timestamp:number};
 /** The stored Mega round, if any. */
 mega?:{
  roundId:string;
  status:string;
  phase?:MegaWeekPhase;
  myTickets:number;
  distinctBuyers?:number;
  missingCoins?:number;
  freeTreasuryCoins?:number;
  fundingCloseEpochMs?:number;
  winner?:string;
  drawnAtMs?:number;
 };
}
export type LotteryChoice=`tickets:${1|2|3|4|5}`|'results'|'mega'|'rules';
export const TICKET_PRICE=DAILY_TICKET_PRICE;
export const DAILY_TICKET_LIMIT=DAILY_TICKETS_PER_ACCOUNT_PER_DAY;

function reason(view:DailyLotteryView):string{
 return view.saturday?'Daily sales reopen Sunday. Saturday is the Mega draw.':view.eveningClosed?(view.fridayEvening?'Daily sales closed at 22:00 Chicago and reopen Sunday 00:00 (Saturday is the Mega draw).':'Daily sales closed 22:00–00:00 Chicago and reopen at midnight.'):view.bought>=DAILY_TICKET_LIMIT?'You have all five tickets for today.':
  view.limit<=0?`One ticket costs ${TICKET_PRICE} coins. Deposit diamonds at the bank.`:'Choose tickets below. Next screen confirms your total.';
}
function megaDetail(view:DailyLotteryView):string{
 const m=view.mega;
 if(!m)return 'No round open';
 if(m.phase==='OPEN'||(!m.phase&&m.status==='OPEN'))return m.myTickets?`${m.myTickets}/${MEGA_MAX_TICKETS_PER_ACCOUNT} entries · ${MEGA_PRIZE_COINS}c Sat`:`${MEGA_PRIZE_COINS} coins · Saturday ${MEGA_DRAW_CLOCK}`;
 if(m.phase==='SALES_CLOSED')return 'Sales closed · draw pending';
 if(m.phase==='DRAWN'||(!m.phase&&m.status==='DRAWN'))return m.winner?`Last · ${truncate(m.winner,18)} (${MEGA_PRIZE_COINS}c)`:'Drawn';
 if(m.phase==='CANCELLED'||(!m.phase&&m.status==='CANCELLED'))return 'Cancelled · refunded';
 if(m.phase==='AWAITING_FUNDING'){
  return (m.missingCoins??MEGA_PRIZE_COINS)>0
   ?`Needs ${m.missingCoins??MEGA_PRIZE_COINS}c/${MEGA_PRIZE_COINS}c by Sat 12:00`
   :`${MEGA_PRIZE_COINS}c backed · opening soon`;
 }
 if(m.phase==='MISSED_FUNDING_CUTOFF')return 'Skipped · missed Sat 12:00';
 return 'Sales closed';
}
/** Daily Lottery main screen: affordable ticket quantities (up to real limit), Last draw, Mega Lottery, How the draw works. */
export function dailyLotterySpec(view:DailyLotteryView):MenuSpec<LotteryChoice>{
 const maxCount=Math.min(DAILY_TICKET_LIMIT,Math.max(0,Math.floor(view.limit)));
 const counts=Array.from({length:maxCount},(_,i)=>(i+1) as 1|2|3|4|5);
 const tickets:MenuButton<LotteryChoice>[]=counts.map(n=>({id:`tickets:${n}` as const,label:`${n} ticket${n===1?'':'s'}`,
  detail:`${n*TICKET_PRICE} coins`,icon:'textures/items/map_empty'}));
 const buttons:MenuButton<LotteryChoice>[]=[...tickets,
  {id:'results',label:'Last draw',detail:view.last?`${truncate(view.last.winner,20)} · ${view.last.prize} coins`:'No draw yet',icon:'textures/items/map_filled'},
  {id:'mega',label:'Mega Lottery',detail:megaDetail(view),icon:'textures/items/diamond'},
  {id:'rules',label:'How the draw works',detail:'Schedule, caps & bank credit',icon:'textures/items/book_normal'}];
 return {area:'Daily Lottery',theme:'crown',exit:'close',
  body:[
   `${tone('value',`${view.pot} coins`)} in the draw`,
   `Next draw · ${chicagoTime(view.nextDraw)}`,
   `Your entries · ${view.entries} (Round ${view.round})`,
   `Bought today · ${view.bought}/${DAILY_TICKET_LIMIT} · Balance · ${view.balance} coins`,
   reason(view)
  ],buttons};
}
export function dailyConfirmFacts(view:DailyLotteryView,count:number):([string,string]|[string,string,boolean])[]{
 const cost=count*TICKET_PRICE;
 return [['Ticket cost',`${count} × ${TICKET_PRICE} coins = ${cost} coins`],['Current balance',`${view.balance} coins`],
  ['Your entries today',`${view.bought} → ${view.bought+count}`],['Balance after purchase',`${view.balance-cost} coins`,true]];
}
export function dailyConfirmHero(view:DailyLotteryView,count:number):Omit<HeroSpec,'primary'|'secondary'|'exit'>&{confirmLabel:string}{
 const cost=count*TICKET_PRICE;
 return {area:'Daily Lottery',screen:'Confirm Daily entries',theme:'crown',art:'textures/items/map_empty',
  summary:{caption:`Daily round ${view.round}`,headline:`${count} ticket${count===1?'':'s'}`,note:`${cost} coins · Draw ${clock(view.nextDraw)}`},
  facts:dailyConfirmFacts(view,count),confirmLabel:'Pay and enter'};
}
/** Stock Daily purchase confirmation showing quantity, cost, draw time, current balance, and balance after. */
export function dailyConfirmSpec(view:DailyLotteryView,count:number):ConfirmSpec{
 const cost=count*TICKET_PRICE;
 return {
  area:'Confirm Daily entries',screen:'',theme:'crown',
  lines:[
   `Round: ${view.round}`,
   `Draw: ${chicagoTime(view.nextDraw)}`,
   `Tickets: ${count}`,
   `Cost: ${cost} coins`,
   `Current balance: ${view.balance} coins`,
   `Your entries today: ${view.bought} → ${view.bought+count}`,
   `Balance after purchase: ${view.balance-cost} coins`,
   '',
   'Payment automatically registers your entries. No physical ticket or second enrollment is needed. Entries carry over until an eligible draw.'
  ],
  confirmLabel:'Pay and enter'
 };
}
/** Draw results: real last Daily & Mega outcomes, next eligible draws, and My entries sub-menu. */
export function lotteryResultsSpec(view:DailyLotteryView):MenuSpec<'entries'>{
 const m=view.mega,megaActive=m?.phase==='OPEN'||m?.phase==='SALES_CLOSED'||(!m?.phase&&(m?.status==='OPEN'||m?.status==='CLOSED_WAITING_DRAW')),megaTickets=megaActive?m!.myTickets:0;
 const lastDailyLine=view.last
  ?`Last Daily (Round ${Math.max(1,view.round-1)}): ${view.last.winner} won ${view.last.prize} coins (${chicagoTime(view.last.timestamp)})`
  :'Last Daily: No draw yet';
 const megaLine=m?.phase==='SALES_CLOSED'
  ?`Current Mega (${m.roundId}): Sales closed · draw pending Saturday ${MEGA_DRAW_CLOCK} Chicago`
  :m?.phase==='AWAITING_FUNDING'
   ?((m.missingCoins??MEGA_PRIZE_COINS)>0
    ?`Current Mega: Needs ${m.missingCoins??MEGA_PRIZE_COINS}c more (${MEGA_PRIZE_COINS}c backed prize) before Saturday 12:00 Chicago`
    :`Current Mega: ${MEGA_PRIZE_COINS}c backed prize ready · opening before Saturday 12:00 Chicago`)
   :m?.phase==='MISSED_FUNDING_CUTOFF'
    ?`Current Mega: Skipped this week (missed Saturday 12:00 Chicago ${MEGA_PRIZE_COINS}c funding cutoff)`
    :m?.phase==='DRAWN'||(!m?.phase&&m?.status==='DRAWN')
     ?(m.winner
      ?`Last Mega (${m.roundId}): ${m.winner} won ${MEGA_PRIZE_COINS} coins${m.drawnAtMs?` (${chicagoTime(m.drawnAtMs)})`:''}`
      :`Last Mega (${m.roundId}): Drawn (${MEGA_PRIZE_COINS}c paid)`)
     :m?.phase==='CANCELLED'||(!m?.phase&&m?.status==='CANCELLED')
      ?`Last Mega (${m.roundId}): Cancelled · tickets refunded`
      :m?.status==='OPEN'
       ?`Current Mega (${m.roundId}): Open · ${m.distinctBuyers??0}/${MEGA_QUORUM_ACCOUNTS} buyers`
       :'Last Mega: No round open';
 const nextMegaLine=`Next Mega draw: ${view.nextMegaDraw?chicagoTime(view.nextMegaDraw):`Saturday ${MEGA_DRAW_CLOCK} Chicago`}`;
 return {area:'Daily Lottery',screen:'Draw results',theme:'crown',exit:'back',
  body:[
   lastDailyLine,
   megaLine,
   `Next Daily draw: ${chicagoTime(view.nextDraw)}`,
   nextMegaLine,
   'Prizes and refunds credit automatically to your bank account, even while offline.'
  ],
  buttons:[{id:'entries',label:'My entries',detail:`Daily ${view.entries} · Mega ${megaTickets}/${MEGA_MAX_TICKETS_PER_ACCOUNT}`,icon:'textures/items/book_enchanted'}]};
}
/** My entries: current round, registered counts, per-round caps, and automatic bank credit. */
export function myEntriesSpec(view:DailyLotteryView):MenuSpec<never>{
 const m=view.mega,megaActive=m?.phase==='OPEN'||m?.phase==='SALES_CLOSED'||(!m?.phase&&(m?.status==='OPEN'||m?.status==='CLOSED_WAITING_DRAW')),mega=megaActive?m!.myTickets:0;
 return {area:'Daily Lottery',screen:'My entries',theme:'crown',exit:'back',
  body:[
   `Daily round ${view.round}: ${view.entries} registered ${view.entries===1?'entry':'entries'}`,
   `Daily cap: ${view.bought}/${DAILY_TICKET_LIMIT} bought today (max ${DAILY_TICKET_LIMIT} per Chicago day)`,
   `Mega${megaActive?` (${m!.roundId})`:''}: ${mega}/${MEGA_MAX_TICKETS_PER_ACCOUNT} entries (max ${MEGA_MAX_TICKETS_PER_ACCOUNT} per round)`,
   `Next Daily draw: ${chicagoTime(view.nextDraw)}`,
   'Prizes and refunds credit automatically to your bank account. Entries carry over until an eligible draw.'
  ],buttons:[]};
}
/** How the draw works: schedule, ticket limits, pot cap, quorum, carry-forward, and Mega comparison. */
export function dailyRulesSpec():MenuSpec<never>{
 return {area:'Daily Lottery',screen:'How the draw works',theme:'crown',exit:'back',
  body:[
   tone('value',`Schedule (${LOTTERY_TIMEZONE})`),
   `• Draws run at ${DAILY_DRAW_CLOCK} Chicago, ${DAILY_REOPEN_DAY_NAME}–${DAILY_LAST_DRAW_DAY_NAME}.`,
   `• ${DAILY_OFF_DAY_NAME} is an off-day: Daily sales close at ${DAILY_DRAW_CLOCK} (Fri ${DAILY_DRAW_CLOCK} reopens ${DAILY_REOPEN_DAY_NAME} 00:00; Sun–Thu ${DAILY_DRAW_CLOCK} reopens 00:00).`,
   '',
   tone('value','Tickets & Pot Cap'),
   `• ${TICKET_PRICE} coins per ticket · max ${DAILY_TICKET_LIMIT} per Chicago day.`,
   `• Live fees fund the Daily pot up to ${DAILY_PRIZE_CAP} coins (overflow and all ${DAILY_OFF_DAY_NAME} fees go to the Royal Treasury).`,
   '',
   tone('value','Quorum & Carry-Forward'),
   `• Needs at least ${DAILY_QUORUM_ACCOUNTS} distinct buyers and a funded pot (> 0 coins).`,
   `• If unmet at ${DAILY_DRAW_CLOCK}, entries carry forward to the next eligible draw.`,
   '• Prizes credit automatically to your bank account, even while offline.',
   '',
   tone('value',`Mega Comparison (${MEGA_DRAW_DAY_NAME})`),
   `• ${MEGA_TICKET_PRICE_COINS} coins/ticket · max ${MEGA_MAX_TICKETS_PER_ACCOUNT}/round · fixed ${MEGA_PRIZE_COINS}-coin prize at ${MEGA_DRAW_DAY_NAME} ${MEGA_DRAW_CLOCK} Chicago.`,
   `• Needs ${MEGA_PRIZE_COINS}c Royal Treasury reserve before ${MEGA_DRAW_DAY_NAME} 12:00 Chicago (skips week if missed).`,
   `• Needs ${MEGA_QUORUM_ACCOUNTS} distinct buyers · 100% refund if quorum fails (no carry-forward).`,
  ],buttons:[]};
}
