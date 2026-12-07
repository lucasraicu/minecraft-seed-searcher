import type {CombatTownNotice} from './combat_town_notices.js';
import type {CrownBidNotice} from './crown_notice_records.js';
import {recordWeeklyFee} from './weekly_fees.js';
import { FinancialGateway, type FinancialDraft, ROYAL_FREE_HOLD } from './financial_gateway.js';
import { checkedCoins, jsonBytes } from './financial_state.js';
import { utcEpochToChicagoCivil, chicagoCivilToUtcEpoch, civilToDays, daysToCivil, dayOfWeek, LOTTERY_TARGET_DRAW_HOUR, LOTTERY_TARGET_DRAW_MINUTE } from './lottery_schedule.js';
import { computeMegaRoundSchedule, megaFundingCloseEpochMs, openMegaRound, purchaseMegaTickets,
  evaluateMegaDraw, type MegaRefundRecord, type MegaRoundSchedule, type MegaRoundState, type MegaRoundStatus,
  type MegaTicketRecord } from './mega_lottery.js';

export const DAILY_TICKET_PRICE=5;
export const DAILY_TICKETS_PER_ACCOUNT_PER_DAY=5;
export const DAILY_PRIZE_CAP=100;
export const DAILY_QUORUM_ACCOUNTS=2;
export const DAILY_OFF_DAY_OF_WEEK=6;
export const DAILY_DRAW_HOUR=LOTTERY_TARGET_DRAW_HOUR;
export const DAILY_DRAW_MINUTE=LOTTERY_TARGET_DRAW_MINUTE;
const DAILY='lottery:daily',MEGA='lottery:mega';
const MEGA_TICKET_CHUNK_PREFIX='lottery:mega:tickets:';
const MAX_MEGA_TICKET_CHUNK_BYTES=3600;
const MEGA_STATUSES:readonly MegaRoundStatus[]=['UNOPENED','OPEN','CLOSED_WAITING_DRAW','DRAWN','CANCELLED'];
interface Entry { accountId:string; tickets:number; }
interface StoredMegaTicketChunk { roundId:string; chunkIndex:number; tickets:MegaTicketRecord[]; }
interface StoredMegaHeaderV2 {
  storageVersion:2;
  roundId:string;
  status:MegaRoundStatus;
  schedule:MegaRoundSchedule;
  megaReservedPrize:number;
  megaPrizeClaims:number;
  megaRefundLiabilities:number;
  distinctBuyerCount:number;
  ticketCount:number;
  ticketChunkCount:number;
  winnerAccountId?:string;
  winningTicketId?:string;
  winningTicketIndex?:number;
  drawnAtMs?:number;
  cancellationReason?:string;
  cancelledAtMs?:number;
  refunds?:readonly MegaRefundRecord[];
  revision:number;
}
export interface DailyRound { round:number; nextDraw:number; tickets:Entry[]; lastDraw?:{winner:string;prize:number;timestamp:number}; }
export interface RewardNotice { id:string; kind:'DAILY'|'DAILY_ROLLOVER'|'MEGA'|'MEGA_CANCELLED'|'CROWN_OUTBID'|'CROWN_SETTLED'|'BOUNTY'|'ASCENSION'|'RAMPAGE'|'STREAK_UNLOCK';
  accountId?:string; targetId?:string; amount:number; paidCoins:number; pendingCoins:number; claimId?:string; timestamp:number;
  crown?:CrownBidNotice;
  combat?:CombatTownNotice;
  rollover?:{round:number;reason:'NO_QUORUM'|'EMPTY_POT';nextDrawAtMs:number};
  megaRefunds?:ReadonlyArray<{accountId:string;refundCoins:number;paidCoins:number;pendingCoins:number}>;
}

/** Whether Daily Lottery sales are currently open (Sun–Fri 00:00 until 22:00 Chicago). */
export function isDailySalesOpen(now:number):boolean {
  const civil=utcEpochToChicagoCivil(now);
  return dayOfWeek(civil.year,civil.month,civil.day)!==DAILY_OFF_DAY_OF_WEEK&&civil.hour<DAILY_DRAW_HOUR;
}

export function nextDailyDraw(now:number,exclusive=false):number {
  const civil=utcEpochToChicagoCivil(now);let days=civilToDays(civil.year,civil.month,civil.day);
  for(let attempt=0;attempt<8;attempt++,days++) {
    const date=daysToCivil(days);if(dayOfWeek(date.year,date.month,date.day)===DAILY_OFF_DAY_OF_WEEK)continue;
    const draw=chicagoCivilToUtcEpoch(date.year,date.month,date.day,DAILY_DRAW_HOUR,DAILY_DRAW_MINUTE).epochMs;
    if(exclusive?draw>now:draw>=now)return draw;
  }
  throw new Error('No eligible Daily date');
}
export function queueRewardNotice(draft:FinancialDraft,notice:RewardNotice):void {
  const key=`notice:${notice.id}`;
  if(draft.hold(key))throw new Error('Duplicate reward notice');
  const count=draft.holds.rewardNotices.size;
  if(count>=1024)throw new Error('Reward notice queue full');
  draft.state(key,notice);
  if(notice.accountId&&notice.kind!=='RAMPAGE'&&notice.kind!=='STREAK_UNLOCK'&&notice.kind!=='CROWN_SETTLED'&&notice.kind!=='CROWN_OUTBID'){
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
function validateMegaRoundBase(state:Partial<MegaRoundState>):void {
  if(!state||typeof state.roundId!=='string'||!state.roundId||!MEGA_STATUSES.includes(state.status as MegaRoundStatus)||
    !state.schedule||state.roundId!==state.schedule.roundId||
    !Number.isSafeInteger(state.revision)||state.revision!<0)throw new Error('Corrupt Mega round');
}
function readMegaRound(readHold:<T>(holdId:string)=>T|undefined):MegaRoundState|undefined {
  const raw=readHold<MegaRoundState|StoredMegaHeaderV2>(MEGA);
  if(!raw)return undefined;
  const version=(raw as {storageVersion?:unknown}).storageVersion;
  if(version===undefined) {
    const legacy=raw as MegaRoundState;
    if(!Array.isArray(legacy.tickets)||legacy.tickets.length>768||!legacy.accountTicketCounts||
      typeof legacy.accountTicketCounts!=='object'||Array.isArray(legacy.accountTicketCounts))throw new Error('Corrupt Mega round');
    validateMegaRoundBase(legacy);
    return legacy;
  }
  if(version!==2)throw new Error('Corrupt Mega round');
  const header=raw as StoredMegaHeaderV2;
  validateMegaRoundBase(header);
  if(!Number.isSafeInteger(header.megaReservedPrize)||header.megaReservedPrize<0||
    !Number.isSafeInteger(header.megaPrizeClaims)||header.megaPrizeClaims<0||
    !Number.isSafeInteger(header.megaRefundLiabilities)||header.megaRefundLiabilities<0||
    !Number.isSafeInteger(header.ticketCount)||header.ticketCount<0||header.ticketCount>768||
    !Number.isSafeInteger(header.ticketChunkCount)||header.ticketChunkCount<0||header.ticketChunkCount>768||
    !Number.isSafeInteger(header.distinctBuyerCount)||header.distinctBuyerCount<0||header.distinctBuyerCount>header.ticketCount||
    (header.refunds!==undefined&&!Array.isArray(header.refunds)))throw new Error('Corrupt Mega round');
  const tickets:MegaTicketRecord[]=[];
  const buyerCounts=new Map<string,number>();
  const ticketIds=new Set<string>();
  for(let i=0;i<header.ticketChunkCount;i++) {
    const chunk=readHold<StoredMegaTicketChunk>(`${MEGA_TICKET_CHUNK_PREFIX}${i}`);
    if(!chunk||chunk.roundId!==header.roundId||chunk.chunkIndex!==i||!Array.isArray(chunk.tickets)||chunk.tickets.length===0) {
      throw new Error('Corrupt Mega ticket chunk');
    }
    for(const ticket of chunk.tickets) {
      if(!ticket||typeof ticket.ticketId!=='string'||!ticket.ticketId||typeof ticket.accountId!=='string'||!ticket.accountId||
        ticket.roundId!==header.roundId||ticket.purchaseIndex!==tickets.length||!Number.isSafeInteger(ticket.purchasedAtMs)||ticketIds.has(ticket.ticketId)) {
        throw new Error('Corrupt Mega ticket record');
      }
      tickets.push(ticket);
      ticketIds.add(ticket.ticketId);
      buyerCounts.set(ticket.accountId,(buyerCounts.get(ticket.accountId)??0)+1);
    }
  }
  if(tickets.length!==header.ticketCount||buyerCounts.size!==header.distinctBuyerCount) {
    throw new Error('Corrupt Mega round');
  }
  return {
    roundId:header.roundId,
    status:header.status,
    schedule:header.schedule,
    megaReservedPrize:header.megaReservedPrize,
    megaPrizeClaims:header.megaPrizeClaims,
    megaRefundLiabilities:header.megaRefundLiabilities,
    tickets,
    accountTicketCounts:Object.fromEntries(buyerCounts),
    distinctBuyerCount:header.distinctBuyerCount,
    ...(header.winnerAccountId!==undefined?{winnerAccountId:header.winnerAccountId}:{}),
    ...(header.winningTicketId!==undefined?{winningTicketId:header.winningTicketId}:{}),
    ...(header.winningTicketIndex!==undefined?{winningTicketIndex:header.winningTicketIndex}:{}),
    ...(header.drawnAtMs!==undefined?{drawnAtMs:header.drawnAtMs}:{}),
    ...(header.cancellationReason!==undefined?{cancellationReason:header.cancellationReason}:{}),
    ...(header.cancelledAtMs!==undefined?{cancelledAtMs:header.cancelledAtMs}:{}),
    ...(header.refunds!==undefined?{refunds:header.refunds}:{}),
    revision:header.revision,
  };
}
function packMegaTicketChunks(roundId:string,tickets:readonly MegaTicketRecord[]):StoredMegaTicketChunk[] {
  const chunks:StoredMegaTicketChunk[]=[];
  let current:MegaTicketRecord[]=[];
  let currentBytes=0;
  let wrapperBytes=jsonBytes(JSON.stringify({version:1,data:{roundId,chunkIndex:0,tickets:[]}}));
  for(const ticket of tickets) {
    const ticketBytes=jsonBytes(JSON.stringify(ticket));
    const nextBytes=wrapperBytes+currentBytes+(current.length>0?1:0)+ticketBytes;
    if(current.length>0&&nextBytes>MAX_MEGA_TICKET_CHUNK_BYTES) {
      chunks.push({roundId,chunkIndex:chunks.length,tickets:current});
      current=[ticket];
      wrapperBytes=jsonBytes(JSON.stringify({version:1,data:{roundId,chunkIndex:chunks.length,tickets:[]}}));
      currentBytes=ticketBytes;
    } else {
      currentBytes+=(current.length>0?1:0)+ticketBytes;
      current.push(ticket);
    }
  }
  if(current.length>0)chunks.push({roundId,chunkIndex:chunks.length,tickets:current});
  return chunks;
}
function writeMegaRound(draft:FinancialDraft,state:MegaRoundState):void {
  const chunks=packMegaTicketChunks(state.roundId,state.tickets);
  for(let i=0;i<chunks.length;i++) {
    const key=`${MEGA_TICKET_CHUNK_PREFIX}${i}`;
    const chunkData=chunks[i];
    const existing=draft.hold(key);
    const nextPayload=JSON.stringify({version:1,data:chunkData});
    if(!existing||existing.kind!=='SERVICE_STATE'||existing.coins!==0||existing.payload!==nextPayload) {
      draft.state(key,chunkData);
    }
  }
  for(const holdId of [...draft.holds.keys()]) {
    if(!holdId.startsWith(MEGA_TICKET_CHUNK_PREFIX))continue;
    const indexText=holdId.slice(MEGA_TICKET_CHUNK_PREFIX.length);
    const index=Number(indexText);
    if(!Number.isSafeInteger(index)||index<0||String(index)!==indexText||index>=chunks.length) {
      draft.removeEmpty(holdId);
    }
  }
  const header:StoredMegaHeaderV2={
    storageVersion:2,
    roundId:state.roundId,
    status:state.status,
    schedule:state.schedule,
    megaReservedPrize:state.megaReservedPrize,
    megaPrizeClaims:state.megaPrizeClaims,
    megaRefundLiabilities:state.megaRefundLiabilities,
    distinctBuyerCount:state.distinctBuyerCount,
    ticketCount:state.tickets.length,
    ticketChunkCount:chunks.length,
    ...(state.winnerAccountId!==undefined?{winnerAccountId:state.winnerAccountId}:{}),
    ...(state.winningTicketId!==undefined?{winningTicketId:state.winningTicketId}:{}),
    ...(state.winningTicketIndex!==undefined?{winningTicketIndex:state.winningTicketIndex}:{}),
    ...(state.drawnAtMs!==undefined?{drawnAtMs:state.drawnAtMs}:{}),
    ...(state.cancellationReason!==undefined?{cancellationReason:state.cancellationReason}:{}),
    ...(state.cancelledAtMs!==undefined?{cancelledAtMs:state.cancelledAtMs}:{}),
    ...(state.refunds!==undefined?{refunds:state.refunds}:{}),
    revision:state.revision,
  };
  draft.state(MEGA,header);
}

/** Real bank-backed lottery transitions. All metadata, tickets, prize reservations,
 * refund protection, claims and notices commit with account changes in the engine root. */
export class LotteryServices<TItem=unknown> {
  constructor(readonly gateway:FinancialGateway<TItem>,private readonly rng:()=>number=Math.random) {}
  daily(now:number):DailyRound { return validateDaily(this.gateway.read<DailyRound>(DAILY)??{round:1,nextDraw:nextDailyDraw(now),tickets:[]}); }
  mega():MegaRoundState|undefined {
    return readMegaRound(id=>this.gateway.read(id));
  }
  megaClock():Pick<MegaRoundState,'roundId'|'status'|'schedule'|'revision'>|undefined {
    const saved=this.gateway.read<Pick<MegaRoundState,'roundId'|'status'|'schedule'|'revision'>>(MEGA);
    if(saved)validateMegaRoundBase(saved);
    return saved;
  }
  dailyTicketsToday(accountId:string,now:number):number {
    const state=this.gateway.read<{date:string;tickets:number}>(`lottery:limit:${accountId}`);
    return state?.date===utcEpochToChicagoCivil(now).dateKey?state.tickets:0;
  }
  buyDaily(accountId:string,count:number,sequence:number,now:number):Readonly<{tickets:number;cost:number;round:number}> {
    // Refuse a stale pre-draw form rather than silently enter another round with that nonce.
    const civil=utcEpochToChicagoCivil(now);
    if(dayOfWeek(civil.year,civil.month,civil.day)===DAILY_OFF_DAY_OF_WEEK)throw new Error('Daily Lottery is closed on Saturday');
    if(civil.hour>=DAILY_DRAW_HOUR)throw new Error('Daily Lottery sales closed at 22:00 Chicago; opens at midnight');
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
      const state=readMegaRound(id=>draft.data(id));if(!state)throw new Error('Mega jackpot not funded/open');
      if(state.tickets.length+count>768)throw new Error('Mega ticket capacity reached');
      const purchase=purchaseMegaTickets(state,accountId,count,draft.account(accountId).coins,now);
      draft.debit(accountId,purchase.costCoins);
      draft.put('mega:refunds','MEGA_LOTTERY',(draft.hold('mega:refunds')?.coins??0)+purchase.costCoins);
      writeMegaRound(draft,purchase.nextRound);
      return {tickets:purchase.nextRound.accountTicketCounts[accountId],cost:purchase.costCoins};
    });
  }
  /** Read-only and audit-free. False only when tick(now) would change nothing: the Daily round is
   * saved and not yet due, no Mega round awaits its draw decision, and no new Mega round can open.
   * It reads the same saved records as tick(); any read or validation failure answers true so tick()
   * keeps its own readiness and error handling. */
  hasDueWork(now:number):boolean {
    try{
      const daily=this.gateway.read<DailyRound>(DAILY);
      if(!daily||now>=validateDaily(daily).nextDraw)return true;
      const mega=this.megaClock();
      if(mega&&(mega.status==='OPEN'||mega.status==='CLOSED_WAITING_DRAW')&&now>=mega.schedule.drawTargetEpochMs)return true;
      const schedule=computeMegaRoundSchedule(now),fundingDeadline=megaFundingCloseEpochMs(schedule);
      return now>=schedule.weekStartEpochMs&&now<fundingDeadline&&mega?.roundId!==schedule.roundId&&
        (this.gateway.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins??0)>=200;
    }catch{return true;}
  }
  tick(now:number):void {
    // Quiet ticks skip the full ledger audit behind gateway.ready; due work still checks it first.
    if(!this.hasDueWork(now))return;
    if(!this.gateway.ready)return;
    const daily=this.gateway.read<DailyRound>(DAILY);
    if(!daily||now>=validateDaily(daily).nextDraw) {
      const issuer='lottery_daily_clock';
      this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{kind:'daily',due:daily?.nextDraw??0},now},draft=>{
        const round=validateDaily(draft.data<DailyRound>(DAILY)??{round:1,nextDraw:nextDailyDraw(now),tickets:[]});
        let drawn=false;
        if(now>=round.nextDraw&&round.tickets.length>=DAILY_QUORUM_ACCOUNTS&&draft.monetary.lotteryPotCoins>0) {
          const total=round.tickets.reduce((sum,e)=>sum+e.tickets,0);let index=randomIndex(total,this.rng);
          let winner=round.tickets[0].accountId;
          for(const entry of round.tickets){if(index<entry.tickets){winner=entry.accountId;break;}index-=entry.tickets;}
          const prize=draft.monetary.lotteryPotCoins;draft.monetary.lotteryPotCoins=0;
          const prizeHold=`daily:award:${round.round}`;draft.put(prizeHold,'MEGA_LOTTERY',prize);
          const payment=draft.pay(prizeHold,winner,prize,`claim:daily:${round.round}:${winner}`);draft.removeEmpty(prizeHold);
          queueRewardNotice(draft,{id:`daily_${round.round}`,kind:'DAILY',accountId:winner,amount:prize,...payment,timestamp:now});
          round.lastDraw={winner,prize,timestamp:now};round.round++;round.tickets=[];drawn=true;
        }
        const closedAt=round.nextDraw;
        round.nextDraw=nextDailyDraw(now,true);
        const pot=draft.monetary.lotteryPotCoins;
        // The round still advances after downtime. Only play a late rollover
        // when there is actual retained cash or the empty cutoff just occurred.
        if(daily&&now>=closedAt&&!drawn&&(pot>0||now-closedAt<15*60_000)){
          queueRewardNotice(draft,{id:`daily_rollover_${closedAt}`,kind:'DAILY_ROLLOVER',amount:pot,paidCoins:0,pendingCoins:0,timestamp:now,
            rollover:{round:round.round,reason:pot?'NO_QUORUM':'EMPTY_POT',nextDrawAtMs:round.nextDraw}});
        }
        draft.state(DAILY,round);return {drawn,round:round.round};
      });
    }
    // During quiet ticks only the saved schedule is needed. Recover and
    // validate ticket chunks inside the transaction before paying or replacing them.
    let mega=this.megaClock();
    if(mega&&(mega.status==='OPEN'||mega.status==='CLOSED_WAITING_DRAW')&&now>=mega.schedule.drawTargetEpochMs) {
      const issuer='lottery_mega_clock';
      this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{kind:'decide',round:mega.roundId},now},draft=>{
        const current=readMegaRound(id=>draft.data(id))!;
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
          const megaRefunds:NonNullable<RewardNotice['megaRefunds']>[number][]=[];
          for(const refund of current.tickets.reduce((map,t)=>map.set(t.accountId,(map.get(t.accountId)??0)+10),new Map<string,number>())) {
            const payment=draft.pay('mega:refunds',refund[0],refund[1],`claim:${current.roundId}:refund:${refund[0]}`);
            if(payment.pendingCoins===0)credited.add(refund[0]);
            megaRefunds.push({accountId:refund[0],refundCoins:refund[1],paidCoins:payment.paidCoins,pendingCoins:payment.pendingCoins});
          }
          next.megaRefundLiabilities=0;next.refunds=next.refunds?.map(r=>({...r,status:credited.has(r.accountId)?'CREDITED' as const:'PENDING' as const}));
          queueRewardNotice(draft,{id:current.roundId,kind:'MEGA_CANCELLED',amount:0,paidCoins:0,pendingCoins:0,timestamp:now,megaRefunds});
        }
        writeMegaRound(draft,next);return {round:current.roundId,outcome:evaluated.outcome};
      });
      mega=this.megaClock();
    }
    const schedule=computeMegaRoundSchedule(now),fundingDeadline=megaFundingCloseEpochMs(schedule);
    if(now>=schedule.weekStartEpochMs&&now<fundingDeadline&&mega?.roundId!==schedule.roundId&&
      (this.gateway.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins??0)>=200) {
      const issuer='lottery_mega_clock';
      this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{kind:'open',round:schedule.roundId},now},draft=>{
        readMegaRound(id=>draft.data(id));
        const opened=openMegaRound(schedule,treasury(draft));
        draft.move(ROYAL_FREE_HOLD,'mega:prize','MEGA_LOTTERY',200);draft.put('mega:refunds','MEGA_LOTTERY',0);
        writeMegaRound(draft,opened.nextRound);return {opened:schedule.roundId};
      });
    }
  }
  pendingNotices():readonly RewardNotice[] {
    return [...this.gateway.engine.getLedger().publicHolds.rewardNotices]
      .map(key=>this.gateway.read<RewardNotice>(key)!).sort((a,b)=>a.timestamp-b.timestamp).slice(0,16);
  }
  takeNotice(noticeId:string,now:number):Readonly<RewardNotice> {
    const issuer='reward_notifications';
    const key=`notice:${noticeId}`;
    const notice=this.gateway.read<RewardNotice>(key);
    if(!notice)throw new Error('Notice already attempted');
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{noticeId},now},draft=>{
      const current=draft.data<RewardNotice>(key);
      if(!current||JSON.stringify(current)!==JSON.stringify(notice))throw new Error('Notice changed before acknowledgement');
      draft.removeEmpty(key);return {acknowledged:true};
    }); // At-most-once broadcast attempt; cosmetics cannot repay a reward.
    return notice;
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
