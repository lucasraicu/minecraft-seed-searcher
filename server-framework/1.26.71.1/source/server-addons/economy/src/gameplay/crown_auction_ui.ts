import type {CrownBidderEvidence} from '../core/auction_bid_evidence.js';
import {changeMenuInventory} from '../runtime/menu_inventory.js';
import { PlayerPermissionLevel, type Player } from '@minecraft/server';
import { ModalFormData } from '@minecraft/server-ui';
import { CROWN_LOTS, crownAuctionWindow, crownMinimumBid, type CrownItem, type CrownLot } from '../core/auction_calendar.js';
import { CROWN_PEEK_PRICE } from '../core/crown_peek.js';
import { utcEpochToChicagoCivil } from '../core/lottery_schedule.js';
import { validateIntegerText, sanitizeDisplayName, SessionManager } from './validation.js';
import {PAGE_SIZE,showMenu,showConfirm,paginate,modalTitle,plain,tone,type MenuSpec} from './ui/menu.js';
import { friendlyItemName, itemIcon } from './item_presentation.js';

export interface CrownMenuAuction {
  id: string; day: number; revision: number; currentBid: number;
  highBidderName: string | null; ownBidCoins: number; closesAt: number; settlesAt: number; settledAt?: number;
  status: 'OPEN' | 'SETTLED' | 'NO_BIDS';
  bidders?:readonly (CrownBidderEvidence&{displayName:string})[];
  rewardSpec?: string;
}
export interface CrownMenuClaim {
  id: string; day: number; revision: number; winningBidCoins: number;
  rewardSpec?: string;
  status: 'PENDING' | 'DELIVERY_INTENT' | 'CLAIMED' | 'BLOCKED';
}
export interface CrownMenuSnapshot {
  peek?: { auctionId: string; unlocked: boolean };
  activated: boolean; availableCoins: number; maxBidCoins: number;
  nextBidSequence: number; auction: CrownMenuAuction | null; claims: readonly CrownMenuClaim[];
}
type MenuResult = { ok: true; message: string } | { ok: false; message: string };
/** Adapter is supplied by the integrating chat. Every mutation must revalidate
 * ownership, card/access, revision, funds and durable transaction state server-side.
 * Menus never change ledger records or grant rewards themselves.
 */
export interface CrownAuctionMenuPort {
  peek?(accountId: string, auctionId: string): readonly number[];

  account(player: Player): string;
  access(player: Player, service: 'auction' | 'claims'): { allowed: boolean; reason?: string };
  snapshot(accountId: string): CrownMenuSnapshot;
  bid(request: { accountId: string; auctionId: string; amount: number; sequence: number; expectedRevision: number }): MenuResult;
  claim(request: { accountId: string; claimId: string; expectedRevision: number }): MenuResult;
  now?(): number;
}
export interface CrownMenuOptions {
  /** Only the teller/router that already acquired the global form session may set this. */
  callerOwnsSession?: boolean;
  /** True only when invoked at an authorized gazebo host/service check so winnings can be collected. */
  allowClaimWinnings?: boolean;
}

const sessions = new Set<string>();
const clean = (value: string): string => sanitizeDisplayName(value, 48) || 'Player';
export function chicagoTime(epoch: number): string {
  const civil = utcEpochToChicagoCivil(epoch);
  return `${civil.dateKey} ${String(civil.hour).padStart(2, '0')}:${String(civil.minute).padStart(2, '0')} Chicago`;
}
function chicagoClock(epoch: number): string {
  const civil = utcEpochToChicagoCivil(epoch);
  return `${String(civil.hour).padStart(2, '0')}:${String(civil.minute).padStart(2, '0')}`;
}

type AuctionPhase = 'open' | 'pending_settlement' | 'settled' | 'no_bids';

function auctionPhase(auction: CrownMenuAuction, now: number): AuctionPhase {
  if (auction.status === 'SETTLED') return 'settled';
  if (auction.status === 'NO_BIDS') return 'no_bids';
  return now < auction.closesAt ? 'open' : 'pending_settlement';
}

function confirmedBidderStanding(
  auction: CrownMenuAuction,
  accountId: string,
  phase: AuctionPhase
): string | null {
  const ownEvidence = auction.bidders?.find(
    row => row.kind === 'CROWN_BIDDER' && row.auctionId === auction.id && row.accountId === accountId
  );
  if (!ownEvidence) return null;
  const bidCount = `${ownEvidence.acceptedCount} accepted ${ownEvidence.acceptedCount === 1 ? 'bid' : 'bids'}`;
  if (auction.ownBidCoins > 0) {
    if (ownEvidence.highest !== auction.ownBidCoins) return null;
    const label = phase === 'settled' ? 'Confirmed winner' : 'Confirmed leading';
    return `Your standing: ${label} (${ownEvidence.highest} coins · ${bidCount})`;
  }
  if (ownEvidence.highest > 0 && auction.currentBid > ownEvidence.highest) {
    return `Your standing: Previously outbid (your highest accepted bid: ${ownEvidence.highest} coins · ${bidCount})`;
  }
  return null;
}

function auctionSchedule(auction: CrownMenuAuction): { closeText: string; settleText: string; shared: boolean } {
  const closeText = chicagoTime(auction.closesAt);
  const settleText = chicagoTime(auction.settlesAt);
  return { closeText, settleText, shared: auction.closesAt === auction.settlesAt };
}

function formatAuctionDeadlines(
  auction: CrownMenuAuction,
  phase: AuctionPhase,
  now: number
): string[] {
  const { closeText, settleText, shared } = auctionSchedule(auction);
  if (phase === 'open') {
    return shared
      ? [`Bidding closes & settles: ${closeText}`]
      : [`Bidding closes: ${closeText}`, `Settlement: ${settleText}`];
  }
  if (phase === 'pending_settlement') {
    return shared
      ? [`Bidding closed · Settlement due: ${closeText}`]
      : [`Bidding closed: ${closeText}`, `${now < auction.settlesAt ? 'Settlement' : 'Scheduled settlement'}: ${settleText}`];
  }
  if (auction.settledAt === auction.closesAt) return [`Bidding closed & settled: ${closeText}`];
  return [`Bidding closed: ${closeText}`, auction.settledAt === undefined
    ? `Scheduled settlement: ${settleText}`
    : `Settled: ${chicagoTime(auction.settledAt)}`];
}

function auctionInfoLines(
  state: CrownMenuSnapshot,
  accountId: string,
  now: number
): string {
  const auction = state.auction;
  if (!auction) return `No lot has been announced today.\nAvailable: ${state.availableCoins} coins`;
  const phase = auctionPhase(auction, now);
  const minimum = crownMinimumBid(auction.currentBid);
  const lines: string[] = [tone('value', `Day ${auction.day}`)];
  if (phase === 'open') {
    if (auction.currentBid > 0) {
      lines.push(`${auction.ownBidCoins ? 'You are leading' : `Leader · ${clean(auction.highBidderName ?? 'Player')}`} · ${auction.currentBid} coins`);
      lines.push(`Next valid bid: ${minimum} coins`);
    } else {
      lines.push('No bids yet');
      lines.push(`Opening minimum: ${minimum} coins`);
    }
  } else if (phase === 'pending_settlement') {
    lines.push(
      auction.currentBid > 0
        ? `${auction.ownBidCoins ? 'You are leading' : `Leader · ${clean(auction.highBidderName ?? 'Player')}`} · ${auction.currentBid} coins`
        : 'No bids placed'
    );
  } else if (phase === 'settled') {
    lines.push(
      auction.currentBid > 0
        ? `${auction.ownBidCoins ? 'You won this lot' : `Winner · ${clean(auction.highBidderName ?? 'Player')}`} · ${auction.currentBid} coins`
        : 'No bids'
    );
  } else {
    lines.push('Closed without bids');
  }
  const standingLine = confirmedBidderStanding(auction, accountId, phase);
  if (standingLine) lines.push(standingLine);
  lines.push(...formatAuctionDeadlines(auction, phase, now));
  lines.push('');
  lines.push(`Your held funds: ${auction.status === 'OPEN' ? auction.ownBidCoins : 0} coins · Available: ${state.availableCoins} coins`);
  if (phase === 'settled') lines.push('Auction settled. Winners can collect at the auction host.');
  if (phase === 'no_bids') lines.push('Bidding is closed. No winner was settled.');
  if (phase === 'pending_settlement') lines.push('Bidding is closed; awaiting settlement.');
  return lines.join('\n');
}

/**
 * Builds the read-only stock MenuSpec for Crown Auction Rules & fees from live snapshot
 * and canonical calendar/peek constants.
 */
export function crownRulesSpec(
  state: CrownMenuSnapshot,
  allowClaimWinnings = false,
  now = Date.now()
): MenuSpec<never> {
  const auction = state.auction;
  const phase = auction ? auctionPhase(auction, now) : null;
  const open = phase === 'open';
  const openingMin = crownMinimumBid(0);
  const minRaise = crownMinimumBid(openingMin) - openingMin;
  const standardWin = crownAuctionWindow('2026-01-15', 1, 2);
  const launchWin = crownAuctionWindow('2026-01-15', 1, 3);
  const openClock = chicagoClock(standardWin.startEpochMs);
  const launchCloseClock = chicagoClock(launchWin.endEpochMs);
  let todayTiming = '• Today: no lot is currently open; live close and settlement times appear on each lot.';
  if (auction && phase) {
    const { closeText, settleText, shared } = auctionSchedule(auction);
    if (phase === 'open') {
      todayTiming = shared
        ? `• Today (Day ${auction.day}): closes and settles ${closeText}.`
        : `• Today (Day ${auction.day}): closes ${closeText}; settles ${settleText}.`;
    } else if (phase === 'pending_settlement') {
      todayTiming = shared
        ? `• Today (Day ${auction.day}): bidding closed ${closeText}; settlement pending.`
        : `• Today (Day ${auction.day}): bidding closed ${closeText}; settles ${settleText} (pending settlement).`;
    } else if (phase === 'settled') {
      todayTiming = `• Today (Day ${auction.day}): ${formatAuctionDeadlines(auction, phase, now).join(' · ')}.`;
    } else {
      todayTiming = shared
        ? `• Today (Day ${auction.day}): closed without bids (${closeText}).`
        : `• Today (Day ${auction.day}): closed without bids (bidding closed ${closeText}; settlement ${settleText}).`;
    }
  }

  return {
    area: 'Crown Auction',
    screen: 'Rules & fees',
    theme: 'crown',
    exit: 'back',
    body: [
      tone('value', `Calendar & Timing (${CROWN_LOTS.length}-Day Cycle)`),
      `• Runs across a ${CROWN_LOTS.length}-day lot calendar in America/Chicago time.`,
      `• Opens ${openClock} Chicago. New lots close and settle at ${launchCloseClock}. Each open lot shows its saved close and settlement times.`,
      todayTiming,
      '',
      tone('value', 'Bidding, Holds & Refunds'),
      `• Opening minimum: ${openingMin} coins. Minimum raise: ${minRaise} coins or 5% rounded up, whichever is greater.`,
      ...(open && auction
        ? [`• Today’s next valid bid: ${crownMinimumBid(auction.currentBid)} coins.`]
        : []),
      '• Whole coins only, up to your balance cap. Requires an activated, paired Server Card.',
      '• Only the current leader’s coins are held in escrow; raising your own lead holds only the difference.',
      '• Outbid funds return to your available balance immediately (or wait as a protected refund if at your balance cap).',
      '',
      tone('value', '3-Day Sneak Peek'),
      `• Fee: ${CROWN_PEEK_PRICE} coins (paid to the Royal Treasury) to preview up to 3 upcoming lots.`,
      `• Available on Days 1–${CROWN_LOTS.length - 1} of the ${CROWN_LOTS.length}-day calendar (none remaining on Day ${CROWN_LOTS.length}).`,
      '• Free to reopen for the rest of today’s auction until midnight Chicago.',
      '',
      tone('value', 'Collecting Winnings'),
      '• Collection fee: 0 coins (winning bid is already paid). Full inventory space is required for the lot.',
      `• Collectable at the Gazebo Lottery & Auctions host${allowClaimWinnings ? ' (claiming enabled here)' : ''} and at a downstairs Bank Teller via Ready to collect when teller collection is active (carry your paired Server Card).`,
      '• Viewing rules is read-only; no coins or items move.',
    ],
    buttons: [],
  };
}

async function showCrownRules(
  player: Player,
  state: CrownMenuSnapshot,
  allowed: () => boolean,
  allowClaimWinnings: boolean,
  now: number
): Promise<'back' | 'closed'> {
  const res = await showMenu(player, crownRulesSpec(state, allowClaimWinnings, now));
  if (!allowed() || res.kind !== 'selected') return 'closed';
  return res.id === 'exit' ? 'back' : 'closed';
}
export function lotName(day: number): string { return CROWN_LOTS[day - 1]?.name ?? 'Unavailable lot'; }
/** The lot's headline item (its first item), shown as the button icon. */
export function lotIcon(day: number): string | undefined { const first = CROWN_LOTS[day - 1]?.items[0]; return first ? itemIcon(first.typeId) : undefined; }
function enchantmentName(id: string): string {
  return friendlyItemName(id).replace(/ (Of|The)\b/g, word => word.toLowerCase());
}
function formatEnchantments(enchantments: Readonly<Record<string, number>>): string {
  return Object.entries(enchantments).map(([id, level]) => `${enchantmentName(id)} ${level}`).join(', ');
}
function rewardLot(day: number, saved?: string): CrownLot | undefined {
  // An open auction stores its catalog day. Once settled, the awarded recipe is
  // saved on the claim and takes precedence over the current day catalog.
  if (saved === undefined) return CROWN_LOTS[day - 1];
  if (typeof saved !== 'string' || saved.length > 5000) return;
  try {
    const lot = JSON.parse(saved) as CrownLot | null;
    if (!lot || lot.day !== day || typeof lot.name !== 'string' || !plain(lot.name) || lot.name.length > 120 ||
      (lot.delivery !== 'ITEMS' && lot.delivery !== 'BUNDLE') ||
      !Array.isArray(lot.items) || lot.items.length < 1 || lot.items.length > 24) return;
    for (const item of lot.items) {
      if (!item || typeof item.typeId !== 'string' || !/^minecraft:[a-z0-9_]+$/.test(item.typeId) ||
        !Number.isSafeInteger(item.amount) || item.amount < 1 || item.amount > 64 ||
        (item.potion !== undefined && item.potion !== 'weakness')) return;
      const enchants = item.enchantments;
      if (enchants !== undefined && (!enchants || typeof enchants !== 'object' || Array.isArray(enchants) ||
        Object.entries(enchants).some(([id, level]) => !/^(?:minecraft:)?[a-z0-9_]+$/.test(id) ||
          typeof level !== 'number' || !Number.isSafeInteger(level) || level < 1 || level > 255))) return;
    }
    return { ...lot, name: plain(lot.name) };
  } catch {
    return undefined;
  }
}

function rewardItemName(item: CrownItem): string {
  return item.potion === 'weakness' ? 'Splash Potion of Weakness' : friendlyItemName(item.typeId);
}

function rewardCardDetail(lot: CrownLot): string {
  const first = lot.items[0];
  if (lot.items.length > 1) return `${lot.items.length} items · View gallery`;
  if (first.enchantments && Object.keys(first.enchantments).length) return 'View enchantments';
  return `${first.amount} × ${rewardItemName(first)}`;
}

function lotContents(day: number, saved?: string): string {
  const lot = rewardLot(day, saved);
  if (!lot) return 'Saved reward details are unavailable.';
  return `Day ${lot.day}: ${lot.name}\n${lot.delivery === 'BUNDLE' ? 'One physical bundle containing:' : 'Reward contents:'}\n` +
    lot.items.map(item => `• ${item.amount} × ${rewardItemName(item)}` +
      (item.enchantments ? ` — ${formatEnchantments(item.enchantments)}` : '')).join('\n') +
    '\nEquipment has full durability.';
}
function lotDetails(day: number, saved?: string): string {
  return `${lotContents(day, saved)} Rewards wait safely for collection at the auction host, including while you are offline.`;
}

function showRewardItem(player: Player, item: CrownItem, lot: CrownLot) {
  const levels = ['','I','II','III','IV','V'];
  const enchantments = Object.entries(item.enchantments ?? {}).map(([id, level]) =>
    `${tone('muted', enchantmentName(id))}  ${tone('value', levels[level] ?? String(level))}`);
  return showMenu(player, {
    area: 'Crown Auction',
    screen: enchantments.length ? 'Enchantments' : 'Reward item',
    body: [tone('value', lot.name), `${item.amount} × ${rewardItemName(item)}`, ...enchantments],
    buttons: [],
  });
}

async function showRewardDetails(player: Player, lot: CrownLot, allowed: () => boolean): Promise<'back' | 'closed'> {
  if (lot.items.length === 1) {
    const result = await showRewardItem(player, lot.items[0], lot);
    return allowed() && result.kind === 'selected' && result.id === 'exit' ? 'back' : 'closed';
  }
  let page = 0;
  for (let step = 0; step < 50 && allowed(); step++) {
    const rows = lot.items.map((item, index) => ({item, id: 'item:' + index}));
    const gallery = paginate(rows, page, 6);
    const result = await showMenu(player, {
      area: 'Crown Auction',
      screen: 'Reward gallery',
      body: [tone('value', lot.name), lot.delivery === 'BUNDLE' ? 'Delivered as one bundle.' : 'Delivered together.'],
      pager: gallery,
      buttons: gallery.items.map(({item, id}) => ({
        id, label: rewardItemName(item), detail: `Quantity ${item.amount}`, icon: itemIcon(item.typeId),
      })),
    });
    if (!allowed() || result.kind !== 'selected') return 'closed';
    if (result.id === 'exit') return 'back';
    if (result.id === 'previous' || result.id === 'next') {
      page = gallery.page + (result.id === 'previous' ? -1 : 1);
      continue;
    }
    const row = gallery.items.find(({id}) => id === result.id);
    if (!row) return 'closed';
    const detail = await showRewardItem(player, row.item, lot);
    if (!allowed() || detail.kind !== 'selected' || detail.id !== 'exit') return 'closed';
  }
  return 'closed';
}

async function withSession(player: Player, port: CrownAuctionMenuPort, service: 'auction' | 'claims',
  body: (accountId: string, allowed: () => boolean) => Promise<void>, options: CrownMenuOptions): Promise<void> {
  if (!player.isValid) return;
  const playerId = player.id;
  if (sessions.has(playerId)) { player.sendMessage('§eAn auction menu is already open. Close it before trying again.'); return; }
  if (options.callerOwnsSession ? !SessionManager.isBusy(player) : !SessionManager.acquire(player, `crown-${service}`)) {
    player.sendMessage('§eClose your current menu, then reopen the Crown Auction service.'); return;
  }
  // End before the shared manager's60s lease can be superseded. An old form must
  // neither submit under a replacement lease nor release another menu's session.
  const token=SessionManager.token(player);
  const expiresAt = Date.now() + 59_000;
  sessions.add(playerId);
  try {
    const accountId = port.account(player);
    const allowed = () => {
      if (!player.isValid || port.account(player) !== accountId) return false;
      if (Date.now() >= expiresAt) { player.sendMessage('§eThis menu expired. Reopen it to review the latest auction state.'); return false; }
      if (!SessionManager.isCurrent(player,token)) return false;
      const access = port.access(player, service);
      if (!access.allowed) { player.sendMessage(`§e${access.reason ?? 'Return to the bank to use this service.'}`); return false; }
      if (!port.snapshot(accountId).activated) {
        player.sendMessage('§eVisit a teller to activate your server card, then carry your paired card in your inventory.'); return false;
      }
      return true;
    };
    if (allowed()) await body(accountId, allowed);
  } catch {
    if (player.isValid) player.sendMessage('§cAuction service unavailable. Reopen the menu to check the saved result before trying again.');
  } finally {
    sessions.delete(playerId);
    if (!options.callerOwnsSession && SessionManager.isCurrent(player,token)) SessionManager.release(playerId);
  }
}

export async function openCrownAuctionMenu(player: Player, port: CrownAuctionMenuPort, options: CrownMenuOptions = {}): Promise<void> {
  await withSession(player, port, 'auction', async (accountId, allowed) => {
    for (let step = 0; step < 50 && allowed(); step++) {
      // Copy before await: the engine may mutate its live records while a form is open.
      const state = { ...port.snapshot(accountId) }, auction = state.auction ? { ...state.auction } : null;
      const now = port.now?.() ?? Date.now();
      const phase = auction ? auctionPhase(auction, now) : null;
      const open = phase === 'open';
      const minimum = crownMinimumBid(auction?.currentBid ?? 0);
      const info = auctionInfoLines(state, accountId, now);
      const reward = auction && rewardLot(auction.day, auction.rewardSpec);
      const pendingWinnings = state.claims.filter(c => c.status === 'PENDING').length;
      const heldWinnings = state.claims.filter(c => c.status === 'BLOCKED' || c.status === 'DELIVERY_INTENT').length;
      const claimedWinnings = state.claims.filter(c => c.status === 'CLAIMED').length;
      const winningsDetail = pendingWinnings
        ? `${pendingWinnings} ready to collect`
        : heldWinnings
          ? `${heldWinnings} held for review`
          : claimedWinnings
            ? `${claimedWinnings} collected`
            : 'No winnings yet';
      const response = await showMenu(player, {
        area: 'Daily Crown Auction',
        body: [info, ...(auction && !reward ? ['Saved reward details are unavailable.'] : [])],
        exit: 'close',
        buttons: [
          {
            id: 'bid',
            label: open ? 'Review a bid' : 'Refresh status',
            detail: open
              ? `Minimum ${minimum} coins`
              : phase === 'settled'
                ? 'Auction settled'
                : phase === 'no_bids'
                  ? 'Closed without bids'
                  : phase === 'pending_settlement'
                    ? 'Closed · Pending settlement'
                    : 'Check for today’s lot',
            icon: open ? 'textures/items/gold_ingot' : 'textures/items/clock_item',
          },
          ...(reward ? [{
            id: 'reward' as const,
            label: reward.name,
            detail: rewardCardDetail(reward),
            icon: itemIcon(reward.items[0].typeId),
          }] : []),
          {
            id: 'peek',
            label: state.peek?.unlocked ? 'Reopen sneak peek' : '3-day sneak peek',
            detail: state.peek && port.peek
              ? (state.peek.unlocked
                ? 'Unlocked · Free to reopen today'
                : state.availableCoins < CROWN_PEEK_PRICE
                  ? `Need ${CROWN_PEEK_PRICE}c (you have ${state.availableCoins}c)`
                  : `${CROWN_PEEK_PRICE} coins · Free reopen today`)
              : 'No upcoming lots yet',
            icon: state.peek?.unlocked ? 'textures/items/book_enchanted' : 'textures/items/book_normal',
          },
          { id: 'winnings', label: 'My auction winnings', detail: winningsDetail, icon: 'textures/blocks/chest_front' },
          ...(auction ? [{
            id: 'history' as const,
            label: 'Bidder history',
            detail: auction.bidders?.length
              ? `${auction.bidders.length} ${auction.bidders.length === 1 ? 'bidder' : 'bidders'} · ${auction.currentBid}c`
              : auction.currentBid ? `Current bid ${auction.currentBid}c` : 'No bids yet',
            icon: 'textures/items/gold_nugget',
          }] : []),
          {
            id: 'rules',
            label: 'Rules & fees',
            detail: 'Timing, bids, peek & claims',
            icon: 'textures/items/book_normal',
          },
        ],
      });
      if (!allowed() || response.kind !== 'selected' || response.id === 'exit') return;
      if (response.id === 'reward' && reward) {
        const nav = await showRewardDetails(player, reward, allowed);
        if (nav === 'closed') return;
        continue;
      }
      if (response.id === 'rules') {
        const nav = await showCrownRules(player, state, allowed, options.allowClaimWinnings === true, now);
        if (nav === 'closed') return;
        continue;
      }
      if (response.id === 'history' && auction) {
        const nav = await showBidderHistory(player, port, accountId, auction.id, allowed);
        if (nav === 'closed') return;
        continue;
      }
      if (response.id === 'peek') {
        if (!state.peek || !port.peek) { player.sendMessage('No upcoming lots are available to preview.'); continue; }
        if (!state.peek.unlocked) {
          if (state.availableCoins < CROWN_PEEK_PRICE) {
            player.sendMessage(`§eNot enough available coins for Sneak Peek: requires ${CROWN_PEEK_PRICE} coins (available: ${state.availableCoins} coins).`);
            continue;
          }
          const confirm = await showConfirm(player, {
            area: 'Crown Auction',
            screen: 'Sneak peek',
            theme: 'crown',
            lines: [`See up to three upcoming lots for ${CROWN_PEEK_PRICE} coins. Reopen this peek free until midnight Chicago time.`],
            confirmLabel: `Pay ${CROWN_PEEK_PRICE} coins`,
            cancelLabel: 'Back',
            summary: { caption: 'See upcoming lots', headline: `${CROWN_PEEK_PRICE} coins`, note: 'Reopen this peek free until midnight Chicago time.' },
            facts: [['Shows', 'Up to 3 upcoming lots'], ['Free reopen until', 'Midnight Chicago'], ['Balance after', `${state.availableCoins - CROWN_PEEK_PRICE} coins`]],
          });
          if (!allowed() || confirm === 'busy') return;
          if (confirm !== 'confirmed') continue;
          const freshPeekSnap = port.snapshot(accountId);
          if (!freshPeekSnap.peek?.unlocked && freshPeekSnap.availableCoins < CROWN_PEEK_PRICE) {
            player.sendMessage(`§eNot enough available coins for Sneak Peek: requires ${CROWN_PEEK_PRICE} coins (available: ${freshPeekSnap.availableCoins} coins).`);
            continue;
          }
        }
        try {
          const days = port.peek(accountId, state.peek.auctionId);
          const nav = await showPeekLots(player, days, allowed);
          if (nav === 'closed') return;
        } catch (error) { player.sendMessage(`§e${error instanceof Error ? error.message : String(error)}`); }
        continue;
      }
      if (response.id === 'winnings') {
        const nav = await showWinningsFlow(player, port, accountId, allowed, {
          allowClaim: options.allowClaimWinnings === true,
          topLevel: false,
        });
        if (nav === 'closed') return;
        continue;
      }
      if (response.id !== 'bid' || !open || !auction) continue;
      const min = crownMinimumBid(auction.currentBid);
      const bidTitle = `Bid: ${reward?.name ?? lotName(auction.day)}`;
      const amountForm = await new ModalFormData().title(modalTitle(bidTitle,'Crown Auction',bidTitle,'crown'))
        .textField(`Whole coins — minimum ${min}; maximum ${state.maxBidCoins}`, 'Bid amount').show(player);
      if (!allowed() || amountForm.canceled || !amountForm.formValues) return;
      const parsed = validateIntegerText(typeof amountForm.formValues[0] === 'string' ? amountForm.formValues[0] : '', min, state.maxBidCoins, 'Bid');
      if (!parsed.valid) { player.sendMessage(`§e${parsed.error}`); continue; }
      const amount = parsed.value!;
      const confirmation=await showConfirm(player,{area:'Crown Auction',screen:'Confirm Crown bid',lines:[`${lotDetails(auction.day, auction.rewardSpec)}\n\nYour total bid: ${amount} coins.\nAdditional coins held: ${Math.max(0, amount - auction.ownBidCoins)}.\nAvailable after bid: ${state.availableCoins-Math.max(0,amount-auction.ownBidCoins)} coins.\nOutbid funds are returned to your account; capped refunds stay protected for collection.`],confirmLabel:'Confirm bid'});
      if (!allowed() || confirmation!=='confirmed') return;
      const current = port.snapshot(accountId).auction;
      if (!current || current.id !== auction.id || current.revision !== auction.revision || current.status !== 'OPEN' ||
          (port.now?.() ?? Date.now()) >= current.closesAt) {
        player.sendMessage('§eThis auction changed or closed. Review its current price before bidding.'); continue;
      }
      const result = port.bid({ accountId, auctionId: auction.id, amount, sequence: state.nextBidSequence, expectedRevision: auction.revision });
      player.sendMessage(`${result.ok ? '§a' : '§c'}${result.message}`);
      return; // One submission per menu session; never retry after an uncertain result.
    }
  }, options);
}

async function showPeekLots(player: Player, days: readonly number[], allowed: () => boolean): Promise<'back' | 'closed'> {
  for (let view = 0; view < 50 && allowed(); view++) {
    const pick = await showMenu(player, {
      area: 'Upcoming Crown lots',
      theme: 'crown',
      layout: 'grid',
      body: [days.length ? 'Unlocked until midnight Chicago. Choose a lot to inspect its contents.' : 'No upcoming lots are scheduled yet.'],
      summary: {
        caption: 'Sneak peek · unlocked',
        headline: `Next ${days.length} ${days.length === 1 ? 'day' : 'days'}`,
        note: 'Free to reopen until midnight Chicago. Choose a lot to see its contents.',
      },
      buttons: days.slice(0, 6).map(day => ({
        id: 'day:' + day,
        label: lotName(day),
        detail: `Day ${day}`,
        icon: lotIcon(day),
      })),
    });
    if (!allowed() || pick.kind !== 'selected') return 'closed';
    if (pick.id === 'exit') return 'back';
    const day = days.find(d => 'day:' + d === pick.id);
    if (day === undefined) return 'back';
    const lot = await showMenu(player, {
      area: 'Upcoming Crown lots',
      screen: lotName(day),
      theme: 'crown',
      body: [lotDetails(day)],
      buttons: [],
    });
    if (!allowed() || lot.kind !== 'selected') return 'closed';
  }
  return 'closed';
}

async function showBidderHistory(player: Player, port: CrownAuctionMenuPort, accountId: string, auctionId: string, allowed: () => boolean): Promise<'back' | 'closed'> {
  let page = 0;
  for (let step = 0; step < 50 && allowed(); step++) {
    const auction = port.snapshot(accountId).auction;
    if (!auction || auction.id !== auctionId) return 'back';
    const phase = auctionPhase(auction, port.now?.() ?? Date.now());
    const rows = (auction.bidders ?? [])
      .map(row => ({ ...row, recent: row.recent.map(bid => ({ ...bid })) }))
      .sort((a, b) => b.highest - a.highest || a.accountId.localeCompare(b.accountId));
    const list = paginate(rows, page);
    page = list.page;
    const holder = auction.ownBidCoins ? 'You' : clean(auction.highBidderName ?? 'Player');
    const currentLine = phase === 'no_bids'
      ? 'Closed without bids'
      : auction.currentBid
        ? `${phase === 'settled' ? 'Winning bid' : phase === 'pending_settlement' ? 'Highest bid (bidding closed)' : 'Current bid'}: ${auction.currentBid} coins (${holder})`
        : phase === 'pending_settlement'
          ? 'Highest bid (bidding closed): No bids placed'
          : 'Current bid: No bids yet';
    const response = await showMenu(player, {
      area: 'Crown Auction',
      screen: 'Bidder history',
      pager: list,
      body: [
        `Day ${auction.day} · ${lotName(auction.day)}`,
        currentLine,
        'Highest accepted bid per player. Only the leader’s coins are held.',
        ...(rows.length ? [] : ['No recorded bids yet.']),
      ],
      buttons: list.items.map((row, i) => ({
        id: 'bidder:' + row.accountId,
        label: `${page * PAGE_SIZE + i + 1}. ${clean(row.displayName)}`,
        detail: `${row.highest} coins`,
        icon: 'textures/items/gold_nugget',
      })),
    });
    if (!allowed() || response.kind !== 'selected') return 'closed';
    if (response.id === 'exit') return 'back';
    if (response.id === 'previous') { page = Math.max(0, page - 1); continue; }
    if (response.id === 'next') { page++; continue; }
    const chosen = list.items.find(row => 'bidder:' + row.accountId === response.id);
    if (!chosen) return 'back';
    const latestNote = chosen.recent.length === 0
      ? 'No recent bid timestamps recorded.'
      : chosen.recent.length < chosen.acceptedCount
        ? `Showing latest ${chosen.recent.length} of ${chosen.acceptedCount}.`
        : `Showing latest ${chosen.recent.length}.`;
    const detail = await showMenu(player, {
      area: 'Crown Auction',
      screen: 'Bid history',
      buttons: [],
      body: [
        `Bidder: ${clean(chosen.displayName)}`,
        `Lot: Day ${auction.day} · ${lotName(auction.day)}`,
        `${chosen.acceptedCount} recorded accepted ${chosen.acceptedCount === 1 ? 'bid' : 'bids'}. ${latestNote}`,
        ...chosen.recent.slice().reverse().map(bid => `${bid.amount} coins · ${chicagoTime(bid.at)}`),
      ],
    });
    if (!allowed() || detail.kind !== 'selected') return 'closed';
  }
  return 'closed';
}

function claimStatusLabel(status: CrownMenuClaim['status']): string {
  if (status === 'PENDING') return 'Ready to collect';
  if (status === 'CLAIMED') return 'Collected';
  return 'Held for operator review';
}

async function chooseWinning(player: Player, claims: readonly CrownMenuClaim[], page: number, canCollectHere: boolean, topLevel: boolean) {
  const list = paginate(claims, page);
  const readyCount = claims.filter(c => c.status === 'PENDING').length;
  const heldCount = claims.filter(c => c.status === 'BLOCKED' || c.status === 'DELIVERY_INTENT').length;
  const collectedCount = claims.filter(c => c.status === 'CLAIMED').length;
  const countsLine = claims.length
    ? `${readyCount} ready to collect` +
      (heldCount ? ` · ${heldCount} held` : '') +
      (collectedCount ? ` · ${collectedCount} collected` : '')
    : '0 ready to collect.';
  const guidanceLine = !claims.length
    ? 'Your winning items appear here after settlement.'
    : canCollectHere
      ? 'Choose a lot to see its contents and collect ready rewards.'
      : 'Choose a lot to see its contents. Collect ready winnings at the auction host.';
  const result = await showMenu(player, {
    area: 'Crown Auction',
    screen: 'My winnings',
    pager: list,
    exit: topLevel ? 'close' : 'back',
    body: [countsLine, guidanceLine],
    buttons: list.items.map(claim => {
      const reward = rewardLot(claim.day, claim.rewardSpec);
      return {
        id: claim.id,
        label: reward?.name ?? 'Reward details unavailable',
        detail: claimStatusLabel(claim.status),
        icon: itemIcon(reward?.items[0].typeId ?? 'minecraft:paper'),
      };
    }),
  });
  return { result, list };
}

type ClaimOutcome = 'submitted' | 'cancelled' | 'busy' | 'blocked';

async function claimPendingReward(player: Player, port: CrownAuctionMenuPort, accountId: string, chosen: CrownMenuClaim, allowed: () => boolean): Promise<ClaimOutcome> {
  const access = port.access(player, 'claims');
  if (!access.allowed) {
    player.sendMessage(`§e${access.reason ?? 'Visit the auction host with your paired Server Card.'}`);
    return 'blocked';
  }
  const confirm = await showConfirm(player, {
    area: 'Crown Auction',
    screen: 'Collect Crown reward',
    lines: [
      `${lotContents(chosen.day, chosen.rewardSpec)}\n\n` +
      `Winning bid: ${chosen.winningBidCoins} coins (already paid).\n` +
      'Collection fee: 0 coins.\n' +
      'Delivery: Directly to your inventory. Make room for the full reward before confirming.',
    ],
    confirmLabel: 'Collect reward',
  });
  if (confirm === 'busy') return 'busy';
  if (!allowed()) return 'blocked';
  if (confirm !== 'confirmed') return 'cancelled';
  let blocked = false;
  const result = await changeMenuInventory(player, () => {
    if (!allowed() || !port.access(player, 'claims').allowed) { blocked = true; return undefined; }
    const fresh = port.snapshot(accountId).claims.find(claim => claim.id === chosen.id);
    if (!fresh || fresh.status !== 'PENDING' || fresh.revision !== chosen.revision) {
      player.sendMessage('§eThe saved claim changed. Reopen this menu to check its status.');
      blocked = true;
      return undefined;
    }
    return port.claim({ accountId, claimId: chosen.id, expectedRevision: chosen.revision });
  });
  if (!result || blocked) return 'blocked';
  player.sendMessage(`${result.ok ? '§a' : '§c'}${result.message}`);
  return 'submitted';
}

async function showWinningsFlow(
  player: Player,
  port: CrownAuctionMenuPort,
  accountId: string,
  allowed: () => boolean,
  options: { allowClaim: boolean; topLevel: boolean }
): Promise<'back' | 'closed'> {
  let page = 0;
  for (let step = 0; step < 50 && allowed(); step++) {
    const claims = port.snapshot(accountId).claims.map(claim => ({ ...claim }));
    const claimsAccess = options.allowClaim && port.access(player, 'claims').allowed;
    const { result: response, list } = await chooseWinning(player, claims, page, claimsAccess, options.topLevel);
    page = list.page;
    if (!allowed() || response.kind !== 'selected') return 'closed';
    if (response.id === 'exit') return options.topLevel ? 'closed' : 'back';
    if (response.id === 'previous') { page = Math.max(0, page - 1); continue; }
    if (response.id === 'next') { page++; continue; }
    const selectedId = response.id;
    for (let detailStep = 0; detailStep < 20 && allowed(); detailStep++) {
      const found = port.snapshot(accountId).claims.find(claim => claim.id === selectedId);
      if (!found) break;
      const current = { ...found };
      const canCollect = options.allowClaim && current.status === 'PENDING' && port.access(player, 'claims').allowed;
      const statusText = current.status === 'PENDING'
        ? (canCollect
            ? 'Status: Ready to collect\nFree enough inventory slots for the full reward before collecting.'
            : 'Status: Ready to collect at the auction host.')
        : current.status === 'CLAIMED'
          ? 'Status: Collected\nAlready collected.'
          : 'Status: Held for operator review\nAsk an operator to review this saved delivery. No duplicate item will be issued automatically.';
      const detail = await showMenu(player, {
        area: 'Crown Auction',
        screen: 'Winning item',
        buttons: canCollect
          ? [{
              id: 'collect' as const,
              label: 'Collect reward',
              role: 'primary' as const,
              detail: 'Deliver to inventory · 0 fee',
              icon: itemIcon(rewardLot(current.day, current.rewardSpec)?.items[0].typeId ?? 'minecraft:chest'),
            }]
          : [],
        body: [
          lotContents(current.day, current.rewardSpec),
          `Winning bid: ${current.winningBidCoins} coins (already paid).`,
          statusText,
        ],
      });
      if (!allowed() || detail.kind !== 'selected') return 'closed';
      if (detail.id === 'exit') break;
      if (detail.id === 'collect' && canCollect) {
        const latest = port.snapshot(accountId).claims.find(claim => claim.id === current.id);
        if (!latest || latest.status !== 'PENDING' || latest.revision !== current.revision) {
          player.sendMessage('§eThe saved claim changed. Reopen this menu to check its status.');
          return 'closed';
        }
        const outcome = await claimPendingReward(player, port, accountId, current, allowed);
        if (outcome === 'cancelled') continue;
        return 'closed';
      }
    }
  }
  return 'closed';
}

export async function showOperatorCrownCalendar(player: Player, allowed: () => boolean): Promise<void> {
  const operatorAllowed = () => player.isValid && player.playerPermissionLevel === PlayerPermissionLevel.Operator && allowed();
  let page = 0;
  for (let step = 0; step < 50 && operatorAllowed(); step++) {
    const list = paginate(CROWN_LOTS, page, 6);
    page = list.page;
    const result = await showMenu(player, {
      area: 'Crown Calendar',
      body: [`${CROWN_LOTS.length} Crown lots · 6 per page.`, 'Choose a lot to inspect its contents and delivery format.'],
      buttons: list.items.map(lot => ({
        id: 'day:' + lot.day,
        label: lot.name,
        detail: `Day ${lot.day} · ${lot.delivery === 'BUNDLE' ? `Bundle (${lot.items.length})` : `${lot.items.length} ${lot.items.length === 1 ? 'item' : 'items'}`}`,
        icon: lotIcon(lot.day),
      })),
      pager: { page: list.page, pages: list.pages },
    });
    if (!operatorAllowed() || result.kind !== 'selected' || result.id === 'exit') return;
    if (result.id === 'previous') { page = Math.max(0, page - 1); continue; }
    if (result.id === 'next') { page++; continue; }
    const lot = list.items.find(row => 'day:' + row.day === result.id);
    if (!lot) return;
    const detail = await showMenu(player, {
      area: 'Crown Calendar',
      screen: lot.name,
      body: [lotDetails(lot.day)],
      buttons: [],
    });
    if (!operatorAllowed() || detail.kind !== 'selected' || detail.id !== 'exit') return;
  }
}

export async function openCrownClaimsMenu(player: Player, port: CrownAuctionMenuPort, options: CrownMenuOptions = {}): Promise<void> {
  await withSession(player, port, 'claims', async (accountId, allowed) => {
    await showWinningsFlow(player, port, accountId, allowed, {
      allowClaim: options.allowClaimWinnings !== false,
      topLevel: true,
    });
  }, options);
}
