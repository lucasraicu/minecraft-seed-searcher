import {system, type Player} from '@minecraft/server';
import {
  CANCELLATION_LOCK_DURATION_MS,
  CIVIC_BOUNTY_REQUIRED_STREAK,
  EXPIRY_HOUR,
  EXPIRY_MINUTE,
  MAX_PLAYER_POOL,
  POSTING_FEE_PERCENT,
} from '../core/bounty_engine.js';
import {personalCycleTerms} from '../core/competitive_policy.js';
import {KILL_CREDIT_WINDOW_MS} from '../core/weekly_competition.js';
import {TRACKER_LICENSE_COST} from '../runtime/tracker_compass.js';
import {ASCENSION_STREAK_THRESHOLD,STREAK_TIER_RAMPAGE_MIN,STREAK_TIER_THUNDERCLAP_MIN,STREAK_TIER_WIND_TRAIL_MIN} from '../core/streak_powers.js';
import {CROWN_LOTS} from '../core/auction_calendar.js';
import {CROWN_PEEK_PRICE} from '../core/crown_peek.js';
import {
  SALES_TAX_DIVISOR,
  STALL_TIER_STARTER,
  STALL_TIER_INTERMEDIATE,
  STALL_TIER_MAX,
  WITHDRAWAL_BASE_COINS_PER_DIAMOND,
  WITHDRAWAL_FEE_COINS_PER_DIAMOND,
  WITHDRAWAL_TOTAL_COINS_PER_DIAMOND,
} from '../core/fee_policy.js';
import {
  DAILY_PRIZE_CAP,
  DAILY_QUORUM_ACCOUNTS,
  DAILY_TICKET_PRICE,
  DAILY_TICKETS_PER_ACCOUNT_PER_DAY,
} from '../core/lottery_services.js';
import {
  MEGA_MAX_TICKETS_PER_ACCOUNT,
  MEGA_PRIZE_COINS,
  MEGA_QUORUM_ACCOUNTS,
  MEGA_TICKET_PRICE_COINS,
} from '../core/mega_lottery.js';
import {WEALTH_SHARE_PERCENT} from '../core/weekly_fees.js';
import {TEAM_RULES} from './teams_screens.js';
import {
  buildFullCalendarLines,
  buildTownScheduleSnapshot,
  formatChicagoDateTime,
  type TownScheduleSnapshot,
} from './town_schedule.js';
import type {EconomyPlatform} from './types.js';
import {showMenu, tone, type MenuButton, type MenuSpec} from './ui/menu.js';
import {SessionManager} from './validation.js';

export type RulesChapterId =
  | 'getting_started'
  | 'voice_chat'
  | 'banking_trading'
  | 'land_teams'
  | 'combat_colosseum'
  | 'events_rewards'
  | 'calendar'
  | 'addons_packs';

interface RulesChapter {
  readonly id: RulesChapterId;
  readonly label: string;
  readonly detail: string | ((snapshot: TownScheduleSnapshot) => string);
  readonly icon: string;
  readonly lines: (snapshot: TownScheduleSnapshot, isCow: boolean) => string[];
}

export const RULES_CHAPTERS: readonly RulesChapter[] = [
  {
    id: 'getting_started',
    label: 'Getting started',
    detail: 'Coins, Server Card & recovery',
    icon: 'textures/items/book_normal',
    lines: snapshot => [
      tone('value', 'Welcome to Central Town'),
      `• Current server time: ${snapshot.chicagoClock}`,
      `• Next milestone: ${snapshot.whatsNext}`,
      '',
      tone('value', 'First Steps & Access'),
      '• Trade diamonds with a Bank Teller for 10 coins each and browse player shops on the Market Directory.',
      '• Use your Server Card inside the 2048x2048 Overworld bank territory for balances, transfers, rankings, and live status.',
      '• Use this Rules Guide book from your hand anywhere, anytime, in any dimension.',
      '',
      tone('value', 'Availability & Item Recovery'),
      '• Your portable items (Server Card, Rules Guide, Grave Key, Advancements) are lock-protected and kept on death.',
      '• First issue waits for an empty slot. If a protected item you already received is missing, ask an operator to reissue it.',
      '• Use !rules anywhere, or open Rules Guide from your Server Card inside town.',
      '',
      '• Chat shortcuts: !bal, !rich, !bank, !teams, !claims, !bounty, !arena, !rules.',
    ],
  },
  {
    id: 'voice_chat',
    label: 'Voice chat (VCMC)',
    detail: 'Setup, commands & groups',
    icon: 'textures/ui/vcmc/icon_speaker',
    // Player commands are pinned to VCMC Server 2.2.4. Recheck them if the packs are updated.
    // App labels: https://antoic.com/play/vcmc/ (English client); https://antoic.com/docs/vcmc for players.
    lines: () => [
      tone('value', 'Set up voice chat (VCMC)'),
      '1. Install VCMC on Android, iOS or Windows. On Xbox, PlayStation or Switch, run it on a nearby phone or PC.',
      '2. Enter your Bedrock gamertag in VCMC. Select Server → Join a server.',
      '3. Join Central Town. If the app still shows /vcmc:verify "code", copy it into Minecraft chat.',
      'Use the mic icon for mute, deafen and volume. VCMC remembers your link, so keep the app open while you play.',
      '',
      tone('value', 'Voice commands'),
      '/vcmc:menu opens voice settings and volume.',
      '/vcmc:m toggles mute. /vcmc:d toggles deafen.',
      '',
      tone('value', 'Voice groups'),
      '/vcmc:groups opens the group menu to join, create or leave a group.',
      '/vcmc:groups-settings changes settings for a group you own.',
      '',
      tone('value', 'Help with voice chat'),
      '/vcmc:book opens VCMC’s own command guide. Find more help at antoic.com/docs/vcmc.',
      tone('muted', 'Voice chat by VCMC (Naru)'),
    ],
  },
  {
    id: 'banking_trading',
    label: 'Banking & trading',
    detail: 'Rates, stalls, tax & requests',
    icon: 'textures/items/emerald',
    lines: (_snapshot, isCow) => {
      const marketTax = Math.round(100 / SALES_TAX_DIVISOR);
      const rateLine = isCow
        ? `• Withdrawals cost ${WITHDRAWAL_TOTAL_COINS_PER_DIAMOND} coins/diamond (${WITHDRAWAL_BASE_COINS_PER_DIAMOND} base + ${WITHDRAWAL_FEE_COINS_PER_DIAMOND} fee).`
        : '• Withdrawals match the base diamond exchange rate when fee mode is inactive.';
      return [
        tone('value', 'Central Bank Accounts'),
        '• Deposit ordinary diamonds for 10 coins each; bank earnings arrive in pending coins until collected.',
        rateLine,
        '• Player-to-player coin transfers require an activated Server Card inside town bank territory.',
        '',
        tone('value', 'Market Stalls, Tax & Item Requests'),
        '• Claim a Market Stall to list items for offline or online buyers with atomic escrow custody.',
        `• Sales tax is ${marketTax}% on completed market sales (fractional tax carries forward; Wealth Champions can earn tax exemptions or half-tax Charter rebates).`,
        `• Browse or post Item Requests at the request board and upgrade stall (${STALL_TIER_STARTER}/${STALL_TIER_INTERMEDIATE}/${STALL_TIER_MAX} slots) or request slots.`,
        '• Visit a Bank Teller or Ready to collect on your Server Card for unclaimed earnings, templates, and recoveries.',
      ];
    },
  },
  {
    id: 'land_teams',
    label: 'Land & teams',
    detail: 'Teams, 24h cooldown & lock',
    icon: 'textures/items/banner_pattern',
    lines: snapshot => [
      tone('value', 'Teams & Base Claims'),
      `• Teams hold up to ${TEAM_RULES.maxMembers} members and ${TEAM_RULES.baseSlots} team base slots.`,
      `• Invitations and applications expire after ${TEAM_RULES.responseDays} days.`,
      `• Leaving or disbanding puts you on a ${TEAM_RULES.switchCooldownHours} hour team-switch cooldown and blocks mutual kill credit with former teammates for ${TEAM_RULES.killCreditHours} hours.`,
      `• Unclaimed solo bases have a ${TEAM_RULES.graceHours} hour team reclaim grace period; an owner absent ${TEAM_RULES.ownerAbsenceDays} days allows senior succession.`,
      '',
      tone('value', snapshot.weeklyLaunched ? 'Saturday Freeze & Roster Lock' : 'Team Roster Schedule'),
      `• Current state: ${
        snapshot.evening.rosterLocked
          ? (snapshot.evening.rosterLockReason ?? (snapshot.weeklyLaunched ? 'Team roster LOCKED until verified freeze.' : 'Team roster LOCKED Sat 21:45–00:00 Chicago.'))
          : 'Team roster open.'
      }`,
      ...(snapshot.weeklyLaunched
        ? [
            '• Team rosters lock Saturday 21:45 Chicago before standings freeze at 22:00.',
            '• Rosters unlock only after a durable verified Saturday standings freeze; if unverified or held, rosters stay locked across midnight until verified.',
            '• Sunday 00:00 Chicago restarts the weekly competition standings window.',
          ]
        : [
            `• Team rosters lock ${TEAM_RULES.rosterLock}.`,
            snapshot.launchFirstWeekStartAt !== undefined
              ? `• Weekly Crowns & Saturday standings freeze begin ${formatChicagoDateTime(snapshot.launchFirstWeekStartAt)}.`
              : '• Pre-competition (Original terms): Weekly Crowns & Saturday standings freeze are not active yet.',
          ]),
    ],
  },
  {
    id: 'combat_colosseum',
    label: 'Combat & Colosseum',
    detail: snapshot => snapshot.competitiveCombat ? '21:45 pause, peace & Arena' : 'Bounties, 21:30 pause & Arena',
    icon: 'textures/items/iron_sword',
    lines: snapshot => {
      const cancelMin = Math.round(CANCELLATION_LOCK_DURATION_MS / 60_000);
      const v1Terms = personalCycleTerms(1);
      const v2Terms = personalCycleTerms(2);
      const liveTerms=snapshot.combatTermsVersion===undefined?undefined:personalCycleTerms(snapshot.combatTermsVersion);
      const v1PauseClock = `${String(EXPIRY_HOUR).padStart(2, '0')}:${String(EXPIRY_MINUTE).padStart(2, '0')}`;
      return [
        tone('value', 'Bounties, Rampage & Ascension'),
        `• Current status: ${snapshot.evening.phaseLabel}`,
        `• The same opponent counts once every ${KILL_CREDIT_WINDOW_MS / 60_000} minutes. A valid accepted hunt can still pay.`,
        '',
        `• Accepting a hunt at the Bounties NPC costs ${TRACKER_LICENSE_COST} coins and includes a tracking license. Acceptance starts tracking this target in your HUD with an arrow, approximate distance and sample age. Stop tracking hides it.`,
        `• Player bounties require a ${POSTING_FEE_PERCENT}% non-refundable fee (max pool ${MAX_PLAYER_POOL} coins); cancelled targets lock for ${cancelMin} minutes.`,
        liveTerms? `• A funded Rampage at ${CIVIC_BOUNTY_REQUIRED_STREAK} eligible kills backs ${liveTerms.civicHunterCoins}c for a hunter or ${liveTerms.civicSurvivalCoins}c on survival. Free tracking licenses are available for funded Rampage bounties.`
          : '• New bounty funding terms need staff review.',
        `• Wilderness streak powers: ${STREAK_TIER_WIND_TRAIL_MIN}+ kills, Wind Trail and 5s of Speed I per eligible kill; ${STREAK_TIER_RAMPAGE_MIN}+ kills, Speed II, Night Vision and Flame Strikes; ${STREAK_TIER_THUNDERCLAP_MIN}+ kills, Strength I and jump criticals that slow for 2 seconds. From ${STREAK_TIER_WIND_TRAIL_MIN} kills, each eligible kill refills hunger and saturation. Powers are off in the Colosseum.`,
        `• ${STREAK_TIER_THUNDERCLAP_MIN}+ kill streak is eligible for one Phoenix charge in the wilderness. A verified charge can intercept one fatal hit and is inactive in the Colosseum.`,
        `• A streak of ${ASCENSION_STREAK_THRESHOLD} eligible kills retires your streak and settles any funded Ascension prize and active bounty under your saved terms.`,
        ...(liveTerms?[ `• New funded cycles reserve ${liveTerms.reserveCoins} coins and pay a base Ascension prize of ${liveTerms.ascensionCoins} coins.` ]:[]),
        `• Old & saved contracts: existing contracts and cycles always keep their recorded Original (${v1Terms.civicHunterCoins}c/${v1Terms.civicSurvivalCoins}c, ${v1PauseClock}) or Competitive (${v2Terms.civicHunterCoins}c/${v2Terms.civicSurvivalCoins}c, 22:00) terms and saved deadlines. Saved ${v2Terms.ascensionCoins}-coin Ascension prizes stay payable.`,
        '',
        tone('value', snapshot.competitiveCombat ? 'Evening Curfew & Colosseum Arena' : 'Nighttime Schedule & Colosseum Arena'),
        ...(snapshot.competitiveCombat
          ? [
              '• 21:45 Chicago combined warning: bounties and Rampage tracking pause until midnight while ordinary wilderness PvP continues until 22:00.',
              '• 22:00–00:00 Chicago: Wilderness peace is active (no wilderness PvP or kill credits). Saved bounty deadlines stay unchanged.',
              '• Colosseum Arena matches remain allowed after 22:00 Chicago, including during wilderness peace! Use !arena or visit the Colosseum Attendant.',
            ]
          : [
              `• Active mode (Original): bounty hunting & tracking pause ${v1PauseClock}–00:00 Chicago; bounties span two hunting sessions closing at ${v1PauseClock} Chicago.`,
              '• Wilderness PvP remains active at night under Original terms (Competitive 21:45 pause & 22:00 wilderness peace are not active yet).',
              '• Colosseum Arena matches remain allowed at night and at all hours! Use !arena or visit the Colosseum Attendant.',
            ]),
      ];
    },
  },
  {
    id: 'events_rewards',
    label: 'Events & rewards',
    detail: snapshot => snapshot.weeklyLaunched ? 'Daily, Mega, Crown & Crowns' : 'Daily, Mega & Crown Auctions',
    icon: 'textures/items/gold_ingot',
    lines: snapshot => [
      tone('value', 'Daily Lottery'),
      `• Status: ${snapshot.daily.statusLabel}`,
      `• Opens midnight Sun–Fri (${DAILY_TICKET_PRICE} coins/ticket, max ${DAILY_TICKETS_PER_ACCOUNT_PER_DAY} tickets/day, ${DAILY_PRIZE_CAP} coin prize cap, ${DAILY_QUORUM_ACCOUNTS} buyers). Sales close at 22:00 Chicago (Fri 22:00 stays closed through Saturday until Sun 00:00); closed Saturday.`,
      '',
      tone('value', 'Saturday Mega Lottery'),
      `• Status: ${snapshot.mega.statusLabel}`,
      `• ${MEGA_TICKET_PRICE_COINS} coins/ticket (max ${MEGA_MAX_TICKETS_PER_ACCOUNT} tickets), ${MEGA_PRIZE_COINS} coin fixed prize. Opens Sunday 00:00–Saturday before 12:00 Chicago if ${MEGA_PRIZE_COINS} coins reserve exists; skips week if missed.`,
      `• Draws Saturday 22:00 Chicago with ${MEGA_QUORUM_ACCOUNTS} distinct buyers or gives 100% refunds (no rollover).${snapshot.mega.phase === 'UNAVAILABLE' ? '' : ` Next draw: ${formatChicagoDateTime(snapshot.mega.nextEligibleDrawAt)}.`}`,
      '',
      tone('value', snapshot.weeklyLaunched ? 'Crown Auctions & Weekly Crowns' : 'Crown Auctions & Pre-Competition'),
      `• Crown lots (${CROWN_LOTS.length} days) open 00:00 and new lots close & settle 22:00 Chicago (${CROWN_PEEK_PRICE} coin 3-day Sneak Peek with free same-day reopen until midnight; earlier lots keep saved close, extension, and settlement times).`,
      ...(snapshot.weeklyLaunched
        ? [
            `• Saturday 22:00 Chicago freeze runs before payouts; Merchant Champions split ${WEALTH_SHARE_PERCENT}% of eligible weekly fees (excludes lottery tickets, template purchases and Crown Sneak Peeks), capped by available free Royal Treasury, plus 0% market tax until the next cutoff; Wilderness Champions earn Hunting Caches.`,
          ]
        : [
            snapshot.launchFirstWeekStartAt !== undefined
              ? `• Weekly Crowns start ${formatChicagoDateTime(snapshot.launchFirstWeekStartAt)}. Until then, Saturday & overflow fees go to the Royal Treasury.`
              : '• Pre-competition (Original terms): Weekly Crowns are not active yet; Saturday & overflow fees go to the Royal Treasury.',
          ]),
    ],
  },
  {
    id: 'calendar',
    label: 'Full calendar',
    detail: 'Live Chicago times & schedule',
    icon: 'textures/items/clock_item',
    lines: snapshot => buildFullCalendarLines(snapshot),
  },
  {
    id: 'addons_packs',
    label: 'Add-ons & Packs',
    detail: 'Pack mechanics & controls',
    icon: 'textures/items/book_enchanted',
    lines: () => [
      tone('value', 'Server Packs & Mechanics'),
      '• Central Bank & Player Economy: Bank, stalls, requests, Server Card, Rules Guide, Lotteries, Crown Auction, Bounties, Colosseum & Weekly Crowns.',
      '• Land Claim: One solo base or two shared team bases, each up to 64 × 64 blocks. Use a feather to mark corners. Open with a compass, stick, or !claims.',
      '• Gravestones: Hit/mine your own grave or use your reusable Grave Key to recover items.',
      '• BedrockAdvancements: Milestones via Advancements book; lectern conversion respects Land Claim permissions.',
      '• WorldBorder: Fixed 2048x2048 Overworld and 1024x1024 Nether borders.',
      '• VCMC Server: Proximity voice & groups; group membership is session-only.',
      '• Visual Packs: Clear Glass and Brewing Potion Guide.',
    ],
  },
];

/** Preserve authored section breaks and group up to three short content lines. */
export const GUIDE_NAV_ICON = 'textures/items/book_normal';

export function rulesGuidePages(lines: readonly string[]): string[][] {
  const pages: string[][] = [];
  let page: string[] = [];
  let characters = 0;
  for (const line of lines) {
    const length = Array.from(line.replace(/§./g, '')).length;
    if (page.length && (!line || page.length === 3 || characters + length > 290)) {
      pages.push(page);
      page = [];
      characters = 0;
    }
    if (!line) continue;
    page.push(line);
    characters += length;
  }
  if (page.length) pages.push(page);
  return pages.length ? pages : [[]];
}

export interface RulesGuideOptions {
  callerOwnsSession?: boolean;
  startChapter?: RulesChapterId;
  retryOnBusy?: boolean;
}

function delayTicks(ticks: number): Promise<void> {
  return new Promise(resolve => system.runTimeout(resolve, ticks));
}

async function showMenuWithBusyRetry<K extends string>(
  player: Player,
  spec: MenuSpec<K>,
  retryOnBusy: boolean,
  canContinue: () => boolean
) {
  const maxAttempts = retryOnBusy ? 6 : 1;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (!canContinue()) return {kind: 'closed'} as const;
    const res = await showMenu(player, spec);
    if (res.kind !== 'busy') return res;
    if (attempt < maxAttempts && canContinue()) await delayTicks(5);
  }
  return {kind: 'busy'} as const;
}

async function showChapterList(
  player: Player,
  snapshot: TownScheduleSnapshot,
  callerOwnsSession: boolean,
  retryOnBusy: boolean,
  canContinue: () => boolean
) {
  const buttons: MenuButton<RulesChapterId>[] = RULES_CHAPTERS.map(ch => ({
    id: ch.id,
    label: ch.label,
    detail: typeof ch.detail === 'function' ? ch.detail(snapshot) : ch.detail,
    icon: ch.icon,
  }));
  return showMenuWithBusyRetry(
    player,
    {
      area: 'Rules Guide',
      theme: 'town',
      exit: callerOwnsSession ? 'back' : 'close',
      body: [
        `Time: ${snapshot.chicagoClock}`,
        `What's next: ${snapshot.whatsNext}`,
        'Choose a topic below to read the current rules and schedule.',
      ],
      buttons,
    },
    retryOnBusy,
    canContinue
  );
}

/**
 * Opens the portable Central Town Rules Guide from hand anywhere, !rules, or Server Card.
 */
export async function openRulesGuide(
  player: Player,
  platform: EconomyPlatform,
  options: RulesGuideOptions = {}
): Promise<'back' | 'closed'> {
  if (!player.isValid) return 'closed';
  const callerOwns = Boolean(options.callerOwnsSession);
  if (!callerOwns && !SessionManager.acquire(player, 'rules_guide')) {
    player.sendMessage('§e[Rules Guide] Close your current menu first, or use !rules.');
    return 'closed';
  }
  const token = SessionManager.token(player);
  const accountId = platform.account(player);
  const isCow = platform.engine.getConfig().storageBackend === 'cow';
  let activeChapter = options.startChapter;
  let directChapter = Boolean(callerOwns && options.startChapter);
  let page = 0;
  let retryBusy = Boolean(options.retryOnBusy);

  try {
    for (let step = 0; step < 100; step++) {
      const canContinue = () => player.isValid && SessionManager.isCurrent(player, token) && platform.account(player) === accountId;
      if (!canContinue()) return 'closed';
      const snapshot = buildTownScheduleSnapshot(platform, accountId, Date.now());
      if (!activeChapter) {
        const res = await showChapterList(player, snapshot, callerOwns, retryBusy, canContinue);
        retryBusy = false;
        if (!player.isValid || !SessionManager.isCurrent(player, token)) return 'closed';
        if (res.kind === 'busy') {
          if (!callerOwns) player.sendMessage('§e[Rules Guide] Screen busy. Close chat or current UI and use !rules.');
          return 'closed';
        }
        if (res.kind !== 'selected') return 'closed';
        if (res.id === 'exit') return callerOwns ? 'back' : 'closed';
        if (res.id === 'previous' || res.id === 'next') continue;
        activeChapter = res.id;
        page = 0;
        continue;
      }

      const chapter = RULES_CHAPTERS.find(c => c.id === activeChapter);
      if (!chapter) {
        activeChapter = undefined;
        continue;
      }
      const pages = rulesGuidePages(chapter.lines(snapshot, isCow));
      page = Math.min(page, pages.length - 1);
      const buttons: MenuButton<'previous' | 'next' | 'contents'>[] = [];
      // Page controls share Contents' plain label style and book icon, so all three render at the same font and size.
      if (page > 0) buttons.push({id: 'previous', label: 'Previous Page', icon: 'textures/ui/arrow_left'});
      if (page < pages.length - 1) buttons.push({id: 'next', label: 'Next Page', icon: 'textures/ui/arrow_right'});
      buttons.push({id: 'contents', label: 'Contents', icon: GUIDE_NAV_ICON});
      const chapterRes = await showMenuWithBusyRetry(
        player,
        {
          area: 'Rules Guide',
          screen: chapter.label,
          theme: 'town',
          exit: directChapter ? 'back' : 'none',
          body: [...pages[page], tone('muted', `${page + 1} / ${pages.length}`)],
          buttons,
        },
        retryBusy,
        canContinue
      );
      retryBusy = false;
      if (!player.isValid || !SessionManager.isCurrent(player, token)) return 'closed';
      if (chapterRes.kind === 'busy') {
        if (!callerOwns) player.sendMessage('§e[Rules Guide] Screen busy. Close chat or current UI and use !rules.');
        return 'closed';
      }
      if (chapterRes.kind !== 'selected') return 'closed';
      if (chapterRes.id === 'exit') return 'back';
      if (chapterRes.id === 'previous') {
        page--;
      } else if (chapterRes.id === 'next') {
        page++;
      } else {
        activeChapter = undefined;
        directChapter = false;
      }
    }
    return 'closed';
  } finally {
    if (!callerOwns && SessionManager.isCurrent(player, token)) {
      SessionManager.release(player);
    }
  }
}
