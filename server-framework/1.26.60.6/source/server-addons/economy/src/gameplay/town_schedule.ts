import {FUNDED_ASCENSION_ACTIVATION,fundedAscensionActivation,type FundedAscensionActivation} from '../core/treasury_policy.js';
import {CROWN_LOTS, crownAuctionWindow, crownDayAt, type CrownAuctionState} from '../core/auction_calendar.js';
import {EXPIRY_HOUR, EXPIRY_MINUTE, isBountyGracePeriod} from '../core/bounty_engine.js';
import {CROWN_PEEK_PRICE, crownPeekStatus} from '../core/crown_peek.js';
import {competitionWeek, eveningWindow, type CombatTermsVersion, type CompetitionWeek, type EveningWindow} from '../core/competitive_policy.js';
import {FinancialGateway, ROYAL_FREE_HOLD} from '../core/financial_gateway.js';
import {
  chicagoCivilToUtcEpoch,
  dayOfWeek,
  LOTTERY_TIMEZONE,
  parseDateKey,
  shiftDateKey,
  utcEpochToChicagoCivil,
  type ChicagoCivilDateTime,
} from '../core/lottery_schedule.js';
import {
  DAILY_DRAW_HOUR,
  DAILY_DRAW_MINUTE,
  DAILY_OFF_DAY_OF_WEEK,
  DAILY_PRIZE_CAP,
  DAILY_QUORUM_ACCOUNTS,
  DAILY_TICKET_PRICE,
  DAILY_TICKETS_PER_ACCOUNT_PER_DAY,
  isDailySalesOpen,
  LotteryServices,
  nextDailyDraw,
  type DailyRound,
} from '../core/lottery_services.js';
import {
  computeMegaRoundSchedule,
  getMegaWeekStatus,
  MEGA_DRAW_TARGET_HOUR,
  MEGA_DRAW_TARGET_MINUTE,
  MEGA_FUNDING_DEADLINE_HOUR,
  MEGA_FUNDING_DEADLINE_MINUTE,
  MEGA_MAX_TICKETS_PER_ACCOUNT,
  MEGA_PRIZE_COINS,
  MEGA_QUORUM_ACCOUNTS,
  MEGA_TICKET_PRICE_COINS,
  type MegaWeekStatus,
} from '../core/mega_lottery.js';
import {rosterLockReason} from '../core/teams.js';
import type {EconomyPlatform} from './types.js';
import {tone, truncate} from './ui/menu.js';

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const DAILY_FRIDAY_DAY = (DAILY_OFF_DAY_OF_WEEK + 6) % 7;

function atChicago(dateKey: string, hour: number, minute: number): number {
  const d = parseDateKey(dateKey);
  return chicagoCivilToUtcEpoch(d.year, d.month, d.day, hour, minute).epochMs;
}

export function formatChicagoDateTime(epochMs: number): string {
  const c = utcEpochToChicagoCivil(epochMs);
  const wd = SHORT_WEEKDAYS[dayOfWeek(c.year, c.month, c.day)];
  return `${wd} ${c.dateKey} ${String(c.hour).padStart(2, '0')}:${String(c.minute).padStart(2, '0')} Chicago`;
}

export function formatChicagoClockOnly(epochMs: number): string {
  const c = utcEpochToChicagoCivil(epochMs);
  return `${String(c.hour).padStart(2, '0')}:${String(c.minute).padStart(2, '0')}`;
}

export interface TownDailySnapshot {
  readonly open: boolean;
  readonly saturday: boolean;
  readonly eveningClosed: boolean;
  readonly round: number;
  readonly potCoins: number;
  readonly myEntries: number;
  readonly boughtToday: number;
  readonly nextDrawAt: number;
  readonly statusLabel: string;
}

export interface TownCrownSnapshot {
  readonly active: boolean;
  readonly day?: number;
  readonly totalDays: number;
  readonly lotName?: string;
  readonly status: 'OPEN' | 'SETTLED' | 'NO_BIDS' | 'NONE';
  readonly currentBid: number;
  readonly ownBidCoins: number;
  readonly isHighBidder: boolean;
  readonly closesAt?: number;
  readonly settlesAt?: number;
  readonly peekUnlocked: boolean;
  readonly statusLabel: string;
}

type TownMegaSnapshot = (MegaWeekStatus & {
  readonly myTickets: number;
  readonly nextEligibleDrawAt: number;
  readonly statusLabel: string;
}) | {
  readonly phase: 'UNAVAILABLE';
  readonly statusLabel: string;
};

export interface TownScheduleSnapshot {
  readonly now: number;
  readonly chicagoCivil: ChicagoCivilDateTime;
  readonly chicagoClock: string;
  readonly whatsNext: string;
  readonly competitiveCombat: boolean;
  readonly combatTermsVersion?:CombatTermsVersion;
  readonly weeklyLaunched: boolean;
  readonly launchFirstWeekStartAt?: number;
  readonly week: CompetitionWeek;
  readonly evening: {
    readonly window: EveningWindow;
    readonly phaseLabel: string;
    readonly rosterLocked: boolean;
    readonly rosterLockReason?: string;
  };
  readonly daily: TownDailySnapshot;
  readonly mega: TownMegaSnapshot;
  readonly crown: TownCrownSnapshot;
}

function buildMegaSnapshot(gateway:FinancialGateway,accountId:string,freeTreasury:number,now:number):TownMegaSnapshot {
  let megaWeek: MegaWeekStatus;
  try {
    megaWeek=getMegaWeekStatus(new LotteryServices(gateway).mega(),freeTreasury,now);
  } catch {
    return {phase:'UNAVAILABLE',statusLabel:'Unavailable (staff review)'};
  }
  const myMegaTickets = megaWeek.currentRound?.accountTicketCounts[accountId] ?? 0;
  const nextEligibleDrawAt =
    megaWeek.phase === 'OPEN' || megaWeek.phase === 'AWAITING_FUNDING' || megaWeek.phase === 'SALES_CLOSED'
      ? megaWeek.currentWeek.drawTargetEpochMs
      : computeMegaRoundSchedule(megaWeek.currentWeek.roundEndEpochMs + 1).drawTargetEpochMs;

  const megaStatusLabel =
    megaWeek.phase === 'OPEN'
      ? `Open · ${megaWeek.currentRound!.distinctBuyerCount}/${MEGA_QUORUM_ACCOUNTS} buyers · ${myMegaTickets}/${MEGA_MAX_TICKETS_PER_ACCOUNT} tickets`
      : megaWeek.phase === 'SALES_CLOSED'
        ? 'Sales closed (awaiting Sat 22:00 draw)'
        : megaWeek.phase === 'DRAWN'
          ? `Drawn (${MEGA_PRIZE_COINS}c paid)`
          : megaWeek.phase === 'CANCELLED'
            ? 'Cancelled (100% refunded)'
            : megaWeek.phase === 'AWAITING_FUNDING'
              ? megaWeek.missingCoins > 0
                ? `Needs ${megaWeek.missingCoins}c/${MEGA_PRIZE_COINS}c reserve before Sat 12:00`
                : `Funded (${MEGA_PRIZE_COINS}c backed · opening before Sat 12:00)`
              : 'Skipped this week (missed Sat 12:00 cutoff)';

  return {
    ...megaWeek,
    myTickets: myMegaTickets,
    nextEligibleDrawAt,
    statusLabel: megaStatusLabel,
  };
}

function nextDailyReopenEvent(window: EveningWindow, dow: number): {at: number; text: string} {
  if (dow === DAILY_OFF_DAY_OF_WEEK) {
    return {at: window.resumesAt, text: 'Sun 00:00 Chicago: Daily Lottery opens'};
  }
  if (dow === DAILY_FRIDAY_DAY) {
    return {at: atChicago(shiftDateKey(window.dateKey, 2), 0, 0), text: 'Sun 00:00 Chicago: Daily Lottery opens'};
  }
  return {at: window.resumesAt, text: '00:00 Chicago: Daily Lottery reopens'};
}

function selectWhatsNext(
  now: number,
  window: EveningWindow,
  dow: number,
  competitiveCombat: boolean,
  weeklyLaunched: boolean,
  daily: TownDailySnapshot,
  mega: TownScheduleSnapshot['mega'],
  crown: TownCrownSnapshot
): string {
  const events: Array<{at: number; text: string}> = [];
  if (competitiveCombat) {
    if (now < window.warningAt) {
      events.push({
        at: window.warningAt,
        text: window.saturday ? '21:45 Chicago: Hunts pause & Sat roster lock' : '21:45 Chicago: Bounties & Rampage pause',
      });
    }
    if (now < window.cutoffAt) {
      events.push({
        at: window.cutoffAt,
        text: window.saturday && weeklyLaunched ? '22:00 Chicago: Wilderness peace & Sat freeze' : '22:00 Chicago: Wilderness peace & daily cutoff',
      });
    } else {
      events.push({at: window.resumesAt, text: '00:00 Chicago: Wilderness PvP & hunts resume'});
    }
  } else {
    const v1PauseClock = `${String(EXPIRY_HOUR).padStart(2, '0')}:${String(EXPIRY_MINUTE).padStart(2, '0')}`;
    const v1PauseAt = atChicago(window.dateKey, EXPIRY_HOUR, EXPIRY_MINUTE);
    if (now < v1PauseAt) {
      events.push({at: v1PauseAt, text: `${v1PauseClock} Chicago: Bounty hunting pauses until 00:00`});
    }
    if (now < window.cutoffAt) {
      events.push({
        at: window.cutoffAt,
        text: window.saturday ? '22:00 Chicago: Crown settlement & Mega window' : '22:00 Chicago: Daily draw & Crown settlement',
      });
    } else {
      events.push({at: window.resumesAt, text: '00:00 Chicago: Bounty hunts resume'});
    }
  }
  if (daily.open) {
    events.push({at: daily.nextDrawAt, text: `Daily draw ${formatChicagoClockOnly(daily.nextDrawAt)} Chicago (${daily.potCoins} coins)`});
  } else {
    events.push(nextDailyReopenEvent(window, dow));
  }
  if (crown.status === 'OPEN' && crown.closesAt !== undefined && now < crown.closesAt) {
    events.push({at: crown.closesAt, text: `Crown Day ${crown.day} closes ${formatChicagoClockOnly(crown.closesAt)} Chicago`});
  }
  if (mega.phase === 'OPEN' || mega.phase === 'SALES_CLOSED') {
    if (now < mega.currentWeek.drawTargetEpochMs) {
      events.push({at: mega.currentWeek.drawTargetEpochMs, text: `Mega draw Sat ${formatChicagoClockOnly(mega.currentWeek.drawTargetEpochMs)} Chicago`});
    }
  } else if (mega.phase === 'AWAITING_FUNDING') {
    events.push({
      at: mega.fundingCloseEpochMs,
      text: mega.missingCoins > 0
        ? `Mega needs ${mega.missingCoins}c/${MEGA_PRIZE_COINS}c before Sat 12:00`
        : `Mega opens before Sat 12:00 (${MEGA_PRIZE_COINS}c backed)`,
    });
  } else if (mega.phase === 'MISSED_FUNDING_CUTOFF') {
    events.push({at: window.resumesAt, text: 'Mega skipped this week (missed Sat 12:00 funding cutoff)'});
  }
  events.sort((a, b) => a.at - b.at);
  return events[0]?.text ?? 'Next update at 00:00 Chicago';
}

export function buildTownScheduleSnapshot(
  platform: EconomyPlatform,
  accountId: string,
  now = Date.now()
): TownScheduleSnapshot {
  const ledger = platform.engine.getLedger();
  const gateway = new FinancialGateway(platform.engine);
  const read = <T>(key: string): T | undefined => gateway.read<T>(key);

  const civil = utcEpochToChicagoCivil(now);
  const dow = dayOfWeek(civil.year, civil.month, civil.day);
  const window = eveningWindow(now);
  const week = competitionWeek(now);
  const launch = read<{firstWeekStartAt: number}>('competition:launch');
  const competitiveCombat = Boolean(launch);
  let combatTermsVersion:CombatTermsVersion|undefined;
  try{
    const proof=fundedAscensionActivation(read<FundedAscensionActivation>(FUNDED_ASCENSION_ACTIVATION));
    if(proof&&!launch)throw Error('Missing competition launch');
    combatTermsVersion=launch?(proof?.termsVersion??2):1;
  }catch{/* The card can still show live schedules while funding terms require review. */}
  const weeklyLaunched = Boolean(launch && now >= launch.firstWeekStartAt);
  const lockReason = rosterLockReason(read, now);
  const rosterLocked = lockReason !== undefined;

  const phaseLabel = competitiveCombat
    ? window.wildernessPeace
      ? 'Wilderness peace until 00:00 Chicago (Arena allowed)'
      : window.huntPaused
        ? 'Bounties paused; PvP open until 22:00 (Arena always open)'
        : 'Hunts & wilderness PvP active (Arena always open)'
    : isBountyGracePeriod(now)
      ? 'Bounties paused 21:30–00:00; wilderness PvP & Arena active'
      : 'Hunts & wilderness PvP active (Arena always open)';

  // Daily Lottery
  const dailyRound = read<DailyRound>('lottery:daily') ?? {round: 1, nextDraw: nextDailyDraw(now), tickets: []};
  const limitRec = read<{date: string; tickets: number}>(`lottery:limit:${accountId}`);
  const boughtToday = limitRec?.date === civil.dateKey ? limitRec.tickets : 0;
  const myDailyEntries = dailyRound.tickets.find(t => t.accountId === accountId)?.tickets ?? 0;
  const saturday = dow === DAILY_OFF_DAY_OF_WEEK;
  const openDaily = isDailySalesOpen(now);
  const eveningClosed = !saturday && civil.hour >= DAILY_DRAW_HOUR;
  const potCoins = ledger.monetary.lotteryPotCoins;
  const nextDaily = nextDailyDraw(now, eveningClosed || now >= dailyRound.nextDraw);
  const dailyStatusLabel = saturday
    ? 'Closed Saturday (reopens Sunday 00:00)'
    : eveningClosed
      ? dow === DAILY_FRIDAY_DAY
        ? 'Closed Fri 22:00 (reopens Sunday 00:00)'
        : 'Closed 22:00–00:00 (reopens midnight)'
      : `Open until ${String(DAILY_DRAW_HOUR).padStart(2, '0')}:${String(DAILY_DRAW_MINUTE).padStart(2, '0')} (${boughtToday}/${DAILY_TICKETS_PER_ACCOUNT_PER_DAY} today)`;

  const daily: TownDailySnapshot = {
    open: openDaily,
    saturday,
    eveningClosed,
    round: dailyRound.round,
    potCoins,
    myEntries: myDailyEntries,
    boughtToday,
    nextDrawAt: dailyRound.nextDraw > now ? dailyRound.nextDraw : nextDaily,
    statusLabel: dailyStatusLabel,
  };

  const mega=buildMegaSnapshot(gateway,accountId,ledger.publicHolds.get(ROYAL_FREE_HOLD)?.coins??0,now);

  // Crown Auction
  let crownAuction: CrownAuctionState | undefined;
  const cal = ledger.auctionCalendar;
  let day: number | undefined;
  if (cal) {
    const todayDay = crownDayAt(cal.firstChicagoDate, now);
    if (todayDay !== null) {
      day = todayDay;
      crownAuction = ledger.auctions.get(`crown:${cal.calendarId}:${todayDay}`);
    }
  }
  if (!crownAuction) {
    for (const a of ledger.auctions.values()) {
      if (a.status === 'OPEN') {
        crownAuction = a;
        day = a.day;
        break;
      }
    }
  }
  const peek = crownPeekStatus(gateway, accountId, now);
  const lotSpec = day !== undefined ? CROWN_LOTS[day - 1] : undefined;
  const crownStatus: TownCrownSnapshot['status'] = crownAuction ? crownAuction.status : 'NONE';
  const ownBidCoins = crownAuction?.highBidderAccountId === accountId ? crownAuction.currentBid : 0;
  const isHighBidder = Boolean(crownAuction && crownAuction.highBidderAccountId === accountId && crownAuction.currentBid > 0);
  const v3Win = cal && day !== undefined ? crownAuctionWindow(cal.firstChicagoDate, day, 3) : undefined;
  const crownStatusLabel =
    crownAuction?.status === 'OPEN'
      ? `Day ${crownAuction.day}/${CROWN_LOTS.length}: ${crownAuction.currentBid}c bid (${isHighBidder ? 'You lead' : ownBidCoins > 0 ? 'Outbid' : 'No own bid'})`
      : crownAuction
        ? `Day ${crownAuction.day}/${CROWN_LOTS.length}: ${crownAuction.status === 'SETTLED' ? `Settled (${crownAuction.currentBid}c)` : 'No bids'}`
        : cal
          ? `Calendar scheduled (${CROWN_LOTS.length} days)`
          : 'No active Crown calendar';

  const crown: TownCrownSnapshot = {
    active: Boolean(crownAuction),
    day,
    totalDays: CROWN_LOTS.length,
    lotName: lotSpec?.name,
    status: crownStatus,
    currentBid: crownAuction?.currentBid ?? 0,
    ownBidCoins,
    isHighBidder,
    closesAt: crownAuction?.endEpochMs ?? v3Win?.endEpochMs,
    settlesAt: crownAuction?.settlementEpochMs ?? v3Win?.settlementEpochMs,
    peekUnlocked: Boolean(peek?.unlocked),
    statusLabel: crownStatusLabel,
  };

  const whatsNext = selectWhatsNext(now, window, dow, competitiveCombat, weeklyLaunched, daily, mega, crown);

  return {
    now,
    chicagoCivil: civil,
    chicagoClock: formatChicagoDateTime(now),
    whatsNext,
    competitiveCombat,
    combatTermsVersion,
    weeklyLaunched,
    ...(launch ? {launchFirstWeekStartAt: launch.firstWeekStartAt} : {}),
    week,
    evening: {
      window,
      phaseLabel,
      rosterLocked,
      rosterLockReason: lockReason,
    },
    daily,
    mega,
    crown,
  };
}

export function buildServerCardStatusLines(snapshot: TownScheduleSnapshot): string[] {
  const dailySummary =
    `#${snapshot.daily.round} · ${snapshot.daily.myEntries} entries (${snapshot.daily.boughtToday}/${DAILY_TICKETS_PER_ACCOUNT_PER_DAY} today) · Pot ${snapshot.daily.potCoins}c`;
  const megaSummary =
    snapshot.mega.phase === 'OPEN'
      ? `${snapshot.mega.myTickets}/${MEGA_MAX_TICKETS_PER_ACCOUNT} tickets · ${snapshot.mega.currentRound?.distinctBuyerCount ?? 0}/${MEGA_QUORUM_ACCOUNTS} buyers`
      : snapshot.mega.statusLabel;
  const crownSummary =
    snapshot.crown.status === 'OPEN'
      ? `Day ${snapshot.crown.day}: ${snapshot.crown.currentBid}c${snapshot.crown.isHighBidder ? ' (You lead)' : ''} · ${
          snapshot.now < snapshot.crown.closesAt!
            ? `closes ${formatChicagoClockOnly(snapshot.crown.closesAt!)}`
            : `settles ${formatChicagoClockOnly(snapshot.crown.settlesAt!)}`
        }`
      : snapshot.crown.statusLabel;
  return [
    `§eLive Town Status (Chicago): §f${snapshot.chicagoClock}`,
    `§eWhat's next: §f${truncate(snapshot.whatsNext, 56)}`,
    `§7Daily Lottery: §f${dailySummary}`,
    `§7Mega Lottery: §f${megaSummary}`,
    `§7Crown Auction: §f${crownSummary}`,
  ];
}

export function buildShortCalendarLines(snapshot: TownScheduleSnapshot): string[] {
  const teamsLine = snapshot.evening.rosterLocked
    ? snapshot.evening.rosterLockReason ?? (snapshot.weeklyLaunched ? 'Roster LOCKED until verified freeze' : 'Roster LOCKED Sat 21:45–00:00')
    : snapshot.weeklyLaunched
      ? 'Roster unlocked · Sat 21:45 lock & 22:00 freeze'
      : snapshot.launchFirstWeekStartAt !== undefined
        ? `Teams open · Weekly Crowns start ${formatChicagoDateTime(snapshot.launchFirstWeekStartAt)}`
        : 'Pre-competition (Original terms) · Teams open · Sat 21:45–00:00 lock';
  return [
    `Current time: ${tone('value', snapshot.chicagoClock)}`,
    `What's next: ${tone('value', snapshot.whatsNext)}`,
    '',
    `Combat & Arena: ${tone(snapshot.evening.window.huntPaused ? 'warning' : 'text', snapshot.evening.phaseLabel)}`,
    `Standings & Teams: ${tone(snapshot.evening.rosterLocked ? 'warning' : 'text', teamsLine)}`,
    `${tone('value', 'Daily Lottery:')} ${snapshot.daily.statusLabel} ${tone('muted', '(Sun–Fri 00:00–22:00)')}`,
    `${tone('value', 'Mega Lottery:')} ${snapshot.mega.statusLabel}${snapshot.mega.phase === 'UNAVAILABLE' ? '' : ` (${MEGA_PRIZE_COINS}c before Sat 12:00)`}`,
    `${tone('value', 'Crown Auction:')} ${snapshot.crown.statusLabel}`,
  ];
}

export function buildFullCalendarLines(snapshot: TownScheduleSnapshot): string[] {
  const megaFundingClock = `${String(MEGA_FUNDING_DEADLINE_HOUR).padStart(2, '0')}:${String(MEGA_FUNDING_DEADLINE_MINUTE).padStart(2, '0')}`;
  const megaDrawClock = `${String(MEGA_DRAW_TARGET_HOUR).padStart(2, '0')}:${String(MEGA_DRAW_TARGET_MINUTE).padStart(2, '0')}`;
  const dailyDrawClock = `${String(DAILY_DRAW_HOUR).padStart(2, '0')}:${String(DAILY_DRAW_MINUTE).padStart(2, '0')}`;
  const v1PauseClock = `${String(EXPIRY_HOUR).padStart(2, '0')}:${String(EXPIRY_MINUTE).padStart(2, '0')}`;

  const teamsLive = snapshot.evening.rosterLocked
    ? snapshot.evening.rosterLockReason ?? (snapshot.weeklyLaunched ? 'Roster LOCKED until verified Saturday freeze' : 'Roster LOCKED Sat 21:45–00:00')
    : snapshot.weeklyLaunched
      ? 'Roster unlocked'
      : 'Roster unlocked (pre-competition)';

  const dailyCycleLines = snapshot.competitiveCombat
    ? [
        `• 00:00 — Wilderness PvP & hunts resume; Daily Lottery opens Sun–Fri (${DAILY_TICKET_PRICE}c, max ${DAILY_TICKETS_PER_ACCOUNT_PER_DAY}/day, ${DAILY_PRIZE_CAP}c cap, ${DAILY_QUORUM_ACCOUNTS} buyers). Crown lots open for ${CROWN_LOTS.length} days; any prior ${CROWN_PEEK_PRICE}c Sneak Peek expires at midnight.`,
        '• 21:45 — Combined evening warning: bounties & Rampage tracking pause until midnight. Saturday 21:45 also locks team rosters.',
        `• ${dailyDrawClock} — Ordinary wilderness PvP ends; wilderness peace begins (${dailyDrawClock}–00:00). Daily Lottery closes & draws (Fri ${dailyDrawClock} reopens Sun 00:00). New Crown lots close & settle.`,
        `• After ${dailyDrawClock} — Colosseum Arena matches remain allowed during wilderness peace.`,
      ]
    : [
        `• 00:00 — Bounty hunting resumes; Daily Lottery opens Sun–Fri (${DAILY_TICKET_PRICE}c, max ${DAILY_TICKETS_PER_ACCOUNT_PER_DAY}/day, ${DAILY_PRIZE_CAP}c cap, ${DAILY_QUORUM_ACCOUNTS} buyers). Crown lots open for ${CROWN_LOTS.length} days; any prior ${CROWN_PEEK_PRICE}c Sneak Peek expires at midnight.`,
        `• ${v1PauseClock} — Original bounty grace pause: bounty hunting & tracking pause until midnight (${v1PauseClock}–00:00).`,
        '• 21:45 (Sat) — Team rosters lock Saturday 21:45–00:00 Chicago.',
        `• ${dailyDrawClock} — Daily Lottery closes & draws (Fri ${dailyDrawClock} stays closed through Saturday until Sun 00:00). New Crown lots close & settle. Wilderness PvP remains active (Original terms).`,
        '• Nighttime — Colosseum Arena matches remain allowed at all hours.',
      ];

  const weeklyCompetitionLines = snapshot.weeklyLaunched
    ? [
        `• Sunday 00:00 — Competition standings week restarts; Mega window opens (needs ${MEGA_PRIZE_COINS}c Royal reserve before Saturday ${megaFundingClock}).`,
        `• Saturday before ${megaFundingClock} — Mega funding deadline (${MEGA_TICKET_PRICE_COINS}c, max ${MEGA_MAX_TICKETS_PER_ACCOUNT}, ${MEGA_QUORUM_ACCOUNTS} buyers). If missed, Mega is skipped for the week.`,
        `• Saturday ${megaDrawClock} — Standings freeze runs BEFORE payouts, Saturday fees route to Treasury, and Mega draws or 100% refunds. Teams unlock only after durable verified freeze.`,
      ]
    : [
        `• Sunday 00:00 — Mega window opens (needs ${MEGA_PRIZE_COINS}c Royal reserve before Saturday ${megaFundingClock}).`,
        `• Saturday before ${megaFundingClock} — Mega funding deadline (${MEGA_TICKET_PRICE_COINS}c, max ${MEGA_MAX_TICKETS_PER_ACCOUNT}, ${MEGA_QUORUM_ACCOUNTS} buyers). If missed, Mega is skipped for the week.`,
        `• Saturday ${megaDrawClock} — Mega draws or 100% refunds; Saturday fees route to Royal Treasury.`,
        snapshot.launchFirstWeekStartAt !== undefined
          ? `• Weekly Crowns — Competition standings freeze & Weekly Crowns begin ${formatChicagoDateTime(snapshot.launchFirstWeekStartAt)}.`
          : '• Weekly Crowns — Pre-competition (Original terms active): Weekly Crowns & Saturday standings freeze are not active yet.',
      ];

  return [
    `Current time: ${tone('value', snapshot.chicagoClock)} (${LOTTERY_TIMEZONE})`,
    `What's next: ${tone('value', snapshot.whatsNext)}`,
    '',
    tone('value', 'Live Status Now:'),
    `• Daily (#${snapshot.daily.round}): ${snapshot.daily.statusLabel} · Pot ${snapshot.daily.potCoins} coins`,
    `• Mega: ${snapshot.mega.statusLabel}`,
    `• Crown: ${snapshot.crown.statusLabel}`,
    `• Combat: ${snapshot.evening.phaseLabel}`,
    `• Teams: ${teamsLive}`,
    '',
    tone('value', 'Daily Cycle (America/Chicago):'),
    ...dailyCycleLines,
    '',
    tone('value', 'Weekly Cycle (America/Chicago):'),
    ...weeklyCompetitionLines,
  ];
}
