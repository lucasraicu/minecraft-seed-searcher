import {recordWeeklyFee} from './weekly_fees.js';
import { FinancialGateway, type FinancialDraft, ROYAL_FREE_HOLD } from './financial_gateway.js';
import { checkedCoins } from './financial_state.js';
import { utcEpochToChicagoCivil, chicagoCivilToUtcEpoch, civilToDays, daysToCivil, dayOfWeek } from './lottery_schedule.js';
import { computeMegaRoundSchedule, openMegaRound, purchaseMegaTickets,
  evaluateMegaDraw, type MegaRoundState } from './mega_lottery.js';

export const DAILY_TICKET_PRICE=5;
export const DAILY_TICKETS_PER_ACCOUNT_PER_DAY=5;
export const DAILY_PRIZE_CAP=100;
const DAILY='lottery:daily',MEGA='lottery:mega';
interface Entry { accountId:string; tickets:number; }
export interface DailyRound { round:number; nextDraw:number; tickets:Entry[]; lastDraw?:{winner:string;prize:number;timestamp:number}; }
export interface RewardNotice { id:string; kind:'DAILY'|'MEGA'|'MEGA_CANCELLED'|'BOUNTY'|'ASCENSION'|'RAMPAGE';
  accountId?:string; targetId?:string; amount:number; paidCoins:number; pendingCoins:number; timestamp:number; }

export function nextDailyDraw(now:number,exclusive=false):number {
  const civil=utcEpochToChicagoCivil(now);let days=civilToDays(civil.year,civil.month,civil.day);
  for(let attempt=0;attempt<8;attempt++,days++) {
    const date=daysToCivil(days);if(dayOfWeek(date.year,date.month,date.day)===6)continue;
    const draw=chicagoCivilToUtcEpoch(date.year,date.month,date.day,22,0).epochMs;
    if(exclusive?draw>now:draw>=now)return draw;
  }
  throw new Error('No eligible Daily date');
}
export function queueRewardNotice(draft:FinancialDraft,notice:RewardNotice):void {
  const key=`notice:${notice.id}`;
  if(draft.hold(key))throw new Error('Duplicate reward notice');
  const count=[...draft.holds.values()].filter(h=>h.holdId.startsWith('notice:')).length;
  if(count>=1024)throw new Error('Reward notice queue full');
  draft.state(key,notice);
  if(notice.accountId&&notice.kind!=='RAMPAGE'){
    const inboxKey=`reward:inbox:${notice.accountId}`;
    const inbox=draft.data<{notices:RewardNotice[];olderCount:number;olderCoins:number}>(inboxKey)??{notices:[],olderCount:0,olderCoins:0};
    if(!Array.isArray(inbox.notices)||inbox.notices.length>20)throw new Error('Invalid reward inbox');
    inbox.notices.push(notice);
    while(inbox.notices.length>20){const old=inbox.notices.shift()!;inbox.olderCount++;inbox.olderCoins+=old.amount;}
    draft.state(inboxKey,inbox);
  }
}
function validateDaily(value:DailyRound):DailyRound {
  if(!value||!Number.isSafeInteger(value.round)||value.round<1||!Number.isSafeInteger(value.nextDraw)||value.nextDraw<1||
    !Array.isArray(value.tickets)||value.tickets.length>256||new Set(value.tickets.map(e=>e.accountId)).size!==value.tickets.length||
    value.tickets.some(e=>typeof e.accountId!=='string'||!e.accountId||!Number.isSafeInteger(e.tickets)||e.tickets<1))throw new Error('Corrupt Daily round');
  return value;
}
function randomIndex(total:number,rng:()=>number):number {
  checkedCoins(total,'ticket population');if(!total||total>1000000)throw new Error('Ticket population outside supported bound');
  const limit=Math.floor(4294967296/total)*total;
  for(let i=0;i<32;i++) {
    const n=rng();if(!Number.isFinite(n)||n<0||n>=1)throw new Error('Invalid lottery entropy');
    const word=Math.floor(n*4294967296);if(word<limit)return word%total;
  }
  throw new Error('Lottery entropy rejected repeatedly');
}
function treasury(draft:FinancialDraft) {
  return {freeTreasury:draft.hold(ROYAL_FREE_HOLD)?.coins??0,reservedAscension:0,ascensionClaims:0,backingDiamonds:0,revision:0};
}

/** Real bank-backed lottery transitions. All metadata, tickets, prize reservations,
 * refund protection, claims and notices commit with account changes in the engine root. */
export class LotteryServices<TItem=unknown> {
  constructor(readonly gateway:FinancialGateway<TItem>,private readonly rng:()=>number=Math.random) {}
  daily(now:number):DailyRound { return validateDaily(this.gateway.read<DailyRound>(DAILY)??{round:1,nextDraw:nextDailyDraw(now),tickets:[]}); }
  mega():MegaRoundState|undefined {
    const state=this.gateway.read<MegaRoundState>(MEGA);
    if(state&&(!Array.isArray(state.tickets)||state.tickets.length>768||!state.schedule||state.roundId!==state.schedule.roundId||
      !Number.isSafeInteger(state.revision)||state.revision<0))throw new Error('Corrupt Mega round');
    return state;
  }
  dailyTicketsToday(accountId:string,now:number):number {
    const state=this.gateway.read<{date:string;tickets:number}>(`lottery:limit:${accountId}`);
    return state?.date===utcEpochToChicagoCivil(now).dateKey?state.tickets:0;
  }
  buyDaily(accountId:string,count:number,sequence:number,now:number):Readonly<{tickets:number;cost:number;round:number}> {
    // Refuse a stale pre-draw form rather than silently enter another round with that nonce.
    const civil=utcEpochToChicagoCivil(now);
    if(dayOfWeek(civil.year,civil.month,civil.day)===6)throw new Error('Daily Lottery is closed on Saturday');
    if(!Number.isSafeInteger(count)||count<1||count>5)throw new Error('Choose 1 to 5 Daily tickets');
    return this.gateway.transact({issuer:`daily:${accountId}`,sequence,body:{accountId,count},now},draft=>{
      const round=validateDaily(draft.data<DailyRound>(DAILY)??this.daily(now));
      if(now>=round.nextDraw)throw new Error('Daily draw is being processed; reopen the menu');
      const limit=draft.data<{date:string;tickets:number}>(`lottery:limit:${accountId}`);
      if(limit&&(!Number.isSafeInteger(limit.tickets)||limit.tickets<0||limit.tickets>5||limit.date>civil.dateKey))throw new Error('Daily quota clock/counter invalid');
      const bought=limit?.date===civil.dateKey?limit.tickets:0;
      if(bought+count>5)throw new Error('Maximum 5 Daily tickets per Chicago day');
      const existing=round.tickets.find(e=>e.accountId===accountId);
      if(!existing&&round.tickets.length>=256)throw new Error('Daily buyer capacity reached');
      if(round.tickets.reduce((sum,e)=>sum+e.tickets,0)+count>1000000)throw new Error('Daily ticket capacity reached');
      draft.debit(accountId,count*5);draft.routeFee(count*5,'ticket',now);
      if(existing)existing.tickets+=count;else round.tickets.push({accountId,tickets:count});
      draft.state(`lottery:limit:${accountId}`,{date:civil.dateKey,tickets:bought+count});draft.state(DAILY,round);
      return {tickets:bought+count,cost:count*5,round:round.round};
    });
  }
  buyMega(accountId:string,count:number,sequence:number,now:number):Readonly<{tickets:number;cost:number}> {
    return this.gateway.transact({issuer:`mega:${accountId}`,sequence,body:{accountId,count},now},draft=>{
      const state=draft.data<MegaRoundState>(MEGA);if(!state)throw new Error('Mega jackpot not funded/open');
      if(state.tickets.length+count>768)throw new Error('Mega ticket capacity reached');
      const purchase=purchaseMegaTickets(state,accountId,count,draft.account(accountId).coins,now);
      draft.debit(accountId,purchase.costCoins);
      draft.put('mega:refunds','MEGA_LOTTERY',(draft.hold('mega:refunds')?.coins??0)+purchase.costCoins);
      draft.state(MEGA,purchase.nextRound);
      return {tickets:purchase.nextRound.accountTicketCounts[accountId],cost:purchase.costCoins};
    });
  }
  tick(now:number):void {
    if(!this.gateway.ready)return;
    const daily=this.gateway.read<DailyRound>(DAILY);
    if(!daily||now>=validateDaily(daily).nextDraw) {
      const issuer='lottery_daily_clock';
      this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{kind:'daily',due:daily?.nextDraw??0},now},draft=>{
        const round=validateDaily(draft.data<DailyRound>(DAILY)??{round:1,nextDraw:nextDailyDraw(now),tickets:[]});
        let drawn=false;
        if(now>=round.nextDraw&&round.tickets.length>=2&&draft.monetary.lotteryPotCoins>0) {
          const total=round.tickets.reduce((sum,e)=>sum+e.tickets,0);let index=randomIndex(total,this.rng);
          let winner=round.tickets[0].accountId;
          for(const entry of round.tickets){if(index<entry.tickets){winner=entry.accountId;break;}index-=entry.tickets;}
          const prize=draft.monetary.lotteryPotCoins;draft.monetary.lotteryPotCoins=0;
          const prizeHold=`daily:award:${round.round}`;draft.put(prizeHold,'MEGA_LOTTERY',prize);
          const payment=draft.pay(prizeHold,winner,prize,`claim:daily:${round.round}:${winner}`);draft.removeEmpty(prizeHold);
          queueRewardNotice(draft,{id:`daily_${round.round}`,kind:'DAILY',accountId:winner,amount:prize,...payment,timestamp:now});
          round.lastDraw={winner,prize,timestamp:now};round.round++;round.tickets=[];drawn=true;
        }
        round.nextDraw=nextDailyDraw(now,true);draft.state(DAILY,round);return {drawn,round:round.round};
      });
    }
    let mega=this.mega();
    if(mega&&(mega.status==='OPEN'||mega.status==='CLOSED_WAITING_DRAW')&&now>=mega.schedule.drawTargetEpochMs) {
      const issuer='lottery_mega_clock';
      this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{kind:'decide',round:mega.roundId},now},draft=>{
        const current=draft.data<MegaRoundState>(MEGA)!;
        const evaluated=evaluateMegaDraw(current,now,{pickIndex:population=>randomIndex(population,this.rng)});
        const next={...evaluated.nextRound};
        if(evaluated.outcome==='DRAWN') {
          const winner=evaluated.winnerAccountId!;
          const payment=draft.pay('mega:prize',winner,200,`claim:${current.roundId}:${winner}`);
          const refunds=draft.hold('mega:refunds')?.coins??0;
          if(refunds){draft.move('mega:refunds',ROYAL_FREE_HOLD,'ROYAL_TREASURY',refunds);recordWeeklyFee(draft.holds,refunds,now,'ticket');}
          next.megaPrizeClaims=0;next.megaRefundLiabilities=0;
          queueRewardNotice(draft,{id:current.roundId,kind:'MEGA',accountId:winner,amount:200,...payment,timestamp:now});
        } else {
          draft.move('mega:prize',ROYAL_FREE_HOLD,'ROYAL_TREASURY',200);
          const credited=new Set<string>();
          for(const refund of current.tickets.reduce((map,t)=>map.set(t.accountId,(map.get(t.accountId)??0)+10),new Map<string,number>())) {
            const payment=draft.pay('mega:refunds',refund[0],refund[1],`claim:${current.roundId}:refund:${refund[0]}`);
            if(payment.pendingCoins===0)credited.add(refund[0]);
          }
          next.megaRefundLiabilities=0;next.refunds=next.refunds?.map(r=>({...r,status:credited.has(r.accountId)?'CREDITED' as const:'PENDING' as const}));
          queueRewardNotice(draft,{id:current.roundId,kind:'MEGA_CANCELLED',amount:0,paidCoins:0,pendingCoins:0,timestamp:now});
        }
        draft.state(MEGA,next);return {round:current.roundId,outcome:evaluated.outcome};
      });
      mega=this.mega();
    }
    const schedule=computeMegaRoundSchedule(now);
    if(now<schedule.salesCloseEpochMs&&mega?.roundId!==schedule.roundId&&
      (this.gateway.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins??0)>=200) {
      const issuer='lottery_mega_clock';
      this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{kind:'open',round:schedule.roundId},now},draft=>{
        const opened=openMegaRound(schedule,treasury(draft));
        draft.move(ROYAL_FREE_HOLD,'mega:prize','MEGA_LOTTERY',200);draft.put('mega:refunds','MEGA_LOTTERY',0);
        draft.state(MEGA,opened.nextRound);return {opened:schedule.roundId};
      });
    }
  }
  pendingNotices():readonly RewardNotice[] {
    return [...this.gateway.engine.getLedger().publicHolds.values()].filter(h=>h.holdId.startsWith('notice:'))
      .map(h=>this.gateway.read<RewardNotice>(h.holdId)!).sort((a,b)=>a.timestamp-b.timestamp).slice(0,16);
  }
  takeNotice(noticeId:string,now:number):Readonly<RewardNotice> {
    const issuer='reward_notifications';
    return this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{noticeId},now},draft=>{
      const key=`notice:${noticeId}`,notice=draft.data<RewardNotice>(key);if(!notice)throw new Error('Notice already attempted');
      draft.removeEmpty(key);return notice;
    }); // At-most-once broadcast attempt; cosmetics cannot repay a reward.
  }
  takeInbox(accountId:string,now:number):Readonly<{notices:RewardNotice[];olderCount:number;olderCoins:number}>|undefined {
    const key=`reward:inbox:${accountId}`;if(!this.gateway.read(key))return undefined;
    const issuer=`reward_inbox:${accountId}`;
    return this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{accountId},now},draft=>{
      const inbox=draft.data<{notices:RewardNotice[];olderCount:number;olderCoins:number}>(key)!;
      // Keep the replay receipt bounded; details already reside in the committed claims/rounds.
      const result={notices:inbox.notices.slice(-1),olderCount:inbox.olderCount+Math.max(0,inbox.notices.length-1),
        olderCoins:inbox.olderCoins+inbox.notices.slice(0,-1).reduce((sum,n)=>sum+n.amount,0)};
      draft.removeEmpty(key);return result;
    });
  }
}
